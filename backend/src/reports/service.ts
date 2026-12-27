import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity, ReportCell, ReportDashboard, ReportOptions, ReportResult } from '../../../shared/api-contracts';
import { approved, attendanceFacts } from '../attendance/attendance';
import { dateLabel, dateValue } from '../attendance/policy';
import { requireRole } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { catalog, payrollReport, type ReportId } from './catalog';
import { leaveTotals, ratio } from './metrics';
import { chargedUnits, ledgerUnits } from '../leave/duration';
import { bounds, type Bounds, type ReportQuery } from './query';

const hr = ['Company Admin', 'HR'];
const finance = 'Finance';
const exportLimit = 5000;
const employeeName = { name: true, employeeNumber: true } as const;
const attendanceSelection = {
  employee: { select: employeeName }, employeeId: true, date: true, schedule: true,
  originalIn: true, originalOut: true, corrections: approved, source: true,
} satisfies Prisma.AttendanceRecordSelect;
const activeLeave = ['PENDING_MANAGER', 'PENDING_HR', 'APPROVED'] as const;
const pendingLeaveStates = ['PENDING_MANAGER', 'PENDING_HR'] as const;
type Row = Record<string, ReportCell>;
type Tx = Prisma.TransactionClient;
type Window = { skip: number; take: number };
type Scope = { companyId: string; employee: Prisma.EmployeeWhereInput; filtered: boolean } & Bounds;

function employeeCells(employee: { name: string; employeeNumber: string }) {
  return { employee: employee.name, number: employee.employeeNumber };
}
function periodLabel(period: { year: number; month: number }) {
  return period.year + '-' + String(period.month).padStart(2, '0');
}
function selection(user: AuthIdentity, query: ReportQuery): Scope {
  const { branchId, departmentId, designationId, employeeId, employeeNumber, status } = query;
  return { ...bounds(query), companyId: user.companyId,
    filtered: !!(branchId || departmentId || designationId || employeeId || employeeNumber || status),
    employee: { companyId: user.companyId, branchId, departmentId, designationId, id: employeeId,
      employeeNumber: employeeNumber?.trim() || undefined, active: status ? status === 'active' : undefined },
  };
}
function punches(scope: Scope): Prisma.AttendanceRecordWhereInput {
  return { companyId: scope.companyId, employee: scope.employee, date: { gte: scope.from, lte: scope.to } };
}
function presence(scope: Scope): Prisma.AttendanceRecordWhereInput {
  return { ...punches(scope), OR: [
    { originalIn: { not: null } }, { corrections: { some: { status: 'APPROVED' } } },
  ] };
}
function leaves(scope: Scope): Prisma.LeaveRequestWhereInput {
  return { companyId: scope.companyId, employee: scope.employee,
    startDate: { lte: scope.to }, endDate: { gte: scope.from } };
}
function ledger(scope: Scope): Prisma.LeaveLedgerWhereInput {
  return { companyId: scope.companyId, employee: scope.employee, createdAt: { lt: scope.until } };
}
function slice(rows: Row[], window: Window) {
  return { rows: rows.slice(window.skip, window.skip + window.take), total: rows.length };
}

async function scan<T>(fetch: (window: Window) => Promise<T[]>, visit: (row: T) => void) {
  const take = 250;
  for (let skip = 0; ; skip += take) {
    const rows = await fetch({ skip, take });
    rows.forEach(visit);
    if (rows.length < take) return;
  }
}

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService) {}

  async options(user: AuthIdentity): Promise<ReportOptions> {
    requireRole(user, ...hr, finance);
    const where = { companyId: user.companyId };
    const select = { id: true, name: true } as const;
    const orderBy = [{ name: 'asc' as const }, { id: 'asc' as const }];
    const periods = await this.db.payrollPeriod.findMany({ where, take: 36, orderBy: [{ year: 'desc' }, { month: 'desc' }],
      select: { id: true, month: true, year: true, status: true } });
    if (user.role.name === finance) return { branches: [], departments: [], designations: [], periods };
    const [branches, departments, designations] = await Promise.all([
      this.db.branch.findMany({ where, select, orderBy }),
      this.db.department.findMany({ where, select, orderBy }),
      this.db.designation.findMany({ where, select, orderBy }),
    ]);
    return { branches, departments, designations, periods };
  }

  dashboard(user: AuthIdentity, query: ReportQuery): Promise<ReportDashboard> {
    requireRole(user, ...hr);
    const scope = selection(user, query);
    return this.db.$transaction(async tx => {
      const total = await tx.employee.count({ where: scope.employee });
      const active = await tx.employee.count({ where: { AND: [scope.employee, { active: true }] } });
      const joined = await tx.employee.count({ where: { ...scope.employee, joiningDate: { gte: scope.from, lte: scope.to } } });
      const now = new Date();
      const counts = new Map<string, number>();
      for (let day = +scope.from; day <= +scope.to; day += 86_400_000) counts.set(dateLabel(new Date(day)), 0);
      let presentDays = 0, lateDays = 0, recorded = 0;
      await scan(window => this.attendanceBatch(tx, scope, window), row => {
        const facts = attendanceFacts(row, now);
        recorded++;
        if (facts.checkIn) {
          const label = dateLabel(row.date);
          counts.set(label, (counts.get(label) ?? 0) + 1);
          presentDays++;
        }
        if (facts.lateMinutes) lateDays++;
      });
      const pendingLeave = await tx.leaveRequest.count({ where: { ...leaves(scope), status: { in: [...pendingLeaveStates] } } });
      const pendingCorrections = await tx.attendanceCorrection.count({
        where: { companyId: scope.companyId, status: 'PENDING', record: punches(scope) },
      });
      let approvedLeaveDays = 0;
      await scan(window => tx.leaveRequest.findMany({
        where: { ...leaves(scope), status: 'APPROVED' }, orderBy: { id: 'asc' },
        select: { startDate: true, endDate: true, portion: true, excludedDates: true }, ...window,
      }), row => { approvedLeaveDays += chargedUnits(row, scope.from, scope.to) / 2; });
      const departments = (await this.departments(tx, scope)).map(row => ({
        id: row.id, label: row.department, value: row.employees,
      }));
      const branches = await this.branches(tx, scope);
      const holidays = await this.upcomingHolidays(tx, scope, now, query.branchId, branches.flatMap(row => row.id ? [row.id] : []));
      const entries = await tx.leaveLedger.groupBy({ where: ledger(scope), by: ['kind'], _sum: { days: true, halfDayOffset: true } });
      let lockedNet: number | null = null;
      if (query.periodId) {
        const period = await this.selectedPeriod(tx, scope, query.periodId);
        if (period.status === 'LOCKED') {
          const totals = await tx.payrollRecord.aggregate({
            where: { companyId: scope.companyId, periodId: period.id, employee: scope.employee }, _sum: { net: true },
          });
          lockedNet = totals._sum.net ?? 0;
        }
      }
      return { total, active, inactive: total - active, joined, observedPresenceRate: ratio(presentDays, recorded),
        presentDays, lateDays, absentDays: null, absenceRate: null, pendingLeave, pendingCorrections,
        pendingApprovals: pendingLeave + pendingCorrections, approvedLeaveDays, lockedNet, departments, branches, holidays,
        attendance: [...counts].map(([label, value]) => ({ label, value })),
        leave: leaveTotals(entries.map(row => ({ kind: row.kind, days: ledgerUnits(row._sum) / 2 }))),
      };
    }, { isolationLevel: 'RepeatableRead', timeout: 20_000 });
  }

  async report(user: AuthIdentity, id: ReportId, query: ReportQuery, download = false): Promise<ReportResult> {
    requireRole(user, ...hr, ...(payrollReport(id) ? [finance] : []));
    const scope = selection(user, query);
    const offset = download ? 0 : (query.page - 1) * query.pageSize;
    const window = { skip: offset, take: download ? exportLimit + 1 : query.pageSize };
    const data = await this.db.$transaction(tx => this.reportRows(tx, id, scope, query, window),
      { isolationLevel: 'RepeatableRead', timeout: 20_000 });
    if (download && data.total > exportLimit) throw new ConflictException();
    return { ...catalog[id], data: data.rows, pagination: { page: query.page, pageSize: query.pageSize,
      totalItems: data.total, totalPages: Math.ceil(data.total / query.pageSize) } };
  }

  private async reportRows(tx: Tx, id: ReportId, scope: Scope, query: ReportQuery, window: Window) {
    switch (id) {
      case 'employees': case 'joinings': return this.directory(tx, scope, window, id === 'joinings');
      case 'distribution': return slice(await this.distribution(tx, scope), window);
      case 'attendance-summary': return slice(await this.attendanceSummary(tx, scope), window);
      case 'attendance-daily': return this.daily(tx, scope, window, query.attendanceView);
      case 'attendance-late': return this.daily(tx, scope, window, 'LATE');
      case 'attendance-exceptions': return this.exceptions(tx, scope, window, query.attendanceView === 'PENDING_CORRECTION');
      case 'leave-utilization': return slice(await this.utilization(tx, scope), window);
      case 'leave-requests': return this.leaveRequests(tx, scope, window, query.leaveView);
      case 'leave-departments': return slice(await this.departmentLeave(tx, scope), window);
      case 'payroll-register': return this.payrollRegister(tx, scope, query, window);
      case 'payroll-summary': case 'payroll-history': return this.payrollPeriods(tx, scope, query, window, id === 'payroll-history');
    }
  }

  private async directory(tx: Tx, scope: Scope, window: Window, joining: boolean) {
    const where = { ...scope.employee, ...(joining && { joiningDate: { gte: scope.from, lte: scope.to } }) };
    const employees = await tx.employee.findMany({
      where, ...window, orderBy: joining ? [{ joiningDate: 'desc' }, { id: 'asc' }] : { employeeNumber: 'asc' },
      select: { ...employeeName, joiningDate: true, employmentType: true, active: true,
        branch: { select: { name: true } }, department: { select: { name: true } },
        designation: { select: { name: true } }, manager: { select: { name: true } } },
    });
    const total = await tx.employee.count({ where });
    return { total, rows: employees.map(row => ({
      ...employeeCells(row), branch: row.branch?.name ?? null, department: row.department?.name ?? null,
      designation: row.designation?.name ?? null, joined: row.joiningDate ? dateLabel(row.joiningDate) : null,
      status: row.active ? 'Active' : 'Inactive', employmentType: row.employmentType, manager: row.manager?.name ?? null,
    })) };
  }

  private async departments(tx: Tx, scope: Scope) {
    const groups = await tx.employee.groupBy({ by: ['departmentId'], where: scope.employee, _count: { _all: true } });
    const labels = await tx.department.findMany({ where: { companyId: scope.companyId }, select: { id: true, name: true } });
    const names = new Map(labels.map(row => [row.id, row.name]));
    return groups.map(group => ({ id: group.departmentId, department: names.get(group.departmentId ?? '') ?? 'Unassigned',
      employees: group._count._all })).sort((a, b) => a.department.localeCompare(b.department) || String(a.id).localeCompare(String(b.id)));
  }

  private async branches(tx: Tx, scope: Scope) {
    const groups = await tx.employee.groupBy({ by: ['branchId'], where: scope.employee, _count: { _all: true } });
    const labels = await tx.branch.findMany({ where: { companyId: scope.companyId }, select: { id: true, name: true } });
    const names = new Map(labels.map(row => [row.id, row.name]));
    return groups.map(group => ({ id: group.branchId, label: names.get(group.branchId ?? '') ?? 'Unassigned', value: group._count._all }))
      .sort((a, b) => a.label.localeCompare(b.label) || String(a.id).localeCompare(String(b.id)));
  }

  private async upcomingHolidays(tx: Tx, scope: Scope, now: Date, branchId: string | undefined, branchIds: string[]) {
    const start = dateValue(dateLabel(now));
    const date = { gte: start, lt: new Date(+start + 30 * 86_400_000) };
    const company = await tx.holiday.findMany({
      where: { companyId: scope.companyId, active: true, date },
      select: { id: true, date: true, name: true },
    });
    const revisions = await tx.branchWorkDate.findMany({
      where: { companyId: scope.companyId, date, branchId: { in: branchId ? [branchId] : branchIds } },
      orderBy: [{ revision: 'desc' }, { id: 'asc' }], distinct: ['branchId', 'date'],
      select: { id: true, date: true, kind: true, reason: true, branch: { select: { id: true, name: true } } },
    });
    return [
      ...company.map(row => ({ id: row.id, date: dateLabel(row.date), title: row.name, branch: null })),
      ...revisions.filter(row => row.kind === 'HOLIDAY').map(row => ({
        id: row.id, date: dateLabel(row.date), title: row.reason, branch: row.branch,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }

  private async distribution(tx: Tx, scope: Scope): Promise<Row[]> {
    const company = { companyId: scope.companyId };
    const select = { id: true, name: true } as const;
    const rows: Row[] = (await this.departments(tx, scope)).map(row =>
      ({ category: 'Department', name: row.department, count: row.employees }));
    const branches = await this.branches(tx, scope);
    const designations = await tx.designation.findMany({ where: company, select });
    const byDesignation = await tx.employee.groupBy({ by: ['designationId'], where: scope.employee, _count: { _all: true } });
    const type = await tx.employee.groupBy({ by: ['employmentType'], where: scope.employee, _count: { _all: true } });
    const status = await tx.employee.groupBy({ by: ['active'], where: scope.employee, _count: { _all: true } });
    rows.push(...branches.map(group => ({ category: 'Branch', name: group.label, count: group.value })),
      ...byDesignation.map(group => ({ category: 'Designation', name: designations.find(row => row.id === group.designationId)?.name ?? 'Unassigned', count: group._count._all })),
      ...type.map(group => ({ category: 'Employment type', name: group.employmentType ?? 'Unassigned', count: group._count._all })),
      ...status.map(group => ({ category: 'Employment status', name: group.active ? 'Active' : 'Inactive', count: group._count._all })));
    return rows.sort((a, b) => String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name)));
  }

  private attendanceBatch(tx: Tx, scope: Scope, window: Window) {
    return tx.attendanceRecord.findMany({ where: punches(scope), ...window,
      orderBy: [{ date: 'desc' }, { id: 'asc' }], select: attendanceSelection });
  }

  private async attendanceSummary(tx: Tx, scope: Scope): Promise<Row[]> {
    const groups = new Map<string, { person: ReturnType<typeof employeeCells>; month: string; present: number;
      observed: number; late: number; early: number }>();
    const now = new Date();
    await scan(window => this.attendanceBatch(tx, scope, window), row => {
      const month = dateLabel(row.date).slice(0, 7);
      const key = row.employeeId + ':' + month;
      const result = groups.get(key) ?? { person: employeeCells(row.employee), month,
        present: 0, observed: 0, late: 0, early: 0 };
      const facts = attendanceFacts(row, now);
      result.observed++;
      if (facts.checkIn) result.present++;
      if (facts.lateMinutes) result.late++;
      if (facts.earlyMinutes) result.early++;
      groups.set(key, result);
    });
    return [...groups.values()].sort((a, b) => b.month.localeCompare(a.month) || a.person.number.localeCompare(b.person.number))
      .map(({ person, observed, ...result }) => ({ ...person, ...result, working: null, absent: null, rate: ratio(result.present, observed) }));
  }

  private async daily(tx: Tx, scope: Scope, window: Window, view?: ReportQuery['attendanceView']) {
    const now = new Date();
    const where = view === 'PRESENT' || view === 'LATE' ? presence(scope) : punches(scope);
    const fetch = (part: Window) => tx.attendanceRecord.findMany({ where, ...part,
      orderBy: [{ date: 'desc' }, { id: 'asc' }], select: { ...attendanceSelection, id: true } });
    const items: Awaited<ReturnType<typeof fetch>> = [];
    let total = 0;
    if (view === 'LATE') {
      await scan(fetch, row => {
        if (!attendanceFacts(row, now).lateMinutes) return;
        if (total++ >= window.skip && items.length < window.take) items.push(row);
      });
    } else {
      items.push(...await fetch(window));
      total = await tx.attendanceRecord.count({ where });
    }
    const correction = items.length ? await tx.attendanceCorrection.findMany({
      where: { companyId: scope.companyId, recordId: { in: items.map(row => row.id) } },
      distinct: ['recordId'], orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      select: { recordId: true, status: true },
    }) : [];
    return { total, rows: items.map(row => {
      const facts = attendanceFacts(row, now);
      return { ...employeeCells(row.employee), date: dateLabel(row.date), checkIn: facts.checkIn?.toISOString() ?? null,
        checkOut: facts.checkOut?.toISOString() ?? null, source: row.source, status: facts.status,
        correction: correction.find(entry => entry.recordId === row.id)?.status ?? null,
        lateMinutes: facts.lateMinutes, workedMinutes: facts.workedMinutes };
    }) };
  }

  private async exceptions(tx: Tx, scope: Scope, window: Window, pending: boolean) {
    const now = new Date(), rows: Row[] = [];
    let total = 0;
    // Only retain the requested page while inspecting bounded batches of candidate rows.
    const where: Prisma.AttendanceRecordWhereInput = pending
      ? { ...punches(scope), corrections: { some: { status: 'PENDING' } } }
      : { ...punches(scope), OR: [
      { originalIn: null }, { originalOut: null }, { corrections: { some: {} } },
    ] };
    const fetch = (batch: Window) => tx.attendanceRecord.findMany({
      where, ...batch, orderBy: [{ date: 'desc' }, { id: 'asc' }],
      select: { ...attendanceSelection, id: true },
    });
    for (let skip = 0; ; skip += 250) {
      const batch = await fetch({ skip, take: 250 });
      const counts = batch.length ? await tx.attendanceCorrection.groupBy({
        by: ['recordId', 'status'], where: { companyId: scope.companyId, recordId: { in: batch.map(row => row.id) } },
        _count: { _all: true },
      }) : [];
      for (const row of batch) {
        const status = attendanceFacts(row, now).status;
        const related = counts.filter(entry => entry.recordId === row.id);
        if (!status.startsWith('MISSING_') && !related.length) continue;
        const index = total++;
        if (index < window.skip || rows.length >= window.take) continue;
        const count = (name: string) => related.find(entry => entry.status === name)?._count._all ?? 0;
        rows.push({ ...employeeCells(row.employee), date: dateLabel(row.date), status,
          pending: count('PENDING'), approved: count('APPROVED'), rejected: count('REJECTED') });
      }
      if (batch.length < 250) break;
    }
    return { rows, total };
  }

  private async utilization(tx: Tx, scope: Scope): Promise<Row[]> {
    const totals = (where: Prisma.LeaveLedgerWhereInput) => tx.leaveLedger.groupBy({
      where, by: ['employeeId', 'typeId', 'kind'], _sum: { days: true, halfDayOffset: true },
    });
    const where = ledger(scope);
    const groups = await totals(where);
    if (!groups.length) return [];
    const movement = await totals({ ...where, createdAt: { gte: scope.from, lt: scope.until } });
    const people = await tx.employee.findMany({
      where: { AND: [scope.employee, { id: { in: [...new Set(groups.map(row => row.employeeId))] } }] },
      select: { id: true, ...employeeName },
    });
    const types = await tx.leaveType.findMany({ where: { companyId: scope.companyId }, select: { id: true, name: true } });
    function byBalance(rows: typeof groups) {
      const entries = new Map<string, typeof groups>();
      for (const row of rows) {
        const key = row.employeeId + ':' + row.typeId;
        const batch = entries.get(key) ?? [];
        batch.push(row);
        entries.set(key, batch);
      }
      return entries;
    }
    const totalsFor = (rows: typeof groups) => leaveTotals(rows.map(row => ({ kind: row.kind, days: ledgerUnits(row._sum) / 2 })));
    const period = byBalance(movement);
    const names = new Map(people.map(person => [person.id, person]));
    const labels = new Map(types.map(type => [type.id, type.name]));
    return [...byBalance(groups)].flatMap(([key, batch]) => {
      const employee = names.get(batch[0].employeeId);
      if (!employee) return [];
      const closing = totalsFor(batch);
      const inPeriod = totalsFor(period.get(key) ?? []);
      return [{ ...employeeCells(employee), type: labels.get(batch[0].typeId) ?? null,
        opening: closing.remaining - inPeriod.remaining, periodAllocated: inPeriod.allocated,
        periodConsumed: inPeriod.consumed, ...closing }];
    }).sort((a, b) => a.number.localeCompare(b.number) || String(a.type).localeCompare(String(b.type)));
  }

  private async leaveRequests(tx: Tx, scope: Scope, window: Window, view?: ReportQuery['leaveView']) {
    const where: Prisma.LeaveRequestWhereInput = { ...leaves(scope),
      ...(view && { status: view === 'APPROVED' ? 'APPROVED' : { in: [...pendingLeaveStates] } }),
    };
    const rows = await tx.leaveRequest.findMany({ where, ...window, orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
      select: { employee: { select: employeeName }, policy: { select: { type: { select: { name: true } } } },
        startDate: true, endDate: true, portion: true, excludedDates: true, status: true,
        events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { toStatus: true, createdAt: true } } },
    });
    const total = await tx.leaveRequest.count({ where });
    return { total, rows: rows.map(row => ({
      ...employeeCells(row.employee), from: dateLabel(row.startDate), to: dateLabel(row.endDate),
      days: chargedUnits(row) / 2, inRange: chargedUnits(row, scope.from, scope.to) / 2,
      status: row.status, type: row.policy.type.name, history: row.events.map(event => event.toStatus + ' ' + event.createdAt.toISOString()).join('; '),
    })) };
  }

  private async departmentLeave(tx: Tx, scope: Scope): Promise<Row[]> {
    const departments = await this.departments(tx, scope);
    const counts = new Map(departments.map(row => [row.id, { department: row.department, employees: row.employees, approved: 0, pending: 0 }]));
    await scan(window => tx.leaveRequest.findMany({
      where: { ...leaves(scope), status: { in: [...activeLeave] } }, ...window, orderBy: { id: 'asc' },
      select: { status: true, employee: { select: { departmentId: true } },
        startDate: true, endDate: true, portion: true, excludedDates: true },
    }), row => {
      const stats = counts.get(row.employee.departmentId);
      if (!stats) return;
      if (row.status === 'APPROVED') stats.approved += chargedUnits(row, scope.from, scope.to) / 2;
      else stats.pending++;
    });
    return [...counts.values()];
  }

  private async selectedPeriod(tx: Tx, scope: Scope, id: string) {
    const period = await tx.payrollPeriod.findUnique({ where: { companyId_id: { companyId: scope.companyId, id } },
      select: { id: true, status: true } });
    if (!period) throw new NotFoundException();
    return period;
  }
  private async periodWhere(tx: Tx, scope: Scope, query: ReportQuery): Promise<Prisma.PayrollPeriodWhereInput> {
    if (query.periodId) await this.selectedPeriod(tx, scope, query.periodId);
    return { companyId: scope.companyId, ...(query.periodId ? { id: query.periodId }
      : { startDate: { lte: scope.to }, endDate: { gte: scope.from } }) };
  }
  private async payrollPeriods(tx: Tx, scope: Scope, query: ReportQuery, window: Window, history: boolean) {
    const where = await this.periodWhere(tx, scope, query);
    if (scope.filtered) where.records = { some: { companyId: scope.companyId, employee: scope.employee } };
    const periods = await tx.payrollPeriod.findMany({
      where, ...window, orderBy: [{ year: 'desc' }, { month: 'desc' }],
      select: { id: true, year: true, month: true, status: true, createdBy: true, approvedBy: true, lockedAt: true },
    });
    const total = await tx.payrollPeriod.count({ where });
    if (history) {
      const actors = periods.flatMap(period => period.approvedBy ? [period.createdBy, period.approvedBy] : [period.createdBy]);
      const users = await tx.user.findMany({ where: { companyId: scope.companyId, id: { in: actors } },
        select: { id: true, email: true } });
      const names = new Map(users.map(user => [user.id, user.email]));
      return { total, rows: periods.map(period => ({
        month: periodLabel(period), status: period.status, created: names.get(period.createdBy) ?? null,
        approved: names.get(period.approvedBy ?? '') ?? null, locked: period.lockedAt?.toISOString() ?? null,
      })) };
    }
    const summaries = await tx.payrollRecord.groupBy({
      where: { companyId: scope.companyId, employee: scope.employee, periodId: { in: periods.map(period => period.id) } },
      by: ['periodId'], _count: { _all: true }, _sum: { gross: true, net: true, fixedDeductions: true, unpaidDeduction: true },
    });
    return { total, rows: periods.map(period => {
      const row = summaries.find(summary => summary.periodId === period.id);
      return { month: periodLabel(period), status: period.status, count: row?._count._all ?? 0,
        gross: row?._sum.gross ?? 0, net: row?._sum.net ?? 0,
        deductions: (row?._sum.fixedDeductions ?? 0) + (row?._sum.unpaidDeduction ?? 0) };
    }) };
  }
  private async payrollRegister(tx: Tx, scope: Scope, query: ReportQuery, window: Window) {
    const where = { companyId: scope.companyId, employee: scope.employee, period: await this.periodWhere(tx, scope, query) };
    const rows = await tx.payrollRecord.findMany({
      where, ...window, orderBy: [{ period: { startDate: 'desc' } }, { id: 'asc' }],
      select: { employeeSnapshot: true, salarySnapshot: true, gross: true, net: true, fixedDeductions: true,
        unpaidDeduction: true, adjustment: true, period: { select: { year: true, month: true, status: true } } },
    });
    const total = await tx.payrollRecord.count({ where });
    return { total, rows: rows.map(row => {
      const employee = row.employeeSnapshot as { name: string; number: string; department: string | null };
      const salary = row.salarySnapshot as { basic: number; hra: number; otherEarnings: number };
      return { month: periodLabel(row.period), employee: employee.name, number: employee.number, department: employee.department,
        basic: salary.basic, hra: salary.hra, other: salary.otherEarnings, gross: row.gross, net: row.net,
        deductions: row.fixedDeductions + row.unpaidDeduction, fixed: row.fixedDeductions, unpaid: row.unpaidDeduction,
        adjustment: row.adjustment, status: row.period.status };
    }) };
  }
}

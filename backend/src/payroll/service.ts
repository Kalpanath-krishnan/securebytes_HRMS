import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole, write } from '../directory/scope';
import type { Prisma, PayrollPeriod, PayrollRecord, PayrollStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { calculate, dateLabel, dateValue, monthBounds, payableUnpaidDates } from './calculation';
import type { AdjustmentInput, AssignmentInput, PeriodInput, ReversalInput, StructureInput } from './dto';
import { effectivePunches } from '../attendance/policy';
import { paymentPreparationCsv, reconcile } from './reconciliation';

const preparation = ['Company Admin', 'HR'];
const finance = 'Finance';
function lookup(companyId: string, id: string) { return { companyId_id: { companyId, id } }; }

@Injectable()
export class PayrollService {
  constructor(private readonly db: PrismaService) {}

  private audit(tx: Prisma.TransactionClient, user: AuthIdentity, periodId: string, action: string, detail?: Prisma.InputJsonValue) {
    return tx.payrollEvent.create({ data: { companyId: user.companyId, periodId, action, actorId: user.id, detail } });
  }
  private async period(tx: Prisma.TransactionClient, companyId: string, id: string) {
    const period = await tx.payrollPeriod.findUnique({ where: lookup(companyId, id) });
    if (!period) throw new NotFoundException();
    return period;
  }

  structures(user: AuthIdentity) {
    requireRole(user, ...preparation);
    return this.db.salaryStructure.findMany({ where: { companyId: user.companyId },
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }] }).then(rows => rows.map(row =>
        ({ ...row, gross: row.basic + row.hra + row.otherEarnings })));
  }

  structure(user: AuthIdentity, input: StructureInput) {
    requireRole(user, ...preparation);
    if (input.basic + input.hra + input.otherEarnings <= 0 ||
      input.fixedDeductions > input.basic + input.hra + input.otherEarnings) throw new BadRequestException();
    return write(this.db, tx => tx.salaryStructure.create({
      data: { ...input, companyId: user.companyId, effectiveFrom: dateValue(input.effectiveFrom) },
    }));
  }

  activate(user: AuthIdentity, id: string, active: boolean) {
    requireRole(user, ...preparation);
    return write(this.db, tx => tx.salaryStructure.update({ where: lookup(user.companyId, id), data: { active } }));
  }

  assignments(user: AuthIdentity) {
    requireRole(user, ...preparation);
    return this.db.salaryAssignment.findMany({
      where: { companyId: user.companyId }, orderBy: [{ from: 'desc' }, { id: 'asc' }],
      include: { employee: { select: { name: true, employeeNumber: true } }, structure: { select: {
        name: true, effectiveFrom: true, basic: true, hra: true, otherEarnings: true, fixedDeductions: true,
      } } },
    });
  }

  assign(user: AuthIdentity, input: AssignmentInput) {
    requireRole(user, ...preparation);
    const companyId = user.companyId;
    const from = dateValue(input.from), to = input.to ? dateValue(input.to) : null;
    if (to && to < from) throw new BadRequestException();
    return write(this.db, async tx => {
      const employee = await tx.employee.findUnique({ where: lookup(companyId, input.employeeId), select: { active: true } });
      const structure = await tx.salaryStructure.findUnique({ where: lookup(companyId, input.structureId) });
      if (!employee || !structure) throw new NotFoundException();
      if (!employee.active || !structure.active || from < structure.effectiveFrom) throw new BadRequestException();
      const latest = await tx.salaryAssignment.findFirst({ where: { companyId, employeeId: input.employeeId },
        orderBy: { from: 'desc' } });
      if (latest && from <= latest.from) throw new ConflictException();
      if (latest && (!latest.to || latest.to >= from)) {
        await tx.salaryAssignment.update({ where: { id: latest.id }, data: { to: new Date(+from - 86_400_000) } });
      }
      return tx.salaryAssignment.create({ data: {
        companyId, employeeId: input.employeeId, structureId: input.structureId, from, to, assignedBy: user.id,
      } });
    });
  }

  create(user: AuthIdentity, input: PeriodInput) {
    requireRole(user, ...preparation);
    return write(this.db, async tx => {
      const period = await tx.payrollPeriod.create({ data: {
        ...input, ...monthBounds(input.year, input.month), companyId: user.companyId, createdBy: user.id,
      } });
      await this.audit(tx, user, period.id, 'CREATED');
      return period;
    });
  }

  periods(user: AuthIdentity) {
    requireRole(user, ...preparation, finance);
    return this.db.payrollPeriod.findMany({
      where: { companyId: user.companyId }, orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: { records: { select: { gross: true, net: true, fixedDeductions: true, unpaidDeduction: true } } },
    }).then(rows => rows.map(({ records, ...period }) => ({
      ...period, count: records.length, gross: records.reduce((n, r) => n + r.gross, 0),
      deductions: records.reduce((n, r) => n + r.fixedDeductions + r.unpaidDeduction, 0),
      net: records.reduce((n, r) => n + r.net, 0),
    })));
  }

  async register(user: AuthIdentity, id: string) {
    requireRole(user, ...preparation, finance);
    const where = lookup(user.companyId, id);
    const result = await this.db.payrollPeriod.findUnique({ where, include: {
      records: { orderBy: { id: 'asc' } }, events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    } });
    if (!result) throw new NotFoundException();
    const eligibleEmployees = result.records.filter(row => !row.adjustment && !row.reversesRecordId).map(row => row.employeeId);
    const reversalCandidates = preparation.includes(user.role.name) && result.status === 'PROCESSING' && eligibleEmployees.length
      ? await this.db.payrollRecord.findMany({
        where: { companyId: user.companyId, employeeId: { in: eligibleEmployees },
          period: { endDate: { lt: result.startDate }, status: 'LOCKED' },
          adjustment: { not: 0 }, reversesRecordId: null, reversedBy: { none: {} },
        }, orderBy: [{ period: { startDate: 'desc' } }, { id: 'asc' }],
        select: { id: true, employeeId: true, adjustment: true, period: { select: { year: true, month: true } } },
      }) : [];
    return { ...result, reconciliation: reconcile(result, result.records), reversalCandidates };
  }

  private async payrollRows(tx: Prisma.TransactionClient, period: PayrollPeriod) {
    const { companyId, id } = period;
    const { startDate, endDate, basicBasis } = period;
    const employees = await tx.employee.findMany({
      where: { companyId, active: true, OR: [{ joiningDate: null }, { joiningDate: { lte: endDate } }] },
      select: { id: true, name: true, employeeNumber: true, joiningDate: true,
        department: { select: { name: true } }, designation: { select: { name: true } },
        branch: { select: { id: true, name: true } } },
    });
    if (!employees.length || employees.some(e => e.joiningDate && e.joiningDate > startDate)) throw new BadRequestException();
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } });
    const salary = await tx.salaryAssignment.findMany({
      where: { companyId, from: { lte: startDate }, OR: [{ to: null }, { to: { gte: endDate } }] },
      include: { structure: true },
    });
    const attendance = await tx.attendanceRecord.findMany({
      where: { companyId, date: { gte: startDate, lte: endDate } },
      select: { id: true, employeeId: true, date: true, originalIn: true, originalOut: true,
        corrections: { where: { status: 'APPROVED' }, orderBy: { approvedRevision: 'desc' }, take: 1,
          select: { requestedIn: true, requestedOut: true, approvedRevision: true } } },
    });
    const unpaid = await tx.leaveRequest.findMany({
      where: { companyId, status: 'APPROVED', paid: false, startDate: { lte: endDate }, endDate: { gte: startDate } },
      select: { id: true, employeeId: true, startDate: true, endDate: true, excludedDates: true },
    });
    return employees.map(employee => {
      const assignments = salary.filter(item => item.employeeId === employee.id);
      if (assignments.length !== 1) throw new BadRequestException();
      const current = assignments[0], { basic, hra, otherEarnings, fixedDeductions, employerContribution, name } = current.structure;
      const completed = attendance.filter(row => {
        if (row.employeeId !== employee.id) return false;
        const punches = effectivePunches(row);
        return punches.checkIn !== null && punches.checkOut !== null;
      });
      const requests = unpaid.filter(row => row.employeeId === employee.id);
      const totals = calculate({ basic, hra, otherEarnings, fixedDeductions, startDate, endDate, basicBasis,
        unpaid: requests, present: completed.map(row => row.date) });
      return { companyId, periodId: id, employeeId: employee.id, ...totals, fixedDeductions,
        employeeSnapshot: { company: company.name, name: employee.name, number: employee.employeeNumber,
          department: employee.department?.name ?? null, designation: employee.designation?.name ?? null,
          branchId: employee.branch?.id ?? null, branch: employee.branch?.name ?? null },
        salarySnapshot: { assignmentId: current.id, name, basic, hra, otherEarnings, employerContribution, basicBasis,
          effectiveFrom: dateLabel(current.from), effectiveTo: current.to ? dateLabel(current.to) : null,
          templateEffectiveFrom: dateLabel(current.structure.effectiveFrom) },
        inputSnapshot: {
          attendance: completed.map(row => ({ recordId: row.id, date: dateLabel(row.date),
            approvedRevision: row.corrections[0]?.approvedRevision ?? null })).sort((a, b) => a.date.localeCompare(b.date)),
          unpaidRequests: requests.map(row => ({ requestId: row.id,
            chargedDates: [...payableUnpaidDates([row], startDate, endDate)].sort((a, b) => a - b)
              .map(day => dateLabel(new Date(day))) })),
          unpaidDates: [...payableUnpaidDates(requests, startDate, endDate)].sort((a, b) => a - b)
            .map(day => dateLabel(new Date(day))),
        },
      };
    });
  }

  preview(user: AuthIdentity, id: string) {
    requireRole(user, ...preparation);
    return this.db.$transaction(async tx => {
      const period = await this.period(tx, user.companyId, id);
      if (period.status !== 'DRAFT') throw new ConflictException();
      return (await this.payrollRows(tx, period)).map(row => ({
        ...row, id: row.employeeId, adjustment: 0, calculationStatus: 'PREVIEW',
      }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  generate(user: AuthIdentity, id: string) {
    requireRole(user, ...preparation);
    return write(this.db, async tx => {
      const companyId = user.companyId;
      const period = await this.period(tx, companyId, id);
      if (period.status !== 'DRAFT') throw new ConflictException();
      const rows = await this.payrollRows(tx, period);
      const result = await tx.payrollPeriod.update({ where: { ...lookup(companyId, id), status: 'DRAFT' },
        data: { status: 'PROCESSING' } });
      await tx.payrollRecord.createMany({ data: rows });
      await this.audit(tx, user, id, 'GENERATED', { employees: rows.length });
      return result;
    });
  }

  transition(user: AuthIdentity, id: string, next: 'REVIEWED' | 'APPROVED' | 'LOCKED') {
    requireRole(user, ...(next === 'APPROVED' ? [finance] : preparation));
    const from: PayrollStatus = { REVIEWED: 'PROCESSING', APPROVED: 'REVIEWED', LOCKED: 'APPROVED' }[next] as PayrollStatus;
    return write(this.db, async tx => {
      const period = await this.period(tx, user.companyId, id);
      if (period.status !== from) throw new ConflictException();
      if (next === 'APPROVED') {
        const preparedByActor = await tx.payrollEvent.findFirst({ where: {
          companyId: user.companyId, periodId: id, actorId: user.id,
          action: { in: ['CREATED', 'GENERATED', 'ADJUSTED', 'REVERSAL_STAGED', 'REVERSAL_REMOVED', 'REVIEWED'] },
        }, select: { id: true } });
        const subject = await tx.payrollRecord.findFirst({ where: {
          companyId: user.companyId, periodId: id, employee: { user: { id: user.id } },
        }, select: { id: true } });
        if (preparedByActor || subject) throw new ForbiddenException();
      }
      const records = await tx.payrollRecord.findMany({ where: { companyId: user.companyId, periodId: id } });
      if (!records.length || reconcile(period, records).discrepancies.length) throw new ConflictException();
      const result = await tx.payrollPeriod.update({
        where: { ...lookup(user.companyId, id), status: from },
        data: { status: next,
          ...(next === 'REVIEWED' ? { reviewedBy: user.id }
            : next === 'APPROVED' ? { approvedBy: user.id } : { lockedAt: new Date() }) },
      });
      await this.audit(tx, user, id, next);
      return result;
    });
  }

  adjust(user: AuthIdentity, id: string, recordId: string, input: AdjustmentInput) {
    requireRole(user, ...preparation);
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const period = await this.period(tx, companyId, id);
      if (period.status !== 'PROCESSING') throw new ConflictException();
      const row = await tx.payrollRecord.findFirst({ where: { companyId, periodId: id, id: recordId } });
      if (!row) throw new NotFoundException();
      if (row.reversesRecordId) throw new ConflictException();
      if (input.priorRecordId && !await tx.payrollRecord.findFirst({ where: {
        id: input.priorRecordId, companyId, employeeId: row.employeeId,
        period: { status: 'LOCKED', endDate: { lt: period.startDate } },
      }, select: { id: true } })) throw new NotFoundException();
      const updated = await this.writeAdjustment(tx, row, input.amount, null);
      await this.audit(tx, user, id, 'ADJUSTED', { recordId, amount: input.amount, priorAmount: row.adjustment,
        reason: input.reason, priorRecordId: input.priorRecordId ?? null });
      return updated;
    });
  }

  private writeAdjustment(tx: Prisma.TransactionClient, row: PayrollRecord, adjustment: number, reversesRecordId: string | null) {
    const net = row.gross - row.fixedDeductions - row.unpaidDeduction + adjustment;
    if (net < 0 || net > 2147483647) throw new BadRequestException();
    return tx.payrollRecord.update({ where: { id: row.id, companyId: row.companyId, periodId: row.periodId },
      data: { adjustment, net, reversesRecordId } });
  }

  reverseAdjustment(user: AuthIdentity, periodId: string, recordId: string, input: ReversalInput) {
    requireRole(user, ...preparation);
    const { companyId } = user;
    return write(this.db, async tx => {
      const period = await this.period(tx, companyId, periodId);
      if (period.status !== 'PROCESSING') throw new ConflictException();
      const row = await tx.payrollRecord.findFirst({ where: { companyId, periodId, id: recordId } });
      if (!row) throw new NotFoundException();
      if (row.adjustment || row.reversesRecordId) throw new ConflictException();
      const prior = await tx.payrollRecord.findFirst({
        where: { companyId, id: input.priorRecordId, employeeId: row.employeeId,
          period: { status: 'LOCKED', endDate: { lt: period.startDate } } },
        select: { id: true, periodId: true, adjustment: true, reversesRecordId: true },
      });
      if (!prior) throw new NotFoundException();
      if (!prior.adjustment || prior.reversesRecordId) throw new BadRequestException();
      const result = await this.writeAdjustment(tx, row, -prior.adjustment, prior.id);
      await this.audit(tx, user, periodId, 'REVERSAL_STAGED', {
        recordId, priorRecordId: prior.id, priorPeriodId: prior.periodId,
        amount: -prior.adjustment, reason: input.reason,
      });
      return result;
    });
  }

  removeReversal(user: AuthIdentity, periodId: string, recordId: string, reason: string) {
    requireRole(user, ...preparation);
    const { companyId } = user;
    return write(this.db, async tx => {
      const period = await this.period(tx, companyId, periodId);
      if (period.status !== 'PROCESSING') throw new ConflictException();
      const row = await tx.payrollRecord.findFirst({ where: { companyId, periodId, id: recordId } });
      if (!row) throw new NotFoundException();
      if (!row.reversesRecordId) throw new ConflictException();
      const result = await this.writeAdjustment(tx, row, 0, null);
      await this.audit(tx, user, periodId, 'REVERSAL_REMOVED', {
        recordId, priorRecordId: row.reversesRecordId, removedAmount: row.adjustment, reason,
      });
      return result;
    });
  }

  bankPreparation(user: AuthIdentity, periodId: string) {
    requireRole(user, ...preparation, finance);
    const { companyId } = user;
    return write(this.db, async tx => {
      const period = await this.period(tx, companyId, periodId);
      if (period.status !== 'LOCKED') throw new ConflictException();
      const records = await tx.payrollRecord.findMany({ where: { companyId, periodId }, take: 5001 });
      if (!records.length || records.length > 5000 || reconcile(period, records).discrepancies.length)
        throw new ConflictException();
      const month = dateLabel(period.startDate).slice(0, 7);
      const output = paymentPreparationCsv(month, records);
      await this.audit(tx, user, periodId, 'BANK_PREPARATION_EXPORTED', { rows: output.rows, net: output.net });
      return { ...output, month };
    });
  }

  payslips(user: AuthIdentity, id?: string) {
    requireRole(user, 'Employee');
    return this.db.payrollRecord.findMany({
      where: { companyId: user.companyId, id, period: { status: 'LOCKED' }, employee: { user: { id: user.id } } },
      orderBy: [{ period: { startDate: 'desc' } }, { id: 'asc' }],
      omit: { inputSnapshot: true, reversesRecordId: true },
      include: { period: { select: { year: true, month: true, lockedAt: true } } },
    });
  }

  async payslip(user: AuthIdentity, id: string) {
    const [record] = await this.payslips(user, id);
    if (!record) throw new NotFoundException();
    return record;
  }
}

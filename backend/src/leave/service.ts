import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity, LeaveErrorCode, LeavePreview } from '../../../shared/api-contracts';
import { LeaveFailure } from '../api-errors';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { policyAt } from './config';
import type { ApplyInput, DateQuery, DecisionInput, LedgerInput, LedgerQuery, PreviewInput, RequestQuery } from './dto';
import { chargedUnits, encodeUnits, ledgerDays, ledgerUnits, overlap, requestDays } from './duration';
import { holidayDates } from './holidays';
import { canUseLeave, dateValue, decisionStatus, employeeScope, isAdmin, resultPage, separateReviewer,
  todayUtc, wholeDays } from './rules';

const activeStatuses = ['PENDING_MANAGER', 'PENDING_HR', 'APPROVED'] as const;
const details = {
  policy: { include: { type: { select: { id: true, name: true } } } },
  employee: { select: { id: true, name: true, employeeNumber: true } },
  events: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
} satisfies Prisma.LeaveRequestInclude;

function dates(query: DateQuery) {
  const from = query.from ? dateValue(query.from) : undefined;
  const to = query.to ? dateValue(query.to) : undefined;
  if (from && to && from > to) throw new BadRequestException();
  return { startDate: { lte: to }, endDate: { gte: from } };
}

async function remaining(db: Prisma.TransactionClient, companyId: string, employeeId: string, typeId: string) {
  const total = await db.leaveLedger.aggregate({
    where: { companyId, employeeId, typeId }, _sum: { days: true, halfDayOffset: true },
  });
  return ledgerUnits(total._sum);
}

@Injectable()
export class LeaveService {
  constructor(private readonly db: PrismaService) {}

  private async employee(db: Prisma.TransactionClient, user: AuthIdentity, id?: string) {
    canUseLeave(user);
    const where = id ? { ...employeeScope(user), id } : { companyId: user.companyId, user: { id: user.id } };
    const employee = await db.employee.findFirst({
      where, select: { id: true, active: true, employmentType: true, managerId: true, branchId: true },
    });
    if (!employee) throw new NotFoundException();
    return employee;
  }

  private async plan(tx: Prisma.TransactionClient, user: AuthIdentity, input: PreviewInput) {
    const companyId = user.companyId;
    const startDate = dateValue(input.startDate), endDate = dateValue(input.endDate);
    const days = wholeDays(startDate, endDate);
    const employee = await this.employee(tx, user);
    const employeeId = employee.id;
    const type = await tx.leaveType.findUnique({ where: { companyId_id: { companyId, id: input.typeId } } });
    if (!type) throw new NotFoundException();
    const policy = await policyAt(tx, companyId, type.id, startDate, employee.branchId);
    const portion = input.portion ?? 'FULL';
    const holidays = await holidayDates(tx, companyId, employee.branchId ? [employee.branchId] : [], startDate, endDate);
    const excludedDates = policy?.excludeHolidays ? [...new Set(holidays.map(item => +item.date))].sort((a, b) => a - b)
      .map(value => new Date(value)) : [];
    const span = { startDate, endDate, portion, excludedDates };
    const units = chargedUnits(span);
    const issues: LeaveErrorCode[] = [];
    if (!employee.active || !type.active || !policy || !units ||
      (policy.employmentType && policy.employmentType !== employee.employmentType) ||
      (portion !== 'FULL' && (!policy.allowHalfDay || !type.paid || days !== 1))) issues.push('LEAVE_INELIGIBLE');
    if (!employee.managerId || !await tx.user.findFirst({
        where: { companyId, employeeId: employee.managerId, id: { not: user.id },
          passwordHash: { not: null }, employee: { active: true }, role: { name: 'Manager' } },
        select: { id: true },
      })) issues.push('LEAVE_APPROVER_UNAVAILABLE');
    const candidates = await tx.leaveRequest.findMany({ where: {
        companyId, employeeId, status: { in: [...activeStatuses] },
        startDate: { lte: endDate }, endDate: { gte: startDate },
      }, select: { startDate: true, endDate: true, portion: true, excludedDates: true } });
    if (candidates.some(row => overlap(row, span))) issues.push('LEAVE_OVERLAP');
    const balance = type.paid ? await remaining(tx, companyId, employeeId, type.id) : null;
    if (balance !== null && balance < units) issues.push('LEAVE_INSUFFICIENT_BALANCE');
    return { employeeId, type, policy, span, days, units, balance, holidays, issues };
  }

  preview(user: AuthIdentity, input: PreviewInput): Promise<LeavePreview> {
    return this.db.$transaction(async tx => {
      const plan = await this.plan(tx, user, input);
      const label = (date: Date) => date.toISOString().slice(0, 10);
      return { days: plan.units / 2, calendarDays: plan.days, portion: plan.span.portion,
        excludedDates: plan.span.excludedDates.map(label), remaining: plan.balance === null ? null : plan.balance / 2,
        holidays: plan.holidays.map(holiday => ({ ...holiday, date: label(holiday.date) })), issues: plan.issues };
    }, { isolationLevel: 'RepeatableRead' });
  }

  calendar(user: AuthIdentity, query: DateQuery) {
    requireRole(user, 'Employee', 'Manager');
    if (!query.from || !query.to) throw new BadRequestException();
    const from = dateValue(query.from), to = dateValue(query.to);
    if (wholeDays(from, to) > 366) throw new BadRequestException();
    const companyId = user.companyId;
    const employee = user.role.name === 'Manager'
      ? { companyId, manager: { user: { id: user.id } } }
      : { companyId, user: { id: user.id } };
    return this.db.$transaction(async tx => {
      const people = await tx.employee.findMany({ where: employee, select: { branchId: true } });
      const holidays = await holidayDates(tx, companyId, [...new Set(people.flatMap(row => row.branchId ? [row.branchId] : []))], from, to);
      const requests = await tx.leaveRequest.findMany({
        where: { companyId, employee, ...dates(query),
          status: user.role.name === 'Manager' ? 'APPROVED' : { in: [...activeStatuses] } },
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        select: { id: true, employee: { select: { name: true } }, startDate: true, endDate: true,
          portion: true, status: true, excludedDates: true },
      });
      const label = (date: Date) => date.toISOString().slice(0, 10);
      return {
        holidays: holidays.map(holiday => ({ ...holiday, date: label(holiday.date) })),
        entries: requests.flatMap(row => {
          const days = chargedUnits(row, from, to) / 2;
          if (!days) return [];
          return [{ id: row.id, employee: row.employee.name, status: row.status, portion: row.portion, days,
            startDate: label(new Date(Math.max(+row.startDate, +from))),
            endDate: label(new Date(Math.min(+row.endDate, +to))),
            excludedDates: row.excludedDates.filter(day => day >= from && day <= to).map(label) }];
        }),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  apply(user: AuthIdentity, input: ApplyInput) {
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const { employeeId, type, policy, span, days, issues } = await this.plan(tx, user, input);
      if (issues[0]) throw new LeaveFailure(issues[0]);
      if (!policy) throw new LeaveFailure('LEAVE_INELIGIBLE');
      const request = await tx.leaveRequest.create({ data: {
        companyId, employeeId, typeId: type.id, policyId: policy.id, ...span, days,
        paid: type.paid, reason: input.reason, submittedBy: user.id,
      } });
      await tx.leaveEvent.create({ data: { companyId, requestId: request.id, actorId: user.id, toStatus: 'PENDING_MANAGER' } });
      return requestDays(request);
    });
  }

  private async requestWhere(user: AuthIdentity, query: RequestQuery): Promise<Prisma.LeaveRequestWhereInput> {
    if (query.employeeId) await this.employee(this.db, user, query.employeeId);
    return { companyId: user.companyId, employee: { ...employeeScope(user), id: query.employeeId },
      ...dates(query), status: query.status };
  }

  async list(user: AuthIdentity, query: RequestQuery, reviewQueue = false) {
    const where = await this.requestWhere(user, query);
    if (reviewQueue) {
      requireRole(user, 'Manager', 'HR', 'Company Admin');
      where.status = user.role.name === 'Manager' ? 'PENDING_MANAGER' : 'PENDING_HR';
      if (user.role.name === 'Manager') where.employee = {
        companyId: user.companyId, id: query.employeeId, manager: { active: true, user: { id: user.id } },
      };
    }
    const [rows, count] = await this.db.$transaction([
      this.db.leaveRequest.findMany({ where, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        include: { employee: details.employee } }),
      this.db.leaveRequest.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(rows.map(requestDays), query, count);
  }

  async detail(user: AuthIdentity, id: string) {
    const request = await this.db.leaveRequest.findFirst({
      where: { id, companyId: user.companyId, employee: employeeScope(user) }, include: details,
    });
    if (!request) throw new NotFoundException();
    return requestDays(request);
  }

  decide(user: AuthIdentity, id: string, input: DecisionInput) {
    requireRole(user, 'Company Admin', 'HR', 'Manager');
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const employee = user.role.name === 'Manager'
        ? { companyId, manager: { active: true, user: { id: user.id } } } : { companyId };
      const request = await tx.leaveRequest.findFirst({
        where: { id, companyId, employee },
        include: { policy: { select: { approval: true } },
          employee: { select: { user: { select: { id: true } } } }, events: true },
      });
      if (!request) throw new NotFoundException();
      separateReviewer(user.id, request.employee.user?.id, request.submittedBy);
      const status = request.status;
      if (status !== 'PENDING_MANAGER' && status !== 'PENDING_HR') throw new ConflictException();
      if ((status === 'PENDING_MANAGER' && user.role.name !== 'Manager') ||
        (status === 'PENDING_HR' && !isAdmin(user))) throw new ForbiddenException();
      if (status === 'PENDING_HR' && request.events.some(event =>
        event.toStatus === 'PENDING_HR' && event.actorId === user.id)) throw new ForbiddenException();

      const next = decisionStatus(status, request.policy.approval, input.decision);
      if (next === 'APPROVED' && request.paid) {
        const units = chargedUnits(request);
        if (await remaining(tx, companyId, request.employeeId, request.typeId) < units)
          throw new LeaveFailure('LEAVE_INSUFFICIENT_BALANCE');
        await tx.leaveLedger.create({ data: {
          companyId, requestId: id, employeeId: request.employeeId, typeId: request.typeId,
          kind: 'CONSUMPTION', ...encodeUnits(-units), actorId: user.id, reason: input.reason,
        } });
      }
      return this.transition(tx, user, id, status, next, input.reason);
    });
  }

  cancel(user: AuthIdentity, id: string, reason: string) {
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const request = await tx.leaveRequest.findFirst({
        where: { id, companyId, employee: employeeScope(user) },
        include: { employee: { select: { user: { select: { id: true } } } } },
      });
      if (!request) throw new NotFoundException();
      const status = request.status;
      if (status !== 'PENDING_MANAGER' && status !== 'PENDING_HR' && status !== 'APPROVED')
        throw new ConflictException();
      if (status === 'APPROVED' ? !isAdmin(user) : request.employee.user?.id !== user.id)
        throw new ForbiddenException();
      if (status === 'APPROVED' && request.paid) {
        const consumed = await tx.leaveLedger.findUniqueOrThrow({
          where: { companyId_requestId_kind: { companyId, requestId: id, kind: 'CONSUMPTION' } },
        });
        await tx.leaveLedger.create({ data: {
          companyId, requestId: id, employeeId: request.employeeId, typeId: request.typeId,
          kind: 'RESTORATION', ...encodeUnits(-ledgerUnits(consumed)), actorId: user.id, reason,
        } });
      }
      return this.transition(tx, user, id, status, 'CANCELLED', reason);
    });
  }

  private async transition(tx: Prisma.TransactionClient, user: AuthIdentity, id: string,
    fromStatus: Prisma.LeaveRequestGetPayload<object>['status'],
    toStatus: Prisma.LeaveRequestGetPayload<object>['status'], comment: string) {
    const companyId = user.companyId;
    const result = await tx.leaveRequest.updateMany({ where: { companyId, id, status: fromStatus },
      data: { status: toStatus } });
    if (result.count !== 1) throw new ConflictException();
    await tx.leaveEvent.create({ data: { companyId, requestId: id, actorId: user.id, fromStatus, toStatus, comment } });
    const updated = await tx.leaveRequest.findUniqueOrThrow({ where: { companyId_id: { companyId, id } }, include: details });
    return requestDays(updated);
  }

  async balances(user: AuthIdentity, id?: string) {
    const { id: employeeId } = await this.employee(this.db, user, id);
    const companyId = user.companyId;
    return this.db.$transaction(async tx => {
      const types = await tx.leaveType.findMany({ where: { companyId, paid: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, active: true } });
      const totals = await tx.leaveLedger.groupBy({
        by: ['typeId', 'kind'], where: { companyId, employeeId }, _sum: { days: true, halfDayOffset: true },
      });
      return types.map(type => {
        const entries = totals.filter(bucket => bucket.typeId === type.id);
        return { employeeId, type,
          remaining: entries.reduce((sum, entry) => sum + ledgerUnits(entry._sum), 0) / 2,
          byKind: Object.fromEntries(entries.map(entry => [entry.kind, ledgerUnits(entry._sum) / 2])),
        };
      });
    }, { isolationLevel: 'RepeatableRead' });
  }

  async ledger(user: AuthIdentity, query: LedgerQuery, id?: string) {
    const employee = await this.employee(this.db, user, id);
    const where = { companyId: user.companyId, employeeId: employee.id, typeId: query.typeId };
    const [entries, count] = await this.db.$transaction([
      this.db.leaveLedger.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.leaveLedger.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(entries.map(ledgerDays), query, count);
  }

  adjust(user: AuthIdentity, id: string, input: LedgerInput) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const employee = await this.employee(tx, user, id);
      const employeeId = employee.id;
      const typeId = input.typeId;
      const type = await tx.leaveType.findUnique({ where: { companyId_id: { companyId, id: typeId } } });
      if (!type) throw new NotFoundException();
      const units = input.days * 2;
      if (!type.paid || !units || !Number.isSafeInteger(units) || (input.kind !== 'ADJUSTMENT' && units < 0))
        throw new BadRequestException();
      const where = { companyId, employeeId, typeId };
      if (input.kind === 'OPENING' && await tx.leaveLedger.findFirst({ where, select: { id: true } }))
        throw new ConflictException();
      if (input.kind === 'CARRY_FORWARD' && !(await policyAt(tx, companyId, typeId, todayUtc(), employee.branchId))?.allowCarryForward)
        throw new BadRequestException();
      if (await remaining(tx, companyId, employeeId, typeId) + units < 0) throw new LeaveFailure('LEAVE_INSUFFICIENT_BALANCE');
      const entry = await tx.leaveLedger.create({
        data: { ...where, kind: input.kind, ...encodeUnits(units), actorId: user.id, reason: input.reason },
      });
      return ledgerDays(entry);
    });
  }

  async unpaid(user: AuthIdentity, query: DateQuery) {
    requireRole(user, 'Company Admin', 'HR');
    if (!query.from || !query.to) throw new BadRequestException();
    const where = { companyId: user.companyId, paid: false, status: 'APPROVED' as const, ...dates(query) };
    const [rows, count] = await this.db.$transaction([
      this.db.leaveRequest.findMany({ where, orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        select: { id: true, employeeId: true, typeId: true, policyId: true,
          startDate: true, endDate: true, days: true, portion: true, excludedDates: true } }),
      this.db.leaveRequest.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(rows.map(requestDays), query, count);
  }
}

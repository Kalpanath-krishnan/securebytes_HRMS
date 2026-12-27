import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import type { AuthIdentity, AttendanceCoverage } from '../../../shared/api-contracts';
import { employeeScope } from './access';
import { chargedUnits, type LeaveSpan } from '../leave/duration';
import { dateLabel, dateValue, localDay, shiftEnded, type Schedule } from './policy';

const dayMs = 86_400_000;
type State = { branchId: string | null; active: boolean };
type History = { createdAt: Date; current: Prisma.JsonValue };
type Assignment = { effectiveFrom: Date; schedule: Prisma.JsonValue };

export function workDateRange(from?: string, to?: string) {
  if (!from || !to) throw new BadRequestException();
  const start = dateValue(from), end = dateValue(to);
  if (![+start, +end].every(Number.isFinite) || from.startsWith('0000-') || to.startsWith('0000-')
    || +start > +end || +end - +start > 365 * dayMs) throw new BadRequestException();
  return { start, end };
}

function state(snapshot: Prisma.JsonValue): State | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const { active, branchId } = snapshot;
  if (typeof active !== 'boolean' || (typeof branchId !== 'string' && branchId !== null)) return null;
  return { active, branchId };
}

function equalState(a: State | null, b: State | null) {
  return a?.active === b?.active && a?.branchId === b?.branchId;
}

function knownState(timeline: { date: Date; state: State | null }[], day: Date) {
  let before: State | null = null;
  for (const event of timeline) {
    if (+event.date > +day) break;
    if (+event.date === +day) {
      // An actual branch or status change during a work date makes that date ambiguous.
      if (!equalState(before, event.state)) return null;
    } else {
      before = event.state;
    }
  }
  return before;
}

export const calendarKey = (branchId: string, date: Date) => branchId + ':' + dateLabel(date);

// All counters are employee-days; presence and approved leave are evidence,
// independent of the calendar classification. Missing evidence is not absence.
export function emptyCoverage(): AttendanceCoverage {
  return { recordedPresenceDays: 0, approvedLeaveDays: 0, scheduledWorkdays: 0, holidayDays: 0,
    offDays: 0, unknownScheduleDays: 0, unaccountedWorkdays: 0, confirmedAbsences: null };
}

export function accumulateCoverage(total: AttendanceCoverage, input: {
  start: Date; end: Date; now: Date; joiningDate: Date | null;
  history: History[]; shifts: Assignment[]; leave: LeaveSpan[]; presentDates: Set<string>;
  calendar: ReadonlyMap<string, 'WORKDAY' | 'HOLIDAY' | 'OFF_DAY'>;
}) {
  const { start, end, now, joiningDate, history, shifts, leave, presentDates, calendar } = input;
  const timelines = new Map<string, { date: Date; state: State | null }[]>();
  let shiftIndex = -1;
  for (let day = +start; day <= +end; day += dayMs) {
    const date = new Date(day);
    const present = presentDates.has(dateLabel(date));
    const leaveUnits = Math.min(2, leave.reduce((sum, entry) => sum + chargedUnits(entry, date, date), 0));
    if (present) total.recordedPresenceDays++;
    total.approvedLeaveDays += leaveUnits / 2;
    if (joiningDate && day < +joiningDate) continue;

    while (shiftIndex + 1 < shifts.length && +shifts[shiftIndex + 1].effectiveFrom <= day) shiftIndex++;
    const schedule = shifts[shiftIndex]?.schedule as Schedule | undefined;
    if (!schedule) {
      total.unknownScheduleDays++;
      continue;
    }
    let timeline = timelines.get(schedule.timeZone);
    if (!timeline) {
      timeline = history.map(event => ({ date: localDay(event.createdAt, schedule.timeZone), state: state(event.current) }));
      timelines.set(schedule.timeZone, timeline);
    }
    const assignment = knownState(timeline, date);
    if (assignment?.active === false) continue;
    const kind = assignment?.branchId ? calendar.get(calendarKey(assignment.branchId, date)) : undefined;
    if (!kind) total.unknownScheduleDays++;
    else if (kind === 'HOLIDAY') total.holidayDays++;
    else if (kind === 'OFF_DAY') total.offDays++;
    else {
      total.scheduledWorkdays++;
      if (!present && leaveUnits < 2 && shiftEnded(date, schedule, now)) total.unaccountedWorkdays++;
    }
  }
}

export async function calendarCoverage(tx: Prisma.TransactionClient, user: AuthIdentity, params: {
  employeeId?: string; start: Date; end: Date; now: Date; presentByEmployee: Map<string, Set<string>>;
}) {
  const { employeeId, start, end, now, presentByEmployee } = params;
  const companyId = user.companyId;
  const where = employeeScope(user, employeeId);
  const calendar = new Map<string, 'WORKDAY' | 'HOLIDAY' | 'OFF_DAY'>();
  const entries = await tx.branchWorkDate.findMany({
    where: { companyId, date: { gte: start, lte: end } },
    orderBy: [{ revision: 'desc' }, { id: 'asc' }],
    select: { branchId: true, date: true, kind: true },
  });
  for (const entry of entries) {
    const key = calendarKey(entry.branchId, entry.date);
    if (!calendar.has(key)) calendar.set(key, entry.kind);
  }

  const total = emptyCoverage();
  const take = 100;
  for (let skip = 0; ; skip += take) {
    const employees = await tx.employee.findMany({
      where, skip, take, orderBy: { id: 'asc' },
      select: { id: true, joiningDate: true },
    });
    if (!employees.length) {
      if (!skip && employeeId) throw new NotFoundException();
      break;
    }
    const owners = { companyId, employeeId: { in: employees.map(row => row.id) } };
    const history = await tx.employeeAssignmentHistory.findMany({
      where: { ...owners, createdAt: { lt: new Date(+end + 2 * dayMs) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { employeeId: true, createdAt: true, current: true },
    });
    const shifts = await tx.shiftAssignment.findMany({
      where: { ...owners, effectiveFrom: { lte: end } }, orderBy: { effectiveFrom: 'asc' },
      select: { employeeId: true, effectiveFrom: true, schedule: true },
    });
    const leave = await tx.leaveRequest.findMany({
      where: { ...owners, status: 'APPROVED', startDate: { lte: end }, endDate: { gte: start } },
      select: { employeeId: true, startDate: true, endDate: true, portion: true, excludedDates: true },
    });
    for (const employee of employees) {
      accumulateCoverage(total, {
        start, end, now, joiningDate: employee.joiningDate,
        history: history.filter(row => row.employeeId === employee.id),
        shifts: shifts.filter(row => row.employeeId === employee.id),
        leave: leave.filter(row => row.employeeId === employee.id),
        presentDates: presentByEmployee.get(employee.id) ?? new Set(),
        calendar,
      });
    }
    if (employees.length < take) break;
  }
  return total;
}

import { notFound, redirect } from 'next/navigation';
import type { ApiPage, AttendanceAssignment, AttendanceCorrection, AttendanceRecord,
  AttendanceSchedule, AttendanceShift, AttendanceSummary, EmployeeProfile } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { employees, envelope, uuid } from '../directory/data';

export const roles = ['Company Admin', 'HR', 'Manager', 'Employee'];
export const statuses = { OPEN: 'Checked in', COMPLETE: 'Complete',
  MISSING_CHECK_IN: 'Missing check-in', MISSING_CHECK_OUT: 'Missing checkout' };
export const adminOrHr = (role: string) => role === 'Company Admin' || role === 'HR';

export async function attendanceUser() {
  const user = await identity();
  if (!roles.includes(user.role.name)) notFound();
  return user;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}
const strings = (value: Record<string, unknown>, fields: string[]) => fields.every(k => typeof value[k] === 'string');
const counts = (value: Record<string, unknown>, fields: string[]) => fields.every(k => Number.isSafeInteger(value[k]));
const optionalText = (value: Record<string, unknown>, fields: string[]) =>
  fields.every(k => value[k] === null || typeof value[k] === 'string');

function schedule(value: unknown): value is AttendanceSchedule {
  return object(value) && strings(value, ['name', 'startTime', 'endTime', 'timeZone'])
    && counts(value, ['graceMinutes', 'breakMinutes']) && typeof value.allowRemote === 'boolean';
}
export function shift(value: unknown): value is AttendanceShift {
  return schedule(value) && 'id' in value && typeof value.id === 'string'
    && 'active' in value && typeof value.active === 'boolean';
}
export function assignment(value: unknown): value is AttendanceAssignment {
  return object(value) && strings(value, ['id', 'shiftId', 'effectiveFrom']) && schedule(value.schedule);
}
export function attendanceRecord(value: unknown): value is AttendanceRecord {
  return object(value) && strings(value, ['id', 'date']) && schedule(value.schedule)
    && typeof value.remote === 'boolean' && object(value.employee)
    && strings(value.employee, ['id', 'name', 'employeeNumber'])
    && typeof value.status === 'string' && Object.hasOwn(statuses, value.status)
    && ['SELF_SERVICE', 'CORRECTION'].includes(String(value.source))
    && optionalText(value, ['notes', 'originalIn', 'originalOut', 'checkIn', 'checkOut'])
    && counts(value, ['scheduledMinutes'])
    && ['lateMinutes', 'earlyMinutes', 'grossMinutes', 'workedMinutes']
      .every(k => value[k] === null || Number.isSafeInteger(value[k]));
}
function correction(value: unknown): value is AttendanceCorrection {
  return object(value) && strings(value, ['id', 'requestedAt', 'requestedBy', 'reason', 'requestedIn'])
    && ['PENDING', 'APPROVED', 'REJECTED'].includes(String(value.status))
    && optionalText(value, ['originalIn', 'originalOut', 'baselineIn', 'baselineOut', 'requestedOut',
      'decidedAt', 'decidedBy', 'decisionReason'])
    && object(value.record) && strings(value.record, ['employeeId', 'date']);
}
function summary(value: unknown): value is AttendanceSummary {
  return object(value) && counts(value, ['records', 'complete', 'open', 'missingCheckIn',
    'missingCheckOut', 'late', 'early', 'workedMinutes', 'scheduledMinutes'])
    && object(value.coverage) && typeof value.coverage.approvedLeaveDays === 'number'
    && counts(value.coverage, ['recordedPresenceDays', 'scheduledWorkdays',
      'holidayDays', 'offDays', 'unknownScheduleDays', 'unaccountedWorkdays']) && value.coverage.confirmedAbsences === null;
}
const collection = <T,>(valid: (value: unknown) => value is T) =>
  (value: unknown): value is T[] => Array.isArray(value) && value.every(valid);
const pageOf = <T,>(valid: (value: unknown) => value is T) =>
  (value: unknown): value is ApiPage<T> => object(value) && collection(valid)(value.data)
    && object(value.pagination) && counts(value.pagination, ['page', 'pageSize', 'totalPages', 'totalItems']);

async function read<T>(path: Parameters<typeof authenticatedApi>[0], valid: (value: unknown) => value is T) {
  const result = await authenticatedApi(path, valid);
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Attendance service unavailable');
}
export const records = (query: URLSearchParams) => read(`attendance?${query}`, pageOf(attendanceRecord));
export const corrections = (query: URLSearchParams) => read(`attendance/corrections?${query}`, pageOf(correction));
export const attendanceSummary = async (query: URLSearchParams) =>
  (await read(`attendance/summary?${query}`, envelope(summary))).data;
export const shifts = async () => (await read('shifts', envelope(collection(shift)))).data;
export const shiftAssignments = async (id: string) =>
  (await read(`shifts/assignments/${id}`, envelope(collection(assignment)))).data;

export async function scopedEmployees() {
  const result: EmployeeProfile[] = [];
  for (let page = 1; ; page++) {
    const batch = await employees(new URLSearchParams({ page: String(page), pageSize: '100' }));
    result.push(...batch.data);
    if (page >= batch.pagination.totalPages) return result;
  }
}

export async function openSession() {
  for (let page = 1; ; page++) {
    const batch = await records(new URLSearchParams({ page: String(page), pageSize: '100' }));
    const open = batch.data.find(item => item.checkIn && !item.checkOut);
    if (open || page >= batch.pagination.totalPages) return open;
  }
}
export function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
export function dayInZone(now: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric',
    month: '2-digit', day: '2-digit' }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return [fields.year, fields.month, fields.day].join('-');
}
export function range(params: Record<string, string | string[] | undefined>, today: string) {
  const from = typeof params.from === 'string' && isDate(params.from) ? params.from : today;
  const to = typeof params.to === 'string' && isDate(params.to) ? params.to : from;
  const employeeId = typeof params.employeeId === 'string' && uuid.test(params.employeeId) ? params.employeeId : '';
  const page = typeof params.page === 'string' && /^[1-9]\d{0,6}$/.test(params.page) ? params.page : '1';
  const query = new URLSearchParams({ from, to, ...(employeeId && { employeeId }) });
  const invalid = from > to || +new Date(to) - +new Date(from) > 365 * 86_400_000;
  return { from, to, employeeId, page, query, invalid };
}
export function stamp(instant: string | null, timeZone = 'UTC') {
  if (!instant) return 'Not recorded';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone })
    .format(new Date(instant)) + ' · ' + timeZone;
}

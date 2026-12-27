import { notFound, redirect } from 'next/navigation';
import type { ApiPage, BranchLeaveAssignment, LeaveApplication, LeaveBalance, LeaveCalendar, LeaveDetail, LeaveHoliday,
  LeaveLedgerEntry, LeavePolicy, LeavePreview, LeaveType } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { envelope } from '../directory/data';
import { labels, leaveMessages, portions } from './rules';

export const roles = ['Employee', 'Manager', 'HR', 'Company Admin'];
export const isAdmin = (role: string) => role === 'HR' || role === 'Company Admin';
export async function leaveUser() {
  const user = await identity();
  if (!roles.includes(user.role.name)) notFound();
  return user;
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
const strings = (v: Record<string, unknown>, ...fields: string[]) => fields.every(key => typeof v[key] === 'string');
const nullable = (v: Record<string, unknown>, ...fields: string[]) => fields.every(key => v[key] === null || typeof v[key] === 'string');
const array = <T,>(check: (v: unknown) => v is T) => (v: unknown): v is T[] => Array.isArray(v) && v.every(check);
const half = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v * 2);
const dateList = (v: unknown) => Array.isArray(v) && v.every(item => typeof item === 'string');
function policy(v: unknown): v is LeavePolicy {
  return object(v) && strings(v, 'id', 'effectiveFrom') && nullable(v, 'employmentType') &&
    (v.approval === 'MANAGER' || v.approval === 'MANAGER_THEN_HR') && typeof v.allowCarryForward === 'boolean' &&
    typeof v.allowHalfDay === 'boolean' && typeof v.excludeHolidays === 'boolean';
}
function named(v: unknown): v is Record<string, unknown> & { id: string; name: string } {
  return object(v) && strings(v, 'id', 'name');
}
function type(v: unknown): v is LeaveType {
  return named(v) && object(v) && nullable(v, 'description') && typeof v.active === 'boolean' &&
    typeof v.paid === 'boolean' && (v.policies === undefined || array(policy)(v.policies));
}
function application(v: unknown): v is LeaveApplication {
  return object(v) && strings(v, 'id', 'typeId', 'startDate', 'endDate', 'reason', 'submittedAt', 'submittedBy') &&
    half(v.days) && Number.isInteger(v.calendarDays) && Object.hasOwn(portions, String(v.portion)) && dateList(v.excludedDates) &&
    typeof v.paid === 'boolean' && typeof v.status === 'string' && Object.hasOwn(labels, v.status) &&
    object(v.employee) && strings(v.employee, 'id', 'name', 'employeeNumber');
}
function detail(v: unknown): v is LeaveDetail {
  if (!object(v)) return false;
  const { policy: version, events } = v;
  return application(v) && object(version) && named(version.type) && policy(version) &&
    Array.isArray(events) && events.every(e => object(e) && strings(e, 'id', 'actorId', 'createdAt', 'toStatus') &&
      Object.hasOwn(labels, String(e.toStatus)) && nullable(e, 'comment', 'fromStatus'));
}
function balance(v: unknown): v is LeaveBalance {
  return object(v) && named(v.type) && object(v.type) && typeof v.type.active === 'boolean' &&
    half(v.remaining) && object(v.byKind) && Object.values(v.byKind).every(half);
}
function entry(v: unknown): v is LeaveLedgerEntry {
  return object(v) && strings(v, 'id', 'typeId', 'reason', 'kind', 'createdAt') && nullable(v, 'requestId') && half(v.days);
}
function holiday(v: unknown): v is LeaveHoliday {
  return named(v) && object(v) && strings(v, 'date') && nullable(v, 'description') && typeof v.active === 'boolean';
}
function paged<T>(check: (v: unknown) => v is T) {
  return (v: unknown): v is ApiPage<T> => object(v) && array(check)(v.data) && object(v.pagination) &&
    ['page', 'pageSize', 'totalPages', 'totalItems'].every(k => Number.isSafeInteger((v.pagination as Record<string, unknown>)[k]));
}
async function read<T>(path: string, valid: (v: unknown) => v is T) {
  const result = await authenticatedApi(`leave/${path}`, valid);
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if ([403, 404].includes(result.status)) notFound();
  throw new Error('Leave service unavailable');
}
async function all<T>(path: string, check: (v: unknown) => v is T, query = new URLSearchParams()) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams(query);
    params.set('page', String(page)); params.set('pageSize', '100');
    const result = await read(path + '?' + params, paged(check));
    rows.push(...result.data);
    if (page >= result.pagination.totalPages) return rows;
  }
}
export const types = (date?: string) => all('types', type, new URLSearchParams(date ? { date } : {}));
export const policies = (id: string) => all('types/' + id + '/policies', policy);
export const holidays = () => all('holidays', holiday);
export const applications = (query: URLSearchParams, queue: boolean) =>
  read('applications' + (queue ? '/pending' : '') + '?' + query, paged(application));
export const requestDetail = async (id: string) => (await read('applications/' + id, envelope(detail))).data;
export const balances = async (id: string) => (await read('balances/' + id, envelope(array(balance)))).data;
export const ledger = (id: string, query: URLSearchParams) => read('balances/' + id + '/ledger?' + query, paged(entry));
export const safePage = (v?: string) => v && /^[1-9]\d{0,6}$/.test(v) ? v : '1';
const calendarHolidays = (v: unknown) => Array.isArray(v) && v.every(row => object(row)
  && strings(row, 'date', 'name') && nullable(row, 'branchId'));
function preview(v: unknown): v is LeavePreview {
  return object(v) && half(v.days) && Number.isInteger(v.calendarDays) && (v.remaining === null || half(v.remaining))
    && Object.hasOwn(portions, String(v.portion)) && dateList(v.excludedDates) && calendarHolidays(v.holidays)
    && Array.isArray(v.issues) && v.issues.every(issue => typeof issue === 'string' && Object.hasOwn(leaveMessages, issue));
}
function calendar(v: unknown): v is LeaveCalendar {
  return object(v) && calendarHolidays(v.holidays) && Array.isArray(v.entries) && v.entries.every(row =>
    object(row) && strings(row, 'id', 'employee', 'startDate', 'endDate') && half(row.days)
    && Object.hasOwn(labels, String(row.status)) && Object.hasOwn(portions, String(row.portion)) && dateList(row.excludedDates));
}
function branchAssignment(v: unknown): v is BranchLeaveAssignment {
  return object(v) && strings(v, 'id', 'effectiveFrom') && named(v.branch)
    && object(v.policy) && strings(v.policy, 'id', 'effectiveFrom');
}
export const branchPolicies = (id: string) => all('types/' + id + '/branch-policies', branchAssignment);
export const leavePreview = async (query: URLSearchParams) => (await read('preview?' + query, envelope(preview))).data;
export const leaveCalendar = async (query: URLSearchParams) => (await read('calendar?' + query, envelope(calendar))).data;

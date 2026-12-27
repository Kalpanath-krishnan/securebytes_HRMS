import { notFound, redirect } from 'next/navigation';
import type { ReportDashboard, ReportOptions, ReportResult } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { envelope, uuid } from '../directory/data';
import { isDate } from '../attendance/data';

export const groups = [
  { label: 'Employees', reports: [['employees', 'Directory'], ['distribution', 'Distribution'], ['joinings', 'Joinings']] },
  { label: 'Attendance', reports: [['attendance-summary', 'Monthly summary'], ['attendance-daily', 'Daily attendance'], ['attendance-late', 'Late arrivals'], ['attendance-exceptions', 'Exceptions']] },
  { label: 'Leave', reports: [['leave-utilization', 'Utilization'], ['leave-requests', 'Requests'], ['leave-departments', 'Department summary']] },
  { label: 'Payroll', reports: [['payroll-summary', 'Summary'], ['payroll-register', 'Register'], ['payroll-history', 'History']] },
] as const;
export const reportIds = groups.flatMap(group => group.reports.map(report => report[0]));
export async function reportsUser() {
  const user = await identity();
  if (!['Company Admin', 'HR', 'Finance'].includes(user.role.name)) notFound();
  return user;
}

export function filters(params: Record<string, string | string[] | undefined>) {
  const today = new Date().toISOString().slice(0, 10);
  const { from, to, page, status, employeeNumber } = params;
  const query = new URLSearchParams({
    from: typeof from === 'string' && isDate(from) ? from : today.slice(0, 7) + '-01',
    to: typeof to === 'string' && isDate(to) ? to : today,
  });
  for (const key of ['branchId', 'departmentId', 'designationId', 'employeeId', 'periodId'] as const) {
    const value = params[key];
    if (typeof value === 'string' && uuid.test(value)) query.set(key, value);
  }
  if (status === 'active' || status === 'inactive') query.set('status', status);
  if (params.attendanceView === 'PRESENT' || params.attendanceView === 'LATE' || params.attendanceView === 'PENDING_CORRECTION')
    query.set('attendanceView', params.attendanceView);
  if (params.leaveView === 'APPROVED' || params.leaveView === 'PENDING') query.set('leaveView', params.leaveView);
  if (typeof employeeNumber === 'string' && employeeNumber.trim()) query.set('employeeNumber', employeeNumber.trim().slice(0, 40));
  const days = Date.parse(query.get('to')!) - Date.parse(query.get('from')!);
  return { query, valid: days >= 0 && days <= 365 * 86_400_000,
    page: typeof page === 'string' && /^[1-9]\d{0,5}$/.test(page) ? page : '1' };
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const namedList = (v: unknown) => Array.isArray(v) && v.every(row => object(row) && typeof row.id === 'string' && typeof row.name === 'string');
function options(v: unknown): v is ReportOptions {
  return object(v) && namedList(v.branches) && namedList(v.departments) && namedList(v.designations)
    && Array.isArray(v.periods) && v.periods.every(row => object(row) && typeof row.id === 'string'
      && Number.isInteger(row.month) && Number.isInteger(row.year) && typeof row.status === 'string');
}
const series = (v: unknown) => Array.isArray(v) && v.every(row => object(row) && typeof row.label === 'string' && typeof row.value === 'number');
const numeric = (v: Record<string, unknown>, keys: string[]) => keys.every(key => typeof v[key] === 'number');
function dashboard(v: unknown): v is ReportDashboard {
  const headcount = (value: unknown) => series(value) && Array.isArray(value) &&
    value.every(row => row.id === null || typeof row.id === 'string');
  return object(v) && numeric(v, ['total', 'active', 'inactive', 'joined', 'presentDays', 'lateDays',
    'pendingLeave', 'pendingCorrections', 'pendingApprovals', 'approvedLeaveDays'])
    && v.absentDays === null && v.absenceRate === null && (v.observedPresenceRate === null || typeof v.observedPresenceRate === 'number')
    && (v.lockedNet === null || typeof v.lockedNet === 'number') && series(v.attendance)
    && headcount(v.branches) && headcount(v.departments)
    && Array.isArray(v.holidays) && v.holidays.every(row => object(row)
      && typeof row.id === 'string' && typeof row.title === 'string' && typeof row.date === 'string'
      && (row.branch === null || (object(row.branch) && typeof row.branch.id === 'string' && typeof row.branch.name === 'string')))
    && object(v.leave) && numeric(v.leave, ['allocated', 'consumed', 'remaining']);
}
function report(v: unknown): v is ReportResult {
  return object(v) && typeof v.title === 'string' && object(v.pagination)
    && numeric(v.pagination, ['page', 'pageSize', 'totalPages', 'totalItems'])
    && Array.isArray(v.columns) && v.columns.every(col => object(col) && typeof col.key === 'string'
      && typeof col.label === 'string' && (col.format === undefined || col.format === 'money' || col.format === 'percent'))
    && Array.isArray(v.data) && v.data.every(row => object(row) && Object.values(row)
      .every(cell => cell === null || typeof cell === 'string' || typeof cell === 'number'));
}
async function read<T>(path: string, check: (v: unknown) => v is T) {
  const result = await authenticatedApi(`reports/${path}`, check);
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Reports are unavailable');
}
export const readOptions = async () => (await read('options', envelope(options))).data;
export const readDashboard = async (query: URLSearchParams) => (await read('dashboard?' + query, envelope(dashboard))).data;
export const readReport = (id: string, query: URLSearchParams, page: string) =>
  read(id + '?' + new URLSearchParams({ ...Object.fromEntries(query), page }), report);

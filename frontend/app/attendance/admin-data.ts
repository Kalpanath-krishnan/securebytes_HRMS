import { notFound, redirect } from 'next/navigation';
import type { ApiPage, AttendanceImportBatch, AttendanceImportDetail, BranchWorkDate } from '../../../shared/api-contracts';
import { authenticatedApi } from '../api';
import { envelope } from '../directory/data';
import { adminOrHr, attendanceUser } from './data';

export async function calendarAdmin() {
  if (!adminOrHr((await attendanceUser()).role.name)) notFound();
}
type Item = Record<string, unknown>;
const object = (v: unknown): v is Item => v !== null && typeof v === 'object';
const strings = (v: Item, ...keys: string[]) => keys.every(key => typeof v[key] === 'string');
const numbers = (v: Item, ...keys: string[]) => keys.every(key => Number.isSafeInteger(v[key]));
const list = <T,>(valid: (v: unknown) => v is T) =>
  (v: unknown): v is T[] => Array.isArray(v) && v.every(valid);
const kinds = ['WORKDAY', 'HOLIDAY', 'OFF_DAY'];
function workDate(v: unknown): v is BranchWorkDate {
  return object(v) && strings(v, 'date', 'reason', 'createdAt') && numbers(v, 'revision') && kinds.includes(String(v.kind));
}
function batch(v: unknown): v is AttendanceImportBatch {
  return object(v) && strings(v, 'id', 'source', 'createdAt') && numbers(v, 'rowCount')
    && object(v._count) && numbers(v._count, 'rows');
}
function batches(v: unknown): v is ApiPage<AttendanceImportBatch> {
  return object(v) && list(batch)(v.data) && object(v.pagination)
    && numbers(v.pagination, 'page', 'pageSize', 'totalItems', 'totalPages');
}
function detail(v: unknown): v is AttendanceImportDetail {
  return object(v) && strings(v, 'id', 'source', 'createdAt') && numbers(v, 'rowCount')
    && Array.isArray(v.rejected) && v.rejected.every(row => object(row) && strings(row, 'code') && numbers(row, 'rowNumber'))
    && Array.isArray(v.rows) && v.rows.every(row => object(row) &&
      strings(row, 'employeeNumber', 'workDate', 'checkIn', 'checkOut', 'result') && numbers(row, 'rowNumber'));
}
async function read<T>(path: string, valid: (v: unknown) => v is T) {
  const result = await authenticatedApi(`attendance/${path}`, valid);
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Attendance administration unavailable');
}
export async function workDates(branch: string, query: URLSearchParams) {
  return (await read(`calendar/${branch}?${query}`, envelope(list(workDate)))).data;
}
export const imports = (page: string) => read('imports?' + new URLSearchParams({ page }), batches);
export const imported = async (id: string) => (await read('imports/' + id, envelope(detail))).data;

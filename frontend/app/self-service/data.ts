import { notFound, redirect } from 'next/navigation';
import type { ApiPage, ApprovalActivityItem, EmployeeDocumentEvent, EmployeeDocumentMetadata,
  PhoneChange, ProfileChange, SelfServiceEmployee } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { envelope } from '../directory/data';

export const staffRole = (role: string) => role === 'HR' || role === 'Company Admin';
export async function selfServiceUser() {
  const user = await identity();
  if (user.role.name !== 'Employee' && !staffRole(user.role.name)) notFound();
  return user;
}

type Obj = Record<string, unknown>;
const object = (value: unknown): value is Obj => value !== null && typeof value === 'object';
const text = (v: Obj, ...keys: string[]) => keys.every(key => typeof v[key] === 'string');
const nullable = (v: Obj, ...keys: string[]) => keys.every(key => v[key] === null || typeof v[key] === 'string');
const employee = (v: unknown): v is SelfServiceEmployee => object(v) && text(v, 'id', 'name', 'employeeNumber');
function document(v: unknown): v is EmployeeDocumentMetadata {
  return object(v) && text(v, 'id', 'title', 'mediaType', 'createdAt') && nullable(v, 'archivedAt')
    && typeof v.employeeVisible === 'boolean' && Number.isInteger(v.size) && employee(v.employee);
}
function phone(v: unknown): v is PhoneChange {
  return object(v) && text(v, 'id', 'requestedPhone', 'reason', 'requestedAt') && ['PENDING', 'APPROVED', 'REJECTED'].includes(String(v.status))
    && nullable(v, 'previousPhone', 'decidedAt', 'decisionReason') && employee(v.employee);
}
function event(v: unknown): v is EmployeeDocumentEvent {
  return object(v) && text(v, 'id', 'createdAt') && nullable(v, 'actor', 'reason')
    && ['UPLOADED', 'ARCHIVED', 'DOWNLOADED'].includes(String(v.action));
}
function paged<T>(check: (v: unknown) => v is T) {
  return (v: unknown): v is ApiPage<T> => object(v) && Array.isArray(v.data) && v.data.every(check)
    && object(v.pagination) && ['page', 'pageSize', 'totalPages', 'totalItems']
      .every(key => Number.isSafeInteger((v.pagination as Obj)[key]));
}
async function read<T>(path: string, query: URLSearchParams, check: (v: unknown) => v is T) {
  const result = await authenticatedApi(`self-service/${path}?${query}`, paged(check));
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Self-service unavailable');
}

export const documents = (query: URLSearchParams) => read('documents', query, document);
export const phones = (query: URLSearchParams) => read('phone-changes', query, phone);
function profile(value: unknown): value is ProfileChange {
  if (!object(value) || !text(value, 'id', 'reason', 'requestedAt') || !nullable(value, 'decidedAt', 'decisionReason')
    || !['PENDING', 'APPROVED', 'REJECTED'].includes(String(value.status)) || !employee(value.employee)
    || !object(value.previous) || !object(value.proposed)) return false;
  if (value.field === 'NAME')
    return nullable(value.previous, 'firstName', 'lastName') && text(value.proposed, 'firstName', 'lastName');
  return value.field === 'WORK_EMAIL' && nullable(value.previous, 'workEmail') && text(value.proposed, 'workEmail');
}
function approvalList(value: unknown): value is ApprovalActivityItem[] {
  return Array.isArray(value) && value.every(row => object(row) && text(row, 'id', 'at', 'requestId')
    && ['LEAVE', 'ATTENDANCE', 'PHONE', 'PROFILE'].includes(String(row.kind))
    && ['PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(String(row.status)));
}
export const profiles = (query: URLSearchParams) => read('profile-changes', query, profile);
export async function approvalActivity() {
  const result = await authenticatedApi('self-service/approval-activity', envelope(approvalList));
  if (result.ok) return result.data.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Approval activity unavailable');
}
export const documentEvents = (id: string, query: URLSearchParams) => read('documents/' + id + '/events', query, event);
export const safePage = (v?: string) => v && /^[1-9]\d{0,5}$/.test(v) ? v : '1';

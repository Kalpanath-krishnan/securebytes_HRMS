import { notFound, redirect } from 'next/navigation';
import type { ApiPage, ApiSuccess, EmployeeProfile, OrganizationItem } from '../../../shared/api-contracts';
import { directoryApi } from '../api';

export const kinds = ['branches', 'departments', 'designations'] as const;
export type Kind = typeof kinds[number];
export const labels = { company: 'Company profile', branches: 'Branches',
  departments: 'Departments', designations: 'Designations' };
export const canManage = (role: string) => role === 'Company Admin' || role === 'HR';
export const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function record(body: unknown): body is Record<string, unknown> {
  return !!body && typeof body === 'object';
}
export function company(body: unknown): body is { id: string; name: string } {
  return record(body) && typeof body.id === 'string' && typeof body.name === 'string';
}
export function organization(body: unknown): body is OrganizationItem {
  return company(body) && 'active' in body && typeof body.active === 'boolean';
}
export function employee(body: unknown): body is EmployeeProfile {
  if (!record(body)) return false;
  const required = ['id', 'companyId', 'employeeNumber', 'name'];
  const nullable = ['firstName', 'lastName', 'workEmail', 'phone', 'employmentType',
    'joiningDate', 'branchId', 'departmentId', 'designationId', 'managerId'];
  return required.every(key => typeof body[key] === 'string') && typeof body.active === 'boolean'
    && nullable.every(key => body[key] === null || typeof body[key] === 'string');
}
export function envelope<T>(valid: (body: unknown) => body is T) {
  return (body: unknown): body is ApiSuccess<T> => record(body) && valid(body.data);
}
function collection<T>(valid: (body: unknown) => body is T) {
  return (body: unknown): body is T[] => Array.isArray(body) && body.every(valid);
}
function employeePage(body: unknown): body is ApiPage<EmployeeProfile> {
  if (!record(body) || !collection(employee)(body.data) || !record(body.pagination)) return false;
  const { page, pageSize, totalItems, totalPages } = body.pagination;
  return [page, pageSize, totalItems, totalPages].every(value => Number.isSafeInteger(value));
}

async function read<T>(path: Parameters<typeof directoryApi>[0], valid: (body: unknown) => body is T): Promise<T> {
  const response = await directoryApi(path, valid);
  if (response.ok) return response.data;
  if (response.status === 401) redirect('/login');
  if (response.status === 403 || response.status === 404) notFound();
  throw new Error('Directory unavailable');
}
export async function organizationItems(kind: Kind) {
  return (await read(`organization/${kind}`, envelope(collection(organization)))).data;
}
export async function companyProfile() {
  return (await read('organization/company', envelope(company))).data;
}
export function employees(query: URLSearchParams) {
  return read(`employees?${query}`, employeePage);
}
export async function employeeProfile(id: string) {
  if (id !== 'me' && !uuid.test(id)) notFound();
  return (await read(`employees/${id}`, envelope(employee))).data;
}
export async function assignments() {
  const [branches, departments, designations] = await Promise.all(kinds.map(organizationItems));
  return { branches, departments, designations };
}
export async function managerOptions() {
  const options: Pick<EmployeeProfile, 'id' | 'name' | 'employeeNumber'>[] = [];
  for (let page = 1; ; page++) {
    const response = await employees(new URLSearchParams({ page: String(page), pageSize: '100', status: 'active' }));
    options.push(...response.data.map(({ id, name, employeeNumber }) => ({ id, name, employeeNumber })));
    if (page >= response.pagination.totalPages) return options;
  }
}

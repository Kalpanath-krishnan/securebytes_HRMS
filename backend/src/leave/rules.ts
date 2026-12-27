import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ApiPage, AuthIdentity } from '../../../shared/api-contracts';
import type { Prisma } from '../generated/prisma/client';
import { requireRole } from '../directory/scope';
import type { PageQuery } from './dto';

export const dateValue = (day: string) => new Date(day + 'T00:00:00.000Z');
export const todayUtc = () => dateValue(new Date().toISOString().slice(0, 10));
export const isAdmin = (user: AuthIdentity) => ['Company Admin', 'HR'].includes(user.role.name);
export function canUseLeave(user: AuthIdentity) {
  requireRole(user, 'Company Admin', 'HR', 'Manager', 'Employee');
}
export function employeeScope(user: AuthIdentity): Prisma.EmployeeWhereInput {
  canUseLeave(user);
  const base = { companyId: user.companyId };
  if (isAdmin(user)) return base;
  if (user.role.name === 'Manager')
    return { ...base, OR: [{ user: { id: user.id } }, { manager: { user: { id: user.id } } }] };
  return { ...base, user: { id: user.id } };
}

export function wholeDays(start: Date, end: Date) {
  const days = (end.getTime() - start.getTime()) / 86_400_000 + 1;
  if (!Number.isSafeInteger(days) || days < 1) throw new BadRequestException();
  return days;
}
export function resultPage<T>(data: T[], { page, pageSize }: PageQuery, totalItems: number): ApiPage<T> {
  return { data, pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } };
}
export function decisionStatus(status: 'PENDING_MANAGER' | 'PENDING_HR',
  approval: 'MANAGER' | 'MANAGER_THEN_HR', decision: 'APPROVE' | 'REJECT') {
  if (decision === 'REJECT') return 'REJECTED';
  return status === 'PENDING_MANAGER' && approval === 'MANAGER_THEN_HR' ? 'PENDING_HR' : 'APPROVED';
}
export function separateReviewer(actor: string, subject: string | undefined, submitter: string) {
  if (actor === subject || actor === submitter) throw new ForbiddenException();
}

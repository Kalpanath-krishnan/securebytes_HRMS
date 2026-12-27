import { NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';

export function employeeScope(user: AuthIdentity, employeeId?: string): Prisma.EmployeeWhereInput {
  requireRole(user, 'Company Admin', 'HR', 'Manager', 'Employee');
  const base = { companyId: user.companyId, id: employeeId };
  if (user.role.name === 'Employee') return { ...base, user: { id: user.id } };
  if (user.role.name === 'Manager') return { ...base, manager: { user: { id: user.id } } };
  return base;
}

export async function scopedEmployee(db: Prisma.TransactionClient, user: AuthIdentity, employeeId: string) {
  const employee = await db.employee.findFirst({
    where: employeeScope(user, employeeId), select: { id: true, active: true },
  });
  if (!employee) throw new NotFoundException();
  return employee;
}

export async function self(db: Prisma.TransactionClient, user: AuthIdentity, activeOnly = true) {
  requireRole(user, 'Employee');
  const employee = await db.employee.findFirst({
    where: { ...employeeScope(user), ...(activeOnly && { active: true }) }, select: { id: true },
  });
  if (!employee) throw new NotFoundException();
  return employee.id;
}

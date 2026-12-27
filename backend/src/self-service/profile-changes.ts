import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import type { DecisionInput, PhoneQueue, ProfileChangeInput } from './dto';

const select = {
  id: true, field: true, previous: true, proposed: true, reason: true, status: true, requestedAt: true,
  decidedAt: true, decisionReason: true, employee: { select: { id: true, name: true, employeeNumber: true } },
} satisfies Prisma.ProfileChangeRequestSelect;
const profile = { firstName: true, lastName: true, workEmail: true } as const;
type Profile = { firstName: string | null; lastName: string | null; workEmail: string | null };
function snapshot(field: 'NAME' | 'WORK_EMAIL', value: Profile): Record<string, string | null> {
  return field === 'NAME' ? { firstName: value.firstName, lastName: value.lastName } : { workEmail: value.workEmail };
}

function sameSnapshot(current: Record<string, string | null>, saved: Prisma.JsonValue) {
  return saved !== null && typeof saved === 'object' && !Array.isArray(saved)
    && Object.entries(current).every(([key, value]) => saved[key] === value);
}

@Injectable()
export class ProfileChanges {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthIdentity, query: PhoneQueue) {
    requireRole(user, 'Employee', 'HR', 'Company Admin');
    const where = { companyId: user.companyId, status: query.status, employee: {
      companyId: user.companyId, id: query.employeeId, ...(user.role.name === 'Employee' && { user: { id: user.id } }),
    } };
    const [data, totalItems] = await this.db.$transaction([
      this.db.profileChangeRequest.findMany({ where, select, skip: (query.page - 1) * query.pageSize,
        take: query.pageSize, orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }] }),
      this.db.profileChangeRequest.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data, pagination: { page: query.page, pageSize: query.pageSize, totalItems,
      totalPages: Math.ceil(totalItems / query.pageSize) } };
  }

  request(user: AuthIdentity, input: ProfileChangeInput) {
    requireRole(user, 'Employee');
    if (input.field === 'NAME' ? input.workEmail !== undefined :
      input.firstName !== undefined || input.lastName !== undefined) throw new BadRequestException();
    const proposed = input.field === 'NAME'
      ? { firstName: input.firstName, lastName: input.lastName }
      : { workEmail: input.workEmail.toLowerCase() };
    return write(this.db, async tx => {
      const employee = await tx.employee.findFirst({
        where: { companyId: user.companyId, user: { id: user.id }, active: true },
        select: { id: true, ...profile },
      });
      if (!employee) throw new NotFoundException();
      const previous = snapshot(input.field, employee);
      if (sameSnapshot(previous, proposed)) throw new BadRequestException();
      return tx.profileChangeRequest.create({ data: { companyId: user.companyId, employeeId: employee.id,
        field: input.field, previous, proposed, reason: input.reason, requestedBy: user.id }, select });
    });
  }

  review(user: AuthIdentity, id: string, input: DecisionInput) {
    requireRole(user, 'HR', 'Company Admin');
    return write(this.db, async tx => {
      const where = { id, companyId: user.companyId };
      const request = await tx.profileChangeRequest.findFirst({ where,
        include: { employee: { select: { ...profile, active: true, user: { select: { id: true } } } } },
      });
      if (!request) throw new NotFoundException();
      if (request.requestedBy === user.id || request.employee.user?.id === user.id) throw new ForbiddenException();
      if (request.status !== 'PENDING') throw new ConflictException();
      if (input.decision === 'APPROVED') {
        const current = snapshot(request.field, request.employee);
        if (!request.employee.active || !sameSnapshot(current, request.previous)) throw new ConflictException();
        const proposed = request.proposed;
        if (!proposed || typeof proposed !== 'object' || Array.isArray(proposed)) throw new ConflictException();
        let change: Prisma.EmployeeUpdateManyMutationInput;
        if (request.field === 'NAME' && typeof proposed.firstName === 'string' && typeof proposed.lastName === 'string') {
          const { firstName, lastName } = proposed;
          change = { firstName, lastName, name: firstName + ' ' + lastName };
        } else if (request.field === 'WORK_EMAIL' && typeof proposed.workEmail === 'string') {
          change = { workEmail: proposed.workEmail };
        } else throw new ConflictException();
        const result = await tx.employee.updateMany({
          where: { companyId: user.companyId, id: request.employeeId, active: true, ...current }, data: change,
        });
        if (result.count !== 1) throw new ConflictException();
      }
      return tx.profileChangeRequest.update({
        where: { ...where, status: 'PENDING' }, data: { status: input.decision, pendingKey: null,
          decidedAt: new Date(), decidedBy: user.id, decisionReason: input.reason }, select,
      });
    });
  }
}

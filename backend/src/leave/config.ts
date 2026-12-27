import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import type { BranchPolicyInput, CreateType, DateQuery, HolidayInput, LabelInput, PageQuery, PolicyInput, TypeQuery } from './dto';
import { canUseLeave, dateValue, isAdmin, resultPage, todayUtc } from './rules';

export async function policyAt(db: Prisma.TransactionClient, companyId: string, typeId: string, date: Date, branchId?: string | null) {
  if (branchId) {
    const assignment = await db.branchLeavePolicyAssignment.findFirst({
      where: { companyId, branchId, typeId, effectiveFrom: { lte: date } },
      orderBy: { effectiveFrom: 'desc' }, include: { policy: true },
    });
    if (assignment) return assignment.policy;
  }
  return db.leavePolicy.findFirst({ where: { companyId, typeId, effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: 'desc' } });
}

@Injectable()
export class LeaveConfig {
  constructor(private readonly db: PrismaService) {}

  async types(user: AuthIdentity, query: TypeQuery) {
    canUseLeave(user);
    const companyId = user.companyId;
    const date = query.date ? dateValue(query.date) : todayUtc();
    const own = isAdmin(user) ? undefined : await this.db.employee.findFirst({
      where: { companyId, user: { id: user.id }, active: true }, select: { employmentType: true, branchId: true },
    });
    if (!isAdmin(user) && !own) return resultPage([], query, 0);
    const types = await this.db.leaveType.findMany({
      where: { companyId, ...(own && { active: true }) },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: { policies: { where: { effectiveFrom: { lte: date } }, orderBy: { effectiveFrom: 'desc' }, take: 1 } },
    });
    const assignments = own?.branchId ? await this.db.branchLeavePolicyAssignment.findMany({
      where: { companyId, branchId: own.branchId, effectiveFrom: { lte: date } },
      distinct: ['typeId'], orderBy: { effectiveFrom: 'desc' }, include: { policy: true },
    }) : [];
    const branchPolicies = new Map(assignments.map(row => [row.typeId, row.policy]));
    const visible = types.map(type => {
      const version = branchPolicies.get(type.id);
      return version ? { ...type, policies: [version] } : type;
    }).filter(type => !own || (type.policies[0]
      && (!type.policies[0].employmentType || type.policies[0].employmentType === own.employmentType)));
    const start = (query.page - 1) * query.pageSize;
    return resultPage(visible.slice(start, start + query.pageSize), query, visible.length);
  }

  createType(user: AuthIdentity, input: CreateType) {
    requireRole(user, 'Company Admin', 'HR');
    return write(this.db, tx => tx.leaveType.create({ data: { ...input, companyId: user.companyId } }));
  }

  editType(user: AuthIdentity, input: LabelInput, id: string) {
    requireRole(user, 'Company Admin', 'HR');
    return write(this.db, tx => tx.leaveType.update({
      where: { companyId_id: { companyId: user.companyId, id } },
      data: { name: input.name, active: input.active, description: input.description ?? null },
    }));
  }

  async policies(user: AuthIdentity, typeId: string, query: PageQuery) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId;
    if (!await this.db.leaveType.findUnique({ where: { companyId_id: { companyId, id: typeId } } }))
      throw new NotFoundException();
    const where = { companyId, typeId };
    const [rows, count] = await this.db.$transaction([
      this.db.leavePolicy.findMany({ where, orderBy: { effectiveFrom: 'desc' },
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.leavePolicy.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(rows, query, count);
  }

  addPolicy(user: AuthIdentity, typeId: string, input: PolicyInput) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId, effectiveFrom = dateValue(input.effectiveFrom);
    return write(this.db, async tx => {
      if (!await tx.leaveType.findUnique({ where: { companyId_id: { companyId, id: typeId } } }))
        throw new NotFoundException();
      const latest = await tx.leavePolicy.findFirst({ where: { companyId, typeId }, orderBy: { effectiveFrom: 'desc' } });
      if (latest && (effectiveFrom < todayUtc() || effectiveFrom <= latest.effectiveFrom)) throw new BadRequestException();
      return tx.leavePolicy.create({ data: { ...input, allowHalfDay: input.allowHalfDay ?? false,
        excludeHolidays: input.excludeHolidays ?? false, companyId, typeId, effectiveFrom, createdBy: user.id } });
    });
  }

  async branchPolicies(user: AuthIdentity, typeId: string, query: PageQuery) {
    requireRole(user, 'Company Admin', 'HR');
    const { companyId } = user;
    const where = { companyId, typeId };
    const [rows, count] = await this.db.$transaction([
      this.db.branchLeavePolicyAssignment.findMany({ where, orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        include: { branch: { select: { id: true, name: true } }, policy: { select: { id: true, effectiveFrom: true } } },
      }),
      this.db.branchLeavePolicyAssignment.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(rows, query, count);
  }

  assignBranch(user: AuthIdentity, typeId: string, input: BranchPolicyInput) {
    requireRole(user, 'Company Admin', 'HR');
    const { companyId } = user;
    const effectiveFrom = dateValue(input.effectiveFrom);
    return write(this.db, async tx => {
      const branch = await tx.branch.findFirst({ where: { companyId, id: input.branchId, active: true }, select: { id: true } });
      const version = await tx.leavePolicy.findUnique({ where: { companyId_typeId_id: { companyId, typeId, id: input.policyId } },
        select: { effectiveFrom: true } });
      if (!branch || !version) throw new NotFoundException();
      const where = { companyId, branchId: branch.id, typeId };
      const latest = await tx.branchLeavePolicyAssignment.findFirst({ where, orderBy: { effectiveFrom: 'desc' } });
      if (effectiveFrom < todayUtc() || effectiveFrom < version.effectiveFrom ||
          (latest && effectiveFrom <= latest.effectiveFrom)) throw new BadRequestException();
      return tx.branchLeavePolicyAssignment.create({ data: {
        ...where, policyId: input.policyId, effectiveFrom, createdBy: user.id,
      } });
    });
  }

  async holidays(user: AuthIdentity, query: DateQuery) {
    canUseLeave(user);
    const gte = query.from ? dateValue(query.from) : undefined;
    const lte = query.to ? dateValue(query.to) : undefined;
    if (gte && lte && gte > lte) throw new BadRequestException();
    const where = { companyId: user.companyId, date: { gte, lte }, ...(isAdmin(user) ? {} : { active: true }) };
    const [rows, count] = await this.db.$transaction([
      this.db.holiday.findMany({ where, orderBy: [{ date: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.holiday.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return resultPage(rows, query, count);
  }

  saveHoliday(user: AuthIdentity, input: HolidayInput, id?: string) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId;
    const data = { ...input, description: input.description ?? null, date: dateValue(input.date) };
    return write(this.db, tx => id
      ? tx.holiday.update({ where: { companyId_id: { companyId, id } }, data })
      : tx.holiday.create({ data: { ...data, companyId } }));
  }
}

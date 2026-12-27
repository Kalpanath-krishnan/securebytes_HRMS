import { Controller, ForbiddenException, Get, Module, Query, Req, SetMetadata } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import type { AccessAuditSummary, AccessHeadcount, ApiPage, ApiSuccess, ScopedTeamMember } from '../../../shared/api-contracts';
import { AuthModule, type SessionRequest } from '../auth.module';
import { requireRole } from '../directory/scope';
import { PrismaService } from '../prisma.service';

const integer = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);

class TeamQuery {
  @integer @IsInt() @Min(1) @Max(1_000_000) page = 1;
  @integer @IsInt() @Min(1) @Max(100) pageSize = 25;
}

@Controller('access-overview')
@SetMetadata('access', 'directory')
class AccessOverviewController {
  constructor(private readonly db: PrismaService) {}

  @Get('team')
  team(@Req() { user }: SessionRequest, @Query() { page, pageSize }: TeamQuery): Promise<ApiPage<ScopedTeamMember>> {
    requireRole(user, 'Branch Manager', 'Department Manager');
    const companyId = user.companyId;
    const branchManager = user.role.name === 'Branch Manager';
    return this.db.$transaction(async tx => {
      const manager = await tx.employee.findFirst({ where: { companyId, user: { id: user.id }, active: true },
        select: { id: true, branch: { select: { id: true, active: true } }, department: { select: { id: true, active: true } } } });
      const assignment = branchManager ? manager?.branch : manager?.department;
      if (!manager || !assignment?.active) throw new ForbiddenException();

      const where = { companyId, active: true, managerId: manager.id, id: { not: manager.id },
        ...(branchManager ? { branchId: assignment.id } : { departmentId: assignment.id }) };
      const data = await tx.employee.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize, take: pageSize,
        select: { name: true, employeeNumber: true, designation: { select: { name: true } } } });
      const totalItems = await tx.employee.count({ where });
      return { data, pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } };
    }, { isolationLevel: 'RepeatableRead' });
  }

  @Get('headcount')
  async headcount(@Req() { user }: SessionRequest): Promise<ApiSuccess<AccessHeadcount>> {
    requireRole(user, 'Director/CEO');
    const rows = await this.db.employee.groupBy({ where: { companyId: user.companyId }, by: ['active'], _count: { _all: true } });
    return { data: { active: rows.find(row => row.active)?._count._all ?? 0,
      inactive: rows.find(row => !row.active)?._count._all ?? 0 } };
  }

  @Get('audit')
  async audit(@Req() { user }: SessionRequest): Promise<ApiSuccess<AccessAuditSummary>> {
    requireRole(user, 'Auditor');
    const to = new Date();
    const from = new Date(+to - 30 * 86_400_000);
    const where = { companyId: user.companyId, createdAt: { gte: from, lt: to } };
    const assignmentCount = this.db.employeeAssignmentHistory.count({ where });
    const documentCounts = this.db.employeeDocumentEvent.groupBy({ where, by: ['action'], _count: { _all: true } });
    const [assignmentEvents, documents] = await this.db.$transaction([assignmentCount, documentCounts],
      { isolationLevel: 'RepeatableRead' });
    const count = (action: typeof documents[number]['action']) => documents.find(row => row.action === action)?._count._all ?? 0;
    return { data: { from: from.toISOString(), to: to.toISOString(), assignmentEvents,
      uploads: count('UPLOADED'), downloads: count('DOWNLOADED'), archives: count('ARCHIVED') } };
  }
}

@Module({ imports: [AuthModule], controllers: [AccessOverviewController] })
export class AccessOverviewModule {}

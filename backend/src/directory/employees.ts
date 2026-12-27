import {
  BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module,
  NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, SetMetadata,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import type { ApiPage, ApiSuccess, AuthIdentity, EmployeeProfile } from '../../../shared/api-contracts';
import { AuthModule, type SessionRequest } from '../auth.module';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { requireRole, write } from './scope';

const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const integer = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);

class EmployeeInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(40) employeeNumber!: string;
  @trim @IsString() @IsNotEmpty() @MaxLength(100) firstName!: string;
  @trim @IsString() @IsNotEmpty() @MaxLength(100) lastName!: string;
  @trim @IsEmail() @MaxLength(254) workEmail!: string;
  @IsOptional() @trim @Matches(/^\+?[0-9][0-9 ()-]{4,29}$/) phone?: string | null;
  @trim @IsString() @IsNotEmpty() @MaxLength(80) employmentType!: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) joiningDate!: string;
  @IsOptional() @IsUUID() branchId?: string | null;
  @IsOptional() @IsUUID() departmentId?: string | null;
  @IsOptional() @IsUUID() designationId?: string | null;
  @IsOptional() @IsUUID() managerId?: string | null;
  @IsBoolean() active!: boolean;
}

class EmployeeQuery {
  @integer @IsInt() @Min(1) @Max(21_474_836) page = 1;
  @integer @IsInt() @Min(1) @Max(100) pageSize = 25;
  @IsOptional() @trim @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() designationId?: string;
  @IsOptional() @Matches(/^(active|inactive)$/) status?: string;
}

const select = {
  id: true, employeeNumber: true, name: true, firstName: true, lastName: true,
  workEmail: true, phone: true, employmentType: true, joiningDate: true, active: true,
  branchId: true, departmentId: true, designationId: true, managerId: true, companyId: true,
} satisfies Prisma.EmployeeSelect;

type Row = Prisma.EmployeeGetPayload<{ select: typeof select }>;
function profile(row: Row): EmployeeProfile {
  return { ...row, joiningDate: row.joiningDate?.toISOString().slice(0, 10) ?? null };
}

function snapshot(row: Row) {
  return { active: row.active, branchId: row.branchId, departmentId: row.departmentId,
    designationId: row.designationId, managerId: row.managerId, employmentType: row.employmentType };
}

function scope(user: AuthIdentity, list: boolean): Prisma.EmployeeWhereInput {
  requireRole(user, 'Company Admin', 'HR', 'Manager', ...(list ? [] : ['Employee']));
  if (user.role.name === 'Manager')
    return { companyId: user.companyId, manager: { user: { id: user.id } } };
  if (user.role.name === 'Employee') return { companyId: user.companyId, user: { id: user.id } };
  return { companyId: user.companyId };
}

@Injectable()
class EmployeeService {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthIdentity, query: EmployeeQuery): Promise<ApiPage<EmployeeProfile>> {
    const { page, pageSize, search, branchId, departmentId, designationId, status } = query;
    const where: Prisma.EmployeeWhereInput = {
      ...scope(user, true), branchId, departmentId, designationId,
      ...(status && { active: status === 'active' }),
      ...(search && { OR: (['name', 'employeeNumber', 'workEmail'] as const).map(field =>
        ({ [field]: { contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } })) }),
    };
    const [rows, totalItems] = await this.db.$transaction([
      this.db.employee.findMany({ where, select, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize, take: pageSize }),
      this.db.employee.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data: rows.map(profile),
      pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } };
  }

  async detail(user: AuthIdentity, id: string | undefined): Promise<EmployeeProfile> {
    if (!id) requireRole(user, 'Employee');
    const row = await this.db.employee.findFirst({ where: { ...scope(user, false), id }, select });
    if (!row) throw new NotFoundException();
    return profile(row);
  }

  save(user: AuthIdentity, input: EmployeeInput, id?: string) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const previous = id ? await tx.employee.findUnique({
        where: { companyId_id: { companyId, id } }, select,
      }) : null;
      if (id && !previous) throw new NotFoundException();
      const { branchId = null, departmentId = null, designationId = null, managerId = null } = input;
      const assignments = [
        branchId ? await tx.branch.findFirst({ where: { id: branchId, companyId, active: true }, select: { id: true } }) : undefined,
        departmentId ? await tx.department.findFirst({ where: { id: departmentId, companyId, active: true }, select: { id: true } }) : undefined,
        designationId ? await tx.designation.findFirst({ where: { id: designationId, companyId, active: true }, select: { id: true } }) : undefined,
      ];
      if (assignments.some(result => result === null))
        throw new BadRequestException();

      const seen = new Set(id ? [id.toLowerCase()] : []);
      let ancestor = managerId?.toLowerCase();
      while (ancestor) {
        if (seen.has(ancestor)) throw new BadRequestException();
        seen.add(ancestor);
        const manager = await tx.employee.findUnique({
          where: { companyId_id: { companyId, id: ancestor } }, select: { active: true, managerId: true },
        });
        if (!manager?.active) throw new BadRequestException();
        ancestor = manager.managerId ?? undefined;
      }
      if (id && !input.active && await tx.employee.findFirst({
        where: { companyId, managerId: id, active: true }, select: { id: true },
      })) throw new ConflictException();

      const data = {
        ...input, branchId, departmentId, designationId, managerId, phone: input.phone ?? null,
        name: input.firstName + ' ' + input.lastName, workEmail: input.workEmail.toLowerCase(),
        joiningDate: new Date(input.joiningDate + 'T00:00:00Z'),
      };
      const row = id
        ? await tx.employee.update({ where: { companyId_id: { companyId, id } }, data, select })
        : await tx.employee.create({ data: { ...data, companyId }, select });
      await tx.securityEvent.create({ data: { companyId, actorId: user.id, action: 'EMPLOYEE_CHANGED',
        resource: 'employees', targetId: row.id } });
      const current = snapshot(row);
      if (!previous || JSON.stringify(snapshot(previous)) !== JSON.stringify(current)) {
        await tx.employeeAssignmentHistory.create({
          data: { companyId, employeeId: row.id, actorId: user.id, current,
            ...(previous && { previous: snapshot(previous) }) },
        });
      }
      return profile(row);
    });
  }
}

@Controller('employees')
@SetMetadata('access', 'directory')
class EmployeeController {
  constructor(private readonly service: EmployeeService) {}

  @Get()
  list(@Req() { user }: SessionRequest, @Query() query: EmployeeQuery) {
    return this.service.list(user, query);
  }

  @Get('me')
  async self(@Req() { user }: SessionRequest): Promise<ApiSuccess<EmployeeProfile>> {
    return { data: await this.service.detail(user, undefined) };
  }

  @Get(':id')
  async detail(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string): Promise<ApiSuccess<EmployeeProfile>> {
    return { data: await this.service.detail(user, id) };
  }

  @Post()
  async create(@Req() { user }: SessionRequest, @Body() input: EmployeeInput): Promise<ApiSuccess<EmployeeProfile>> {
    return { data: await this.service.save(user, input) };
  }

  @Put(':id')
  async edit(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: EmployeeInput): Promise<ApiSuccess<EmployeeProfile>> {
    return { data: await this.service.save(user, input, id) };
  }
}

@Module({ imports: [AuthModule], controllers: [EmployeeController], providers: [EmployeeService] })
export class EmployeesModule {}

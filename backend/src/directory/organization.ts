import {
  Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException,
  Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Req, SetMetadata,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { ApiCollection, ApiSuccess, AuthIdentity, OrganizationItem } from '../../../shared/api-contracts';
import { AuthModule, type SessionRequest } from '../auth.module';
import { PrismaService } from '../prisma.service';
import { requireRole, write } from './scope';

enum Kind { Branches = 'branches', Departments = 'departments', Designations = 'designations' }
const models = {
  [Kind.Branches]: 'branch', [Kind.Departments]: 'department', [Kind.Designations]: 'designation',
} as const;
const assignment = {
  [Kind.Branches]: 'branchId', [Kind.Departments]: 'departmentId', [Kind.Designations]: 'designationId',
} as const;
const select = { id: true, name: true, active: true } as const;
const companySelect = { id: true, name: true } as const;
type ScopedId = { companyId_id: { companyId: string; id: string } };
type Select = { select: typeof select };
type ItemData = Pick<OrganizationItem, 'name' | 'active'>;
type OrganizationDelegate = {
  findMany(args: Select & { where: { companyId: string }; orderBy: [{ name: 'asc' }, { id: 'asc' }] }): Promise<OrganizationItem[]>;
  findUnique(args: Select & { where: ScopedId }): Promise<OrganizationItem | null>;
  create(args: Select & { data: ItemData & { companyId: string } }): Promise<OrganizationItem>;
  update(args: Select & { where: ScopedId; data: ItemData }): Promise<OrganizationItem>;
};

class NameDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(120)
  name!: string;
}

class OrganizationDto extends NameDto {
  @IsBoolean()
  active!: boolean;
}

@Injectable()
class OrganizationService {
  constructor(private readonly db: PrismaService) {}

  async company(companyId: string) {
    const company = await this.db.company.findUnique({ where: { id: companyId }, select: companySelect });
    if (!company) throw new NotFoundException();
    return company;
  }

  renameCompany(user: AuthIdentity, input: NameDto) {
    return write(this.db, async tx => {
      const item = await tx.company.update({ where: { id: user.companyId }, data: { name: input.name }, select: companySelect });
      await tx.securityEvent.create({ data: { companyId: user.companyId, actorId: user.id,
        action: 'ORGANIZATION_CHANGED', resource: 'company', targetId: item.id } });
      return item;
    });
  }

  list(companyId: string, kind: Kind) {
    const model: OrganizationDelegate = this.db[models[kind]];
    return model.findMany({ where: { companyId }, select,
      orderBy: [{ name: 'asc' }, { id: 'asc' }] });
  }

  async detail(companyId: string, kind: Kind, id: string) {
    const model: OrganizationDelegate = this.db[models[kind]];
    const item = await model.findUnique({
      where: { companyId_id: { companyId, id } }, select,
    });
    if (!item) throw new NotFoundException();
    return item;
  }

  save(user: AuthIdentity, kind: Kind, input: OrganizationDto, id?: string) {
    const companyId = user.companyId;
    return write(this.db, async tx => {
      const data = { name: input.name, active: input.active };
      const model: OrganizationDelegate = tx[models[kind]];
      if (id && !input.active && await tx.employee.findFirst({
        where: { companyId, active: true, [assignment[kind]]: id }, select: { id: true },
      })) throw new ConflictException();
      const item = id ? await model.update({ where: { companyId_id: { companyId, id } }, data, select })
        : await model.create({ data: { ...data, companyId }, select });
      await tx.securityEvent.create({ data: { companyId, actorId: user.id, action: 'ORGANIZATION_CHANGED',
        resource: kind, targetId: item.id } });
      return item;
    });
  }
}

@Controller('organization')
@SetMetadata('access', 'directory')
class OrganizationController {
  constructor(private readonly service: OrganizationService) {}

  @Get('company')
  async company(@Req() { user }: SessionRequest): Promise<ApiSuccess<{ id: string; name: string }>> {
    requireRole(user, 'Company Admin');
    return { data: await this.service.company(user.companyId) };
  }

  @Put('company')
  async editCompany(@Req() { user }: SessionRequest, @Body() input: NameDto) {
    requireRole(user, 'Company Admin');
    return { data: await this.service.renameCompany(user, input) };
  }

  @Get(':kind')
  async list(@Req() { user }: SessionRequest,
    @Param('kind', new ParseEnumPipe(Kind)) kind: Kind): Promise<ApiCollection<OrganizationItem>> {
    requireRole(user, 'Company Admin', 'HR');
    return { data: await this.service.list(user.companyId, kind) };
  }

  @Get(':kind/:id')
  async detail(@Req() { user }: SessionRequest, @Param('kind', new ParseEnumPipe(Kind)) kind: Kind,
    @Param('id', ParseUUIDPipe) id: string): Promise<ApiSuccess<OrganizationItem>> {
    requireRole(user, 'Company Admin', 'HR');
    return { data: await this.service.detail(user.companyId, kind, id) };
  }

  @Post(':kind')
  async create(@Req() { user }: SessionRequest, @Param('kind', new ParseEnumPipe(Kind)) kind: Kind,
    @Body() input: OrganizationDto): Promise<ApiSuccess<OrganizationItem>> {
    requireRole(user, 'Company Admin', 'HR');
    return { data: await this.service.save(user, kind, input) };
  }

  @Put(':kind/:id')
  async edit(@Req() { user }: SessionRequest, @Param('kind', new ParseEnumPipe(Kind)) kind: Kind,
    @Param('id', ParseUUIDPipe) id: string, @Body() input: OrganizationDto): Promise<ApiSuccess<OrganizationItem>> {
    requireRole(user, 'Company Admin', 'HR');
    return { data: await this.service.save(user, kind, input, id) };
  }
}

@Module({ imports: [AuthModule], controllers: [OrganizationController], providers: [OrganizationService] })
export class OrganizationModule {}

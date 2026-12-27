import { Body, ConflictException, Controller, Get, Module, NotFoundException, Param, ParseUUIDPipe,
  Post, Query, Req, SetMetadata } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import { AuthModule, type SessionRequest } from '../auth.module';
import { requireRole } from '../directory/scope';
import { PrismaService } from '../prisma.service';

const staff = ['HR', 'Company Admin'];
const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const integer = Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
const select = { id: true, title: true, body: true, publishedAt: true, archivedAt: true } as const;

class AnnouncementInput {
  @trim @IsString() @IsNotEmpty() @MaxLength(120) title!: string;
  @trim @IsString() @IsNotEmpty() @MaxLength(2000) body!: string;
}

class AnnouncementQuery {
  @integer @IsInt() @Min(1) @Max(1_000_000) page = 1;
}

@Controller('announcements')
@SetMetadata('access', 'directory')
class AnnouncementsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  async list(@Req() { user }: SessionRequest, @Query() { page }: AnnouncementQuery) {
    requireRole(user, ...staff, 'Manager', 'Employee');
    const pageSize = 20;
    const where = { companyId: user.companyId, ...(!staff.includes(user.role.name) && { archivedAt: null }) };
    const [data, totalItems] = await this.db.$transaction([
      this.db.announcement.findMany({ where, select, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize, take: pageSize }),
      this.db.announcement.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { data, pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } };
  }

  @Post()
  async publish(@Req() { user }: SessionRequest, @Body() input: AnnouncementInput) {
    requireRole(user, ...staff);
    return { data: await this.db.announcement.create({
      data: { title: input.title, body: input.body, companyId: user.companyId, publishedBy: user.id }, select,
    }) };
  }

  @Post(':id/archive')
  async archive(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string) {
    requireRole(user, ...staff);
    const where = { id, companyId: user.companyId };
    const result = await this.db.announcement.updateMany({ where: { ...where, archivedAt: null },
      data: { archivedAt: new Date(), archivedBy: user.id } });
    if (!result.count) {
      if (!await this.db.announcement.count({ where })) throw new NotFoundException();
      throw new ConflictException();
    }
    return { data: { id } };
  }
}

@Module({ imports: [AuthModule], controllers: [AnnouncementsController] })
export class AnnouncementsModule {}

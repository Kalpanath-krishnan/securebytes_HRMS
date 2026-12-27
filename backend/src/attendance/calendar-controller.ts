import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, SetMetadata } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import type { SessionRequest } from '../auth.module';
import { requireRole, write } from '../directory/scope';
import { PrismaService } from '../prisma.service';
import { workDateRange } from './calendar';
import { dateLabel } from './policy';

const day = /^\d{4}-\d{2}-\d{2}$/;
class CalendarRange {
  @IsDateString({ strict: true }) @Matches(day) from!: string;
  @IsDateString({ strict: true }) @Matches(day) to!: string;
}
class WorkDateInput {
  @IsDateString({ strict: true }) @Matches(day) date!: string;
  @IsIn(['WORKDAY', 'HOLIDAY', 'OFF_DAY']) kind!: 'WORKDAY' | 'HOLIDAY' | 'OFF_DAY';
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(250) reason!: string;
}

@Controller('attendance/calendar')
@SetMetadata('access', 'directory')
export class AttendanceCalendarController {
  constructor(private readonly db: PrismaService) {}

  @Get(':branchId')
  async list(@Req() { user }: SessionRequest, @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() query: CalendarRange) {
    requireRole(user, 'Company Admin', 'HR');
    const { start, end } = workDateRange(query.from, query.to);
    const companyId = user.companyId;
    if (!await this.db.branch.findUnique({ where: { companyId_id: { companyId, id: branchId } }, select: { id: true } }))
      throw new NotFoundException();
    const rows = await this.db.branchWorkDate.findMany({
      where: { companyId, branchId, date: { gte: start, lte: end } },
      orderBy: [{ date: 'asc' }, { revision: 'desc' }], distinct: ['date'],
      select: { date: true, kind: true, reason: true, revision: true, createdAt: true },
    });
    return { data: rows.map(row => ({ ...row, date: dateLabel(row.date) })) };
  }

  @Post(':branchId')
  async configure(@Req() { user }: SessionRequest, @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() input: WorkDateInput) {
    requireRole(user, 'Company Admin', 'HR');
    const companyId = user.companyId;
    const { start: date } = workDateRange(input.date, input.date);
    const data = await write(this.db, async tx => {
      if (!await tx.branch.findUnique({ where: { companyId_id: { companyId, id: branchId } }, select: { id: true } }))
        throw new NotFoundException();
      const where = { companyId, branchId, date };
      const prior = await tx.branchWorkDate.findFirst({ where, orderBy: { revision: 'desc' }, select: { revision: true } });
      return tx.branchWorkDate.create({ data: {
        ...where, revision: (prior?.revision ?? 0) + 1, kind: input.kind, reason: input.reason, createdBy: user.id,
      }, select: { id: true, kind: true, revision: true, date: true } });
    });
    return { data: { ...data, date: dateLabel(data.date) } };
  }
}

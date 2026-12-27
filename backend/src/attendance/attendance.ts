import {
  Body, BadRequestException, ConflictException, Controller, ForbiddenException, Get, Injectable,
  Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, SetMetadata,
} from '@nestjs/common';
import type { ApiPage } from '../../../shared/api-contracts';
import { AuthModule, type SessionRequest } from '../auth.module';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { employeeScope, scopedEmployee, self } from './access';
import { AttendanceQuery, CorrectionInput, CorrectionQuery, DecisionInput, PunchInput } from './dto';
import { approvedPunches, dateLabel, dateValue, effectivePunches as effective, measures, shiftDate, type Schedule } from './policy';
import { scheduleFor } from './shifts';
import { attendanceSpec } from './openapi';
import { calendarCoverage, workDateRange } from './calendar';
import { AttendanceCalendarController } from './calendar-controller';
import { AttendanceImportController, AttendanceImportGuard } from './import-controller';
import { AttendanceImportService } from './import-service';

type Identity = SessionRequest['user'];
export const approved = approvedPunches;
const include = { corrections: approved, employee: { select: { id: true, name: true, employeeNumber: true } } };
type Row = Prisma.AttendanceRecordGetPayload<{ include: typeof include }>;

export function attendanceFacts(row: Pick<Row, 'date' | 'schedule' | 'originalIn' | 'originalOut' | 'corrections'>, now: Date) {
  const punches = effective(row);
  return { ...punches, ...measures(row.date, row.schedule as Schedule, punches.checkIn, punches.checkOut, now) };
}

function response(row: Row, now: Date) {
  return {
    id: row.id, employee: row.employee, date: dateLabel(row.date), source: row.source,
    remote: row.remote, notes: row.notes, schedule: row.schedule,
    originalIn: row.originalIn, originalOut: row.originalOut, ...attendanceFacts(row, now),
  };
}

function dates(query: AttendanceQuery) {
  const from = query.from ? dateValue(query.from) : undefined;
  const to = query.to ? dateValue(query.to) : undefined;
  if (from && to && from > to) throw new BadRequestException();
  return { gte: from, lte: to };
}

function page<T>(data: T[], query: AttendanceQuery, totalItems: number): ApiPage<T> {
  return { data, pagination: { page: query.page, pageSize: query.pageSize, totalItems,
    totalPages: Math.ceil(totalItems / query.pageSize) } };
}

@Injectable()
class AttendanceService {
  constructor(private readonly db: PrismaService) {}

  checkIn(user: Identity, input: PunchInput) {
    return write(this.db, async tx => {
      const now = new Date();
      const employeeId = await self(tx, user);
      const companyId = user.companyId;
      const { schedule, date } = await scheduleFor(tx, companyId, employeeId, now);
      if (input.remote && !schedule.allowRemote) throw new BadRequestException();
      const key = { companyId, employeeId, date };
      const existing = await tx.attendanceRecord.findUnique({
        where: { companyId_employeeId_date: key }, include,
      });
      if (existing?.originalIn || existing?.corrections.length) throw new ConflictException();
      const data = {
        originalIn: now, openKey: true,
        source: 'SELF_SERVICE' as const, remote: input.remote ?? false, notes: input.notes,
      };
      const row = existing
        ? await tx.attendanceRecord.update({ where: { companyId_employeeId_date: key }, data: { ...data, schedule }, include })
        : await tx.attendanceRecord.create({ data: {
          ...key, ...data, schedule,
        }, include });
      return response(row, now);
    });
  }

  checkOut(user: Identity) {
    return write(this.db, async tx => {
      const employeeId = await self(tx, user, false);
      const companyId = user.companyId;
      const row = await tx.attendanceRecord.findUnique({
        where: { companyId_employeeId_openKey: { companyId, employeeId, openKey: true } }, include,
      });
      const now = new Date();
      // A correction-created or corrected effective session is closed by another adjustment.
      if (!row?.originalIn || row.originalOut || row.corrections.length || now < row.originalIn)
        throw new ConflictException();
      const updated = await tx.attendanceRecord.update({
        where: { companyId_id: { companyId, id: row.id } },
        data: { originalOut: now, openKey: null }, include,
      });
      return response(updated, now);
    });
  }

  private async where(user: Identity, query: AttendanceQuery): Promise<Prisma.AttendanceRecordWhereInput> {
    if (query.employeeId) await scopedEmployee(this.db, user, query.employeeId);
    return {
      companyId: user.companyId, employee: employeeScope(user, query.employeeId), date: dates(query),
    };
  }

  async list(user: Identity, query: AttendanceQuery) {
    const where = await this.where(user, query);
    const [rows, total] = await this.db.$transaction([
      this.db.attendanceRecord.findMany({ where, include, orderBy: [{ date: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.attendanceRecord.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    const now = new Date();
    return page(rows.map(row => response(row, now)), query, total);
  }

  async summary(user: Identity, query: AttendanceQuery) {
    const range = workDateRange(query.from, query.to);
    const where = await this.where(user, query);
    return this.db.$transaction(async tx => {
      // Unapproved placeholders show missing punches in history, not these legacy totals.
      const rows = await tx.attendanceRecord.findMany({
        where: { ...where, OR: [{ originalIn: { not: null } }, { corrections: { some: { status: 'APPROVED' } } }] },
        include,
      });
      const now = new Date();
      const totals = { records: rows.length, complete: 0, open: 0, missingCheckIn: 0,
        missingCheckOut: 0, late: 0, early: 0, workedMinutes: 0, scheduledMinutes: 0 };
      const presentByEmployee = new Map<string, Set<string>>();
      for (const row of rows) {
        const metrics = response(row, now);
        if (metrics.status === 'COMPLETE') totals.complete++;
        else if (metrics.status === 'OPEN') totals.open++;
        else if (metrics.status === 'MISSING_CHECK_IN') totals.missingCheckIn++;
        else totals.missingCheckOut++;
        if (metrics.lateMinutes) totals.late++;
        if (metrics.earlyMinutes) totals.early++;
        if (metrics.workedMinutes !== null) {
          totals.workedMinutes += metrics.workedMinutes;
          totals.scheduledMinutes += metrics.scheduledMinutes;
        }
        if (metrics.checkIn) {
          const dates = presentByEmployee.get(row.employeeId) ?? new Set<string>();
          dates.add(metrics.date);
          presentByEmployee.set(row.employeeId, dates);
        }
      }
      const coverage = await calendarCoverage(tx, user, {
        ...range, employeeId: query.employeeId, now, presentByEmployee,
      });
      return { ...totals, coverage };
    }, { isolationLevel: 'RepeatableRead', timeout: 20_000 });
  }

  submit(user: Identity, input: CorrectionInput, target?: string) {
    if (target) requireRole(user, 'Company Admin', 'HR');
    return write(this.db, async tx => {
      const companyId = user.companyId;
      const employeeId = target ? (await scopedEmployee(tx, user, target)).id : await self(tx, user, false);
      const date = dateValue(input.date);
      const inAt = new Date(input.checkIn);
      const outAt = input.checkOut ? new Date(input.checkOut) : null;
      const now = new Date();
      if (!Number.isFinite(+inAt) || inAt > now ||
        (outAt && (!Number.isFinite(+outAt) || outAt < inAt || outAt > now)))
        throw new BadRequestException();
      const key = { companyId, employeeId, date };
      let row = await tx.attendanceRecord.findUnique({ where: { companyId_employeeId_date: key }, include });
      const schedule = row ? row.schedule as Schedule : (await scheduleFor(tx, companyId, employeeId, inAt, date)).schedule;
      if (+shiftDate(inAt, schedule) !== +date) throw new BadRequestException();
      if (!row) row = await tx.attendanceRecord.create({ data: { ...key, schedule, source: 'CORRECTION' }, include });
      const current = effective(row);
      return tx.attendanceCorrection.create({ data: {
        companyId, recordId: row.id, requestedBy: user.id, reason: input.reason,
        originalIn: row.originalIn, originalOut: row.originalOut,
        baselineIn: current.checkIn, baselineOut: current.checkOut, requestedIn: inAt, requestedOut: outAt,
      } });
    });
  }

  async corrections(user: Identity, query: CorrectionQuery) {
    if (query.employeeId) await scopedEmployee(this.db, user, query.employeeId);
    const where = { companyId: user.companyId, status: query.status,
      record: { employee: employeeScope(user, query.employeeId), date: dates(query) } };
    const [rows, total] = await this.db.$transaction([
      this.db.attendanceCorrection.findMany({ where, orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        include: { record: { select: { employeeId: true, date: true } } } }),
      this.db.attendanceCorrection.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return page(rows, query, total);
  }

  decide(user: Identity, id: string, input: DecisionInput) {
    requireRole(user, 'Company Admin', 'HR', 'Manager');
    return write(this.db, async tx => {
      const companyId = user.companyId;
      const correction = await tx.attendanceCorrection.findFirst({
        where: { id, companyId, record: { employee: employeeScope(user) } },
        include: { record: { include } },
      });
      if (!correction) throw new NotFoundException();
      const subjectSelf = await tx.user.findFirst({
        where: { id: user.id, companyId, employeeId: correction.record.employeeId }, select: { id: true },
      });
      if (subjectSelf || correction.requestedBy === user.id) throw new ForbiddenException();
      if (correction.status !== 'PENDING') throw new ConflictException();
      if (input.decision === 'APPROVED') {
        const current = effective(correction.record);
        if (current.checkIn?.getTime() !== correction.baselineIn?.getTime() ||
          current.checkOut?.getTime() !== correction.baselineOut?.getTime()) throw new ConflictException();
        await tx.attendanceRecord.update({
          where: { companyId_id: { companyId, id: correction.recordId } },
          data: { openKey: correction.requestedOut ? null : true },
        });
      }
      return tx.attendanceCorrection.update({ where: { id, companyId, status: 'PENDING' }, data: {
        status: input.decision, pendingKey: null, decidedBy: user.id, decidedAt: new Date(),
        decisionReason: input.reason,
        approvedRevision: input.decision === 'APPROVED'
          ? (correction.record.corrections[0]?.approvedRevision ?? 0) + 1 : null,
      } });
    });
  }
}

@Controller('attendance')
@SetMetadata('access', 'directory')
class AttendanceController {
  constructor(private readonly service: AttendanceService) {}

  @Get('openapi')
  openapi(@Req() { user }: SessionRequest) {
    requireRole(user, 'Company Admin', 'HR');
    return attendanceSpec;
  }

  @Post('check-in')
  async checkIn(@Req() { user }: SessionRequest, @Body() input: PunchInput) {
    return { data: await this.service.checkIn(user, input) };
  }

  @Post('check-out')
  async checkOut(@Req() { user }: SessionRequest, @Body() body: Record<string, unknown> | undefined) {
    if (Object.keys(body ?? {}).length) throw new BadRequestException();
    return { data: await this.service.checkOut(user) };
  }

  @Get()
  list(@Req() { user }: SessionRequest, @Query() query: AttendanceQuery) {
    return this.service.list(user, query);
  }

  @Get('summary')
  async summary(@Req() { user }: SessionRequest, @Query() query: AttendanceQuery) {
    return { data: await this.service.summary(user, query) };
  }

  @Get('corrections')
  corrections(@Req() { user }: SessionRequest, @Query() query: CorrectionQuery) {
    return this.service.corrections(user, query);
  }

  @Post('corrections')
  async submit(@Req() { user }: SessionRequest, @Body() input: CorrectionInput) {
    return { data: await this.service.submit(user, input) };
  }

  @Post('corrections/employee/:employeeId')
  async propose(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string,
    @Body() input: CorrectionInput) {
    return { data: await this.service.submit(user, input, id) };
  }

  @Post('corrections/:id/decision')
  async decide(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: DecisionInput) {
    return { data: await this.service.decide(user, id, input) };
  }
}

@Module({ imports: [AuthModule],
  controllers: [AttendanceController, AttendanceCalendarController, AttendanceImportController],
  providers: [AttendanceService, AttendanceImportService, AttendanceImportGuard],
})
export class AttendanceModule {}

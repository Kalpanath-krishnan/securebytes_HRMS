import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException,
  Param, ParseUUIDPipe, Post, Put, Req, SetMetadata } from '@nestjs/common';
import { AuthModule, type SessionRequest } from '../auth.module';
import { requireRole, write } from '../directory/scope';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { scopedEmployee } from './access';
import { AssignmentInput, ShiftInput } from './dto';
import { dateLabel, dateValue, shiftDate, validateSchedule, type Schedule } from './policy';

export async function scheduleFor(db: Prisma.TransactionClient, companyId: string, employeeId: string, when: Date, date?: Date) {
  const upperBound = date ?? dateValue(dateLabel(new Date(when.getTime() + 86_400_000)));
  const assignments = await db.shiftAssignment.findMany({
    where: { companyId, employeeId, effectiveFrom: { lte: upperBound } },
    orderBy: { effectiveFrom: 'desc' },
  });
  for (const assignment of assignments) {
    const schedule = assignment.schedule as Schedule;
    const workday = date ?? shiftDate(when, schedule);
    if (assignment.effectiveFrom <= workday) return { schedule, date: workday };
  }
  throw new BadRequestException();
}

@Injectable()
class ShiftService {
  constructor(private readonly db: PrismaService) {}

  list(companyId: string) {
    return this.db.shift.findMany({ where: { companyId }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
  }

  save(companyId: string, data: ShiftInput, id?: string) {
    validateSchedule(data);
    return write(this.db, tx => id
      ? tx.shift.update({ where: { companyId_id: { companyId, id } }, data })
      : tx.shift.create({ data: { ...data, companyId } }));
  }

  assign(user: SessionRequest['user'], employeeId: string, input: AssignmentInput) {
    return write(this.db, async tx => {
      const employee = await scopedEmployee(tx, user, employeeId);
      const shift = await tx.shift.findUnique({
        where: { companyId_id: { companyId: user.companyId, id: input.shiftId } },
      });
      if (!shift) throw new NotFoundException();
      const effectiveFrom = dateValue(input.effectiveFrom);
      if (!employee.active || !shift.active || effectiveFrom < shiftDate(new Date(), shift))
        throw new BadRequestException();
      const { name, startTime, endTime, timeZone, graceMinutes, breakMinutes, allowRemote } = shift;
      const schedule: Schedule = { name, startTime, endTime, timeZone, graceMinutes, breakMinutes, allowRemote };
      return tx.shiftAssignment.create({ data: {
        companyId: user.companyId, employeeId, shiftId: shift.id, effectiveFrom, schedule, assignedBy: user.id,
      } });
    });
  }

  async assignments(user: SessionRequest['user'], employeeId: string) {
    await scopedEmployee(this.db, user, employeeId);
    return this.db.shiftAssignment.findMany({
      where: { companyId: user.companyId, employeeId }, orderBy: { effectiveFrom: 'desc' },
    });
  }
}

@Controller('shifts')
@SetMetadata('access', 'directory')
class ShiftController {
  constructor(private readonly shifts: ShiftService) {}

  @Get()
  async list(@Req() { user }: SessionRequest) {
    requireRole(user, 'Company Admin', 'HR');
    return { data: await this.shifts.list(user.companyId) };
  }

  @Post()
  async create(@Req() { user }: SessionRequest, @Body() input: ShiftInput) {
    requireRole(user, 'Company Admin');
    return { data: await this.shifts.save(user.companyId, input) };
  }

  @Put(':id')
  async update(@Req() { user }: SessionRequest, @Param('id', ParseUUIDPipe) id: string, @Body() input: ShiftInput) {
    requireRole(user, 'Company Admin');
    return { data: await this.shifts.save(user.companyId, input, id) };
  }

  @Post('assignments/:employeeId')
  async assign(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string,
    @Body() input: AssignmentInput) {
    requireRole(user, 'Company Admin');
    return { data: await this.shifts.assign(user, id, input) };
  }

  @Get('assignments/:employeeId')
  async assignments(@Req() { user }: SessionRequest, @Param('employeeId', ParseUUIDPipe) id: string) {
    return { data: await this.shifts.assignments(user, id) };
  }
}

@Module({ imports: [AuthModule], providers: [ShiftService], controllers: [ShiftController] })
export class ShiftModule {}

import { BadRequestException } from '@nestjs/common';
import type { AttendanceMetrics } from '../../../shared/api-contracts';

export type Schedule = {
  name: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  graceMinutes: number;
  breakMinutes: number;
  allowRemote: boolean;
};

const dayMs = 86_400_000;
export const dateLabel = (date: Date) => date.toISOString().slice(0, 10);
export const dateValue = (date: string) => new Date(date + 'T00:00:00.000Z');
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const approvedPunches = {
  where: { status: 'APPROVED' as const },
  orderBy: { approvedRevision: 'desc' as const },
  take: 1,
};

export function effectivePunches(row: { originalIn: Date | null; originalOut: Date | null;
  corrections: { requestedIn: Date; requestedOut: Date | null }[] }) {
  const adjustment = row.corrections[0];
  return adjustment ? { checkIn: adjustment.requestedIn, checkOut: adjustment.requestedOut }
    : { checkIn: row.originalIn, checkOut: row.originalOut };
}

function local(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    date: dateValue(fields.year + '-' + fields.month + '-' + fields.day),
    minute: Number(fields.hour) * 60 + Number(fields.minute) + Number(fields.second) / 60,
  };
}

export function shiftDate(now: Date, schedule: Schedule) {
  const wall = local(now, schedule.timeZone);
  const end = minutes(schedule.endTime);
  if (end < minutes(schedule.startTime) && wall.minute < end)
    return new Date(wall.date.getTime() - dayMs);
  return wall.date;
}

export function localDay(instant: Date, zone: string) {
  return local(instant, zone).date;
}

function wallMinutes(date: Date, zone: string, instant: Date) {
  const wall = local(instant, zone);
  return (wall.date.getTime() - date.getTime()) / dayMs * 1440 + wall.minute;
}

function shiftEnd(schedule: Schedule) {
  return minutes(schedule.endTime) + (schedule.endTime < schedule.startTime ? 1440 : 0);
}

export function shiftEnded(date: Date, schedule: Schedule, now: Date) {
  return wallMinutes(date, schedule.timeZone, now) >= shiftEnd(schedule);
}

export function validateSchedule(schedule: Schedule) {
  try { local(new Date(), schedule.timeZone); }
  catch { throw new BadRequestException(); }
  const start = minutes(schedule.startTime), end = minutes(schedule.endTime);
  const duration = (end - start + 1440) % 1440;
  if (duration === 0 || schedule.breakMinutes >= duration || schedule.graceMinutes >= duration)
    throw new BadRequestException();
}

export function measures(date: Date, schedule: Schedule, checkIn: Date | null,
  checkOut: Date | null, now: Date): AttendanceMetrics {
  const start = minutes(schedule.startTime);
  const end = shiftEnd(schedule);
  const inShift = (instant: Date) => wallMinutes(date, schedule.timeZone, instant);
  const complete = checkIn !== null && checkOut !== null;
  const grossMinutes = complete ? Math.floor((checkOut.getTime() - checkIn.getTime()) / 60_000) : null;
  const workedMinutes = grossMinutes === null ? null : Math.max(0, grossMinutes - schedule.breakMinutes);
  return {
    status: !checkIn ? 'MISSING_CHECK_IN' : checkOut ? 'COMPLETE'
      : shiftEnded(date, schedule, now) ? 'MISSING_CHECK_OUT' : 'OPEN',
    lateMinutes: checkIn ? Math.max(0, Math.ceil(inShift(checkIn) - start - schedule.graceMinutes)) : null,
    earlyMinutes: checkOut ? Math.max(0, Math.ceil(end - inShift(checkOut))) : null,
    grossMinutes, workedMinutes,
    scheduledMinutes: end - start - schedule.breakMinutes,
  };
}

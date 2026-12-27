import { BadRequestException } from '@nestjs/common';

export const dayMs = 86_400_000;
export const dateValue = (value: string) => new Date(value + 'T00:00:00Z');
export const dateLabel = (value: Date) => value.toISOString().slice(0, 10);

export function monthBounds(year: number, month: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 9998 || !Number.isInteger(month) || month < 1 || month > 12)
    throw new BadRequestException();
  return { startDate: new Date(Date.UTC(year, month - 1, 1)), endDate: new Date(Date.UTC(year, month, 0)) };
}

export function payableUnpaidDates(unpaid: { startDate: Date; endDate: Date; excludedDates?: Date[] }[],
  startDate: Date, endDate: Date) {
  const dates = new Set<number>();
  for (const leave of unpaid) {
    const excluded = new Set(leave.excludedDates?.map(Number));
    for (let day = Math.max(+startDate, +leave.startDate); day <= Math.min(+endDate, +leave.endDate); day += dayMs)
      if (!excluded.has(day)) dates.add(day);
  }
  return dates;
}

export function proratedUnpaid(basis: number, unpaidDays: number, workingDays: number) {
  return Math.floor((basis * unpaidDays + workingDays / 2) / workingDays);
}

export function calculate(input: {
  basic: number; hra: number; otherEarnings: number; fixedDeductions: number;
  startDate: Date; endDate: Date; basicBasis: boolean;
  unpaid: { startDate: Date; endDate: Date; excludedDates?: Date[] }[]; present: Date[];
}) {
  const start = +input.startDate, end = +input.endDate;
  const workingDays = (end - start) / dayMs + 1;
  const presentDays = new Set(input.present.map(Number).filter(day => day >= start && day <= end)).size;
  const gross = input.basic + input.hra + input.otherEarnings;
  const unpaidDays = payableUnpaidDates(input.unpaid, input.startDate, input.endDate).size;
  const basis = input.basicBasis ? input.basic : gross;
  const unpaidDeduction = proratedUnpaid(basis, unpaidDays, workingDays);
  const net = gross - input.fixedDeductions - unpaidDeduction;
  if (!Number.isInteger(workingDays) || workingDays < 1 || gross > 2147483647 || net < 0)
    throw new BadRequestException();
  return { workingDays, paidDays: workingDays - unpaidDays, unpaidDays, presentDays, gross, unpaidDeduction, net };
}

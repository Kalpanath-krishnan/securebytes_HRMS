export const dayMs = 86_400_000;
export type Portion = 'FULL' | 'AM' | 'PM';
export type LeaveSpan = { startDate: Date; endDate: Date; portion?: Portion; excludedDates?: Date[] };

export function chargedUnits(span: LeaveSpan, from?: Date, to?: Date) {
  const start = Math.max(+span.startDate, from ? +from : -Infinity);
  const end = Math.min(+span.endDate, to ? +to : Infinity);
  if (end < start) return 0;
  const excluded = (span.excludedDates ?? []).filter(date => +date >= start && +date <= end).length;
  if (span.portion === 'AM' || span.portion === 'PM') return excluded ? 0 : 1;
  return ((end - start) / dayMs + 1 - excluded) * 2;
}

export function overlap(left: LeaveSpan, right: LeaveSpan) {
  const start = new Date(Math.max(+left.startDate, +right.startDate));
  const end = new Date(Math.min(+left.endDate, +right.endDate));
  if (+end < +start) return false;
  if (left.portion && right.portion && left.portion !== 'FULL' && right.portion !== 'FULL' &&
      left.portion !== right.portion) return false;
  const combined = [...(left.excludedDates ?? []), ...(right.excludedDates ?? [])];
  const excluded = new Set(combined.map(Number).filter(date => date >= +start && date <= +end));
  return excluded.size < (+end - +start) / dayMs + 1;
}

type Ledger = { days: number | null; halfDayOffset: number | null };
export function ledgerUnits(row: Ledger) {
  return 2 * (row.days ?? 0) + (row.halfDayOffset ?? 0);
}
export function encodeUnits(units: number) {
  const days = Math.sign(units) * Math.ceil(Math.abs(units) / 2);
  return { days, halfDayOffset: units - 2 * days };
}
export function requestDays<T extends LeaveSpan & { days: number }>(row: T) {
  return { ...row, calendarDays: row.days, days: chargedUnits(row) / 2 };
}
export function ledgerDays<T extends Ledger>(row: T) {
  return { ...row, days: ledgerUnits(row) / 2 };
}

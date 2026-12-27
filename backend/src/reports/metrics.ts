import type { ReportCell, ReportColumn } from '../../../shared/api-contracts';

export function clippedDays(start: Date, end: Date, from: Date, to: Date) {
  return Math.max(0, (Math.min(+end, +to) - Math.max(+start, +from)) / 86_400_000 + 1);
}
export function ratio(numerator: number, denominator: number) {
  return denominator ? Math.round(numerator * 10_000 / denominator) / 100 : null;
}
export function leaveTotals(groups: { kind: string; days: number }[]) {
  let allocated = 0, consumed = 0;
  for (const { kind, days } of groups) {
    if (kind === 'CONSUMPTION' || kind === 'RESTORATION') consumed -= days;
    else allocated += days;
  }
  return { allocated, consumed, remaining: allocated - consumed };
}
function csvCell(value: ReportCell) {
  if (value === null) return '""';
  if (typeof value === 'number') return String(value);
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csv(columns: ReportColumn[], rows: Record<string, ReportCell>[]) {
  return [columns.map(column => csvCell(column.label)).join(','),
    ...rows.map(row => columns.map(column => {
      const value = row[column.key] ?? null;
      return column.format === 'money' && typeof value === 'number'
        ? (value / 100).toFixed(2) : csvCell(value);
    }).join(',')),
  ].join('\r\n') + '\r\n';
}

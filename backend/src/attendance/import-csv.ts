import { BadRequestException } from '@nestjs/common';
import { isISO8601 } from 'class-validator';
import { dateLabel, dateValue } from './policy';

export const csvLimit = 128 * 1024;
export const csvRows = 500;
const columns = ['employeeNumber', 'workDate', 'checkIn', 'checkOut'];
const instant = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
export type ImportedPunch = { rowNumber: number; employeeNumber: string; workDate: Date; checkIn: Date; checkOut: Date };
export type RejectedRow = { rowNumber: number; code: string };

function cells(line: string) {
  const pattern = /(?:"((?:[^"]|"")*)"|([^",]*))(?:,|$)/gy;
  const parsed: string[] = [];
  let cursor = 0;
  do {
    const match = pattern.exec(line);
    if (!match) return null;
    parsed.push((match[1]?.replaceAll('""', '"') ?? match[2]).trim());
    cursor = pattern.lastIndex;
    if (cursor === line.length) {
      if (line.endsWith(',') && match[0].endsWith(',')) parsed.push('');
      break;
    }
  } while (cursor < line.length);
  return parsed;
}

function timestamp(value: string) {
  if (!instant.test(value) || !isISO8601(value, { strict: true, strictSeparator: true })) return null;
  const date = new Date(value);
  return Number.isFinite(+date) ? date : null;
}

// Minimal interchange format: CSV quoting is supported, but rows cannot
// contain embedded line breaks. Reject invalid UTF-8 and a non-exact header.
export function parseImport(bytes: Uint8Array, now: Date) {
  if (!bytes.length || bytes.length > csvLimit) throw new BadRequestException();
  let csv: string;
  try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new BadRequestException(); }
  if (csv.includes('\u0000')) throw new BadRequestException();
  const [header, ...lines] = csv.split(/\r\n|\n/);
  const fields = cells(header);
  if (!fields || fields.length !== columns.length || !columns.every((field, index) => fields[index] === field))
    throw new BadRequestException();
  const rows: ImportedPunch[] = [], rejected: RejectedRow[] = [];
  let rowCount = 0;
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    if (++rowCount > csvRows) throw new BadRequestException();
    const rowNumber = index + 2;
    const values = cells(line);
    if (!values || values.length !== columns.length) {
      rejected.push({ rowNumber, code: 'INVALID_COLUMNS' });
      continue;
    }
    const [employeeNumber, date, inValue, outValue] = values;
    const workDate = dateValue(date), checkIn = timestamp(inValue), checkOut = timestamp(outValue);
    if (!employeeNumber || employeeNumber.length > 40 || /[\x00-\x1f]/.test(employeeNumber)) {
      rejected.push({ rowNumber, code: 'INVALID_EMPLOYEE_NUMBER' });
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-') ||
        !Number.isFinite(+workDate) || dateLabel(workDate) !== date) {
      rejected.push({ rowNumber, code: 'INVALID_WORK_DATE' });
    } else if (!checkIn || !checkOut || checkIn >= checkOut || checkOut > now) {
      rejected.push({ rowNumber, code: 'INVALID_PUNCH_INTERVAL' });
    } else {
      rows.push({ rowNumber, employeeNumber, workDate, checkIn, checkOut });
    }
  }
  if (!rowCount) throw new BadRequestException();
  return { rowCount, rows, rejected };
}

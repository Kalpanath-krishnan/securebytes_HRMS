import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accumulateCoverage, calendarKey, emptyCoverage } from './calendar';
import { parseImport } from './import-csv';

test('calendar distinguishes prior roster, transfer-day uncertainty and unaccounted closed workdays', () => {
  const total = emptyCoverage();
  const zone = 'Asia/Kolkata';
  const date = (day: number) => new Date(Date.UTC(2025, 0, day));
  const schedule = { timeZone: zone, startTime: '09:00', endTime: '17:00' };
  const calendar = new Map([
    [calendarKey('first', date(2)), 'WORKDAY'],
    [calendarKey('first', date(3)), 'HOLIDAY'],
    [calendarKey('first', date(4)), 'WORKDAY'],
    [calendarKey('second', date(5)), 'WORKDAY'],
    [calendarKey('second', date(6)), 'WORKDAY'],
  ] as const);
  accumulateCoverage(total, {
    start: date(2), end: date(6), now: new Date('2025-01-06T08:00:00Z'),
    joiningDate: date(1), shifts: [{ effectiveFrom: date(1), schedule }],
    history: [
      { createdAt: date(1), current: { branchId: 'first', active: true } },
      { createdAt: new Date('2025-01-04T21:00:00Z'), current: { branchId: 'second', active: true } },
    ],
    leave: [{ startDate: date(4), endDate: date(4) }],
    presentDates: new Set(['2025-01-03']), calendar,
  });
  assert.deepEqual(total, { recordedPresenceDays: 1, approvedLeaveDays: 1, scheduledWorkdays: 3,
    holidayDays: 1, offDays: 0, unknownScheduleDays: 1, unaccountedWorkdays: 1, confirmedAbsences: null });
});

test('CSV validates UTF-8, required header, quoted identifiers, explicit offsets and row numbers', () => {
  const header = 'employeeNumber,workDate,checkIn,checkOut\r\n';
  const csv = header + '"EMP,1",2025-02-01,2025-02-01T09:00:00+05:30,2025-02-01T16:00:00+05:30\r\n' +
    'EMP2,2025-02-30,2025-02-01T09:00:00Z,2025-02-01T16:00:00Z\n' +
    'EMP3,2025-02-01,2025-02-01T09:00:00,2025-02-01T16:00:00Z\n' +
    'EMP4,2025-02-01,2025-02-01T09:00:00Z,2025-02-01T07:00:00Z\n';
  const now = new Date('2025-03-01');
  const result = parseImport(Buffer.from(csv), now);
  assert.equal(result.rowCount, 4);
  assert.equal(result.rows[0].employeeNumber, 'EMP,1');
  assert.equal(result.rows[0].checkIn.toISOString(), '2025-02-01T03:30:00.000Z');
  assert.deepEqual(result.rejected.map(row => [row.rowNumber, row.code]), [
    [3, 'INVALID_WORK_DATE'], [4, 'INVALID_PUNCH_INTERVAL'], [5, 'INVALID_PUNCH_INTERVAL'],
  ]);
  assert.throws(() => parseImport(Buffer.from('employeeNumber|workDate|checkIn|checkOut\nwrong'), now));
  assert.throws(() => parseImport(Uint8Array.from([255, 255]), now));
});

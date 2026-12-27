import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, dateValue, monthBounds } from './calculation';

test('clips unpaid leave to the calendar period, counts each day once and rounds paise', () => {
  const bounds = monthBounds(2025, 2);
  const day = dateValue('2025-02-01');
  const row = calculate({ ...bounds, basic: 3000000, hra: 1000000, otherEarnings: 500000,
    fixedDeductions: 150000, basicBasis: false, present: [day, day],
    unpaid: [{ startDate: dateValue('2025-01-31'), endDate: day }, { startDate: day, endDate: day }],
  });
  assert.deepEqual(row, { workingDays: 28, paidDays: 27, unpaidDays: 1, presentDays: 1, gross: 4500000,
    unpaidDeduction: 160714, net: 4189286 });
});
test('can use basic basis and does not infer absence from missing attendance', () => {
  const row = calculate({ ...monthBounds(2024, 2), basic: 2900000, hra: 1000000, otherEarnings: 0,
    fixedDeductions: 0, basicBasis: true, present: [],
    unpaid: [{ startDate: dateValue('2024-02-29'), endDate: dateValue('2024-03-01') }],
  });
  assert.equal(row.workingDays, 29);
  assert.equal(row.paidDays, 28);
  assert.equal(row.unpaidDeduction, 100000);
  assert.equal(row.net, 3800000);
});
test('invalid period or impossible net cannot produce a snapshot', () => {
  assert.throws(() => monthBounds(2025, 13));
  assert.throws(() => calculate({ ...monthBounds(2025, 1), basic: 1, hra: 0, otherEarnings: 0,
    fixedDeductions: 2, basicBasis: true, present: [], unpaid: [] }));
});

test('unpaid payroll inputs honor holiday exclusions frozen on the approved request', () => {
  const row = calculate({ ...monthBounds(2025, 2), basic: 2800, hra: 0, otherEarnings: 0, fixedDeductions: 0,
    basicBasis: true, present: [], unpaid: [
      { startDate: dateValue('2025-01-31'), endDate: dateValue('2025-02-02'), excludedDates: [dateValue('2025-02-01')] },
    ] });
  assert.equal(row.unpaidDays, 1);
  assert.equal(row.unpaidDeduction, 100);
  assert.equal(row.net, 2700);
});

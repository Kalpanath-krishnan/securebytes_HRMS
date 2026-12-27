import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clippedDays, csv, leaveTotals, ratio } from './metrics';
import { bounds, ReportQuery } from './query';

test('report ranges are UTC, inclusive, bounded and ordered', () => {
  const query = Object.assign(new ReportQuery(), { from: '2026-03-07', to: '2026-03-09' });
  const { from, to, until } = bounds(query);
  assert.equal(until.toISOString(), '2026-03-10T00:00:00.000Z');
  assert.equal(clippedDays(new Date('2026-03-01'), new Date('2026-03-08'), from, to), 2);
  assert.throws(() => bounds(Object.assign(query, { to: '2027-03-10' })));
  assert.throws(() => bounds(Object.assign(query, { to: '2026-03-06' })));
});
test('presence is unavailable when there are no observations; restoration offsets consumption', () => {
  assert.equal(ratio(0, 0), null);
  assert.equal(ratio(2, 3), 66.67);
  assert.deepEqual(leaveTotals([{ kind: 'OPENING', days: 8 }, { kind: 'ADJUSTMENT', days: -1 },
    { kind: 'CONSUMPTION', days: -3 }, { kind: 'RESTORATION', days: 1 }]),
  { allocated: 7, consumed: 2, remaining: 5 });
});
test('CSV quotes quotes/newlines, protects formula-like strings, and expresses money in INR', () => {
  const result = csv([{ key: 'text', label: 'Employee' }, { key: 'gross', label: 'Gross INR', format: 'money' }],
    [{ text: '  =1+1', gross: 120050 }, { text: 'Riley, "Demo"\nSample', gross: 0 }]);
  assert.equal(result, '"Employee","Gross INR"\r\n"\'  =1+1",1200.50\r\n"Riley, ""Demo""\nSample",0.00\r\n');
});

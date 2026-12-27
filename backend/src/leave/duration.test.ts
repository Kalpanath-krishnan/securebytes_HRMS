import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chargedUnits, encodeUnits, ledgerUnits, overlap } from './duration';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

test('AM and PM coexist, full-day conflicts, and an excluded holiday does not occupy a slot', () => {
  const am = { startDate: day(2), endDate: day(2), portion: 'AM' as const };
  const pm = { ...am, portion: 'PM' as const };
  const range = { startDate: day(1), endDate: day(3), excludedDates: [day(2)] };
  assert.equal(chargedUnits(am), 1);
  assert.equal(overlap(am, pm), false);
  assert.equal(overlap(am, { ...am, portion: 'FULL' }), true);
  assert.equal(overlap(range, am), false);
  assert.equal(chargedUnits(range), 4);
  assert.equal(chargedUnits(range, day(2), day(3)), 2);
});

test('signed ledger storage round-trips exact half-day units without changing old integer entries', () => {
  for (const units of [-7, -2, -1, 1, 2, 7]) {
    const row = encodeUnits(units);
    assert.equal(Math.sign(row.days), Math.sign(units));
    assert.equal(ledgerUnits(row), units);
  }
  assert.equal(ledgerUnits({ days: 3, halfDayOffset: 0 }), 6);
});

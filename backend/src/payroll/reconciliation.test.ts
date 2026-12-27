import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PayrollRecord } from '../generated/prisma/client';
import { monthBounds } from './calculation';
import { paymentPreparationCsv, reconcile } from './reconciliation';

const record: PayrollRecord = {
  id: 'id', companyId: 'company', periodId: 'period', employeeId: 'employee',
  reversesRecordId: null, calculationStatus: 'CALCULATED',
  employeeSnapshot: { number: 'S-001', name: '=Test Name', branchId: 'b', branch: 'Synthetic North' },
  salarySnapshot: { basic: 2800, hra: 700, otherEarnings: 0, basicBasis: true },
  inputSnapshot: { attendance: [{ date: '2025-02-02' }], unpaidDates: ['2025-02-01'],
    unpaidRequests: [{ chargedDates: ['2025-02-01'] }] },
  workingDays: 28, paidDays: 27, unpaidDays: 1, presentDays: 1, gross: 3500,
  unpaidDeduction: 100, fixedDeductions: 50, adjustment: -50, net: 3300,
};
const period = { ...monthBounds(2025, 2), basicBasis: true };

test('reconciles saved components and source counts, without inventing legacy branch data', () => {
  const legacy = { ...record, inputSnapshot: null, employeeSnapshot: { number: 'S-002', name: 'Legacy' } };
  const result = reconcile(period, [record, legacy]);
  assert.equal(result.total.net, 6600);
  assert.equal(result.sourcesAvailable, 1);
  assert.equal(result.legacyRecords, 1);
  assert.deepEqual(result.discrepancies, []);
  assert.equal(result.branches.find(row => row.label === 'Branch unavailable (legacy)')?.net, 3300);
  assert.deepEqual(reconcile(period, [{ ...record, presentDays: 2 }]).discrepancies, ['S-001']);
});

test('payment preparation escapes text and leaves unverified bank fields empty', () => {
  const result = paymentPreparationCsv('2025-02', [record, { ...record, net: 0 }]);
  assert.equal(result.rows, 1);
  assert.equal(result.net, 3300);
  assert.match(result.csv, /"'=Test Name","INR",33.00,"",""/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { dateValue, decisionStatus, separateReviewer, wholeDays } from './rules';

test('whole calendar days include both boundaries and weekends', () => {
  assert.equal(wholeDays(dateValue('2026-12-25'), dateValue('2026-12-27')), 3);
  assert.equal(wholeDays(dateValue('2028-02-29'), dateValue('2028-02-29')), 1);
  assert.throws(() => wholeDays(dateValue('2026-12-27'), dateValue('2026-12-25')), BadRequestException);
});
test('manager approval only advances a two-stage request', () => {
  assert.equal(decisionStatus('PENDING_MANAGER', 'MANAGER', 'APPROVE'), 'APPROVED');
  assert.equal(decisionStatus('PENDING_MANAGER', 'MANAGER_THEN_HR', 'APPROVE'), 'PENDING_HR');
  assert.equal(decisionStatus('PENDING_HR', 'MANAGER_THEN_HR', 'APPROVE'), 'APPROVED');
  assert.equal(decisionStatus('PENDING_HR', 'MANAGER_THEN_HR', 'REJECT'), 'REJECTED');
});
test('requester and subject cannot review', () => {
  assert.throws(() => separateReviewer('own', 'own', 'submitter'), ForbiddenException);
  assert.throws(() => separateReviewer('submitter', undefined, 'submitter'), ForbiddenException);
  assert.doesNotThrow(() => separateReviewer('manager', 'employee', 'employee'));
});

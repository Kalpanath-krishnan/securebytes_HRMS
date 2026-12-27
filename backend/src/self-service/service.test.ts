import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthIdentity } from '../../../shared/api-contracts';
import type { PrismaService } from '../prisma.service';
import { SelfService } from './service';

function identity(role: string): AuthIdentity {
  return { id: 'account', companyId: 'tenant', email: 'synthetic@example.invalid',
    company: { name: 'Synthetic' }, role: { id: 'role', name: role } };
}

function mocked(tables: object) {
  return new SelfService({
    $transaction: (action: (tx: object) => unknown) => action(tables),
  } as unknown as PrismaService);
}

test('employee attachment lookup includes tenant, linked owner, sharing and archive constraints', async () => {
  const service = mocked({ employeeDocument: {
    findFirst: async ({ where }: { where: unknown }) => {
      assert.deepEqual(where, {
        id: 'document', companyId: 'tenant', employee: { companyId: 'tenant', id: undefined, user: { id: 'account' } },
        employeeVisible: true, archivedAt: null,
      });
      return null;
    },
  } });
  await assert.rejects(service.download(identity('Employee'), 'document'), NotFoundException);
  await assert.rejects(service.download(identity('Manager'), 'document'), ForbiddenException);
  assert.throws(() => service.upload(identity('Employee'), 'employee', { title: 'Demo', employeeVisible: 'true' },
    Buffer.from('%PDF-1.4')), ForbiddenException);
});

test('self-review and stale phone approval stop before writing the employee record', async () => {
  const review = { decision: 'APPROVED', reason: 'Synthetic decision' } as const;
  const request = { status: 'PENDING', requestedBy: 'other', previousPhone: '555 0101',
    employee: { active: true, phone: '555 0102', user: { id: 'subject' } } };
  const service = mocked({ phoneChangeRequest: {
    findFirst: async ({ where }: { where: unknown }) => {
      assert.deepEqual(where, { companyId: 'tenant', id: 'request' });
      return request;
    },
  } });
  await assert.rejects(service.reviewPhone(identity('HR'), 'request', review), ConflictException);
  request.employee.user.id = 'account';
  await assert.rejects(service.reviewPhone(identity('HR'), 'request', review), ForbiddenException);
});

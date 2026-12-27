import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createApp } from './app';
import { PrismaService } from './prisma.service';
import type { Prisma } from './generated/prisma/client';
import { hashPassword } from './password';
import { ConflictException, ForbiddenException } from '@nestjs/common';

test('HTTP authentication with synthetic Prisma responses', async t => {
  const companyId = randomUUID(), id = randomUUID(), email = 'test@example.invalid';
  const password = randomBytes(24).toString('hex');
  Object.assign(process.env, { AUTH_COMPANY_ID: companyId, JWT_SECRET: randomBytes(32).toString('hex'),
    POSTGRES_USER: 'unused', POSTGRES_DB: 'unused', POSTGRES_PASSWORD: randomUUID() });
  const passwordHash = await hashPassword(password);
  assert.notEqual(passwordHash, await hashPassword(password));
  const app = await createApp();
  t.after(() => app.close());
  const db = app.get(PrismaService);
  const users = db.user;
  const activeSessions = new Set<string>();
  const events: { action: string; actorId?: string }[] = [];
  Object.defineProperty(db, '$transaction', { value: async (run: (tx: PrismaService) => unknown) => run(db) });
  Object.defineProperty(db.authSession, 'create', { value: async ({ data }: { data: { id: string } }) => {
    activeSessions.add(data.id);
  } });
  Object.defineProperty(db.authSession, 'updateMany', { value: async ({ where }: { where: { id: string } }) =>
    ({ count: Number(activeSessions.delete(where.id)) }) });
  Object.defineProperty(db.securityEvent, 'create', { value: async ({ data }: { data: typeof events[number] }) => events.push(data) });
  let allowed = true;
  let lookupFailure: Error | undefined;
  Object.defineProperties(users, {
    findUnique: { value: async ({where}: {where: unknown}) => {
      if (lookupFailure) throw lookupFailure;
      assert.deepEqual(where, { companyId_email: { companyId, email } });
      return { id, passwordHash, roleId: randomUUID() };
    }},
    findFirst: { value: async ({ where }: { where: Prisma.UserWhereInput }) => {
      const { sessions, ...identity } = where;
      assert.deepEqual(identity, { id, companyId, passwordHash: { not: null } });
      const sessionId = sessions?.some?.id;
      return allowed && typeof sessionId === 'string' && activeSessions.has(sessionId) ? { id, companyId, email, company: { name: 'Demo Company' },
        role: { id, name: 'Employee' } } : null;
    }}
  });
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl() + '/api/v1/';
  const login = (data: object) => fetch(base + 'auth/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const me = (token: string) => fetch(base + 'auth/me', { headers: { Authorization: 'Bearer ' + token } });
  async function error(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.status, status);
    assert.equal(body.code, code);
    assert.match(body.requestId, /^[0-9a-f-]{36}$/i);
    assert.equal(body.requestId, response.headers.get('X-Request-ID'));
    return body;
  }
  await t.test('public liveness', async () => {
    const response = await fetch(base + 'health', { headers: { 'X-Request-ID': 'untrusted' } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('X-Request-ID') ?? '', /^[0-9a-f-]{36}$/i);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });
  await t.test('reject malformed input and injected scope', async () => {
    const invalid = await error(await login({ email: 'bad', password }), 400, 'VALIDATION_ERROR');
    assert.deepEqual(invalid.details, [{ field: 'email', message: 'Invalid value' }]);
    for (const extra of [{ companyId: randomUUID() }, { role: 'HR' }]) {
      const injected = await error(await login({ email, password, ...extra }), 400, 'VALIDATION_ERROR');
      assert.equal(injected.details, undefined);
    }
  });
  await t.test('invalid password and token', async () => {
    await error(await login({ email, password: 'wrong' }), 401, 'UNAUTHENTICATED');
    await error(await me('invalid'), 401, 'UNAUTHENTICATED');
    await error(await fetch(base + 'auth/me'), 401, 'UNAUTHENTICATED');
  });
  await t.test('normalizes malformed JSON and unknown routes', async () => {
    await error(await fetch(base + 'auth/login', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: '{' }), 400, 'BAD_REQUEST');
    await error(await fetch(base + 'missing'), 404, 'NOT_FOUND');
  });
  await t.test('preserves exception statuses without leaking details', async () => {
    const privateMessage = 'private database diagnostic';
    try {
      lookupFailure = new ForbiddenException(privateMessage);
      await error(await login({ email, password }), 403, 'FORBIDDEN');
      lookupFailure = new ConflictException(privateMessage);
      await error(await login({ email, password }), 409, 'CONFLICT');
      lookupFailure = new Error(privateMessage);
      const body = await error(await login({ email, password }), 500, 'INTERNAL_ERROR');
      assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId', 'status']);
      assert.equal(body.message, 'Service unavailable');
    } finally {
      lookupFailure = undefined;
    }
  });
  await t.test('signed login, safe identity and revoked membership', async () => {
    const response = await login({ email, password });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(Object.keys(data), ['accessToken']);
    const identity = await me(data.accessToken);
    assert.deepEqual(await identity.json(), { id, companyId, email, company: { name: 'Demo Company' },
      role: { id, name: 'Employee' } });
    allowed = false;
    assert.equal((await me(data.accessToken)).status, 401);
    allowed = true;
  });
  await t.test('logout revokes only the presented session and keeps audit metadata minimal', async () => {
    const first = (await (await login({ email, password })).json()).accessToken;
    const second = (await (await login({ email, password })).json()).accessToken;
    const logout = () => fetch(base + 'auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + first } });
    assert.equal((await logout()).status, 204);
    await error(await logout(), 401, 'UNAUTHENTICATED');
    await error(await me(first), 401, 'UNAUTHENTICATED');
    assert.equal((await me(second)).status, 200);
    assert.equal(events.filter(event => event.action === 'SESSION_REVOKED').length, 1);
    assert.ok(events.every(event => Object.keys(event).every(key => ['action', 'actorId', 'companyId'].includes(key))));
  });
});

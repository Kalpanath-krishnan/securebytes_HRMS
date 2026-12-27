// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-leave-'));
const data = join(root, 'postgres');
const northstar = 'd3000000-0000-4000-8000-000000000001';
const harbor = 'd3000000-0000-4000-8000-000000000002';
const password = randomBytes(24).toString('hex');
const apps = [];
let started = false;
let step = 'setup';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  assert.equal(result.status, 0, command + ' ' + args[0] + ' failed: ' + result.stderr);
  return result.stdout.trim();
}

function pg(command, args, options) {
  return run(process.env.PG16_BIN ? join(process.env.PG16_BIN, command) : command, args, options);
}

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function verify() {
  const port = await freePort();
  Object.assign(process.env, {
    POSTGRES_USER: 'leave_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
    POSTGRES_PORT: String(port), AUTH_COMPANY_ID: northstar, JWT_SECRET: randomBytes(32).toString('hex'),
    DEMO_PASSWORD: password, NODE_ENV: 'development',
  });

  pg('initdb', ['-D', data, '-U', process.env.POSTGRES_USER, '--auth=scram-sha-256',
    '--pwfile=/dev/stdin', '--no-locale', '-E', 'UTF8'], { input: process.env.POSTGRES_PASSWORD + '\n' });
  pg('pg_ctl', ['-D', data, '-l', join(root, 'log'), '-o', '-h 127.0.0.1 -k "" -p ' + port, '-w', 'start']);
  started = true;
  const version = pg('psql', ['-h', '127.0.0.1', '-p', String(port), '-U', process.env.POSTGRES_USER,
    '-d', 'postgres', '-Atc', 'SHOW server_version'], { env: { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD } });
  assert.match(version, /^16\./);
  run('npm', ['run', 'db:deploy', '-w', 'backend']);
  assert.match(run('npm', ['run', 'db:status', '-w', 'backend']), /up to date/i);
  run('../node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource',
    '--to-schema', 'prisma/schema.prisma', '--exit-code'], { cwd: 'backend' });
  run('npm', ['run', 'demo:seed', '-w', 'backend']);
  console.log('PASS PostgreSQL ' + version + ': deploy, status, drift, seed');


  const { createApp } = require('../backend/dist/app.js');
  const { PrismaService } = require('../backend/dist/prisma.service.js');
  async function api(companyId) {
    process.env.AUTH_COMPANY_ID = companyId;
    const app = await createApp();
    apps.push(app);
    await app.listen(0, '127.0.0.1');
    return app;
  }
  const app = await api(northstar), other = await api(harbor);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  const db = app.get(PrismaService);
  async function call(path, token, status, method = 'GET', body, url = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response.json();
  }
  async function login(role, slug = 'northstar', url = base) {
    return (await call('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + slug + '.example.invalid', password,
    }, url)).accessToken;
  }
  const admin = await login('admin'), hr = await login('hr');
  const manager = await login('manager'), employee = await login('employee');
  const outsider = await login('admin', 'harbor', otherBase);
  const companyEmployees = (await call('/employees', admin, 200)).data;
  const profile = (await call('/employees/me', employee, 200)).data;
  const hrProfile = companyEmployees.find(row => row.employeeNumber === 'DEMO-2');
  const foreignProfile = (await call('/employees', outsider, 200, 'GET', undefined, otherBase)).data[0];
  const post = (path, token, body, status = 201, url) => call('/leave/' + path, token, status, 'POST', body, url);
  const put = (path, token, body, status = 200) => call('/leave/' + path, token, status, 'PUT', body);
  const get = (path, token, status = 200, url) => call('/leave/' + path, token, status, 'GET', undefined, url);
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const policy = (approval, options = {}) => ({
    effectiveFrom: day(-1), approval, allowCarryForward: false, ...options,
  });
  const reason = 'Synthetic leave integration test';
  const paid = (await post('types', hr, { name: 'Demo paid', active: true, paid: true })).data;
  const restricted = (await post('types', admin, { name: 'Demo restricted', active: true, paid: true })).data;
  const unpaid = (await post('types', admin, { name: 'Demo unpaid', active: true, paid: false })).data;
  const foreign = (await post('types', outsider, { name: 'Other paid', active: true, paid: true }, 201, otherBase)).data;
  const originalPolicy = (await post('types/' + paid.id + '/policies', admin, policy('MANAGER_THEN_HR'))).data;
  await post('types/' + restricted.id + '/policies', admin,
    policy('MANAGER', { employmentType: 'Not employed here', allowCarryForward: true }));
  await post('types/' + unpaid.id + '/policies', admin, policy('MANAGER'));
  await post('types/' + foreign.id + '/policies', admin, policy('MANAGER'), 404);
  await get('types/' + paid.id + '/policies', manager, 403);
  await put('types/' + paid.id, admin, { name: paid.name, active: true, paid: false }, 400);
  await post('types', employee, { name: 'Denied', active: true, paid: true }, 403);
  assert.equal((await get('types?date=' + day(2), employee)).data.some(type => type.id === restricted.id), false);
  const holiday = (await post('holidays', hr, { name: 'Synthetic holiday', date: day(2), active: true })).data;
  assert.equal((await get('holidays', employee)).data.length, 1);
  await put('holidays/' + holiday.id, admin, { name: holiday.name, date: day(2), active: false });
  assert.equal((await get('holidays', employee)).data.length, 0);
  assert.equal((await get('holidays', outsider, 200, otherBase)).data.length, 0);
  console.log('PASS leave configuration, eligibility, holiday visibility and tenant boundaries');

  const ledgerPath = 'balances/' + profile.id + '/ledger';
  const credit = (kind, days, status = 201, typeId = paid.id) => post(ledgerPath, hr, { typeId, kind, days, reason }, status);
  await credit('OPENING', 3);
  await credit('OPENING', 3, 409);
  await credit('CARRY_FORWARD', 1, 400);
  await credit('ADJUSTMENT', -4, 409);
  await credit('ALLOCATION', 2, 201, restricted.id);
  await credit('ACCRUAL', 1, 201, restricted.id);
  await credit('CARRY_FORWARD', 1, 201, restricted.id);
  await post('balances/' + foreignProfile.id + '/ledger', admin, { typeId: paid.id, kind: 'OPENING', days: 1, reason }, 404);
  await get('balances/' + hrProfile.id, employee, 404);
  await get('balances/' + hrProfile.id, manager, 404);
  const balance = async () => (await get('balances/me', employee)).data.find(row => row.type.id === paid.id).remaining;
  const apply = (typeId, start, end, status = 201, actor = employee) => post('applications', actor,
    { typeId, startDate: day(start), endDate: day(end), reason }, status);
  const decide = (id, token, decision, status = 201, url) =>
    post('applications/' + id + '/decision', token, { decision, reason }, status, url);
  const cancel = (id, token, status = 201) => post('applications/' + id + '/cancel', token, { reason }, status);
  const first = (await apply(paid.id, 1, 2)).data;
  assert.equal(first.days, 2);
  await apply(paid.id, 3, 2, 400);
  await apply(unpaid.id, 2, 3, 409);
  await apply(restricted.id, 3, 3, 400);
  await apply(foreign.id, 3, 3, 404);
  await post('applications', employee, { typeId: paid.id, startDate: day(3), endDate: day(3), reason,
    companyId: harbor, employeeId: foreignProfile.id, status: 'APPROVED' }, 400);
  const second = (await apply(paid.id, 3, 4)).data;
  const futurePolicy = (await post('types/' + paid.id + '/policies', admin,
    policy('MANAGER', { effectiveFrom: day(5), allowCarryForward: true }))).data;
  assert.notEqual(futurePolicy.id, originalPolicy.id);
  await decide(first.id, employee, 'APPROVE', 403);
  await decide(first.id, outsider, 'REJECT', 404, otherBase);
  await decide(first.id, hr, 'APPROVE', 403);
  assert.equal((await get('applications/pending', manager)).data.length, 2);
  assert.equal((await decide(first.id, manager, 'APPROVE')).data.status, 'PENDING_HR');
  assert.equal((await decide(second.id, manager, 'APPROVE')).data.status, 'PENDING_HR');
  assert.equal(await balance(), 3);
  assert.equal((await get('applications/pending', hr)).data.length, 2);

  // Login identity reloads the actor's role; temporarily promote the subject
  // in this isolated fixture to exercise self-approval beyond role denial.
  const employeeAccount = await db.user.findFirstOrThrow({ where: { companyId: northstar, employeeId: profile.id } });
  const hrRole = await db.role.findFirstOrThrow({ where: { companyId: northstar, name: 'HR' } });
  await db.user.update({ where: { id: employeeAccount.id }, data: { roleId: hrRole.id } });
  await decide(first.id, employee, 'APPROVE', 403);
  await db.user.update({ where: { id: employeeAccount.id }, data: { roleId: employeeAccount.roleId } });

  step = 'Concurrent approvals for the same balance';
  const approvals = await Promise.all([first, second].map(row => fetch(base + '/leave/applications/' + row.id + '/decision', {
    method: 'POST', headers: { Authorization: 'Bearer ' + hr, 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'APPROVE', reason }),
  })));
  assert.deepEqual(approvals.map(value => value.status).sort(), [201, 409]);
  const winner = approvals[0].status === 201 ? first : second;
  const loser = winner.id === first.id ? second : first;
  assert.equal(await balance(), 1);
  await decide(winner.id, hr, 'APPROVE', 409);
  await cancel(winner.id, employee, 403);
  await cancel(winner.id, admin);
  await cancel(winner.id, admin, 409);
  assert.equal(await balance(), 3);
  const old = (await get('applications/' + winner.id, employee)).data;
  assert.equal(old.policyId, originalPolicy.id);
  assert.equal(old.policy.approval, 'MANAGER_THEN_HR');
  assert.deepEqual(old.events.map(event => event.toStatus), ['PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'CANCELLED']);
  assert.ok(old.events.every(event => event.actorId && event.createdAt));
  await cancel(loser.id, employee);
  const history = (await get('balances/me/ledger', employee)).data;
  assert.equal(history.filter(entry => entry.kind === 'CONSUMPTION').length, 1);
  assert.equal(history.filter(entry => entry.kind === 'RESTORATION').length, 1);
  await assert.rejects(db.leaveLedger.delete({ where: { id: history[0].id } }));
  console.log('PASS two-level review, no self-approval, race-safe balance, policy history and exactly-once restoration');

  const otherManagerRole = await db.role.findFirstOrThrow({ where: { companyId: northstar, name: 'Manager' } });
  const hrAccount = await db.user.findFirstOrThrow({ where: { companyId: northstar, employeeId: hrProfile.id } });
  await db.user.update({ where: { id: hrAccount.id }, data: { roleId: otherManagerRole.id } });
  const future = (await apply(paid.id, 5, 5)).data;
  await decide(future.id, hr, 'REJECT', 404);
  await db.user.update({ where: { id: hrAccount.id }, data: { roleId: hrAccount.roleId } });
  assert.equal((await decide(future.id, manager, 'REJECT')).data.status, 'REJECTED');
  assert.equal(await balance(), 3);
  const pending = (await apply(unpaid.id, 6, 7)).data;
  await cancel(pending.id, employee);
  const approved = (await apply(unpaid.id, 6, 7)).data;
  await decide(approved.id, manager, 'APPROVE');
  const handoff = 'handoff/unpaid?from=' + day(7) + '&to=' + day(7);
  const feed = (await get(handoff, hr)).data;
  assert.deepEqual(feed.map(row => row.id), [approved.id]);
  assert.equal(feed[0].days, 2);
  assert.equal('reason' in feed[0], false);
  await get(handoff, employee, 403);
  assert.equal((await get(handoff, outsider, 200, otherBase)).data.length, 0);
  await cancel(approved.id, admin);
  assert.equal((await get(handoff, admin)).data.length, 0);
  assert.equal(await balance(), 3);
  step = 'Concurrent overlapping submissions';
  const overlap = await Promise.all([0, 1].map(() => fetch(base + '/leave/applications', {
    method: 'POST', headers: { Authorization: 'Bearer ' + employee, 'Content-Type': 'application/json' },
    body: JSON.stringify({ typeId: unpaid.id, startDate: day(8), endDate: day(9), reason }),
  })));
  assert.deepEqual(overlap.map(response => response.status).sort(), [201, 409]);
  const overlapping = (await overlap.find(response => response.status === 201).json()).data;
  await cancel(overlapping.id, employee);
  await put('types/' + unpaid.id, hr, { name: unpaid.name, active: false });
  await apply(unpaid.id, 8, 8, 400);
  console.log('PASS unrelated manager denial, rejection, pending cancellation, unpaid handoff and inactive type rejection');
}

verify().catch(error => {
  console.error('FAIL', step, error.message);
  process.exitCode = 1;
}).finally(async () => {
  await Promise.allSettled(apps.map(app => app.close()));
  try {
    if (started) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(root, { recursive: true, force: true });
  } catch {
    console.error('Temporary cluster cleanup failed:', root);
    process.exitCode = 1;
  }
});

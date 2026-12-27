// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-t15-'));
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
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'leave_t15_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  const db = app.get(PrismaService);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  async function call(path, token, status = 200, method = 'GET', body, url = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response.json();
  }
  const post = async (path, token, body, status = 201, url) => {
    const result = await call(path, token, status, 'POST', body, url);
    return status < 400 ? result.data : result;
  };
  async function login(role, company = 'northstar', url = base) {
    return (await call('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + company + '.example.invalid', password,
    }, url)).accessToken;
  }
  const hr = await login('hr'), admin = await login('admin'), manager = await login('manager');
  const employee = await login('employee'), outsider = await login('admin', 'harbor', otherBase);
  const foreignManager = await login('manager', 'harbor', otherBase);
  const profile = (await call('/employees/me', employee)).data;
  const foreign = (await call('/organization/branches', outsider, 200, 'GET', undefined, otherBase)).data[0];
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const leave = '/leave';
  const type = await post(leave + '/types', hr, { name: 'Synthetic flexible leave', active: true, paid: true });
  const policy = { effectiveFrom: day(0), approval: 'MANAGER_THEN_HR', allowCarryForward: false,
    allowHalfDay: true, excludeHolidays: true };
  const pinned = await post(leave + '/types/' + type.id + '/policies', hr, policy);
  await post(leave + '/types/' + type.id + '/policies', hr, {
    ...policy, effectiveFrom: day(1), approval: 'MANAGER', allowHalfDay: false, excludeHolidays: false,
  });
  const policyPath = leave + '/types/' + type.id + '/branch-policies';
  const branch = { branchId: profile.branchId, policyId: pinned.id, effectiveFrom: day(1) };
  await post(policyPath, employee, branch, 403);
  await post(policyPath, hr, { ...branch, branchId: foreign.id }, 404);
  await post(policyPath, hr, branch);
  const selected = (await call(leave + '/types?date=' + day(2), employee)).data.find(row => row.id === type.id);
  assert.equal(selected.policies[0].id, pinned.id);
  const otherBranch = (await call(leave + '/types?date=' + day(2), manager)).data.find(row => row.id === type.id);
  assert.equal(otherBranch.policies[0].allowHalfDay, false);

  const ledger = leave + '/balances/' + profile.id + '/ledger';
  await post(ledger, hr, { typeId: type.id, kind: 'OPENING', days: 2.5, reason: 'Synthetic opening' });
  await post(ledger, hr, { typeId: type.id, kind: 'ADJUSTMENT', days: 0.1, reason: 'Not a half-day unit' }, 400);
  const balance = async () => (await call(leave + '/balances/me', employee)).data.find(row => row.type.id === type.id).remaining;
  const applyBody = (start, end, portion = 'FULL', typeId = type.id) => ({
    typeId, startDate: day(start), endDate: day(end), portion, reason: 'Synthetic private reason',
  });
  const preview = async input => {
    const { typeId, startDate, endDate, portion } = input;
    return (await call(leave + '/preview?' + new URLSearchParams({ typeId, startDate, endDate, portion }), employee)).data;
  };
  const apply = (input, status = 201) => post(leave + '/applications', employee, input, status);
  const decide = (request, token, status = 201) => post(leave + '/applications/' + request.id + '/decision', token,
    { decision: 'APPROVE', reason: 'Synthetic approval' }, status);
  const cancel = (request, token) => post(leave + '/applications/' + request.id + '/cancel', token, { reason: 'Synthetic cancellation' });
  assert.equal((await preview(applyBody(2, 2, 'AM'))).days, 0.5);
  assert.equal((await apply(applyBody(2, 3, 'PM'), 400)).code, 'LEAVE_INELIGIBLE');
  assert.equal((await apply(applyBody(2, 5), 409)).code, 'LEAVE_INSUFFICIENT_BALANCE');
  const morning = await apply(applyBody(2, 2, 'AM'));
  const afternoon = await apply(applyBody(2, 2, 'PM'));
  assert.equal(morning.days, 0.5);
  assert.equal(morning.calendarDays, 1);
  assert.equal((await apply(applyBody(2, 2), 409)).code, 'LEAVE_OVERLAP');
  assert.equal((await apply(applyBody(2, 2, 'AM'), 409)).code, 'LEAVE_OVERLAP');
  const halfRange = '?from=' + day(2) + '&to=' + day(2);
  assert.equal((await call(leave + '/calendar' + halfRange, manager)).data.entries.length, 0);
  assert.equal((await call(leave + '/calendar' + halfRange, employee)).data.entries.length, 2);
  await decide(morning, hr, 403);
  assert.equal((await decide(morning, manager)).status, 'PENDING_HR');
  assert.equal(await balance(), 2.5);
  await decide(morning, hr);
  assert.equal(await balance(), 2);
  await cancel(afternoon, employee);
  assert.equal(await balance(), 2);
  await cancel(morning, admin);
  assert.equal(await balance(), 2.5);
  const history = (await call(leave + '/balances/me/ledger', employee)).data;
  assert.deepEqual(history.filter(row => row.requestId === morning.id).map(row => row.days).sort(), [-0.5, 0.5]);
  await post(ledger, hr, { typeId: type.id, kind: 'ADJUSTMENT', days: -0.5, reason: 'Synthetic adjustment' });
  assert.equal(await balance(), 2);
  console.log('PASS branch policy pin, separate AM/PM slots, structured validation, staged approval, and half-day debit/restoration/adjustment');

  const companyHoliday = await post(leave + '/holidays', hr, { name: 'Synthetic company holiday', date: day(4), active: true });
  const branchCalendar = '/attendance/calendar/' + profile.branchId;
  await post(branchCalendar, hr, { date: day(4), kind: 'HOLIDAY', reason: 'Same date as the company holiday' });
  await post(branchCalendar, hr, { date: day(5), kind: 'HOLIDAY', reason: 'Synthetic branch holiday' });
  const span = applyBody(4, 6);
  const plan = await preview(span);
  assert.equal(plan.calendarDays, 3);
  assert.equal(plan.days, 1);
  assert.equal(plan.holidays.length, 3);
  assert.deepEqual(plan.excludedDates, [day(4), day(5)]);
  const request = await apply(span);
  await call(leave + '/holidays/' + companyHoliday.id, hr, 200, 'PUT',
    { name: companyHoliday.name, date: day(4), active: false });
  await post(branchCalendar, hr, { date: day(5), kind: 'WORKDAY', reason: 'Later revision' });

  const unpaid = await post(leave + '/types', hr, { name: 'Synthetic unpaid', active: true, paid: false });
  await post(leave + '/types/' + unpaid.id + '/policies', hr, { ...policy, approval: 'MANAGER' });
  const unpaidHalf = await apply(applyBody(7, 7, 'AM', unpaid.id), 400);
  assert.equal(unpaidHalf.code, 'LEAVE_INELIGIBLE');
  await post(branchCalendar, hr, { date: day(7), kind: 'HOLIDAY', reason: 'Synthetic unpaid exclusion' });
  const unpaidRequest = await apply(applyBody(7, 8, 'FULL', unpaid.id));
  await decide(unpaidRequest, manager);
  const feed = (await call(leave + '/handoff/unpaid?from=' + day(7) + '&to=' + day(8), hr)).data;
  assert.deepEqual(feed.map(row => [row.id, row.days]), [[unpaidRequest.id, 1]]);
  assert.equal(feed[0].excludedDates[0].slice(0, 10), day(7));

  await decide(request, manager);
  await decide(request, hr);
  assert.equal(await balance(), 1);
  const detail = (await call(leave + '/applications/' + request.id, employee)).data;
  assert.equal(detail.days, 1);
  assert.deepEqual(detail.excludedDates.map(value => value.slice(0, 10)), plan.excludedDates);
  const range = '?from=' + day(4) + '&to=' + day(8);
  const team = (await call(leave + '/calendar' + range, manager)).data.entries;
  assert.deepEqual(team.map(row => row.id), [request.id, unpaidRequest.id]);
  assert.ok(team.every(row => !('reason' in row) && !('typeId' in row) && !('policyId' in row)));
  assert.deepEqual((await call(leave + '/calendar' + range, employee)).data.entries.map(row => row.id), [request.id, unpaidRequest.id]);
  assert.equal((await call(leave + '/calendar' + range, outsider, 403, 'GET', undefined, otherBase)).status, 403);
  assert.equal((await call(leave + '/calendar' + range, foreignManager, 200, 'GET', undefined, otherBase)).data.entries.length, 0);
  const clipped = (await call('/reports/dashboard?from=' + day(4) + '&to=' + day(5), hr)).data;
  assert.equal(clipped.approvedLeaveDays, 0);
  console.log('PASS de-duplicated holidays, immutable charges, private calendars, clipped reporting and whole-day unpaid handoff');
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

// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-ess-mss-'));
const data = join(root, 'postgres');
const northstar = 'd3000000-0000-4000-8000-000000000001';
const harbor = 'd3000000-0000-4000-8000-000000000002';
const password = randomBytes(24).toString('hex');
const apps = [];
let started = false;
let frontend;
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
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function verify() {
  const port = await freePort();
  Object.assign(process.env, {
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'ess_mss_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  async function api(company, port = 0) {
    process.env.AUTH_COMPANY_ID = company;
    const app = await createApp();
    apps.push(app);
    await app.listen(port, '127.0.0.1');
    return app;
  }
  const app = await api(northstar, process.env.ESS_QA_UI ? 3001 : 0), other = await api(harbor);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  const db = app.get(PrismaService);
  const migrations = await db.$queryRaw`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  assert.ok(migrations.some(row => row.migration_name === '20261226050000_profile_change_requests'));
  console.log('PASS T17 migration applied (' + migrations.length + ' total)');
  async function call(path, token, status = 200, method = 'GET', body, url = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response.json();
  }
  const post = async (path, token, body, status = 201, url) => (await call(path, token, status, 'POST', body, url)).data;
  async function login(role, company = 'northstar', url = base) {
    return (await call('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + company + '.example.invalid', password,
    }, url)).accessToken;
  }
  const hr = await login('hr'), manager = await login('manager'), employee = await login('employee');
  const admin = await login('admin');
  const otherHr = await login('hr', 'harbor', otherBase);
  const otherEmployee = await login('employee', 'harbor', otherBase);
  const otherManager = await login('manager', 'harbor', otherBase);
  const subject = (await call('/employees/me', employee)).data;
  const account = await call('/auth/me', employee);
  const profilePath = '/self-service/profile-changes';
  const activityPath = '/self-service/approval-activity';
  const nameInput = { field: 'NAME', firstName: 'Synthetic', lastName: 'Revision', reason: 'Private synthetic name reason' };
  const emailInput = { field: 'WORK_EMAIL', workEmail: 'profile-contact@example.invalid', reason: 'Private synthetic email reason' };
  await post(profilePath, employee, { ...nameInput, employeeId: subject.id }, 400);
  await post(profilePath, employee, { ...emailInput, workEmail: 'invalid' }, 400);
  await post(profilePath, employee, { ...nameInput, workEmail: emailInput.workEmail }, 400);
  await post(profilePath, manager, nameInput, 403);
  const name = await post(profilePath, employee, nameInput);
  const email = await post(profilePath, employee, emailInput);
  await post(profilePath, employee, nameInput, 409);
  const decide = (request, token, decision = 'APPROVED', status = 201, target = base) =>
    post(profilePath + '/' + request.id + '/decision', token, { decision, reason: 'Private synthetic reviewer reason' }, status, target);
  await decide(name, manager, 'APPROVED', 403);
  await decide(name, otherHr, 'APPROVED', 404, otherBase);
  assert.equal((await call(profilePath, otherEmployee, 200, 'GET', undefined, otherBase)).data.length, 0);
  const hrRole = await db.role.findFirstOrThrow({ where: { companyId: northstar, name: 'HR' } });
  const originalRole = (await db.user.findUniqueOrThrow({ where: { id: account.id }, select: { roleId: true } })).roleId;
  await db.user.update({ where: { id: account.id }, data: { roleId: hrRole.id } });
  await decide(name, employee, 'APPROVED', 403);
  await db.user.update({ where: { id: account.id }, data: { roleId: originalRole } });
  await decide(name, hr);
  const updated = await decide(email, hr);
  assert.equal(updated.status, 'APPROVED');
  const changed = (await call('/employees/me', employee)).data;
  assert.equal(changed.name, 'Synthetic Revision');
  assert.equal(changed.workEmail, emailInput.workEmail);
  assert.equal((await call('/auth/me', employee)).email, account.email);
  await login('employee');
  await call('/auth/login', undefined, 401, 'POST', { email: emailInput.workEmail, password });

  const stale = await post(profilePath, employee, { ...emailInput, workEmail: 'stale@example.invalid' });
  await db.employee.update({ where: { id: subject.id }, data: { workEmail: 'newer@example.invalid' } });
  await decide(stale, hr, 'APPROVED', 409);
  await decide(stale, hr, 'REJECTED');
  assert.equal((await call('/employees/me', employee)).data.workEmail, 'newer@example.invalid');
  await assert.rejects(db.profileChangeRequest.update({ where: { id: email.id }, data: { decisionReason: 'Mutation denied' } }));
  const concurrent = await post(profilePath, employee, { ...emailInput, workEmail: 'concurrent@example.invalid' });
  const reviews = await Promise.all([hr, admin].map(token => fetch(base + profilePath + '/' + concurrent.id + '/decision', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ decision: 'APPROVED', reason: 'Synthetic concurrent review' }),
  })));
  assert.deepEqual(reviews.map(response => response.status).sort(), [201, 409]);
  assert.equal((await call('/employees/me', employee)).data.workEmail, 'concurrent@example.invalid');

  const phone = await post('/self-service/phone-changes', employee, { phone: '+91 555 010 1111', reason: 'Private phone reason' });
  await post('/self-service/phone-changes/' + phone.id + '/decision', hr,
    { decision: 'APPROVED', reason: 'Synthetic review' });

  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const from = day(-2), to = day(10);
  const dates = new URLSearchParams({ from, to });
  const leaveType = await post('/leave/types', hr, { name: 'Synthetic assigned leave', paid: false, active: true });
  const first = await post('/leave/types/' + leaveType.id + '/policies', hr, {
    effectiveFrom: day(-3), approval: 'MANAGER_THEN_HR', allowCarryForward: false, excludeHolidays: true,
  });
  await post('/leave/types/' + leaveType.id + '/policies', hr, {
    effectiveFrom: day(0), approval: 'MANAGER', allowCarryForward: false, excludeHolidays: false,
  });
  await post('/leave/types/' + leaveType.id + '/branch-policies', hr,
    { branchId: subject.branchId, policyId: first.id, effectiveFrom: day(1) });
  await post('/leave/holidays', hr, { name: 'Synthetic company day', date: day(4), active: true });
  await post('/attendance/calendar/' + subject.branchId, hr, {
    date: day(5), kind: 'HOLIDAY', reason: 'Synthetic branch day',
  });
  const policies = (await call('/leave/types?date=' + day(2), employee)).data;
  assert.equal(policies.find(row => row.id === leaveType.id).policies[0].id, first.id);
  const leave = await post('/leave/applications', employee, {
    typeId: leaveType.id, startDate: day(2), endDate: day(2), reason: 'Private leave reason',
  });
  const queue = '/leave/applications/pending?' + dates;
  assert.equal((await call(queue, manager)).pagination.totalItems, 1);
  assert.equal((await call(queue, otherManager, 200, 'GET', undefined, otherBase)).pagination.totalItems, 0);
  await post('/leave/applications/' + leave.id + '/decision', manager, { decision: 'APPROVE', reason: 'Synthetic first stage' });
  await post('/leave/applications/' + leave.id + '/decision', hr, { decision: 'APPROVE', reason: 'Synthetic second stage' });
  const calendar = (await call('/leave/calendar?' + dates, manager)).data;
  assert.deepEqual(calendar.entries.map(row => row.id), [leave.id]);
  assert.equal('reason' in calendar.entries[0], false);
  assert.equal((await call('/leave/calendar?' + dates, otherManager, 200, 'GET', undefined, otherBase)).data.entries.length, 0);

  const schedule = { name: 'Synthetic UTC shift', startTime: '09:00', endTime: '17:00',
    timeZone: 'UTC', graceMinutes: 5, breakMinutes: 30, allowRemote: false };
  const workDate = day(-1);
  await db.attendanceRecord.create({ data: {
    companyId: northstar, employeeId: subject.id, date: new Date(workDate), originalIn: new Date(workDate + 'T09:00:00Z'),
    schedule, source: 'SELF_SERVICE',
  } });
  const correction = await post('/attendance/corrections', employee, {
    date: workDate, checkIn: workDate + 'T09:00:00Z', checkOut: workDate + 'T17:00:00Z', reason: 'Private attendance reason',
  });
  const correctionQueue = '/attendance/corrections?' + dates + '&status=PENDING';
  assert.equal((await call(correctionQueue, manager)).pagination.totalItems, 1);
  assert.equal((await call(correctionQueue, otherManager, 200, 'GET', undefined, otherBase)).pagination.totalItems, 0);
  await post('/attendance/corrections/' + correction.id + '/decision', manager, { decision: 'APPROVED', reason: 'Synthetic review' });
  assert.equal((await call('/attendance/summary?' + dates, manager)).data.coverage.recordedPresenceDays, 1);

  const activity = (await call(activityPath, employee)).data;
  assert.ok(activity.some(row => row.kind === 'LEAVE' && row.status === 'PENDING_HR' && row.requestId === leave.id));
  for (const kind of ['LEAVE', 'ATTENDANCE', 'PHONE', 'PROFILE'])
    assert.ok(activity.some(row => row.kind === kind && row.status === 'APPROVED'));
  assert.ok(activity.every(row => Object.keys(row).sort().join() === 'at,id,kind,requestId,status'));
  await call(activityPath, manager, 403);
  assert.equal((await call(activityPath, otherEmployee, 200, 'GET', undefined, otherBase)).data.length, 0);
  const employeeManager = (await db.employee.findUniqueOrThrow({ where: { id: subject.id }, select: { managerId: true } })).managerId;
  assert.ok(employeeManager);
  await db.employee.update({ where: { id: subject.id }, data: { managerId: null } });
  assert.equal((await call('/attendance/summary?' + dates, manager)).data.coverage.recordedPresenceDays, 0);
  assert.equal((await call('/leave/calendar?' + dates, manager)).data.entries.length, 0);
  await call('/leave/applications/' + leave.id, manager, 404);
  await db.employee.update({ where: { id: subject.id }, data: { managerId: employeeManager } });
  console.log('PASS profile review, stale rejection, unchanged login, assigned policies, own decision activity and scoped team data');

  let page;
  if (process.env.ESS_QA_UI) {
    step = 'Next self-service SSR';
    const port = await freePort();
    const url = 'http://127.0.0.1:' + port;
    frontend = spawn(process.execPath, ['../node_modules/next/dist/bin/next', 'start',
      '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: 'frontend', stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
    });
    for (let attempt = 0; attempt < 40; attempt++) {
      try { if ((await fetch(url + '/login')).ok) break; }
      catch { await new Promise(resolve => setTimeout(resolve, 200)); }
    }
    page = async (path, token, expected, status = 200) => {
      step = 'SSR ' + path;
      const response = await fetch(url + path, { headers: { Cookie: 'hrms_session=' + token } });
      assert.equal(response.status, status);
      const html = await response.text();
      for (const pattern of expected) assert.match(html, pattern);
      return html;
    };
    await page('/leave/policies?date=' + day(2), employee, [/My leave policies/, /Synthetic company day/, /Synthetic branch day/]);
    await page('/self-service/profile-changes', employee, [/My profile change requests/, /concurrent@example.invalid/]);
    const updates = await page('/self-service/activity', employee, [/Approval activity/, /awaiting HR/]);
    assert.doesNotMatch(updates, /Private synthetic name reason/);
    await page('/attendance/team?' + dates, manager, [/My team/, /Team leave calendar/, /Pending attendance corrections/]);
    console.log('PASS Next employee policies, profile requests, approval activity and Manager summary');
  }

  await require('./access-overview-checks.cjs')({ db, northstar, harbor, base, otherBase, password, call, hr, subject, page });
}

verify().catch(error => {
  console.error('FAIL', step, error.message);
  process.exitCode = 1;
}).finally(async () => {
  frontend?.kill('SIGTERM');
  await Promise.allSettled(apps.map(app => app.close()));
  try {
    if (started) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(root, { recursive: true, force: true });
  } catch {
    console.error('Temporary cluster cleanup failed:', root);
    process.exitCode = 1;
  }
});

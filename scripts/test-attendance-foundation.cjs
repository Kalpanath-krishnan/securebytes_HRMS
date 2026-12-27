// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-t13-'));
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
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'attendance_t13_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  async function api(company) {
    process.env.AUTH_COMPANY_ID = company;
    const app = await createApp();
    apps.push(app);
    await app.listen(0, '127.0.0.1');
    return app;
  }
  const app = await api(northstar), other = await api(harbor);
  const db = app.get(PrismaService);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  async function call(path, token, status = 200, method = 'GET', body, target = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(target + path, {
      method, headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }) },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response.json();
  }
  const post = async (path, token, body, status = 201, target = base) =>
    (await call(path, token, status, 'POST', body, target)).data;
  async function login(role, slug = 'northstar', target = base) {
    return (await call('/auth/login', undefined, 200, 'POST',
      { email: role + '@' + slug + '.example.invalid', password }, target)).accessToken;
  }
  const hr = await login('hr'), admin = await login('admin'), employee = await login('employee');
  const manager = await login('manager'), outsider = await login('admin', 'harbor', otherBase);
  const subject = (await call('/employees/me', employee)).data;
  const actor = await call('/auth/me', hr);
  const foreign = (await call('/employees', outsider, 200, 'GET', undefined, otherBase)).data[0];
  const otherBranch = (await call('/organization/branches', outsider, 200, 'GET', undefined, otherBase)).data[0].id;
  const branch = '/attendance/calendar/' + subject.branchId;
  const date = day => '2025-02-' + String(day).padStart(2, '0');
  const range = '?from=' + date(1) + '&to=' + date(7);
  const basis = { date: date(1), kind: 'WORKDAY', reason: 'Synthetic calendar' };
  await post('/attendance/calendar/' + otherBranch, hr, basis, 404);
  await post(branch, employee, basis, 403);
  await post(branch, manager, basis, 403);
  await post(branch, outsider, basis, 404, otherBase);
  await call(branch + range, employee, 403);
  await call(branch + '?from=2025-02-07&to=2025-02-01', hr, 400);
  await post(branch, hr, basis);
  await post(branch, admin, { date: date(2), kind: 'WORKDAY', reason: 'Initial classification' });
  assert.equal((await post(branch, hr, { date: date(2), kind: 'HOLIDAY', reason: 'Synthetic holiday revision' })).revision, 2);
  for (const day of [3, 4, 5]) await post(branch, hr, { date: date(day), kind: 'WORKDAY', reason: 'Synthetic workday' });
  await post(branch, hr, { date: date(6), kind: 'OFF_DAY', reason: 'Synthetic off day' });
  const days = (await call(branch + range, hr)).data;
  assert.equal(days.length, 6);
  assert.equal(days.find(row => row.date === date(2)).kind, 'HOLIDAY');

  // Deliberate historical roster for this disposable fixture, independent of seed runtime.
  await db.employeeAssignmentHistory.create({ data: { companyId: northstar, employeeId: subject.id, actorId: actor.id,
    current: { branchId: subject.branchId, active: true }, createdAt: new Date('2025-01-01T00:00:00Z') } });
  const schedule = { name: 'Synthetic calendar shift', startTime: '09:00', endTime: '17:00',
    timeZone: 'UTC', graceMinutes: 5, breakMinutes: 30, allowRemote: false };
  const shift = await post('/shifts', admin, { ...schedule, active: true });
  await db.shiftAssignment.create({ data: { companyId: northstar, employeeId: subject.id, shiftId: shift.id,
    assignedBy: actor.id, effectiveFrom: new Date('2025-01-01'), schedule } });
  const originalIn = new Date(date(1) + 'T09:00:00Z');
  const originalOut = new Date(date(1) + 'T17:00:00Z');
  const raw = await db.attendanceRecord.create({ data: {
    companyId: northstar, employeeId: subject.id, date: new Date(date(1)), originalIn, originalOut, schedule, source: 'SELF_SERVICE',
  } });
  const adjustedOut = date(1) + 'T17:15:00Z';
  const correction = await post('/attendance/corrections', employee, {
    date: date(1), checkIn: originalIn.toISOString(), checkOut: adjustedOut, reason: 'Synthetic correction',
  });
  await post('/attendance/corrections/' + correction.id + '/decision', manager, { decision: 'APPROVED', reason: 'Synthetic review' });
  await post('/attendance/corrections', employee, {
    date: date(5), checkIn: date(5) + 'T09:00:00Z', checkOut: null, reason: 'Unapproved missing-punch submission',
  });
  const leaveType = await post('/leave/types', hr, { name: 'Calendar QA unpaid', active: true, paid: false });
  await post('/leave/types/' + leaveType.id + '/policies', hr, { effectiveFrom: '2025-01-01', approval: 'MANAGER', allowCarryForward: false });
  const approvedLeave = await post('/leave/applications', employee, {
    typeId: leaveType.id, startDate: date(3), endDate: date(3), reason: 'Synthetic leave',
  });
  await post('/leave/applications/' + approvedLeave.id + '/decision', manager, { decision: 'APPROVE', reason: 'Synthetic approval' });

  const summary = '/attendance/summary' + range + '&employeeId=' + subject.id;
  await call(summary, outsider, 404, 'GET', undefined, otherBase);
  await call('/attendance/summary' + range + '&employeeId=' + foreign.id, employee, 404);
  const observed = (await call(summary, employee)).data;
  assert.equal(observed.records, 1);
  assert.equal(observed.workedMinutes, 465);
  assert.deepEqual(observed.coverage, { recordedPresenceDays: 1, approvedLeaveDays: 1, scheduledWorkdays: 4,
    holidayDays: 1, offDays: 1, unknownScheduleDays: 1, unaccountedWorkdays: 2, confirmedAbsences: null });
  assert.deepEqual((await call(summary, manager)).data.coverage, observed.coverage);
  console.log('PASS scoped branch revisions, expected workdays, approved leave, unknown schedules and unaccounted—not absent');

  const otherNumber = 'OTHER-COMPANY-ONLY';
  await db.employee.update({ where: { id: foreign.id }, data: { employeeNumber: otherNumber } });
  const header = 'employeeNumber,workDate,checkIn,checkOut';
  function row(day, end = '17:00:00', number = subject.employeeNumber) {
    return [number, date(day), date(day) + 'T09:00:00Z', date(day) + 'T' + end + 'Z'].join(',');
  }
  function file(rows, first = header) {
    const data = new FormData();
    data.set('source', 'Synthetic device export');
    data.set('file', new Blob([[first, ...rows].join('\n')], { type: 'text/csv' }), 'synthetic.csv');
    return data;
  }
  const imports = '/attendance/imports';
  await post(imports, employee, file([row(1)]), 403);
  await post(imports, hr, file([row(1)], 'wrong,header'), 400);
  const staged = await post(imports, hr, file([
    row(1), row(4), row(4), row(4, '17:00:00', otherNumber),
    'DEMO-4,2025-02-30,2025-02-01T09:00:00Z,2025-02-01T17:00:00Z',
    row(5, '08:00:00'), 'DEMO-4,2025-02-06,2025-02-05T09:00:00Z,2025-02-05T17:00:00Z',
  ]));
  assert.deepEqual(staged.rows.map(item => item.result), ['MATCHED_ORIGINAL', 'NO_RECORD']);
  assert.deepEqual(staged.rejected.map(item => item.code), [
    'DUPLICATE_EMPLOYEE_DATE', 'EMPLOYEE_UNAVAILABLE', 'INVALID_WORK_DATE', 'INVALID_PUNCH_INTERVAL', 'WORK_DATE_OR_SHIFT_MISMATCH',
  ]);
  const duplicate = await post(imports, hr, file([row(1), row(4)]));
  assert.equal(duplicate.rows.length, 0);
  assert.deepEqual(duplicate.rejected.map(item => item.code), ['ALREADY_STAGED', 'ALREADY_STAGED']);
  const effective = await post(imports, hr, file([row(1, '17:15:00')]));
  assert.equal(effective.rows[0].result, 'MATCHED_EFFECTIVE');
  const conflict = await post(imports, hr, file([row(1, '17:30:00')]));
  assert.equal(conflict.rows[0].result, 'CONFLICT');
  await call(imports + '/' + staged.id, outsider, 404, 'GET', undefined, otherBase);
  assert.equal((await call(imports + '/' + staged.id, admin)).data.rows.length, 2);
  assert.equal(await db.attendanceRecord.count({ where: { companyId: northstar, employeeId: subject.id } }), 2);
  const persisted = await db.attendanceRecord.findUniqueOrThrow({ where: { id: raw.id } });
  assert.equal(+persisted.originalIn, +originalIn);
  assert.equal(+persisted.originalOut, +originalOut);
  assert.equal(await db.attendanceCorrection.count({ where: { companyId: northstar, recordId: raw.id } }), 1);
  assert.deepEqual((await call(summary, employee)).data, observed);
  await assert.rejects(db.attendanceImportBatch.update({ where: { id: staged.id }, data: { source: 'Mutation denied' } }));
  console.log('PASS CSV validation, scope, duplication, reconciliation and source-record preservation');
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

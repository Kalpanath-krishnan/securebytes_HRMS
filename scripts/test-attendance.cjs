// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-attendance-'));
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
    POSTGRES_USER: 'attendance_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  const { shiftDate } = require('../backend/dist/attendance/policy.js');
  async function api(companyId) {
    process.env.AUTH_COMPANY_ID = companyId;
    const app = await createApp();
    apps.push(app);
    await app.listen(0, '127.0.0.1');
    return app;
  }
  const app = await api(northstar);
  const other = await api(harbor);
  const db = app.get(PrismaService);
  const base = (await app.getUrl()) + '/api/v1';
  const otherBase = (await other.getUrl()) + '/api/v1';

  async function request(path, status, { method = 'GET', token, body, url = base } = {}) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response.json();
  }
  const post = (path, token, body, status = 201, url) => request(path, status, { method: 'POST', token, body, url });
  const get = (path, token, status = 200, url) => request(path, status, { token, url });
  const put = (path, token, body, status = 200) => request(path, status, { method: 'PUT', token, body });
  async function login(role, company = 'northstar', url) {
    return (await post('/auth/login', undefined, {
      email: role + '@' + company + '.example.invalid', password,
    }, 200, url)).accessToken;
  }
  const [admin, hr, manager, worker, outsider] = await Promise.all([
    login('admin'), login('hr'), login('manager'), login('employee'), login('admin', 'harbor', otherBase),
  ]);
  const employee = (await get('/employees/me', worker)).data;
  const directory = (await get('/employees', admin)).data;
  const hrEmployee = directory.find(record => record.workEmail.startsWith('hr@'));
  const adminEmployee = directory.find(record => record.workEmail.startsWith('admin@'));
  const foreign = (await get('/employees', outsider, 200, otherBase)).data[0];
  const daySchedule = { name: 'QA day', startTime: '00:00', endTime: '23:59', timeZone: 'UTC',
    graceMinutes: 5, breakMinutes: 30, allowRemote: false, active: true };
  const nightSchedule = { ...daySchedule, name: 'QA night', startTime: '22:00', endTime: '06:00', allowRemote: true };
  const today = new Date().toISOString().slice(0, 10);
  const day = (await post('/shifts', admin, daySchedule)).data;
  const otherShift = (await post('/shifts', outsider, daySchedule, 201, otherBase)).data;
  await post('/shifts', hr, daySchedule, 403);
  await post('/shifts', admin, { ...daySchedule, timeZone: 'Not/AZone' }, 400);
  await post('/shifts', admin, { ...daySchedule, endTime: '00:00' }, 400);
  await post('/shifts/assignments/' + foreign.id, admin, { shiftId: day.id, effectiveFrom: today }, 404);
  await post('/shifts/assignments/' + employee.id, admin, { shiftId: otherShift.id, effectiveFrom: today }, 404);
  await post('/shifts/assignments/' + employee.id, admin, { shiftId: day.id, effectiveFrom: today });
  await post('/shifts/assignments/' + employee.id, admin, { shiftId: day.id, effectiveFrom: today }, 409);
  await put('/shifts/' + day.id, admin, { ...daySchedule, active: false, breakMinutes: 10 });
  await post('/shifts/assignments/' + hrEmployee.id, admin, { shiftId: day.id, effectiveFrom: today }, 400);
  const history = (await get('/shifts/assignments/' + employee.id, worker)).data;
  assert.equal(history[0].schedule.breakMinutes, 30);
  assert.equal((await get('/attendance/openapi', admin)).openapi, '3.0.3');
  // Pick a fixed-offset IANA zone where the current wall clock is after
  // midnight, but still inside the overnight shift. No clock mocking.
  const offset = ((2 - new Date().getUTCHours() + 36) % 24) - 12;
  const overnightZone = offset === 0 ? 'UTC' : 'Etc/GMT' + (offset > 0 ? '-' : '+') + Math.abs(offset);
  const overnight = { ...daySchedule, name: 'Overnight punch test', startTime: '22:00',
    endTime: '06:00', timeZone: overnightZone, allowRemote: true };
  const foreignWorker = await login('employee', 'harbor', otherBase);
  const foreignProfile = (await get('/employees/me', foreignWorker, 200, otherBase)).data;
  const foreignNight = (await post('/shifts', outsider, overnight, 201, otherBase)).data;
  const overnightDate = shiftDate(new Date(), overnight).toISOString().slice(0, 10);
  await post('/shifts/assignments/' + foreignProfile.id, outsider,
    { shiftId: foreignNight.id, effectiveFrom: overnightDate }, 201, otherBase);
  const nightIn = (await post('/attendance/check-in', foreignWorker, { remote: true }, 201, otherBase)).data;
  const nightOut = (await post('/attendance/check-out', foreignWorker, {}, 201, otherBase)).data;
  assert.equal(nightIn.date, overnightDate);
  assert.equal(nightOut.date, nightIn.date);
  assert.equal(nightOut.originalIn, nightIn.originalIn);
  assert.equal(nightOut.remote, true);
  console.log('PASS shift validation, assignment, isolation and historical snapshot');

  await post('/attendance/check-out', worker, {}, 409);
  await post('/attendance/check-in', worker, { employeeId: foreign.id, companyId: harbor, role: 'HR' }, 400);
  await post('/attendance/check-in', worker, { remote: true }, 400);
  await post('/attendance/check-in', manager, {}, 403);
  const checkIns = await Promise.all([201, 409].map(() =>
    fetch(base + '/attendance/check-in', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + worker }, body: '{}',
    })));
  assert.deepEqual(checkIns.map(result => result.status).sort(), [201, 409]);
  const original = (await checkIns.find(result => result.status === 201).json()).data;
  assert.equal(original.status, 'OPEN');
  const punched = (await post('/attendance/check-out', worker, {})).data;
  assert.equal(punched.status, 'COMPLETE');
  assert.equal(punched.originalIn, original.originalIn);
  assert.equal(punched.schedule.breakMinutes, 30);
  await post('/attendance/check-in', worker, {}, 409);
  await post('/attendance/check-out', worker, {}, 409);
  assert.equal((await get('/attendance?from=' + today + '&to=' + today, manager)).pagination.totalItems, 1);
  await get('/attendance?employeeId=' + hrEmployee.id, manager, 404);
  await get('/attendance?employeeId=' + hrEmployee.id, worker, 404);
  await get('/attendance?employeeId=' + foreign.id, admin, 404);
  await get('/attendance?employeeId=' + employee.id, outsider, 404, otherBase);
  await get('/attendance', undefined, 401);
  console.log('PASS real punches, duplicate prevention, date filters and reading boundaries');

  const night = (await post('/shifts', admin, nightSchedule)).data;
  // Synthetic historical assignments simulate a previous roster without changing the system clock.
  const date = '2025-02-01';
  for (const target of [employee, hrEmployee, adminEmployee]) {
    await db.shiftAssignment.create({ data: { companyId: northstar, employeeId: target.id, shiftId: night.id,
      effectiveFrom: new Date(date), assignedBy: randomUUID(), schedule: nightSchedule } });
  }
  assert.equal(shiftDate(new Date('2025-02-02T02:00:00Z'), nightSchedule).toISOString().slice(0, 10), date);
  const draft = { date, checkIn: '2025-02-01T22:20:00Z', checkOut: '2025-02-02T05:40:00Z', reason: 'Synthetic missed punches' };
  await post('/attendance/corrections', worker, { ...draft, checkIn: '2025-02-01T22:20:00' }, 400);
  await post('/attendance/corrections', worker, { ...draft, checkOut: '2025-02-01T21:40:00Z' }, 400);
  await post('/attendance/corrections', worker, { ...draft, checkOut: '2099-01-01T21:40:00Z' }, 400);
  await post('/attendance/corrections', worker, { ...draft, checkIn: '2025-02-02T22:20:00Z', checkOut: null }, 400);
  const correction = (await post('/attendance/corrections', worker, draft)).data;
  await post('/attendance/corrections', worker, draft, 409);
  const decision = (id, token, approve, status = 201, url) =>
    post('/attendance/corrections/' + id + '/decision', token, {
      decision: approve ? 'APPROVED' : 'REJECTED', reason: 'Synthetic review',
    }, status, url);
  const summary = '/attendance/summary?from=' + date + '&to=' + date;
  assert.equal((await get(summary, worker)).data.records, 0);
  assert.equal((await get('/attendance?from=' + date + '&to=' + date, worker)).data[0].status, 'MISSING_CHECK_IN');
  await decision(correction.id, worker, true, 403);
  await decision(correction.id, outsider, true, 404, otherBase);
  await decision(correction.id, manager, true);
  await decision(correction.id, manager, false, 409);
  const approved = (await get('/attendance?from=' + date + '&to=' + date, worker)).data[0];
  assert.equal(approved.originalIn, null);
  assert.equal(approved.originalOut, null);
  assert.equal(approved.lateMinutes, 15);
  assert.equal(approved.earlyMinutes, 20);
  assert.equal(approved.workedMinutes, 410);
  const rejection = (await post('/attendance/corrections', worker, { ...draft, checkOut: null })).data;
  await decision(rejection.id, manager, false);
  assert.equal((await get(summary, worker)).data.workedMinutes, 410);
  const audit = (await get('/attendance/corrections?from=' + date + '&to=' + date, worker)).data;
  assert.deepEqual(audit.map(entry => entry.status).sort(), ['APPROVED', 'REJECTED']);
  assert.ok(audit.every(entry => entry.requestedBy && entry.decidedBy && entry.decidedAt && entry.decisionReason));
  const hrDraft = (await post('/attendance/corrections/employee/' + hrEmployee.id, admin, { ...draft, checkOut: null })).data;
  await decision(hrDraft.id, manager, true, 404);
  await decision(hrDraft.id, admin, true, 403);
  await decision(hrDraft.id, hr, true, 403);
  await decision(hrDraft.id, hr, false, 403);
  const adminDraft = (await post('/attendance/corrections/employee/' + adminEmployee.id, admin, { ...draft, checkOut: null })).data;
  await decision(adminDraft.id, hr, true);
  const missing = (await get('/attendance?employeeId=' + adminEmployee.id + '&from=' + date + '&to=' + date, admin)).data[0];
  assert.equal(missing.status, 'MISSING_CHECK_OUT');
  // A correction to real punches also preserves the original clock values.
  const adjustPunch = (await post('/attendance/corrections', worker, {
    date: today, checkIn: punched.originalIn, checkOut: punched.originalOut, reason: 'Reconcile synthetic punch',
  })).data;
  await decision(adjustPunch.id, admin, true);
  const retained = (await get('/attendance?from=' + today + '&to=' + today, worker)).data[0];
  assert.equal(retained.originalIn, punched.originalIn);
  assert.equal(retained.originalOut, punched.originalOut);
  await assert.rejects(db.attendanceRecord.update({
    where: { id: punched.id }, data: { originalIn: new Date(Date.parse(punched.originalIn) - 60_000) },
  }));
  assert.equal((await db.attendanceRecord.findUniqueOrThrow({ where: { id: punched.id } })).originalIn.toISOString(),
    punched.originalIn);
  console.log('PASS overnight rules, missing punches, approved/rejected totals, audit, reviewer boundaries and original punches');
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

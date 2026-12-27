// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-reports-'));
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
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function verify() {
  const port = await freePort();
  Object.assign(process.env, {
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'reports_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  const financePassword = randomBytes(24).toString('hex');
  process.env.DEMO_FINANCE_PASSWORD = financePassword;
  run('npm', ['run', 'demo:payroll', '-w', 'backend']);
  async function api(company, port = 0) {
    process.env.AUTH_COMPANY_ID = company;
    const app = await createApp();
    apps.push(app);
    await app.listen(port, '127.0.0.1');
    return app;
  }
  const app = await api(northstar, process.env.REPORT_QA_UI ? 3001 : 0), other = await api(harbor);
  const db = app.get(PrismaService);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';

  async function call(path, token, status = 200, method = 'GET', body, url = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response;
  }
  const json = async (...args) => (await call(...args)).json();
  const post = async (path, token, body) => (await json(path, token, 201, 'POST', body)).data;
  async function login(role, slug = 'northstar', url = base) {
    return (await json('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + slug + '.example.invalid', password: role === 'finance' ? financePassword : password,
    }, url)).accessToken;
  }
  const hr = await login('hr'), admin = await login('admin'), finance = await login('finance');
  const employee = await login('employee'), manager = await login('manager'), outsider = await login('admin', 'harbor', otherBase);
  const subject = (await json('/employees/me', employee)).data;
  const actor = await json('/auth/me', hr);
  const options = (await json('/reports/options', hr)).data;
  const foreignBranch = (await json('/reports/options', outsider, 200, 'GET', undefined, otherBase)).data.branches[0];
  assert.equal((await json('/reports/options', finance)).data.branches.length, 0);

  for (const token of [employee, manager]) {
    await call('/reports/dashboard', token, 403);
    await call('/reports/payroll-register/export', token, 403);
  }
  await call('/reports/employees/export', finance, 403);
  await call('/reports/dashboard', finance, 403);
  await call('/reports/employees', undefined, 401);
  await call('/reports/employees?companyId=' + harbor, hr, 400);
  await call('/reports/employees?from=2025-01-10&to=2025-01-09', hr, 400);
  await call('/reports/employees?from=2024-01-01&to=2025-12-31', hr, 400);
  assert.equal((await json('/reports/employees?branchId=' + foreignBranch.id, hr)).pagination.totalItems, 0);
  const january = 'from=2025-01-01&to=2025-01-31';
  const february = 'from=2025-02-01&to=2025-02-28';
  const branch = 'branchId=' + subject.branchId;
  const department = 'departmentId=' + subject.departmentId;
  const slice = (await json('/reports/employees?' + branch + '&' + department + '&status=active&pageSize=1', hr));
  assert.equal(slice.pagination.totalItems, 1);
  assert.equal(slice.data[0].number, subject.employeeNumber);
  const byDepartment = (await json('/reports/distribution', hr)).data.filter(row => row.category === 'Department');
  assert.equal(byDepartment.reduce((sum, row) => sum + row.count, 0), 5);
  assert.equal((await json('/reports/joinings?' + january, hr)).pagination.totalItems, 5);
  assert.equal((await json('/reports/joinings?' + february, hr)).pagination.totalItems, 0);
  assert.equal((await json('/reports/dashboard?' + january, hr)).data.joined, 5);

  const attendance = await db.attendanceRecord.create({ data: {
    companyId: northstar, employeeId: subject.id, date: new Date('2025-02-03'),
    originalIn: new Date('2025-02-03T09:45:00Z'), source: 'SELF_SERVICE',
    schedule: { name: 'QA', startTime: '09:00', endTime: '17:00', timeZone: 'UTC',
      graceMinutes: 5, breakMinutes: 30, allowRemote: false },
  } });
  await db.attendanceCorrection.create({ data: {
    companyId: northstar, recordId: attendance.id, requestedBy: actor.id, reason: 'Synthetic attendance',
    originalIn: attendance.originalIn, baselineIn: attendance.originalIn, requestedIn: new Date('2025-02-03T09:10:00Z'),
    requestedOut: new Date('2025-02-03T16:50:00Z'), status: 'APPROVED', pendingKey: null,
    decidedBy: actor.id, decidedAt: new Date(), approvedRevision: 1, decisionReason: 'Synthetic fixture',
  } });
  await db.attendanceRecord.create({ data: {
    companyId: northstar, employeeId: subject.id, date: new Date('2025-02-04'),
    schedule: attendance.schedule, source: 'CORRECTION',
  } });
  await post('/attendance/corrections', employee, {
    date: '2025-02-04', checkIn: '2025-02-04T09:10:00Z', checkOut: '2025-02-04T17:00:00Z',
    reason: 'Synthetic pending correction',
  });
  const daily = await json('/reports/attendance-daily?' + february + '&' + department, hr);
  assert.equal(daily.pagination.totalItems, 2);
  const effective = daily.data.find(row => row.date === '2025-02-03');
  assert.equal(effective.checkIn, '2025-02-03T09:10:00.000Z');
  assert.equal(effective.correction, 'APPROVED');
  assert.equal(effective.workedMinutes, 430);
  const [monthly] = (await json('/reports/attendance-summary?' + february, hr)).data;
  assert.equal(monthly.present, 1);
  assert.equal(monthly.late, 1);
  assert.equal(monthly.early, 1);
  assert.equal(monthly.rate, 50);
  assert.equal(monthly.absent, null);
  const exceptions = (await json('/reports/attendance-exceptions?' + february, hr)).data;
  assert.ok(exceptions.some(row => row.status === 'MISSING_CHECK_IN'));
  assert.ok(exceptions.some(row => row.approved === 1));

  async function leaveType(name, paid) {
    const type = await post('/leave/types', hr, { name, paid, active: true });
    await post('/leave/types/' + type.id + '/policies', hr, {
      effectiveFrom: '2025-01-01', approval: 'MANAGER', allowCarryForward: false,
    });
    return type;
  }
  const paid = await leaveType('Synthetic paid', true), unpaid = await leaveType('Synthetic unpaid', false);
  await post('/leave/balances/' + subject.id + '/ledger', hr, {
    typeId: paid.id, kind: 'OPENING', days: 8, reason: 'Private fixture reason',
  });
  const approved = await post('/leave/applications', employee, {
    typeId: paid.id, startDate: '2025-01-31', endDate: '2025-02-01', reason: 'Private fixture reason',
  });
  await post('/leave/applications/' + approved.id + '/decision', manager, { decision: 'APPROVE', reason: 'Private fixture reason' });
  const unpaidRequest = await post('/leave/applications', employee, {
    typeId: unpaid.id, startDate: '2025-02-07', endDate: '2025-02-07', reason: 'Private fixture reason',
  });
  await post('/leave/applications/' + unpaidRequest.id + '/decision', manager, { decision: 'APPROVE', reason: 'Synthetic approval' });
  await post('/leave/applications', employee, {
    typeId: paid.id, startDate: '2025-02-13', endDate: '2025-02-13', reason: 'Private fixture reason',
  });
  const balances = (await json('/reports/leave-utilization?employeeNumber=' + subject.employeeNumber, hr)).data;
  assert.deepEqual(balances.map(row => [row.allocated, row.consumed, row.remaining]), [[8, 2, 6]]);
  const departmentLeave = (await json('/reports/leave-departments?' + february + '&' + department, hr)).data[0];
  assert.equal(departmentLeave.approved, 2);
  assert.equal(departmentLeave.pending, 1);
  const leaveCsv = await (await call('/reports/leave-requests/export?' + february, hr)).text();
  assert.match(leaveCsv, /APPROVED/);
  assert.doesNotMatch(leaveCsv, /Private fixture reason/);

  const period = options.periods.find(row => row.year === 2025 && row.month === 2);
  const payroll = '/payroll/periods/' + period.id;
  await post(payroll + '/generate', hr, {});
  await post(payroll + '/review', hr, {});
  await post(payroll + '/approve', finance, {});
  await post(payroll + '/lock', admin, {});
  const requestedPeriod = 'periodId=' + period.id;
  const summaries = (await json('/reports/payroll-summary?' + requestedPeriod, finance)).data;
  const register = (await json('/reports/payroll-register?' + requestedPeriod, hr)).data;
  assert.equal(summaries[0].count, 4);
  assert.equal(summaries[0].net, register.reduce((sum, row) => sum + row.net, 0));
  assert.equal(summaries[0].deductions, register.reduce((sum, row) => sum + row.deductions, 0));
  assert.equal((await json('/reports/payroll-history?' + requestedPeriod, finance)).data[0].approved, 'finance@northstar.example.invalid');
  await call('/reports/payroll-register?' + requestedPeriod, outsider, 404, 'GET', undefined, otherBase);
  const dashboard = (await json('/reports/dashboard?' + february + '&' + requestedPeriod, hr)).data;
  assert.equal(dashboard.total, 5);
  assert.equal(dashboard.active, 4);
  assert.equal(dashboard.inactive, 1);
  assert.equal(dashboard.observedPresenceRate, 50);
  assert.equal(dashboard.presentDays, 1);
  assert.equal(dashboard.lateDays, 1);
  assert.equal(dashboard.absentDays, null);
  assert.equal(dashboard.absenceRate, null);
  assert.equal(dashboard.pendingLeave, 1);
  assert.equal(dashboard.pendingCorrections, 1);
  assert.equal(dashboard.pendingApprovals, 2);
  assert.equal(dashboard.approvedLeaveDays, 2);
  assert.equal(dashboard.lockedNet, summaries[0].net);
  assert.equal((await json('/reports/dashboard?' + january, hr)).data.observedPresenceRate, null);

  const scoped = february + '&' + branch + '&' + department + '&status=active';
  const scopedDashboard = (await json('/reports/dashboard?' + scoped, hr)).data;
  assert.equal(scopedDashboard.total, 1);
  assert.deepEqual(scopedDashboard.branches.map(row => [row.id, row.value]), [[subject.branchId, 1]]);
  assert.deepEqual(scopedDashboard.departments.map(row => [row.id, row.value]), [[subject.departmentId, 1]]);
  for (const [view, count] of [['PRESENT', scopedDashboard.presentDays], ['LATE', scopedDashboard.lateDays]]) {
    const report = await json('/reports/attendance-daily?' + scoped + '&attendanceView=' + view, hr);
    assert.equal(report.pagination.totalItems, count);
    assert.equal(report.data[0].lateMinutes, 5); // Corrected check-in minus shift grace, not the raw punch.
  }
  const pendingLeave = await json('/reports/leave-requests?' + scoped + '&leaveView=PENDING', hr);
  assert.equal(pendingLeave.pagination.totalItems, scopedDashboard.pendingLeave);
  const approvedLeave = await json('/reports/leave-requests?' + scoped + '&leaveView=APPROVED', hr);
  assert.equal(approvedLeave.data.reduce((sum, row) => sum + row.inRange, 0), scopedDashboard.approvedLeaveDays);
  const pendingCorrections = await json('/reports/attendance-exceptions?' + scoped + '&attendanceView=PENDING_CORRECTION', hr);
  assert.equal(pendingCorrections.data.reduce((sum, row) => sum + row.pending, 0), scopedDashboard.pendingCorrections);

  const upcoming = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  await post('/leave/holidays', hr, { name: 'Synthetic company holiday', date: upcoming(1), active: true });
  await post('/leave/holidays', hr, { name: 'Synthetic inactive holiday', date: upcoming(2), active: false });
  await post('/leave/holidays', hr, { name: 'Synthetic past holiday', date: upcoming(-1), active: true });
  await post('/attendance/calendar/' + subject.branchId, hr, {
    kind: 'HOLIDAY', date: upcoming(3), reason: 'Synthetic selected branch holiday',
  });
  await post('/attendance/calendar/' + subject.branchId, hr, {
    kind: 'HOLIDAY', date: upcoming(4), reason: 'Synthetic superseded holiday',
  });
  await post('/attendance/calendar/' + subject.branchId, hr, {
    kind: 'WORKDAY', date: upcoming(4), reason: 'Synthetic latest workday',
  });
  const anotherBranch = options.branches.find(row => row.id !== subject.branchId);
  await post('/attendance/calendar/' + anotherBranch.id, hr, {
    kind: 'HOLIDAY', date: upcoming(5), reason: 'Synthetic other branch holiday',
  });
  await json('/attendance/calendar/' + foreignBranch.id, outsider, 201, 'POST',
    { kind: 'HOLIDAY', date: upcoming(3), reason: 'Synthetic foreign holiday' }, otherBase);
  const scopedAlerts = (await json('/reports/dashboard?' + scoped, hr)).data.holidays;
  assert.deepEqual(scopedAlerts.map(row => row.title), ['Synthetic company holiday', 'Synthetic selected branch holiday']);
  assert.equal(scopedAlerts[1].branch.id, subject.branchId);
  const headers = (await json('/reports/dashboard?' + february + '&branchId=' + foreignBranch.id, hr)).data;
  assert.equal(headers.total, 0);
  assert.equal(headers.holidays.some(row => row.branch !== null), false);
  console.log('PASS dashboard headcounts, scoped holidays, effective punches, clipped leave and approval drill-down reconciliation');

  await db.employee.update({ where: { id: subject.id }, data: { name: '=Synthetic, "Report"' } });
  const filtered = await call('/reports/employees/export?' + branch + '&' + department + '&status=active', hr);
  assert.match(filtered.headers.get('content-type'), /text\/csv/);
  assert.match(filtered.headers.get('content-disposition'), /attachment/);
  const rows = (await filtered.text()).trim().split(/\r\n/);
  assert.equal(rows.length, 2);
  assert.match(rows[1], /"'=Synthetic, ""Report"""/);
  console.log('PASS scoped dashboards, employee filters, effective attendance, leave ledger, payroll reconciliation and CSV safeguards');

  const late = await json('/reports/attendance-late?' + scoped, hr);
  assert.equal(late.pagination.totalItems, scopedDashboard.lateDays);
  assert.equal(late.data[0].lateMinutes, 5);
  assert.equal((await json('/reports/attendance-late?' + february + '&branchId=' + foreignBranch.id, hr)).data.length, 0);
  const excelPath = '/reports/attendance-late/export/excel?' + scoped;
  const excelBytes = Buffer.from(await (await call(excelPath, hr)).arrayBuffer());
  assert.equal(excelBytes.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.equal(excelBytes.subarray(3).toString(), await (await call('/reports/attendance-late/export?' + scoped, hr)).text());
  assert.match(excelBytes.toString(), /"'=Synthetic, ""Report"""/);
  for (const token of [finance, manager, employee]) await call(excelPath, token, 403);
  await call('/reports/payroll-register/export/excel?' + requestedPeriod, outsider, 404, 'GET', undefined, otherBase);
  const ledger = { companyId: northstar, employeeId: subject.id, typeId: paid.id, actorId: actor.id, reason: 'Synthetic period posting' };
  await db.leaveLedger.createMany({ data: [
    { ...ledger, kind: 'OPENING', days: 4, createdAt: new Date('2025-01-31T23:59:59Z') },
    { ...ledger, kind: 'ADJUSTMENT', days: 1, createdAt: new Date('2025-02-28T23:59:59Z') },
    { ...ledger, kind: 'ADJUSTMENT', days: 2, createdAt: new Date('2025-03-01T00:00:00Z') },
  ] });
  const [periodBalance] = (await json('/reports/leave-utilization?' + scoped, hr)).data;
  assert.deepEqual([periodBalance.opening, periodBalance.periodAllocated, periodBalance.periodConsumed, periodBalance.remaining], [4, 1, 0, 5]);
  const currentDay = upcoming(0);
  const sameDayBalance = '/reports/leave-utilization?from=' + currentDay + '&to=' + currentDay + '&' + branch + '&' + department;
  const [todayBalance] = (await json(sameDayBalance, hr)).data;
  assert.deepEqual([todayBalance.opening, todayBalance.periodAllocated, todayBalance.periodConsumed, todayBalance.remaining], [7, 8, 2, 13]);
  await post('/leave/applications/' + approved.id + '/cancel', hr, { reason: 'Synthetic restoration' });
  const [restoredBalance] = (await json(sameDayBalance, hr)).data;
  assert.equal(restoredBalance.periodConsumed, 0);
  assert.equal(restoredBalance.remaining, 15);
  console.log('PASS late report reconciliation, Excel CSV parity and denial, and leave opening/movement/closing cutoffs');

  const notice = { title: 'Synthetic office notice', body: 'Plain text: <strong>team update</strong>' };
  await call('/announcements', employee, 403, 'POST', notice);
  await call('/announcements', manager, 403, 'POST', notice);
  await call('/announcements', finance, 403);
  await call('/announcements', undefined, 401);
  await call('/announcements', hr, 400, 'POST', { ...notice, companyId: harbor });
  await call('/announcements', hr, 400, 'POST', { ...notice, body: '   ' });
  const posted = await post('/announcements', hr, notice);
  await post('/announcements', admin, { title: 'Synthetic admin notice', body: 'Synthetic update' });
  const foreign = (await json('/announcements', outsider, 201, 'POST', { ...notice, title: 'Foreign notice' }, otherBase)).data;
  assert.deepEqual((await json('/announcements', employee)).data.map(row => row.title).sort(), ['Synthetic admin notice', notice.title]);
  assert.deepEqual((await json('/announcements', outsider, 200, 'GET', undefined, otherBase)).data.map(row => row.id), [foreign.id]);
  await call('/announcements/' + posted.id + '/archive', outsider, 404, 'POST', {}, otherBase);
  await call('/announcements/' + posted.id + '/archive', employee, 403, 'POST', {});
  assert.equal((await db.announcement.findUniqueOrThrow({ where: { id: posted.id } })).publishedBy, actor.id);

  if (process.env.REPORT_QA_UI) {
    step = 'Next report SSR';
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
    const page = (route, token) => fetch(url + route, { headers: { Cookie: 'hrms_session=' + token } });
    const dashboardPage = await page('/reports?' + february + '&' + requestedPeriod, hr);
    assert.equal(dashboardPage.status, 200);
    const html = await dashboardPage.text();
    assert.match(html, /Recorded presence|Observed presence rate/);
    assert.match(html, /Locked payroll net/);
    assert.match(html, /attendanceView=LATE/);
    assert.match(html, /leaveView=APPROVED/);
    assert.match(html, /attendanceView=PENDING_CORRECTION/);
    assert.match(html, /Synthetic selected branch holiday/);
    const financePage = await page('/reports/payroll-summary?' + requestedPeriod, finance);
    assert.equal(financePage.status, 200);
    const financeHtml = await financePage.text();
    assert.match(financeHtml, /Payroll summary/);
    assert.doesNotMatch(financeHtml, /Employees reports/);
    const csv = await page('/reports/employees/export?' + branch + '&' + department + '&status=active', hr);
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /=Synthetic/);
    assert.equal((await page('/reports/payroll-register/export?' + requestedPeriod, employee)).status, 403);
    const excel = await page('/reports/attendance-late/export?' + scoped + '&format=excel', hr);
    assert.equal(excel.status, 200);
    assert.deepEqual(Buffer.from(await excel.arrayBuffer()), excelBytes);
    assert.equal((await page('/reports/attendance-late/export?' + scoped + '&format=excel', employee)).status, 403);
    const board = await page('/announcements', employee);
    assert.equal(board.status, 200);
    const boardHtml = await board.text();
    assert.match(boardHtml, /&lt;strong&gt;team update&lt;\/strong&gt;/);
    assert.doesNotMatch(boardHtml, /Foreign notice|Publish an announcement/);
    assert.match(await (await page('/announcements', hr)).text(), /Publish an announcement/);
    console.log('PASS Next report dashboard, Finance navigation and scoped CSV proxy');
  }
  await post('/announcements/' + posted.id + '/archive', admin, {});
  await call('/announcements/' + posted.id + '/archive', admin, 409, 'POST', {});
  assert.equal((await json('/announcements', manager)).data.some(row => row.id === posted.id), false);
  assert.ok((await json('/announcements', hr)).data.find(row => row.id === posted.id).archivedAt);
  console.log('PASS announcements: publish, company scope, plain text, archive visibility and actor retention');

  if (process.env.SECURITY_QA_RESTORE === '1') {
    await require('./security-operations-checks.cjs')({ db, northstar, harbor, base, otherBase, hr, finance,
      password, root, pg, api, json, call, periodId: period.id });
  }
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

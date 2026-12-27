// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-payroll-'));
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
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'payroll_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  run(process.execPath, ['backend/dist/payroll/demo.js']);
  async function api(company, port = 0) {
    process.env.AUTH_COMPANY_ID = company;
    const app = await createApp();
    apps.push(app);
    await app.listen(port, '127.0.0.1');
    return app;
  }
  const app = await api(northstar, process.env.PAYROLL_QA_UI ? 3001 : 0), other = await api(harbor);
  const db = app.get(PrismaService);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  async function call(path, token, status, method = 'GET', body, url = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response;
  }
  async function login(role, slug = 'northstar', url = base) {
    return (await (await call('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + slug + '.example.invalid', password: role === 'finance' ? financePassword : password,
    }, url)).json()).accessToken;
  }
  const hr = await login('hr'), admin = await login('admin'), finance = await login('finance');
  const employee = await login('employee'), manager = await login('manager'), outsider = await login('admin', 'harbor', otherBase);
  const get = async (path, token, status = 200, url) => (await (await call(path, token, status, 'GET', undefined, url)).json()).data;
  const post = async (path, token, body, status = 201) => (await (await call(path, token, status, 'POST', body)).json()).data;
  const put = async (path, token, body, status = 200) => (await (await call(path, token, status, 'PUT', body)).json()).data;
  const mine = await get('/employees/me', employee);
  const hrUser = await (await call('/auth/me', hr, 200)).json();
  const setup = await get('/payroll/assignments', hr);
  assert.equal(setup.length, 4);
  await get('/payroll/assignments', finance, 403);
  await get('/payroll/periods', manager, 403);
  assert.equal((await get('/payroll/periods', outsider, 200, otherBase)).length, 0);
  await post('/payroll/periods', hr, { year: 2025, month: 13, basicBasis: false }, 400);
  await post('/payroll/periods', hr, { year: 2025, month: 2, basicBasis: false }, 409);
  await post('/payroll/periods', hr, { year: 2025, month: 3, basicBasis: false, companyId: harbor }, 400);
  const [period] = await get('/payroll/periods', hr);
  const path = '/payroll/periods/' + period.id;
  const exportPath = path + '/bank-preparation.csv';
  await get(path, outsider, 404, otherBase);

  const type = await post('/leave/types', hr, { name: 'Synthetic unpaid', active: true, paid: false });
  await post('/leave/types/' + type.id + '/policies', hr, { effectiveFrom: '2025-01-01', approval: 'MANAGER', allowCarryForward: false });
  const unpaid = await post('/leave/applications', employee, { typeId: type.id,
    startDate: '2025-01-31', endDate: '2025-02-01', reason: 'Synthetic cross-period leave' });
  await post('/leave/applications/' + unpaid.id + '/decision', manager, { decision: 'APPROVE', reason: 'Synthetic approval' });

  const attendance = await db.attendanceRecord.create({ data: {
    companyId: northstar, employeeId: mine.id, date: new Date('2025-02-03'),
    originalIn: new Date('2025-02-03T09:05:00Z'), source: 'SELF_SERVICE',
    schedule: { name: 'QA', startTime: '09:00', endTime: '17:00', timeZone: 'UTC',
      graceMinutes: 5, breakMinutes: 30, allowRemote: false },
  } });
  await db.attendanceCorrection.create({ data: {
    companyId: northstar, recordId: attendance.id, requestedBy: hrUser.id, reason: 'Synthetic missing checkout',
    originalIn: attendance.originalIn, baselineIn: attendance.originalIn, requestedIn: attendance.originalIn,
    requestedOut: new Date('2025-02-03T17:00:00Z'), status: 'APPROVED', pendingKey: null,
    decidedBy: hrUser.id, decidedAt: new Date(), approvedRevision: 1, decisionReason: 'Synthetic fixture',
  } });
  const preview = await get(path + '/preview', hr);
  const estimated = preview.find(row => row.employeeId === mine.id);
  assert.equal(estimated.presentDays, 1);
  assert.equal(estimated.unpaidDays, 1);
  assert.equal(estimated.net, 4189286);
  await post(path + '/generate', finance, {}, 403);
  step = 'concurrent generation';
  const attempts = await Promise.all([hr, admin].map(token => fetch(base + path + '/generate', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  })));
  assert.deepEqual(attempts.map(result => result.status).sort(), [201, 409]);
  const register = await get(path, hr);
  assert.equal(register.records.length, 4);
  const own = register.records.find(row => row.employeeId === mine.id);
  const foreignRecord = register.records.find(row => row.employeeId !== mine.id);
  assert.equal(own.net, estimated.net);
  assert.deepEqual(own.inputSnapshot.attendance, [{ recordId: attendance.id, date: '2025-02-03', approvedRevision: 1 }]);
  assert.deepEqual(own.inputSnapshot.unpaidDates, ['2025-02-01']);
  assert.equal(register.reconciliation.sourcesAvailable, 4);
  assert.deepEqual(register.reconciliation.discrepancies, []);
  await call(exportPath, finance, 409);
  assert.equal((await get('/payroll/payslips', employee)).length, 0);
  await get('/payroll/payslips/' + own.id + '/pdf', employee, 404);
  const adjustment = path + '/records/' + own.id + '/adjustment';
  await put(adjustment, hr, { amount: 10000, reason: 'Synthetic adjustment' });
  // Test the workflow guard against an inconsistent salary snapshot in a disposable run.
  await db.payrollRecord.update({ where: { id: own.id }, data: {
    salarySnapshot: { ...own.salarySnapshot, basic: own.salarySnapshot.basic + 1 },
  } });
  assert.deepEqual((await get(path, hr)).reconciliation.discrepancies, [own.employeeSnapshot.number]);
  await post(path + '/review', hr, {}, 409);
  await db.payrollRecord.update({ where: { id: own.id }, data: { salarySnapshot: own.salarySnapshot } });
  await post(path + '/review', hr, {});
  await put(adjustment, hr, { amount: 0, reason: 'After review' }, 409);
  await post(path + '/approve', hr, {}, 403);
  await post(path + '/approve', admin, {}, 403);
  await post(path + '/lock', admin, {}, 409);
  await post(path + '/approve', finance, {});
  await post(path + '/lock', finance, {}, 403);
  await post(path + '/lock', admin, {});
  await post(path + '/generate', hr, {}, 409);
  await assert.rejects(db.payrollRecord.update({ where: { id: own.id }, data: { net: own.net } }));
  const slip = await get('/payroll/payslips/' + own.id, employee);
  assert.equal(slip.net, own.net + 10000);
  assert.equal('inputSnapshot' in slip, false);
  await get('/payroll/payslips/' + foreignRecord.id, employee, 404);
  await call('/payroll/payslips/' + foreignRecord.id + '/pdf', employee, 404);
  await call('/payroll/payslips/' + own.id + '/pdf', hr, 403);
  const pdf = await call('/payroll/payslips/' + own.id + '/pdf', employee, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /attachment/);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.match(bytes.toString('ascii'), /^%PDF-1\.4/);
  assert.match(bytes.toString('ascii'), /Riley Demo/);
  assert.match(bytes.toString('ascii'), /Net salary/);
  if (process.env.PAYROLL_QA_PDF_DIR) {
    const fs = require('node:fs');
    fs.writeFileSync(join(process.env.PAYROLL_QA_PDF_DIR, 'payslip.pdf'), bytes, { flag: 'wx' });
  }
  assert.equal((await db.attendanceRecord.findUnique({ where: { id: attendance.id } })).originalOut, null);
  const locked = await get(path, finance);
  assert.deepEqual(locked.events.map(event => event.action), ['CREATED', 'GENERATED', 'ADJUSTED', 'REVIEWED', 'APPROVED', 'LOCKED']);
  console.log('PASS payroll preview, corrected attendance, clipped unpaid leave, concurrent generation, role transitions, lock integrity and own PDF');

  await call(exportPath, employee, 403);
  await call(exportPath, manager, 403);
  await call(exportPath, outsider, 404, 'GET', undefined, otherBase);
  const csv = await (await call(exportPath, finance, 200)).text();
  const lines = csv.trim().split(/\r\n/);
  assert.match(lines[0], /"credit_amount","beneficiary_account_number","beneficiary_ifsc"/);
  assert.equal(lines.length, 5);
  assert.ok(lines.slice(1).every(line => /,"","",/.test(line)));
  const paidPaise = lines.slice(1).reduce((sum, line) => sum + Math.round(Number(line.split(',')[4]) * 100), 0);
  assert.equal(paidPaise, locked.reconciliation.total.net);
  assert.equal(locked.reconciliation.branches.reduce((sum, row) => sum + row.net, 0), paidPaise);
  const exports = (await get(path, hr)).events.filter(event => event.action === 'BANK_PREPARATION_EXPORTED');
  assert.deepEqual(exports.map(event => event.detail), [{ rows: 4, net: paidPaise }]);

  const revision = await post('/payroll/structures', hr, {
    name: 'Synthetic March revision', effectiveFrom: '2025-03-01', basic: 3_100_000, hra: 1_000_000,
    otherEarnings: 500_000, fixedDeductions: 150_000, employerContribution: 100_000,
  });
  await post('/payroll/assignments', hr, { employeeId: mine.id, structureId: revision.id, from: '2025-03-01' });
  const revisionHistory = (await get('/payroll/assignments', hr)).filter(row => row.employeeId === mine.id);
  assert.equal(revisionHistory[0].structure.name, revision.name);
  assert.equal(revisionHistory[1].to.slice(0, 10), '2025-02-28');
  const march = await post('/payroll/periods', hr, { year: 2025, month: 3, basicBasis: false });
  const marchPath = '/payroll/periods/' + march.id;
  await post(marchPath + '/generate', hr, {});
  const marchRegister = await get(marchPath, hr);
  const marchOwn = marchRegister.records.find(row => row.employeeId === mine.id);
  const marchOther = marchRegister.records.find(row => row.employeeId !== mine.id);
  assert.equal(marchOwn.salarySnapshot.effectiveFrom, '2025-03-01');
  assert.equal(marchOwn.salarySnapshot.basic, 3_100_000);
  assert.ok(marchRegister.reversalCandidates.some(row => row.id === own.id));
  const reverse = marchPath + '/records/' + marchOwn.id + '/adjustment-reversal';
  const reversal = { priorRecordId: own.id, reason: 'Offset the earlier synthetic adjustment' };
  await post(reverse, finance, reversal, 403);
  await post(marchPath + '/records/' + marchOther.id + '/adjustment-reversal', hr, reversal, 404);
  await post(reverse, hr, { ...reversal, priorRecordId: foreignRecord.id }, 404);
  assert.equal((await post(reverse, hr, reversal)).adjustment, -10000);
  await put(marchPath + '/records/' + marchOwn.id + '/adjustment', hr, { amount: 0, reason: 'Cannot replace reversal' }, 409);
  assert.equal((await post(reverse + '/cancel', hr, { reason: 'Remove draft reversal' })).adjustment, 0);
  await post(reverse, hr, reversal);
  await post(marchPath + '/review', hr, {});
  await post(reverse + '/cancel', hr, { reason: 'Too late to cancel' }, 409);
  await post(marchPath + '/approve', hr, {}, 403);
  await post(marchPath + '/approve', finance, {});
  await post(marchPath + '/lock', admin, {});
  assert.equal((await get('/payroll/payslips/' + marchOwn.id, employee)).net, marchOwn.net - 10000);
  const original = (await get(path, finance)).records.find(row => row.id === own.id);
  assert.equal(original.adjustment, 10000);
  assert.equal(original.salarySnapshot.effectiveTo, null);
  assert.equal(original.net, slip.net);
  const april = await post('/payroll/periods', hr, { year: 2025, month: 4, basicBasis: false });
  const aprilPath = '/payroll/periods/' + april.id;
  await post(aprilPath + '/generate', hr, {});
  const aprilOwn = (await get(aprilPath, hr)).records.find(row => row.employeeId === mine.id);
  await post(aprilPath + '/records/' + aprilOwn.id + '/adjustment-reversal', hr, reversal, 409);
  console.log('PASS reconciled payment CSV and audit, effective salary revisions, controlled reversal, original lock and duplicate denial');
  if (process.env.PAYROLL_QA_UI) {
    step = 'Next payroll SSR';
    const port = await freePort();
    frontend = spawn(process.execPath, ['../node_modules/next/dist/bin/next', 'start',
      '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: 'frontend', stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
    });
    const url = 'http://127.0.0.1:' + port;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { if ((await fetch(url + '/login')).ok) break; }
      catch { await new Promise(resolve => setTimeout(resolve, 200)); }
    }
    const page = (route, token) => fetch(url + route, { headers: { Cookie: 'hrms_session=' + token } });
    const registerPage = await page(path, finance);
    assert.equal(registerPage.status, 200);
    assert.match(await registerPage.text(), /Payroll register/);
    const csvProxy = await page(path + '/bank-preparation', finance);
    assert.equal(csvProxy.status, 200);
    assert.match(await csvProxy.text(), /"beneficiary_ifsc"/);
    assert.equal((await page(path + '/bank-preparation', employee)).status, 403);
    const slipPage = await page('/payroll/payslips/' + own.id, employee);
    assert.equal(slipPage.status, 200);
    assert.match(await slipPage.text(), /Download payslip PDF/);
    const proxy = await page('/payroll/payslips/' + own.id + '/download', employee);
    assert.equal(proxy.status, 200);
    assert.equal(proxy.headers.get('content-type'), 'application/pdf');
    assert.equal((await page('/payroll/payslips/' + foreignRecord.id + '/download', employee)).status, 404);
    console.log('PASS Next payroll register, locked payslip and scoped PDF download');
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

// The runner only accepts its own isolated cluster. It never loads shared .env.
process.env.HRMS_SKIP_ENV_FILE = '1';
process.env.NEXT_TELEMETRY_DISABLED = '1';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const northstar = 'd3000000-0000-4000-8000-000000000001';
const harbor = 'd3000000-0000-4000-8000-000000000002';
const root = mkdtempSync(join(tmpdir(), 'hrms-browser-'));
const data = join(root, 'postgres');
const apps = [];
let postgres, next, browser;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args[0]} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function pg(command, args, options) {
  return run(process.env.PG16_BIN ? join(process.env.PG16_BIN, command) : command, args, options);
}

async function sparePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

function exit(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => resolve(code));
  });
}

async function prepare(db) {
  const person = number => db.employee.findUniqueOrThrow({ where: { companyId_employeeNumber: number } });
  const employee = await person({ companyId: northstar, employeeNumber: 'DEMO-4' });
  const unrelated = await person({ companyId: northstar, employeeNumber: 'DEMO-2' });
  const foreign = await person({ companyId: harbor, employeeNumber: 'DEMO-4' });
  const user = await db.user.findUniqueOrThrow({ where: { companyId_email: { companyId: northstar, email: 'hr@northstar.example.invalid' } } });
  const period = await db.payrollPeriod.findUniqueOrThrow({ where: { companyId_year_month: { companyId: northstar, year: 2025, month: 2 } } });
  const correctionDates = ['2025-02-03', '2025-02-04'];
  const schedule = { name: 'Synthetic browser shift', startTime: '09:00', endTime: '17:00',
    graceMinutes: 5, breakMinutes: 30, timeZone: 'UTC', allowRemote: false };
  await db.attendanceRecord.createMany({ data: correctionDates.map(date => ({
    companyId: northstar, employeeId: employee.id, date: new Date(date), schedule,
    originalIn: new Date(`${date}T09:30:00Z`), source: 'SELF_SERVICE',
  })) });
  const type = await db.leaveType.create({ data: { companyId: northstar, name: 'Synthetic browser leave', paid: false } });
  await db.leavePolicy.create({ data: { companyId: northstar, typeId: type.id, effectiveFrom: new Date('2025-01-01'),
    approval: 'MANAGER_THEN_HR', allowCarryForward: false, createdBy: user.id } });
  const PDF = Buffer.from('%PDF-1.4\n% Synthetic E2E attachment\n%%EOF');
  async function document(title, employeeId, employeeVisible) {
    return db.employeeDocument.create({ data: { companyId: northstar, employeeId, title, employeeVisible,
      mediaType: 'application/pdf', size: PDF.length, content: PDF,
      events: { create: { actorId: user.id, action: 'UPLOADED' } },
    } });
  }
  await document('Shared E2E memo', employee.id, true);
  const ownPrivate = await document('Private E2E memo', employee.id, false);
  const otherShared = await document('Another employee E2E memo', unrelated.id, true);
  return { employeeId: employee.id, unrelatedId: unrelated.id, foreignId: foreign.id,
    periodId: period.id, correctionDates, typeId: type.id, privateDocId: ownPrivate.id, otherDocId: otherShared.id };
}

async function main() {
  for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    assert.ok(!existsSync(join('frontend', name)), `Browser runner will not load frontend/${name}`);
  }
  run('npm', ['run', 'db:generate', '-w', 'backend']);
  run('npm', ['run', 'build', '-w', 'backend']);
  run('npm', ['run', 'build', '-w', 'frontend']);
  const password = randomBytes(24).toString('hex'), financePassword = randomBytes(24).toString('hex');
  const port = await sparePort();
  Object.assign(process.env, { NODE_ENV: 'development', POSTGRES_USER: 'browser_qa', POSTGRES_DB: 'postgres',
    POSTGRES_PASSWORD: randomUUID(), POSTGRES_PORT: String(port), AUTH_COMPANY_ID: northstar,
    JWT_SECRET: randomBytes(32).toString('hex'), DEMO_PASSWORD: password, DEMO_FINANCE_PASSWORD: financePassword });
  pg('initdb', ['-D', data, '-U', process.env.POSTGRES_USER, '--auth=scram-sha-256', '--pwfile=/dev/stdin', '--no-locale', '-E', 'UTF8'],
    { input: process.env.POSTGRES_PASSWORD + '\n' });
  pg('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-h 127.0.0.1 -k "" -p ${port}`, '-w', 'start']);
  postgres = true;
  const version = pg('psql', ['-h', '127.0.0.1', '-p', String(port), '-U', process.env.POSTGRES_USER, '-d', 'postgres',
    '-Atc', 'SHOW server_version'], { env: { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD } });
  assert.match(version, /^16\./);
  run('npm', ['run', 'db:deploy', '-w', 'backend']);
  assert.match(run('npm', ['run', 'db:status', '-w', 'backend']), /up to date/i);
  run(process.execPath, ['backend/dist/demo-seed.js']);
  run(process.execPath, ['backend/dist/payroll/demo.js']);
  console.log(`Isolated PostgreSQL ${version}: migrations up to date and synthetic seed loaded.`);

  const { createApp } = require('../backend/dist/app.js');
  const { PrismaService } = require('../backend/dist/prisma.service.js');
  async function api(company, listenPort) {
    process.env.AUTH_COMPANY_ID = company;
    const app = await createApp();
    apps.push(app);
    await app.listen(listenPort, '127.0.0.1');
    return app;
  }
  // Next's existing API client uses port 3001. Fail rather than reusing another API.
  const app = await api(northstar, 3001);
  const other = await api(harbor, 0);
  const fixtures = await prepare(app.get(PrismaService));
  const frontendPort = await sparePort();
  const baseURL = `http://127.0.0.1:${frontendPort}`;
  next = spawn(process.execPath, ['../node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(frontendPort)],
    { cwd: 'frontend', stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, NODE_ENV: 'production' } });
  const deadline = Date.now() + 20_000;
  while (true) {
    const response = await fetch(`${baseURL}/login`, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok) break;
    assert.ok(next.exitCode === null && Date.now() < deadline, 'Next.js did not become ready');
    await delay(100);
  }
  const manifest = join(root, 'fixture.json');
  writeFileSync(manifest, JSON.stringify({ ...fixtures, baseURL, api: await app.getUrl() + '/api/v1',
    otherApi: await other.getUrl() + '/api/v1', password, financePassword }), { mode: 0o600 });
  browser = spawn(process.execPath, [require.resolve('@playwright/test/cli'), 'test', ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, HRMS_E2E_FIXTURE: manifest } });
  process.exitCode = await exit(browser) ?? 1;
}

function interrupt() {
  browser?.kill('SIGTERM');
  next?.kill('SIGTERM');
}
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  next?.kill('SIGTERM');
  await Promise.allSettled(apps.map(app => app.close()));
  if (postgres) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  rmSync(root, { recursive: true, force: true });
});

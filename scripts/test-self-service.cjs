// Run from the repository root with Node 24 and PostgreSQL 16 binaries available.
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const net = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const root = mkdtempSync(join(tmpdir(), 'hrms-self-service-'));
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
    HRMS_SKIP_ENV_FILE: '1', POSTGRES_USER: 'self_service_qa', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: randomUUID(),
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
  const app = await api(northstar, process.env.SELF_QA_UI ? 3001 : 0);
  const other = await api(harbor);
  const base = (await app.getUrl()) + '/api/v1', otherBase = (await other.getUrl()) + '/api/v1';
  const db = app.get(PrismaService);
  async function call(path, token, status = 200, method = 'GET', body, target = base) {
    step = method + ' ' + path + ' expected ' + status;
    const response = await fetch(target + path, {
      method, headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }) },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, status, step);
    return response;
  }
  const json = async (...args) => (await call(...args)).json();
  const post = async (path, token, body, status = 201) => (await json(path, token, status, 'POST', body)).data;
  async function login(role, slug = 'northstar', target = base) {
    return (await json('/auth/login', undefined, 200, 'POST', {
      email: role + '@' + slug + '.example.invalid', password,
    }, target)).accessToken;
  }
  const hr = await login('hr'), admin = await login('admin'), employee = await login('employee');
  const manager = await login('manager'), outsider = await login('admin', 'harbor', otherBase);
  const me = (await json('/employees/me', employee)).data;
  const peer = (await json('/employees', admin)).data.find(person => person.id !== me.id);
  const foreign = (await json('/employees', outsider, 200, 'GET', undefined, otherBase)).data[0];
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');
  const docs = '/self-service/documents';
  const phones = '/self-service/phone-changes';
  const uploadPath = id => '/self-service/employees/' + id + '/documents';
  function form(title, visible, bytes = png) {
    const data = new FormData();
    data.set('title', title);
    data.set('employeeVisible', String(visible));
    // The client filename and client media type must not determine acceptance.
    data.set('file', new Blob([bytes], { type: 'application/octet-stream' }), 'ignored.html');
    return data;
  }
  await call(docs, undefined, 401);
  await call(docs, manager, 403);
  await post(uploadPath(me.id), employee, form('Denied', true), 403);
  await post(uploadPath(foreign.id), hr, form('Wrong company', false), 404);
  await post(uploadPath(me.id), hr, form('Bad type', true, Buffer.from('<html>not a document</html>')), 400);
  await post(uploadPath(me.id), hr, form('Too large', true, Buffer.alloc(512 * 1024 + 2)), 413);

  const shared = await post(uploadPath(me.id), hr, form('Synthetic shared document', true));
  const hidden = await post(uploadPath(me.id), hr, form('Synthetic HR document', false));
  const peerDoc = await post(uploadPath(peer.id), admin, form('Synthetic other employee document', true));
  const listed = (await json(docs, employee)).data;
  assert.deepEqual(listed.map(row => row.id), [shared.id]);
  assert.equal('content' in listed[0], false);
  assert.equal((await json(docs + '?employeeId=' + peer.id, employee)).data.length, 0);
  await call(docs + '/' + hidden.id + '/download', employee, 404);
  await call(docs + '/' + peerDoc.id + '/download', employee, 404);
  await call(docs + '/' + shared.id + '/download', outsider, 404, 'GET', undefined, otherBase);
  const file = await call(docs + '/' + shared.id + '/download', employee);
  assert.equal(file.headers.get('content-type'), 'application/octet-stream');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="employee-document.png"');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  await call(docs + '/' + shared.id + '/events', employee, 403);
  await post(docs + '/' + shared.id + '/archive', hr, { reason: 'Synthetic archived copy' });
  await post(docs + '/' + shared.id + '/archive', hr, { reason: 'Already archived' }, 409);
  await call(docs + '/' + shared.id + '/download', employee, 404);
  assert.equal((await json(docs, employee)).data.length, 0);
  const audit = (await json(docs + '/' + shared.id + '/events', hr)).data;
  assert.deepEqual(audit.map(row => row.action).sort(), ['ARCHIVED', 'DOWNLOADED', 'UPLOADED']);
  assert.ok(audit.some(row => row.action === 'ARCHIVED' && row.reason === 'Synthetic archived copy'));
  await assert.rejects(db.employeeDocumentEvent.delete({ where: { id: audit[0].id } }));
  console.log('PASS documents: upload limits, visibility, attachment bytes, tenant scope, archive and immutable audit');

  await post(phones, employee, { phone: 'bad', reason: 'Invalid test value' }, 400);
  await post(phones, employee, { phone: '+91 555 010 0001', reason: 'Synthetic request', companyId: harbor }, 400);
  const request = await post(phones, employee, { phone: '+91 555 010 0001', reason: 'Synthetic request' });
  await post(phones, employee, { phone: '+91 555 010 0002', reason: 'Duplicate pending request' }, 409);
  assert.equal((await json('/employees/me', employee)).data.phone, me.phone);
  await call(phones, manager, 403);
  assert.equal((await json(phones, outsider, 200, 'GET', undefined, otherBase)).data.length, 0);
  await call(phones + '/' + request.id + '/decision', outsider, 404, 'POST',
    { decision: 'APPROVED', reason: 'Wrong tenant' }, otherBase);
  await post(phones + '/' + request.id + '/decision', employee, { decision: 'APPROVED', reason: 'Self review' }, 403);
  const employeeAccount = await db.user.findFirstOrThrow({ where: { companyId: northstar, employeeId: me.id } });
  const hrRole = await db.role.findFirstOrThrow({ where: { companyId: northstar, name: 'HR' } });
  await db.user.update({ where: { id: employeeAccount.id }, data: { roleId: hrRole.id } });
  await post(phones + '/' + request.id + '/decision', employee, { decision: 'APPROVED', reason: 'Role changed' }, 403);
  await db.user.update({ where: { id: employeeAccount.id }, data: { roleId: employeeAccount.roleId } });

  step = 'Concurrent phone review';
  const decisions = await Promise.all([hr, admin].map(token => fetch(base + phones + '/' + request.id + '/decision', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'APPROVED', reason: 'Synthetic review' }),
  })));
  assert.deepEqual(decisions.map(result => result.status).sort(), [201, 409]);
  const profile = (await json('/employees/me', employee)).data;
  assert.equal(profile.phone, '+91 555 010 0001');
  const stale = await post(phones, employee, { phone: '+91 555 010 0002', reason: 'Synthetic follow-up' });
  await db.employee.update({ where: { id: me.id }, data: { phone: '+91 555 010 0003' } });
  await post(phones + '/' + stale.id + '/decision', hr, { decision: 'APPROVED', reason: 'Stale baseline' }, 409);
  await post(phones + '/' + stale.id + '/decision', admin, { decision: 'REJECTED', reason: 'Current phone changed' });
  assert.equal((await json('/employees/me', employee)).data.phone, '+91 555 010 0003');
  const history = (await json(phones, employee)).data;
  assert.deepEqual(history.map(row => row.status).sort(), ['APPROVED', 'REJECTED']);
  assert.ok(history.every(row => row.decidedAt && row.decisionReason));
  console.log('PASS phone requests: own scope, self-review denial, atomic decisions, stale baseline and history');

  if (process.env.SELF_QA_UI) {
    step = 'Next self-service SSR';
    const published = await post(uploadPath(me.id), hr, form('Synthetic portal document', true));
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
    const portal = await page('/self-service', employee);
    assert.equal(portal.status, 200);
    assert.match(await portal.text(), /Employee self-service/);
    const listing = await (await page('/self-service/documents', employee)).text();
    assert.match(listing, /Synthetic portal document/);
    assert.doesNotMatch(listing, /Synthetic HR document/);
    const download = await page('/self-service/documents/' + published.id + '/download', employee);
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
    assert.equal((await page('/self-service/documents/' + hidden.id + '/download', employee)).status, 404);
    const adminPage = await page('/self-service/documents?employee=' + me.id, hr);
    assert.match(await adminPage.text(), /Upload a document/);
    const queue = await page('/self-service/phone-changes?status=REJECTED', hr);
    assert.match(await queue.text(), /Phone change queue/);
    console.log('PASS Next self-service portal, HR document management, queue and scoped attachment proxy');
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

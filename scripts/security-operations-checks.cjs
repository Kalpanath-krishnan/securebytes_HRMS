const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { JwtService } = require('@nestjs/jwt');

module.exports = async function verifySecurity({ db, northstar, harbor, base, otherBase, hr, finance,
  password, root, pg, api, json, call, periodId }) {
  const companyId = northstar;
  const credentials = { email: 'employee@northstar.example.invalid', password };
  const login = async (url = base) => (await json('/auth/login', undefined, 200, 'POST', credentials, url)).accessToken;
  const first = await login(), second = await login();
  const employee = await json('/auth/me', second);
  await call('/auth/logout', first, 401, 'POST', undefined, otherBase);
  const results = await Promise.all(Array.from({ length: 2 }, () => fetch(base + '/auth/logout', {
    method: 'POST', headers: { Authorization: 'Bearer ' + first },
  })));
  assert.ok(results.some(response => response.status === 204));
  assert.ok(results.every(response => [204, 401].includes(response.status)));
  await call('/auth/me', first, 401);
  await call('/self-service/documents', first, 401);
  await call('/reports/employees/export', first, 401);
  await call('/auth/me', second);
  const { jti } = new JwtService().decode(first);
  assert.ok((await db.authSession.findUniqueOrThrow({ where: { id: jti } })).revokedAt);
  const signer = new JwtService({ secret: process.env.JWT_SECRET, signOptions: {
    issuer: 'securebytes', audience: 'hrms', algorithm: 'HS256',
  } });
  const claims = { sub: employee.id, companyId };
  const legacy = signer.sign(claims, { expiresIn: 900 });
  await call('/auth/me', legacy, 401);
  await call('/auth/me', signer.sign({ ...claims, jti: randomUUID() }, { expiresIn: 900 }), 401);
  await call('/auth/me', signer.sign({ ...claims, jti: new JwtService().decode(second).jti }, { expiresIn: -1 }), 401);
  const parts = second.split('.');
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  await call('/auth/me', parts.join('.'), 401);

  await call('/auth/login', undefined, 401, 'POST', { ...credentials, email: 'wrong@example.invalid' });
  const { data: branch } = await json('/organization/branches', hr, 201, 'POST', { name: 'Private fixture branch', active: true });
  const { data: newEmployee } = await json('/employees', hr, 201, 'POST', {
    employeeNumber: 'T20-SYNTHETIC', firstName: 'Private', lastName: 'Fixture', workEmail: 'private@example.invalid',
    phone: '+91 555 010 1188', joiningDate: '2025-01-06', employmentType: 'Full time', active: true, branchId: branch.id,
  });
  await call('/employees/' + newEmployee.id, second, 404);
  const where = { companyId };
  const before = await db.securityEvent.count({ where: { ...where, action: 'REPORT_EXPORTED' } });
  await call('/reports/payroll-register/export/excel', second, 403);
  await call('/reports/employees/export', finance, 403);
  await call('/reports/employees/export?companyId=' + harbor, hr, 400);
  assert.equal(await db.securityEvent.count({ where: { ...where, action: 'REPORT_EXPORTED' } }), before);
  await call('/reports/payroll-register/export/excel?periodId=' + periodId, finance);
  assert.equal(await db.securityEvent.count({ where: { ...where, action: 'REPORT_EXPORTED' } }), before + 1);
  const [ownSlip] = (await json('/payroll/payslips', second)).data;
  await call('/payroll/payslips/' + ownSlip.id + '/pdf', second);
  await call('/security-events', hr, 404);
  const events = await db.securityEvent.findMany({ where });
  const revoked = events.filter(event => event.actorId === employee.id && event.action === 'SESSION_REVOKED');
  assert.equal(revoked.length, 1);
  assert.equal(revoked[0].targetId, null);
  assert.ok(events.some(event => event.action === 'LOGIN_REJECTED' && event.actorId === null));
  assert.ok(events.some(event => event.action === 'ORGANIZATION_CHANGED' && event.targetId === branch.id));
  assert.ok(events.some(event => event.action === 'EMPLOYEE_CHANGED' && event.targetId === newEmployee.id));
  assert.ok(events.some(event => event.action === 'PAYSLIP_DOWNLOADED' && event.targetId === ownSlip.id && event.actorId === employee.id));
  assert.doesNotMatch(JSON.stringify(events), /Private fixture|private@example|wrong@example|555 010/);
  await assert.rejects(db.securityEvent.delete({ where: { id: revoked[0].id } }));

  // Uses only the loopback server and credentials created by the reports harness.
  const args = ['-h', '127.0.0.1', '-p', process.env.POSTGRES_PORT, '-U', process.env.POSTGRES_USER];
  const env = { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD };
  const archive = join(root, 'synthetic.dump');
  const restored = 'restore_t20';
  pg('pg_dump', [...args, '-d', 'postgres', '-Fc', '-f', archive], { env });
  pg('createdb', [...args, restored], { env });
  pg('pg_restore', [...args, '-d', restored, '--exit-on-error', '--single-transaction', archive], { env });
  const checks = pg('psql', [...args, '-d', restored, '-v', 'ON_ERROR_STOP=1', '-Atc', `
    SELECT (SELECT count(*) FROM "Company"), (SELECT count(*) FROM "SecurityEvent"),
      (SELECT count(*) FROM "AuthSession" WHERE "revokedAt" IS NOT NULL),
      (SELECT count(*) FROM "PayrollPeriod" WHERE "status" = 'LOCKED');`], { env });
  assert.equal(checks, '2|' + await db.securityEvent.count() + '|1|1');
  process.env.POSTGRES_DB = restored;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const restoredApp = await api(northstar);
  const restoredBase = (await restoredApp.getUrl()) + '/api/v1';
  await call('/auth/me', second, 401, 'GET', undefined, restoredBase);
  const newSession = await login(restoredBase);
  assert.equal((await json('/auth/me', newSession, 200, 'GET', undefined, restoredBase)).id, employee.id);
  assert.ok((await json('/payroll/payslips', newSession, 200, 'GET', undefined, restoredBase)).data.length);
  console.log('PASS T20 PostgreSQL: revocation, legacy and expired tokens, sanitized immutable audit, scoped export denial, dump/restore and key rotation');
};

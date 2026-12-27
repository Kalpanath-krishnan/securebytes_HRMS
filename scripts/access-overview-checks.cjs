const assert = require('node:assert/strict');

// Runs in the ESS/MSS harness against its disposable, two-company database.
module.exports = async function checkAccessOverview({ db, northstar, harbor, base, otherBase, password, call, hr, subject, page }) {
  const { hashPassword } = require('../backend/dist/password.js');
  const passwordHash = await hashPassword(password);
  async function account(companyId, name, slug, employeeId) {
    const role = await db.role.create({ data: { companyId, name } });
    const email = slug + '@permissions.example.invalid';
    const user = await db.user.create({ data: { companyId, email, roleId: role.id, employeeId, passwordHash } });
    const url = companyId === northstar ? base : otherBase;
    const { accessToken } = await call('/auth/login', undefined, 200, 'POST', { email, password }, url);
    return { user, token: accessToken };
  }

  const branch = await db.branch.create({ data: { companyId: northstar, name: 'Scoped fixture branch' } });
  const department = await db.department.create({ data: { companyId: northstar, name: 'Scoped fixture department' } });
  const employee = (number, data = {}) => db.employee.create({ data: {
    companyId: northstar, employeeNumber: number, name: 'Synthetic ' + number,
    branchId: branch.id, departmentId: department.id, ...data,
  } });
  const branchLead = await employee('T18-Branch');
  const departmentLead = await employee('T18-Department');
  const branchMember = await employee('T18-B1', { managerId: branchLead.id });
  await employee('T18-B2', { managerId: branchLead.id });
  await employee('T18-D1', { managerId: departmentLead.id });
  await employee('T18-WrongBranch', { managerId: branchLead.id, branchId: subject.branchId });
  await employee('T18-WrongDepartment', { managerId: departmentLead.id, departmentId: subject.departmentId });
  await employee('T18-Inactive', { managerId: branchLead.id, active: false });
  await employee('T18-Unrelated');

  const branchManager = await account(northstar, 'Branch Manager', 'branch', branchLead.id);
  const departmentManager = await account(northstar, 'Department Manager', 'department', departmentLead.id);
  const director = await account(northstar, 'Director/CEO', 'director');
  const auditor = await account(northstar, 'Auditor', 'auditor');
  const otherAuditor = await account(harbor, 'Auditor', 'harbor-auditor');
  const superAdmin = await account(northstar, 'Super Admin', 'super-admin');
  const team = '/access-overview/team';
  const headcount = '/access-overview/headcount';
  const audit = '/access-overview/audit';
  const teamNumbers = result => result.data.map(row => row.employeeNumber);

  const roster = await call(team, branchManager.token);
  assert.deepEqual(teamNumbers(roster), ['T18-B1', 'T18-B2']);
  assert.deepEqual(Object.keys(roster.data[0]).sort(), ['designation', 'employeeNumber', 'name']);
  const secondPage = await call(team + '?page=2&pageSize=1', branchManager.token);
  assert.deepEqual(teamNumbers(secondPage), ['T18-B2']);
  assert.equal(secondPage.pagination.totalItems, 2);
  assert.deepEqual(teamNumbers(await call(team, departmentManager.token)), ['T18-D1']);
  await call(team + '?branchId=' + subject.branchId, branchManager.token, 400);
  await call(team + '?departmentId=' + subject.departmentId, departmentManager.token, 400);
  await call(team + '?companyId=' + harbor, branchManager.token, 400);
  await call(team, branchManager.token, 401, 'GET', undefined, otherBase);
  await db.employee.update({ where: { id: branchMember.id }, data: { branchId: subject.branchId } });
  assert.deepEqual(teamNumbers(await call(team, branchManager.token)), ['T18-B2']);
  await db.employee.update({ where: { id: branchMember.id }, data: { branchId: branch.id } });
  await db.employee.update({ where: { id: departmentLead.id }, data: { departmentId: null } });
  await call(team, departmentManager.token, 403);
  await db.employee.update({ where: { id: departmentLead.id }, data: { departmentId: department.id } });
  await db.branch.update({ where: { id: branch.id }, data: { active: false } });
  await call(team, branchManager.token, 403);
  await db.branch.update({ where: { id: branch.id }, data: { active: true } });
  await db.employee.update({ where: { id: branchLead.id }, data: { active: false } });
  await call(team, branchManager.token, 403);
  await db.employee.update({ where: { id: branchLead.id }, data: { active: true } });

  const active = await db.employee.count({ where: { companyId: northstar, active: true } });
  const inactive = await db.employee.count({ where: { companyId: northstar, active: false } });
  assert.deepEqual((await call(headcount, director.token)).data, { active, inactive });
  await call(headcount, director.token, 401, 'GET', undefined, otherBase);
  const assignmentEvents = await db.employeeAssignmentHistory.count({ where: { companyId: northstar } });
  const files = new FormData();
  files.set('title', 'Synthetic private document');
  files.set('employeeVisible', 'false');
  files.set('file', new Blob(['%PDF-1.7\nSynthetic fixture\n%%EOF'], { type: 'application/pdf' }), 'fixture.pdf');
  const uploaded = await fetch(base + '/self-service/employees/' + subject.id + '/documents', {
    method: 'POST', headers: { Authorization: 'Bearer ' + hr }, body: files,
  });
  assert.equal(uploaded.status, 201);
  const { data: document } = await uploaded.json();
  const summary = (await call(audit, auditor.token)).data;
  assert.deepEqual(Object.keys(summary).sort(), ['archives', 'assignmentEvents', 'downloads', 'from', 'to', 'uploads']);
  assert.equal(summary.uploads, 1);
  assert.equal(summary.downloads, 0);
  assert.equal(summary.archives, 0);
  assert.equal(summary.assignmentEvents, assignmentEvents);
  assert.equal((await call(audit, otherAuditor.token, 200, 'GET', undefined, otherBase)).data.uploads, 0);
  await call(audit, otherAuditor.token, 401);

  const { data: period } = await call('/payroll/periods', hr, 201, 'POST', { year: 2026, month: 1, basicBasis: false });
  for (const token of [branchManager.token, departmentManager.token, director.token, auditor.token, superAdmin.token]) {
    for (const path of ['/employees', '/employees/' + subject.id,
      '/attendance/summary?from=2026-01-01&to=2026-01-31', '/leave/applications/pending',
      '/reports/employees/export', '/reports/payroll-summary/export', '/payroll/periods/' + period.id,
      '/payroll/periods/' + period.id + '/bank-preparation.csv', '/payroll/payslips', '/self-service/documents',
      '/self-service/documents/' + document.id + '/download', '/self-service/documents/' + document.id + '/events']) {
      await call(path, token, 403);
    }
    await call('/payroll/periods/' + period.id + '/approve', token, 403, 'POST');
    await call('/payroll/periods/' + period.id + '/lock', token, 403, 'POST');
  }
  for (const [path, token] of [[headcount, auditor.token], [audit, director.token], [team, director.token],
    [team, hr], [team, superAdmin.token], [audit, superAdmin.token], [headcount, superAdmin.token]]) {
    await call(path, token, 403);
  }
  await call(team, undefined, 401);

  if (page) {
    const branchHtml = await page('/access-overview', branchManager.token, [/Branch team/, /T18-B1/, /T18-B2/]);
    assert.doesNotMatch(branchHtml, /T18-WrongBranch|T18-Unrelated|T18-D1/);
    await page('/access-overview', departmentManager.token, [/Department team/, /T18-D1/]);
    await page('/access-overview', director.token, [/Company headcount/, /Total employees/]);
    const auditHtml = await page('/access-overview', auditor.token, [/Audit activity/, /Document uploads/]);
    assert.doesNotMatch(auditHtml, /Synthetic private document/);
    await page('/dashboard', superAdmin.token, [/Super Admin/]);
    await page('/access-overview', superAdmin.token, [], 404);
    await page('/reports/employees/export', auditor.token, [], 403);
    await page('/payroll/periods/' + period.id + '/bank-preparation', director.token, [], 403);
  }

  await db.user.update({ where: { id: branchManager.user.id }, data: { roleId: null } });
  await call(team, branchManager.token, 401);
  console.log('PASS T18: role grants, current team scope, tenant isolation, redaction, revocation and export/payroll/document denial');
};

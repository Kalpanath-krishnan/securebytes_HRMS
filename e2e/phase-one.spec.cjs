const { readFileSync } = require('node:fs');
const { test, expect } = require('@playwright/test');

const fixture = JSON.parse(readFileSync(process.env.HRMS_E2E_FIXTURE, 'utf8'));
test.use({ baseURL: fixture.baseURL });

async function login(page, role, valid = true) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(`${role}@northstar.example.invalid`);
  await page.getByLabel('Password', { exact: true }).fill(valid ? (role === 'finance' ? fixture.financePassword : fixture.password) : 'Wrong browser test password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (valid) await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  else await expect(page.getByRole('alert').filter({ hasText: 'Check your work email and password.' })).toBeVisible();
}

async function rolePage(browser, role, work) {
  const context = await browser.newContext({ baseURL: fixture.baseURL });
  const page = await context.newPage();
  try {
    await login(page, role);
    return await work(page);
  } catch (error) {
    await page.screenshot({ path: test.info().outputPath(`${role}-failure.png`), timeout: 3000 }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}

async function api(page, path, { status = 200, method = 'GET', data, host = fixture.api } = {}) {
  const cookie = (await page.context().cookies()).find(item => item.name === 'hrms_session');
  const response = await page.request.fetch(host + path, {
    method, data, headers: { Authorization: `Bearer ${cookie?.value ?? ''}` },
  });
  expect(response.status(), `${method} ${path}`).toBe(status);
  return response;
}

async function confirm(page, name) {
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name, exact: true }).click();
}

async function denyPage(page, path, sensitiveHeading) {
  const response = await page.goto(path);
  expect([200, 404]).toContain(response.status()); // App Router may stream a not-found boundary with 200.
  await expect(page.getByText(/not be found|not found|cannot access|not available|404/i).first()).toBeVisible();
  if (sensitiveHeading) await expect(page.getByRole('heading', { name: sensitiveHeading })).toHaveCount(0);
}

async function decision(page, scope, label, reason) {
  await scope.getByRole('combobox', { name: /^Decision/ }).selectOption({ label });
  await scope.getByLabel('Decision reason').fill(reason);
  await confirm(page, 'Record decision');
}

async function showSeededAttendance(page) {
  await page.getByLabel('From work date').fill(fixture.correctionDates[0]);
  await page.getByLabel('To work date').fill(fixture.correctionDates[1]);
  await page.getByRole('button', { name: 'Apply dates' }).click();
  await expect(page.getByText(`${fixture.correctionDates[0]} · Riley Demo`, { exact: true })).toBeVisible();
}

test('authentication, restricted employee routes, export denial and server-side logout', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await login(page, 'employee', false);
  await expect(page).toHaveURL(/\/login$/);
  await login(page, 'employee');
  await page.goto('/directory');
  await expect(page).toHaveURL(/\/directory\/employees\/me$/);
  await denyPage(page, '/directory/employees/new', 'Create employee');
  await denyPage(page, '/reports', 'HR reports & analytics');
  await denyPage(page, '/payroll/periods/' + fixture.periodId, /payroll$/i);
  expect((await page.goto('/reports/payroll-register/export')).status()).toBe(403);
  await page.goto('/dashboard');
  const cookie = (await page.context().cookies()).find(item => item.name === 'hrms_session');
  expect(cookie.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.context().cookies()).some(item => item.name === 'hrms_session')).toBe(false);
  expect((await page.request.get(fixture.api + '/auth/me', { headers: { Authorization: 'Bearer ' + cookie.value } })).status()).toBe(401);
  await page.goto('/directory/employees/me');
  await expect(page).toHaveURL(/\/login$/);
});

test('employee profile and own shared documents, with cross-company and private access denied', async ({ page, browser }) => {
  await login(page, 'employee');
  await page.getByRole('link', { name: 'My profile' }).click();
  await expect(page.getByRole('heading', { name: 'Riley Demo' })).toBeVisible();
  await page.goto('/self-service/documents');
  await expect(page.getByRole('heading', { name: 'My documents' })).toBeVisible();
  await page.getByText('Shared E2E memo', { exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()]);
  expect(await download.failure()).toBeNull();
  expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByText('Private E2E memo', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Another employee E2E memo', { exact: true })).toHaveCount(0);
  for (const id of [fixture.privateDocId, fixture.otherDocId]) {
    expect((await page.goto(`/self-service/documents/${id}/download`)).status()).toBe(404);
  }
  await api(page, '/auth/me', { host: fixture.otherApi, status: 401 });
  await rolePage(browser, 'hr', async hr => {
    await denyPage(hr, '/directory/employees/' + fixture.foreignId, 'Riley Demo');
  });
});

test('employee corrections reviewed separately by Manager and HR with original punches retained', async ({ page, browser }) => {
  await login(page, 'employee');
  await page.getByRole('link', { name: 'My attendance' }).click();
  await expect(page.getByRole('heading', { name: 'My attendance' })).toBeVisible();
  await showSeededAttendance(page);
  await page.getByRole('link', { name: 'My corrections' }).click();
  await expect(page.getByRole('heading', { name: 'My corrections' })).toBeVisible();
  for (const date of fixture.correctionDates) {
    await page.getByLabel('Work date', { exact: true }).fill(date);
    await page.getByLabel('Corrected check-in').fill(`${date}T09:00:00Z`);
    await page.getByLabel('Corrected checkout').fill(`${date}T17:00:00Z`);
    await page.getByLabel('Reason', { exact: true }).fill(`Browser correction ${date}`);
    await page.getByRole('button', { name: 'Submit correction' }).click();
    await expect(page.getByText('Correction submitted for review.', { exact: true })).toBeVisible();
    await page.reload();
  }
  for (const [role, date] of [['manager', fixture.correctionDates[0]], ['hr', fixture.correctionDates[1]]]) {
    await rolePage(browser, role, async reviewer => {
      if (role === 'manager') {
        await reviewer.getByRole('link', { name: 'Attendance', exact: true }).click();
        await expect(reviewer.getByRole('heading', { name: 'Team attendance' })).toBeVisible();
        await showSeededAttendance(reviewer);
        await api(reviewer, `/attendance?employeeId=${fixture.unrelatedId}`, { status: 404 });
        await denyPage(reviewer, `/directory/employees/${fixture.unrelatedId}`, 'Casey Demo');
      }
      await reviewer.goto('/attendance/corrections?status=all');
      const record = reviewer.locator('details').filter({ hasText: `Browser correction ${date}` });
      await record.locator('summary').click();
      await expect(record.getByText('Original check-in at request')).toBeVisible();
      await decision(reviewer, record, 'Approve', `${role} browser approval`);
      await expect(record.locator('summary').getByText('Approved', { exact: true })).toBeVisible();
    });
  }
  await page.reload();
  for (const date of fixture.correctionDates) {
    const record = page.locator('details').filter({ hasText: `Browser correction ${date}` });
    await record.locator('summary').click();
    await expect(record.getByText('Approved check-in', { exact: true })).toBeVisible();
    await expect(record.getByText('Original check-in at request', { exact: true })).toBeVisible();
    await expect(record.getByText(/09:30.*UTC/)).toBeVisible();
  }
});

test('leave application, Manager review, HR second-stage approval and team calendar', async ({ page, browser }) => {
  await login(page, 'employee');
  await page.goto('/leave/apply');
  await page.getByLabel('Start date', { exact: true }).fill('2025-02-10');
  await page.getByLabel('End date', { exact: true }).fill('2025-02-10');
  await page.getByRole('combobox', { name: /^Leave type/ }).selectOption(fixture.typeId);
  await page.getByRole('button', { name: 'Preview request' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic browser leave preview' })).toBeVisible();
  const preview = page.url();
  await page.getByLabel('Reason', { exact: true }).fill('Synthetic browser leave request');
  const [submit] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/leave/apply'),
    page.getByRole('button', { name: 'Submit request' }).click(),
  ]);
  expect([200, 303]).toContain(submit.status());
  await expect(page).toHaveURL(/\/leave\/applications\/[\da-f-]+\?submitted=1$/);
  await expect(page.getByRole('status').filter({ hasText: 'Leave request submitted.' })).toBeVisible();
  await expect(page.getByText(/This request has overlapping leave/)).toHaveCount(0);
  const detail = new URL(page.url()).pathname;
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await expect(page.getByText('Awaiting Manager', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Riley Demo · Synthetic browser leave' })).toHaveAttribute('href', detail);
  await page.goto(preview);
  await expect(page.getByRole('alert').filter({ hasText: 'This request has overlapping leave' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit request' })).toHaveCount(0);
  await rolePage(browser, 'manager', async manager => {
    await manager.goto('/leave?queue=1');
    await manager.getByRole('link', { name: 'Riley Demo · Synthetic browser leave' }).click();
    await expect(manager.getByText('Synthetic browser leave request', { exact: true })).toBeVisible();
    await decision(manager, manager.locator('main'), 'Approve', 'Manager browser leave approval');
    await expect(manager.getByText('Awaiting HR / Company Admin', { exact: true }).first()).toBeVisible();
  });
  await rolePage(browser, 'hr', async hr => {
    await hr.goto('/leave?queue=1');
    await hr.getByRole('link', { name: 'Riley Demo · Synthetic browser leave' }).click();
    await decision(hr, hr.locator('main'), 'Approve', 'HR browser leave approval');
    await expect(hr.getByText('Approved', { exact: true }).first()).toBeVisible();
  });
  await page.goto(detail);
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await rolePage(browser, 'manager', async manager => {
    await manager.goto('/attendance/team?from=2025-02-01&to=2025-02-28');
    await expect(manager.getByRole('heading', { name: 'My team' })).toBeVisible();
    await manager.getByRole('link', { name: 'Team leave calendar' }).click();
    await expect(manager.getByText('Riley Demo', { exact: false }).first()).toBeVisible();
    await expect(manager.getByText('Synthetic browser leave request', { exact: true })).toHaveCount(0);
  });
});

test('HR prepares, Finance alone approves, Admin locks, and employee downloads own unchanged payslip', async ({ page, browser }) => {
  const periodPath = `/payroll/periods/${fixture.periodId}`;
  await login(page, 'hr');
  await page.getByRole('link', { name: 'Payroll', exact: true }).click();
  await page.getByRole('link', { name: 'February 2025' }).click();
  await expect(page.getByRole('heading', { name: 'Generation input preview' })).toBeVisible();
  await confirm(page, 'Generate payroll');
  await expect(page.getByRole('button', { name: 'Mark reviewed' })).toBeVisible();
  await confirm(page, 'Mark reviewed');
  await expect(page.getByText('Finance approval is required before locking.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve payroll' })).toHaveCount(0);
  await api(page, periodPath + '/approve', { method: 'POST', status: 403 });
  await api(page, periodPath + '/lock', { method: 'POST', status: 409 });
  await rolePage(browser, 'admin', async admin => {
    await admin.goto(periodPath);
    await expect(admin.getByRole('button', { name: 'Lock payroll' })).toHaveCount(0);
    await api(admin, periodPath + '/approve', { method: 'POST', status: 403 });
  });
  await rolePage(browser, 'manager', async manager => {
    await denyPage(manager, periodPath, /payroll$/i);
    await api(manager, periodPath + '/approve', { method: 'POST', status: 403 });
  });
  await rolePage(browser, 'finance', async finance => {
    await finance.goto(periodPath);
    await expect(finance.getByRole('heading', { name: 'Payroll register' })).toBeVisible();
    await confirm(finance, 'Approve payroll');
    await expect(finance.getByText('Approved', { exact: true }).first()).toBeVisible();
    await api(finance, periodPath + '/lock', { method: 'POST', status: 403 });
  });
  await rolePage(browser, 'admin', async admin => {
    await admin.goto(periodPath);
    await confirm(admin, 'Lock payroll');
    await expect(admin.getByText('Locked', { exact: true }).first()).toBeVisible();
  });
  await page.reload();
  const locked = (await (await api(page, periodPath)).json()).data;
  expect(locked.status).toBe('LOCKED');
  const own = locked.records.find(row => row.employeeId === fixture.employeeId);
  const other = locked.records.find(row => row.employeeId === fixture.unrelatedId);
  await expect(page.getByRole('button', { name: 'Save adjustment' })).toHaveCount(0);
  await api(page, periodPath + '/generate', { method: 'POST', status: 409 });
  await api(page, `${periodPath}/records/${own.id}/adjustment`, { method: 'PUT', data: { amount: 100, reason: 'Synthetic blocked adjustment' }, status: 409 });
  expect((await (await api(page, periodPath)).json()).data.records).toEqual(locked.records);
  await rolePage(browser, 'employee', async employee => {
    await employee.getByRole('link', { name: 'My payslips' }).click();
    await employee.getByRole('link', { name: 'February 2025' }).click();
    await expect(employee.getByRole('heading', { name: 'February 2025 payslip' })).toBeVisible();
    await expect(employee.getByText('Net salary', { exact: true })).toBeVisible();
    const [download] = await Promise.all([employee.waitForEvent('download'), employee.getByRole('link', { name: 'Download payslip PDF' }).click()]);
    expect(await download.failure()).toBeNull();
    expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe('%PDF-');
    await denyPage(employee, `/payroll/payslips/${other.id}`, 'February 2025 payslip');
    expect((await employee.goto(`/payroll/payslips/${other.id}/download`)).status()).toBe(404);
  });
});

test('HR uses directory, publishes a notice and downloads an authorized report; employee sees notice only', async ({ page, browser }) => {
  await login(page, 'hr');
  await page.getByRole('link', { name: 'Manage directory' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Riley Demo/ }).click();
  await expect(page.getByRole('heading', { name: 'Riley Demo' })).toBeVisible();
  await page.goto('/announcements');
  await page.getByText('Publish an announcement', { exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Synthetic browser announcement');
  await page.getByLabel('Message', { exact: true }).fill('Local browser fixture only.');
  await confirm(page, 'Publish');
  await expect(page.getByText('Synthetic browser announcement', { exact: true })).toBeVisible();
  await page.goto('/reports/employees?employeeNumber=DEMO-4');
  await expect(page.getByRole('heading', { name: 'Employee directory' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Riley Demo', exact: true })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
  expect(await download.failure()).toBeNull();
  const rows = readFileSync(await download.path(), 'utf8');
  expect(rows).toContain('Riley Demo');
  expect(rows).not.toContain('Casey Demo');
  await rolePage(browser, 'employee', async employee => {
    await employee.getByRole('link', { name: 'Announcements' }).click();
    await expect(employee.getByText('Synthetic browser announcement', { exact: true })).toBeVisible();
    await expect(employee.getByText('Publish an announcement', { exact: true })).toHaveCount(0);
  });
});

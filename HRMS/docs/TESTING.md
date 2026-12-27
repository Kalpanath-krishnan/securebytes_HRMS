# Testing & Verification

## Discover project commands first
Inspect `package.json`, workspace config and CI files. Do not assume commands exist. Use the repository's actual scripts and package manager.

## Suggested verification order
1. Focused unit/service tests for changed behavior
2. API/integration test for important workflows
3. Prisma schema validation and client generation after schema changes
4. Typecheck
5. Lint
6. Build
7. Manual demo journey and permission checks

## Critical HRMS regression checks
- User from Company A cannot read, mutate, search, or export Company B records.
- Employee role can access only own permitted records and requests.
- Manager can act only on assigned team and authorized approval scope.
- Finance-only payroll approval is enforced server-side; UI restriction alone is insufficient.
- Employee list/profile responses do not leak bank details, salary fields or private documents to unauthorized roles.
- Duplicate employee IDs/import rows are detected and reported safely.
- Attendance corrections preserve original punch and record approver, reason, and history.
- Leave overlap/ineligible requests are flagged; balance ledger reconciles with approved transactions.
- Payroll demo totals reconcile with documented sample inputs; run states prevent unauthorized approval/locking.
- Exports use the same filters and permissions as source reports.
- Audit events record important changes and approvals without sensitive values/secrets.
- Forms handle loading, empty, validation, success and server-error states.

## Failure reporting
If a check fails, include the exact command and concise relevant output. Distinguish new failures from pre-existing environment/repo failures. Do not hide failures or declare success based on code inspection alone.

## Directory integration (T05-F)

With Node 24, installed dependencies, and PostgreSQL 16 binaries on PATH:

```sh
npm run db:generate -w backend
npm run build -w frontend
node scripts/test-directory.cjs
```

Alternatively set PG16_BIN to the PostgreSQL 16 bin directory. Leave local
port 3001 free. The test creates and removes its own PostgreSQL cluster and
uses synthetic accounts. It checks migrations, rerun safety, role and company
scope, Next.js server-rendered responses, and server-action mutations over HTTP.
It does not drive a browser or test client-side interactions such as the
confirmation dialog.

## Attendance integration (T06)

```sh
npm run db:validate -w backend
npm run db:generate -w backend
node scripts/test-attendance.cjs
```

Run from the repository root with Node 24 and PostgreSQL 16 binaries on
PATH, or set PG16_BIN. The test uses temporary loopback ports, deploys all
migrations, checks live schema drift, seeds synthetic companies, and runs
real HTTP requests and database assertions. It removes its own cluster.
This is separate from the mocked Prisma auth regression suite.

## Leave integration (T08)

```sh
npm run db:validate -w backend
npm run db:generate -w backend
npm test -w backend
node scripts/test-leave.cjs
```

Run with Node 24 and PostgreSQL 16 binaries on PATH (or set PG16_BIN).
The unit suite includes leave duration/stage rules, separately from mocked
auth tests. The leave integration suite deploys migrations to its own
temporary PostgreSQL cluster, checks live drift, seeds two companies and
exercises REST authorization, concurrent approval, ledger restoration,
audit and unpaid handoff. It removes its temporary cluster afterward.

## Leave frontend integration (T09)

With Node 24, PostgreSQL 16 binaries on PATH (or PG16_BIN set), and local
port 3001 free:

```sh
npm run db:generate -w backend
npm run build -w frontend
node scripts/test-leave-ui.cjs
```

The test uses an isolated PostgreSQL cluster and synthetic accounts. It
checks role-scoped rendering, date validation, and actual server-action
requests for submission, overlap, staged approvals and cancellations.
The separate browser walkthrough covers the visible forms and confirmation
dialogs; this command does not drive a browser.

## Payroll demo integration (T10)

```sh
npm run db:generate -w backend
npm test -w backend
node scripts/test-payroll.cjs
```

Use Node 24 and PostgreSQL 16 binaries on PATH (or PG16_BIN). The test
migrates an isolated cluster, provisions demo Finance, uses synthetic
attendance and unpaid leave, and verifies workflow and payslip permissions.
Optionally provide an empty PAYROLL_QA_PDF_DIR directory to save the
synthetic test payslip for rendering. No real payroll records are used.
Set PAYROLL_QA_UI=1 after the frontend production build to check the Next.js
register, locked payslip, and PDF proxy over HTTP; this mode requires port
3001 free and is not browser automation.

T16 extends the payroll integration suite to verify the reconciled payment
preparation CSV, audit event, salary revision dates, same-employee reversal,
duplicate denial, and lock preservation. UI mode also exercises the scoped
CSV download. Tests only use synthetic records and temporary clusters.

## HR reports integration (T11)

```sh
npm run db:generate -w backend
npm test -w backend
npm run build -w frontend
REPORT_QA_UI=1 node scripts/test-reports.cjs
```

Use Node 24 and PostgreSQL 16 tools on PATH or set PG16_BIN. This creates its
own temporary PostgreSQL cluster with synthetic fixtures and checks report
reconciliation, scoped access, CSV, Next.js rendering and export proxy.
UI mode uses backend port 3001 and makes HTTP requests, not browser clicks.
It does not use or modify existing Northstar credentials or records.

## T12 self-service integration

```sh
export HRMS_SKIP_ENV_FILE=1
npm run db:generate -w backend
npm test -w backend
npm run build -w frontend
SELF_QA_UI=1 node scripts/test-self-service.cjs
```

Use Node 24 and PostgreSQL 16 binaries on PATH (or set PG16_BIN).
The script supplies isolated configuration via process variables and forces
backend/Prisma environment-file loading off. It verifies migration drift,
upload validation, document access/audit, concurrent/stale phone review and
cross-company denial. UI mode starts the API on port 3001 and uses HTTP
smoke requests against Next.js, not a browser. No existing database or
credentials are needed.

## T13 attendance foundation

With Node 24 and PostgreSQL 16 on PATH (or PG16_BIN set):

```sh
export HRMS_SKIP_ENV_FILE=1
npm run db:generate -w backend
npm run build -w backend
node --test backend/dist/attendance/foundation.test.js
node scripts/test-attendance-foundation.cjs
```

The integration script creates and removes its own cluster. It checks
migration drift, tenant-scoped calendar revisions, schedule coverage,
approved corrections/leave, CSV validation, duplicate detection, and
source punch preservation. It does not read the shared environment file.

## T15 leave calendar and half-day integration

With Node 24, PostgreSQL 16 on PATH (or PG16_BIN set), and
`HRMS_SKIP_ENV_FILE=1`, run `node scripts/test-leave-calendar.cjs`
after Prisma client generation. The test creates a disposable cluster
and verifies branch policy precedence, holiday de-duplication, AM/PM
overlap, private calendar scope, quarter-day rejection, approval,
cancellation restoration, immutable holiday snapshots and payroll handoff.
Use the existing leave UI, attendance, payroll and reporting suites for
regression checks.

## T17 ESS and MSS integration

With Node 24 and PostgreSQL 16 on PATH (or `PG16_BIN` set):

```sh
export HRMS_SKIP_ENV_FILE=1
npm run db:generate -w backend
npm run build -w backend
npm run build -w frontend
ESS_QA_UI=1 node scripts/test-ess-mss.cjs
```

The runner creates and removes a disposable cluster and checks migration drift,
stale and concurrent profile reviews, unchanged sign-in, decision visibility,
pinned policies, branch holidays, two-stage leave, and direct-report scope. Omit
`ESS_QA_UI` for API-only testing. UI mode uses port 3001 for the API and sends
authenticated HTTP requests to Next.js; it does not automate a browser. No shared
environment files, database or credentials are required.

## T18 role and permission integration

The T17 ESS/MSS command above also runs the T18 assertions in the same
disposable cluster. The suite provisions synthetic roles in two companies and
checks branch and department boundaries, current assignment changes, tenant
isolation, role removal, audit redaction, and denial of existing report and
payroll exports, payroll approval and lock, and sensitive document access.
`ESS_QA_UI=1` also checks the role-specific pages and denial by Next.js download
proxies over HTTP. Use the existing payroll, self-service and attendance
integration runners for the unchanged role workflows.

## T19 reporting and announcement integration

With Node 24 and PostgreSQL 16 binaries available, build both workspaces and run
`HRMS_SKIP_ENV_FILE=1 REPORT_QA_UI=1 node scripts/test-reports.cjs`. The disposable
cluster suite checks migration drift, corrected late arrivals, signed ledger
movement and date boundaries, CSV parity and authorization, company announcement
isolation and archive visibility. UI mode checks Next.js output and download
proxies over HTTP, not in a browser.

## T20 security, logout and backup/restore integration

Build both workspaces with Node 24. With PostgreSQL 16 tools on PATH or
`PG16_BIN` set, run `HRMS_SKIP_ENV_FILE=1 REPORT_QA_UI=1 SECURITY_QA_RESTORE=1 node scripts/test-reports.cjs`.
The optional drill uses two databases on a disposable loopback cluster to
verify concurrent logout, token replay denial, sanitized append-only event rows,
export denial, logical dump/restore, and signing-key rotation before restored
traffic. It retains no dump. The directory integration separately exercises
the real Next.js sign-out action and cookie clearing. No live database is used.

## T22 Playwright browser acceptance

Use Node 24, PostgreSQL 16 binaries on `PATH` (or `PG16_BIN`), and keep port
3001 free for the test API. From the application root:

```sh
npm ci
npx playwright install chromium --only-shell
npm run test:e2e
```

The runner builds both workspaces, starts a new temporary PostgreSQL cluster,
applies migrations, and provisions existing synthetic directory and payroll
accounts with throwaway credentials. It starts two company-specific API
instances in that cluster and a temporary Next.js server. It never reads a
shared environment file or attaches to an existing database. A busy API port
or a frontend environment file causes a setup failure rather than reusing it.

Use `npm run test:e2e -- -g 'payroll'` for a focused run. Playwright uses actual
Chromium interactions for approval, sign-in, correction and leave forms, and
downloads. Direct requests supplement browser checks for negative permissions
and immutable snapshots. Screenshots and retained traces for failures are under
`test-results/e2e/` (override with `--output`). Open a retained trace with
`npx playwright show-trace <path-to-trace.zip>`. Treat traces as local test
material: they can contain disposable credentials, cookies and fixture data.

**T22 result:** Six headless Chromium tests passed on disposable PostgreSQL
16.16. That run identified the post-save leave preview issue addressed in T23.

## T23 leave submission confirmation

Run `npm run test:e2e -- -g 'leave application'` for the focused browser check.
Successful submission opens the saved application with an accessible
confirmation and pending status. Returning to the same date preview still
blocks a genuine duplicate. The test verifies the Applications listing and
both approval stages. The focused Chromium test and the leave UI and calendar
integration scripts passed against disposable PostgreSQL 16.16.

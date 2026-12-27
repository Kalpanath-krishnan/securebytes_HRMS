# SecureBytes HRMS

SecureBytes HRMS is a company-scoped human resources management prototype for employee administration, attendance, leave, and payroll. It brings employee and manager self-service together with HR and Finance workflows while keeping approvals, access restrictions, and audit history enforceable on the server.

**Status: Phase 1 prototype — Ready with Limitations.** The supported workflows are suitable for a scripted demo on disposable synthetic data. This is not full Phase 1 acceptance, production readiness, or statutory payroll certification. See the [acceptance matrix](HRMS/docs/PHASE_1_ACCEPTANCE.md) for verified coverage and gaps.

## Technology and repository layout

The application is an npm workspaces monorepo with a **Next.js App Router / React** frontend, a **NestJS REST** backend, and **TypeScript** throughout. The backend uses **Prisma 7** with the PostgreSQL adapter; **PostgreSQL 16** is the documented baseline.

| Path | Purpose |
| --- | --- |
| [`frontend/`](frontend/) | Next.js pages, role-specific navigation, and server actions |
| [`backend/`](backend/) | NestJS modules, authentication, authorization, and database access |
| [`backend/prisma/`](backend/prisma/) | Prisma schema and checked-in migrations |
| [`shared/`](shared/) | Shared TypeScript API contracts |
| [`e2e/`](e2e/) and [`scripts/`](scripts/) | Playwright workflows, integration runners, and development startup |
| [`HRMS/`](HRMS/) | Engineering instructions, requirements, and verification documentation |

## Implemented workflows

| Module | Supported scope |
| --- | --- |
| Authentication and access | JWT sign-in, server-backed sessions and logout revocation, company scoping, and role enforcement |
| Organization and employees | Company settings, branches, departments, designations, employee records, reporting lines, and assignment history |
| Attendance and shifts | Check-in/out, shift assignment and history, branch calendars, and correction requests that preserve original punches; attendance CSV validation and staging |
| Leave | Company and branch policies, holidays, paid half-days where configured, balances and ledger, Manager or two-stage approval, and cancellation/restoration |
| Payroll | Salary structures and assignments, attendance and approved unpaid leave inputs, generation, review, Finance approval, locking, own locked payslips, and bank-preparation CSV |
| Employee and manager self-service | Own records, attendance, leave, payslips, change requests and approval activity; direct-report summaries, team calendar, and assigned review queues |
| Reports and exports | Scoped dashboards and reports, standard and Excel-friendly CSV, and browser printing |
| Documents, announcements, and audit | Restricted employee attachments, company announcements, workflow histories, and append-only operational audit metadata |

### Roles

| Role | Responsibilities and limits |
| --- | --- |
| Company Admin | Own-company settings and HR administration; prepares, reviews, and locks approved payroll |
| HR | Own-company directory, documents, attendance and leave administration; prepares, reviews, and locks approved payroll |
| Finance | Reviews payroll and is the **only role that can approve** a pay run; does not lock payroll |
| Manager | Views authorized direct reports and handles assigned leave and attendance correction reviews |
| Employee | Uses own profile, attendance, leave, shared documents, and locked payslips |
| Branch Manager / Department Manager | Read-only roster of active direct reports in the manager’s current active branch or department |
| Director/CEO | Company-level headcount only |
| Auditor | Redacted company activity counts; no raw operational audit export or document access |

## Local setup

**Prerequisites:** Node.js 24 LTS, npm, Git, and PostgreSQL. Use Docker Compose for the included PostgreSQL 16 service, or an existing authorized local PostgreSQL instance. Playwright integration requires PostgreSQL 16 command-line binaries and Chromium.

1. From the repository root, install workspace dependencies and create the local environment file only if one does not already exist:

   ```sh
   npm ci
   cp -n .env.example .env
   ```

2. Configure the ignored environment file using [`.env.example`](.env.example). Set `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` for the intended local database; `POSTGRES_PORT` defaults to `5432`. Set `AUTH_COMPANY_ID` to the company UUID you intend to serve and `JWT_SECRET` to a private random value of at least 32 characters. For a seeded demo, use the company UUID documented in the seed guide. The backend and Prisma derive their loopback connection from these settings; do not commit secrets or connection strings.

3. If using Compose, start PostgreSQL from the root. Skip this step if using an existing local server. Verify the target before applying migrations, especially if multiple projects use the same port.

   ```sh
   docker compose config --quiet
   docker compose up -d --wait postgres
   npm run db:validate -w backend
   npm run db:generate -w backend
   npm run db:deploy -w backend
   npm run db:status -w backend
   ```

   The Prisma commands apply to either database setup. The Compose volume persists data across restarts; initialization credentials apply only to a new volume. Use checked-in migrations, not `db push` or a reset, on a database with existing data.

4. For a fresh **disposable synthetic demo**, follow the [directory seed instructions](HRMS/docs/DATABASE_SCHEMA.md#t05-f-synthetic-demo-dataset). `npm run demo:seed -w backend` provisions synthetic Company Admin, HR, Manager, and Employee accounts in development mode. For the payroll walkthrough, follow the [payroll seed instructions](HRMS/docs/DATABASE_SCHEMA.md#northstar-demo-payroll) for `npm run demo:payroll -w backend`, which also provisions a synthetic Finance account. Supply the demo passwords privately as documented. The standard seed does not provision the additional read-only roles. A manual leave demo needs an effective leave policy and an opening balance if the type is paid.

5. Start both development servers:

   ```sh
   npm run dev
   ```

   Or run `npm run dev:backend` and `npm run dev:frontend` in separate terminals. The [frontend login page](http://127.0.0.1:3000/login) is on `127.0.0.1:3000`. The API base is `http://127.0.0.1:3001/api/v1`, and [API health](http://127.0.0.1:3001/api/v1/health) checks server liveness, not database connectivity.

## Testing

```sh
npm run typecheck --workspaces
npm run lint --workspaces
HRMS_SKIP_ENV_FILE=1 npm test -w backend
npm run build -w frontend
```

Generate Prisma Client first. Some backend auth tests use mocked database responses; the separate integration and browser suites verify real PostgreSQL behavior. For Playwright, put PostgreSQL 16 tools on `PATH` or set `PG16_BIN` to their directory, and free API port `3001` before running:

```sh
npx playwright install chromium --only-shell
npm run test:e2e
# Focus on the leave submission and approval flow:
npm run test:e2e -- -g 'leave application'
```

The browser runner starts and removes its own disposable database and servers. Failure screenshots and traces are written under `test-results/e2e/` by default; keep them local because traces can contain throwaway session data. See the [testing guide](HRMS/docs/TESTING.md) for targeted integration commands and trace viewing.

## Recommended demo sequence

1. **HR:** Show the scoped analytics dashboard, directory, and document visibility.
2. **Employee → Manager → HR:** Submit an attendance correction and show that the original punch is retained. Submit leave, confirm the saved application, and demonstrate both approval stages and balance history.
3. **HR → Finance → HR/Company Admin → Employee:** Generate and review payroll, approve as Finance, lock as HR or Company Admin, and download the employee’s own locked payslip.
4. **HR and Employee:** Show filtered CSV export, company announcements, restricted access denial, and sign-out.

Rehearse with synthetic data and separate browser contexts for the roles. The bank-preparation CSV is not a bank-ready transfer file.

## Limitations and Phase 2 scope

- Payroll calculations are illustrative. Statutory calculations, bank-ready transfers, and specialist sign-off are outstanding.
- Missing punches are not confirmed absences. Authoritative absence and overtime rules, automated leave entitlements, approval delegation, and notification delivery are not implemented.
- Excel-friendly export is CSV, not native XLSX. Reports print through the browser; there is no server-generated report PDF. Locked payslip PDFs are supported.
- MFA, production encryption verification, backup scheduling and ownership, retention, and monitoring remain open. A disposable restore drill does not establish production recovery readiness.
- **Phase 2 is out of scope:** recruitment, onboarding, performance, tasks and productivity, incentives, expenses and reimbursements, assets, extended document and offboarding workflows, mobile apps, and integrations. Phase 1’s limited employee attachment workflow is not a full document lifecycle.

## Security and contribution guidelines

- Follow [engineering instructions](HRMS/AGENTS.md), the [API contracts](HRMS/docs/API_CONTRACTS.md), and the [operations runbook](HRMS/docs/OPERATIONS.md). Keep company and record authorization on the server; never treat frontend visibility as access control.
- Use synthetic data for demos and tests. Keep environment files, credentials, tokens, dumps, and sensitive traces out of Git and logs. Preserve Finance-only approval, payroll lock integrity, and original attendance records.
- Keep changes scoped, prefer additive migrations, and do not edit applied migrations. Run the relevant type checks, lint, and tests. Verify authorization or data integrity changes with disposable PostgreSQL rather than relying on mocks alone.

Start with the [documentation index](HRMS/docs/INDEX.md) for architecture, database details, requirements, and acceptance evidence.

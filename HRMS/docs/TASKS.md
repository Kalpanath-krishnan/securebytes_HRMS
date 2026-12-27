# Prototype Task Board

Timebox: two-day demo prototype. Keep scope realistic; prioritize end-to-end journeys and integrate early.

Statuses: `TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `DEFERRED`. Mark DONE only after checks pass.

## Foundation — architect owns
- [ ] T00 Inspect repo, preserve existing work, report setup/state
- [ ] T01 Agree monorepo structure, environment setup and run commands
- [ ] T02 Establish Prisma baseline, tenant/company model, seed strategy and migration
- [x] T03 Establish auth/session and server-side role/company scope baseline
  - T03-V verified on isolated PostgreSQL 16.16 with Prisma 7.10.1: both migrations applied, status up to date, and no schema drift. Two synthetic companies passed database-backed authentication and company isolation checks, including rejection of a cross-company role assignment. T20 supersedes the original cookie-only logout. The temporary database was removed; Docker was not tested.
- [x] T04 Define API response/error conventions and shared contracts
  - Verified Prisma validation/generation, both workspace typechecks and lint checks, frontend production build, and seven backend test entries (loopback HTTP with mocked Prisma). Existing health and authentication success bodies are unchanged.
- [x] T05 Complete organization and employee directory foundation and repeatable synthetic demo seed
  - T05 directory foundation (separately approved scope): backend organization
    and employee APIs implemented and verified on isolated PostgreSQL 16.16.
    Migration status and schema diff passed; role scope, pagination, invalid
    assignments, uniqueness, and deactivation/history checks passed.
  - T05-F directory screens and two-company seed verified by the PostgreSQL 16
    HTTP integration check, including seed reruns, real sign-ins, role-scoped
    pages, and Next server-action writes. Browser end-to-end not run.

## Core demo flows
- [x] T23 Fix leave submission confirmation
  - The focused Chromium test reproduced the missing confirmation before the
    fix and passed afterward. Leave UI and calendar regressions passed;
    actual overlap validation and the approval workflow are unchanged.
- [x] T22 Playwright browser acceptance for the TL demo
  - Six Chromium scenarios passed on disposable PostgreSQL 16.16. Core role
    workflows, export and sensitive-record denial, sign-out revocation, and
    locked payroll were verified in-browser. T23 resolved the misleading
    post-save overlap warning identified by T22.
- [x] T21 Final acceptance evidence and TL demo assessment
  - See the [Phase 1 acceptance matrix](PHASE_1_ACCEPTANCE.md). Ready with
    limitations on a disposable synthetic environment only. Full Phase 1 and
    production sign-off are not complete; configured Northstar was excluded.
- [ ] T20 Security and operations gap closure (P1.10; PARTIAL)
  - Database-backed session revocation, restricted audit metadata, tenant and
    export checks, and a synthetic PostgreSQL 16.16 backup/restore and signing-key
    rotation drill. No production encryption, MFA, scheduled backups, retention,
    monitoring, or formal accessibility verification is claimed.
- [ ] T19 Reports and notifications gap closure (P1.09; PARTIAL)
  - Scoped late-arrival and leave-period reporting, Excel-friendly CSV and
    browser printing, and company announcement publishing and archiving.
    Reporting, export and announcement HTTP checks passed on disposable
    PostgreSQL 16.16 (12 migrations, no drift); ESS/MSS, permissions and payroll
    regressions passed. Browser print output was not manually verified.
    No authoritative absence or overtime source, native XLSX, server-generated
    report PDFs, or notification-delivery mechanism.
- [ ] T18 Role and permission gap closure (P1.08; PARTIAL)
  - Read-only branch and department direct-report rosters, company headcount
    for Director/CEO, and redacted audit counts for Auditor. Verified on
    disposable PostgreSQL 16.16 and Next.js HTTP, including tenant isolation,
    live scope and role changes, and payroll, export, and private-document denial.
    No migrations or changes to existing roles. Super Admin, cross-tenant
    authority, and custom permission administration lack approved scope rules.
- [ ] T17 ESS and MSS gap closure (P1.06/P1.07; PARTIAL)
  - Assigned leave policies and holidays, reviewed name/work-email changes,
    employee-only approval activity, and direct-report attendance/leave summaries
    and queues verified on disposable PostgreSQL 16.16 (11 migrations, no drift)
    and Next.js HTTP smoke tests. ESS, leave, attendance, and auth regressions
    passed. Announcements and approval delivery have no existing source or
    infrastructure. Escalation and delegation remain unsupported by approved rules.
- [ ] T16 Payroll gap closure (P1.05; supported workflows verified)
  - Reconciled locked-run bank-preparation CSV and audit, dated salary
    revisions, branch snapshots, and forward manual-adjustment reversal
    verified on isolated PostgreSQL 16.16 (ten migrations, no drift).
    Bank-ready export, full payment reversal, cost centers, and separate
    bonus, overtime, arrears and loan inputs still lack data or approved rules.
- [ ] T15 Leave management gap closure (P1.04; paid half-day scope verified)
  - Paid AM/PM requests, exact ledger reconciliation, explicit holiday
    exclusions, version-pinned branch assignments and private calendars
    passed on disposable PostgreSQL with no drift. Leave UI, attendance,
    payroll and report regressions passed. Unpaid half-days remain pending
    an approved fractional payroll model.
- [x] T14 HR dashboard gap closure (selected P1.01 scope)
  - Branch/department headcount, effective presence and late days, clipped
    leave, pending approval drill-downs, and scoped holiday alerts verified
    with isolated PostgreSQL and Next.js HTTP smoke tests. No schema changes.
    Absence classification and probation/contract alerts lack source data.
- [x] T13 Attendance & HR Data Completeness foundation (P1.02/P1.03)
  - Versioned branch calendar, scoped attendance coverage and quarantined CSV
    reconciliation verified on disposable PostgreSQL 16.16 (eight migrations,
    no drift). Original punches and payroll inputs unchanged. Attendance,
    leave, and payroll regressions passed. Confirmed absence and overtime
    require approved policy; no inferred absences or overtime payments.
- [ ] Employee Self-Service & HR Documents (T12 implementation; legacy ESS T15)
  - Portal, scoped attachments and archive audit, and reviewed phone changes
    implemented. Prisma validation/generation, both workspace typechecks and
    lint checks, unit tests, and frontend production build verified. Isolated
    PostgreSQL and HTTP regression suites still pending: this sandbox denied
    loopback binding and the host approval review timed out.
- [x] HR Reports & Analytics (T11 implementation; legacy backlog T19)
  - Read-only dashboard, directory, attendance, leave and payroll reports with
    role-scoped CSV export. Verified with isolated PostgreSQL 16.16 and Next.js
    HTTP smoke checks; payroll, leave, attendance and directory regressions
    passed. Calendar-derived working days and absence rates are unavailable
    rather than inferred. No schema changes.
- [x] T09 Leave Management Frontend
  - Both workspace typechecks and lint checks, frontend production build,
    backend tests, and PostgreSQL leave UI, leave, attendance, and directory
    integration suites passed. Browser walkthrough verified employee submission
    and pending cancellation, Manager and HR approval, approved cancellation
    with balance restoration, and Company Admin leave type creation.
- [x] T08 Leave Management Backend
  - Verified on isolated PostgreSQL 16.16: five migrations applied, status
    current, no drift; role and company scope, staged approvals, concurrent
    overlap and balance checks, cancellation restoration, audit history, and
    unpaid handoff passed. Three leave unit tests, existing auth tests, and
    attendance and directory regressions passed.
- [x] T07 Attendance, shifts and corrections frontend
  - Verified employee punches and correction submission, Manager approval,
    Company Admin shift creation and assignment, and HR read-only shift
    access in a browser against isolated PostgreSQL 16.16. Both workspace
    checks and the attendance and directory integration suites passed.
- [x] T06 Attendance, shifts and correction backend
  - Verified on isolated PostgreSQL 16.16 with real HTTP checks, all four
    migrations applied, no schema drift, auth and directory regressions passing,
    and original punch immutability verified. Attendance screens are not started.
- [ ] T10 Organization: company/branch/department/designation configuration
- [ ] T11 Employee: list/search/filter/create/edit/profile/history (safe DTOs)
- [ ] T12 Attendance: daily records, check-in/out demo, monthly summary
- [ ] T13 Attendance correction: submit, approve/reject, preserve original punch and audit
- [ ] T14 Leave: types/policy/balance, request, approval/rejection, overlap validation
- [ ] T15 ESS: own profile, attendance, leave and payslip views
- [ ] T16 MSS: assigned team, pending approvals, manager actions
- [x] Payroll demo (T10 implementation; legacy backlog T17): salary templates, attendance/unpaid leave snapshots, Finance approval, lock, register and locked payslips.
  - Verified on isolated PostgreSQL 16.16 with all six migrations and no drift.
    Unit, payroll/API, Next.js page and download smoke checks, and existing
    leave, attendance and directory regressions passed. Synthetic PDF rendered
    and inspected. Calendar-day proration and non-statutory limits documented.
- [ ] T18 Dashboard: scoped headcount, attendance, pending approvals and sample payroll metrics
- [ ] T19 Reports: scoped filters and CSV export for selected Phase 1 reports
- [ ] T20 Audit/notifications: key mutations and approval events, basic in-app notification trail

## Integration and demo readiness
- [ ] T30 Integrate modules; fix contract/schema drift
- [ ] T31 Run lint/typecheck/build/tests; fix regressions
- [ ] T32 Verify roles and cross-company access denial
- [ ] T33 Seed/reset demo dataset; document demo user roles
- [ ] T34 Walk through HR admin, employee ESS, manager approval and payroll demo journeys
- [ ] T35 Document known gaps, illustrative calculations and production blockers

## Scope guard
If a task does not help the Phase 1 demo journeys, move it to DEFERRED unless the client explicitly approves it.

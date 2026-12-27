# Database Schema Principles

This file is a schema decision guide, not permission to independently redesign the database. The lead architect owns Prisma schema and migrations.

## Principles
- Tenant/company ownership is explicit on business records; branch and department relationships are explicit where applicable.
- Foreign keys and unique constraints enforce core integrity (e.g. employee number unique within company, not globally unless approved).
- Use enums or lookup/config tables consistently; prefer configurable policy records for company-specific HR rules.
- Store dates/times with deliberate timezone handling; document the chosen policy.
- Preserve original attendance punches and correction history; do not overwrite source records when regularizing.
- Leave balance changes should be explainable by transactions/ledger entries, not unexplained mutable totals alone.
- Salary changes and employment/organization changes need effective dates/history.
- Payroll runs have explicit period, state, creator/reviewer/approver, timestamps and audit trail. Prototype calculation values are not statutory truth.
- Sensitive bank/payroll/document data is separated or protected by access patterns; avoid returning it in default employee API responses.
- Audit events should capture actor, action, entity, timestamp, tenant scope and safe change metadata; do not log secrets or full sensitive values.
- Seed only synthetic sample employees, salary data, branches and roles.

## T02 — PostgreSQL baseline

[Prisma schema](../../backend/prisma/schema.prisma) targets PostgreSQL 16.
Company is the ownership boundary for this six-model prototype. Branch,
Department, Role, User and Employee each require one company. Departments
are company-wide; an employee may reference a branch and department independently.
A user can reference one role and optionally one employee. Each employee can
link to at most one account. No role assignment grants access by itself.
Cross-company administration and permission checks belong to T03.

Composite foreign keys include companyId to prevent cross-company assignments.
Restrict deletes and key updates on referenced rows. Employee numbers, role
names and user emails are unique per company (case-sensitive); normalize emails
before writes and use company context for login. All IDs are UUIDs generated
by Prisma. Store instants as timestamptz(3); display in the appropriate local
timezone. Prisma maintains updatedAt; direct SQL must supply it.

Use Node 24 LTS (tested with 24.24.0) and Prisma 7.10.1. From the root run
`npm run db:validate -w backend` and `npm run db:generate -w backend` offline.
The generated CommonJS client under backend/src/generated/prisma is ignored.
The CLI reads the root .env using Node and builds a loopback connection URL
from the same POSTGRES_* settings as Compose. Shell variables take precedence.

The initial migration was generated offline, not applied. After following
[local setup](ARCHITECTURE.md#local-setup-t01), use an empty local database,
run `npm run db:deploy -w backend`, then `npm run db:status -w backend`.
Reserve `npm run db:migrate -w backend` for future development changes. Test duplicate
employee numbers within vs across companies and reject foreign-company links
before accepting the migration. Never reset an existing database for this check.

## T05-F synthetic demo dataset

Use Node 24 and an isolated local PostgreSQL demo database. Follow the
[local setup](ARCHITECTURE.md#local-setup-t01) for database settings and JWT
secret. Set AUTH_COMPANY_ID to the desired demo UUID in the ignored root .env.
After installing dependencies, run:

```zsh
npm run db:generate -w backend
npm run db:deploy -w backend
read -rs DEMO_PASSWORD
export DEMO_PASSWORD
NODE_ENV=development npm run demo:seed -w backend
unset DEMO_PASSWORD
npm run dev
```

Choose a synthetic password of 16–256 characters at the hidden prompt. Sign in
at http://127.0.0.1:3000/login with that password and one of these addresses:

| Company | AUTH_COMPANY_ID | Email suffix |
| --- | --- | --- |
| Northstar Demo | d3000000-0000-4000-8000-000000000001 | @northstar.example.invalid |
| Harbor Demo | d3000000-0000-4000-8000-000000000002 | @harbor.example.invalid |

Use the local part admin, hr, manager, or employee for Company Admin, HR,
Manager, or Employee respectively. The server accepts accounts for one
configured company at a time. To switch, sign out, change AUTH_COMPANY_ID,
and restart the dev servers.

Each company gets two branches, two departments, two designations, five
employee profiles (one inactive), four linked accounts, a manager with direct
reports, and initial assignment history. Employee numbers repeat across the
two companies to demonstrate local uniqueness. The seed creates each company
atomically and skips existing reserved IDs without changing profiles, history,
or passwords. A different password on rerun does not reset existing accounts.
No embedded credentials or real employee data.

## T03 — Local credentials

The additive user_password migration introduces nullable User.passwordHash.
Null means no password login. Store only scrypt-v1 hashes (N=32768, r=8, p=3,
random 16-byte salt, 64-byte derived key). Never include hashes in responses.
The demo bootstrap is create-only, separate from the future T05 dataset.

## Directory foundation

The additive directory migration leaves existing employee names intact.
New profile fields are nullable for legacy rows; API writes require structured
names, work email, employment type and joining date. Joining dates are SQL
dates, not instants. Active status is a flag, not deletion. Designations and
reporting managers use company-qualified foreign keys like branches and
departments. Employee assignment/status history stores previous and current
non-contact snapshots and the actor ID in the same transaction as the write.
Serializable writes protect deactivation and reporting-line checks from
concurrent changes; a conflict can be retried by the caller.

## T06 — Attendance and shifts

- Shift is company-owned and stores wall-clock start/end, IANA timezone,
  grace and break minutes, remote permission, and active state.
- ShiftAssignment links a company employee and company shift with composite
  foreign keys. It is append-only, one assignment per employee and start
  date, with a schedule snapshot and assigning actor. Edits or deactivation
  affect future assignments, not existing assignments. Reassign on a later
  effective date to change an existing schedule.
- AttendanceRecord keeps the work date, nullable original punches, source,
  remote flag, notes, and a schedule snapshot. The unique date key enforces
  one work record per employee/day; a separate nullable unique key enforces
  one open session across all work dates. Original punch fields are written
  once by the punch endpoints; approvals never update them. A PostgreSQL
  trigger rejects changes to an original punch once it is non-null.
- AttendanceCorrection keeps the original and effective baseline punches,
  proposed timestamps, reason, requester, reviewer, decision reason, and
  timestamps. Accepting a request applies the proposed values as a new
  effective revision in the same transaction as the decision. A rejected
  or pending revision cannot replace the effective punches. There can be
  only one pending request per record, and approvals against a changed
  baseline fail with a conflict. Request creation and the final decision
  (including the applied revision on approval) form the audit trail.

All instants are stored as timestamptz(3); work dates are date values.
There is no company timezone field. The shift's explicit IANA timezone is
the attendance clock; server-local timezone is not used. Assignment and
record snapshots keep calculations independent of later shift edits.

Future payroll handoff: consume a bounded, authorized report of approved
effective punches, scheduled and worked minutes, and exception status.
No attendance metric here determines pay, statutory overtime, leave, or
an inferred absence. Branch calendars and reconciliation/import workflows
are outside this foundation.

## T08 — Leave

LeaveType is company-owned; paid classification is fixed after creation.
LeavePolicy versions are append-only, effective from a SQL date, and scope
eligibility by exact employment type when configured. The first policy can
establish a historical baseline; subsequent versions must start no earlier
than UTC today and after the latest version. LeaveRequest pins the version
applicable on the first day of leave, even when a request spans a policy
change. Type deactivation prevents new submissions, not historical review.

LeaveRequest records an inclusive whole-calendar-day interval, database-checked
duration, and paid classification. LeaveEvent records each submission and
transition with actor, timestamp and decision/cancellation reason. Composite
foreign keys bind employee, policy and request to the same company.

LeaveLedger is append-only. Opening balances are one initial entry per
employee/type. Allocations, accrual, carry-forward, and adjustments are explicit
operator entries, not scheduled grants. Carry-forward is accepted only if
allowed by the policy effective today. Remaining balance is the sum of signed
entries. A final paid approval appends one negative CONSUMPTION entry; approved
cancellation appends one matching positive RESTORATION. Unpaid requests never
affect balances. A company-qualified foreign key ties request-derived entries
to the exact employee/type, and a unique key prevents duplicate consumption
or restoration. Serializable transactions protect overlap and balance checks
against races and keep ledger, status and audit events atomic. PostgreSQL
triggers reject mutation or deletion of policy versions, audit events and
ledger entries.

Holiday remains a company-level entry. By default leave counts calendar
days, including holidays and weekends. Approved unpaid leave is exposed
as a dated payroll input, not a salary calculation.

### T15 leave duration and branch assignment storage

New LeavePolicy flags default to false. BranchLeavePolicyAssignment pins
a company policy version by branch, type and effective date, with
company-qualified foreign keys and append-only history. LeaveRequest
keeps its legacy calendar span in the integer `days` column and adds
an immutable portion/excluded-date snapshot. Existing requests default
to FULL with no exclusions. LeaveLedger preserves integer `days` and
adds a signed `halfDayOffset`: effective half-day units equal
`days * 2 + halfDayOffset`. Legacy entries retain offset zero; existing
whole-day signs, uniqueness keys, approval and cancellation audit remain.
The duration and offset constraints do not rewrite historical balances.

## Payroll demo

The additive payroll migration adds SalaryStructure, SalaryAssignment,
PayrollPeriod, PayrollRecord and PayrollEvent. Company-qualified foreign keys
bind dates, records and history to the existing company and employee records.
One run per company/month and one row per employee/run are enforced by unique
keys. Locked run and record mutations and audit edits are rejected by
PostgreSQL. An imported correction can be recorded prospectively as a
reasoned net adjustment in a later processing run, optionally referencing
the earlier locked record. There is no destructive reopen or reversal API.

The prototype counts every calendar date in the month as a working/day-basis
unit; no weekends, calendar allowances, half days, or inferred absences are
deducted. Active directory employees must have a single salary assignment
covering the full month. Later joiners are excluded, but mid-month joiners
and assignment splits block generation rather than silently prorating.
Historical inactive employees are not automatically reconstructed.
Compensation amounts are integer INR paise; gross is basic plus HRA plus
other earnings. Net subtracts fixed employee deductions and rounded unpaid
leave deduction, then applies the signed manual adjustment. Employer
contributions are informational, not employee deductions.

Unpaid deduction is basic or gross monthly pay (selected per period) times
distinct approved unpaid leave days clipped to the month, divided by calendar
days in the month, rounded once to the nearest paise (half up).
Completed attendance uses effective punches, preferring the latest approved
correction. It is reported independently of paid days; no attendance or leave
record is changed. Paid leave does not reduce paid days. These are prototype
calculation rules, not statutory or production payroll policy.

### T16 payroll reconciliation and forward offsets

PayrollRecord adds immutable inputSnapshot and an optional same-company,
same-employee reversesRecordId. The latter is unique per company; the
database rejects offsets that do not negate a manual adjustment from an
earlier locked run. Existing records remain unchanged. New employee and
salary JSON snapshots also capture the branch at generation and assignment
date interval. No bank details, cost centers, or unsupported component
data are backfilled.

### Northstar demo payroll

After the Northstar directory seed and migration deployment, set
AUTH_COMPANY_ID to Northstar's demo company ID and use a hidden shell prompt:

```zsh
read -rs DEMO_FINANCE_PASSWORD
export DEMO_FINANCE_PASSWORD
NODE_ENV=development npm run demo:payroll -w backend
unset DEMO_FINANCE_PASSWORD
```

The command creates the synthetic salary template, missing initial demo
salary assignments, a February 2025 draft, and
finance@northstar.example.invalid if absent. Existing demo logins, Finance
passwords, attendance, leave, assignments, and runs are not overwritten.
Sign in as HR to generate and review, as Finance to approve, as HR or Company
Admin to lock, then as Employee to view and download a payslip. The Finance
password is the one supplied when that account was first created.

## T12 employee self-service

EmployeeDocument stores demo attachments (up to 512 KiB) in PostgreSQL with
company-qualified employee ownership. Normal lists never fetch the blob.
An explicit sharing flag permits own-employee downloads until archive.
Archiving is non-destructive and preserves bytes, metadata and history.
EmployeeDocumentEvent records uploads, authorized downloads and archives;
events are append-only. PhoneChangeRequest stores the previous and requested
phone and terminal review details. Its nullable unique pending key allows
one pending request per employee; decided requests are immutable.
Approval, status change, and stale-value checks share a transaction.

### T17 personal profile requests

`ProfileChangeRequest` mirrors the phone request workflow for `NAME` (first
and last names together) and `WORK_EMAIL` (employee contact field only). A
company-qualified employee foreign key and nullable pending key enforce scoped
ownership and at most one pending request per employee and field. Original
and requested values, requester, and review actor/time/reason are retained.
Database triggers preserve the original request and freeze terminal decisions;
approval atomically applies a stale-value check and updates the employee profile.
The approval activity view reads existing decisions; it adds no notification table.

## T13 attendance calendar and reconciliation evidence

BranchWorkDate stores append-only company/branch/date revisions for explicit
workdays, holidays and off days. Coverage uses the latest revision together
with existing effective shift snapshots and EmployeeAssignmentHistory. It
never projects the current branch backward when history is missing.

AttendanceImportBatch stores the synthetic source label, actor, row count
and invalid-row codes. AttendanceImportRow stores accepted normalized
punch pairs and their reconciliation result at upload time, with scoped
batch/employee foreign keys and an exact-pair uniqueness constraint.
Batches and staged rows are immutable and are not inputs to attendance or
payroll calculations. No existing records are backfilled or rewritten.

## T19 announcements

`Announcement` stores plain-text company notices with publication and archive
timestamps. Company-qualified publisher and archiver foreign keys use an
additive unique index on `User(companyId, id)`. Archiving retains the content
and both actors. Announcements are not delivery events or notifications.

## T20 sessions and operational audit

`AuthSession` binds a signed token's random session ID to a company-qualified
user, expiration and optional revocation time. Access tokens themselves are not
stored. `SecurityEvent` is append-only and contains typed actions and minimal IDs,
separate from existing restricted payroll, leave and document histories.

## Candidate domain entities
Tenant/Company, Branch, Department, Designation, User, Role/Permission, Employee, EmploymentHistory, EmployeeDocument, Shift, AttendanceRecord, AttendanceCorrectionRequest, LeaveType, LeavePolicy, LeaveBalanceTransaction, LeaveRequest, Holiday, SalaryStructure, SalaryRevision, PayrollRun, PayrollLine, Payslip, Announcement, Notification, AuditEvent.

Before implementation, inspect current schema and document the agreed entity names, relations, tenant ownership and migration plan. Do not create all candidate entities blindly.

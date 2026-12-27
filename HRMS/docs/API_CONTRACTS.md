# API Contract Conventions

## JSON successes for new endpoints

- Single resource, 200 (or 201 on creation): `{"data":{"id":"example"}}`.
- Collection, 200: `{"data":[{"id":"example"}]}`. Return `[]` when empty.
- Paginated collection, 200:
  `{"data":[],"pagination":{"page":1,"pageSize":25,"totalItems":0,"totalPages":0}}`.
- A 204 response has no body. Downloads and streams use their own media types.

Use 1-based `page` and `pageSize` query parameters, defaulting to 1 and 25.
Validate integers, require both to be positive, and cap pageSize at 100.
Reject invalid values with a 400 validation error. Out-of-range valid pages
return an empty array. Compute totalItems from the same authorized, filtered
query and totalPages as its ceiling divided by pageSize. Apply a stable sort
with a unique tie-breaker before slicing.

Use type-only imports from [shared/api-contracts.d.ts](../../shared/api-contracts.d.ts)
in both apps. New Nest controllers should declare the relevant ApiSuccess,
ApiCollection or ApiPage return type and construct the envelope explicitly.
The frontend should check HTTP status, then validate the expected payload.
Contracts describe wire shapes, not authorization or runtime DTO validation.
There is no shared runtime package and no Swagger configuration.

## Errors

```json
{
  "status": 400,
  "code": "VALIDATION_ERROR",
  "message": "Check the submitted fields",
  "requestId": "3f516baa-7aea-4c4e-8386-8cf4ec884a7e",
  "details": [{"field": "email", "message": "Invalid value"}]
}
```

| HTTP status | Code | Use |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | DTO validation failure |
| 400 | BAD_REQUEST | Malformed JSON or other bad request |
| 401 | UNAUTHENTICATED | Missing or invalid session or credentials |
| 403 | FORBIDDEN | Access denied |
| 404 | NOT_FOUND | Route or resource not found |
| 409 | CONFLICT | Known conflict with current state |
| 500–599 | INTERNAL_ERROR | Unexpected error or explicit server failure |
| Other HTTP exceptions | REQUEST_FAILED | Other framework rejection |

Use Nest HTTP exceptions for known cases. Map expected database conflicts
at the service boundary; never serialize raw exceptions. Unexpected exceptions
return a generic 500. Safe field details are optional; unknown field names,
nested keys, and submitted values are not echoed. The API generates an
`X-Request-ID` UUID per request and repeats it in error bodies. It does not trust
request IDs supplied by callers. The frontend uses local user-facing copy, not
server error text. Existing `status` and `message` fields remain; clients should
branch on status or code, not exact message text.

## Existing endpoints (/api/v1)

These successes intentionally keep their existing bare bodies.

- GET /health: public, 200 {status: "ok"}; does not query PostgreSQL.
- POST /auth/login: public JSON {email, password} only. Server chooses the
  configured company and requires a role and valid password. Returns 200
  {accessToken} to the Next server action. No credential or token logging.
- GET /auth/me: Bearer JWT required. Verifies signature, expiry, issuer,
  audience, company and an active database session; reloads current membership
  and role from PostgreSQL.
  Returns {id, email, companyId, company: {name}, role: {id, name}} only.
- POST /auth/logout: Bearer JWT required. Revokes this session and returns 204.
  Expired, revoked and legacy tokens without a session ID return 401. Other
  sessions remain valid. Next.js clears the cookie only after a 204 or 401.
- Errors use the common contract above. Unclassified routes deny access.
  Operational audit rows have no API or export endpoint. They record event
  category, company, timestamp and, where applicable, actor and record IDs.
  They do not store raw credentials, JWTs, payloads, export contents or amounts.

## Organization and employee directory (/api/v1)

All routes below require a Bearer JWT. Scope comes from the authenticated
database identity; no request accepts a company or role override.

- `GET /organization/company` and `PUT /organization/company` (body: name):
  Company Admin only, current company only. No company create or delete route.
- `GET /organization/{branches|departments|designations}` lists records;
  `GET .../:id` returns one. `POST` on the collection creates; `PUT .../:id`
  replaces name and active status. Company Admin and HR only. Deactivation
  returns 409 while active employees reference the record.
- `GET /employees`: Company Admin and HR can list company employees;
  Managers only see direct reports of their linked employee record. Supports
  page, pageSize, search (name, number, email), branchId, departmentId,
  designationId, and status (active or inactive). All filters are intersected.
- `GET /employees/:id`: same scope as list for administrators, HR, and
  Managers. Employees can only read their own linked record, also available at
  `GET /employees/me`. Unlinked employee accounts have no accessible profile.
- `POST /employees` and `PUT /employees/:id`: Company Admin and HR only.
  Required: employeeNumber, firstName, lastName, workEmail, employmentType,
  joiningDate (YYYY-MM-DD), active (boolean). Optional: phone, branchId,
  departmentId, designationId, managerId. PUT is a full replacement; omitted
  optional fields are cleared. Set active=false to deactivate, not delete.

Successful responses use the JSON envelopes above. Out-of-scope records are
404, disallowed roles are 403, invalid assignments (including reporting cycles)
are 400, and overlapping writes, duplicate employee numbers or deactivation
with active references are 409. Assignment and status changes retain timestamped
history. The foundation does not expose history, import/export, future-dated
changes, or sensitive profile fields.

The Next.js directory calls these endpoints on the server with the existing
session cookie. Organization selectors are available to Company Admin and HR;
Managers can search and filter their direct reports by status without access
to the organization catalog. Employees have only their linked profile view.
Forms confirm deactivation and use full replacement for edits. No directory
form sends company ID or role as authorization input.

## T06 attendance and shifts (/api/v1)

The Swagger-compatible document is available at `GET /attendance/openapi`
for Company Admin and HR. Other endpoints use the shared JSON envelopes.

| Endpoint | Access and behavior |
| --- | --- |
| GET /shifts | Company Admin and HR; company shift catalog |
| POST /shifts, PUT /shifts/:id | Company Admin; configure a shift |
| POST /shifts/assignments/:employeeId | Company Admin; assign an active shift using shiftId and effectiveFrom |
| GET /shifts/assignments/:employeeId | Company Admin/HR, direct-report Manager, linked Employee; historical snapshots |
| POST /attendance/check-in | Linked active Employee; server timestamp with optional remote and notes |
| POST /attendance/check-out | Linked Employee; closes their original open session using server time |
| GET /attendance | Scoped daily list or history; inclusive from/to, employeeId, page/pageSize |
| GET /attendance/summary | Same scope; from/to required, inclusive window up to 366 days; optional employeeId |
| POST /attendance/corrections | Linked Employee, own date; checkIn, checkOut (instant or null), reason |
| POST /attendance/corrections/employee/:employeeId | Company Admin/HR; propose a correction for a company employee |
| GET /attendance/corrections | Scoped request and decision history; same date/employee filters and pagination |
| POST /attendance/corrections/:id/decision | Company Admin/HR, or Manager of current direct report; decision APPROVED or REJECTED plus reason |

Company is derived from the database identity. Managers read/review only
direct reports, employees read only their linked records, and other roles
are denied. Neither the requester nor the subject can decide a request.
An HR or Admin proposal requires a different authorized reviewer. A
resolved request cannot be decided twice; stale approvals return 409 and
can be rejected before a replacement request is submitted.

Shift settings are all explicit: name, startTime/endTime (HH:mm), timeZone
(IANA), graceMinutes, breakMinutes, allowRemote, active. Equal start and end
are invalid, and break and grace must each be shorter than the scheduled
shift. End earlier than start is overnight; punches before its end time
are anchored to the preceding work date. Checkout follows the open record
even after midnight or the scheduled end. A new assignment cannot be
backdated or use an inactive shift; existing snapshots remain in force.

Late minutes are time after start plus grace; early minutes are time before
scheduled end. Work minutes use actual elapsed time minus the configured
break, floored at zero. Scheduled minutes are nominal wall-clock duration
minus break. These independent inputs are not an overtime entitlement.
An open record at/after shift end is missing checkout; a placeholder with
no effective check-in is missing check-in. An unapproved placeholder never
enters summaries. This API does not infer absences for dates with no records.
Clock timestamps supplied for corrections must include an explicit offset,
cannot be in the future or reversed, and the check-in must match the work
date. An adjustment-created open session is resolved through another
reviewed correction rather than adding an original checkout.

### T13 branch calendar and import staging

- `GET /attendance/calendar/:branchId?from=YYYY-MM-DD&to=YYYY-MM-DD`
  lists the latest configured revision for each date, up to 366 dates.
- `POST /attendance/calendar/:branchId` appends a revision with `date`,
  `kind` (WORKDAY, HOLIDAY, OFF_DAY), and required `reason`.
- `POST /attendance/imports` takes multipart `source` and `file`.
  Use UTF-8 CSV with the exact header `employeeNumber,workDate,checkIn,checkOut`,
  paired ISO timestamps with explicit offsets, no embedded row breaks,
  at most 500 rows and 128 KiB. An invalid file returns 400 or 413; invalid
  rows in a valid file return row numbers and reason codes.
- `GET /attendance/imports` lists paginated batches.
  `GET /attendance/imports/:id` returns staged rows and rejected row codes.

These endpoints are company-scoped and restricted to Company Admin and HR.
The Attendance workspace links to branch configuration and import review
for those roles. Imports resolve employee numbers inside the authenticated
company, check shift work-date alignment and timestamp order, and reject
repeated employee/date rows in a batch and exact punches already staged.
Reconciliation at upload time marks original matches, effective matches,
conflicts or no record. It is advisory, never a write to attendance,
corrections, leave, or payroll.

`GET /attendance/summary` keeps its existing punch-minute totals and adds
`coverage` for the same authorized employees and date range. Coverage counts
employee-days: recorded presence, approved leave, scheduled workdays, branch
holidays/off days, unknown schedules, and unaccounted closed workdays.
Presence and leave evidence are independent of the calendar classification.
A scheduled workday requires an applicable shift, stable active branch
history across that local work date, and an explicit WORKDAY entry. A
transfer/activation date without stable history or an unconfigured date is
unknown, not a non-workday. An expected day with no presence or approved
leave becomes unaccounted after the shift ends. `confirmedAbsences` is null:
there is no approved source/classification workflow for confirmed absence.
The existing company leave holiday calendar remains separate. Payroll and
T11 rate formulas are unchanged.

Worked and scheduled minutes are available for review, but their difference
is not labeled overtime. Agree on the eligible time window, break and rounding
rules, threshold, approval and corrections before creating approved overtime
records. No automatic overtime payment or new payroll rule is implemented.

### Attendance workspace (T07)

Next.js calls the existing scoped endpoints server-side with the session
cookie. The UI supports work-date and employee filters for attendance and
corrections. Branch, department, and attendance-status filters are not exposed
because the T06 attendance endpoint does not implement them. The pending
review queue filters already-authorized correction pages server-side.
HR can read shift configuration and assignment history; only Company Admin
can create, edit, deactivate, or assign shifts. Corrections display original
and requested/approved values separately. The frontend does not infer absences
or calculate attendance or payroll values.

To try punches with the synthetic directory seed, sign in as Company Admin
first, create a shift, and assign it to Riley Demo on a valid effective work
date. The seed itself does not create shifts. Sign in as the Employee for
Riley's punch and correction flow, or as the Manager to review it.

## T08 leave (/api/v1/leave)

All routes require a Bearer session. Scoped reads use the authenticated
company and employee/manager relationship; no body accepts a company ID,
actor, approval stage, or calculated duration. Collections with pagination
use `page` and `pageSize` and return the standard `data/pagination` envelope.
Writes and individual reads use `{data: ...}`. POST returns 201, PUT and GET
return 200. Dates are YYYY-MM-DD inputs and date-valued response fields are
serialized as UTC-midnight ISO strings.

| Method and route | Input and access |
| --- | --- |
| GET /types | Optional `date` (UTC today if omitted); HR/Admin see all types, other supported roles see active types with a policy applicable to their linked active employee. Includes at most the current version for the date. |
| POST /types | HR/Admin; `name, description?, paid, active`. |
| PUT /types/:id | HR/Admin; `name, description?, active`. Paid classification cannot be edited. |
| GET, POST /types/:id/policies | HR/Admin; list versions or append `effectiveFrom, employmentType?, approval, allowCarryForward`. Approval is MANAGER or MANAGER_THEN_HR. Omit employmentType for all active employees. |
| GET /balances/me or /balances/:employeeId | Linked own balance, Manager's direct report, or HR/Admin company employee as applicable. Returns paid types, remaining days, and signed totals by ledger kind. |
| GET /balances/me/ledger or /balances/:employeeId/ledger | Same access, optional `typeId`, paginated immutable entries. |
| POST /balances/:employeeId/ledger | HR/Admin; `typeId, kind, days, reason`. Manual kinds: OPENING, ALLOCATION, ACCRUAL, CARRY_FORWARD, ADJUSTMENT. |
| GET /applications | Scoped history; optional `employeeId, status, from, to`. Date bounds intersect application dates. |
| GET /applications/pending | Manager: direct reports awaiting Manager; HR/Admin: company applications awaiting HR. Supports employee and date filters. |
| GET /applications/:id | Same record scope as ordinary history; includes policy and transition events. |
| POST /applications | Linked active employee applies for self; `typeId, startDate, endDate, reason`. |
| POST /applications/:id/decision | Manager of the direct report at Manager stage; HR/Admin at HR stage. `decision` is APPROVE or REJECT; `reason` required. |
| POST /applications/:id/cancel | Subject for pending requests; HR/Admin for approved requests in their company. `reason` required. |
| GET /holidays | Supported leave roles; optional `from, to`. Non-admin roles see active entries only. |
| POST /holidays, PUT /holidays/:id | HR/Admin; `name, date, description?, active`. |
| GET /handoff/unpaid | HR/Admin, required `from, to`; paginated approved unpaid applications intersecting the dates. Returns ID, employee/type/policy IDs, full interval, chargeable days and frozen exclusions, with no comments or salaries. Consumers must clip dates to a payroll period themselves. Cancelled records are absent. |

Statuses: PENDING_MANAGER, PENDING_HR, APPROVED, REJECTED, CANCELLED.
Applications require a current active direct manager with a usable Manager
account; absence of a reviewer is a conflict, not an automatic approval.
HR/Admin cannot skip the Manager stage, and the same actor cannot review both
stages. Neither the subject nor the submitter may decide a request.

400 covers malformed dates, inactive or ineligible types, invalid ledger
entries and disallowed carry-forward. 403 covers role and self-review
violations; 404 covers missing or out-of-scope records; 409 covers
overlap, invalid transitions, insufficient funds, duplicate opening entries,
and concurrent writes requiring a refresh and retry. Pending requests do not
reserve days. Final approval and approved cancellation commit their respective
ledger changes and history events atomically.

### T15 leave policy, preview and calendar

- Existing policy behavior is unchanged unless HR/Admin explicitly
  enables `allowHalfDay` (paid types only) or `excludeHolidays` on a
  new policy version. Full calendar days are the default. With the
  holiday option enabled, active company holidays and the current
  branch's latest HOLIDAY calendar revisions are excluded once per
  date. Weekends and branch OFF_DAY entries are not newly deducted.
- `GET/POST /types/:id/branch-policies` lets HR/Admin list or append
  assignments of an existing policy version to an active company
  branch. The latest assignment effective on the requested start
  date wins; unassigned branches use the company policy. The pinned
  version is not replaced when a newer company version is created.
- `GET /preview?typeId=...&startDate=...&endDate=...&portion=...`
  shows chargeable days, available paid balance, applicable holidays,
  excluded dates and validation issues. The linked employee's current
  branch is used at preview and submission. `POST /applications`
  rechecks the rules and freezes the selected version, portion, and
  exclusions. Portion is FULL (default), AM, or PM; a half-day requires
  a single date. Opposite half-day slots can coexist; a full-day
  request or same-slot request overlaps an occupied date. Dates
  excluded by the saved policy do not occupy a leave slot.
- `GET /calendar?from=...&to=...` shows own pending/approved leave
  to an Employee, or approved direct-report leave to a Manager, plus
  company and applicable branch holidays. No request reasons,
  leave types, balances, or approval notes are exposed by this view.
- Request API `days` now means chargeable days; `calendarDays`
  gives the unadjusted interval. Ledger balances/adjustments support
  0.5-day increments. Insufficient balance, ineligibility, overlap and
  missing reviewer have distinct API error codes. Approval and
  cancellation use the saved duration; the approval stages and role
  restrictions are unchanged.

Unpaid half-days remain unavailable while payroll snapshots use whole
unpaid days. Existing whole-day unpaid payroll deductions use approved
dates minus frozen holiday exclusions with the same proration formula.
Attendance and report leave totals use saved chargeable days. No
automatic accrual, carry-forward, encashment, or new statutory rule
is introduced.

## Payroll demo (/api/v1/payroll)

All routes are authenticated and company-scoped. Finance can read the
company register and approve a reviewed run, but cannot prepare, review,
adjust, or lock it. HR and Company Admin prepare, review, and lock after
approval; neither can approve. A Finance user cannot approve a run they
prepared, reviewed, or appear in. Managers have no payroll access.
Employees receive only their own locked records and PDFs.

| Route | Inputs and behavior |
| --- | --- |
| GET/POST /structures | HR/Admin; list or create a dated template: name, effectiveFrom, basic, hra, otherEarnings, fixedDeductions, employerContribution. |
| PUT /structures/:id/active | HR/Admin; active boolean. Deactivation prevents new assignments, not use of existing ones. |
| GET/POST /assignments | HR/Admin; list revisions or assign employeeId, structureId, from, optional to. A later assignment closes the previous overlapping range. |
| GET/POST /periods | GET: HR/Admin/Finance totals and history. POST: HR/Admin year, month, basicBasis boolean. |
| GET /periods/:id | HR/Admin/Finance; payroll register, immutable snapshots and workflow events. |
| GET /periods/:id/preview | HR/Admin, draft only; recompute preview without persisting it. |
| POST /periods/:id/generate | HR/Admin; draft to processing. Stores one record per active employee, or rejects the entire run if inputs are invalid. |
| PUT /periods/:id/records/:recordId/adjustment | HR/Admin, processing only; signed amount, reason, optional priorRecordId for a forward correction to this employee's earlier locked period. Replaces the current net adjustment and logs both values. |
| POST /periods/:id/review | HR/Admin; processing to reviewed. |
| POST /periods/:id/approve | Finance only; reviewed to approved. |
| POST /periods/:id/lock | HR/Admin; approved to locked. |
| GET /payslips, /payslips/:id | Employee only; own locked payslips. |
| GET /payslips/:id/pdf | Employee only; same authorization as detail. PDF attachment; not a JSON envelope. |
| GET /periods/:id/bank-preparation.csv | HR/Admin/Finance, reconciled locked runs only. Audited CSV attachment; not a bank-ready payment file. |
| POST /periods/:id/records/:recordId/adjustment-reversal | HR/Admin, processing only; priorRecordId and reason. Stage an exact offset of the same employee's earlier locked manual adjustment. |
| POST /periods/:id/records/:recordId/adjustment-reversal/cancel | HR/Admin, processing only; reason. Remove the staged offset, not the locked original. |

All money inputs and API values are integer INR paise. Date inputs are
YYYY-MM-DD; date fields serialize as UTC midnight. JSON success uses the
normal data envelope. Invalid inputs or missing salary coverage return 400;
unallowed roles return 403, missing and out-of-scope IDs 404, and duplicate
processing, invalid workflow transitions, and concurrent conflicts 409.

### T16 register controls

The bank-preparation CSV columns are `pay_period, employee_number,
beneficiary_name, credit_currency, credit_amount, beneficiary_account_number,
beneficiary_ifsc, payment_reference`. Month is YYYY-MM, currency INR, and
credit amount is an INR decimal. Zero-net rows are omitted; positive
credits reconcile to the locked register net. Account and IFSC are
blank because the system has no verified bank details. Finance must
complete and validate them outside this app before producing a bank-specific
upload. Exports over 5,000 payroll records are rejected, not truncated.
The audit event records actor, row count, and net, not payment credentials.

Register reconciliation checks saved components, period days, and approved
source evidence where available. New runs pin salary assignment dates,
completed attendance dates and correction revisions, and chargeable
unpaid dates. Legacy runs are checked against stored totals, not
reconstructed from current records. Unreconciled runs cannot advance
or be exported. Branch totals use the branch saved at generation; missing
legacy branch snapshots remain unknown. No cost center is inferred.

A non-zero manual adjustment can be offset once in a later processing run,
only when that employee's target row has no existing adjustment. Only
processing runs allow staging or removal, both with an audit reason.
The subsequent run requires unchanged review, Finance approval, and lock.
This does not reverse a payment or an entire run. Reversals cannot be
chained. There are no authoritative named bonus, overtime, arrears, or
loan inputs yet; no calculation policy for them was added.

## T11 reports (/api/v1/reports)

Reports are read-only. Company Admin and HR can access company workforce,
attendance, leave and payroll reports. Finance can access payroll reports
only. Managers and Employees have no company-report endpoints; their
existing direct-report and self-service workflows are unchanged. No payroll
mutation, including Finance approval, is exposed by the report module.

| Route | Content |
| --- | --- |
| GET /dashboard | Headcount and joining metrics, observed presence trend, leave totals, department distribution, and selected locked payroll net. |
| GET /options | Company filter choices; Finance receives period choices only. |
| GET /employees, /distribution, /joinings | Directory report, counts by organizational dimension, and employees joining within the range. |
| GET /attendance-summary, /attendance-daily, /attendance-exceptions | Employee/work-month figures, effective punches, and missing punches or correction counts. |
| GET /leave-utilization, /leave-requests, /leave-departments | Ledger totals, dated request/decision states, and department counts or clipped approved days. |
| GET /payroll-summary, /payroll-register, /payroll-history | Stored period totals, stored salary breakdowns, and period actor/status history. |
| GET /:report/export | Same rows, filters, and authorization as the named report, across pages, up to 5,000 rows. A larger selection returns 409. |

Report reads accept inclusive YYYY-MM-DD `from` and `to` (default UTC
month-to-date; at most 366 days), `branchId`, `departmentId`, `designationId`,
`employeeId` or exact `employeeNumber`, `status=active|inactive`, and
`page/pageSize`. All tenant and employee eligibility predicates derive
from the server identity. `periodId` selects a scoped payroll period in place of
the date range for payroll reports. The dashboard returns payroll net only
when the selected period is locked. Current employee attributes scope
historical reports; payroll register labels and amounts remain snapshots.
Directory and distribution describe the current selection; the date range
does not reconstruct historical headcount.

Tabular responses use `{title, columns, data, pagination}`, retaining the
standard pagination fields. Dates without a time are calendar dates; instants
are UTC. Payroll JSON money stays in integer paise; CSV monetary columns are
INR decimals. CSV quotes embedded line breaks and quotes and prefixes
spreadsheet-formula-like text. The export omits sensitive leave comments,
employee contact data and credentials. Payroll history identifies scoped
workflow actors by work email. Printing covers the visible report page;
PDF export is not implemented.

Observed presence is effective check-in days divided by recorded attendance
days, not a rate against scheduled work. Monthly working days and absences
and dashboard absence rate are null: there is no authoritative work calendar
or absence record. Late/early and missing punches use the attendance module
rules against stored schedule snapshots. Leave requests match overlapping
dates; dashboard/department approved days are clipped to the date range.
Ledger utilization counts all entries posted through the end date, with
restorations offsetting consumption; it does not recalculate entitlement.

## T12 Employee Self-Service and HR Documents

The employee portal links to the existing profile, attendance, leave, and
locked-payslip workflows rather than duplicating their endpoints. The new
routes below are under `/api/v1/self-service` and require the existing JWT.
Employee identity is resolved through the account's linked employee record.
HR and Company Admin operate within their authenticated company. Managers,
Finance, and other roles have no T12 document or phone-request access.

| Route | Access and input |
| --- | --- |
| GET /documents | HR/Admin company listing, or an Employee's own explicitly shared, non-archived documents. Optional employeeId and standard pagination. Returns metadata only. |
| POST /employees/:id/documents | HR/Admin. Multipart file, title, and employeeVisible (true/false). PDF, PNG, or JPEG signature required; 512 KiB maximum. |
| GET /documents/:id/download | Same scope as listing. Attachment only, generic media type, fixed safe filename, no sniffing or caching. Records the authorized access in the audit log before serving bytes. |
| POST /documents/:id/archive | HR/Admin. Required reason, records audit event, retains bytes and removes employee visibility. HR/Admin retain archive access. |
| GET /documents/:id/events | HR/Admin only. Paginated upload, download, and archive history with actor and timestamp. |
| GET /phone-changes | Own requests for Employee, company queue for HR/Admin. Standard pagination, optional status and employeeId. |
| POST /phone-changes | Linked active Employee only. New phone and required reason. One pending request; no direct profile mutation. |
| POST /phone-changes/:id/decision | HR/Admin, not the requester or the subject. APPROVED or REJECTED with reason. Approval atomically updates the phone only if the original value still matches. |

Unsupported files and invalid fields yield 400 (oversized multipart uploads
can yield 413); disallowed roles 403, unavailable scoped records 404, and
duplicate or stale transitions 409. A stale phone request may be rejected
and resubmitted. No account email or credential is changed.

The external task attachment was unavailable. The implemented scope follows
P1.02 controlled document access and P1.06 personal-detail requests. Only
phone changes are supported. Broader fields, employee uploads, document
types/templates, expiry, deletion/retention schedules, policies and
announcements, notifications, and offboarding were not specified for this
implementation and are not included in T12. See T17 below for later additions.
File signature and size checks are
not malware scanning; this prototype is for synthetic documents only.

### T14 HR dashboard cards and drill-down

`GET /api/v1/reports/dashboard` stays restricted to HR and Company Admin,
with the authenticated company as the fixed scope. The same date, branch,
department, designation, and employee filters apply to cards and drill-downs.
Branch and department headcount use current employee assignments, not
historical snapshots.

- Present employee-days count effective check-ins. Late employee-days use
  the effective punches and grace rules. Absent employee-days stay null
  without a confirmed classification source.
- On-leave days count approved leave clipped to the selected inclusive date
  range. Leave and presence can overlap.
- Pending approvals total pending leave requests (either approval stage)
  intersecting the selected dates and pending attendance corrections on
  selected work dates. The two counts have separate drill-downs.
- Holiday alerts cover the current UTC day and the following 29 days,
  independently of the reporting date range. They include active company
  holiday entries and only the latest HOLIDAY revision in each applicable
  branch calendar. Probation and contract alerts are not generated because
  there are no authoritative dates for them.

The scoped daily attendance report supports `attendanceView=PRESENT|LATE`;
attendance exceptions support `attendanceView=PENDING_CORRECTION`.
Leave requests support `leaveView=APPROVED|PENDING` and expose both full
application days and days in the selected range. The same view filters
apply to CSV exports. No payroll permission or calculation changed.

### T17 employee and manager self-service

| Route | Access and input |
| --- | --- |
| `GET /api/v1/self-service/profile-changes` | Own requests for Employee; company queue for HR and Company Admin. Optional `status`, `employeeId` and standard pagination. |
| `POST /api/v1/self-service/profile-changes` | Linked active Employee only. Submit `field: NAME` with `firstName` and `lastName`, or `field: WORK_EMAIL` with `workEmail`. Both require a `reason`. One pending request per field. |
| `POST /api/v1/self-service/profile-changes/:id/decision` | HR or Company Admin in the same company, never the requester or subject. `decision` is `APPROVED` or `REJECTED`; `reason` is required. Unsupported fields are rejected; duplicate and stale transitions return 409. |
| `GET /api/v1/self-service/approval-activity` | Employee only. Most recent 25 own decisions, including first-stage leave approval, with status, timestamp and record reference. Reviewer comments and request reasons are excluded. |

Work-email approval changes the employee profile, never the sign-in account.
The leave policies page uses the existing date-effective catalog and displays
configured company and applicable current-branch holidays for 30 days beginning
on the selected day. The Manager team page uses direct-report attendance and
leave endpoints. Pending queues use the selected date range; attendance correction
lists now accept optional `status`. Leave summaries use calendar days visible to
the manager without revealing leave type or reason. No announcements source,
message delivery, escalation or delegated approval is introduced.

### T18 read-only role coverage

| Route | Role and scope | Response |
| --- | --- | --- |
| `GET /api/v1/access-overview/team` | `Branch Manager` or `Department Manager` with an active linked employee and active current unit. Active direct reports must also belong to that same company and branch or department, respectively. | Paginated names, employee numbers and designations. `page` and `pageSize` are the only accepted filters. |
| `GET /api/v1/access-overview/headcount` | `Director/CEO`, own company | Active and inactive employee counts only. |
| `GET /api/v1/access-overview/audit` | `Auditor`, own company | Counts of employee assignment events and document upload/download/archive events recorded in the preceding 30 days. No employee, actor, document identifiers, reasons or content. |

These routes never accept company or organization scope from the client. A missing
or inactive manager assignment yields 403; a valid empty scope returns an empty
page. The dashboard links to the relevant read-only overview. There is no export,
edit or approval capability on these routes. The original roles retain their
existing endpoints and permissions. Finance alone approves payroll; HR and Company
Admin can lock only after approval. New roles cannot access payroll, HR documents,
or existing reports and exports. No schema change or automatic role granting is
required: provisioning can use the existing company-qualified role and employee
link. `Super Admin`, configurable permissions and cross-tenant authority are not
granted by T18.

### T19 reporting and announcements

- `GET /api/v1/reports/attendance-late` uses the same corrected punches and shift
  grace rules as the dashboard's late count. Daily attendance also includes
  worked minutes net of the scheduled break for complete punches. This is not
  approved overtime. There is no authoritative absence or overtime classification.
- `GET /api/v1/reports/leave-utilization` exposes opening balance, net allocation
  and consumption during the selected UTC posting dates, and closing balance.
  Balances include prior ledger history. Restorations offset consumption, and
  half-days are retained. Branch/department filters use current assignments.
- `GET /api/v1/reports/:id/export/excel` returns the existing CSV with a UTF-8 BOM
  for Excel, not native XLSX. Both CSV versions reuse the same filters, role checks,
  formula protection, and 5,000-row cap. Report pages can be printed or saved as
  PDF using the browser print dialog, one displayed page at a time.
- `GET /api/v1/announcements?page=1` returns 20 company notices per page. Employees
  and Managers see published notices only; HR and Company Admin also see archives.
- `POST /api/v1/announcements` publishes plain text immediately (HR or Company Admin
  only). Required `title` and `body` are capped at 120 and 2,000 characters.
  Notices are company-wide for supported roles; do not include private HR data.
- `POST /api/v1/announcements/:id/archive` archives in the same company (HR or
  Company Admin only). Foreign and missing IDs return 404; repeated archive returns
  409. There is no edit, deletion, delivery tracking, or outbound notification.

## Shared module conventions

Follow the conventions already present in the repository. If none exist, propose and establish these before building multiple modules.

- REST routes grouped by NestJS module and version consistently (e.g. `/api/v1/...`).
- DTOs validated at controller boundary using existing Nest validation setup.
- Authenticated endpoints derive user and tenant context from trusted auth/session data, never from an untrusted body field alone.
- List endpoints support consistent pagination, sorting and filters; enforce scope before pagination/export.
- Use consistent status codes and error response shape; do not leak stack traces or private data.
- Mutation endpoints document authorization, validation, side effects and audit requirements.
- Approval actions should be explicit (approve/reject/cancel), validate state transitions and record actor/time/reason where relevant.
- Export endpoints apply the same authorization as on-screen records and log sensitive exports.
- Frontend DTOs should match API contracts. Avoid duplicating hand-maintained types in multiple locations if generation/shared types are available.
- Keep Swagger/OpenAPI documentation in sync when configured.

Before changing a shared contract, tell the lead agent which consumers must be updated. Avoid breaking changes without coordinated migration.

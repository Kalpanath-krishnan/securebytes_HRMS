# SecureBytes HRMS Requirements — Phase 1 Prototype

Source: SecureBytes / HRMS Development, Product Requirements v1.0, 8-page client PDF. This is a concise working map; consult the source PDF for full wording. IDs below preserve the client's identifiers.

## Product principles
- Modular multi-company HRMS for SMEs; multi-branch operations, configurable workflows, secure employee portal.
- India-first configurable policies; company and branch policies may differ.
- Shared employee master, effective-dated records, role restrictions, approval states, filters/search, audit events.
- Phase 1 core HR; Phase 2 only after Phase 1 implementation/testing/sign-off.
- Statutory formulas, payroll rounding, leave entitlements, and regulatory reports require authorized HR/payroll specialist validation before production.

## Phase 1 — Core HRMS

### P1.01 HR dashboard
Headcount by company/branch/department/status; attendance counts (present, absent, late, on leave); pending approvals; birthdays/anniversaries with privacy settings; probation/contract expiry/holidays; announcements; monthly payroll expense and turnover; filters and permitted drilldowns.
Acceptance: metrics reconcile with source records and respect access scope.

### P1.02 Organization & employee management
Company, branch, department, designation, manager, hierarchy, employment type; unique employee ID; employee/contact/emergency details, joining/status/photo; education, experience, bank/payroll details; controlled document access; transfer/promotion/designation history and effective dates; probation and employment changes; search/filter, validated bulk import, permitted export, profile history.
Acceptance: create/transfer/status changes validate, record history, and appear in authorized views.

### P1.03 Attendance & shifts
Check-in/out; shifts, grace, breaks, late/early, overtime, remote work; daily status; missing punch correction/regularization with approval history; branch calendars and rules; monthly summary/payroll handoff; import logs with duplicate detection, exceptions and reconciliation.
Acceptance: approved corrections update monthly summaries without losing original records.

### P1.04 Leave
Configurable casual/sick/earned/parental/compensatory/unpaid/custom types; accrual/opening balance/carry-forward/encashment/eligibility/holidays/half-day; submit, multi-level approval, reject/cancel/adjust; privacy-aware team calendar and branch/company policy; unpaid leave to payroll; pending reminders.
Acceptance: balances reconcile with approved transactions; overlap/ineligible requests flagged.

### P1.05 Payroll
Configurable salary templates/components; approved attendance/unpaid leave/overtime inputs; advances/loans; effective-dated revisions; draft/verify/approve/lock/correct/reverse; register and bank export; payslips/download/history; cost-center/branch expense reports; manual adjustment reasons. India statutory settings include PF/ESI/PT/TDS/gratuity/bonus/Form 16 only subject to verified applicability.
Acceptance: sample calculations tested; only authorized finance role can approve pay run.
Prototype boundary: use clearly labeled sample/demo calculations until HR/payroll specialists verify formulas, applicability, rounding, and legal compliance.

### P1.06 Employee self-service (ESS)
Own profile, attendance, leave balance/requests, correction requests, payslips; personal-detail change requests; policies, announcements, approval notifications.

### P1.07 Manager self-service (MSS)
Assigned team attendance, pending requests, leave calendar; approve leave/corrections; permitted reports; escalation/delegation within policy.

### P1.08 Roles and granular permissions
Super admin, company admin, HR, finance, CEO/director, branch/department managers, employee, auditor, custom permissions. Scope every request/export/API by tenant/company, branch, record and role; deny by default; separation of duties.

### P1.09 Reports & communication
Employee/headcount/status, attendance/late/overtime/absenteeism, leave balance, payroll register/expenses; filters by company/branch/department/period; authorized CSV/Excel/PDF export; in-app/email notifications for approvals, payroll availability, birthdays/anniversaries, probation/document expiry; preferences, quiet hours and delivery logs; avoid sensitive message content.

### P1.10 Security & operations
Tenant isolation, MFA support, least privilege, secure sessions, encryption in transit/at rest, masked sensitive fields; audit auth/admin changes/approvals/sensitive exports with restricted audit access; backups/restore testing, retention/deletion, monitored errors; responsive accessible UI, validation, pagination, documented authenticated APIs.
Acceptance: cross-tenant denial, unauthorized export, backup recovery and permission regression tested before release.

## Phase 1 sign-off evidence
HR validates attendance/leave and sample payroll; access tests and audit logs pass; data import and backup restore are demonstrated.

## Phase 2 / future exclusions for this sprint
Recruitment, onboarding, performance, tasks/productivity, incentives, expenses/reimbursements, assets, documents/offboarding, mobile app/integrations, advanced lifecycle reports. AI, full LMS, advanced workflow builder, white-label SaaS and expanded integrations are separate roadmap/estimates.

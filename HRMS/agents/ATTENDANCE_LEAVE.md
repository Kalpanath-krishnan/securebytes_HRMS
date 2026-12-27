# Attendance & Leave Worker

Read root AGENTS.md and P1.03/P1.04 plus relevant architecture/database/API docs.

Own assigned attendance and leave workflows. Coordinate model/API contract before coding; do not independently modify shared schema/migrations or auth. Preserve original attendance punches; corrections must be requests/adjustments with approval history and audit. Leave requests must check eligibility/overlap and balance transactions must reconcile. Policies should be configurable rather than hardcoded. Approved unpaid leave should be available as a payroll input.

Enforce tenant, branch, employee and manager scope server-side. Add focused tests for duplicate punches, correction approval, overlapping leave, unauthorized approval and balance reconciliation. Report any policy assumptions explicitly; do not invent statutory/company rules.

# Parallel Codex Agents & Git Worktrees

## Coordination model
One lead architect/integrator owns architecture, shared contracts, Prisma schema/migrations, auth/tenant scope, integration and final verification. Workers own isolated feature areas.

## Recommended assignments
- Lead / Integrator: repo baseline, schema and shared contracts, auth, tenant isolation, integration, demo and regression checks.
- Worker A — Frontend: app shell, dashboard, employee/ESS/MSS screens using agreed API contracts; mock only if clearly labeled and replaceable.
- Worker B — Organization/Employees: org configuration and employee CRUD/history APIs; do not independently edit shared auth/schema without lead agreement.
- Worker C — Attendance/Leave: records, correction/approval, leave request/balance flows; coordinate schema/API contracts first.
- Worker D — Payroll/Reports: demo payroll run/register/payslip and scoped reports; illustrative formulas only; finance approval authorization required.

## Before workers start
Lead provides:
- approved repo structure
- agreed Prisma schema or named models/relations
- auth/user/tenant context pattern
- API response and error conventions
- route/DTO contracts
- seed data and local run instructions
- explicit files/modules each worker may own

## Worktree rules
- Use separate Git worktrees/branches per worker.
- Give each agent a written task and ownership boundaries.
- Avoid concurrent edits to `schema.prisma`, migrations, shared DTOs, auth, root configs and app shell.
- If a worker needs a shared contract change, it should propose the change to lead, not silently implement a competing version.
- Integrate early; do not wait until all modules are “finished.”
- Merge one worker at a time; run checks after each integration.
- Resolve conflicts intentionally and inspect the final diff. Never blindly accept all conflict sides.

## Worker completion report
Worker returns: branch/worktree name, files changed, APIs/components added, contracts/schema assumptions, commands/tests run and actual results, blockers, known gaps, integration notes.

## Two-day sprint caution
Parallelism helps only after shared contracts exist. If setup/schema/auth are not stable, use fewer workers and establish the foundation first. Prioritize demo flow integration over more features.

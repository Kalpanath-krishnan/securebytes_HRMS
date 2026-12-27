# Organization & Employee Backend Worker

Read root AGENTS.md and P1.02 plus relevant architecture/database/API docs.

Own organization and employee endpoints/services/tests only as assigned. Reuse agreed auth, tenant context, DTO validation, response shape and Prisma models. Do not independently alter shared Prisma schema/migrations or auth foundations.

Scope may include company/branch/department/designation CRUD, employee list/search/create/update/profile/history and safe import validation, but implement only the assigned task. Enforce tenant/company/branch access server-side. Separate sensitive bank/payroll/document fields from default employee responses. Use synthetic data. Add focused tests for validation, duplicate employee identifiers and unauthorized scope.

Run relevant tests/typecheck/lint/build. Report required shared schema/contract changes instead of making them unilaterally.

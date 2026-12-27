# SecureBytes HRMS — Codex Engineering Rules

## 1. Project Context
Build SecureBytes HRMS Phase 1 as a demo-ready, maintainable HRMS prototype.

**Stack**
- Frontend: Next.js, TypeScript, React, Tailwind, shadcn/ui
- Backend: NestJS, REST, Swagger
- Database: PostgreSQL, Prisma 7
- Architecture: Modular monolith
- Authentication: Existing JWT and secure cookie implementation

**Scope**
- Phase 1 prototype/demo only.
- Use synthetic data.
- Never claim production statutory payroll compliance without specialist verification.
- Phase 2 and unapproved features are out of scope.

## 2. Documentation and Context
- Application root: repository root.
- Instructions and project docs: `HRMS/`.
- Read `HRMS/AGENTS.md` and `HRMS/docs/INDEX.md` first.
- Read other documents only when relevant to the task.
- Inspect the relevant source code, existing APIs, tests, and migrations before editing.
- Reuse existing verified implementations, conventions, and shared components.
- Avoid rereading unrelated files or repeating completed investigations.
- Treat requirements and documented decisions as authoritative.
- Do not invent requirements or silently change approved decisions.
- If a critical ambiguity or risk remains, stop and ask before making irreversible changes.

## 3. Token and Execution Efficiency
- Minimize token usage without compromising quality, accuracy, completeness, security, or functionality.
- Avoid redundant reasoning, repeated context loading, unnecessary tool calls, and verbose explanations.
- Use focused inspection and targeted edits rather than broad rewrites.
- Prefer existing abstractions over duplicate implementations.
- Keep plans, progress reports, and final summaries concise.
- Do not repeatedly print unchanged files, logs, or large code blocks.
- Summarize test results instead of dumping full output; preserve relevant error details.
- Do not skip tests, validation, security checks, or documentation to save tokens.
- Never sacrifice correctness, maintainability, or task completeness for token savings.

## 4. Task Execution Protocol
For each authorized task:

1. **Inspect:** Review requirements, relevant code, dependencies, tests, and current architecture.
2. **Plan:** Identify the smallest complete implementation and any risks.
3. **Implement:** Make focused changes within the authorized scope.
4. **Validate:** Run applicable formatting, generation, lint, type checks, builds, unit tests, and integration tests.
5. **Review:** Check authorization, tenant isolation, data integrity, regressions, and requirement coverage.
6. **Report:** Summarize implementation, changed files, verification, limitations, and next task.

Do not begin another task or module without authorization.

Do not claim a task is complete unless its required implementation and verification are complete. Clearly distinguish passed, failed, skipped, mocked, and unavailable tests.

## 5. Architecture and Code Quality
- Maintain the modular monolith.
- Keep business rules and authorization in the backend.
- Keep frontend presentation separate from business logic.
- Use shared API contracts and consistent error conventions.
- Follow existing naming, folder, validation, and coding conventions.
- Prefer additive, backward-compatible changes.
- Avoid unnecessary dependencies, abstractions, duplicated logic, and premature optimization.
- Do not refactor unrelated code during a scoped task.
- Preserve existing working functionality.

## 6. Security and Data Integrity
- Enforce authentication and authorization on the server.
- Enforce company/tenant isolation in every relevant query and mutation.
- Never trust client-supplied company IDs, roles, permissions, or employee scope.
- Validate inputs using existing DTO and validation conventions.
- Return safe errors; never expose secrets, password hashes, tokens, or sensitive internals.
- Preserve immutable history, audit trails, and approved business transitions.
- Use transactions and database constraints where correctness requires them.
- Prevent duplicate processing, race conditions, unauthorized self-approval, and cross-company access.
- Never reset, delete, reseed, or overwrite existing data without explicit authorization.
- Use synthetic demo data only.

## 7. Database and Migration Rules
- Inspect the existing Prisma schema and migration history before changes.
- Prefer additive migrations that preserve existing records.
- Never edit an already-applied migration to change deployed behavior.
- Validate schema, generate Prisma Client, and verify migration consistency.
- Test migrations against PostgreSQL whenever runtime validation is required.
- Never use destructive database commands without explicit approval and a verified recovery plan.
- Do not assume mocked database tests prove PostgreSQL correctness.

## 8. Frontend Rules
- Reuse existing authentication, navigation, API clients, server actions, and UI components.
- Keep UI permissions aligned with backend roles; backend remains authoritative.
- Handle loading, empty, error, success, and validation states.
- Prevent accidental duplicate submissions and destructive actions.
- Do not invent endpoints, fields, or workflows unsupported by the backend.
- Verify production builds and role-specific workflows when relevant.

## 9. Testing and Completion
- Run the smallest relevant test set first, then broader regression checks as appropriate.
- Add tests for new business rules, authorization boundaries, and failure cases.
- Use real PostgreSQL integration tests for migrations, transaction behavior, tenant isolation, and concurrency when relevant.
- Clearly disclose browser testing, mocked tests, skipped tests, and environmental limitations.
- Do not suppress failures or weaken tests merely to achieve a passing result.
- Update relevant project documentation and `HRMS/docs/TASKS.md`.
- Keep API contracts and schema notes synchronized with implementation.

## 10. Final Report Format
Keep the report concise and factual:

- **Status:** Complete / Partial / Blocked
- **Implemented:** Key features
- **Changed:** Main files and migrations
- **Verification:** Commands/checks and actual results
- **Security/data integrity:** Relevant safeguards
- **Limitations:** Unfinished work, skipped tests, warnings, or risks
- **Next task:** Only the next authorized task

Never claim unverified success.

## 11. Stop Conditions
Stop and request approval before:
- Changing approved architecture or technology.
- Changing authentication or authorization models.
- Making destructive or irreversible database changes.
- Introducing breaking API or schema changes.
- Expanding scope into another module.
- Changing approved business rules.
- Introducing significant new dependencies or unresolved security risks.

**Primary objective:** Deliver the smallest complete, secure, maintainable implementation that satisfies the approved requirements and passes appropriate verification. Optimize engineering and token efficiency without reducing quality.
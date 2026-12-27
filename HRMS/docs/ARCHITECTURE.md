# Architecture — Prototype Baseline

## Default approach
Use a modular monolith, not microservices:
- `frontend/`: Next.js + TypeScript web app
- `backend/`: NestJS REST API
- PostgreSQL via Prisma
- shared API/type contracts only if the repository already supports a clean shared package; avoid premature package complexity
- Swagger/OpenAPI for API visibility if feasible

## Local setup (T01)
Run commands from `HRMS_securebytes/`, the Git and npm root. Only `frontend/`
and `backend/` are npm workspaces. Use Node 24 LTS. Keep instructions and docs
under `HRMS/`; read `HRMS/AGENTS.md` and `HRMS/docs/INDEX.md` for both apps.
Prisma belongs to the backend. The local demo uses one server-selected company.

1. Check `node --version`, `npm --version`, `git --version` and `docker compose version`.
   Verify both workspace names with `npm pkg get name --workspaces`.
2. Run `cp -n .env.example .env` and set a local user and unique password in
   the ignored root `.env`. Change POSTGRES_PORT if 5432 is busy. Generate
   AUTH_COMPANY_ID with `node -p "crypto.randomUUID()"` and JWT_SECRET with
   `node -p "crypto.randomBytes(32).toString('hex')"`. Keep these values private.
   Run `npm ci`, then `npm run db:generate -w backend`.
3. With Docker running, use `docker compose config --quiet`, then
   `docker compose up -d --wait postgres`. Check `docker compose ps`.
   PostgreSQL listens on 127.0.0.1. `docker compose down` retains the named
   volume. Initialization credentials only apply to an empty volume.
4. Run `npm run db:deploy -w backend` and `npm run db:status -w backend`.
   For a fresh demo only, provide DEMO_PASSWORD (16–256 characters) through
   a hidden shell prompt (`read -rs DEMO_PASSWORD`, then `export DEMO_PASSWORD`).
   Run `NODE_ENV=development npm run demo:create -w backend` once, then
   `unset DEMO_PASSWORD`. This creates a new company, Employee role and
   employee@example.invalid account together. Existing company IDs fail safely.
   For a fresh administrative demo, use
   `NODE_ENV=development DEMO_ROLE='Company Admin' npm run demo:create -w backend`
   instead. Do not change role names to grant access in deployed environments.
5. On macOS run `npm run dev` or separately `npm run dev:frontend` and
   `npm run dev:backend`. Visit http://127.0.0.1:3000/login. The API binds
   to http://127.0.0.1:3001/api/v1. Health is liveness only. Next server
   actions store a 15-minute JWT in an HttpOnly SameSite=Lax cookie (HTTPS
   required in production). Logout revokes the current server session before
   clearing the cookie. Legacy JWTs without a session ID require fresh sign-in.
   No refresh, MFA, throttling or full permission matrix yet.
6. Check with `npm test -w backend`, `npm run typecheck --workspaces`,
   `npm run lint --workspaces` and `npm run build -w frontend`.
   Auth unit/HTTP tests mock Prisma; separate [integration suites](TESTING.md)
   verify real PostgreSQL and Next.js HTTP against disposable data.

## Backend modules
Auth & Access; Tenant/Company; Organization; Employees; Attendance & Shifts; Leave; Payroll (demo calculation); Dashboard; Reports/Exports; Notifications; Audit.

Each module owns its controller/routes, DTO validation, service/business rules, persistence access and tests. Cross-module calls use services or explicit interfaces; avoid circular dependencies.

## Security baseline
- Identify authenticated user and active tenant/company server-side.
- Enforce company/branch/record scope in service/query paths.
- Role/permission checks server-side on every protected route/action.
- Never expose bank/payroll/document fields through generic employee DTOs by default.
- Keep audit history for approvals, corrections and sensitive administrative actions.
- Use synthetic seeded demo data and least-privilege demo accounts.

## Frontend baseline
- Shared app shell, navigation and role-aware page access.
- Reusable table/filter/form/modal/toast/loading/empty/error patterns.
- Client-side UX validation may supplement but never replace backend validation/authorization.
- Use a consistent API client and typed DTOs; avoid ad hoc fetch code per page.

## Prototype quality
Favor complete demo journeys and stable integration over exhaustive edge cases or ornamental UI. Clearly mark unimplemented/illustrative features. No production compliance claims.

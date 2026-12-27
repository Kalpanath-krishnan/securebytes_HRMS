# Frontend Worker Scope

Read root AGENTS.md, docs/REQUIREMENTS.md relevant P1 IDs, docs/ARCHITECTURE.md and docs/API_CONTRACTS.md.

Own only assigned frontend pages/components. Do not edit Prisma schema, backend auth, root config, or shared contracts without lead approval.

Use Next.js + TypeScript conventions already in repo; shared API client/types; role-aware navigation; reusable forms/tables/filters; responsive layout; loading/empty/error/success states. Client guards are UX only; backend authorization remains authoritative. Avoid mock data in connected flows; any demo mock must be explicit and easy to replace.

Verify lint, typecheck and build as available. Report endpoints assumed and any missing backend contract.

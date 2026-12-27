# Phase 1 operational readiness

## Release and recovery

- Apply additive migrations before deploying the matched API and frontend.
  T20 invalidates pre-deployment tokens without database session IDs; users must
  sign in again. Verify migration status, the public liveness endpoint, and an
  authenticated synthetic smoke test. Liveness alone does not check PostgreSQL.
- The disposable recovery drill uses PostgreSQL 16 `pg_dump` (custom format)
  and `pg_restore --exit-on-error --single-transaction` into an empty database.
  It checks restored company data, locked payroll, audit rows, and session
  revocation state. See the [test instructions](./TESTING.md#t20-security-logout-and-backuprestore-integration).
- For an authorized recovery, keep the restored environment off-network until
  the restore and migration checks pass. Rotate the JWT signing secret **before**
  serving restored traffic so tokens revoked after the backup cannot become
  valid again. Keep keys out of dumps. Verify own-record access and cross-tenant
  denial before reopening traffic. Control access to dumps as sensitive data.

## Ownership and unresolved controls

| Area | Before production |
| --- | --- |
| Backups and recovery | Assign an owner and incident contact. Approve RPO/RTO, schedule, encrypted storage, access, retention, and recurring recovery drills. A synthetic logical restore is not proof of production backup readiness. |
| Deployment and secrets | Assign an owner to enforce and verify TLS termination and database transport protections, encryption at rest, secrets rotation, and restricted application/database duties. Local loopback testing does not establish these controls. |
| Audit and monitoring | Assign an audit and incident owner, approve restricted database access, and set up safe alerting and rate limits. Do not forward raw authorization headers, request bodies, document bytes, or SQL diagnostics. The application does not expose the raw operational event table. Existing restricted business histories still contain their workflow evidence. |
| Retention and privacy | Approve retention and deletion for employment data, documents, backups, and audit records. Expired sessions are rejected automatically; storage cleanup has no scheduled owner. Do not define retention periods by implication. |
| Identity and accessibility | MFA requires an approved identity design or provider; none is configured. Automated HTTP checks and source review do not certify keyboard, screen reader, or mobile accessibility. |

`SecurityEvent` covers accepted/rejected credential checks that reach the auth
service, session revocation, company/organization and directory record writes,
authorized report CSV generation and own-payslip PDF downloads. Existing payroll,
attendance, leave, profile-change and document histories continue to record
their workflow actions. Malformed login requests, rejected authorization attempts,
read access outside download flows, direct database administration, and other
configuration changes are not a comprehensive monitored audit trail.

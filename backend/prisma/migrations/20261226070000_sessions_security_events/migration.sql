CREATE TYPE "SecurityAction" AS ENUM (
    'LOGIN_SUCCEEDED', 'LOGIN_REJECTED', 'SESSION_REVOKED', 'ORGANIZATION_CHANGED',
    'EMPLOYEE_CHANGED', 'REPORT_EXPORTED', 'PAYSLIP_DOWNLOADED'
);

CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuthSession_companyId_userId_fkey" FOREIGN KEY ("companyId", "userId")
        REFERENCES "User"("companyId", "id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

CREATE TABLE "SecurityEvent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorId" UUID,
    "action" "SecurityAction" NOT NULL,
    "resource" TEXT,
    "targetId" UUID,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SecurityEvent_companyId_fkey" FOREIGN KEY ("companyId")
        REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "SecurityEvent_companyId_actorId_fkey" FOREIGN KEY ("companyId", "actorId")
        REFERENCES "User"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "SecurityEvent_companyId_occurredAt_idx" ON "SecurityEvent"("companyId", "occurredAt");

CREATE FUNCTION "prevent_security_event_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Security events are append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "SecurityEvent_append_only"
    BEFORE UPDATE OR DELETE ON "SecurityEvent" FOR EACH ROW EXECUTE FUNCTION "prevent_security_event_mutation"();

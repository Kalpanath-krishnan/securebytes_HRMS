-- CreateEnum
CREATE TYPE "ProfileChangeField" AS ENUM ('NAME', 'WORK_EMAIL');

-- CreateTable
CREATE TABLE "ProfileChangeRequest" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "field" "ProfileChangeField" NOT NULL,
    "previous" JSONB NOT NULL,
    "proposed" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "PhoneChangeStatus" NOT NULL DEFAULT 'PENDING',
    "pendingKey" BOOLEAN DEFAULT true,
    "requestedBy" UUID NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionReason" TEXT,

    CONSTRAINT "ProfileChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProfileChangeRequest_companyId_status_requestedAt_idx" ON "ProfileChangeRequest"("companyId", "status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileChangeRequest_companyId_employeeId_field_pendingKey_key" ON "ProfileChangeRequest"("companyId", "employeeId", "field", "pendingKey");

-- AddForeignKey
ALTER TABLE "ProfileChangeRequest" ADD CONSTRAINT "ProfileChangeRequest_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "ProfileChangeRequest" ADD CONSTRAINT "ProfileChangeRequest_valid_review"
    CHECK (
      ("status" = 'PENDING' AND "pendingKey" IS TRUE AND "decidedBy" IS NULL AND "decidedAt" IS NULL AND "decisionReason" IS NULL)
      OR ("status" <> 'PENDING' AND "pendingKey" IS NULL AND "decidedBy" IS NOT NULL
          AND "decidedBy" <> "requestedBy" AND "decidedAt" IS NOT NULL AND "decisionReason" IS NOT NULL)
    );

ALTER TABLE "ProfileChangeRequest" ADD CONSTRAINT "ProfileChangeRequest_snapshot_shape"
    CHECK (jsonb_typeof("previous") = 'object' AND jsonb_typeof("proposed") = 'object'
      AND (
        ("field" = 'NAME' AND jsonb_typeof("proposed"->'firstName') IS NOT DISTINCT FROM 'string'
          AND jsonb_typeof("proposed"->'lastName') IS NOT DISTINCT FROM 'string')
        OR ("field" = 'WORK_EMAIL' AND jsonb_typeof("proposed"->'workEmail') IS NOT DISTINCT FROM 'string')
      ));

CREATE TRIGGER "ProfileChangeRequest_submission_immutable"
    BEFORE DELETE OR UPDATE OF "companyId", "employeeId", "field", "previous", "proposed", "reason", "requestedBy", "requestedAt"
    ON "ProfileChangeRequest" FOR EACH ROW EXECUTE FUNCTION "protect_self_service_history"();

CREATE TRIGGER "ProfileChangeRequest_decided_immutable"
    BEFORE UPDATE ON "ProfileChangeRequest"
    FOR EACH ROW WHEN (OLD."status" <> 'PENDING') EXECUTE FUNCTION "protect_self_service_history"();

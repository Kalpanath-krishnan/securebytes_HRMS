CREATE TYPE "EmployeeDocumentAction" AS ENUM ('UPLOADED', 'DOWNLOADED', 'ARCHIVED');
CREATE TYPE "PhoneChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "EmployeeDocument" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "employeeVisible" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMPTZ(3),
    CONSTRAINT "EmployeeDocument_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EmployeeDocument_valid_content" CHECK (
        "size" BETWEEN 1 AND 524288 AND "size" = octet_length("content")
        AND "mediaType" IN ('application/pdf', 'image/png', 'image/jpeg')
    )
);

CREATE TABLE "EmployeeDocumentEvent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" "EmployeeDocumentAction" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmployeeDocumentEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PhoneChangeRequest" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "previousPhone" TEXT,
    "requestedPhone" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "PhoneChangeStatus" NOT NULL DEFAULT 'PENDING',
    "pendingKey" BOOLEAN DEFAULT true,
    "requestedBy" UUID NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionReason" TEXT,
    CONSTRAINT "PhoneChangeRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PhoneChangeRequest_decision_state" CHECK (
        ("status" = 'PENDING' AND "pendingKey" IS TRUE AND "decidedBy" IS NULL
            AND "decidedAt" IS NULL AND "decisionReason" IS NULL)
        OR ("status" <> 'PENDING' AND "pendingKey" IS NULL AND "decidedBy" IS NOT NULL
            AND "decidedBy" <> "requestedBy" AND "decidedAt" IS NOT NULL AND "decisionReason" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "EmployeeDocument_companyId_id_key" ON "EmployeeDocument"("companyId", "id");
CREATE INDEX "EmployeeDocument_companyId_employeeId_createdAt_idx" ON "EmployeeDocument"("companyId", "employeeId", "createdAt");
CREATE INDEX "EmployeeDocumentEvent_companyId_documentId_createdAt_idx" ON "EmployeeDocumentEvent"("companyId", "documentId", "createdAt");
CREATE UNIQUE INDEX "PhoneChangeRequest_companyId_employeeId_pendingKey_key" ON "PhoneChangeRequest"("companyId", "employeeId", "pendingKey");
CREATE INDEX "PhoneChangeRequest_companyId_status_requestedAt_idx" ON "PhoneChangeRequest"("companyId", "status", "requestedAt");

ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_companyId_employeeId_fkey"
    FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "EmployeeDocumentEvent" ADD CONSTRAINT "EmployeeDocumentEvent_companyId_documentId_fkey"
    FOREIGN KEY ("companyId", "documentId") REFERENCES "EmployeeDocument"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "PhoneChangeRequest" ADD CONSTRAINT "PhoneChangeRequest_companyId_employeeId_fkey"
    FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION "protect_self_service_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Self-service history is immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "EmployeeDocumentEvent_append_only"
BEFORE UPDATE OR DELETE ON "EmployeeDocumentEvent"
FOR EACH ROW EXECUTE FUNCTION "protect_self_service_history"();

CREATE TRIGGER "PhoneChangeRequest_decided_immutable"
BEFORE UPDATE OR DELETE ON "PhoneChangeRequest"
FOR EACH ROW WHEN (OLD."status" <> 'PENDING') EXECUTE FUNCTION "protect_self_service_history"();

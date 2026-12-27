-- CreateEnum
CREATE TYPE "LeaveApproval" AS ENUM ('MANAGER', 'MANAGER_THEN_HR');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveLedgerKind" AS ENUM ('OPENING', 'ALLOCATION', 'ACCRUAL', 'CARRY_FORWARD', 'ADJUSTMENT', 'CONSUMPTION', 'RESTORATION');

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "paid" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeavePolicy" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "employmentType" TEXT,
    "approval" "LeaveApproval" NOT NULL,
    "allowCarryForward" BOOLEAN NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeavePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "submittedBy" UUID NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING_MANAGER',

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveEvent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "fromStatus" "LeaveStatus",
    "toStatus" "LeaveStatus" NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveLedger" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "requestId" UUID,
    "kind" "LeaveLedgerKind" NOT NULL,
    "days" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holiday" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_companyId_id_key" ON "LeaveType"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_companyId_name_key" ON "LeaveType"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "LeavePolicy_companyId_typeId_effectiveFrom_key" ON "LeavePolicy"("companyId", "typeId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "LeavePolicy_companyId_typeId_id_key" ON "LeavePolicy"("companyId", "typeId", "id");

-- CreateIndex
CREATE INDEX "LeaveRequest_companyId_employeeId_startDate_endDate_idx" ON "LeaveRequest"("companyId", "employeeId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "LeaveRequest_companyId_status_submittedAt_idx" ON "LeaveRequest"("companyId", "status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_companyId_id_key" ON "LeaveRequest"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_companyId_employeeId_typeId_id_key" ON "LeaveRequest"("companyId", "employeeId", "typeId", "id");

-- CreateIndex
CREATE INDEX "LeaveEvent_companyId_requestId_createdAt_idx" ON "LeaveEvent"("companyId", "requestId", "createdAt");

-- CreateIndex
CREATE INDEX "LeaveLedger_companyId_employeeId_typeId_idx" ON "LeaveLedger"("companyId", "employeeId", "typeId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveLedger_companyId_requestId_kind_key" ON "LeaveLedger"("companyId", "requestId", "kind");

-- CreateIndex
CREATE INDEX "Holiday_companyId_date_idx" ON "Holiday"("companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_companyId_id_key" ON "Holiday"("companyId", "id");

-- AddForeignKey
ALTER TABLE "LeaveType" ADD CONSTRAINT "LeaveType_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeavePolicy" ADD CONSTRAINT "LeavePolicy_companyId_typeId_fkey" FOREIGN KEY ("companyId", "typeId") REFERENCES "LeaveType"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_companyId_typeId_policyId_fkey" FOREIGN KEY ("companyId", "typeId", "policyId") REFERENCES "LeavePolicy"("companyId", "typeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveEvent" ADD CONSTRAINT "LeaveEvent_companyId_requestId_fkey" FOREIGN KEY ("companyId", "requestId") REFERENCES "LeaveRequest"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_companyId_typeId_fkey" FOREIGN KEY ("companyId", "typeId") REFERENCES "LeaveType"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_companyId_employeeId_typeId_requestId_fkey" FOREIGN KEY ("companyId", "employeeId", "typeId", "requestId") REFERENCES "LeaveRequest"("companyId", "employeeId", "typeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_duration_matches_dates"
    CHECK ("endDate" >= "startDate" AND "days" = "endDate" - "startDate" + 1);

ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_entry_shape" CHECK (
    (("kind" = 'CONSUMPTION' AND "days" < 0) OR ("kind" = 'RESTORATION' AND "days" > 0))
      AND "requestId" IS NOT NULL
    OR "requestId" IS NULL AND ("kind" = 'ADJUSTMENT' AND "days" <> 0
      OR "kind" IN ('OPENING', 'ALLOCATION', 'ACCRUAL', 'CARRY_FORWARD') AND "days" > 0)
);

CREATE FUNCTION "protect_leave_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Leave history is append-only' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "LeaveLedger_append_only" BEFORE UPDATE OR DELETE ON "LeaveLedger"
FOR EACH ROW EXECUTE FUNCTION "protect_leave_history"();

CREATE TRIGGER "LeaveEvent_append_only" BEFORE UPDATE OR DELETE ON "LeaveEvent"
FOR EACH ROW EXECUTE FUNCTION "protect_leave_history"();

CREATE TRIGGER "LeavePolicy_append_only" BEFORE UPDATE OR DELETE ON "LeavePolicy"
FOR EACH ROW EXECUTE FUNCTION "protect_leave_history"();

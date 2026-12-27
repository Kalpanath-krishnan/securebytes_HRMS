-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('SELF_SERVICE', 'CORRECTION');

-- CreateEnum
CREATE TYPE "CorrectionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Shift" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "graceMinutes" INTEGER NOT NULL,
    "breakMinutes" INTEGER NOT NULL,
    "allowRemote" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftAssignment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "schedule" JSONB NOT NULL,
    "assignedBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceRecord" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "originalIn" TIMESTAMPTZ(3),
    "originalOut" TIMESTAMPTZ(3),
    "openKey" BOOLEAN,
    "schedule" JSONB NOT NULL,
    "source" "AttendanceSource" NOT NULL,
    "remote" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,

    CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceCorrection" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "requestedBy" UUID NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "originalIn" TIMESTAMPTZ(3),
    "originalOut" TIMESTAMPTZ(3),
    "baselineIn" TIMESTAMPTZ(3),
    "baselineOut" TIMESTAMPTZ(3),
    "requestedIn" TIMESTAMPTZ(3) NOT NULL,
    "requestedOut" TIMESTAMPTZ(3),
    "status" "CorrectionStatus" NOT NULL DEFAULT 'PENDING',
    "pendingKey" BOOLEAN DEFAULT true,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "approvedRevision" INTEGER,
    "decisionReason" TEXT,

    CONSTRAINT "AttendanceCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shift_companyId_id_key" ON "Shift"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftAssignment_companyId_employeeId_effectiveFrom_key" ON "ShiftAssignment"("companyId", "employeeId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "AttendanceRecord_companyId_date_id_idx" ON "AttendanceRecord"("companyId", "date", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRecord_companyId_id_key" ON "AttendanceRecord"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRecord_companyId_employeeId_date_key" ON "AttendanceRecord"("companyId", "employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRecord_companyId_employeeId_openKey_key" ON "AttendanceRecord"("companyId", "employeeId", "openKey");

-- CreateIndex
CREATE INDEX "AttendanceCorrection_companyId_recordId_status_decidedAt_idx" ON "AttendanceCorrection"("companyId", "recordId", "status", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceCorrection_companyId_recordId_pendingKey_key" ON "AttendanceCorrection"("companyId", "recordId", "pendingKey");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceCorrection_companyId_recordId_approvedRevision_key" ON "AttendanceCorrection"("companyId", "recordId", "approvedRevision");

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ShiftAssignment" ADD CONSTRAINT "ShiftAssignment_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ShiftAssignment" ADD CONSTRAINT "ShiftAssignment_companyId_shiftId_fkey" FOREIGN KEY ("companyId", "shiftId") REFERENCES "Shift"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_companyId_recordId_fkey" FOREIGN KEY ("companyId", "recordId") REFERENCES "AttendanceRecord"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_punch_order"
    CHECK ("originalOut" IS NULL OR ("originalIn" IS NOT NULL AND "originalOut" >= "originalIn"));

CREATE FUNCTION "protect_original_attendance_punches"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF (OLD."originalIn" IS NOT NULL AND NEW."originalIn" IS DISTINCT FROM OLD."originalIn")
        OR (OLD."originalOut" IS NOT NULL AND NEW."originalOut" IS DISTINCT FROM OLD."originalOut") THEN
        RAISE EXCEPTION 'Existing attendance punches are immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "AttendanceRecord_original_punches_immutable"
BEFORE UPDATE OF "originalIn", "originalOut" ON "AttendanceRecord"
FOR EACH ROW EXECUTE FUNCTION "protect_original_attendance_punches"();

ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_punch_order"
    CHECK ("requestedOut" IS NULL OR "requestedOut" >= "requestedIn");

ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_decision_integrity"
    CHECK (
      ("status" = 'PENDING' AND "pendingKey" IS TRUE AND "decidedBy" IS NULL AND "decidedAt" IS NULL AND "approvedRevision" IS NULL)
      OR ("status" = 'REJECTED' AND "pendingKey" IS NULL AND "decidedBy" IS NOT NULL AND "decidedAt" IS NOT NULL AND "approvedRevision" IS NULL)
      OR ("status" = 'APPROVED' AND "pendingKey" IS NULL AND "decidedBy" IS NOT NULL AND "decidedAt" IS NOT NULL AND "approvedRevision" IS NOT NULL)
    );

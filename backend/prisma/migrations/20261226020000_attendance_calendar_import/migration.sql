-- CreateEnum
CREATE TYPE "BranchWorkDateKind" AS ENUM ('WORKDAY', 'HOLIDAY', 'OFF_DAY');

-- CreateEnum
CREATE TYPE "AttendanceImportResult" AS ENUM ('MATCHED_ORIGINAL', 'MATCHED_EFFECTIVE', 'CONFLICT', 'NO_RECORD');

-- CreateTable
CREATE TABLE "BranchWorkDate" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "BranchWorkDateKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BranchWorkDate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceImportBatch" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowCount" INTEGER NOT NULL,
    "rejected" JSONB NOT NULL,

    CONSTRAINT "AttendanceImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceImportRow" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "employeeNumber" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "checkIn" TIMESTAMPTZ(3) NOT NULL,
    "checkOut" TIMESTAMPTZ(3) NOT NULL,
    "result" "AttendanceImportResult" NOT NULL,

    CONSTRAINT "AttendanceImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BranchWorkDate_companyId_date_branchId_idx" ON "BranchWorkDate"("companyId", "date", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "BranchWorkDate_companyId_branchId_date_revision_key" ON "BranchWorkDate"("companyId", "branchId", "date", "revision");

-- CreateIndex
CREATE INDEX "AttendanceImportBatch_companyId_createdAt_idx" ON "AttendanceImportBatch"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceImportBatch_companyId_id_key" ON "AttendanceImportBatch"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceImportRow_companyId_batchId_rowNumber_key" ON "AttendanceImportRow"("companyId", "batchId", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceImportRow_companyId_employeeId_workDate_checkIn_c_key" ON "AttendanceImportRow"("companyId", "employeeId", "workDate", "checkIn", "checkOut");

-- AddForeignKey
ALTER TABLE "BranchWorkDate" ADD CONSTRAINT "BranchWorkDate_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId") REFERENCES "Branch"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceImportBatch" ADD CONSTRAINT "AttendanceImportBatch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceImportRow" ADD CONSTRAINT "AttendanceImportRow_companyId_batchId_fkey" FOREIGN KEY ("companyId", "batchId") REFERENCES "AttendanceImportBatch"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceImportRow" ADD CONSTRAINT "AttendanceImportRow_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "BranchWorkDate" ADD CONSTRAINT "BranchWorkDate_positive_revision"
    CHECK ("revision" > 0);
ALTER TABLE "AttendanceImportBatch" ADD CONSTRAINT "AttendanceImportBatch_valid_count"
    CHECK ("rowCount" BETWEEN 1 AND 500 AND jsonb_typeof("rejected") = 'array');
ALTER TABLE "AttendanceImportRow" ADD CONSTRAINT "AttendanceImportRow_valid_interval"
    CHECK ("rowNumber" >= 2 AND "checkOut" > "checkIn");

CREATE FUNCTION "protect_attendance_foundation_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Calendar revisions and staged import evidence are append-only' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "BranchWorkDate_immutable"
BEFORE UPDATE OR DELETE ON "BranchWorkDate"
FOR EACH ROW EXECUTE FUNCTION "protect_attendance_foundation_history"();

CREATE TRIGGER "AttendanceImportBatch_immutable"
BEFORE UPDATE OR DELETE ON "AttendanceImportBatch"
FOR EACH ROW EXECUTE FUNCTION "protect_attendance_foundation_history"();

CREATE TRIGGER "AttendanceImportRow_immutable"
BEFORE UPDATE OR DELETE ON "AttendanceImportRow"
FOR EACH ROW EXECUTE FUNCTION "protect_attendance_foundation_history"();

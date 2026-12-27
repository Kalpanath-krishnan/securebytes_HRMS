-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'PROCESSING', 'REVIEWED', 'APPROVED', 'LOCKED');

-- CreateTable
CREATE TABLE "SalaryStructure" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "basic" INTEGER NOT NULL,
    "hra" INTEGER NOT NULL,
    "otherEarnings" INTEGER NOT NULL,
    "fixedDeductions" INTEGER NOT NULL,
    "employerContribution" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SalaryStructure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAssignment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "structureId" UUID NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE,
    "assignedBy" UUID NOT NULL,

    CONSTRAINT "SalaryAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollPeriod" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "basicBasis" BOOLEAN NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "createdBy" UUID NOT NULL,
    "reviewedBy" UUID,
    "approvedBy" UUID,
    "lockedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRecord" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeSnapshot" JSONB NOT NULL,
    "salarySnapshot" JSONB NOT NULL,
    "workingDays" INTEGER NOT NULL,
    "paidDays" INTEGER NOT NULL,
    "unpaidDays" INTEGER NOT NULL,
    "presentDays" INTEGER NOT NULL,
    "gross" INTEGER NOT NULL,
    "unpaidDeduction" INTEGER NOT NULL,
    "fixedDeductions" INTEGER NOT NULL,
    "adjustment" INTEGER NOT NULL DEFAULT 0,
    "net" INTEGER NOT NULL,
    "calculationStatus" TEXT NOT NULL DEFAULT 'CALCULATED',

    CONSTRAINT "PayrollRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollEvent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalaryStructure_companyId_id_key" ON "SalaryStructure"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryStructure_companyId_name_effectiveFrom_key" ON "SalaryStructure"("companyId", "name", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryAssignment_companyId_employeeId_from_key" ON "SalaryAssignment"("companyId", "employeeId", "from");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_companyId_id_key" ON "PayrollPeriod"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_companyId_year_month_key" ON "PayrollPeriod"("companyId", "year", "month");

-- CreateIndex
CREATE INDEX "PayrollRecord_companyId_employeeId_idx" ON "PayrollRecord"("companyId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRecord_companyId_periodId_employeeId_key" ON "PayrollRecord"("companyId", "periodId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollEvent_companyId_periodId_createdAt_idx" ON "PayrollEvent"("companyId", "periodId", "createdAt");

-- AddForeignKey
ALTER TABLE "SalaryStructure" ADD CONSTRAINT "SalaryStructure_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SalaryAssignment" ADD CONSTRAINT "SalaryAssignment_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SalaryAssignment" ADD CONSTRAINT "SalaryAssignment_companyId_structureId_fkey" FOREIGN KEY ("companyId", "structureId") REFERENCES "SalaryStructure"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PayrollRecord" ADD CONSTRAINT "PayrollRecord_companyId_periodId_fkey" FOREIGN KEY ("companyId", "periodId") REFERENCES "PayrollPeriod"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PayrollRecord" ADD CONSTRAINT "PayrollRecord_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PayrollEvent" ADD CONSTRAINT "PayrollEvent_companyId_periodId_fkey" FOREIGN KEY ("companyId", "periodId") REFERENCES "PayrollPeriod"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SalaryAssignment" ADD CONSTRAINT "SalaryAssignment_valid_range"
  CHECK ("to" IS NULL OR "to" >= "from");
ALTER TABLE "PayrollRecord" ADD CONSTRAINT "PayrollRecord_balance"
  CHECK ("workingDays" > 0 AND "paidDays" + "unpaidDays" = "workingDays"
    AND "presentDays" BETWEEN 0 AND "workingDays" AND "unpaidDays" BETWEEN 0 AND "workingDays"
    AND "net" >= 0 AND "net" = "gross" - "fixedDeductions" - "unpaidDeduction" + "adjustment");

CREATE FUNCTION "protect_payroll_history"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Payroll history is immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "PayrollPeriod_locked_immutable" BEFORE UPDATE OR DELETE ON "PayrollPeriod"
FOR EACH ROW WHEN (OLD."status" = 'LOCKED') EXECUTE FUNCTION "protect_payroll_history"();

CREATE TRIGGER "PayrollEvent_append_only" BEFORE UPDATE OR DELETE ON "PayrollEvent"
FOR EACH ROW EXECUTE FUNCTION "protect_payroll_history"();

CREATE FUNCTION "protect_locked_payroll_record"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  period_state "PayrollStatus";
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT "status" INTO period_state FROM "PayrollPeriod"
      WHERE "companyId" = OLD."companyId" AND "id" = OLD."periodId" FOR SHARE;
    IF period_state = 'LOCKED' THEN
      RAISE EXCEPTION 'Locked payroll records are immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT "status" INTO period_state FROM "PayrollPeriod"
      WHERE "companyId" = NEW."companyId" AND "id" = NEW."periodId" FOR SHARE;
    IF period_state = 'LOCKED' THEN
      RAISE EXCEPTION 'Locked payroll records are immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER "PayrollRecord_locked_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "PayrollRecord"
FOR EACH ROW EXECUTE FUNCTION "protect_locked_payroll_record"();

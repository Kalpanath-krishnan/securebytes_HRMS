-- AlterTable
ALTER TABLE "PayrollRecord" ADD COLUMN     "inputSnapshot" JSONB,
ADD COLUMN     "reversesRecordId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRecord_companyId_employeeId_id_key" ON "PayrollRecord"("companyId", "employeeId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRecord_companyId_reversesRecordId_key" ON "PayrollRecord"("companyId", "reversesRecordId");

-- AddForeignKey
ALTER TABLE "PayrollRecord" ADD CONSTRAINT "PayrollRecord_companyId_employeeId_reversesRecordId_fkey" FOREIGN KEY ("companyId", "employeeId", "reversesRecordId") REFERENCES "PayrollRecord"("companyId", "employeeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TRIGGER "PayrollRecord_input_snapshot_immutable"
    BEFORE UPDATE OF "inputSnapshot" ON "PayrollRecord"
    FOR EACH ROW EXECUTE FUNCTION "protect_payroll_history"();

CREATE FUNCTION "require_valid_adjustment_reversal"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."reversesRecordId" IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM "PayrollRecord" prior
        JOIN "PayrollPeriod" prior_period
          ON prior_period."companyId" = prior."companyId" AND prior_period."id" = prior."periodId"
        JOIN "PayrollPeriod" current_period
          ON current_period."companyId" = NEW."companyId" AND current_period."id" = NEW."periodId"
        WHERE prior."companyId" = NEW."companyId" AND prior."employeeId" = NEW."employeeId"
          AND prior."id" = NEW."reversesRecordId" AND prior."reversesRecordId" IS NULL
          AND prior_period."status" = 'LOCKED' AND prior_period."endDate" < current_period."startDate"
          AND prior."adjustment" <> 0 AND NEW."adjustment" = -prior."adjustment"
    ) THEN
        RAISE EXCEPTION 'An adjustment reversal must offset an earlier locked manual adjustment' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "PayrollRecord_valid_adjustment_reversal"
    BEFORE INSERT OR UPDATE OF "reversesRecordId", "adjustment" ON "PayrollRecord"
    FOR EACH ROW EXECUTE FUNCTION "require_valid_adjustment_reversal"();

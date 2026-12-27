-- CreateEnum
CREATE TYPE "LeavePortion" AS ENUM ('FULL', 'AM', 'PM');

-- AlterTable
ALTER TABLE "LeaveLedger" ADD COLUMN     "halfDayOffset" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LeavePolicy" ADD COLUMN     "allowHalfDay" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "excludeHolidays" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "excludedDates" DATE[] DEFAULT ARRAY[]::DATE[],
ADD COLUMN     "portion" "LeavePortion" NOT NULL DEFAULT 'FULL';

-- CreateTable
CREATE TABLE "BranchLeavePolicyAssignment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BranchLeavePolicyAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BranchLeavePolicyAssignment_companyId_branchId_typeId_effec_key" ON "BranchLeavePolicyAssignment"("companyId", "branchId", "typeId", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "BranchLeavePolicyAssignment" ADD CONSTRAINT "BranchLeavePolicyAssignment_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId") REFERENCES "Branch"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BranchLeavePolicyAssignment" ADD CONSTRAINT "BranchLeavePolicyAssignment_companyId_typeId_policyId_fkey" FOREIGN KEY ("companyId", "typeId", "policyId") REFERENCES "LeavePolicy"("companyId", "typeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Keep historical integer values and their existing sign/duration constraints.
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_half_day_offset"
    CHECK ("halfDayOffset" = 0 OR ("days" > 0 AND "halfDayOffset" = -1)
        OR ("days" < 0 AND "halfDayOffset" = 1));

ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_portion_snapshot"
    CHECK (("portion" = 'FULL' OR ("paid" AND "startDate" = "endDate"))
        AND "excludedDates" IS NOT NULL
        AND array_position("excludedDates", NULL) IS NULL
        AND cardinality("excludedDates") < "days"
        AND "startDate" <= ALL ("excludedDates") AND "endDate" >= ALL ("excludedDates"));

CREATE TRIGGER "LeaveRequest_duration_snapshot_immutable"
    BEFORE UPDATE OF "startDate", "endDate", "days", "portion", "excludedDates", "policyId", "paid"
    ON "LeaveRequest" FOR EACH ROW EXECUTE FUNCTION "protect_leave_history"();

CREATE TRIGGER "BranchLeavePolicyAssignment_append_only"
    BEFORE UPDATE OR DELETE ON "BranchLeavePolicyAssignment"
    FOR EACH ROW EXECUTE FUNCTION "protect_leave_history"();

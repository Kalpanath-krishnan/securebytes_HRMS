CREATE TABLE "Designation" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Designation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Branch" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Department" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employee"
    ADD COLUMN "firstName" TEXT,
    ADD COLUMN "lastName" TEXT,
    ADD COLUMN "workEmail" TEXT,
    ADD COLUMN "phone" TEXT,
    ADD COLUMN "employmentType" TEXT,
    ADD COLUMN "joiningDate" DATE,
    ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "designationId" UUID,
    ADD COLUMN "managerId" UUID;

CREATE TABLE "EmployeeAssignmentHistory" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "previous" JSONB,
    "current" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmployeeAssignmentHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Designation_companyId_id_key" ON "Designation"("companyId", "id");
CREATE INDEX "Employee_companyId_designationId_idx" ON "Employee"("companyId", "designationId");
CREATE INDEX "Employee_companyId_managerId_idx" ON "Employee"("companyId", "managerId");
CREATE INDEX "EmployeeAssignmentHistory_companyId_employeeId_createdAt_idx" ON "EmployeeAssignmentHistory"("companyId", "employeeId", "createdAt");

ALTER TABLE "Designation" ADD CONSTRAINT "Designation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_companyId_designationId_fkey" FOREIGN KEY ("companyId", "designationId") REFERENCES "Designation"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_companyId_managerId_fkey" FOREIGN KEY ("companyId", "managerId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "EmployeeAssignmentHistory" ADD CONSTRAINT "EmployeeAssignmentHistory_companyId_employeeId_fkey" FOREIGN KEY ("companyId", "employeeId") REFERENCES "Employee"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

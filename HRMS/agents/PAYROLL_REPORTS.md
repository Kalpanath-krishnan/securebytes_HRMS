# Payroll & Reports Worker

Read root AGENTS.md and P1.05/P1.09 plus relevant architecture/database/API docs.

Implement only assigned payroll demo/report scope. Use approved attendance/leave inputs and configured sample salary components. Make calculations transparent and testable; label all unverified statutory/tax calculations as illustrative/demo. Do not claim PF/ESI/PT/TDS/gratuity/bonus/Form 16 compliance. Finance approval, payroll lock/correction and sensitive payslip/register access must be enforced server-side. Manual adjustments require a reason and audit event.

Reports and exports must enforce the same tenant/company/branch/role filters as on-screen views and avoid leaking sensitive data. Add reconciliation tests against agreed sample values and unauthorized access tests. Do not independently alter shared schema/contracts; propose needed changes to lead.

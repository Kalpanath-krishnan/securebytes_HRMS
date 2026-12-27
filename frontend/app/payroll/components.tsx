import type { PayrollLine } from '../../../shared/api-contracts';
import { money } from './data';

export function Breakdown({ row }: { row: PayrollLine }) {
  const salary = row.salarySnapshot;
  return <>
    <p>{row.employeeSnapshot.department ?? 'No department'} · {row.employeeSnapshot.designation ?? 'No designation'}</p>
    {salary.effectiveFrom && <p>{salary.name} · Assignment from {salary.effectiveFrom}
      {salary.effectiveTo && ' through ' + salary.effectiveTo}
      {salary.templateEffectiveFrom && ' · Template dated ' + salary.templateEffectiveFrom}</p>}
    <dl className="profile-fields">
      <div><dt>Working days (calendar basis)</dt><dd>{row.workingDays}</dd></div>
      <div><dt>Completed attendance days</dt><dd>{row.presentDays}</dd></div>
      <div><dt>Paid / unpaid days</dt><dd>{row.paidDays} / {row.unpaidDays}</dd></div>
      <div><dt>Calculation</dt><dd>{row.calculationStatus === 'CALCULATED' ? 'Calculated' : row.calculationStatus}</dd></div>
    </dl>
    <dl className="profile-fields">
      <div><dt>Basic salary</dt><dd>{money(salary.basic)}</dd></div>
      <div><dt>House rent allowance</dt><dd>{money(salary.hra)}</dd></div>
      <div><dt>Other earnings</dt><dd>{money(salary.otherEarnings)}</dd></div>
      <div><dt>Gross salary</dt><dd>{money(row.gross)}</dd></div>
      <div><dt>Fixed deductions</dt><dd>{money(row.fixedDeductions)}</dd></div>
      <div><dt>Unpaid leave deduction</dt><dd>{money(row.unpaidDeduction)}</dd></div>
      <div><dt>Net adjustment</dt><dd>{money(row.adjustment)}</dd></div>
      <div><dt>Employer contribution (not deducted)</dt><dd>{money(salary.employerContribution)}</dd></div>
      <div><dt>Net salary</dt><dd><strong>{money(row.net)}</strong></dd></div>
    </dl>
  </>;
}

import Link from 'next/link';
import { AttendanceForm } from '../attendance/form';
import { createPeriod } from './actions';
import { canPrepare, money, monthLabel, ownPayslips, payrollUser, periods, statusLabel } from './data';

export default async function PayrollPage() {
  const user = await payrollUser();
  if (user.role.name === 'Employee') {
    const history = await ownPayslips();
    return <><h1>My payslips</h1>
      {!history.length && <p>No locked payslips are available yet.</p>}
      <ul className="record-list">{history.map(row => <li key={row.id}>
        <Link href={'/payroll/payslips/' + row.id}>{monthLabel(row.period)}</Link><span>{money(row.net)} net</span>
      </li>)}</ul></>;
  }
  const rows = await periods();
  const latest = rows[0];
  const now = new Date();
  return <>
    <h1>Payroll periods</h1>
    {latest && <><h2>{monthLabel(latest)} overview</h2><dl className="profile-fields">
      <div><dt>Status</dt><dd>{statusLabel[latest.status]}</dd></div>
      <div><dt>Employees processed</dt><dd>{latest.count}</dd></div>
      <div><dt>Gross</dt><dd>{money(latest.gross)}</dd></div>
      <div><dt>Total employee deductions</dt><dd>{money(latest.deductions)}</dd></div>
      <div><dt>Net payroll</dt><dd>{money(latest.net)}</dd></div>
    </dl></>}
    {!rows.length && <p>No payroll periods have been created.</p>}
    {rows.length > 0 && <div className="report-table" role="region" aria-label="Payroll periods table" tabIndex={0}><table>
      <thead><tr><th scope="col">Period</th><th scope="col">Employees</th><th scope="col">Net payroll</th><th scope="col">Status</th></tr></thead>
      <tbody>{rows.map(period => <tr key={period.id}>
        <td><Link href={'/payroll/periods/' + period.id}>{monthLabel(period)}</Link></td>
        <td>{period.count}</td><td className="workspace-mono">{money(period.net)}</td>
        <td><span className="workspace-status" data-status={period.status}>{statusLabel[period.status]}</span></td>
      </tr>)}</tbody>
    </table></div>}
    {canPrepare(user.role.name) && <section><h2>Create payroll period</h2>
      <AttendanceForm action={createPeriod} label="Create period" once>
        <label>Month<input name="month" type="number" min={1} max={12} defaultValue={now.getUTCMonth() + 1} required/></label>
        <label>Year<input name="year" type="number" min={2000} max={9998} defaultValue={now.getUTCFullYear()} required/></label>
        <label>Unpaid leave deduction basis<select name="basis"><option value="gross">Gross salary</option>
          <option value="basic">Basic salary</option></select></label>
      </AttendanceForm>
    </section>}
  </>;
}

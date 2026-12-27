import { notFound } from 'next/navigation';
import { EmployeeOptions } from '../../attendance/components';
import { scopedEmployees } from '../../attendance/data';
import { AttendanceForm } from '../../attendance/form';
import { activate, assign, createStructure } from '../actions';
import { assignments, canPrepare, money, payrollUser, structures } from '../data';

const components = { basic: 'Basic salary', hra: 'House rent allowance', otherEarnings: 'Other earnings',
  fixedDeductions: 'Fixed deductions', employerContribution: 'Employer contribution' };

export default async function SalaryPage() {
  if (!canPrepare((await payrollUser()).role.name)) notFound();
  const [templates, history, employees] = await Promise.all([structures(), assignments(), scopedEmployees()]);
  return <>
    <h1>Salary setup</h1>
    {!templates.length && <p>No salary templates yet.</p>}
    <ul className="record-list">{templates.map(template => <li key={template.id}>
      <div><strong>{template.name}</strong><p>{money(template.gross)} gross · From {template.effectiveFrom.slice(0, 10)}
        {' · '}{template.active ? 'Active' : 'Inactive'}</p></div>
      <AttendanceForm action={activate.bind(null, template.id, !template.active)}
        label={template.active ? 'Deactivate' : 'Activate'}
        confirmation={template.active ? 'Deactivate this template for future assignments? Existing assignments remain valid.' : undefined}/>
    </li>)}</ul>
    <section><h2>Create salary template</h2>
      <AttendanceForm action={createStructure} label="Create template" once>
        <label>Template name<input name="name" required maxLength={120}/></label>
        <label>Effective from<input type="date" name="effectiveFrom" required/></label>
        {Object.entries(components).map(([field, title]) => <label key={field}>{title} (INR)
          <input type="number" name={field} min={0} max={5000000} step="0.01" defaultValue={0} required/>
        </label>)}
      </AttendanceForm>
    </section>
    <section><h2>Assign or revise salary</h2>
      <p>A later assignment closes an overlapping previous assignment. For this demo, one salary assignment must cover the full payroll month.</p>
      {templates.some(template => template.active) && employees.some(employee => employee.active) ?
        <AttendanceForm action={assign} label="Save assignment">
          <label>Employee<select name="employeeId" defaultValue="" required>
            <option value="" disabled>Select employee</option><EmployeeOptions people={employees.filter(employee => employee.active)}/>
          </select></label>
          <label>Salary template<select name="structureId" defaultValue="" required>
            <option value="" disabled>Select active template</option>
            {templates.filter(template => template.active).map(template =>
              <option key={template.id} value={template.id}>{template.name} · {template.effectiveFrom.slice(0, 10)}</option>)}
          </select></label>
          <label>Effective from<input type="date" name="from" required/></label>
          <label>Effective to (optional)<input type="date" name="to"/></label>
        </AttendanceForm> : <p>Create an active template and ensure an active employee exists.</p>}
      <h3>Revision history</h3>
      {!history.length && <p>No salary assignments yet.</p>}
      <ul className="record-list">{history.map(row => <li key={row.id}>
        <strong>{row.employee.name} · {row.employee.employeeNumber}</strong>
        <span>{row.structure.name} · {row.from.slice(0, 10)} – {row.to?.slice(0, 10) ?? 'Open'}
          {' · '}Template dated {row.structure.effectiveFrom.slice(0, 10)}</span>
        <span>Basic {money(row.structure.basic)} · HRA {money(row.structure.hra)}
          {' · '}Other {money(row.structure.otherEarnings)} · Fixed deductions {money(row.structure.fixedDeductions)}</span>
      </li>)}</ul>
    </section>
  </>;
}

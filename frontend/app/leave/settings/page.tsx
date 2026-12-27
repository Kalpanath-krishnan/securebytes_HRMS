import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AttendanceForm } from '../../attendance/form';
import { StatusField } from '../../directory/forms';
import { organizationItems } from '../../directory/data';
import { appendPolicy, assignBranchPolicy, configuration } from '../actions';
import { branchPolicies, holidays, isAdmin, leaveUser, policies, types } from '../data';
import { today } from '../rules';

export default async function LeaveSettings({ searchParams }: { searchParams: Promise<{ type?: string; holiday?: string }> }) {
  if (!isAdmin((await leaveUser()).role.name)) notFound();
  const [params, catalog, calendar] = await Promise.all([searchParams, types(), holidays()]);
  const selected = catalog.find(row => row.id === params.type);
  const holiday = calendar.find(row => row.id === params.holiday);
  if ((params.type && !selected) || (params.holiday && !holiday)) notFound();
  const [versions, branches, assignments] = selected
    ? await Promise.all([policies(selected.id), organizationItems('branches'), branchPolicies(selected.id)])
    : [[], [], []];
  return <>
    <h1>Leave settings</h1>
    <h2>Leave types and policies</h2>
    {!catalog.length && <p>No leave types configured.</p>}
    <ul className="record-list">{catalog.map(row => <li key={row.id}>
      <strong>{row.name}</strong><span>{row.paid ? 'Paid' : 'Unpaid'} · {row.active ? 'Active' : 'Inactive'}</span>
      <Link href={'/leave/settings?type=' + row.id}>Edit type and view versions</Link>
    </li>)}</ul>
    <section>
      <h2>{selected ? 'Edit ' + selected.name : 'Create leave type'}</h2>
      <AttendanceForm key={selected?.id ?? 'new-type'} action={configuration.bind(null, 'types', selected?.id ?? null)}
        label={selected ? 'Save leave type' : 'Create leave type'} once={!selected}>
        <label>Name<input name="name" required maxLength={120} defaultValue={selected?.name}/></label>
        <label>Description<textarea name="description" maxLength={500} defaultValue={selected?.description ?? ''}/></label>
        {!selected && <label>Classification<select name="paid" required defaultValue="">
          <option value="" disabled>Select classification</option><option value="true">Paid</option><option value="false">Unpaid</option>
        </select></label>}
        <StatusField active={selected?.active}/>
      </AttendanceForm>
      {selected && <Link href="/leave/settings">Back to create leave type</Link>}
    </section>
    {selected && <section><h2>Effective-dated policy versions</h2>
      {!versions.length && <p>No policy yet. This type cannot receive an application until an applicable policy is added.</p>}
      <ul className="record-list">{versions.map(row => <li key={row.id}>
        <strong>From {row.effectiveFrom.slice(0, 10)}</strong>
        <span>{row.approval === 'MANAGER' ? 'Manager only' : 'Manager → HR / Company Admin'}</span>
        <span>{row.employmentType ?? 'All active employees'} · {row.allowCarryForward ? 'Carry-forward allowed' : 'No carry-forward'}
          {' · '}{row.allowHalfDay ? 'Paid half-days enabled' : 'Full days only'}
          {' · '}{row.excludeHolidays ? 'Exclude configured holidays' : 'Count holidays'}</span>
      </li>)}</ul>
      <AttendanceForm key={selected.id} action={appendPolicy.bind(null, selected.id)} label="Add policy version">
        <label>Effective from<input name="effectiveFrom" type="date" defaultValue={today()} required/></label>
        <label>Approval workflow<select name="approval" defaultValue="" required>
          <option value="" disabled>Select workflow</option><option value="MANAGER">Manager only</option>
          <option value="MANAGER_THEN_HR">Manager → HR / Company Admin</option>
        </select></label>
        <label>Exact employment type (optional)<input name="employmentType" maxLength={80}/></label>
        <label className="choice"><input type="checkbox" name="allowCarryForward"/>Allow manual carry-forward</label>
        {selected.paid && <label className="choice"><input type="checkbox" name="allowHalfDay"/>Allow paid half-days</label>}
        <label className="choice"><input type="checkbox" name="excludeHolidays"/>Exclude configured holidays</label>
        <p>New versions do not change existing requests. After the first version, choose today or later and a date after the latest version.</p>
      </AttendanceForm>
      <h3>Branch policy assignments</h3>
      <p>A branch assignment pins a version; unassigned branches use the company policy effective at the leave start date.</p>
      {!assignments.length && <p>No branches assigned.</p>}
      <ul className="record-list">{assignments.map(row => <li key={row.id}><strong>{row.branch.name}</strong>
        <span>From {row.effectiveFrom.slice(0, 10)} · Policy dated {row.policy.effectiveFrom.slice(0, 10)}</span></li>)}</ul>
      {versions.length > 0 && branches.some(branch => branch.active) &&
        <AttendanceForm key={selected.id + '-branch'} action={assignBranchPolicy.bind(null, selected.id)} label="Assign branch policy">
          <label>Branch<select name="branchId" required defaultValue="">
            <option value="" disabled>Select branch</option>
            {branches.filter(branch => branch.active).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select></label>
          <label>Policy version<select name="policyId" required defaultValue="">
            <option value="" disabled>Select policy version</option>
            {versions.map(row => <option key={row.id} value={row.id}>{row.effectiveFrom.slice(0, 10)}</option>)}
          </select></label>
          <label>Effective from<input name="effectiveFrom" type="date" defaultValue={today()} min={today()} required/></label>
        </AttendanceForm>}
    </section>}
    <section id="company-holidays"><h2>Company holidays</h2>
      <p>Calendar entries subtract days only for policy versions that explicitly exclude holidays.</p>
      {!calendar.length && <p>No holidays configured.</p>}
      <ul className="record-list">{calendar.map(row => <li key={row.id}>
        <strong>{row.name}</strong><span>{row.date.slice(0, 10)} · {row.active ? 'Active' : 'Inactive'}</span>
        <Link href={'/leave/settings?holiday=' + row.id}>Edit holiday</Link>
      </li>)}</ul>
      <h3>{holiday ? 'Edit ' + holiday.name : 'Create holiday'}</h3>
      <AttendanceForm key={holiday?.id ?? 'new-holiday'} action={configuration.bind(null, 'holidays', holiday?.id ?? null)}
        label={holiday ? 'Save holiday' : 'Create holiday'} once={!holiday}>
        <label>Name<input name="name" required maxLength={120} defaultValue={holiday?.name}/></label>
        <label>Date<input name="date" type="date" required defaultValue={holiday?.date.slice(0, 10)}/></label>
        <label>Description<textarea name="description" maxLength={500} defaultValue={holiday?.description ?? ''}/></label>
        <StatusField active={holiday?.active}/>
      </AttendanceForm>
      {holiday && <Link href="/leave/settings">Back to create holiday</Link>}
    </section>
  </>;
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { identity } from '../../../api';
import { saveEmployee } from '../../actions';
import { assignments, canManage, employeeProfile, managerOptions } from '../../data';
import { SaveForm, StatusField } from '../../forms';

export default async function ProfilePage({ params, searchParams }:
  { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  const { edit } = await searchParams;
  const user = await identity();
  const manage = canManage(user.role.name);
  const create = id === 'new';
  if ((create || edit) && !manage) notFound();
  const profile = create ? undefined : await employeeProfile(id);
  const options = manage ? await assignments() : undefined;

  if (!create && !edit && profile) {
    let manager = profile.managerId;
    if (manage && manager) manager = (await employeeProfile(manager)).name;
    const fields = {
      'Employee number': profile.employeeNumber, 'Work email': profile.workEmail, Phone: profile.phone,
      'Employment type': profile.employmentType, 'Joining date': profile.joiningDate,
      Status: profile.active ? 'Active' : 'Inactive',
      Branch: options?.branches.find(row => row.id === profile.branchId)?.name ?? (profile.branchId ? 'Assigned' : null),
      Department: options?.departments.find(row => row.id === profile.departmentId)?.name ?? (profile.departmentId ? 'Assigned' : null),
      Designation: options?.designations.find(row => row.id === profile.designationId)?.name ?? (profile.designationId ? 'Assigned' : null),
      Manager: manage ? manager : (manager ? 'Assigned' : null),
    };
    const { Status: status, 'Employee number': employeeNumber, ...details } = fields;
    const summary = ['Designation', 'Department', 'Manager', 'Joining date', 'Employment type'] as const;
    return <><div className="directory-heading page-heading"><div><h1>{profile.name}</h1>
      <span className="workspace-status workspace-mono">{employeeNumber}</span>{' '}
      <span className={`workspace-status ${profile.active ? 'is-positive' : ''}`}>{status}</span></div>
      {manage && <nav aria-label="Employee actions">
        <Link className="workspace-button" href={'/directory/employees/' + profile.id + '?edit=1'}>Edit employee</Link>
        <Link href={'/self-service/documents?employee=' + profile.id}>Manage documents</Link>
      </nav>}
      {user.role.name === 'Employee' && <Link href="/self-service/phone-changes">Request phone change</Link>}</div>
      <section className="workspace-panel profile-summary" aria-label="Employment overview">
        <span aria-hidden="true" className="workspace-avatar">{profile.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}</span>
        <dl className="profile-fields">{summary.map(key => <div key={key}><dt>{key}</dt><dd>{details[key] ?? 'Not set'}</dd></div>)}</dl>
      </section>
      <section className="workspace-panel"><h2>Contact &amp; branch</h2>
        <dl className="profile-fields">{(['Work email', 'Phone', 'Branch'] as const).map(key =>
          <div key={key}><dt>{key}</dt><dd>{details[key] ?? 'Not set'}</dd></div>)}</dl>
      </section></>;
  }
  if (!options) notFound();
  const managers = (await managerOptions()).filter(item => item.id !== profile?.id);
  return <>
    <h1>{create ? 'Create employee' : 'Edit employee'}</h1>
    <SaveForm action={saveEmployee.bind(null, profile?.id ?? null)} wasActive={profile?.active}
      employee submit={create ? 'Create employee' : 'Save changes'}>
      <label>Employee number<input name="employeeNumber" defaultValue={profile?.employeeNumber} maxLength={40} required/></label>
      <label>First name<input name="firstName" defaultValue={profile?.firstName ?? ''} maxLength={100} required/></label>
      <label>Last name<input name="lastName" defaultValue={profile?.lastName ?? ''} maxLength={100} required/></label>
      <label>Work email<input name="workEmail" type="email" defaultValue={profile?.workEmail ?? ''} maxLength={254} required/></label>
      <label>Phone<input name="phone" type="tel" defaultValue={profile?.phone ?? ''} maxLength={30}/></label>
      <label>Employment type<input name="employmentType" defaultValue={profile?.employmentType ?? ''} maxLength={80} required/></label>
      <label>Joining date<input name="joiningDate" type="date" defaultValue={profile?.joiningDate ?? ''} required/></label>
      {([
        ['branchId', 'Branch', options.branches], ['departmentId', 'Department', options.departments],
        ['designationId', 'Designation', options.designations],
      ] as const).map(([key, label, items]) => {
        const value = profile?.[key] ?? '';
        const available = items.filter(item => item.active);
        return <label key={key}>{label}<select name={key} defaultValue={value}>
          <option value="">Unassigned</option>
          {value && !available.some(item => item.id === value) &&
            <option value={value}>Inactive assignment — change or clear</option>}
          {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>;
      })}
      <label>Manager<select name="managerId" defaultValue={profile?.managerId ?? ''}>
        <option value="">Unassigned</option>
        {profile?.managerId && !managers.some(item => item.id === profile.managerId) &&
          <option value={profile.managerId}>Inactive manager — change or clear</option>}
        {managers.map(item => <option key={item.id} value={item.id}>{item.name} ({item.employeeNumber})</option>)}
      </select></label>
      <StatusField active={profile?.active}/>
    </SaveForm>
    <Link href={profile ? '/directory/employees/' + profile.id : '/directory'}>Cancel</Link>
  </>;
}

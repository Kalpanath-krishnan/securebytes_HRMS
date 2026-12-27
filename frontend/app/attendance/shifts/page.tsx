import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusField } from '../../directory/forms';
import { assignShift, saveShift } from '../actions';
import { EmployeeOptions, Schedule } from '../components';
import { adminOrHr, attendanceUser, scopedEmployees, shiftAssignments, shifts } from '../data';
import { AttendanceForm } from '../form';

export default async function ShiftsPage({ searchParams }:
  { searchParams: Promise<{ edit?: string; employee?: string }> }) {
  const user = await attendanceUser();
  if (!adminOrHr(user.role.name)) notFound();
  const manage = user.role.name === 'Company Admin';
  const params = await searchParams;
  const [items, people] = await Promise.all([shifts(), scopedEmployees()]);
  const edit = params.edit && manage ? items.find(item => item.id === params.edit) : undefined;
  const selected = people.find(person => person.id === params.employee);
  if ((params.edit && !edit) || (params.employee && !selected)) notFound();
  const history = selected ? await shiftAssignments(selected.id) : [];
  return <>
    <h1>Shifts</h1>
    {!manage && <p>Company Admins can change shifts and assignments. You can view schedules and assignment history.</p>}
    {!items.length && <p>No shifts configured.</p>}
    {items.map(item => <details key={item.id} className="attendance-detail">
      <summary><strong>{item.name}</strong><span>{item.active ? 'Active' : 'Inactive'}</span></summary>
      <p><Schedule schedule={item}/></p>
      {manage && <Link href={'/attendance/shifts?edit=' + item.id}>Edit shift</Link>}
    </details>)}
    {manage && <section>
      <h2>{edit ? 'Edit shift' : 'Create shift'}</h2>
      <AttendanceForm key={edit?.id ?? 'new'} action={saveShift.bind(null, edit?.id ?? null)}
        label={edit ? 'Save shift' : 'Create shift'} deactivate={edit?.active} once={!edit}>
        <label>Shift name<input name="name" defaultValue={edit?.name} maxLength={120} required/></label>
        <label>Start time<input type="time" name="startTime" defaultValue={edit?.startTime} required/></label>
        <label>End time<input type="time" name="endTime" defaultValue={edit?.endTime} required/></label>
        <label>IANA timezone<input name="timeZone" defaultValue={edit?.timeZone} placeholder="Asia/Kolkata" maxLength={70} required/></label>
        <label>Grace minutes<input type="number" name="graceMinutes" min={0} max={1439} required defaultValue={edit?.graceMinutes}/></label>
        <label>Break minutes<input type="number" name="breakMinutes" min={0} max={1439} required defaultValue={edit?.breakMinutes}/></label>
        <label className="choice"><input type="checkbox" name="allowRemote" defaultChecked={edit?.allowRemote}/>Allow remote attendance</label>
        <StatusField active={edit?.active}/>
        <p className="attendance-help">An end time earlier than the start time is overnight. Existing assignments retain their saved schedule.</p>
      </AttendanceForm>
      {edit && <Link href="/attendance/shifts">Back to create shift</Link>}
    </section>}
    <section>
      <h2>Employee shift assignments</h2>
      <form action="/attendance/shifts" className="directory-filters">
        <label>Employee<select name="employee" defaultValue={selected?.id ?? ''} required>
          <option value="" disabled>Select an employee</option><EmployeeOptions people={people}/>
        </select></label>
        <button type="submit">View assignments</button>
      </form>
      {selected && <>
        <h3>{selected.name}</h3>
        {history.length === 0 ? <p>No assignments yet.</p> :
          <ul className="record-list">{history.map(row => <li key={row.id}>
            <strong>From {row.effectiveFrom.slice(0, 10)}</strong><Schedule schedule={row.schedule}/>
          </li>)}</ul>}
        {manage && selected.active && items.some(item => item.active) &&
          <AttendanceForm key={selected.id} action={assignShift.bind(null, selected.id)} label="Assign shift">
            <label>Active shift<select name="shiftId" defaultValue="" required>
              <option value="" disabled>Select a shift</option>
              {items.filter(item => item.active).map(item => <option key={item.id} value={item.id}>
                {item.name} · {item.startTime}–{item.endTime} · {item.timeZone}
              </option>)}
            </select></label>
            <label>Effective work date<input type="date" name="effectiveFrom" required/></label>
          </AttendanceForm>}
      </>}
    </section>
  </>;
}

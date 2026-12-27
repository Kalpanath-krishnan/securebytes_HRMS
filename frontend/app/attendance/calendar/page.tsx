import Link from 'next/link';
import { notFound } from 'next/navigation';
import { organizationItems, uuid } from '../../directory/data';
import { configureDate } from '../admin-actions';
import { calendarAdmin, workDates } from '../admin-data';
import { range } from '../data';
import { AttendanceForm } from '../form';

export default async function CalendarPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await calendarAdmin();
  const params = await searchParams;
  const branch = typeof params.branch === 'string' && uuid.test(params.branch) ? params.branch : '';
  const branches = await organizationItems('branches');
  if (branch && !branches.some(row => row.id === branch)) notFound();
  const today = new Date().toISOString().slice(0, 10);
  const dates = range(params, today);
  const rows = branch && !dates.invalid ? await workDates(branch, new URLSearchParams({ from: dates.from, to: dates.to })) : [];
  return <>
    <h1>Branch calendar</h1>
    <p>Configure explicit workdays, holidays and off days. Unconfigured dates remain unknown; this does not change leave or payroll rules.</p>
    <form action="/attendance/calendar" className="directory-filters">
      <label>Branch<select name="branch" defaultValue={branch} required>
        <option value="" disabled>Choose a branch</option>{branches.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <label>From<input name="from" type="date" defaultValue={dates.from} required/></label>
      <label>To<input name="to" type="date" defaultValue={dates.to} required/></label>
      <button>View dates</button><Link href="/attendance/calendar">Clear</Link>
    </form>
    {dates.invalid && <p role="alert">Choose an ordered date range of up to 366 days.</p>}
    {!branches.length && <p>No branches are available.</p>}
    {branch && !dates.invalid && <>
      <h2>Configured dates</h2>
      {!rows.length && <p>No dates have been configured in this range.</p>}
      <ul className="record-list">{rows.map(row => <li key={row.date}>
        <strong>{row.date}</strong><span>{row.kind.replaceAll('_', ' ')} · Revision {row.revision}</span><span>{row.reason}</span>
      </li>)}</ul>
      <section><h2>Add or revise a date</h2>
        <AttendanceForm key={branch} action={configureDate.bind(null, branch)} label="Save date" resetOnSuccess>
          <label>Work date<input name="date" type="date" defaultValue={dates.from} required/></label>
          <label>Kind<select name="kind" required>
            <option value="WORKDAY">Workday</option><option value="HOLIDAY">Holiday</option><option value="OFF_DAY">Off day</option>
          </select></label>
          <label>Reason<textarea name="reason" required maxLength={250}/></label>
        </AttendanceForm>
      </section>
    </>}
  </>;
}

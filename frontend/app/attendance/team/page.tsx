import Link from 'next/link';
import { notFound } from 'next/navigation';
import { applications, leaveCalendar } from '../../leave/data';
import { attendanceSummary, attendanceUser, corrections, range } from '../data';

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  if ((await attendanceUser()).role.name !== 'Manager') notFound();
  const input = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const { from, to, invalid, query } = range({ from: input.from ?? today.slice(0, 7) + '-01', to: input.to ?? today }, today);
  const summary = invalid ? null : await Promise.all([
    attendanceSummary(query), leaveCalendar(query),
    applications(new URLSearchParams({ from, to, pageSize: '1' }), true),
    corrections(new URLSearchParams({ from, to, pageSize: '1', status: 'PENDING' })),
  ]);

  return <>
    <h1>My team</h1>
    <p>Current direct reports only. Attendance and leave are counted within the selected dates.</p>
    <form action="/attendance/team" className="directory-filters">
      <label>From<input type="date" name="from" defaultValue={from} required/></label>
      <label>To<input type="date" name="to" defaultValue={to} min={from} required/></label>
      <button type="submit">Apply dates</button><Link href="/attendance/team">Clear</Link>
    </form>
    {!summary ? <p role="alert">Choose ordered dates within 366 days.</p> : <>
      <section><h2>Team attendance and leave</h2>
        <dl className="profile-fields">
          <div><dt>Recorded presence days</dt><dd>{summary[0].coverage.recordedPresenceDays}</dd></div>
          <div><dt>Late arrivals</dt><dd>{summary[0].late}</dd></div>
          <div><dt>Unaccounted workdays (not confirmed absence)</dt><dd>{summary[0].coverage.unaccountedWorkdays}</dd></div>
          <div><dt>Approved leave days</dt><dd>{summary[1].entries.reduce((total, row) => total + row.days, 0)}</dd></div>
        </dl>
        <nav aria-label="Team records">
          <Link href={'/attendance?' + query}>Team attendance records</Link>
          <Link href={'/leave/calendar?' + query}>Team leave calendar</Link>
        </nav>
      </section>
      <section><h2>Pending review</h2>
        <ul className="record-list">
          <li><Link href={'/leave?' + new URLSearchParams({ queue: '1', from, to })}>Leave awaiting Manager review</Link>
            <strong>{summary[2].pagination.totalItems}</strong></li>
          <li><Link href={'/attendance/corrections?' + new URLSearchParams({ status: 'pending', from, to })}>Pending attendance corrections</Link>
            <strong>{summary[3].pagination.totalItems}</strong></li>
        </ul>
      </section>
    </>}
  </>;
}

import Link from 'next/link';
import { employeeProfile } from '../directory/data';
import { AttendanceForm } from './form';
import { punch } from './actions';
import { CorrectionForm, EmployeeOptions, Pages, Schedule } from './components';
import { adminOrHr, attendanceSummary, attendanceUser, dayInZone, openSession,
  range, records, scopedEmployees, shiftAssignments, stamp, statuses } from './data';

export default async function AttendancePage({ searchParams }:
  { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await attendanceUser();
  const role = user.role.name;
  const own = role === 'Employee';
  const [profile, people] = await Promise.all([
    own ? employeeProfile('me') : undefined, own ? [] : scopedEmployees(),
  ]);
  const [assigned, open] = await Promise.all([
    profile ? shiftAssignments(profile.id) : [], own ? openSession() : undefined,
  ]);
  const now = new Date();
  const current = assigned.find(row => row.effectiveFrom.slice(0, 10) <= dayInZone(now, row.schedule.timeZone));
  const zone = open?.schedule.timeZone ?? current?.schedule.timeZone ?? 'UTC';
  const defaultDate = dayInZone(now, zone);
  const filters = range(await searchParams, defaultDate);
  const [list, summary] = filters.invalid ? [undefined, undefined] : await Promise.all([
    records(new URLSearchParams({ ...Object.fromEntries(filters.query), page: filters.page })),
    attendanceSummary(filters.query),
  ]);
  const canClockOut = open?.source === 'SELF_SERVICE' && open.originalIn === open.checkIn && !open.originalOut;
  const latestCheckout = own ? list?.data.find(item => item.date === defaultDate && item.originalOut) : undefined;
  return <>
    <div className="directory-heading"><h1>{own ? 'My attendance' : role === 'Manager' ? 'Team attendance' : 'Attendance'}</h1>
      <Link href="/attendance/corrections">{own ? 'My corrections' : 'Correction queue'}</Link></div>
    {own && <section aria-labelledby="session-heading">
      <h2 id="session-heading">Clock in and out</h2>
      {current ? <p><Schedule schedule={current.schedule}/></p> : <p>No current shift assignment is available.</p>}
      {open ? <>
        <p role="status">Open session for {open.date} · {stamp(open.checkIn, open.schedule.timeZone)}</p>
        {canClockOut ? <AttendanceForm key={open.id} action={punch.bind(null, 'check-out')}
          label="Check out" confirmation="Record checkout now?" once/>
          : <p>This session needs a reviewed correction to close.</p>}
      </> : profile?.active && current ?
        <AttendanceForm key="check-in" action={punch.bind(null, 'check-in')} label="Check in" once>
          {current.schedule.allowRemote && <label className="choice"><input type="checkbox" name="remote"/> Working remotely</label>}
          <label>Notes (optional)<input name="notes" maxLength={500}/></label>
        </AttendanceForm> : null}
      {!open && latestCheckout && <p role="status">Server checkout recorded at {stamp(latestCheckout.originalOut, latestCheckout.schedule.timeZone)}.</p>}
      <p>Check-in and checkout times are recorded by the server.</p>
    </section>}
    <form action="/attendance" className="directory-filters">
      <label>From work date<input type="date" name="from" defaultValue={filters.from} required/></label>
      <label>To work date<input type="date" name="to" defaultValue={filters.to} required/></label>
      {!own && <label>Employee<select name="employeeId" defaultValue={filters.employeeId}>
        <option value="">All authorized employees</option><EmployeeOptions people={people}/>
      </select></label>}
      <button type="submit">Apply dates</button><Link href="/attendance">Today</Link>
    </form>
    <p>Today defaults to {zone}. Work dates and punch calculations use each shift’s timezone.</p>
    {filters.invalid && <p role="alert">Choose an ordered date range of up to 366 days.</p>}
    {summary && <>
      <h2>{filters.from === defaultDate && filters.to === defaultDate ? 'Today’s summary' : 'Selected period'}</h2>
      <dl className="profile-fields">
        <div><dt>Recorded presence</dt><dd>{summary.complete + summary.open + summary.missingCheckOut}</dd></div>
        <div><dt>Checked in</dt><dd>{summary.open}</dd></div>
        <div><dt>Late arrivals</dt><dd>{summary.late}</dd></div>
        <div><dt>Missing checkout</dt><dd>{summary.missingCheckOut}</dd></div>
        <div><dt>Worked minutes</dt><dd>{summary.workedMinutes}</dd></div>
        <div><dt>Scheduled minutes (complete records)</dt><dd>{summary.scheduledMinutes}</dd></div>
      </dl>
      <p>Counts are attendance records, not absences or payroll totals. Unapproved missing check-ins appear in history, not summary totals.</p>
      <h2>Calendar coverage</h2>
      <dl className="profile-fields">
        <div><dt>Recorded presence days</dt><dd>{summary.coverage.recordedPresenceDays}</dd></div>
        <div><dt>Approved leave days</dt><dd>{summary.coverage.approvedLeaveDays}</dd></div>
        <div><dt>Expected workdays</dt><dd>{summary.coverage.scheduledWorkdays}</dd></div>
        <div><dt>Holidays / off days</dt><dd>{summary.coverage.holidayDays} / {summary.coverage.offDays}</dd></div>
        <div><dt>Unknown schedule days</dt><dd>{summary.coverage.unknownScheduleDays}</dd></div>
        <div><dt>Unaccounted closed workdays</dt><dd>{summary.coverage.unaccountedWorkdays}</dd></div>
        <div><dt>Confirmed absences</dt><dd>Not determined</dd></div>
      </dl>
      <p>Totals are employee-days. Presence and approved leave can overlap calendar categories.
        A missing punch does not establish absence.</p>
    </>}
    {list && <section className="workspace-panel">
      <h2>Attendance history</h2>
      {!list.data.length && <p>No attendance records in this date range.</p>}
      {list.data.map(item => <details key={item.id} className="attendance-detail attendance-row">
        <summary><strong>{item.date} · {item.employee.name}</strong><span>{statuses[item.status]}</span></summary>
        <p><Schedule schedule={item.schedule}/></p>
        <dl className="profile-fields">
          <div><dt>Original check-in</dt><dd>{stamp(item.originalIn, item.schedule.timeZone)}</dd></div>
          <div><dt>Original checkout</dt><dd>{stamp(item.originalOut, item.schedule.timeZone)}</dd></div>
          <div><dt>Effective check-in</dt><dd>{stamp(item.checkIn, item.schedule.timeZone)}</dd></div>
          <div><dt>Effective checkout</dt><dd>{stamp(item.checkOut, item.schedule.timeZone)}</dd></div>
          <div><dt>Late / early minutes</dt><dd>{item.lateMinutes ?? '—'} / {item.earlyMinutes ?? '—'}</dd></div>
          <div><dt>Worked / scheduled minutes</dt><dd>{item.workedMinutes ?? '—'} / {item.scheduledMinutes}</dd></div>
        </dl>
        <p>{item.source === 'SELF_SERVICE' ? 'Self-service punch' : 'Correction record'} · {item.remote ? 'Remote' : 'No remote punch flag'}</p>
        {item.notes && <p>{item.notes}</p>}
        {(own || adminOrHr(role)) && <details className="attendance-detail"><summary>Propose correction</summary>
          <CorrectionForm employeeId={own ? null : item.employee.id} date={item.date}
            checkIn={item.checkIn} checkOut={item.checkOut}/>
        </details>}
      </details>)}
      <Pages meta={list.pagination} path="/attendance" query={filters.query}/>
    </section>}
  </>;
}

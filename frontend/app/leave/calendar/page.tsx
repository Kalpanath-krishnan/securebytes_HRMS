import { notFound } from 'next/navigation';
import { leaveCalendar, leaveUser } from '../data';
import { calendarDays, labels, portions, today } from '../rules';

export default async function LeaveCalendarPage({ searchParams }: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await leaveUser();
  if (!['Employee', 'Manager'].includes(user.role.name)) notFound();
  const params = await searchParams;
  const now = today();
  const lastDate = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const from = params.from && calendarDays(params.from, params.from) ? params.from : now.slice(0, 7) + '-01';
  const to = params.to && calendarDays(params.to, params.to) ? params.to : lastDate;
  const days = calendarDays(from, to);
  const calendar = days && days <= 366 ? await leaveCalendar(new URLSearchParams({ from, to })) : null;
  return <>
    <h1>{user.role.name === 'Manager' ? 'Team leave calendar' : 'My leave calendar'}</h1>
    <form action="/leave/calendar" className="directory-filters">
      <label>From<input type="date" name="from" defaultValue={from} required/></label>
      <label>To<input type="date" name="to" defaultValue={to} min={from} required/></label>
      <button type="submit">Show dates</button>
    </form>
    {!calendar ? <p role="alert">Choose valid, ordered dates within 366 days.</p> : <>
      <h2>{user.role.name === 'Manager' ? 'Approved direct-report leave' : 'Pending and approved leave'}</h2>
      {!calendar.entries.length && <p>No leave in this selection.</p>}
      <ul className="record-list">{calendar.entries.map(row => <li key={row.id}>
        <strong>{row.employee} · {row.startDate} – {row.endDate}</strong>
        <span>{row.days} days · {portions[row.portion]} · {labels[row.status]}</span>
        {row.excludedDates.length > 0 && <span>Excluded: {row.excludedDates.join(', ')}</span>}
      </li>)}</ul>
      <h2>Company and branch holidays</h2>
      {!calendar.holidays.length && <p>No configured holidays in this selection.</p>}
      <ul className="record-list">{calendar.holidays.map((item, index) => <li key={item.date + index}>
        <strong>{item.date} · {item.name}</strong><span>{item.branchId ? 'Branch calendar' : 'Company calendar'}</span>
      </li>)}</ul>
    </>}
  </>;
}

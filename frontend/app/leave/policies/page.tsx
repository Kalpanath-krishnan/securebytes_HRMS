import { notFound } from 'next/navigation';
import { leaveCalendar, leaveUser, types } from '../data';
import { calendarDays, today } from '../rules';

export default async function AssignedPolicies({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  if ((await leaveUser()).role.name !== 'Employee') notFound();
  const requested = (await searchParams).date;
  const date = requested && calendarDays(requested, requested) ? requested : today();
  const until = new Date(Date.parse(date) + 29 * 86_400_000).toISOString().slice(0, 10);
  const [catalog, calendar] = await Promise.all([types(date), leaveCalendar(new URLSearchParams({ from: date, to: until }))]);
  return <>
    <h1>My leave policies</h1>
    <form action="/leave/policies" className="directory-filters">
      <label>As of<input name="date" type="date" defaultValue={date} required/></label>
      <button type="submit">Show applicable policies</button>
    </form>
    {!catalog.length && <p>No eligible leave policies were found for this date.</p>}
    <ul className="record-list">{catalog.flatMap(type => (type.policies ?? []).map(policy => <li key={type.id}>
      <strong>{type.name} · {type.paid ? 'Paid' : 'Unpaid'}</strong>
      <span>Policy version dated {policy.effectiveFrom.slice(0, 10)}</span>
      <span>{policy.approval === 'MANAGER' ? 'Manager approval' : 'Manager then HR / Company Admin'}</span>
      <span>{type.paid && policy.allowHalfDay ? 'Paid half-days enabled' : 'Full days only'}
        {' · '}{policy.excludeHolidays ? 'Configured holidays are excluded' : 'Holidays count'}</span>
      {type.paid && <span>{policy.allowCarryForward ? 'Manual carry-forward permitted' : 'Carry-forward not enabled'}</span>}
    </li>))}</ul>
    <h2>Company and branch holidays · {date} to {until}</h2>
    {!calendar.holidays.length && <p>No configured applicable holidays in this selection.</p>}
    <ul className="record-list">{calendar.holidays.map((item, index) => <li key={item.date + index}>
      <strong>{item.date} · {item.name}</strong><span>{item.branchId ? 'Branch holiday' : 'Company holiday'}</span>
    </li>)}</ul>
  </>;
}

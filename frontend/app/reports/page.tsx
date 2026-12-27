import Link from 'next/link';
import { redirect } from 'next/navigation';
import { money } from '../payroll/data';
import { Bars, Filters } from './components';
import { filters, readDashboard, readOptions, reportsUser } from './data';

function intervals(points: { label: string; value: number }[]) {
  const size = Math.ceil(points.length / 14);
  if (size <= 1) return points;
  const result = [];
  for (let i = 0; i < points.length; i += size) {
    const chunk = points.slice(i, i + size);
    result.push({ label: chunk[0].label + ' – ' + chunk[chunk.length - 1].label,
      value: chunk.reduce((sum, day) => sum + day.value, 0) });
  }
  return result;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await reportsUser();
  if (user.role.name === 'Finance') redirect('/reports/payroll-summary');
  const { query, valid } = filters(await searchParams);
  const [options, data] = await Promise.all([readOptions(), valid ? readDashboard(query) : null]);
  const drill = (id: string, extra: Record<string, string> = {}) => {
    const filters = new URLSearchParams(query);
    filters.delete('attendanceView');
    filters.delete('leaveView');
    if (!id.startsWith('payroll-')) filters.delete('periodId');
    for (const [key, value] of Object.entries(extra)) filters.set(key, value);
    return '/reports/' + id + '?' + filters;
  };
  const cards: [string, string | number, string?][] = data ? [
    ['Total employees', data.total, drill('employees')],
    ['Active employees', data.active, query.get('status') !== 'inactive' ? drill('employees', { status: 'active' }) : undefined],
    ['Inactive employees', data.inactive, query.get('status') !== 'active' ? drill('employees', { status: 'inactive' }) : undefined],
    ['Joined in range', data.joined, drill('joinings')],
    ['Present employee-days', data.presentDays, drill('attendance-daily', { attendanceView: 'PRESENT' })],
    ['Late employee-days', data.lateDays, drill('attendance-daily', { attendanceView: 'LATE' })],
    ['Absent employee-days', 'Not classified'],
    ['Approved leave days in range', data.approvedLeaveDays, drill('leave-requests', { leaveView: 'APPROVED' })],
    ['Observed presence rate', data.observedPresenceRate === null ? 'Unavailable' : data.observedPresenceRate + '%'],
    ['Locked payroll net', data.lockedNet === null ? 'Select a locked period' : money(data.lockedNet),
      data.lockedNet === null ? undefined : drill('payroll-summary')],
  ] : [];
  return <>
    <div className="page-heading"><h1>HR analytics</h1>
      <p>Company scope: <strong>{user.company.name}</strong></p></div>
    <Filters path="/reports" query={query} options={options} dashboard/>
    {!valid && <p role="alert">Choose an ordered date range of up to 366 days.</p>}
    {data && <>
      <dl className="profile-fields report-kpis">{cards.map(([label, value, href]) =>
        <div key={label}><dt>{href ? <Link href={href}>{label}</Link> : label}</dt><dd>{value}</dd></div>)}</dl>
      <p>Present and late use effective punches. Leave uses approved days within the date range. These metrics can overlap.
        Missing punches and unaccounted workdays are not confirmed absences.</p>
      <section>
        <h2>Pending approvals · {data.pendingApprovals}</h2>
        <ul className="record-list">
          <li><Link href={drill('leave-requests', { leaveView: 'PENDING' })}>Leave requests</Link><strong>{data.pendingLeave}</strong></li>
          <li><Link href={drill('attendance-exceptions', { attendanceView: 'PENDING_CORRECTION' })}>Attendance correction requests</Link>
            <strong>{data.pendingCorrections}</strong></li>
        </ul>
      </section>
      <div className="report-charts">
        <Bars title="Attendance trend · recorded presence" points={intervals(data.attendance)}/>
        <Bars title="Current employees by department" points={data.departments.map(row => ({
          ...row, href: row.id ? drill('employees', { departmentId: row.id }) : undefined,
        }))}/>
        <Bars title="Current employees by branch" points={data.branches.map(row => ({
          ...row, href: row.id ? drill('employees', { branchId: row.id }) : undefined,
        }))}/>
      </div>
      <section><h2>Upcoming holidays · next 30 days</h2>
        {!data.holidays.length ? <p>No upcoming holidays are configured for this company and branch selection.</p> :
          <ul className="record-list">{data.holidays.map(holiday => <li key={holiday.id}>
            <Link href={holiday.branch ? '/attendance/calendar?' + new URLSearchParams({
              branch: holiday.branch.id, from: holiday.date, to: holiday.date,
            }) : '/leave/settings#company-holidays'}>{holiday.title}</Link>
            <span>{holiday.date} · {holiday.branch?.name ?? 'Company calendar'}</span>
          </li>)}</ul>}
      </section>
      <section><h2>Leave utilization through {query.get('to')}</h2>
        <dl className="profile-fields">
          <div><dt>Allocated and adjusted days</dt><dd>{data.leave.allocated}</dd></div>
          <div><dt>Net consumed days</dt><dd>{data.leave.consumed}</dd></div>
          <div><dt>Remaining days</dt><dd>{data.leave.remaining}</dd></div>
        </dl>
      </section>
    </>}
  </>;
}

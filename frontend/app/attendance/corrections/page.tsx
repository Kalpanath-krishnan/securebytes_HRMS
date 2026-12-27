import Link from 'next/link';
import { AttendanceForm } from '../form';
import { decide } from '../actions';
import { CorrectionForm, EmployeeOptions, Pages } from '../components';
import { adminOrHr, attendanceUser, corrections, range, scopedEmployees, stamp } from '../data';

const stateLabel = { PENDING: 'Pending review', APPROVED: 'Approved', REJECTED: 'Rejected' };

export default async function CorrectionsPage({ searchParams }:
  { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await attendanceUser();
  const role = user.role.name;
  const own = role === 'Employee';
  const params = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const filters = range(params, today);
  const query = new URLSearchParams(filters.query);
  if (!params.from) query.delete('from');
  if (!params.to) query.delete('to');
  const status = params.status === 'pending' || (!params.status && !own) ? 'pending' : 'all';
  const reversed = !!query.get('from') && !!query.get('to') && filters.from > filters.to;
  const [result, people] = await Promise.all([
    reversed ? undefined : corrections(new URLSearchParams({
      ...Object.fromEntries(query), page: filters.page, ...(status === 'pending' && { status: 'PENDING' }),
    })),
    own ? [] : scopedEmployees(),
  ]);
  const selected = people.find(person => person.id === filters.employeeId);
  const rows = result?.data ?? [];
  return <>
    <h1>{own ? 'My corrections' : 'Attendance corrections'}</h1>
    <form action="/attendance/corrections" className="directory-filters">
      <label>From work date<input name="from" type="date" defaultValue={query.get('from') ?? ''}/></label>
      <label>To work date<input name="to" type="date" defaultValue={query.get('to') ?? ''}/></label>
      {!own && <label>Employee<select name="employeeId" defaultValue={filters.employeeId}>
        <option value="">All authorized employees</option><EmployeeOptions people={people}/>
      </select></label>}
      <label>Request status<select name="status" defaultValue={status}>
        <option value="all">All requests</option><option value="pending">Pending review</option>
      </select></label>
      <button type="submit">Apply filters</button><Link href="/attendance/corrections">Clear</Link>
    </form>
    {(own || (adminOrHr(role) && selected)) && <section>
      <h2>{own ? 'Request a correction' : 'Propose a correction for ' + selected?.name}</h2>
      <CorrectionForm key={selected?.id ?? 'own'} employeeId={selected?.id} date={filters.from}/>
    </section>}
    {adminOrHr(role) && !selected && <p>Select an employee to propose a correction for a missing record.</p>}
    <h2>Request history</h2>
    {reversed ? <p role="alert">The end date must not precede the start date.</p>
      : !rows.length && <p>No matching requests on this page.</p>}
    {rows.map(row => {
      const name = people.find(person => person.id === row.record.employeeId)?.name;
      const mayReview = !own && row.status === 'PENDING' && row.requestedBy !== user.id;
      return <details className="attendance-detail" key={row.id}>
        <summary><strong>{row.record.date.slice(0, 10)}{name && ' · ' + name}</strong><span>{stateLabel[row.status]}</span></summary>
        <p>Requested {stamp(row.requestedAt)} · {row.reason}</p>
        <dl className="profile-fields">
          <div><dt>Original check-in at request</dt><dd>{stamp(row.originalIn)}</dd></div>
          <div><dt>Original checkout at request</dt><dd>{stamp(row.originalOut)}</dd></div>
          <div><dt>{row.status === 'APPROVED' ? 'Approved' : 'Requested'} check-in</dt><dd>{stamp(row.requestedIn)}</dd></div>
          <div><dt>{row.status === 'APPROVED' ? 'Approved' : 'Requested'} checkout</dt><dd>{stamp(row.requestedOut)}</dd></div>
        </dl>
        {row.decidedAt && <p>{stateLabel[row.status]} {stamp(row.decidedAt)} · {row.decisionReason}</p>}
        {mayReview && <AttendanceForm action={decide.bind(null, row.id)} label="Record decision"
          confirmation="Record this correction decision? It cannot be changed." once>
          <label>Decision<select name="decision" defaultValue="" required>
            <option value="" disabled>Select a decision</option><option value="APPROVED">Approve</option>
            <option value="REJECTED">Reject</option>
          </select></label>
          <label>Decision reason<textarea name="reason" maxLength={500} required/></label>
        </AttendanceForm>}
      </details>;
    })}
    {result && <Pages meta={result.pagination} path="/attendance/corrections"
      query={new URLSearchParams({ ...Object.fromEntries(query), status })}/>}
  </>;
}

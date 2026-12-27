import type { ProfileChangeValues } from '../../../../shared/api-contracts';
import { Pages } from '../../attendance/components';
import { stamp } from '../../attendance/data';
import { AttendanceForm } from '../../attendance/form';
import { employeeProfile } from '../../directory/data';
import { decideProfileChange, requestProfileChange } from '../actions';
import { profiles, safePage, selfServiceUser, staffRole } from '../data';

const labels = { PENDING: 'Pending review', APPROVED: 'Approved', REJECTED: 'Rejected' };
const display = (value: ProfileChangeValues) => 'workEmail' in value
  ? (value.workEmail ?? 'Not provided')
  : ([value.firstName, value.lastName].filter(Boolean).join(' ') || 'Not provided');

export default async function ProfileChanges({ searchParams }: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const staff = staffRole((await selfServiceUser()).role.name);
  const input = await searchParams;
  const status = input.status && Object.hasOwn(labels, input.status) ? input.status : '';
  const filter = new URLSearchParams(status ? { status } : {});
  const [result, current] = await Promise.all([
    profiles(new URLSearchParams({ ...Object.fromEntries(filter), page: safePage(input.page) })),
    staff ? null : employeeProfile('me'),
  ]);
  return <>
    <h1>{staff ? 'Profile change queue' : 'My profile change requests'}</h1>
    {current?.active && <>
      <details className="attendance-detail"><summary>Request a name change</summary>
        <AttendanceForm action={requestProfileChange.bind(null, 'NAME')} label="Submit name request" once>
          <label>First name<input name="firstName" maxLength={100} defaultValue={current.firstName ?? ''} required/></label>
          <label>Last name<input name="lastName" maxLength={100} defaultValue={current.lastName ?? ''} required/></label>
          <label>Reason<textarea name="reason" maxLength={500} required/></label>
        </AttendanceForm>
      </details>
      <details className="attendance-detail"><summary>Request a work email change</summary>
        <p>This changes the directory contact address only, not your sign-in email.</p>
        <AttendanceForm action={requestProfileChange.bind(null, 'WORK_EMAIL')} label="Submit email request" once>
          <label>Work email<input type="email" name="workEmail" maxLength={254} defaultValue={current.workEmail ?? ''} required/></label>
          <label>Reason<textarea name="reason" maxLength={500} required/></label>
        </AttendanceForm>
      </details>
    </>}
    {current && !current.active && <p>Inactive employee profiles cannot submit changes.</p>}
    <form action="/self-service/profile-changes" className="directory-filters">
      <label>Request status<select name="status" defaultValue={status}><option value="">All requests</option>
        {Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <button type="submit">Apply filter</button>
    </form>
    {!result.data.length && <p>No requests match this selection.</p>}
    {result.data.map(row => <details className="attendance-detail" key={row.id}>
      <summary><strong>{staff ? row.employee.name + ' · ' : ''}{row.field === 'NAME' ? 'Name' : 'Work email'} · {stamp(row.requestedAt)}</strong>
        <span>{labels[row.status]}</span></summary>
      <dl className="profile-fields">
        <div><dt>Previous</dt><dd>{display(row.previous)}</dd></div><div><dt>Requested</dt><dd>{display(row.proposed)}</dd></div>
        <div><dt>Reason</dt><dd>{row.reason}</dd></div>
        {row.decidedAt && <div><dt>Decision · {stamp(row.decidedAt)}</dt><dd>{row.decisionReason}</dd></div>}
      </dl>
      {staff && row.status === 'PENDING' && <AttendanceForm action={decideProfileChange.bind(null, row.id)}
        label="Record decision" confirmation="Record this profile change decision?" once>
        <label>Decision<select name="decision" required defaultValue="">
          <option value="" disabled>Choose a decision</option><option value="APPROVED">Approve</option><option value="REJECTED">Reject</option>
        </select></label>
        <label>Decision reason<textarea name="reason" maxLength={500} required/></label>
      </AttendanceForm>}
    </details>)}
    <Pages meta={result.pagination} path="/self-service/profile-changes" query={filter}/>
  </>;
}

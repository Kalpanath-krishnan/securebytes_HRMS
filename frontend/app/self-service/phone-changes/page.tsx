import { Pages } from '../../attendance/components';
import { stamp } from '../../attendance/data';
import { AttendanceForm } from '../../attendance/form';
import { employeeProfile } from '../../directory/data';
import { requestPhone, reviewPhone } from '../actions';
import { phones, safePage, selfServiceUser, staffRole } from '../data';

const labels = { PENDING: 'Pending review', APPROVED: 'Approved', REJECTED: 'Rejected' };

export default async function PhoneChanges({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const staff = staffRole((await selfServiceUser()).role.name);
  const input = await searchParams;
  const status = input.status && Object.hasOwn(labels, input.status) ? input.status : '';
  const filter = new URLSearchParams(status ? { status } : {});
  const [result, profile] = await Promise.all([
    phones(new URLSearchParams({ ...Object.fromEntries(filter), page: safePage(input.page) })),
    staff ? null : employeeProfile('me'),
  ]);
  return <>
    <h1>{staff ? 'Phone change queue' : 'My phone change requests'}</h1>
    {profile && <section><h2>Request a phone change</h2><p>Current phone: {profile.phone ?? 'Not provided'}</p>
      {profile.active ? <AttendanceForm action={requestPhone} label="Submit request" once>
        <label>New phone number<input type="tel" name="phone" maxLength={30} autoComplete="tel" required/></label>
        <label>Reason<textarea name="reason" maxLength={500} required/></label>
      </AttendanceForm> : <p>Inactive employee profiles cannot submit changes.</p>}
    </section>}
    <form action="/self-service/phone-changes" className="directory-filters">
      <label>Request status<select name="status" defaultValue={status}><option value="">All requests</option>
        {Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      <button type="submit">Apply filter</button>
    </form>
    {!result.data.length && <p>No requests match this selection.</p>}
    {result.data.map(row => <details className="attendance-detail" key={row.id}>
      <summary><strong>{staff ? row.employee.name + ' · ' : ''}{stamp(row.requestedAt)}</strong><span>{labels[row.status]}</span></summary>
      <dl className="profile-fields">
        <div><dt>Phone when submitted</dt><dd>{row.previousPhone ?? 'Not provided'}</dd></div>
        <div><dt>Requested phone</dt><dd>{row.requestedPhone}</dd></div>
        <div><dt>Request reason</dt><dd>{row.reason}</dd></div>
        {row.decidedAt && <div><dt>Decision · {stamp(row.decidedAt)}</dt><dd>{row.decisionReason}</dd></div>}
      </dl>
      {staff && row.status === 'PENDING' && <AttendanceForm action={reviewPhone.bind(null, row.id)}
        label="Record decision" confirmation="Record this phone change decision?" once>
        <label>Decision<select name="decision" required defaultValue="">
          <option value="" disabled>Choose a decision</option><option value="APPROVED">Approve</option><option value="REJECTED">Reject</option>
        </select></label>
        <label>Decision reason<textarea name="reason" maxLength={500} required/></label>
      </AttendanceForm>}
    </details>)}
    <Pages meta={result.pagination} path="/self-service/phone-changes" query={filter}/>
  </>;
}

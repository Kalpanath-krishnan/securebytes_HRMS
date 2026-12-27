import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AttendanceForm } from '../../../attendance/form';
import { stamp } from '../../../attendance/data';
import { uuid } from '../../../directory/data';
import { cancel, review } from '../../actions';
import { balances, isAdmin, leaveUser, requestDetail } from '../../data';
import { labels, pending, portions } from '../../rules';

export default async function ApplicationPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string }>;
}) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const [user, item] = await Promise.all([leaveUser(), requestDetail(id)]);
  const role = user.role.name;
  const own = item.submittedBy === user.id;
  const justSubmitted = own && role === 'Employee' && (await searchParams).submitted === '1';
  const admin = isAdmin(role);
  const mayReview = !own && ((role === 'Manager' && item.status === 'PENDING_MANAGER') ||
    (admin && item.status === 'PENDING_HR' && !item.events.some(event => event.toStatus === 'PENDING_HR' && event.actorId === user.id)));
  const mayCancel = (own && pending(item.status)) || (admin && item.status === 'APPROVED');
  const available = item.paid ? (await balances(item.employee.id)).find(row => row.type.id === item.typeId) : undefined;
  return <>
    <Link href="/leave">Back to applications</Link>
    <h1>{item.policy.type.name}</h1>
    {justSubmitted && <p role="status">Leave request submitted.</p>}
    <dl className="profile-fields">
      <div><dt>Employee</dt><dd>{item.employee.name} ({item.employee.employeeNumber})</dd></div>
      <div><dt>Status</dt><dd>{labels[item.status]}</dd></div>
      <div><dt>Dates</dt><dd>{item.startDate.slice(0, 10)} – {item.endDate.slice(0, 10)}</dd></div>
      <div><dt>Chargeable leave</dt><dd>{item.days} {item.days === 1 ? 'day' : 'days'} · {portions[item.portion]}</dd></div>
      {item.excludedDates.length > 0 && <div><dt>Excluded holidays at submission</dt>
        <dd>{item.excludedDates.map(date => date.slice(0, 10)).join(', ')}</dd></div>}
      <div><dt>Balance context</dt><dd>{item.paid ? `${available?.remaining ?? 0} days remaining now` : 'Unpaid · No balance deduction'}</dd></div>
      <div><dt>Policy</dt><dd>{item.policy.approval === 'MANAGER' ? 'Manager only' : 'Manager → HR / Company Admin'}</dd></div>
    </dl>
    <h2>Reason</h2><p>{item.reason}</p>
    <h2>Approval and cancellation history</h2>
    <ol className="record-list">{item.events.map(event => <li key={event.id}>
      <strong>{event.fromStatus ? labels[event.toStatus] : 'Submitted'}</strong>
      <span>{stamp(event.createdAt)}{event.actorId === user.id ? ' · You' : ''}</span>
      {event.comment && <span>{event.comment}</span>}
    </li>)}</ol>
    {item.paid && <Link href={'/leave/balances?employee=' + item.employee.id + '&type=' + item.typeId}>View balance ledger</Link>}
    {mayReview && <section><h2>Record a decision</h2>
      <AttendanceForm action={review.bind(null, id)} label="Record decision" once confirmation="Record this leave decision?">
        <label>Decision<select name="decision" required defaultValue="">
          <option value="" disabled>Select a decision</option><option value="APPROVE">Approve</option><option value="REJECT">Reject</option>
        </select></label>
        <label>Decision reason<textarea name="reason" required maxLength={500}/></label>
      </AttendanceForm>
    </section>}
    {mayCancel && <section><h2>Cancel leave</h2>
      {item.status === 'APPROVED' && item.paid && <p>Cancellation restores the paid balance and keeps the audit history.</p>}
      <AttendanceForm action={cancel.bind(null, id)} label="Cancel leave" once confirmation="Cancel this leave request?">
        <label>Cancellation reason<textarea name="reason" required maxLength={500}/></label>
      </AttendanceForm>
    </section>}
  </>;
}

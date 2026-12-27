import Link from 'next/link';
import { notFound } from 'next/navigation';
import { stamp } from '../../attendance/data';
import { approvalActivity, selfServiceUser } from '../data';

const labels = { LEAVE: 'Leave request', ATTENDANCE: 'Attendance correction', PHONE: 'Phone change', PROFILE: 'Profile change' };
const statuses = { PENDING_HR: 'Manager approved; awaiting HR', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

export default async function ActivityPage() {
  if ((await selfServiceUser()).role.name !== 'Employee') notFound();
  const activity = await approvalActivity();
  return <>
    <h1>Approval activity</h1>
    <p>Recent updates to your own requests.</p>
    {!activity.length && <p>No approval updates yet.</p>}
    <ul className="record-list">{activity.map(row => {
      const href = row.kind === 'LEAVE' ? '/leave/applications/' + row.requestId
        : row.kind === 'ATTENDANCE' ? '/attendance/corrections'
        : row.kind === 'PHONE' ? '/self-service/phone-changes' : '/self-service/profile-changes';
      return <li key={row.kind + row.id}>
        <Link href={href}>{labels[row.kind]}</Link><strong>{statuses[row.status]}</strong><span>{stamp(row.at)}</span>
      </li>;
    })}</ul>
  </>;
}

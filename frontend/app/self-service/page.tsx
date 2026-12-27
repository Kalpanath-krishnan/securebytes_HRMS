import Link from 'next/link';
import { selfServiceUser, staffRole } from './data';

export default async function SelfServicePage() {
  const user = await selfServiceUser();
  const staff = staffRole(user.role.name);
  const links = staff ? [
    ['/directory', 'Employee directory', 'Open an employee profile to upload or manage documents.'],
    ['/self-service/documents', 'Employee documents', 'View and archive documents across your company.'],
    ['/self-service/phone-changes', 'Phone change queue', 'Approve or reject requested phone changes.'],
    ['/self-service/profile-changes', 'Profile change queue', 'Review requested name and work email changes.'],
  ] : [
    ['/directory/employees/me', 'My profile', 'View the details HR has on file.'],
    ['/self-service/phone-changes', 'Change my phone number', 'Submit a request and see HR’s decision.'],
    ['/self-service/profile-changes', 'Change my name or work email', 'Request an update to the employee directory.'],
    ['/self-service/activity', 'Approval activity', 'View recent decisions on your requests.'],
    ['/announcements', 'Company announcements', 'Read notices from your HR team.'],
    ['/attendance', 'My attendance', 'Check in or out and view attendance history.'],
    ['/attendance/corrections', 'Attendance corrections', 'Request a correction or review its status.'],
    ['/leave', 'My leave', 'Apply for leave and track requests.'],
    ['/leave/balances', 'Leave balances', 'View balances and ledger entries.'],
    ['/leave/policies', 'My leave policies', 'View eligible leave policies and upcoming company or branch holidays.'],
    ['/payroll', 'My payslips', 'View and download locked payslips.'],
    ['/self-service/documents', 'My documents', 'Download documents shared with you by HR.'],
  ];
  return <>
    <h1>{staff ? 'HR workspace' : 'Employee self-service'}</h1>
    <ul className="record-list portal-cards">{links.map(([href, label, description]) => <li key={href}>
      <Link href={href}>{label}</Link><span>{description}</span>
    </li>)}</ul>
  </>;
}

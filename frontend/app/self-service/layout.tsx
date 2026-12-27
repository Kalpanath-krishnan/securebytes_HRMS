import Link from 'next/link';
import WorkspaceShell from '../workspace-shell';
import { selfServiceUser, staffRole } from './data';

export default async function SelfServiceLayout({ children }: { children: React.ReactNode }) {
  const user = await selfServiceUser();
  const staff = staffRole(user.role.name);
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory attendance">
    
      <nav aria-label="Self-service workspace">
        <Link href="/dashboard">Home</Link><Link href="/self-service">{staff ? 'HR workspace' : 'Self-service'}</Link>
        <Link href="/self-service/documents">{staff ? 'Employee documents' : 'My documents'}</Link>
        <Link href="/self-service/phone-changes">{staff ? 'Phone change queue' : 'Phone change requests'}</Link>
        <Link href="/self-service/profile-changes">{staff ? 'Profile change queue' : 'Profile change requests'}</Link>
        {!staff && <Link href="/self-service/activity">Approval activity</Link>}
      </nav>
      {children}
    </WorkspaceShell>;
}

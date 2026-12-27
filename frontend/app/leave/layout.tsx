import Link from 'next/link';
import WorkspaceShell from '../workspace-shell';
import { isAdmin, leaveUser } from './data';

export default async function LeaveLayout({ children }: { children: React.ReactNode }) {
  const { company, role } = await leaveUser();
  return <WorkspaceShell company={company.name} role={role.name} className="directory attendance">
    
      <nav aria-label="Leave workspace">
        <Link href="/dashboard">Home</Link><Link href="/leave">Applications</Link>
        {role.name === 'Employee' && <><Link href="/leave/apply">Apply for leave</Link><Link href="/leave/balances">My balance</Link>
          <Link href="/leave/policies">My policies</Link></>}
        {['Employee', 'Manager'].includes(role.name) && <Link href="/leave/calendar">Leave calendar</Link>}
        {role.name !== 'Employee' && <Link href="/leave?queue=1">Review queue</Link>}
        {isAdmin(role.name) && <Link href="/leave/settings">Types, policies and holidays</Link>}
      </nav>
      {children}
    </WorkspaceShell>;
}

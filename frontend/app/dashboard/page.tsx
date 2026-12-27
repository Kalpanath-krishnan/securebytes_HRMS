import { identity } from '../api';
import WorkspaceShell from '../workspace-shell';
import Link from 'next/link';
import { overviewTitle } from '../access-overview/roles';

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ logout?: string }> }) {
  const user = await identity();
  const overview = overviewTitle(user.role.name);
  return <WorkspaceShell company={user.company.name} role={user.role.name}>
    <h1>Dashboard</h1>
      {(await searchParams).logout === 'unavailable' && <p role="alert">Sign-out could not be confirmed. Try signing out again.</p>}
      <section><h2>Your account</h2><p>{user.email} · {user.role.name}</p>
      {['Company Admin', 'HR', 'Manager', 'Employee'].includes(user.role.name) && <><hr/>
        <nav className="workspace-links" aria-label="Workspaces"><Link href={user.role.name === 'Employee' ? '/directory/employees/me' : '/directory'}>
          {user.role.name === 'Employee' ? 'My profile' :
            user.role.name === 'Manager' ? 'View direct reports' : 'Manage directory'}
        </Link><Link href="/attendance">{user.role.name === 'Employee' ? 'My attendance' : 'Attendance'}</Link>
        {user.role.name === 'Manager' && <Link href="/attendance/team">My team</Link>}
        <Link href="/leave">{user.role.name === 'Employee' ? 'My leave' : 'Leave'}</Link>
        <Link href="/announcements">Announcements</Link>
        {user.role.name !== 'Manager' && <Link href="/payroll">{user.role.name === 'Employee' ? 'My payslips' : 'Payroll'}</Link>}
        {['HR', 'Company Admin'].includes(user.role.name) && <Link href="/reports">HR reports &amp; analytics</Link>}
        {['Employee', 'HR', 'Company Admin'].includes(user.role.name) &&
          <Link href="/self-service">{user.role.name === 'Employee' ? 'Self-service' : 'HR documents &amp; requests'}</Link>}</nav></>}
      {user.role.name === 'Finance' && <nav className="workspace-links" aria-label="Finance workspaces">
        <Link href="/payroll">Payroll approval</Link><Link href="/reports/payroll-summary">Payroll reports</Link>
      </nav>}
      {overview && <nav className="workspace-links" aria-label="Read-only workspace">
        <Link href="/access-overview">{overview}</Link>
      </nav>}</section>
    </WorkspaceShell>;
}

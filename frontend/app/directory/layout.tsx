import Link from 'next/link';
import { identity } from '../api';
import WorkspaceShell from '../workspace-shell';
import { canManage, kinds, labels } from './data';

export default async function DirectoryLayout({ children }: { children: React.ReactNode }) {
  const user = await identity();
  const role = user.role.name;
  return <WorkspaceShell company={user.company.name} role={role} className="directory">
    
      <nav aria-label="Workspaces">
        <Link href="/dashboard">Home</Link>
        {['Company Admin', 'HR', 'Manager', 'Employee'].includes(role) && <Link href="/attendance">Attendance</Link>}
        {['Company Admin', 'HR', 'Manager', 'Employee'].includes(role) && <Link href="/leave">Leave</Link>}
        {(canManage(role) || role === 'Manager') &&
          <Link href="/directory">{role === 'Manager' ? 'Direct reports' : 'Employees'}</Link>}
        {role === 'Employee' && <Link href="/directory/employees/me">My profile</Link>}
        {role === 'Company Admin' && <Link href="/directory/organization/company">{labels.company}</Link>}
        {canManage(role) && kinds.map(kind =>
          <Link key={kind} href={'/directory/organization/' + kind}>{labels[kind]}</Link>)}
      </nav>
      {children}
    </WorkspaceShell>;
}

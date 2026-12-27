import Link from 'next/link';
import WorkspaceShell from '../workspace-shell';
import { groups, reportsUser } from './data';

export default async function ReportsLayout({ children }: { children: React.ReactNode }) {
  const user = await reportsUser();
  const finance = user.role.name === 'Finance';
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory reports">
    
      <nav aria-label="Reports workspace"><Link href="/dashboard">Home</Link>
        {!finance && <Link href="/reports">Analytics dashboard</Link>}
      </nav>
      <nav aria-label="Report categories" className="report-nav">
        {groups.filter(group => !finance || group.label === 'Payroll').map(group => <div key={group.label}>
          <strong>{group.label} reports</strong>
          {group.reports.map(([id, label]) => <Link key={id} href={'/reports/' + id}>{label}</Link>)}
        </div>)}
      </nav>
      {children}
    </WorkspaceShell>;
}

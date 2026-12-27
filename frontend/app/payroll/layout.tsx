import Link from 'next/link';
import WorkspaceShell from '../workspace-shell';
import { canPrepare, payrollUser } from './data';

export default async function PayrollLayout({ children }: { children: React.ReactNode }) {
  const user = await payrollUser();
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory attendance">
    
      <nav aria-label="Payroll workspace">
        <Link href="/dashboard">Home</Link>
        <Link href="/payroll">{user.role.name === 'Employee' ? 'My payslips' : 'Payroll periods'}</Link>
        {canPrepare(user.role.name) && <Link href="/payroll/salaries">Salary setup</Link>}
      </nav>
      {children}
      <p>Phase 1 demo · No statutory payroll, contributions, or tax calculations.</p>
    </WorkspaceShell>;
}

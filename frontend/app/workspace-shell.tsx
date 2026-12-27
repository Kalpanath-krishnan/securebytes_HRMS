import Link from 'next/link';
import { logout } from './actions';
import Brand from './brand';
import WorkspaceNav from './workspace-nav';

export default function WorkspaceShell({ company, role, className = 'directory attendance', children }: {
  company: string; role: string; className?: string; children: React.ReactNode;
}) {
  return <div className={`workspace dashboard ${className}`}>
    <div className="workspace-rail">
      <Link href="/dashboard" className="workspace-brand" aria-label="SecureBytes dashboard">
        <Brand/><span className="workspace-brand-label">{role === 'Employee' ? 'Employee portal' : 'HRMS · Phase 1'}</span>
      </Link>
      <WorkspaceNav role={role}/>
      <footer className="workspace-account"><strong>{company}</strong><span>{role}</span>
        <form action={logout}><button>Sign out</button></form>
      </footer>
    </div>
    <main className="workspace-main"><article className="workspace-content">{children}</article></main>
  </div>;
}

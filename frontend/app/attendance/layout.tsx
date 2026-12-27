import Link from 'next/link';
import WorkspaceShell from '../workspace-shell';
import { adminOrHr, attendanceUser } from './data';

export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  const user = await attendanceUser();
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory attendance">
    
      <nav aria-label="Attendance workspace">
        <Link href="/dashboard">Home</Link><Link href="/attendance">Attendance</Link>
        <Link href="/attendance/corrections">Corrections</Link>
        <Link href="/leave">Leave</Link>
        {user.role.name === 'Manager' && <Link href="/attendance/team">My team</Link>}
        {adminOrHr(user.role.name) && <>
          <Link href="/attendance/shifts">Shifts</Link>
          <Link href="/attendance/calendar">Branch calendar</Link>
          <Link href="/attendance/imports">Import review</Link>
        </>}
      </nav>
      {children}
    </WorkspaceShell>;
}

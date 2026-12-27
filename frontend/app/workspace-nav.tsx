'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { overviewTitle } from './access-overview/roles';

type Item = [href: string, label: string, icon: string];

export default function WorkspaceNav({ role }: { role: string }) {
  const pathname = usePathname();
  const staff = role === 'HR' || role === 'Company Admin';
  const employee = role === 'Employee';
  const manager = role === 'Manager';
  const finance = role === 'Finance';
  const overview = overviewTitle(role);
  const groups: { label: string; items: Item[] }[] = [];
  if (employee) {
    groups.push({ label: 'Employee portal', items: [
      ['/self-service', 'My overview', '⌂'], ['/directory/employees/me', 'Employee profile', '◉'],
      ['/attendance', 'Attendance & punches', '◷'], ['/leave', 'Leave & holidays', '▣'],
      ['/payroll', 'Payslips', '▤'], ['/leave/policies', 'Assigned policies', '◇'],
      ['/announcements', 'Company notices', '◫'],
    ] });
  } else {
    if (staff || manager) groups.push({ label: 'Core HR', items: [
      [staff ? '/reports' : '/dashboard', staff ? 'HR dashboard' : 'Dashboard', '▦'],
      ['/directory', manager ? 'Direct reports' : 'Employees & org', '☷'],
      ...(manager ? [['/attendance/team', 'Team overview', '◉'] as Item] : []),
    ] });
    if (staff || manager || finance) {
      const items: Item[] = [];
      if (staff || manager) items.push(['/attendance', 'Attendance & shifts', '◷'], ['/leave', 'Leave management', '▣']);
      if (staff || finance) items.push(['/payroll', 'Payroll workspace', '▤']);
      groups.push({ label: 'Time & pay', items });
    }
    const items: Item[] = [];
    if (staff || finance) items.push([finance ? '/reports/payroll-summary' : '/reports/employees', 'Reports & exports', '▥']);
    if (staff) items.push(['/self-service', 'HR documents & requests', '▧']);
    if (staff || manager) items.push(['/announcements', 'Company notices', '◫']);
    if (overview) items.push(['/access-overview', overview, '◇']);
    if (items.length) groups.push({ label: 'Workspace', items });
  }
  const selected = groups.flatMap(group => group.items).map(([href]) => href)
    .filter(href => pathname === href || (href !== '/reports' && pathname.startsWith(href + '/')))
    .sort((a, b) => b.length - a.length)[0] ?? (pathname.startsWith('/reports/')
      ? finance ? '/reports/payroll-summary' : '/reports/employees'
      : undefined);

  return <nav className="workspace-nav" aria-label="Workspace navigation">
    {groups.map(group => <div className="workspace-nav-group" key={group.label}>
      <p>{group.label}</p>
      {group.items.map(([href, label, icon]) => <Link key={href} href={href}
        aria-current={href === selected ? 'page' : undefined}>
        <span className="workspace-icon" aria-hidden="true">{icon}</span>{label}
      </Link>)}
    </div>)}
  </nav>;
}

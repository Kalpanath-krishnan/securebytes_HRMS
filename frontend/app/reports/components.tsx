import Link from 'next/link';
import type { ReportOptions } from '../../../shared/api-contracts';
import { monthLabel } from '../payroll/data';

export function Filters({ path, query, options, finance, payroll, dashboard }: {
  path: string; query: URLSearchParams; options: ReportOptions; finance?: boolean; payroll?: boolean; dashboard?: boolean;
}) {
  const { branches, departments, designations, periods } = options;
  return <form action={path} className="directory-filters report-filters" aria-label="Report filters">
    {['attendanceView', 'leaveView', 'employeeId'].map(key => query.has(key)
      ? <input key={key} type="hidden" name={key} value={query.get(key) ?? ''}/> : null)}
    <label>From<input name="from" type="date" defaultValue={query.get('from') ?? ''} required/></label>
    <label>To<input name="to" type="date" defaultValue={query.get('to') ?? ''} required/></label>
    {!finance && ([
      ['branchId', 'Branch', branches], ['departmentId', 'Department', departments], ['designationId', 'Designation', designations],
    ] as const).map(([id, label, items]) => <label key={id}>{label}
      <select name={id} defaultValue={query.get(id) ?? ''}>
        <option value="">All</option>{items.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
    </label>)}
    {!finance && <label>Employment status<select name="status" defaultValue={query.get('status') ?? ''}>
      <option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
    </select></label>}
    <label>Employee number<input name="employeeNumber" defaultValue={query.get('employeeNumber') ?? ''} maxLength={40}/></label>
    {(payroll || dashboard) && <label>{dashboard ? 'Locked payroll period' : 'Payroll period'}
      <select name="periodId" defaultValue={query.get('periodId') ?? ''}>
        <option value="">{dashboard ? 'Select a locked period' : 'Use date range'}</option>
        {periods.filter(period => !dashboard || period.status === 'LOCKED').map(period =>
          <option key={period.id} value={period.id}>{monthLabel(period)} · {period.status.toLowerCase()}</option>)}
      </select></label>}
    <button>Apply filters</button><Link href={path}>Clear filters</Link>
  </form>;
}

export function Bars({ title, points }: { title: string; points: { label: string; value: number; href?: string }[] }) {
  const max = Math.max(1, ...points.map(point => point.value));
  return <section className="reports-chart">
    <h2>{title}</h2>
    {!points.length || points.every(point => point.value === 0) ? <p>No activity in this selection.</p> :
      <ul className="report-bars">{points.map((point, index) => <li key={point.label + index}>
        {point.href ? <Link href={point.href}>{point.label}</Link> : <span>{point.label}</span>}
        <meter min={0} max={max} value={point.value}
          aria-label={point.label + ': ' + point.value}/><strong>{point.value}</strong>
      </li>)}</ul>}
  </section>;
}

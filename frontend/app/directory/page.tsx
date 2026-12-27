import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { identity } from '../api';
import { assignments, canManage, employees, uuid } from './data';

const keys = ['search', 'branchId', 'departmentId', 'designationId', 'status', 'page'] as const;
export default async function Directory({ searchParams }:
  { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { role } = await identity();
  if (role.name === 'Employee') redirect('/directory/employees/me');
  const manage = canManage(role.name);
  if (!manage && role.name !== 'Manager') notFound();
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of keys) {
    const value = params[key];
    if (typeof value !== 'string' || !value) continue;
    if (key === 'page' && (!/^\d+$/.test(value) || +value < 1 || +value > 21_474_836)) continue;
    if (key.endsWith('Id') && !uuid.test(value)) continue;
    if (key === 'status' && value !== 'active' && value !== 'inactive') continue;
    query.set(key, key === 'search' ? value.slice(0, 100) : value);
  }
  const [result, options] = await Promise.all([employees(query), manage ? assignments() : undefined]);
  const { page, totalPages, totalItems } = result.pagination;
  const pageLink = (number: number) => {
    const next = new URLSearchParams(query);
    next.set('page', String(number));
    return '/directory?' + next.toString();
  };
  return <>
    <div className="directory-heading page-heading"><div><h1>{manage ? 'Employees' : 'Direct reports'}</h1>
      <p>{manage ? 'Employee records, organization assignments, and employment status.' : 'Employee records in your reporting line.'}</p></div>
      {manage && <Link className="workspace-button" href="/directory/employees/new">Create employee</Link>}</div>
    <section className="workspace-panel" aria-label="Employee records">
    <form action="/directory" className="directory-filters">
      <label>Search<input name="search" type="search" defaultValue={query.get('search') ?? ''} maxLength={100}/></label>
      {options && ([
        ['branchId', 'Branch', options.branches], ['departmentId', 'Department', options.departments],
        ['designationId', 'Designation', options.designations],
      ] as const).map(([key, label, items]) =>
        <label key={key}>{label}<select name={key} defaultValue={query.get(key) ?? ''}>
          <option value="">All</option>{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>)}
      <label>Status<select name="status" defaultValue={query.get('status') ?? ''}>
        <option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </select></label>
      <button type="submit">Apply filters</button><Link href="/directory">Clear</Link>
    </form>
    {result.data.length ? <div className="report-table" role="region" aria-label="Employee directory table" tabIndex={0}><table>
      <thead><tr><th scope="col">Employee</th><th scope="col">ID</th>
        {options && <><th scope="col">Branch</th><th scope="col">Department &amp; role</th></>}
        <th scope="col">Joined</th><th scope="col">Status</th></tr></thead>
      <tbody>{result.data.map(item => <tr key={item.id}>
        <td><div className="employee-cell"><span aria-hidden="true" className="workspace-avatar">
          {item.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}
        </span><Link href={'/directory/employees/' + item.id}>{item.name}</Link></div></td>
        <td className="workspace-mono">{item.employeeNumber}</td>
        {options && <><td>{options.branches.find(row => row.id === item.branchId)?.name ?? '—'}</td>
          <td><strong>{options.designations.find(row => row.id === item.designationId)?.name ?? '—'}</strong>
            <span className="workspace-secondary">{options.departments.find(row => row.id === item.departmentId)?.name ?? 'Unassigned'}</span></td></>}
        <td className="workspace-mono">{item.joiningDate ?? '—'}</td>
        <td><span className={`workspace-status ${item.active ? 'is-positive' : ''}`}>{item.active ? 'Active' : 'Inactive'}</span></td>
      </tr>)}</tbody>
    </table></div>
      : <p>No employees match these filters.</p>}
    <nav aria-label="Directory pages">
      {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
      <span>{totalItems ? `Page ${page} of ${totalPages} · ${totalItems} employees` : '0 employees'}</span>
      {page < totalPages && <Link href={pageLink(page + 1)}>Next</Link>}
    </nav>
    </section>
  </>;
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pages } from '../../attendance/components';
import { stamp } from '../../attendance/data';
import { uuid } from '../../directory/data';
import { balances, leaveUser, ledger, safePage } from '../data';

function kind(value: string) {
  return value.toLowerCase().replaceAll('_', ' ');
}
export default async function BalancesPage({ searchParams }: {
  searchParams: Promise<{ employee?: string; type?: string; page?: string }>;
}) {
  await leaveUser();
  const params = await searchParams;
  if ((params.employee && !uuid.test(params.employee)) || (params.type && !uuid.test(params.type))) notFound();
  const employee = params.employee ?? 'me';
  const query = new URLSearchParams(params.type ? { typeId: params.type } : {});
  const [summary, history] = await Promise.all([
    balances(employee), ledger(employee, new URLSearchParams({ ...Object.fromEntries(query), page: safePage(params.page) })),
  ]);
  return <>
    <h1>{employee === 'me' ? 'My leave balance' : 'Employee leave balance'}</h1>
    {!summary.length && <p>No paid leave balances yet.</p>}
    <dl className="profile-fields">{summary.map(row => <div key={row.type.id}>
      <dt>{row.type.name}{!row.type.active && ' (inactive)'}</dt>
      <dd><strong>{row.remaining} days remaining</strong>
        {Object.entries(row.byKind).map(([name, days]) => <p key={name}>{kind(name)}: {days > 0 ? '+' : ''}{days}</p>)}
      </dd>
    </div>)}</dl>
    <h2>Balance history</h2>
    <form action="/leave/balances" className="directory-filters">
      {params.employee && <input type="hidden" name="employee" value={params.employee}/>}
      <label>Leave type<select name="type" defaultValue={params.type ?? ''}>
        <option value="">All types</option>{summary.map(row => <option key={row.type.id} value={row.type.id}>{row.type.name}</option>)}
      </select></label><button>Apply filter</button>
    </form>
    {!history.data.length && <p>No ledger entries match this filter.</p>}
    <ul className="record-list">{history.data.map(row => <li key={row.id}>
      <strong>{summary.find(item => item.type.id === row.typeId)?.type.name ?? 'Leave'} · {kind(row.kind)}</strong>
      <span>{row.days > 0 ? '+' : ''}{row.days} days · {stamp(row.createdAt)}</span><span>{row.reason}</span>
      {row.requestId && <Link href={'/leave/applications/' + row.requestId}>View application</Link>}
    </li>)}</ul>
    <Pages meta={history.pagination} path="/leave/balances" query={new URLSearchParams({
      ...(params.employee && { employee: params.employee }), ...(params.type && { type: params.type }),
    })}/>
  </>;
}

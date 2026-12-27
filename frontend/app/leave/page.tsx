import Link from 'next/link';
import { Pages } from '../attendance/components';
import { applications, leaveUser, safePage, types } from './data';
import { calendarDays, labels } from './rules';

export default async function Applications({ searchParams }: { searchParams: Promise<{ queue?: string; page?: string; from?: string; to?: string }> }) {
  const user = await leaveUser();
  const params = await searchParams;
  const queue = user.role.name !== 'Employee' && params.queue === '1';
  const inRange = params.from && params.to && calendarDays(params.from, params.to);
  const dates = inRange ? { from: params.from!, to: params.to! } : undefined;
  const [result, catalog] = await Promise.all([
    applications(new URLSearchParams({ page: safePage(params.page), ...dates }), queue), types(),
  ]);
  return <>
    <h1>{queue ? 'Leave review queue' : user.role.name === 'Employee' ? 'My applications' : 'Leave applications'}</h1>
    {queue && <p>Only requests at your review stage appear here.</p>}
    {dates && <p>Requests intersecting {dates.from} to {dates.to}. <Link href={queue ? '/leave?queue=1' : '/leave'}>Clear dates</Link></p>}
    {!result.data.length && <p>{queue ? 'Nothing is awaiting your review.' : 'No leave applications yet.'}</p>}
    {result.data.length > 0 && <div className="report-table" role="region" aria-label="Leave applications table" tabIndex={0}><table>
      <thead><tr><th scope="col">Employee &amp; leave type</th><th scope="col">Dates</th><th scope="col">Duration</th><th scope="col">Status</th></tr></thead>
      <tbody>{result.data.map(item => <tr key={item.id}>
        <td><Link href={'/leave/applications/' + item.id}>
          {item.employee.name} · {catalog.find(type => type.id === item.typeId)?.name ?? (item.paid ? 'Paid leave' : 'Unpaid leave')}
        </Link></td>
        <td className="workspace-mono">{item.startDate.slice(0, 10)} – {item.endDate.slice(0, 10)}</td>
        <td>{item.days} {item.days === 1 ? 'day' : 'days'}</td>
        <td><span className="workspace-status" data-status={item.status}>{labels[item.status]}</span></td>
      </tr>)}</tbody>
    </table></div>}
    <Pages meta={result.pagination} path="/leave" query={new URLSearchParams({ ...(queue && { queue: '1' }), ...dates })}/>
  </>;
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReportCell, ReportColumn } from '../../../../shared/api-contracts';
import { Pages } from '../../attendance/components';
import { money } from '../../payroll/data';
import { Filters } from '../components';
import { filters, readOptions, readReport, reportIds, reportsUser } from '../data';
import { PrintReport } from '../print';

function cell(value: ReportCell | undefined, column: ReportColumn) {
  if (value == null) return '—';
  if (typeof value === 'number') {
    if (column.format === 'money') return money(value);
    if (column.format === 'percent') return value + '%';
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && value.endsWith('Z')) return value.replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  return value;
}
export default async function ReportPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, { id }, input] = await Promise.all([reportsUser(), params, searchParams]);
  const payroll = id.startsWith('payroll-');
  const finance = user.role.name === 'Finance';
  if (!reportIds.some(key => key === id) || (finance && !payroll)) notFound();
  const { query, valid, page } = filters(input);
  const path = '/reports/' + id;
  const [options, data] = await Promise.all([readOptions(), valid ? readReport(id, query, page) : null]);
  return <>
    <div className="directory-heading"><h1>{data?.title ?? 'Report filters'}</h1>
      {data && <div className="report-actions">
        {data.pagination.totalItems <= 5000 && <>
          <Link href={path + '/export?' + query}>Export CSV</Link>
          <Link href={path + '/export?' + new URLSearchParams({ ...Object.fromEntries(query), format: 'excel' })}>Excel-friendly CSV</Link>
        </>}
        <PrintReport/>
      </div>}
    </div>
    <Filters path={path} query={query} options={options} finance={finance} payroll={payroll}/>
    {!valid && <p role="alert">Choose an ordered date range of up to 366 days.</p>}
    {id === 'attendance-daily' && query.get('attendanceView') === 'PRESENT' && <p>Showing dates with effective check-ins only.</p>}
    {id === 'attendance-daily' && query.get('attendanceView') === 'LATE' && <p>Showing late arrivals after shift grace only.</p>}
    {id === 'attendance-exceptions' && query.get('attendanceView') === 'PENDING_CORRECTION' && <p>Showing records with pending correction requests only.</p>}
    {id === 'leave-requests' && query.get('leaveView') === 'APPROVED' && <p>Showing approved leave only. Days in range reconcile with the dashboard.</p>}
    {id === 'leave-requests' && query.get('leaveView') === 'PENDING' && <p>Showing leave requests awaiting Manager or HR review.</p>}
    {id === 'attendance-summary' && <p>Present days and percentage are based on recorded work dates with effective check-ins. Scheduled working days and absences are not inferred.</p>}
    {id === 'attendance-late' && <p>Effective check-ins after the recorded shift grace period. Approved corrections are included.</p>}
    {id === 'attendance-daily' && <p>Worked minutes use completed effective punches less the scheduled break. They do not represent approved overtime.</p>}
    {id === 'leave-utilization' && <p>Opening balance is before {query.get('from')}; closing balance is through {query.get('to')} (UTC). Changes are grouped by ledger posting date, not the dates of leave.</p>}
    {payroll && <p>Demo payroll figures. A selected payroll period takes precedence over dates; organizational filters use current assignments and register labels use payroll snapshots.</p>}
    {data && <>
      <p>{payroll && query.has('periodId') ? 'Selected payroll period' : `Report range: ${query.get('from')} through ${query.get('to')}`}
        {' · '}Page {data.pagination.page} of {Math.max(1, data.pagination.totalPages)}</p>
      {data.pagination.totalItems > 5000 && <p>To export, narrow the filters to 5,000 rows or fewer.</p>}
      {!data.data.length ? <p>No records match this selection.</p> : <div className="report-table" role="region" tabIndex={0} aria-label={data.title + ' table'}>
        <table>
          <caption className="sr-only">{data.title}</caption>
          <thead><tr>{data.columns.map(col => <th key={col.key} scope="col">{col.label}</th>)}</tr></thead>
          <tbody>{data.data.map((row, index) => <tr key={index}>
            {data.columns.map(col => <td key={col.key}>{cell(row[col.key], col)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      <Pages meta={data.pagination} path={path} query={query}/>
    </>}
  </>;
}

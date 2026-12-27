import Link from 'next/link';
import { notFound } from 'next/navigation';
import { uuid } from '../../directory/data';
import { stageImport } from '../admin-actions';
import { calendarAdmin, imported, imports } from '../admin-data';
import { Pages } from '../components';
import { stamp } from '../data';
import { AttendanceForm } from '../form';

const explanations: Record<string, string> = {
  INVALID_COLUMNS: 'Expected four CSV fields',
  INVALID_EMPLOYEE_NUMBER: 'Invalid employee number',
  INVALID_WORK_DATE: 'Invalid work date',
  INVALID_PUNCH_INTERVAL: 'Invalid timestamp, order, or future punch',
  EMPLOYEE_UNAVAILABLE: 'Employee unavailable for this company and date',
  WORK_DATE_OR_SHIFT_MISMATCH: 'No shift assignment or punch does not belong to its work date',
  DUPLICATE_EMPLOYEE_DATE: 'Employee and date already appear in this file',
  ALREADY_STAGED: 'These exact punches are already staged',
  MATCHED_ORIGINAL: 'Matched original punches',
  MATCHED_EFFECTIVE: 'Matched effective punches',
  CONFLICT: 'Conflicts with existing punches',
  NO_RECORD: 'No effective punches to match',
};

export default async function ImportsPage({ searchParams }: {
  searchParams: Promise<{ page?: string; batch?: string }>;
}) {
  await calendarAdmin();
  const { page, batch } = await searchParams;
  if (batch && !uuid.test(batch)) notFound();
  const [result, details] = await Promise.all([
    imports(page && /^[1-9]\d{0,5}$/.test(page) ? page : '1'), batch ? imported(batch) : null,
  ]);
  return <>
    <h1>Attendance import review</h1>
    <p>Stage a synthetic UTF-8 CSV for reconciliation only. Staging does not write attendance or affect payroll.</p>
    <section><h2>Upload CSV</h2>
      <p>Use the exact header <code>employeeNumber,workDate,checkIn,checkOut</code>. Supply YYYY-MM-DD work dates and paired ISO timestamps with seconds and offsets. At most 500 rows and 128 KiB.</p>
      <AttendanceForm action={stageImport} label="Stage CSV" resetOnSuccess>
        <label>Source label<input name="source" maxLength={100} required/></label>
        <label>CSV<input type="file" name="file" accept=".csv,text/csv" required/></label>
      </AttendanceForm>
    </section>
    <h2>Import batches</h2>
    {!result.data.length && <p>No batches staged.</p>}
    <ul className="record-list">{result.data.map(row => <li key={row.id}>
      <Link href={'/attendance/imports?batch=' + row.id + '#reconciliation'}>{row.source}</Link>
      <span>{row._count.rows} staged of {row.rowCount} · {stamp(row.createdAt)}</span>
    </li>)}</ul>
    <Pages meta={result.pagination} path="/attendance/imports" query={new URLSearchParams()}/>
    {details && <section id="reconciliation">
      <h2>Reconciliation · {details.source}</h2>
      <p>Results compare against the attendance record at upload time.</p>
      <h3>Staged rows</h3>
      {!details.rows.length && <p>No rows were staged.</p>}
      <ul className="record-list">{details.rows.map(row => <li key={row.rowNumber}>
        <strong>Row {row.rowNumber} · {row.employeeNumber} · {row.workDate.slice(0, 10)}</strong>
        <span>{stamp(row.checkIn)} – {stamp(row.checkOut)}</span><span>{explanations[row.result]}</span>
      </li>)}</ul>
      <h3>Rows not staged</h3>
      {!details.rejected.length && <p>No invalid or duplicate rows.</p>}
      <ul className="record-list">{details.rejected.map(row => <li key={row.rowNumber}>
        <strong>Row {row.rowNumber}</strong><span>{explanations[row.code] ?? row.code}</span>
      </li>)}</ul>
    </section>}
  </>;
}

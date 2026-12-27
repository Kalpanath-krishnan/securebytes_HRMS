import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AttendanceForm } from '../../../attendance/form';
import { stamp } from '../../../attendance/data';
import { uuid } from '../../../directory/data';
import { adjust, removeReversal, reverseAdjustment, step } from '../../actions';
import { Breakdown } from '../../components';
import { canPrepare, money, monthLabel, payrollPreview, payrollRegister, payrollUser, statusLabel } from '../../data';

export default async function RegisterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const user = await payrollUser();
  if (user.role.name === 'Employee') notFound();
  const period = await payrollRegister(id);
  const result = period.reconciliation;
  const prepare = canPrepare(user.role.name);
  const preview = prepare && period.status === 'DRAFT' ? await payrollPreview(id) : undefined;
  const action = prepare && period.status === 'DRAFT' ? 'generate'
    : prepare && period.status === 'PROCESSING' ? 'review'
    : user.role.name === 'Finance' && period.status === 'REVIEWED' ? 'approve'
    : prepare && period.status === 'APPROVED' ? 'lock' : null;
  const labels = { generate: 'Generate payroll', review: 'Mark reviewed', approve: 'Approve payroll', lock: 'Lock payroll' };
  return <>
    <Link href="/payroll">Back to payroll periods</Link>
    <h1>{monthLabel(period)} payroll</h1>
    <p><strong className="workspace-status" data-status={period.status}>{statusLabel[period.status]}</strong> · {period.startDate.slice(0, 10)} – {period.endDate.slice(0, 10)}</p>
    <p>Unpaid leave uses {period.basicBasis ? 'basic' : 'gross'} salary and calendar days. Completed attendance is reported separately; missing punches are not deducted.</p>
    {period.status === 'DRAFT' && <p>Generation snapshots completed attendance, approved corrections, and approved unpaid leave within this month.</p>}
    {preview === null && <p role="alert">Preview unavailable. Check salary coverage, joining dates, and net amounts.</p>}
    {preview && <section><h2>Generation input preview</h2>
      <ul className="record-list">{preview.map(row => <li key={row.id}>
        <strong>{row.employeeSnapshot.name}</strong><span>{row.presentDays} completed attendance days</span>
        <span>{row.unpaidDays} approved unpaid days</span><span>{money(row.net)} estimated net</span>
      </li>)}</ul><p>Generation reads the current inputs again before saving.</p>
    </section>}
    {period.status === 'REVIEWED' && <p>Finance approval is required before locking.</p>}
    {period.lockedAt && <p>Locked {stamp(period.lockedAt)}. To correct an amount, record a reasoned adjustment in a later period; the original remains unchanged.</p>}
    {action && !result.discrepancies.length && <AttendanceForm key={action} action={step.bind(null, id, action)} label={labels[action]} once
      confirmation={labels[action] + '?'} />}
    {period.records.length > 0 && <section>
      <h2>Register reconciliation</h2>
      <p>{result.sourcesAvailable} of {result.total.employees} records include pinned attendance and unpaid-leave dates.
        {result.legacyRecords > 0 && ' Older records are checked against stored totals only.'}</p>
      {result.discrepancies.length ? <p role="alert">The saved components, days, or totals do not reconcile for: {result.discrepancies.join(', ')}.
        Workflow transitions and bank export are unavailable.</p> : <p>Saved components and totals reconcile.</p>}
      <dl className="profile-fields">
        <div><dt>Gross</dt><dd>{money(result.total.gross)}</dd></div>
        <div><dt>Deductions</dt><dd>{money(result.total.deductions)}</dd></div>
        <div><dt>Net adjustments</dt><dd>{money(result.total.adjustment)}</dd></div>
        <div><dt>Net</dt><dd>{money(result.total.net)}</dd></div>
      </dl>
      {period.status === 'LOCKED' && !result.discrepancies.length && <p>
        <a download href={'/payroll/periods/' + id + '/bank-preparation'}>Download bank-preparation CSV</a>
        {' · '}Beneficiary account and IFSC are blank. This is not a bank-ready payment file.
      </p>}
      <h3>Payroll by branch at generation</h3>
      <ul className="record-list">{result.branches.map((branch, index) => <li key={branch.label + index}>
        <strong>{branch.label} · {branch.employees} employees</strong>
        <span>{money(branch.gross)} gross · {money(branch.deductions)} deductions · {money(branch.net)} net</span>
      </li>)}</ul>
    </section>}
    <h2>Payroll register</h2>
    {!period.records.length && <p>No payroll records yet.</p>}
    {period.records.map(row => {
      const candidates = period.reversalCandidates.filter(candidate => candidate.employeeId === row.employeeId);
      return <details className="attendance-detail" key={row.id}>
      <summary><strong>{row.employeeSnapshot.name} · {row.employeeSnapshot.number}</strong>
        <span>{money(row.gross)} gross · {money(row.net)} net</span></summary>
      <Breakdown row={row}/>
      {row.inputSnapshot && <details>
        <summary>Attendance and leave input snapshot</summary>
        <p>Completed attendance: {row.inputSnapshot.attendance.map(item =>
          item.date + (item.approvedRevision ? ' (approved correction ' + item.approvedRevision + ')' : '')).join(', ') || 'None'}</p>
        <p>Chargeable approved unpaid dates: {row.inputSnapshot.unpaidDates.join(', ') || 'None'}</p>
      </details>}
      {row.reversesRecordId && <p>This record offsets an earlier locked manual adjustment. See workflow history for the reason.</p>}
      {prepare && period.status === 'PROCESSING' && !row.reversesRecordId && <AttendanceForm action={adjust.bind(null, id, row.id)} label="Save adjustment">
        <label>Net adjustment (signed INR)<input name="amount" type="number" step="0.01" defaultValue={row.adjustment / 100} required/></label>
        <label>Reason<textarea name="reason" maxLength={500} required/></label>
        <label>Prior locked record reference (optional)<input name="priorRecordId" maxLength={36}/></label>
      </AttendanceForm>}
      {prepare && period.status === 'PROCESSING' && candidates.length > 0 &&
        <AttendanceForm action={reverseAdjustment.bind(null, id, row.id)} label="Stage adjustment reversal"
          confirmation="Offset this earlier manual adjustment in this run? The locked original stays unchanged.">
          <label>Prior locked adjustment<select name="priorRecordId" defaultValue="" required>
            <option value="" disabled>Select a prior adjustment</option>
            {candidates.map(item => <option key={item.id} value={item.id}>
              {monthLabel(item.period)} · {money(item.adjustment)} original · {money(-item.adjustment)} offset
            </option>)}
          </select></label>
          <label>Reversal reason<textarea name="reason" maxLength={500} required/></label>
        </AttendanceForm>}
      {prepare && period.status === 'PROCESSING' && row.reversesRecordId &&
        <AttendanceForm action={removeReversal.bind(null, id, row.id)} label="Remove staged reversal"
          confirmation="Remove this offset from the processing run?">
          <label>Reason<textarea name="reason" maxLength={500} required/></label>
        </AttendanceForm>}
    </details>;
    })}
    <h2>Workflow history</h2>
    <ol className="record-list">{period.events.map(event => <li key={event.id}>
      <strong>{event.action.toLowerCase().replaceAll('_', ' ')}</strong><span>{stamp(event.createdAt)}</span>
      {event.detail?.reason && <span>{event.detail.reason}</span>}
    </li>)}</ol>
  </>;
}

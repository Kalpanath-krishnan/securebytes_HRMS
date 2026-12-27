import Link from 'next/link';
import type { AttendanceSchedule, EmployeeProfile, PaginationMeta } from '../../../shared/api-contracts';
import { AttendanceForm } from './form';
import { submitCorrection } from './actions';

export function EmployeeOptions({ people }: { people: Pick<EmployeeProfile, 'id' | 'name' | 'employeeNumber'>[] }) {
  return people.map(person => <option key={person.id} value={person.id}>
    {person.name} ({person.employeeNumber})
  </option>);
}

export function Schedule({ schedule }: { schedule: AttendanceSchedule }) {
  return <span>{schedule.name} · {schedule.startTime}–{schedule.endTime}
    {schedule.endTime < schedule.startTime ? ' (overnight)' : ''} · {schedule.timeZone}
    {' · '}Grace {schedule.graceMinutes} min · Break {schedule.breakMinutes} min
    {' · '}{schedule.allowRemote ? 'Remote allowed' : 'On-site only'}</span>;
}

export function Pages({ meta, path, query }: { meta: PaginationMeta; path: string; query: URLSearchParams }) {
  function href(page: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    return path + '?' + next;
  }
  return <nav aria-label="Results pages">
    {meta.page > 1 && <Link href={href(meta.page - 1)}>Previous</Link>}
    <span>{meta.totalItems ? `Page ${meta.page} of ${meta.totalPages} · ${meta.totalItems} records` : '0 records'}</span>
    {meta.page < meta.totalPages && <Link href={href(meta.page + 1)}>Next</Link>}
  </nav>;
}

export function CorrectionForm({ employeeId = null, date, checkIn, checkOut }:
  { employeeId?: string | null; date: string; checkIn?: string | null; checkOut?: string | null }) {
  return <AttendanceForm action={submitCorrection.bind(null, employeeId)} label="Submit correction" once>
    <label>Work date<input name="date" type="date" defaultValue={date} required/></label>
    <label>Corrected check-in<input name="checkIn" defaultValue={checkIn ?? ''}
      placeholder="YYYY-MM-DDThh:mm:ss+05:30" required maxLength={35}/></label>
    <label>Corrected checkout (optional)<input name="checkOut" defaultValue={checkOut ?? ''}
      placeholder="YYYY-MM-DDThh:mm:ss+05:30" maxLength={35}/></label>
    <label>Reason<textarea name="reason" required maxLength={500}/></label>
    <p className="attendance-help">Include seconds and a UTC offset in both timestamps, such as +05:30 or Z.</p>
  </AttendanceForm>;
}

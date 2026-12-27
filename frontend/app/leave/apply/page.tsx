import { notFound } from 'next/navigation';
import { AttendanceForm } from '../../attendance/form';
import { apply } from '../actions';
import { leavePreview, leaveUser, types } from '../data';
import { calendarDays, leaveMessages, portions, today } from '../rules';
import { DateFields } from './date-fields';

export default async function ApplyPage({ searchParams }: {
  searchParams: Promise<{ date?: string; startDate?: string; endDate?: string; typeId?: string; portion?: string }>;
}) {
  if ((await leaveUser()).role.name !== 'Employee') notFound();
  const params = await searchParams;
  const value = params.startDate ?? params.date;
  const date = value && calendarDays(value, value) ? value : today();
  const endDate = params.endDate && calendarDays(params.endDate, params.endDate) ? params.endDate : date;
  const ordered = calendarDays(date, endDate);
  const portion = params.portion && Object.hasOwn(portions, params.portion) ? params.portion : 'FULL';
  const options = await types(date);
  const selected = options.find(type => type.id === params.typeId);
  const preview = selected && ordered ? await leavePreview(new URLSearchParams({
    typeId: selected.id, startDate: date, endDate, portion,
  })) : null;
  return <>
    <h1>Apply for leave</h1>
    <form action="/leave/apply" className="directory-filters">
      <DateFields key={date + endDate} date={date} endDate={endDate}/>
      <label>Leave type<select name="typeId" defaultValue={selected?.id ?? ''}>
        <option value="">Show eligible types for the start date</option>
        {options.map(type => <option key={type.id} value={type.id}>{type.name} · {type.paid ? 'Paid' : 'Unpaid'}</option>)}
      </select></label>
      <label>Portion<select name="portion" defaultValue={portion}>
        {Object.entries(portions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <button>Preview request</button>
    </form>
    {!ordered && <p role="alert">The end date cannot precede the start date.</p>}
    {!options.length && <p>No leave types are available for this start date.</p>}
    {params.typeId && !selected && <p role="alert">The chosen type is not eligible on the selected start date.</p>}
    {preview && selected && <section>
      <h2>{selected.name} preview</h2>
      <p>{preview.days} leave days · {date} to {endDate}
        {preview.remaining !== null && <> · {preview.remaining} paid days available</>}</p>
      {preview.holidays.length > 0 && <ul className="record-list">{preview.holidays.map((item, index) =>
        <li key={item.date + index}><strong>{item.date} · {item.name}</strong>
          {item.branchId ? 'Branch holiday' : 'Company holiday'} · {preview.excludedDates.includes(item.date) ? 'Excluded' : 'Counted'}</li>)}</ul>}
      {preview.issues.length > 0 ? <ul role="alert">{preview.issues.map(issue => <li key={issue}>{leaveMessages[issue]}</li>)}</ul> :
        <AttendanceForm key={selected.id + date + endDate + portion} action={apply} label="Submit request" once>
          <input type="hidden" name="typeId" value={selected.id}/>
          <input type="hidden" name="startDate" value={date}/><input type="hidden" name="endDate" value={endDate}/>
          <input type="hidden" name="portion" value={portion}/>
          <label>Reason<textarea name="reason" required maxLength={500}/></label>
        </AttendanceForm>}
    </section>}
  </>;
}

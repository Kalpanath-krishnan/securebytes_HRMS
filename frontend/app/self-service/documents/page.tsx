import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pages } from '../../attendance/components';
import { stamp } from '../../attendance/data';
import { AttendanceForm } from '../../attendance/form';
import { employeeProfile, uuid } from '../../directory/data';
import { archive, upload } from '../actions';
import { documentEvents, documents, safePage, selfServiceUser, staffRole } from '../data';
import { DocumentFile } from './file';

export default async function DocumentsPage({ searchParams }: {
  searchParams: Promise<{ employee?: string; audit?: string; page?: string; auditPage?: string }>;
}) {
  const user = await selfServiceUser(), staff = staffRole(user.role.name);
  const params = await searchParams;
  const { employee, audit } = params;
  if ((employee && (!staff || !uuid.test(employee))) || (audit && (!staff || !uuid.test(audit)))) notFound();
  const query = new URLSearchParams({ page: safePage(params.page), ...(employee && { employeeId: employee }) });
  const [result, selected, events] = await Promise.all([
    documents(query), employee ? employeeProfile(employee) : null,
    audit ? documentEvents(audit, new URLSearchParams({ page: safePage(params.auditPage) })) : null,
  ]);
  const pathname = '/self-service/documents';
  const link = (extra: Record<string, string>) => pathname + '?' + new URLSearchParams({ ...(employee && { employee }), ...extra });
  return <>
    <div className="directory-heading"><h1>{selected ? 'Documents · ' + selected.name : staff ? 'Employee documents' : 'My documents'}</h1>
      {staff && <Link href="/directory">Choose employee in directory</Link>}</div>
    {selected && <section><h2>Upload a document</h2><p>PDF, JPEG or PNG up to 512 KiB. Use synthetic files only.</p>
      <AttendanceForm key={selected.id} action={upload.bind(null, selected.id)} label="Upload document" resetOnSuccess>
        <label>Title<input name="title" required maxLength={120}/></label>
        <DocumentFile/>
        <label className="choice"><input type="checkbox" name="employeeVisible"/>Share with this employee</label>
      </AttendanceForm>
    </section>}
    {!result.data.length && <p>{staff ? 'No documents match this selection.' : 'No documents have been shared with you yet.'}</p>}
    {result.data.map(doc => <details key={doc.id} className="attendance-detail">
      <summary><strong>{doc.title}</strong><span>{doc.archivedAt ? 'Archived' : doc.employeeVisible ? 'Shared' : 'HR only'}</span></summary>
      <p>{staff && <>{doc.employee.name} · </>}{stamp(doc.createdAt)} · {Math.ceil(doc.size / 1024)} KiB</p>
      <nav aria-label={'Actions for ' + doc.title}>
        <a href={pathname + '/' + doc.id + '/download'} download>Download</a>
        {staff && <Link href={link({ audit: doc.id, page: safePage(params.page) }) + '#audit'}>Audit history</Link>}
      </nav>
      {staff && !doc.archivedAt && <AttendanceForm action={archive.bind(null, doc.id)}
        label="Archive document" confirmation="Archive this document and remove employee access?" once>
        <label>Archive reason<textarea name="reason" required maxLength={500}/></label>
      </AttendanceForm>}
    </details>)}
    <Pages meta={result.pagination} path={pathname} query={new URLSearchParams(employee ? { employee } : {})}/>
    {events && audit && <section id="audit"><h2>Document audit</h2>
      {!events.data.length && <p>No audit events recorded.</p>}
      <ul className="record-list">{events.data.map(event => <li key={event.id}>
        <strong>{event.action.toLowerCase()}</strong><span>{event.actor ?? 'Account unavailable'} · {stamp(event.createdAt)}</span>
        {event.reason && <span>{event.reason}</span>}
      </li>)}</ul>
      <nav aria-label="Document audit pages">
        {events.pagination.page > 1 && <Link href={link({ audit, auditPage: String(events.pagination.page - 1) }) + '#audit'}>Previous audit page</Link>}
        <span>Page {events.pagination.page} of {events.pagination.totalPages || 1}</span>
        {events.pagination.page < events.pagination.totalPages &&
          <Link href={link({ audit, auditPage: String(events.pagination.page + 1) }) + '#audit'}>Next audit page</Link>}
      </nav>
    </section>}
  </>;
}

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Announcement, ApiPage } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { Pages } from '../attendance/components';
import { stamp } from '../attendance/data';
import { AttendanceForm } from '../attendance/form';
import WorkspaceShell from '../workspace-shell';
import { archive, publish } from './actions';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

function isPage(value: unknown): value is ApiPage<Announcement> {
  return object(value) && Array.isArray(value.data) && value.data.every(row => object(row)
    && ['id', 'title', 'body', 'publishedAt'].every(key => typeof row[key] === 'string')
    && (row.archivedAt === null || typeof row.archivedAt === 'string'))
    && object(value.pagination) && Object.values(value.pagination).every(Number.isSafeInteger);
}

export default async function Announcements({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await identity();
  const staff = ['Company Admin', 'HR'].includes(user.role.name);
  if (!staff && !['Manager', 'Employee'].includes(user.role.name)) notFound();
  const { page } = await searchParams;
  const result = await authenticatedApi(`announcements?page=${typeof page === 'string' && /^[1-9]\d{0,5}$/.test(page) ? page : '1'}`, isPage);
  if (!result.ok && result.status === 401) redirect('/login');
  if (!result.ok && result.status === 403) notFound();
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory attendance">
    <nav aria-label="Workspace"><Link href="/dashboard">Home</Link></nav>
      <h1>Announcements</h1>
      {!result.ok ? <p role="alert">Announcements are unavailable. Refresh to try again.</p> : <>
        {staff && <details className="attendance-detail"><summary>Publish an announcement</summary>
          <p>Visible to employees and managers in your company. Do not include personal, payroll, or bank details.</p>
          <AttendanceForm action={publish} label="Publish" confirmation="Publish this message to your company?" resetOnSuccess>
            <label>Title<input name="title" maxLength={120} required/></label>
            <label>Message<textarea name="body" maxLength={2000} required/></label>
          </AttendanceForm>
        </details>}
        {!result.data.data.length && <p>No announcements to display.</p>}
        <ul className="record-list">{result.data.data.map(item => <li key={item.id}>
          <strong>{item.title}</strong><span>{stamp(item.publishedAt)}{item.archivedAt && ' · Archived'}</span>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.body}</p>
          {staff && !item.archivedAt && <AttendanceForm action={archive.bind(null, item.id)} label="Archive"
            confirmation="Archive this announcement? Employees and managers will no longer see it." once/>}
        </li>)}</ul>
        <Pages meta={result.data.pagination} path="/announcements" query={new URLSearchParams()}/>
      </>}
    </WorkspaceShell>;
}

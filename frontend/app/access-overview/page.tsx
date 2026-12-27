import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { AccessAuditSummary, AccessHeadcount, ApiPage, ApiSuccess, ScopedTeamMember } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { Pages } from '../attendance/components';
import { stamp } from '../attendance/data';
import WorkspaceShell from '../workspace-shell';
import { overviewTitle } from './roles';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

function hasCounts(value: unknown, keys: string[]) {
  return object(value) && keys.every(key => typeof value[key] === 'number' && Number.isSafeInteger(value[key]) && value[key] >= 0);
}

function isHeadcount(body: unknown): body is ApiSuccess<AccessHeadcount> {
  return object(body) && hasCounts(body.data, ['active', 'inactive']);
}

function isAudit(body: unknown): body is ApiSuccess<AccessAuditSummary> {
  return object(body) && object(body.data) && typeof body.data.from === 'string' && typeof body.data.to === 'string'
    && hasCounts(body.data, ['assignmentEvents', 'uploads', 'downloads', 'archives']);
}

function isRoster(body: unknown): body is ApiPage<ScopedTeamMember> {
  return object(body) && Array.isArray(body.data) && body.data.every(member => object(member)
    && typeof member.name === 'string' && typeof member.employeeNumber === 'string'
    && (member.designation === null || (object(member.designation) && typeof member.designation.name === 'string')))
    && hasCounts(body.pagination, ['page', 'pageSize', 'totalItems', 'totalPages']);
}

async function read<T>(path: `access-overview/${string}`, valid: (body: unknown) => body is T) {
  const result = await authenticatedApi(path, valid);
  if (result.ok) return result.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Overview service unavailable');
}

async function Overview({ role, page }: { role: string; page: string }) {
  if (role === 'Director/CEO') {
    const { data } = await read('access-overview/headcount', isHeadcount);
    return <dl className="profile-fields">
      <div><dt>Total employees</dt><dd>{data.active + data.inactive}</dd></div>
      <div><dt>Active employees</dt><dd>{data.active}</dd></div>
      <div><dt>Inactive employees</dt><dd>{data.inactive}</dd></div>
    </dl>;
  }
  if (role === 'Auditor') {
    const { data } = await read('access-overview/audit', isAudit);
    return <>
      <p>Recorded company activity from {stamp(data.from)} to {stamp(data.to)}.</p>
      <dl className="profile-fields">
        <div><dt>Employee assignment events</dt><dd>{data.assignmentEvents}</dd></div>
        <div><dt>Document uploads</dt><dd>{data.uploads}</dd></div>
        <div><dt>Document downloads</dt><dd>{data.downloads}</dd></div>
        <div><dt>Document archives</dt><dd>{data.archives}</dd></div>
      </dl>
    </>;
  }
  const roster = await read(`access-overview/team?page=${page}`, isRoster);
  return <>
    <p>Active direct reports in your current {role === 'Branch Manager' ? 'branch' : 'department'}.</p>
    {!roster.data.length && <p>No direct reports match your current assignment.</p>}
    <ul className="record-list">{roster.data.map(person => <li key={person.employeeNumber}>
      <strong>{person.name}</strong><span>{person.employeeNumber}</span><span>{person.designation?.name ?? 'No designation'}</span>
    </li>)}</ul>
    <Pages meta={roster.pagination} path="/access-overview" query={new URLSearchParams()}/>
  </>;
}

export default async function AccessOverview({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await identity();
  const title = overviewTitle(user.role.name);
  if (!title) notFound();
  const { page } = await searchParams;
  return <WorkspaceShell company={user.company.name} role={user.role.name} className="directory attendance">
    
      <nav aria-label="Workspace"><Link href="/dashboard">Home</Link></nav>
      <h1>{title}</h1>
      <Overview role={user.role.name} page={typeof page === 'string' && /^[1-9]\d{0,5}$/.test(page) ? page : '1'}/>
    </WorkspaceShell>;
}

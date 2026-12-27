import Link from 'next/link';
import { notFound } from 'next/navigation';
import { identity } from '../../../api';
import { saveOrganization } from '../../actions';
import { canManage, companyProfile, kinds, labels, organizationItems } from '../../data';
import { SaveForm, StatusField } from '../../forms';

export default async function OrganizationPage({ params, searchParams }:
  { params: Promise<{ kind: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { kind } = await params;
  const { edit } = await searchParams;
  const { role } = await identity();
  if (kind === 'company') {
    if (role.name !== 'Company Admin') notFound();
    const item = await companyProfile();
    return <><h1>{labels.company}</h1>
      <SaveForm action={saveOrganization.bind(null, 'company', null)}>
        <label>Company name<input name="name" defaultValue={item.name} maxLength={120} required/></label>
      </SaveForm></>;
  }

  const type = kinds.find(item => item === kind);
  if (!type || !canManage(role.name)) notFound();
  const items = await organizationItems(type);
  const item = edit ? items.find(row => row.id === edit) : undefined;
  if (edit && !item) notFound();
  const href = '/directory/organization/' + type;
  return <>
    <h1>{labels[type]}</h1>
    {items.length === 0 ? <p>No records yet.</p> :
      <ul className="record-list">{items.map(row =>
        <li key={row.id}><strong>{row.name}</strong><span>{row.active ? 'Active' : 'Inactive'}</span>
          <Link href={href + '?edit=' + row.id}>Edit <span className="sr-only">{row.name}</span></Link></li>)}</ul>}
    <section>
      <h2>{item ? 'Edit record' : 'Create record'}</h2>
      <SaveForm key={item?.id ?? 'new'} wasActive={item?.active}
        action={saveOrganization.bind(null, type, item?.id ?? null)}
        submit={item ? 'Save changes' : 'Create record'}>
        <label>Name<input name="name" defaultValue={item?.name} maxLength={120} required/></label>
        <StatusField active={item?.active}/>
      </SaveForm>
      {item && <Link href={href}>Create another record</Link>}
    </section>
  </>;
}

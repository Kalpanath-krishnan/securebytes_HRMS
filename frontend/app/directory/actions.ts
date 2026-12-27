'use server';
import { revalidatePath } from 'next/cache';
import { directoryApi } from '../api';
import { company, employee, envelope, kinds, organization, uuid, type Kind } from './data';

export type FormState = { message: string; success?: boolean; id?: string };
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

function failure(status: number, conflict: string): FormState {
  if (status === 401) return { message: 'Session expired. Sign in again.' };
  if (status === 403 || status === 404) return { message: 'This record is unavailable to your account.' };
  if (status === 400) return { message: 'Check the fields and choose valid active assignments.' };
  if (status === 409) return { message: conflict };
  return { message: 'The directory is unavailable. Try again.' };
}

export async function saveOrganization(kind: Kind | 'company', id: string | null,
  _: FormState, form: FormData): Promise<FormState> {
  if (!(kind === 'company' || kinds.includes(kind)) || (id && !uuid.test(id)))
    return failure(400, '');
  const name = field(form, 'name');
  if (!name || name.length > 120) return { message: 'Enter a name of 1–120 characters.' };
  const payload = kind === 'company' ? { name } : { name, active: field(form, 'active') === 'true' };
  try {
    const response = await directoryApi(
      `organization/${kind}${id ? '/' + id : ''}`,
      envelope(kind === 'company' ? company : organization),
      id || kind === 'company' ? 'PUT' : 'POST', payload,
    );
    if (!response.ok) return failure(response.status,
      'Unable to save. Reassign active employees before deactivating, or retry a concurrent edit.');
    revalidatePath('/directory', 'layout');
    return { success: true, message: id || kind === 'company' ? 'Changes saved.' : 'Record created.' };
  } catch {
    return failure(500, '');
  }
}

export async function saveEmployee(id: string | null, _: FormState, form: FormData): Promise<FormState> {
  if (id && !uuid.test(id)) return failure(400, '');
  const payload = {
    employeeNumber: field(form, 'employeeNumber'), firstName: field(form, 'firstName'),
    lastName: field(form, 'lastName'), workEmail: field(form, 'workEmail'),
    employmentType: field(form, 'employmentType'), joiningDate: field(form, 'joiningDate'),
    phone: field(form, 'phone') || null, branchId: field(form, 'branchId') || null,
    departmentId: field(form, 'departmentId') || null, designationId: field(form, 'designationId') || null,
    managerId: field(form, 'managerId') || null, active: field(form, 'active') === 'true',
  };
  try {
    const response = await directoryApi(`employees${id ? '/' + id : ''}`, envelope(employee),
      id ? 'PUT' : 'POST', payload);
    if (!response.ok) return failure(response.status,
      'Unable to save. Check for a duplicate employee number or active direct reports, then retry.');
    revalidatePath('/directory', 'layout');
    return { success: true, message: id ? 'Employee saved.' : 'Employee created.', id: response.data.data.id };
  } catch {
    return failure(500, '');
  }
}

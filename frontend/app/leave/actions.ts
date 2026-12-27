'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { authenticatedApi } from '../api';
import { envelope, uuid } from '../directory/data';
import { calendarDays, leaveMessages, portions } from './rules';

type State = { message: string; success?: boolean };
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const idResult = (v: unknown): v is { id: string } =>
  !!v && typeof v === 'object' && 'id' in v && typeof v.id === 'string' && uuid.test(v.id);

async function save(path: string, input: object, message: string, conflict: string, method = 'POST'): Promise<State & { id?: string }> {
  try {
    const response = await authenticatedApi(`leave/${path}`, envelope(idResult), method, input);
    if (response.ok) {
      revalidatePath('/leave', 'layout');
      return { message, success: true, id: response.data.data.id };
    }
    if (response.status === 401) return { message: 'Session expired. Sign in again.' };
    if (response.status === 403 || response.status === 404) return { message: 'This action or record is unavailable to your account.' };
    if ('code' in response && response.code && Object.hasOwn(leaveMessages, response.code))
      return { message: leaveMessages[response.code as keyof typeof leaveMessages] };
    if (response.status === 400) return { message: 'Check the dates and required fields. The selected type or policy may no longer be eligible.' };
    if (response.status === 409) return { message: conflict };
  } catch {
    return { message: 'Could not reach the leave service. Refresh before retrying.' };
  }
  return { message: 'Leave service unavailable. Refresh before retrying.' };
}
export async function apply(_: State, form: FormData) {
  const typeId = field(form, 'typeId'), startDate = field(form, 'startDate'), endDate = field(form, 'endDate');
  const reason = field(form, 'reason');
  const portion = field(form, 'portion') || 'FULL';
  if (!uuid.test(typeId) || !calendarDays(startDate, endDate) || !reason || !Object.hasOwn(portions, portion))
    return { message: 'Choose a leave type, valid start and end dates, and enter a reason.' };
  const result = await save('applications', { typeId, startDate, endDate, reason, portion }, 'Leave request submitted.',
    'Cannot submit: check for overlapping leave, insufficient paid balance, or a missing eligible Manager.');
  if (result.id) redirect(`/leave/applications/${result.id}?submitted=1`);
  return result;
}
export async function review(id: string, _: State, form: FormData) {
  const decision = field(form, 'decision'), reason = field(form, 'reason');
  if (!uuid.test(id) || !['APPROVE', 'REJECT'].includes(decision) || !reason)
    return { message: 'Choose a decision and enter a reason.' };
  return save('applications/' + id + '/decision', { decision, reason }, 'Decision recorded.',
    'This request changed or the available paid balance is insufficient. Refresh before retrying.');
}
export async function cancel(id: string, _: State, form: FormData) {
  const reason = field(form, 'reason');
  if (!uuid.test(id) || !reason) return { message: 'Enter a cancellation reason.' };
  return save('applications/' + id + '/cancel', { reason }, 'Leave cancelled.',
    'This request changed or is already cancelled. Refresh to check its status.');
}
export async function configuration(kind: 'types' | 'holidays', id: string | null, _: State, form: FormData) {
  if (!['types', 'holidays'].includes(kind) || (id && !uuid.test(id))) return { message: 'Invalid record.' };
  const name = field(form, 'name'), date = field(form, 'date');
  if (!name || (kind === 'holidays' && !calendarDays(date, date))) return { message: 'Enter a name and valid date where required.' };
  return save(kind + (id ? '/' + id : ''), {
    name, description: field(form, 'description') || null, active: field(form, 'active') === 'true',
    ...(kind === 'holidays' ? { date } : id ? {} : { paid: field(form, 'paid') === 'true' }),
  }, kind === 'types' ? 'Leave type saved.' : 'Holiday saved.',
  'The name is already in use or another change was made. Refresh before retrying.', id ? 'PUT' : 'POST');
}
export async function appendPolicy(id: string, _: State, form: FormData) {
  const effectiveFrom = field(form, 'effectiveFrom'), approval = field(form, 'approval');
  if (!uuid.test(id) || !calendarDays(effectiveFrom, effectiveFrom) || !['MANAGER', 'MANAGER_THEN_HR'].includes(approval))
    return { message: 'Enter an effective date and approval workflow.' };
  return save('types/' + id + '/policies', {
    effectiveFrom, approval, employmentType: field(form, 'employmentType') || null,
    allowCarryForward: form.get('allowCarryForward') === 'on',
    allowHalfDay: form.get('allowHalfDay') === 'on',
    excludeHolidays: form.get('excludeHolidays') === 'on',
  }, 'Policy version added.', 'That effective date is already in use. Refresh and choose another date.');
}

export async function assignBranchPolicy(id: string, _: State, form: FormData) {
  const branchId = field(form, 'branchId'), policyId = field(form, 'policyId'), effectiveFrom = field(form, 'effectiveFrom');
  if (!uuid.test(id) || !uuid.test(branchId) || !uuid.test(policyId) || !calendarDays(effectiveFrom, effectiveFrom))
    return { message: 'Choose an active branch, policy version and effective date.' };
  return save('types/' + id + '/branch-policies', { branchId, policyId, effectiveFrom },
    'Branch policy assigned.', 'This assignment conflicts with the latest branch policy.');
}

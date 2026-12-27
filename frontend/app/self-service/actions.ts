'use server';
import { revalidatePath } from 'next/cache';
import { authenticatedApi } from '../api';
import { envelope, uuid } from '../directory/data';

type State = { message: string; success?: boolean };
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const idResult = (v: unknown): v is { id: string } =>
  !!v && typeof v === 'object' && 'id' in v && typeof v.id === 'string';

async function save(path: string, input: object, success: string, invalid: string, conflict: string): Promise<State> {
  try {
    const result = await authenticatedApi(`self-service/${path}`, envelope(idResult), 'POST', input);
    if (result.ok) {
      revalidatePath('/self-service', 'layout');
      if (path.endsWith('/decision')) revalidatePath('/directory', 'layout');
      return { success: true, message: success };
    }
    if (result.status === 401) return { message: 'Your session expired. Sign in again.' };
    if ([403, 404].includes(result.status)) return { message: 'This record or action is unavailable to your account.' };
    if ([400, 413].includes(result.status)) return { message: invalid };
    if (result.status === 409) return { message: conflict };
  } catch {
    return { message: 'Could not reach self-service. Refresh before retrying.' };
  }
  return { message: 'The change could not be saved. Refresh before retrying.' };
}

export async function upload(id: string, _: State, form: FormData) {
  const file = form.get('file'), title = text(form, 'title');
  if (!uuid.test(id) || !title || !(file instanceof File) || file.size < 1 || file.size > 512 * 1024)
    return { message: 'Enter a title and choose a non-empty PDF, PNG or JPEG up to 512 KiB.' };
  const data = new FormData();
  data.set('title', title);
  data.set('employeeVisible', form.get('employeeVisible') === 'on' ? 'true' : 'false');
  data.set('file', file, 'upload');
  return save('employees/' + id + '/documents', data, 'Document uploaded.',
    'Choose a PDF, PNG or JPEG of up to 512 KiB and enter a title.', 'The upload conflicted with another change.');
}

export async function archive(id: string, _: State, form: FormData) {
  const reason = text(form, 'reason');
  if (!uuid.test(id) || !reason) return { message: 'Enter an archive reason.' };
  return save('documents/' + id + '/archive', { reason }, 'Document archived.',
    'Enter a valid archive reason.', 'This document is already archived or changed. Refresh before retrying.');
}

export async function requestPhone(_: State, form: FormData) {
  const phone = text(form, 'phone'), reason = text(form, 'reason');
  if (!/^\+?[0-9][0-9 ()-]{4,29}$/.test(phone) || !reason)
    return { message: 'Enter a valid new phone number and a reason.' };
  return save('phone-changes', { phone, reason }, 'Phone change submitted.',
    'Enter a different valid phone number and a reason.', 'There is already a pending phone change.');
}

export async function reviewPhone(id: string, _: State, form: FormData) {
  const decision = text(form, 'decision'), reason = text(form, 'reason');
  if (!uuid.test(id) || !reason || !['APPROVED', 'REJECTED'].includes(decision))
    return { message: 'Choose a decision and enter a reason.' };
  return save('phone-changes/' + id + '/decision', { decision, reason }, 'Decision recorded.',
    'Check the decision and reason.', 'The request was resolved, the employee is inactive, or the phone changed. Refresh; reject a stale request before resubmission.');
}

export async function requestProfileChange(kind: 'NAME' | 'WORK_EMAIL', _: State, form: FormData) {
  const reason = text(form, 'reason');
  if (!['NAME', 'WORK_EMAIL'].includes(kind) || !reason) return { message: 'Enter the requested details and a reason.' };
  return save('profile-changes', { field: kind, reason, ...(kind === 'NAME'
    ? { firstName: text(form, 'firstName'), lastName: text(form, 'lastName') } : { workEmail: text(form, 'workEmail') }) },
  'Profile change submitted.', 'Enter different, valid profile details and a reason.',
  'A request for this field is already pending.');
}

export async function decideProfileChange(id: string, _: State, form: FormData) {
  const decision = text(form, 'decision'), reason = text(form, 'reason');
  if (!uuid.test(id) || !['APPROVED', 'REJECTED'].includes(decision) || !reason)
    return { message: 'Choose a decision and enter a reason.' };
  return save(`profile-changes/${id}/decision`, { decision, reason }, 'Profile decision recorded.',
    'Check the decision and reason.', 'This request was resolved or the profile changed. Reject a stale request before resubmission.');
}

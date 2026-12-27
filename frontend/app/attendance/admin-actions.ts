'use server';
import { revalidatePath } from 'next/cache';
import { authenticatedApi } from '../api';
import { envelope, uuid } from '../directory/data';
import { isDate } from './data';

type State = { message: string; success?: boolean };
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const id = (v: unknown): v is { id: string } =>
  !!v && typeof v === 'object' && 'id' in v && typeof v.id === 'string';

async function save(path: string, input: object, message: string, invalid: string): Promise<State> {
  try {
    const res = await authenticatedApi(`attendance/${path}`, envelope(id), 'POST', input);
    if (res.ok) {
      revalidatePath('/attendance', 'layout');
      return { success: true, message };
    }
    if (res.status === 401) return { message: 'Session expired. Sign in again.' };
    if (res.status === 403 || res.status === 404) return { message: 'This action or record is unavailable to your account.' };
    if (res.status === 400 || res.status === 413) return { message: invalid };
    if (res.status === 409) return { message: 'Another change conflicted with this one. Refresh before retrying.' };
  } catch {
    return { message: 'Attendance is unavailable. Refresh before retrying.' };
  }
  return { message: 'Could not save. Refresh before retrying.' };
}
export async function configureDate(branch: string, _: State, form: FormData) {
  const date = text(form, 'date'), kind = text(form, 'kind'), reason = text(form, 'reason');
  if (!uuid.test(branch) || !isDate(date) || !['WORKDAY', 'HOLIDAY', 'OFF_DAY'].includes(kind) || !reason)
    return { message: 'Choose a branch, date and kind, and enter a reason.' };
  return save('calendar/' + branch, { date, kind, reason }, 'Calendar revision saved.', 'Check the date, kind and reason.');
}
export async function stageImport(_: State, form: FormData) {
  const source = text(form, 'source'), file = form.get('file');
  const invalid = 'Enter a source and use the required UTF-8 CSV header, up to 500 rows and 128 KiB.';
  if (!source || !(file instanceof File) || !file.size || file.size > 128 * 1024) return { message: invalid };
  const input = new FormData();
  input.set('source', source);
  input.set('file', file, 'attendance.csv');
  return save('imports', input, 'Batch staged. Open it below to see reconciliation and invalid rows.', invalid);
}

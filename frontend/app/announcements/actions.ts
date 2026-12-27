'use server';

import { revalidatePath } from 'next/cache';
import { authenticatedApi } from '../api';
import type { AttendanceFormState } from '../attendance/actions';
import { uuid } from '../directory/data';

async function save(path: `announcements${string}`, input: object, success: string): Promise<AttendanceFormState> {
  try {
    const result = await authenticatedApi(path, (value): value is { data: object } =>
      !!value && typeof value === 'object' && 'data' in value && !!value.data && typeof value.data === 'object', 'POST', input);
    if (result.ok) {
      revalidatePath('/announcements');
      return { success: true, message: success };
    }
    if (result.status === 401) return { message: 'Your session expired. Sign in again.' };
    if (result.status === 403 || result.status === 404) return { message: 'This action is unavailable to your account.' };
    if (result.status === 409) return { message: 'This announcement is already archived. Refresh the page.' };
  } catch {
    return { message: 'Could not reach announcements. Refresh before retrying.' };
  }
  return { message: 'Could not save the announcement.' };
}

export async function publish(_: AttendanceFormState, form: FormData) {
  const title = String(form.get('title') ?? '').trim(), body = String(form.get('body') ?? '').trim();
  if (!title || title.length > 120 || !body || body.length > 2000)
    return { message: 'Enter a title of up to 120 characters and a message of up to 2,000 characters.' };
  return save('announcements', { title, body }, 'Announcement published.');
}

export async function archive(id: string) {
  if (!uuid.test(id)) return { message: 'Announcement unavailable.' };
  return save(`announcements/${id}/archive`, {}, 'Announcement archived.');
}

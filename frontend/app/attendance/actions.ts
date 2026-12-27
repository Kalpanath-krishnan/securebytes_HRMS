'use server';
import { revalidatePath } from 'next/cache';
import { authenticatedApi } from '../api';
import { envelope, uuid } from '../directory/data';
import { assignment, attendanceRecord, isDate, shift } from './data';

export type AttendanceFormState = { message: string; success?: boolean };
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const identifier = (value: unknown): value is { id: string } =>
  !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string';

async function mutation<T>(path: Parameters<typeof authenticatedApi>[0],
  validate: (value: unknown) => value is T, method: 'POST' | 'PUT', input: object,
  success: string, badRequest: string, conflict: string): Promise<AttendanceFormState> {
  try {
    const result = await authenticatedApi(path, envelope(validate), method, input);
    if (result.ok) {
      revalidatePath('/attendance', 'layout');
      return { success: true, message: success };
    }
    if (result.status === 401) return { message: 'Your session expired. Sign in again.' };
    if (result.status === 403 || result.status === 404) return { message: 'This action or record is not available to your account.' };
    if (result.status === 400) return { message: badRequest };
    if (result.status === 409) return { message: conflict };
  } catch {
    return { message: 'Could not reach attendance. Refresh before retrying.' };
  }
  return { message: 'Attendance is unavailable. Refresh before retrying.' };
}

export async function punch(kind: 'check-in' | 'check-out', _: AttendanceFormState, form: FormData) {
  if (kind !== 'check-in' && kind !== 'check-out') return { message: 'Unknown punch action.' };
  const input = kind === 'check-in' ? {
    remote: form.get('remote') === 'on', notes: field(form, 'notes') || undefined,
  } : {};
  return mutation(`attendance/${kind}`, attendanceRecord, 'POST', input,
    kind === 'check-in' ? 'Check-in recorded by the server.' : 'Checkout recorded by the server.',
    'Check your shift assignment and remote permission.',
    'This punch cannot be recorded. Refresh to check the current session or request a correction.');
}

export async function submitCorrection(employeeId: string | null, _: AttendanceFormState, form: FormData) {
  if (employeeId && !uuid.test(employeeId)) return { message: 'Select a valid employee.' };
  const date = field(form, 'date');
  const checkIn = field(form, 'checkIn');
  const checkOut = field(form, 'checkOut') || null;
  const reason = field(form, 'reason');
  const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
  if (!isDate(date) || !instant.test(checkIn) || (checkOut && !instant.test(checkOut)) || !reason)
    return { message: 'Enter a work date, reason, and timestamps with seconds and a UTC offset.' };
  return mutation(employeeId ? `attendance/corrections/employee/${employeeId}` : 'attendance/corrections',
    identifier, 'POST', { date, checkIn, checkOut, reason }, 'Correction submitted for review.',
    'Check the work date, assigned shift, and timestamp order. Future punches are not permitted.',
    'A correction is already pending or attendance changed. Refresh before retrying.');
}

export async function decide(id: string, _: AttendanceFormState, form: FormData) {
  const decision = field(form, 'decision'), reason = field(form, 'reason');
  if (!uuid.test(id) || !['APPROVED', 'REJECTED'].includes(decision) || !reason)
    return { message: 'Choose a decision and enter a reason.' };
  return mutation(`attendance/corrections/${id}/decision`, identifier, 'POST', { decision, reason },
    'Decision recorded.', 'Check the decision and reason.',
    'This request is already resolved or its baseline changed. Refresh; reject a stale request before proposing a replacement.');
}

export async function saveShift(id: string | null, _: AttendanceFormState, form: FormData) {
  if (id && !uuid.test(id)) return { message: 'Invalid shift.' };
  return mutation(id ? `shifts/${id}` : 'shifts', shift, id ? 'PUT' : 'POST', {
    name: field(form, 'name'), startTime: field(form, 'startTime'), endTime: field(form, 'endTime'),
    timeZone: field(form, 'timeZone'), graceMinutes: Number(field(form, 'graceMinutes')),
    breakMinutes: Number(field(form, 'breakMinutes')), allowRemote: form.get('allowRemote') === 'on',
    active: field(form, 'active') === 'true',
  }, 'Shift saved.', 'Check the IANA timezone, times, and grace and break durations.',
  'The shift changed while you were editing. Refresh before retrying.');
}

export async function assignShift(employeeId: string, _: AttendanceFormState, form: FormData) {
  const shiftId = field(form, 'shiftId'), effectiveFrom = field(form, 'effectiveFrom');
  if (!uuid.test(employeeId) || !uuid.test(shiftId) || !isDate(effectiveFrom))
    return { message: 'Select a shift and effective date.' };
  return mutation(`shifts/assignments/${employeeId}`, assignment, 'POST', { shiftId, effectiveFrom },
    'Shift assignment saved.', 'Choose an active shift and a valid, non-backdated work date.',
    'An assignment already exists for that date or changed while you were editing.');
}

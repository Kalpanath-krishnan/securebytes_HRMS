'use server';
import { revalidatePath } from 'next/cache';
import { authenticatedApi } from '../api';
import { envelope, uuid } from '../directory/data';

type State = { message: string; success?: boolean };
const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
function paise(value: string) {
  if (!/^-?\d{1,8}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  return (value.startsWith('-') ? -1 : 1) * (Number(whole) * 100 + Number(fraction.padEnd(2, '0')));
}
const valid = (value: unknown): value is { id: string } =>
  !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string';

async function save(path: string, method: 'POST' | 'PUT', data?: object): Promise<State> {
  try {
    const result = await authenticatedApi(`payroll/${path}`, envelope(valid), method, data);
    if (result.ok) {
      revalidatePath('/payroll', 'layout');
      return { message: 'Payroll change saved.', success: true };
    }
    if (result.status === 401) return { message: 'Session expired. Sign in again.' };
    if (result.status === 403 || result.status === 404) return { message: 'This action or record is not available to your account.' };
    if (result.status === 409) return { message: 'Another change, duplicate entry, or an invalid payroll stage prevented this action.' };
    if (result.status === 400) return { message: path.endsWith('/generate')
      ? 'Check that all active employees have one salary assignment covering the full month, no mid-month joiners, and non-negative net pay.'
      : 'Check the dates, required fields, and amounts.' };
  } catch {
    return { message: 'Payroll is unavailable. Refresh before retrying.' };
  }
  return { message: 'Payroll could not be saved.' };
}
export async function createPeriod(_: State, form: FormData) {
  return save('periods', 'POST', { year: Number(text(form, 'year')), month: Number(text(form, 'month')), basicBasis: text(form, 'basis') === 'basic' });
}
export async function step(id: string, action: 'generate' | 'review' | 'approve' | 'lock') {
  if (!uuid.test(id) || !['generate', 'review', 'approve', 'lock'].includes(action)) return { message: 'Invalid action.' };
  return save('periods/' + id + '/' + action, 'POST');
}
export async function adjust(id: string, recordId: string, _: State, form: FormData) {
  const amount = paise(text(form, 'amount')), reason = text(form, 'reason');
  const priorRecordId = text(form, 'priorRecordId') || undefined;
  if (!uuid.test(id) || !uuid.test(recordId) || amount === null || !reason || (priorRecordId && !uuid.test(priorRecordId)))
    return { message: 'Enter a signed amount and reason.' };
  return save('periods/' + id + '/records/' + recordId + '/adjustment', 'PUT', { amount, reason, priorRecordId });
}
export async function reverseAdjustment(id: string, recordId: string, _: State, form: FormData) {
  const priorRecordId = text(form, 'priorRecordId'), reason = text(form, 'reason');
  if (!uuid.test(id) || !uuid.test(recordId) || !uuid.test(priorRecordId) || !reason)
    return { message: 'Select a prior adjustment and enter a reason.' };
  return save('periods/' + id + '/records/' + recordId + '/adjustment-reversal', 'POST', { priorRecordId, reason });
}
export async function removeReversal(id: string, recordId: string, _: State, form: FormData) {
  const reason = text(form, 'reason');
  if (!uuid.test(id) || !uuid.test(recordId) || !reason) return { message: 'Enter a reason.' };
  return save('periods/' + id + '/records/' + recordId + '/adjustment-reversal/cancel', 'POST', { reason });
}
export async function createStructure(_: State, form: FormData) {
  const keys = ['basic', 'hra', 'otherEarnings', 'fixedDeductions', 'employerContribution'];
  const values = keys.map(key => paise(text(form, key)));
  if (values.some(value => value === null || value < 0)) return { message: 'Enter non-negative amounts in INR.' };
  return save('structures', 'POST', { name: text(form, 'name'), effectiveFrom: text(form, 'effectiveFrom'),
    ...Object.fromEntries(keys.map((key, index) => [key, values[index]])) });
}
export async function activate(id: string, active: boolean) {
  if (!uuid.test(id)) return { message: 'Invalid salary template.' };
  return save('structures/' + id + '/active', 'PUT', { active });
}
export async function assign(_: State, form: FormData) {
  const employeeId = text(form, 'employeeId'), structureId = text(form, 'structureId');
  if (!uuid.test(employeeId) || !uuid.test(structureId)) return { message: 'Select an employee and template.' };
  return save('assignments', 'POST', { employeeId, structureId, from: text(form, 'from'), to: text(form, 'to') || undefined });
}

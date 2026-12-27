export function calendarDays(from: string, to: string): number | null {
  function timestamp(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? +date : NaN;
  }
  const days = (timestamp(to) - timestamp(from)) / 86_400_000 + 1;
  return Number.isInteger(days) && days > 0 ? days : null;
}
export const labels = { PENDING_MANAGER: 'Awaiting Manager', PENDING_HR: 'Awaiting HR / Company Admin',
  APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };
export const pending = (status: string) => status === 'PENDING_MANAGER' || status === 'PENDING_HR';
export const today = () => new Date().toISOString().slice(0, 10);
import type { LeaveErrorCode } from '../../../shared/api-contracts';

export const leaveMessages: Record<LeaveErrorCode, string> = {
  LEAVE_INELIGIBLE: 'This type, date or portion is not eligible. Half-days require an enabled paid policy and one non-excluded date.',
  LEAVE_OVERLAP: 'This request has overlapping leave in the selected dates or half-day.',
  LEAVE_INSUFFICIENT_BALANCE: 'Insufficient paid leave balance for this duration.',
  LEAVE_APPROVER_UNAVAILABLE: 'No eligible Manager is available to review this request.',
};
export const portions = { FULL: 'Full day(s)', AM: 'Morning half-day', PM: 'Afternoon half-day' };


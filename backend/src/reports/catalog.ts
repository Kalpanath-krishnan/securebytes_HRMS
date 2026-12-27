import type { ReportColumn } from '../../../shared/api-contracts';

const col = (key: string, label: string, format?: ReportColumn['format']): ReportColumn => ({ key, label, format });
const person = [col('number', 'Employee number'), col('employee', 'Employee')];
const placement = [col('branch', 'Branch'), col('department', 'Department'), col('designation', 'Designation')];
const date = col('date', 'Work date');
const pay = [col('gross', 'Gross (INR)', 'money'), col('deductions', 'Deductions (INR)', 'money'), col('net', 'Net (INR)', 'money')];
const month = col('month', 'Payroll period');
export const catalog = {
  employees: { title: 'Employee directory', columns: [...person, ...placement, col('joined', 'Joining date'),
    col('employmentType', 'Employment type'), col('status', 'Status'), col('manager', 'Manager')] },
  distribution: { title: 'Employee distribution', columns: [col('category', 'Dimension'), col('name', 'Group'), col('count', 'Employees')] },
  joinings: { title: 'Employee joinings', columns: [...person, ...placement, col('joined', 'Joining date'), col('status', 'Status')] },
  'attendance-summary': { title: 'Monthly attendance', columns: [...person, col('month', 'Work month'),
    col('working', 'Scheduled working days'), col('present', 'Recorded present days'), col('absent', 'Absent days'),
    col('late', 'Late arrivals'), col('early', 'Early departures'), col('rate', 'Observed presence', 'percent')] },
  'attendance-daily': { title: 'Daily attendance', columns: [...person, date, col('checkIn', 'Effective check-in (UTC)'),
    col('checkOut', 'Effective checkout (UTC)'), col('source', 'Source'), col('correction', 'Latest correction'),
    col('status', 'Attendance status'), col('lateMinutes', 'Late minutes'), col('workedMinutes', 'Worked minutes (net of break)')] },
  'attendance-late': { title: 'Late arrivals', columns: [...person, date,
    col('checkIn', 'Effective check-in (UTC)'), col('lateMinutes', 'Minutes after grace'), col('correction', 'Latest correction')] },
  'attendance-exceptions': { title: 'Attendance exceptions', columns: [...person, date, col('status', 'Punch status'),
    col('pending', 'Pending corrections'), col('approved', 'Approved corrections'), col('rejected', 'Rejected corrections')] },
  'leave-utilization': { title: 'Leave balances and utilization', columns: [...person, col('type', 'Leave type'),
    col('opening', 'Opening balance'), col('periodAllocated', 'Net allocation / adjustments in period'),
    col('periodConsumed', 'Net consumed in period'), col('remaining', 'Closing balance'),
    col('allocated', 'Cumulative allocation / adjustments'), col('consumed', 'Cumulative net consumed')] },
  'leave-requests': { title: 'Leave requests', columns: [...person, col('type', 'Leave type'), col('from', 'Start date'),
    col('to', 'End date'), col('days', 'Application days'), col('inRange', 'Days in range'),
    col('status', 'Status'), col('history', 'Approval history (UTC)')] },
  'leave-departments': { title: 'Department leave summary', columns: [col('department', 'Department'),
    col('employees', 'Employees'), col('approved', 'Approved leave days in range'), col('pending', 'Pending requests')] },
  'payroll-summary': { title: 'Payroll summary', columns: [month, col('count', 'Employees'), ...pay, col('status', 'Status')] },
  'payroll-register': { title: 'Payroll register', columns: [month, ...person, col('department', 'Department'),
    col('basic', 'Basic (INR)', 'money'), col('hra', 'HRA (INR)', 'money'), col('other', 'Other earnings (INR)', 'money'),
    ...pay, col('fixed', 'Fixed deductions (INR)', 'money'), col('unpaid', 'Unpaid deduction (INR)', 'money'),
    col('adjustment', 'Net adjustment (INR)', 'money'), col('status', 'Period status')] },
  'payroll-history': { title: 'Payroll history', columns: [month, col('status', 'Status'), col('created', 'Created by'),
    col('approved', 'Approved by'), col('locked', 'Locked (UTC)')] },
} satisfies Record<string, { title: string; columns: ReportColumn[] }>;
export type ReportId = keyof typeof catalog;
export const payrollReport = (id: ReportId) => id.startsWith('payroll-');

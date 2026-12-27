import { notFound, redirect } from 'next/navigation';
import type { PayrollAssignment, PayrollLine, PayrollPeriod, PayrollRegister, PayrollSummary, Payslip, SalaryTemplate } from '../../../shared/api-contracts';
import { authenticatedApi, identity } from '../api';
import { envelope } from '../directory/data';

export const canPrepare = (role: string) => role === 'HR' || role === 'Company Admin';
export const payrollRoles = ['Company Admin', 'HR', 'Finance', 'Employee'];
export const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value / 100);
export const monthLabel = (period: Pick<PayrollPeriod, 'year' | 'month'>) =>
  new Intl.DateTimeFormat('en-IN', { year: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(period.year, period.month - 1, 1)));
export const statusLabel = { DRAFT: 'Draft', PROCESSING: 'Processing', REVIEWED: 'Reviewed', APPROVED: 'Approved', LOCKED: 'Locked' };
export async function payrollUser() {
  const user = await identity();
  if (!payrollRoles.includes(user.role.name)) notFound();
  return user;
}

type Row = Record<string, unknown>;
const object = (value: unknown): value is Row => !!value && typeof value === 'object';
const strings = (value: Row, keys: string[]) => keys.every(key => typeof value[key] === 'string');
const counts = (value: Row, keys: string[]) => keys.every(key => Number.isInteger(value[key]));
const list = <T,>(check: (value: unknown) => value is T) =>
  (value: unknown): value is T[] => Array.isArray(value) && value.every(check);
function period(value: unknown): value is PayrollPeriod {
  return object(value) && strings(value, ['id', 'startDate', 'endDate']) && counts(value, ['month', 'year'])
    && typeof value.basicBasis === 'boolean' && Object.hasOwn(statusLabel, String(value.status));
}
function summary(value: unknown): value is PayrollSummary {
  return object(value) && counts(value, ['count', 'gross', 'deductions', 'net']) && period(value);
}
function line(value: unknown): value is PayrollLine {
  return object(value) && strings(value, ['id', 'employeeId', 'calculationStatus']) && counts(value,
    ['gross', 'fixedDeductions', 'unpaidDeduction', 'adjustment', 'net', 'workingDays', 'paidDays', 'unpaidDays', 'presentDays'])
    && object(value.employeeSnapshot) && strings(value.employeeSnapshot, ['company', 'name', 'number'])
    && object(value.salarySnapshot) && counts(value.salarySnapshot, ['basic', 'hra', 'otherEarnings', 'employerContribution'])
    && strings(value.salarySnapshot, ['name']);
}
function register(value: unknown): value is PayrollRegister {
  const totals = (row: unknown) => object(row) && counts(row, ['employees', 'gross', 'deductions', 'adjustment', 'net']);
  return object(value) && list(line)(value.records) && Array.isArray(value.events)
    && value.events.every(row => object(row) && strings(row, ['id', 'action', 'createdAt']))
    && object(value.reconciliation) && totals(value.reconciliation.total)
    && counts(value.reconciliation, ['sourcesAvailable', 'legacyRecords']) && Array.isArray(value.reconciliation.discrepancies)
    && Array.isArray(value.reconciliation.branches) && value.reconciliation.branches.every(row =>
      object(row) && strings(row, ['label']) && totals(row))
    && Array.isArray(value.reversalCandidates) && value.reversalCandidates.every(row =>
      object(row) && strings(row, ['id', 'employeeId']) && counts(row, ['adjustment'])
      && object(row.period) && counts(row.period, ['year', 'month'])) && period(value);
}
function slip(value: unknown): value is Payslip {
  return object(value) && object(value.period) && counts(value.period, ['year', 'month']) && line(value);
}
function template(value: unknown): value is SalaryTemplate {
  return object(value) && strings(value, ['id', 'name', 'effectiveFrom']) && typeof value.active === 'boolean'
    && counts(value, ['basic', 'hra', 'otherEarnings', 'fixedDeductions', 'employerContribution', 'gross']);
}
function assignment(value: unknown): value is PayrollAssignment {
  return object(value) && strings(value, ['id', 'from']) && object(value.employee)
    && strings(value.employee, ['name', 'employeeNumber']) && object(value.structure)
    && strings(value.structure, ['name', 'effectiveFrom']) && counts(value.structure, ['basic', 'hra', 'otherEarnings', 'fixedDeductions']);
}
async function read<T>(path: string, check: (value: unknown) => value is T) {
  const result = await authenticatedApi(`payroll/${path}`, envelope(check));
  if (result.ok) return result.data.data;
  if (result.status === 401) redirect('/login');
  if (result.status === 403 || result.status === 404) notFound();
  throw new Error('Payroll unavailable');
}
export const periods = () => read('periods', list(summary));
export const payrollRegister = (id: string) => read('periods/' + id, register);
export async function payrollPreview(id: string) {
  const result = await authenticatedApi(`payroll/periods/${id}/preview`, envelope(list(line)));
  return result.ok ? result.data.data : null;
}
export const ownPayslips = () => read('payslips', list(slip));
export const ownPayslip = (id: string) => read('payslips/' + id, slip);
export const structures = () => read('structures', list(template));
export const assignments = () => read('assignments', list(assignment));

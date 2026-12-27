import type { PayrollPeriod, PayrollRecord } from '../generated/prisma/client';
import { csv } from '../reports/metrics';
import { dateLabel, dayMs, proratedUnpaid } from './calculation';

type Totals = { employees: number; gross: number; deductions: number; adjustment: number; net: number };
const zero = (): Totals => ({ employees: 0, gross: 0, deductions: 0, adjustment: 0, net: 0 });

export function reconcile(period: Pick<PayrollPeriod, 'startDate' | 'endDate' | 'basicBasis'>, records: PayrollRecord[]) {
  const total = zero();
  const branches = new Map<string, Totals & { label: string }>();
  let sourcesAvailable = 0;
  const discrepancies: string[] = [];
  const first = dateLabel(period.startDate), last = dateLabel(period.endDate);
  const expectedDays = (+period.endDate - +period.startDate) / dayMs + 1;
  const uniqueInPeriod = (dates: string[]) => new Set(dates).size === dates.length &&
    dates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= first && date <= last);
  for (const row of records) {
    const employee = row.employeeSnapshot as { number: string; branchId?: string | null; branch?: string | null };
    const salary = row.salarySnapshot as { basic: number; hra: number; otherEarnings: number; basicBasis: boolean };
    const source = row.inputSnapshot as {
      attendance: { date: string }[]; unpaidDates: string[]; unpaidRequests: { chargedDates: string[] }[];
    } | null;
    const deductions = row.fixedDeductions + row.unpaidDeduction;
    const values = { employees: 1, gross: row.gross, deductions, adjustment: row.adjustment, net: row.net };
    const absentSnapshot = employee.branchId === undefined;
    const key = absentSnapshot ? 'legacy' : employee.branchId ? 'branch:' + employee.branchId : 'unassigned';
    const bucket = branches.get(key) ?? { ...zero(), label: absentSnapshot ? 'Branch unavailable (legacy)' :
      employee.branch ?? 'Unassigned' };
    for (const name of Object.keys(values) as (keyof Totals)[]) {
      total[name] += values[name];
      bucket[name] += values[name];
    }
    branches.set(key, bucket);

    let sourceMatches = true;
    if (source !== null) {
      sourcesAvailable++;
      if (!Array.isArray(source.attendance) || !Array.isArray(source.unpaidDates) || !Array.isArray(source.unpaidRequests)) {
        sourceMatches = false;
      } else {
        const present = source.attendance.map(item => item.date);
        const unpaid = new Set(source.unpaidRequests.flatMap(request => request.chargedDates));
        sourceMatches = uniqueInPeriod(present) && uniqueInPeriod(source.unpaidDates) &&
          present.length === row.presentDays && source.unpaidDates.length === row.unpaidDays &&
          unpaid.size === source.unpaidDates.length && source.unpaidDates.every(day => unpaid.has(day));
      }
    }
    const basis = period.basicBasis ? salary.basic : row.gross;
    if (!sourceMatches || salary.basicBasis !== period.basicBasis || row.workingDays !== expectedDays ||
        row.paidDays + row.unpaidDays !== expectedDays || row.gross !== salary.basic + salary.hra + salary.otherEarnings ||
        row.unpaidDeduction !== proratedUnpaid(basis, row.unpaidDays, expectedDays) ||
        row.net !== row.gross - deductions + row.adjustment) discrepancies.push(employee.number);
  }
  return { total, branches: [...branches.values()].sort((a, b) => a.label.localeCompare(b.label)),
    sourcesAvailable, legacyRecords: records.length - sourcesAvailable, discrepancies };
}

export function paymentPreparationCsv(month: string, records: PayrollRecord[]) {
  const columns = [
    'pay_period', 'employee_number', 'beneficiary_name', 'credit_currency',
    'credit_amount', 'beneficiary_account_number', 'beneficiary_ifsc', 'payment_reference',
  ].map(key => ({ key, label: key, format: key === 'credit_amount' ? 'money' as const : undefined }));
  const rows = records.filter(row => row.net > 0).map(row => {
    const person = row.employeeSnapshot as { name: string; number: string };
    return {
      pay_period: month, employee_number: person.number, beneficiary_name: person.name, credit_currency: 'INR',
      credit_amount: row.net, beneficiary_account_number: null, beneficiary_ifsc: null,
      payment_reference: 'PAY-' + month + '-' + person.number,
    };
  }).sort((a, b) => a.employee_number.localeCompare(b.employee_number));
  return { csv: csv(columns, rows), rows: rows.length, net: rows.reduce((sum, row) => sum + row.credit_amount, 0) };
}

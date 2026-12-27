import type { PayrollService } from './service';

export function payslipPdf(row: Awaited<ReturnType<PayrollService['payslip']>>) {
  const employee = row.employeeSnapshot as { company: string; name: string; number: string; department: string | null; designation: string | null };
  const salary = row.salarySnapshot as { basic: number; hra: number; otherEarnings: number; employerContribution: number };
  const money = (cents: number) => 'INR ' + (cents / 100).toFixed(2);
  const commands: string[] = ['1 1 1 rg 0 0 612 792 re f'];
  function text(value: string, x: number, y: number, size = 11, bold = false) {
    const printable = value.normalize('NFKD').replace(/[^\x20-\x7E]/g, '?').slice(0, 82).replace(/[()\\]/g, '\\$&');
    commands.push(`BT /${bold ? 'B' : 'F'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${printable}) Tj ET`);
  }
  commands.push('0.03 0.24 0.20 rg 42 684 528 65 re f', '1 1 1 rg');
  text('PAYSLIP', 58, 722, 21, true);
  text(employee.company, 58, 700);
  commands.push('0.08 0.18 0.16 rg');
  text(`Payroll month: ${row.period.year}-${String(row.period.month).padStart(2, '0')}`, 58, 656, 12, true);
  text(`${employee.name}   |   Employee no. ${employee.number}`, 58, 633, 11, true);
  text('Department: ' + (employee.department ?? 'Not set'), 58, 614);
  text('Designation: ' + (employee.designation ?? 'Not set'), 58, 596);
  text(`Paid days: ${row.paidDays}    Unpaid leave days: ${row.unpaidDays}`, 58, 570);
  const rows: [string, number][] = [
    ['Basic salary', salary.basic], ['House rent allowance', salary.hra], ['Other earnings', salary.otherEarnings],
    ['Gross salary', row.gross], ['Fixed employee deductions', row.fixedDeductions],
    ['Unpaid leave deduction', row.unpaidDeduction], ['Net adjustment (signed)', row.adjustment],
    ['Employer contribution (not deducted)', salary.employerContribution], ['Net salary', row.net],
  ];
  rows.forEach(([label, amount], index) => {
    const y = 535 - index * 29;
    commands.push('0.87 0.92 0.90 RG 58 ' + (y - 8) + ' m 554 ' + (y - 8) + ' l S');
    text(label, 58, y, 11, label === 'Gross salary' || label === 'Net salary');
    text(money(amount), 425, y, 11, label === 'Gross salary' || label === 'Net salary');
  });
  text('Phase 1 demo only - not a statutory payroll document.', 58, 243, 10);
  const stream = commands.join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
  ];
  let output = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(output);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const table = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(output);
}

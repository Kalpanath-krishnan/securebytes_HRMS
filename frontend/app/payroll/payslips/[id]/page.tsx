import Link from 'next/link';
import { notFound } from 'next/navigation';
import { uuid } from '../../../directory/data';
import { Breakdown } from '../../components';
import { monthLabel, ownPayslip, payrollUser } from '../../data';

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id) || (await payrollUser()).role.name !== 'Employee') notFound();
  const slip = await ownPayslip(id);
  return <>
    <Link href="/payroll">Back to my payslips</Link>
    <h1>{monthLabel(slip.period)} payslip</h1>
    <p>{slip.employeeSnapshot.name} · {slip.employeeSnapshot.number}</p>
    <Breakdown row={slip}/>
    <a href={'/payroll/payslips/' + id + '/download'} download>Download payslip PDF</a>
  </>;
}

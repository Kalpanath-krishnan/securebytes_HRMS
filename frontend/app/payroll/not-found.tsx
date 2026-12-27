import Link from 'next/link';
export default function PayrollNotFound() {
  return <section><h2>Payroll record unavailable</h2><p>This record was not found or is not available to your account.</p>
    <Link href="/dashboard">Return home</Link></section>;
}

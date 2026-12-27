import Link from 'next/link';
export default function NotFound() {
  return <section><h2>Attendance record unavailable</h2>
    <p>Your account cannot access this page, or the record no longer exists.</p>
    <Link href="/dashboard">Return home</Link></section>;
}

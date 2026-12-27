import Link from 'next/link';

export default function NotFound() {
  return <section><h2>Record unavailable</h2><p>This record was not found or your account cannot access it.</p>
    <Link href="/dashboard">Return home</Link></section>;
}

import Link from 'next/link';
export default function NotFound() {
  return <section><h2>Report unavailable</h2><p>This report or selection is not available to your account.</p>
    <Link href="/dashboard">Return home</Link></section>;
}

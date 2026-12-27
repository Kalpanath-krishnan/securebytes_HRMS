import Link from 'next/link';

export default function LeaveNotFound() {
  return <section><h2>Leave record unavailable</h2><p>This record could not be found or is not available to your account.</p>
    <Link href="/leave">Return to applications</Link></section>;
}

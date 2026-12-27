'use client';

export default function LeaveError({ reset }: { reset: () => void }) {
  return <section><h2>Leave unavailable</h2><p>Try loading this page again.</p><button onClick={reset}>Try again</button></section>;
}

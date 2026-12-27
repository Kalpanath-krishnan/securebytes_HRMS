'use client';
export default function ReportsError({ reset }: { reset: () => void }) {
  return <section><h2>Reports unavailable</h2><p>Try again or narrow your date range.</p>
    <button onClick={reset}>Try again</button></section>;
}

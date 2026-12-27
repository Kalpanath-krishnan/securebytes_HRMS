'use client';

export default function PayrollError({ reset }: { reset: () => void }) {
  return <section><h2>Payroll unavailable</h2><p>Try again or sign in if your session expired.</p>
    <button onClick={reset}>Try again</button></section>;
}

'use client';

export default function SelfServiceError({ reset }: { reset: () => void }) {
  return <section><h2>Self-service unavailable</h2><p>Try loading this page again.</p>
    <button type="button" onClick={reset}>Try again</button></section>;
}

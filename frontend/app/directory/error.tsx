'use client';
export default function DirectoryError({ reset }: { reset: () => void }) {
  return <section><h2>Directory unavailable</h2><p>Try loading this page again.</p>
    <button onClick={reset}>Try again</button></section>;
}

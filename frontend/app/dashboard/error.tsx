'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <article><h2>Workspace unavailable</h2><p>We couldn’t verify your session.</p>
    <button onClick={reset}>Try again</button></article>;
}

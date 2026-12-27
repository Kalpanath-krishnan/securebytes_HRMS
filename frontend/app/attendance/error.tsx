'use client';
export default function AttendanceError({ reset }: { reset: () => void }) {
  return <section><h2>Attendance unavailable</h2><p>Try loading the attendance workspace again.</p>
    <button onClick={reset}>Try again</button></section>;
}

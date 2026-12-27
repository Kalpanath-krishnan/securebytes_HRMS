'use client';
export function PrintReport() {
  return <button type="button" onClick={() => window.print()}>Print this page</button>;
}

import { cookies } from 'next/headers';
import { session } from '../../../../api';
import { uuid } from '../../../../directory/data';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return new Response('Payroll export unavailable.', { status: 404 });
  const token = (await cookies()).get(session)?.value;
  if (!token) return new Response('Sign in to export payroll.', { status: 401 });
  try {
    const response = await fetch('http://127.0.0.1:3001/api/v1/payroll/periods/' + id + '/bank-preparation.csv', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const disposition = response.headers.get('content-disposition') ?? '';
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/csv')
        || !/^attachment; filename="payroll-\d{4}-\d{2}-bank-preparation\.csv"$/.test(disposition)) {
      const status = [401, 403, 404, 409].includes(response.status) ? response.status : 502;
      return new Response(status === 409 ? 'Export requires a reconciled locked run of at most 5,000 records.' :
        'Payroll export unavailable.', { status });
    }
    return new Response(response.body, { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': disposition, 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return new Response('Payroll export unavailable.', { status: 502 });
  }
}

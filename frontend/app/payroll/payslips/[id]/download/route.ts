import { cookies } from 'next/headers';
import { session } from '../../../../api';
import { uuid } from '../../../../directory/data';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return new Response('Payslip unavailable', { status: 404 });
  const token = (await cookies()).get(session)?.value;
  if (!token) return new Response('Sign in to download your payslip.', { status: 401 });
  try {
    const result = await fetch('http://127.0.0.1:3001/api/v1/payroll/payslips/' + id + '/pdf', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok || result.headers.get('content-type') !== 'application/pdf')
      return new Response('Payslip unavailable', { status: [401, 403, 404].includes(result.status) ? result.status : 502 });
    return new Response(result.body, { headers: { 'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="payslip.pdf"', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Payslip service unavailable', { status: 502 });
  }
}

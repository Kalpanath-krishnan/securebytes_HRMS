import { cookies } from 'next/headers';
import { session } from '../../../api';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(id)) return new Response('Report unavailable.', { status: 404 });
  const token = (await cookies()).get(session)?.value;
  if (!token) return new Response('Sign in to export this report.', { status: 401 });
  try {
    const query = new URL(request.url).searchParams;
    const format = query.get('format');
    if (format !== null && format !== 'excel') return new Response('Export format unavailable.', { status: 400 });
    query.delete('format');
    const excel = format === 'excel';
    const url = 'http://127.0.0.1:3001/api/v1/reports/' + id + '/export' + (excel ? '/excel' : '') + '?' + query;
    const result = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      redirect: 'error', signal: AbortSignal.timeout(25_000) });
    if (!result.ok) {
      const status = [400, 401, 403, 404, 409].includes(result.status) ? result.status : 502;
      return new Response(status === 409 ? 'Narrow the filters to 5,000 rows or fewer.' : 'Report export unavailable.', { status });
    }
    if (!result.headers.get('content-type')?.startsWith('text/csv'))
      return new Response('Report export unavailable.', { status: 502 });
    return new Response(result.body, { headers: { 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${id}${excel ? '-excel' : ''}.csv"`, 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Report export unavailable.', { status: 502 });
  }
}

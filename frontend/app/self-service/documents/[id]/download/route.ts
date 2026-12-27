import { cookies } from 'next/headers';
import { session } from '../../../../api';
import { uuid } from '../../../../directory/data';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return new Response('Document unavailable.', { status: 404 });
  const token = (await cookies()).get(session)?.value;
  if (!token) return new Response('Sign in to download a document.', { status: 401 });
  try {
    const result = await fetch('http://127.0.0.1:3001/api/v1/self-service/documents/' + id + '/download', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const disposition = result.headers.get('content-disposition') ?? '';
    if (!result.ok || !/^attachment; filename="employee-document\.(pdf|png|jpg|bin)"$/.test(disposition))
      return new Response('Document unavailable.', { status: [401, 403, 404].includes(result.status) ? result.status : 502 });
    return new Response(result.body, { headers: { 'Content-Type': 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff', 'Content-Disposition': disposition, 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Document service unavailable.', { status: 502 });
  }
}

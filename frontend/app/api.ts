import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ApiError, AuthIdentity, LoginResponse } from '../../shared/api-contracts';

export const session = 'hrms_session';
type Failure = { ok: false; status: number; requestId?: string; code?: string };
async function api<T>(path: string, options: RequestInit,
  isExpected: (body: unknown) => body is T): Promise<Failure | { ok: true; data: T }> {
  const response = await fetch('http://127.0.0.1:3001/api/v1/' + path, {
    ...options, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body as Partial<ApiError> | null;
    const requestId = response.headers.get('X-Request-ID');
    return { ok: false, status: response.status,
      code: typeof error?.code === 'string' ? error.code : undefined,
      requestId: requestId && error?.requestId === requestId ? requestId : undefined };
  }
  if (!isExpected(body)) throw new Error('Unexpected API response');
  return { ok: true, data: body };
}

function isLogin(body: unknown): body is LoginResponse {
  return !!body && typeof (body as Partial<LoginResponse>).accessToken === 'string';
}

function isIdentity(body: unknown): body is AuthIdentity {
  if (!body || typeof body !== 'object') return false;
  const user = body as Partial<AuthIdentity>;
  return typeof user.id === 'string' && typeof user.email === 'string'
    && typeof user.companyId === 'string' && typeof user.company?.name === 'string'
    && typeof user.role?.id === 'string' && typeof user.role.name === 'string';
}

export function requestLogin(email: string, password: string) {
  return api('auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }, isLogin);
}

export async function revokeSession(token: string) {
  const response = await fetch('http://127.0.0.1:3001/api/v1/auth/logout', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  return response.status === 204 || response.status === 401;
}

export async function identity(): Promise<AuthIdentity> {
  const token = (await cookies()).get(session)?.value;
  if (!token) redirect('/login');
  const response = await api('auth/me', { headers: { Authorization: 'Bearer ' + token } }, isIdentity);
  if (response.ok) return response.data;
  if (response.status === 401 || response.status === 403) redirect('/login');
  throw new Error('Account service unavailable');
}

export async function authenticatedApi<T>(
  path: `employees${string}` | `organization/${string}` | `attendance${string}` | `shifts${string}` | `leave/${string}` | `payroll/${string}` | `reports/${string}` | `self-service/${string}` | `access-overview/${string}` | `announcements${string}`,
  isExpected: (body: unknown) => body is T,
  method = 'GET',
  input?: object,
) {
  const token = (await cookies()).get(session)?.value;
  if (!token) return { ok: false as const, status: 401 };
  const multipart = input instanceof FormData;
  return api(path, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
    body: multipart ? input : input ? JSON.stringify(input) : undefined,
  }, isExpected);
}

export const directoryApi = authenticatedApi;

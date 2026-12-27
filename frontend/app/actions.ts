'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requestLogin, revokeSession, session } from './api';

export async function login(_: string, form: FormData) {
  try {
    const email = form.get('email');
    const password = form.get('password');
    if (typeof email !== 'string' || typeof password !== 'string')
      return 'Check your work email and password.';
    const response = await requestLogin(email.trim(), password);
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) return 'Check your work email and password.';
      return 'Sign-in is unavailable. Please try again later.';
    }
    const { accessToken } = response.data;
    (await cookies()).set(session, accessToken, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
      path: '/', maxAge: 900
    });
  } catch { return 'Cannot reach the sign-in service. Please try again.'; }
  redirect('/dashboard');
}

export async function logout() {
  const store = await cookies();
  const token = store.get(session)?.value;
  if (token && !await revokeSession(token).catch(() => false)) redirect('/dashboard?logout=unavailable');
  store.delete(session);
  redirect('/login');
}

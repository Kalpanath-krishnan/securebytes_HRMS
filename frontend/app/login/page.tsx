'use client';

import { useActionState, useState } from 'react';
import { login } from '../actions';
import Brand from '../brand';
import styles from './login.module.css';

export default function Login() {
  const [message, submit, pending] = useActionState(login, '');
  const [visible, show] = useState(false);

  return <main className={styles.login}>
    <aside className={styles.branding}>
      <div className={styles.mark}><Brand/></div>
      <div className={styles.intro}>
        <small className={styles.eyebrow}>People operations</small>
        <h2>Attendance, leave, and payroll in one place.</h2>
        <p>Sign in to check your daily punches, apply for leave, and download monthly payslips.</p>
      </div>
      <svg className={styles.curves} viewBox="0 0 400 480" preserveAspectRatio="none" aria-hidden="true">
        <path fill="#3221b1" d="M0 480C110 220 280 377 400 60V480Z"/>
        <path fill="#26258e" d="M80 480C195 271 316 388 400 173V480Z"/>
        <path d="M0 327C120 123 278 272 400 0" stroke="#7861df" strokeOpacity=".52" strokeWidth="1.5" fill="none"/>
        <path d="M40 423C150 219 279 370 400 116" stroke="#5267d5" strokeOpacity=".55" strokeWidth="1.5" fill="none"/>
      </svg>
      <footer className={styles.copyright}>© securebytessolutions</footer>
    </aside>
    <section className={styles.formPanel}><form action={submit}>
      <small className={styles.eyebrow}>Employee portal</small>
      <h1>Welcome back</h1>
      <p>Sign in to your SecureBytes workspace.</p>
      <label htmlFor="email">Work email</label>
      <input id="email" name="email" type="email" placeholder="you@company.com" autoComplete="username" required maxLength={254}/>
      <label htmlFor="password">Password</label>
      <div className={styles.field}>
        <input id="password" name="password" type={visible ? 'text' : 'password'} placeholder="Enter your password"
          autoComplete="current-password" required maxLength={256}/>
        <button type="button" aria-controls="password" aria-label={visible ? 'Hide password' : 'Show password'}
          onClick={() => show(!visible)}>{visible ? 'Hide' : 'Show'}</button>
      </div>
      {message && <p className={styles.error} role="alert">{message}</p>}
      <button className={styles.submit} disabled={pending}>{pending ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span></button>
    </form></section>
  </main>;
}

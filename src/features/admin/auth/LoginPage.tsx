'use client';
import { useState } from 'react';
import { Button } from '@/components/Button/Button.tsx';
import { Field } from '@/components/Field/Field.tsx';
import { Notice } from '@/components/Notice/Notice.tsx';
import { api, problemText } from '@/lib/api.ts';
import { AuthCard } from './AuthCard.tsx';
import styles from './auth.module.css';
import tall from './images/login-tall.webp';
import wide from './images/login-wide.webp';

export function LoginPage({ loggedOut }: { loggedOut: boolean }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(loggedOut ? 'You were logged out, because you did nothing for 30 minutes. Please log in again.' : '');
  const typed = (set: (v: string) => void) => (v: string) => { set(v); setProblem(''); };

  async function logIn() {
    if (busy) return;
    if (!email.trim()) return setProblem('Type your email.');
    if (!password) return setProblem('Type your password.');
    setBusy(true); setProblem('');
    try {
      const { mustChangePassword } = await api.post<{ mustChangePassword: boolean }>('auth/login', { kind: 'admin', loginName: email, password });
      // A new page load, so nothing of the person before stays in the browser.
      window.location.replace(mustChangePassword ? '/admin/set-password' : '/admin');
    } catch (e) { setProblem(problemText(e)); setBusy(false); }
  }

  return (
    <AuthCard title="Staff login" text="Only for people who work at Almighty." tall={tall} wide={wide} alt="An Almighty staff card above parcels with Almighty products" onSubmit={logIn}>
      <Field label="Email" help="The email your super admin saved for you" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" placeholder="meena@example.com" value={email} onChange={typed(setEmail)} />
      <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={typed(setPassword)} />
      {problem && <div className={styles.message}><Notice kind="bad">{problem}</Notice></div>}
      <div className={styles.go}><Button type="submit" look="big" busy={busy}>Log in</Button></div>
      <p className={styles.help}>Forgot your password? Ask the super admin for a one-time password.</p>
      <p className={styles.member}>Are you a member? <button type="button" onClick={() => setProblem('The member login is not ready yet.')}>Open the member login</button></p>
    </AuthCard>
  );
}

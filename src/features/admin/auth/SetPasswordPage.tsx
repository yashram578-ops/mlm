'use client';
import { useState } from 'react';
import { Button } from '@/components/Button/Button.tsx';
import { Field } from '@/components/Field/Field.tsx';
import { Notice } from '@/components/Notice/Notice.tsx';
import { ApiProblem, api, problemText } from '@/lib/api.ts';
import { keepMessage } from '@/lib/message.ts';
import { AuthCard } from './AuthCard.tsx';
import styles from './auth.module.css';
import tall from './images/password-tall.webp';
import wide from './images/password-wide.webp';
import { newPasswordProblem, PASSWORD_HELP, PASSWORD_SAVED } from './password.ts';

export function SetPasswordPage() {
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  const typed = (set: (v: string) => void) => (v: string) => { set(v); setProblem(''); };

  async function save() {
    if (busy) return;
    const wrong = newPasswordProblem(password, again);
    if (wrong) return setProblem(wrong);
    setBusy(true); setProblem('');
    try {
      await api.post('auth/password', { newPassword: password });
      keepMessage(PASSWORD_SAVED);
      window.location.replace('/admin');
    } catch (e) {
      if (e instanceof ApiProblem && e.code === 'LOGIN_NEEDED') return window.location.replace('/admin/login?quiet');
      setProblem(problemText(e)); setBusy(false);
    }
  }

  return (
    <AuthCard title="Set your own password" text="You logged in with a one-time password. Choose your own password now. Nobody else can see it, not even the super admin." tall={tall} wide={wide} alt="A purple padlock with a gold key and Almighty products" onSubmit={save}>
      <Field label="New password" help={PASSWORD_HELP} type="password" autoComplete="new-password" value={password} onChange={typed(setPassword)} />
      <Field label="Type it again" help="The same password one more time" type="password" autoComplete="new-password" value={again} onChange={typed(setAgain)} />
      {problem && <div className={styles.message}><Notice kind="bad">{problem}</Notice></div>}
      <div className={styles.go}><Button type="submit" look="big" busy={busy}>Save password</Button></div>
    </AuthCard>
  );
}

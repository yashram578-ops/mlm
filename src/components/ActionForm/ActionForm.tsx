'use client';
import { useState } from 'react';
import { problemText } from '@/lib/api.ts';
import { Button } from '../Button/Button.tsx';
import styles from './ActionForm.module.css';

export type FormField = {
  name: string; label: string; help?: string; placeholder?: string;
  /** text is the normal one. tick gives true or false, all others give text. */
  as?: 'text' | 'number' | 'password' | 'newPassword' | 'long' | 'tick' | 'choice'; options?: { value: string; label: string }[];
};
export type Values = { text: (name: string) => string; ticked: (name: string) => boolean };
export type FormWords = {
  title: string; text?: React.ReactNode; fields?: FormField[]; confirm: string; back: string;
  /** Looks at the answers before anything is sent, and says what to do. */
  check?: (values: Values) => string | undefined;
};

const isSecret = (f?: FormField) => f?.as === 'password' || f?.as === 'newPassword';

/** A small question with its fields, a button and a way back. What the server says is shown in the form. */
export function ActionForm({ title, text, fields = [], confirm, back, check, onConfirm, onBack }: FormWords & { onConfirm: (values: Values) => Promise<void>; onBack: () => void }) {
  const [given, setGiven] = useState<Record<string, string | boolean>>({}), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  const values: Values = { text: n => String(given[n] ?? '').trim(), ticked: n => given[n] === true };
  // A password is never trimmed: a space can be a part of it.
  const secret: Values = { ...values, text: n => isSecret(fields.find(f => f.name === n)) ? String(given[n] ?? '') : values.text(n) };
  const set = (name: string, value: string | boolean) => { setGiven(g => ({ ...g, [name]: value })); setProblem(''); };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const wrong = check?.(secret);
    if (wrong) { setProblem(wrong); return; }
    setBusy(true); setProblem('');
    try { await onConfirm(secret); } catch (error) { setProblem(problemText(error)); } finally { setBusy(false); }
  }

  return (
    <form className={styles.form} onSubmit={send} noValidate>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {fields.map(f => <One key={f.name} field={f} value={given[f.name]} onChange={v => set(f.name, v)} />)}
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      <div className={styles.buttons}>
        <Button type="submit" busy={busy}>{confirm}</Button>
        <Button look="link" onClick={onBack}>{back}</Button>
      </div>
    </form>
  );
}

function One({ field: f, value, onChange }: { field: FormField; value: string | boolean | undefined; onChange: (v: string | boolean) => void }) {
  if (f.as === 'tick') return <label className={styles.tick}><input type="checkbox" checked={value === true} onChange={e => onChange(e.target.checked)} />{f.label}</label>;
  const same = { className: styles.input, value: String(value ?? ''), onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <label>
      {f.label}
      {f.help && <small>{f.help}</small>}
      {f.as === 'long' ? <textarea {...same} placeholder={f.placeholder} />
        : f.as === 'choice' ? <select {...same}><option value="">Choose from the list</option>{f.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        : <input {...same} type={isSecret(f) ? 'password' : 'text'} inputMode={f.as === 'number' ? 'decimal' : undefined} autoComplete={f.as === 'password' ? 'current-password' : f.as === 'newPassword' ? 'new-password' : 'off'} placeholder={f.placeholder} />}
    </label>
  );
}

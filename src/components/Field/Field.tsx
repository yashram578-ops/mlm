'use client';
import { useId, useState, type ComponentProps } from 'react';
import styles from './Field.module.css';

type Props = Omit<ComponentProps<'input'>, 'id' | 'onChange' | 'value'> & { label: string; help?: string; value: string; onChange: (value: string) => void };

/** A big text field with its name above it. A password can be shown and hidden. */
export function Field({ label, help, type = 'text', onChange, ...input }: Props) {
  const id = useId(), [shown, setShown] = useState(false), secret = type === 'password';
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {help && <small id={`${id}-help`}>{help}</small>}
      <div className={`${styles.box} ${secret ? styles.secret : ''}`}>
        <input id={id} type={secret && shown ? 'text' : type} aria-describedby={help ? `${id}-help` : undefined} onChange={e => onChange(e.target.value)} {...input} />
        {secret && <button type="button" aria-pressed={shown} aria-label={`Show the password: ${label}`} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>}
      </div>
    </div>
  );
}

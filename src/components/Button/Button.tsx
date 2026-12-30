import type { ComponentProps } from 'react';
import styles from './Button.module.css';

type Props = ComponentProps<'button'> & {
  /** main: the next step · plain: the other choice · link: go back · big: the one button of a login page */
  look?: 'main' | 'plain' | 'link' | 'big';
  /** Shows that it is working, and cannot be tapped again. */
  busy?: boolean;
};

export function Button({ look = 'main', busy = false, className = '', children, disabled, ...rest }: Props) {
  return (
    <button type="button" className={`${styles.button} ${styles[look]} ${className}`} aria-busy={busy || undefined} disabled={busy || disabled} {...rest}>
      {busy ? 'Please wait' : children}
    </button>
  );
}

import { Icon } from '../Icon/Icon.tsx';
import styles from './Notice.module.css';

/** One message with an icon. card: inside a form · bar: across a side panel · toast: over the page, for a few seconds */
export function Notice({ kind, look = 'card', children }: { kind: 'good' | 'bad'; look?: 'card' | 'bar' | 'toast'; children: React.ReactNode }) {
  return (
    <div className={`${styles.notice} ${styles[kind]} ${styles[look]}`} role={kind === 'bad' && look === 'card' ? 'alert' : 'status'}>
      <Icon name={kind === 'good' ? 'tick' : 'info'} size={look === 'card' ? 23 : 22} />
      <span>{children}</span>
    </div>
  );
}

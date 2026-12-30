import { Icon } from '../Icon/Icon.tsx';
import styles from './Card.module.css';

/** A white card. With a title it can also have a link on the right side. */
export function Card({ title, link, onLink, className = '', children }: { title?: string; link?: string; onLink?: () => void; className?: string; children: React.ReactNode }) {
  return (
    <section className={`${styles.card} ${className}`}>
      {title && <div className={styles.head}><h3>{title}</h3>{link && <button type="button" onClick={onLink}>{link}<Icon name="arrow" size={20} /></button>}</div>}
      {children}
    </section>
  );
}
/** The small grey line at the bottom of a card. */
export const CardNote = ({ children }: { children: React.ReactNode }) => <p className={styles.note}>{children}</p>;

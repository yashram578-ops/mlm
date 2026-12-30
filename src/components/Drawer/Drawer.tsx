'use client';
import { useEffect, useRef } from 'react';
import { Icon } from '../Icon/Icon.tsx';
import styles from './Drawer.module.css';

type Props = { title: string; under?: string; count?: number; onClose: () => void; children: React.ReactNode };

/** The panel that opens on the right side. Escape, the cross and a tap beside it close it. */
export function Drawer({ title, under, count, onClose, children }: Props) {
  const close = useRef(onClose), cross = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cross.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); setTimeout(() => before?.focus({ preventScroll: true })); };
  }, []);
  return (
    <>
      <button type="button" className={styles.shade} aria-label="Close" tabIndex={-1} onClick={onClose} />
      <aside className={styles.drawer} role="dialog" aria-modal="true" aria-label={title}>
        <header className={styles.head}>
          <div><h2>{title}</h2>{under && <p>{under}</p>}</div>
          <div className={styles.right}>
            {count !== undefined && <strong>{count}</strong>}
            <button type="button" ref={cross} aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </div>
        </header>
        {children}
      </aside>
    </>
  );
}

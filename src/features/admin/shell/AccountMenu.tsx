'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon/Icon.tsx';
import { api, problemText } from '@/lib/api.ts';
import { initials } from '@/lib/format.ts';
import { usePanel } from './AdminPanel.tsx';
import styles from './AccountMenu.module.css';

/** The name at the top right, with "My password" and "Log out". */
export function AccountMenu() {
  const { staff, openPassword, say } = usePanel(), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside); document.addEventListener('focusin', outside); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); document.removeEventListener('keydown', key); };
  }, [open]);
  async function logOut() {
    try { await api.post('auth/logout'); window.location.replace('/admin/login'); } catch (e) { say(problemText(e), 'bad'); }
  }
  return (
    <div className={styles.account} ref={box}>
      <button type="button" className={styles.name} aria-expanded={open} aria-label={`${staff.name}: my password and log out`} onClick={() => setOpen(!open)}>
        <i>{initials(staff.name)}</i><span>{staff.name}</span><Icon name="down" size={19} />
      </button>
      {open && <ul>
        <li><button type="button" onClick={() => { setOpen(false); openPassword(); }}>My password</button></li>
        <li><button type="button" onClick={logOut}>Log out</button></li>
      </ul>}
    </div>
  );
}

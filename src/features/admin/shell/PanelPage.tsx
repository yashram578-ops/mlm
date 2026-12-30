'use client';
import Image from 'next/image';
import { Icon } from '@/components/Icon/Icon.tsx';
import logo from '@/images/logo.png';
import { AccountMenu } from './AccountMenu.tsx';
import styles from './PanelPage.module.css';

/** One page of the panel: its name at the top, a short note beside it, the person who is logged in, and the page below. */
export function PanelPage({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Image className={styles.logo} src={logo} alt="Almighty" sizes="132px" />
        <h1>{title}</h1>
        <div className={styles.right}>
          {note && <span className={styles.note}><Icon name="clock" size={20} />{note}</span>}
          <AccountMenu />
        </div>
      </header>
      {children}
    </main>
  );
}

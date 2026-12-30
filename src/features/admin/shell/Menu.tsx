import Image from 'next/image';
import Link from 'next/link';
import { Icon } from '@/components/Icon/Icon.tsx';
import logo from '@/images/logo.png';
import { usePanel } from './AdminPanel.tsx';
import { MENU, type MenuItem } from './menu.ts';
import styles from './Menu.module.css';

/** The pages of one group. Only the pages that this admin may open are in it. */
export function Menu({ group, open, path, onClose }: { group: number; open: boolean; path: string; onClose: () => void }) {
  const { can } = usePanel(), g = MENU[group]!;
  return (
    <>
      <aside className={`${styles.menu} ${open ? styles.open : ''}`}>
        <Link className={styles.logo} href="/admin" aria-label="Almighty: open the dashboard"><Image src={logo} alt="" sizes="158px" priority /></Link>
        <nav aria-label={g.name}>
          <h2>{g.name}</h2>
          <ul>{g.items.filter(i => can(i.access)).map(i => <li key={i.name}><Item item={i} here={i.href === path} onClose={onClose} /></li>)}</ul>
        </nav>
      </aside>
      {open && <button type="button" className={styles.shade} aria-label="Close the menu" onClick={onClose} />}
    </>
  );
}

function Item({ item, here, onClose }: { item: MenuItem; here: boolean; onClose: () => void }) {
  const { counts, openWork, notReady } = usePanel(), waiting = (item.work ?? []).filter(k => counts[k] > 0), n = waiting.reduce((sum, k) => sum + counts[k], 0);
  const inside = <><Icon name={item.icon} />{item.name}{n > 0 && <b>{n}</b>}</>;
  if (item.href) return <Link href={item.href} className={here ? styles.on : undefined} aria-current={here ? 'page' : undefined} onClick={() => { if (here) { onClose(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }}>{inside}</Link>;
  return <button type="button" onClick={() => waiting[0] ? openWork(waiting[0]) : notReady()}>{inside}</button>;
}

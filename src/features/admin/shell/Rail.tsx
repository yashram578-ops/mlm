import { Icon } from '@/components/Icon/Icon.tsx';
import { usePanel } from './AdminPanel.tsx';
import { MENU } from './menu.ts';
import styles from './Rail.module.css';

/** The purple strip with the five groups. On a phone it is at the bottom. A group without any page for this admin is not shown. */
export function Rail({ group, onChoose }: { group: number; onChoose: (i: number) => void }) {
  const { can } = usePanel();
  return (
    <div className={styles.rail} role="group" aria-label="Menu groups">
      {MENU.map((g, i) => g.items.some(item => can(item.access)) && (
        <button key={g.name} type="button" className={i === group ? styles.on : undefined} aria-pressed={i === group} onClick={() => onChoose(i)}><Icon name={g.icon} />{g.name}</button>
      ))}
    </div>
  );
}

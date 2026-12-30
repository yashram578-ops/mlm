import { Card, CardNote } from '@/components/Card/Card.tsx';
import { number, rupees } from '@/lib/format.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import styles from './MembersCard.module.css';
import type { Members } from './types.ts';

const RADIUS = 96, AROUND = 2 * Math.PI * RADIUS, GAP = 3;

export function MembersCard({ members: m }: { members: Members }) {
  const { notReady, can } = usePanel();
  const parts = [
    { name: 'Green', n: m.green, color: 'var(--green)', text: m.greenFromPaise ? `Bought products for ${rupees(m.greenFromPaise)} or more at MRP` : 'Bought enough products at MRP' },
    { name: 'Orange', n: m.orange, color: 'var(--orange)', text: 'Joined, not Green yet' },
    { name: 'Red', n: m.red, color: 'var(--red)', text: 'Added, but not paid yet' },
    { name: 'Blocked', n: m.blocked, color: 'var(--blocked)', text: 'Cannot log in' },
  ];
  const drawn = parts.filter(p => p.n > 0), gap = drawn.length > 1 ? GAP : 0, before = (i: number) => drawn.slice(0, i).reduce((t, p) => t + p.n, 0);
  return (
    <Card title="Members" link={can('members:view') ? 'See all members' : undefined} onLink={notReady}>
      <div className={styles.members}>
        <div className={styles.ring}>
          <svg width="250" height="250" viewBox="0 0 250 250" fill="none" strokeWidth="30" role="img" aria-label={`${number(m.total)} members: ${parts.map(p => `${number(p.n)} ${p.name}`).join(', ')}`}>
            {m.total === 0 && <circle cx="125" cy="125" r={RADIUS} stroke="var(--line)" />}
            {drawn.map((p, i) => <circle key={p.name} cx="125" cy="125" r={RADIUS} stroke={p.color} strokeDasharray={`${Math.max(1, p.n / m.total * AROUND - gap)} ${AROUND}`} strokeDashoffset={-before(i) / m.total * AROUND} />)}
          </svg>
          <p>Total<b>{number(m.total)}</b></p>
        </div>
        <ul>{parts.map(p => <li key={p.name}><i style={{ background: p.color }} /><b>{p.name}</b><strong>{number(p.n)}</strong><small>{p.text}</small></li>)}</ul>
      </div>
      <div className={styles.joined}><p>Joined today<b>{number(m.joinedToday)}</b></p><p>Joined this month<b>{number(m.joinedThisMonth)}</b></p></div>
      <CardNote>Blocked members are counted only under Blocked, not under their color.</CardNote>
    </Card>
  );
}

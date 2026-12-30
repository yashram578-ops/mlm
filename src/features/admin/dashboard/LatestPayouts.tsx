import { Icon } from '@/components/Icon/Icon.tsx';
import { number, periodName, rupees } from '@/lib/format.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import styles from './LatestPayouts.module.css';
import { SectionTitle } from './SectionTitle.tsx';
import type { PayoutRun } from './types.ts';

const STEPS = ['Prepared', 'Checked', 'Approved', 'Completed'], STEP = { prepared: 0, checked: 1, approved: 2, completed: 3 };
/** What a weekly and a monthly list can have. These are always shown, also with ₹0. */
const INCOMES = { week: [['sponsor', 'Sponsor'], ['pair', 'Pair']], month: [['repurchase', 'Repurchase'], ['level_bonus', 'Level bonus'], ['nano_bonus', 'Nano card bonus']] } as const;

export function LatestPayouts({ runs }: { runs: PayoutRun[] }) {
  return <><SectionTitle>Latest payouts</SectionTitle><div className={styles.payouts}>{[...runs].sort((a, b) => b.kind.localeCompare(a.kind)).map(r => <Payout key={r.id} run={r} />)}</div></>;
}

function Payout({ run: r }: { run: PayoutRun }) {
  const { counts, openWork, notReady } = usePanel(), step = STEP[r.status], people = r.summary?.toPay ?? 0;
  const open = () => r.status === 'prepared' && counts.payoutsToCheck ? openWork('payoutsToCheck') : r.status === 'checked' && counts.payoutsToApprove ? openWork('payoutsToApprove') : notReady();
  return (
    <button type="button" className={styles.payout} onClick={open}>
      <span className={styles.head}><span><b>{periodName(r)}</b><strong>{rupees(r.summary?.toPayPaise ?? 0)}</strong></span><span>{people ? `To pay to ${number(people)} ${people === 1 ? 'member' : 'members'}` : 'Nobody gets money'}</span></span>
      <span className={styles.steps} style={{ '--done': `${step * 25}%` } as React.CSSProperties}>
        {STEPS.map((s, i) => <span key={s} className={i <= step ? styles.done : undefined}><i><Icon name={s === 'Approved' && i > step ? 'lock' : 'tick'} size={16} /></i>{s}</span>)}
      </span>
      <span className={styles.incomes}>{INCOMES[r.kind].map(([kind, name]) => <span key={kind}>{name}<b>{rupees(r.summary?.byKind[kind] ?? 0)}</b></span>)}</span>
    </button>
  );
}

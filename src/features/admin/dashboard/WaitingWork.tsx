import Image from 'next/image';
import { Icon, type IconName } from '@/components/Icon/Icon.tsx';
import { usePanel } from '../shell/AdminPanel.tsx';
import type { WorkKey } from '../work/types.ts';
import basket from './images/basket.webp';
import { KycPicture } from './KycPicture.tsx';
import { SectionTitle } from './SectionTitle.tsx';
import styles from './WaitingWork.module.css';

const SMALL: { key: WorkKey; icon: IconName; text: string }[] = [
  { key: 'retailBank', icon: 'rupee', text: 'Retail bank payments to confirm' }, { key: 'memberBank', icon: 'rupee', text: 'Member bank payments to confirm' },
  { key: 'returns', icon: 'back', text: 'Returns to decide' }, { key: 'refunds', icon: 'bank', text: 'Money to give back' }, { key: 'tickets', icon: 'chat', text: 'Open tickets' },
  { key: 'nanoCards', icon: 'idCard', text: 'Nano cards to send' }, { key: 'reviews', icon: 'star', text: 'Reviews to read' }, { key: 'lowStock', icon: 'jar', text: 'Products with low stock' },
];

/** Only work that is really there gets a card. Every card opens its list in the side panel. */
export function WaitingWork() {
  const { counts, openWork } = usePanel(), small = SMALL.filter(s => counts[s.key] > 0);
  const orders = counts.memberOrders + counts.retailOrders > 0, payouts = counts.payoutsToCheck + counts.payoutsToApprove > 0, kyc = counts.kyc > 0, big = [orders && '2.35fr', kyc && '1fr', payouts && '1fr'].filter(Boolean);
  const row = (key: WorkKey, text: string) => counts[key] > 0 && <li><button type="button" onClick={() => openWork(key)}><strong>{counts[key]}</strong><span>{text}</span><Go /></button></li>;
  return (
    <>
      <SectionTitle>Work that is waiting</SectionTitle>
      {big.length > 0 && (
        <div className={styles.big} style={big.length < 3 ? { gridTemplateColumns: big.join(' ') } : undefined}>
          {orders && <section className={styles.orders}><h3>Orders</h3><ul>{row('memberOrders', 'Member orders to send')}{row('retailOrders', 'Retail orders to send')}</ul><Image src={basket} alt="" sizes="362px" /></section>}
          {kyc && <button type="button" className={styles.kyc} onClick={() => openWork('kyc')}><h3>KYC to check</h3><KycPicture /><span className={styles.foot}><strong>{counts.kyc}</strong><Go /></span></button>}
          {payouts && <section className={styles.payouts}><h3>Payout lists</h3><ul>{row('payoutsToCheck', 'Payout list to check')}{row('payoutsToApprove', 'Payout list to approve')}</ul></section>}
        </div>
      )}
      {small.length > 0 && <ul className={styles.small}>{small.map(s => <li key={s.key}><button type="button" onClick={() => openWork(s.key)}><Icon name={s.icon} size={28} /><strong>{counts[s.key]}</strong>{s.text}</button></li>)}</ul>}
      {!big.length && !small.length && <p className={styles.none}>No work is waiting. Well done.</p>}
    </>
  );
}
const Go = () => <span className={styles.go}><Icon name="arrow" /></span>;

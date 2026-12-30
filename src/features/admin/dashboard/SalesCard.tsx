import Image, { type StaticImageData } from 'next/image';
import { Card, CardNote } from '@/components/Card/Card.tsx';
import { number, rupees } from '@/lib/format.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import basket from './images/basket.webp';
import bottle from './images/bottle.webp';
import styles from './SalesCard.module.css';
import type { Sales } from './types.ts';

type Side = { name: string; photo: StaticImageData; color: string; sales: Sales };

/** Two bars for today and two for this month. The higher one is always full height. */
export function SalesCard({ retail, members }: { retail?: Sales; members?: Sales }) {
  const { notReady, can } = usePanel(), report = can('reports:view');
  const sides: Side[] = [...(retail ? [{ name: 'Online store', photo: bottle, color: '#F8E0C6', sales: retail }] : []), ...(members ? [{ name: 'Members', photo: basket, color: 'var(--purple)', sales: members }] : [])];
  return (
    <Card title="Sales" link={report ? 'Open the sales report' : undefined} onLink={notReady}>
      <div className={styles.sales}>
        <Part title="Today" sides={sides} paise={s => s.todayPaise} orders={s => s.ordersToday} />
        <Part title="This month" sides={sides} paise={s => s.thisMonthPaise} orders={s => s.ordersThisMonth} />
      </div>
      <CardNote>Only paid orders are counted, with delivery. Refunds are not taken off here.{report && ' You find them in the sales report.'}</CardNote>
    </Card>
  );
}

function Part({ title, sides, paise, orders }: { title: string; sides: Side[]; paise: (s: Sales) => number; orders: (s: Sales) => number }) {
  const most = Math.max(...sides.map(s => paise(s.sales)));
  return (
    <div>
      <h4>{title}</h4>
      <div className={styles.bars} aria-hidden="true">
        {sides.map(s => { const share = most ? paise(s.sales) / most * 100 : 0; return <i key={s.name} style={{ height: `${Math.max(share, 2)}%`, background: s.color }}>{share >= 22 && <Image src={s.photo} alt="" sizes="200px" />}</i>; })}
      </div>
      <dl style={{ gridTemplateColumns: `repeat(${sides.length}, 1fr)` }}>
        {sides.map(s => <div key={s.name}><dt>{s.name}</dt><dd>{rupees(paise(s.sales))}<small>{number(orders(s.sales))} {orders(s.sales) === 1 ? 'order' : 'orders'}</small></dd></div>)}
      </dl>
    </div>
  );
}

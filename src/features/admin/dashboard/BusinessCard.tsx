import { Card, CardNote } from '@/components/Card/Card.tsx';
import { monthShort, monthYear, rupees } from '@/lib/format.ts';
import styles from './BusinessCard.module.css';
import type { Business, BusinessMonth } from './types.ts';

/** Sales minus payouts: this month on the left, and 12 months beside it. */
export function BusinessCard({ business: { months, thisMonth, growth } }: { business: Business }) {
  const most = Math.max(1, ...months.map(m => Math.max(m.salesPaise, m.payoutsPaise))), p = growth.percent;
  return (
    <Card className={styles.card}>
      <div className={styles.now}>
        <h3>Sales minus payouts</h3>
        <p>This month</p>
        <dl>
          <div><dt>Sales</dt><dd>{rupees(thisMonth.salesPaise)}</dd></div>
          <div><dt><i className={styles.payouts} />Payouts</dt><dd>{rupees(thisMonth.payoutsPaise)}</dd></div>
          <div className={styles.left}><dt><i className={styles.rest} />Left</dt><dd>{rupees(thisMonth.leftPaise)}</dd></div>
        </dl>
        <p className={`${styles.growth} ${p !== null && p < 0 ? styles.less : ''}`}>
          {p === null ? 'Growth is shown when last month has sales.' : p === 0 ? 'The same as on the same days of last month' : <><b>{p > 0 ? '▲' : '▼'} {Math.abs(p)}%</b>{p > 0 ? 'more' : 'less'} than on the same days of last month</>}
        </p>
      </div>
      <div className={styles.year}>
        <div className={styles.chart} role="group" aria-label="The same numbers for 12 months">
          {months.map(m => <Month key={m.month} month={m} most={most} now={m.month === thisMonth.month} />)}
        </div>
        <CardNote>Refunds are taken off here. This is not the profit. The cost of the products is not counted here.</CardNote>
      </div>
    </Card>
  );
}

/** The whole bar is the sales, and the payouts are the lower part. When more was paid out than sold, all of it is payouts. */
function Month({ month: m, most, now }: { month: BusinessMonth; most: number; now: boolean }) {
  const day = `${m.month}-01`, full = Math.max(m.salesPaise, m.payoutsPaise), lines = [['Sales', m.salesPaise], ['Payouts', m.payoutsPaise], ['Left', m.leftPaise]] as const;
  return (
    <button type="button" className={`${styles.month} ${now ? styles.this : ''}`} aria-label={`${monthYear(day)}. ${lines.map(([n, v]) => `${n} ${rupees(v)}`).join('. ')}`}>
      <span className={styles.bar} style={{ height: `calc((100% - 31px) * ${Math.max(full / most, .01)})` }}>
        {m.leftPaise > 0 && <i className={styles.rest} style={{ flex: m.leftPaise }} />}
        {m.payoutsPaise > 0 && <i className={styles.payouts} style={{ flex: m.payoutsPaise }} />}
        {full === 0 && <i className={styles.nothing} />}
      </span>
      <em>{monthShort(day)}</em>
      <span className={styles.tip}><b>{monthYear(day)}</b>{lines.map(([n, v]) => <span key={n}>{n}<b>{rupees(v)}</b></span>)}</span>
    </button>
  );
}

import { one, type Db } from './db.ts';

/** Today in India, from the database clock. All steps of one saving see the same day. */
export const indiaToday = async (db: Db) => (await one<{ d: string }>(db, `SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d`))!.d;

export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** The week that ends on the closing day (1 = Monday, 7 = Sunday), or the calendar month. */
export function periodOf(kind: 'week' | 'month', day: string, closesOn: number): { from: string; to: string } {
  if (kind === 'month') { const next = new Date(Date.parse(`${day.slice(0, 7)}-01`)); next.setUTCMonth(next.getUTCMonth() + 1); return { from: `${day.slice(0, 7)}-01`, to: addDays(next.toISOString().slice(0, 10), -1) }; }
  const weekday = new Date(Date.parse(day)).getUTCDay() || 7, to = addDays(day, (closesOn - weekday + 7) % 7);
  return { from: addDays(to, -6), to };
}

/** The week or month that new activity belongs to. When it was just closed, the next one is used. */
export async function openPeriod(db: Db, kind: 'week' | 'month', closesOn: number): Promise<number> {
  let day = await indiaToday(db);
  for (let i = 0; i < 10; i++) {
    const find = () => one<{ id: number; to: string; closed: boolean }>(db, `SELECT id, ends_on AS "to", closed_at IS NOT NULL AS closed FROM periods
      WHERE kind = $1 AND $2 BETWEEN starts_on AND ends_on ORDER BY closed_at IS NOT NULL, id DESC LIMIT 1 FOR SHARE`, [kind, day]);
    let p = await find();
    if (!p) {
      const { from, to } = periodOf(kind, day, closesOn);
      await db.query('INSERT INTO periods (kind, starts_on, ends_on) VALUES ($1, $2, $3) ON CONFLICT (kind, starts_on) DO NOTHING', [kind, from, to]);
      p = await find();
    }
    if (p && !p.closed) return p.id;
    day = addDays(p?.to ?? day, 1);
  }
  throw new Error(`no open ${kind} was found`);
}

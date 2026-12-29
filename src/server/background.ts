import { pool, rows, transaction } from './db.ts';
import { todayInIndia } from './plans.ts';

/**
 * Counts every team from the bottom to the top in one pass, and saves only what changed.
 * With "order", it also numbers the places for the team lists.
 */
export async function countTeams(order: boolean): Promise<{ places: number; changed: number }> {
  const STEP = 100_000;
  // Reading and saving are two steps. While reading, the tree stays as one steady picture.
  const t = await transaction(async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query('SET LOCAL statement_timeout = 60000');
    await db.query('SET LOCAL max_parallel_workers_per_gather = 0');         // it takes one processor core, and leaves the others to the visitors
    const max = (await rows<{ n: number }>(db, 'SELECT coalesce(max(id), 0) AS n FROM tree_places'))[0]!.n, size = max + 1, ints = () => new Int32Array(size), sums = () => new Float64Array(size);
    const parent = ints(), kind = new Uint8Array(size), right = new Uint8Array(size), places = [ints(), ints()] as const;
    // People left and right, Greens left and right, and this month's repeat purchases left and right.
    const now = [ints(), ints(), ints(), ints(), sums(), sums()], old = [ints(), ints(), ints(), ints(), sums(), sums()], bought = sums(), hasRow = new Uint8Array(size), pos = ints(), oldPos = ints(), oldLast = ints();
    let total = 0;
    for (let from = 0; from < max; from += STEP) {
      const { rows: part } = await db.query({ rowMode: 'array', values: [from, from + STEP], text: `
        SELECT t.id, coalesce(t.parent_id, 0), t.side = 'R', CASE WHEN m.id IS NULL THEN 1 WHEN m.type = 'green' THEN 3 ELSE 2 END,
               c.left_members, c.right_members, c.left_greens, c.right_greens, c.left_month_paise, c.right_month_paise, o.pos, o.last_pos
        FROM tree_places t LEFT JOIN members m ON m.place_id = t.id LEFT JOIN team_counts c ON c.place_id = t.id LEFT JOIN team_order o ON o.place_id = t.id
        WHERE t.id > $1 AND t.id <= $2` });
      for (const r of part as unknown as (number | boolean | null)[][]) {
        const id = r[0] as number; total++;
        parent[id] = r[1] as number; right[id] = r[2] ? 1 : 0; kind[id] = r[3] as number;
        if (r[4] !== null) { hasRow[id] = 1; for (let k = 0; k < 6; k++) old[k]![id] = r[4 + k] as number; }
        if (r[10] !== null) { oldPos[id] = r[10] as number; oldLast[id] = r[11] as number; }
      }
    }
    for (const e of await rows<{ place: number; paise: number }>(db, `SELECT e.place_id AS place, sum(e.dp_paise)::bigint AS paise FROM periods p JOIN team_events e ON e.period_id = p.id
      WHERE p.kind = 'month' AND $1 BETWEEN p.starts_on AND p.ends_on GROUP BY e.place_id`, [todayInIndia()])) bought[e.place] = e.paise;
    return { max, parent, kind, right, places, now, old, bought, hasRow, pos, oldPos, oldLast, total };
  });
  const { max, parent, kind, right, places, now, old, bought, hasRow, pos, oldPos, oldLast } = t;
  return transaction(async db => {
    await db.query('SET LOCAL statement_timeout = 60000');
    // A place always has a bigger number than the place above it.
    for (let id = max; id > 0; id--) {
      const up = parent[id]!, s = right[id]!;
      if (!up) continue;
      places[s]![up]! += 1 + places[0][id]! + places[1][id]!;
      now[s]![up]! += (kind[id]! > 1 ? 1 : 0) + now[0]![id]! + now[1]![id]!;
      now[2 + s]![up]! += (kind[id] === 3 ? 1 : 0) + now[2]![id]! + now[3]![id]!;
      now[4 + s]![up]! += bought[id]! + now[4]![id]! + now[5]![id]!;
    }
    let changed: number[] = [];
    const save = async (list: number[], sql: string, columns: ((id: number) => number)[]) => {
      for (let i = 0; i < list.length; i += 50_000) { const ids = list.slice(i, i + 50_000); await db.query(sql, [ids, ...columns.map(c => ids.map(c))]); }
    };
    for (let id = 1; id <= max; id++) if (kind[id] && (!hasRow[id] || now.some((n, k) => n[id] !== old[k]![id]))) changed.push(id);
    await save(changed, `INSERT INTO team_counts (place_id, left_members, right_members, left_greens, right_greens, left_month_paise, right_month_paise) SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[], $4::int[], $5::int[], $6::bigint[], $7::bigint[])
      ON CONFLICT (place_id) DO UPDATE SET left_members = excluded.left_members, right_members = excluded.right_members, left_greens = excluded.left_greens, right_greens = excluded.right_greens, left_month_paise = excluded.left_month_paise, right_month_paise = excluded.right_month_paise, updated_at = now()`,
      now.map(n => id => n[id]!));
    const counted = changed.length;
    if (order) {
      changed = [];
      const last = (id: number) => pos[id]! + places[0][id]! + places[1][id]!;
      for (let id = 1; id <= max; id++) {
        if (!kind[id]) continue;
        const up = parent[id]!;
        pos[id] = up ? pos[up]! + 1 + (right[id] ? places[0][up]! : 0) : 1;
        if (pos[id] !== oldPos[id] || last(id) !== oldLast[id]) changed.push(id);
      }
      await save(changed, `INSERT INTO team_order (place_id, pos, last_pos) SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[])
        ON CONFLICT (place_id) DO UPDATE SET pos = excluded.pos, last_pos = excluded.last_pos`, [id => pos[id]!, last]);
      await db.query(`INSERT INTO company_settings (key, value) VALUES ('team_list_updated_at', to_jsonb(now())) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`);
    }
    return { places: t.total, changed: counted };
  });
}

/** Red people whose days are over are blocked, and their place becomes empty again. */
export async function blockExpiredReds(): Promise<number> {
  const today = todayInIndia();
  const late = await rows<{ id: number }>(pool, `SELECT id FROM members WHERE type = 'red' AND place_id IS NOT NULL AND red_expires_on < $1 ORDER BY id LIMIT 5000`, [today]);
  let done = 0;
  for (const { id } of late) {                       // one by one, so nobody else has to wait long
    await transaction(async db => {
      await db.query('SELECT 1 FROM members WHERE id = $1 FOR UPDATE', [id]);        // an order being placed now is finished first
      const { rowCount } = await db.query(`UPDATE members SET status = 'blocked', blocked_reason = 'red_expired', place_id = NULL
        WHERE id = $1 AND type = 'red' AND place_id IS NOT NULL AND red_expires_on < $2
          AND NOT EXISTS (SELECT 1 FROM orders WHERE member_id = $1 AND status = 'pending')`, [id, today]);
      if (!rowCount) return;                         // they paid just now, or their payment is still being checked
      await db.query(`INSERT INTO audit_log (action, entity, entity_id, reason) VALUES ('red_days_over', 'member', $1, 'Did not pay in time')`, [id]);
      done++;
    });
  }
  return done;
}

export const forgetOldTries = () => pool.query(`DELETE FROM request_counts WHERE starts_at < now() - interval '1 day'`);

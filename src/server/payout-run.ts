import { one, pool, rows, transactionAgain, type Db } from './db.ts';

/**
 * Money that is still owed to a member stays on the member's own account in the money book (ledger), until the bank
 * has paid it. Plus means into the account. Each movement is written once and can never be changed.
 */
type Move = { key: string; text: string; from: string; entries: string };
/** "from" gives one row (x) for each payout, "entries" are pairs of account and amount for that row. */
export const book = (db: Db, m: Move, values: unknown[]) => db.query(`
  WITH company AS MATERIALIZED (SELECT max(id) FILTER (WHERE code = 'bank') AS bank, max(id) FILTER (WHERE code = 'commission_expense') AS expense, max(id) FILTER (WHERE code = 'tds_payable') AS tds, max(id) FILTER (WHERE code = 'nano_card_fees') AS nano, max(id) FILTER (WHERE code = 'admin_charges') AS charge
      FROM ledger_accounts WHERE code IS NOT NULL),
    x AS MATERIALIZED (SELECT p.id, p.run_id, p.earned_paise, p.nano_fee_paise, p.tds_paise, p.admin_charge_paise, p.net_paise, a.id AS account, ${m.key} AS key FROM ${m.from} JOIN ledger_accounts a ON a.member_id = p.member_id),
    j AS (INSERT INTO ledger_journals (journal_key, description, run_id) SELECT key, '${m.text}', run_id FROM x ORDER BY id ON CONFLICT (journal_key) DO NOTHING RETURNING id, journal_key)
  INSERT INTO ledger_entries (journal_id, account_id, amount_paise) SELECT j.id, e.account, e.paise FROM j JOIN x ON x.key = j.journal_key CROSS JOIN company c CROSS JOIN LATERAL (VALUES ${m.entries}) e (account, paise) WHERE e.paise <> 0`, values);

/** One row for each member with money in this run. Weekly lists also bring the money that waited for KYC. */
export async function makePayouts(db: Db, runId: number, kind: 'week' | 'month', plan: { tdsBp: unknown; adminChargeBp: number; nanoCardFeePaise: unknown }): Promise<void> {
  if (typeof plan.tdsBp !== 'number') throw new Error('Payouts cannot be made: the TDS rate is missing');
  // Lakhs of new rows: PostgreSQL must count them first, or it chooses a very slow way to read them.
  await db.query('ANALYZE incomes, weekly_results');
  await db.query(`
    WITH earned AS (SELECT member_id, sum(amount_paise)::bigint AS paise FROM incomes WHERE run_id = $1 GROUP BY member_id),
      waited AS (SELECT p.member_id, sum(p.net_paise)::bigint AS paise FROM payouts p JOIN payout_runs r ON r.id = p.run_id AND r.applied_at IS NOT NULL
        JOIN kyc_requests k ON k.member_id = p.member_id AND k.status = 'approved' JOIN members m ON m.id = p.member_id AND m.status <> 'blocked' WHERE p.status = 'held' AND $2 GROUP BY p.member_id),
      x AS (SELECT m.id, m.pan_hash, coalesce(e.paise, 0) AS earned, coalesce(h.paise, 0) AS waited, coalesce(e.paise, 0) + coalesce(h.paise, 0) AS total, k.id AS kyc,
          CASE WHEN m.status = 'blocked' THEN 'blocked' WHEN k.id IS NULL THEN 'kyc' END AS hold, m.nano_achieved_at IS NOT NULL AND m.nano_fee_taken_at IS NULL AS owes_card
        FROM earned e FULL JOIN waited h USING (member_id) JOIN members m ON m.id = member_id LEFT JOIN kyc_requests k ON k.member_id = m.id AND k.status = 'approved'),
      y AS (SELECT *, CASE WHEN hold IS NULL THEN total * $3 / 10000 ELSE 0 END AS tds, CASE WHEN hold IS NULL THEN total * $5 / 10000 ELSE 0 END AS charge FROM x)
    INSERT INTO payouts (run_id, member_id, earned_paise, held_before_paise, tds_paise, admin_charge_paise, nano_fee_paise, status, hold_reason, kyc_id, lost_paise, same_pan)
    SELECT $1::bigint, y.id, earned, waited, tds, charge, CASE WHEN hold IS NULL AND owes_card AND total - tds - charge > $4 THEN $4 ELSE 0 END, CASE WHEN hold IS NULL THEN 'ready' ELSE 'held' END, hold, kyc,
      coalesce(w.lost_paise, 0), count(*) OVER (PARTITION BY pan_hash)
    FROM y LEFT JOIN weekly_results w ON w.run_id = $1 AND w.member_id = y.id ORDER BY min(y.id) OVER (PARTITION BY pan_hash), y.id`, [runId, kind === 'week', plan.tdsBp, plan.nanoCardFeePaise, plan.adminChargeBp]);

  await db.query('ANALYZE payouts');
  const s = (await one<Record<string, number>>(db, `SELECT count(*)::int AS members, coalesce(sum(earned_paise), 0)::bigint AS "earnedPaise", coalesce(sum(held_before_paise), 0)::bigint AS "heldBeforePaise", coalesce(sum(nano_fee_paise), 0)::bigint AS "nanoFeePaise",
      coalesce(sum(tds_paise), 0)::bigint AS "tdsPaise", coalesce(sum(admin_charge_paise), 0)::bigint AS "adminChargePaise", coalesce(sum(net_paise) FILTER (WHERE status = 'ready'), 0)::bigint AS "toPayPaise", count(*) FILTER (WHERE status = 'ready')::int AS "toPay",
      count(*) FILTER (WHERE hold_reason = 'kyc')::int AS "waitForKyc", coalesce(sum(net_paise) FILTER (WHERE hold_reason = 'kyc'), 0)::bigint AS "waitForKycPaise", count(*) FILTER (WHERE hold_reason = 'blocked')::int AS blocked,
      coalesce(sum(net_paise) FILTER (WHERE hold_reason = 'blocked'), 0)::bigint AS "blockedPaise", count(*) FILTER (WHERE lost_paise > 0)::int AS "overLimit", coalesce(sum(lost_paise), 0)::bigint AS "lostPaise", count(*) FILTER (WHERE same_pan > 1)::int AS "samePan"
    FROM payouts WHERE run_id = $1`, [runId]))!;
  const kinds = (await one<{ k: Record<string, number> | null; total: number }>(db, 'SELECT json_object_agg(kind, paise) AS k, coalesce(sum(paise), 0)::bigint AS total FROM (SELECT kind, sum(amount_paise)::bigint AS paise FROM incomes WHERE run_id = $1 GROUP BY kind) x', [runId]))!;
  // Two checks before any admin sees the list. The money book must agree with what is paid out from earlier weeks.
  if (kinds.total !== s.earnedPaise) throw new Error(`run ${runId}: the payouts (${s.earnedPaise}) are not the same as the incomes (${kinds.total})`);
  const wrong = (await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM payouts p JOIN LATERAL (SELECT coalesce(sum(o.net_paise), 0) AS owed FROM payouts o JOIN payout_runs r ON r.id = o.run_id AND r.applied_at IS NOT NULL WHERE o.member_id = p.member_id AND o.status IN ('held', 'ready', 'sent', 'failed')) o ON true
    JOIN LATERAL (SELECT coalesce(sum(e.amount_paise), 0) AS balance FROM ledger_accounts a JOIN ledger_entries e ON e.account_id = a.id WHERE a.member_id = p.member_id) b ON true WHERE p.run_id = $1 AND p.held_before_paise > 0 AND o.owed <> b.balance`, [runId]))!.n;
  if (wrong) throw new Error(`run ${runId}: ${wrong} members have another amount in the money book`);
  // When nobody gets money, nobody has to approve it.
  await db.query(`UPDATE payout_runs SET status = CASE WHEN $2 THEN 'completed' ELSE 'prepared' END, is_empty = $2, summary = $3 WHERE id = $1`, [runId, s.members === 0, JSON.stringify({ ...s, byKind: kinds.k ?? {} })]);
}

/** After approval: every amount goes into the money book. A part that is done twice changes nothing. */
export async function savePayouts(runId: number): Promise<void> {
  for (let last = 0, parts = 1; ; parts++) {
    const part = await rows<{ id: number; member: number; before: number; card: number }>(pool, `SELECT id, member_id AS member, held_before_paise AS before, nano_fee_paise AS card FROM payouts WHERE run_id = $1 AND id > $2 ORDER BY id LIMIT 5000`, [runId, last]);
    if (!part.length) return;
    // The exact numbers are given in every step, so PostgreSQL never has to guess how many rows there are.
    const ids = part.map(p => p.id), waited = part.filter(p => p.before > 0).map(p => p.member), cards = part.filter(p => p.card > 0).map(p => p.member);
    await transactionAgain(async db => {
      await db.query('SET LOCAL statement_timeout = 60000');
      await db.query('INSERT INTO ledger_accounts (member_id) SELECT unnest($1::bigint[]) ORDER BY 1 ON CONFLICT (member_id) DO NOTHING', [part.map(p => p.member)]);
      await book(db, { key: `'payout:' || p.id`, text: 'Income after deductions', from: '(SELECT * FROM payouts WHERE id = ANY($1)) p',
        entries: '(c.expense, -x.earned_paise), (x.account, x.earned_paise - x.tds_paise - x.nano_fee_paise - x.admin_charge_paise), (c.tds, x.tds_paise), (c.nano, x.nano_fee_paise), (c.charge, x.admin_charge_paise)' }, [ids]);
      if (cards.length) await db.query('UPDATE members SET nano_fee_taken_at = now() WHERE id = ANY($1) AND nano_fee_taken_at IS NULL', [cards]);
      // The money that waited is now part of this payout.
      if (waited.length) await db.query(`UPDATE payouts SET status = 'moved' WHERE member_id = ANY($1) AND status = 'held' AND run_id <> $2 AND run_id IN (SELECT id FROM payout_runs WHERE applied_at IS NOT NULL)`, [waited, runId]);
    });
    // The money book can grow many times in one list. PostgreSQL must know that, or every next part is slower (after part 1, 2, 4, 8 ...).
    if ((parts & (parts - 1)) === 0) await pool.query('ANALYZE ledger_accounts, ledger_journals, ledger_entries');
    last = ids.at(-1)!;
  }
}

/** A run is finished when nobody in it still waits for the bank. Held money moves to a later run. */
export const FINISHED = `NOT EXISTS (SELECT 1 FROM payouts p WHERE p.run_id = payout_runs.id AND p.status IN ('ready', 'sent', 'failed'))`;

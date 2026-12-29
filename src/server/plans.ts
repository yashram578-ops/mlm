import { z } from 'zod';
import { one, rows, type Db } from './db.ts';
import { notFound } from './errors.ts';

const rupees = z.int().min(0).max(1_000_000_000_00);        // paise
const count = z.int().min(1).max(100_000);
const percent = z.int().min(0).max(10_000);                  // 1000 = 10%
const date = z.iso.date('Type a correct date.');
/** Good and Excellent start at these amounts, on the smaller side of the team in one month. Below Good is Poor. */
const rating = z.strictObject({ goodFromPaise: rupees.min(1), excellentFromPaise: rupees.min(1) }).refine(r => r.excellentFromPaise > r.goodFromPaise, 'Excellent must need more than Good.');
/** The client has not given the conditions of this bonus. Refusing them is safer than saving something that is never paid. */
const performance = z.null('This bonus cannot be set yet, because its conditions are not decided.');

/** Name in the API, column in the database. */
const COLUMNS = {
  effectiveFrom: 'effective_from', greenJoiningPaise: 'green_joining_paise', orangeMinPaise: 'orange_min_paise',
  sponsorIncomePaise: 'sponsor_income_paise', pairIncomePaise: 'pair_income_paise', weeklyPairLimitPaise: 'weekly_pair_limit_paise',
  weekClosesOn: 'week_closes_on', redValidDays: 'red_valid_days', orangeUpgradeDays: 'orange_upgrade_days',
  orangeMonthlyMinPaise: 'orange_monthly_min_paise', nanoGreensEachSide: 'nano_greens_each_side', nanoCardFeePaise: 'nano_card_fee_paise',
  nanoBonusEachSide: 'nano_bonus_each_side', nanoBonusPaise: 'nano_bonus_paise', maxAccountsPerPan: 'max_accounts_per_pan',
  maxAccountsPerMobile: 'max_accounts_per_mobile', tdsBp: 'tds_bp', teamRatingRules: 'team_rating_rules',
  performanceBonusRules: 'performance_bonus_rules', adminChargeBp: 'admin_charge_bp',
} as const;
type Field = keyof typeof COLUMNS;

const level = z.strictObject({
  levelNo: z.int(), name: z.string().trim().min(1).max(60), minPairs: z.int().min(0).max(100_000_000),
  commissionBp: percent.nullable(), monthlyMinPaise: rupees.nullable(), levelBonusPaise: rupees.nullable(),
});
export type Level = z.output<typeof level>;

export const planChanges = z.strictObject({
  effectiveFrom: date, greenJoiningPaise: rupees.min(1), orangeMinPaise: rupees.min(1).nullable(),
  sponsorIncomePaise: rupees, pairIncomePaise: rupees, weeklyPairLimitPaise: rupees, weekClosesOn: z.int().min(1).max(7).nullable(),
  redValidDays: count.nullable(), orangeUpgradeDays: count.nullable(), orangeMonthlyMinPaise: rupees,
  nanoGreensEachSide: count, nanoCardFeePaise: rupees, nanoBonusEachSide: count, nanoBonusPaise: rupees,
  maxAccountsPerPan: count, maxAccountsPerMobile: count, tdsBp: percent.nullable(), adminChargeBp: percent, teamRatingRules: rating.nullable(), performanceBonusRules: performance,
  levels: z.array(level).min(1).max(30)
    .refine(l => l.every((x, i) => x.levelNo === i + 1), 'Levels must be numbered 1, 2, 3 and so on.')
    .refine(l => l[0]?.minPairs === 0 && l.every((x, i) => i === 0 || x.minPairs > l[i - 1]!.minPairs), 'Level 1 starts at 0 pairs, and each next level needs more pairs.'),
}).partial().refine(b => Object.keys(b).length > 0, 'Nothing to change.');

type Amounts = 'greenJoiningPaise' | 'sponsorIncomePaise' | 'pairIncomePaise' | 'weeklyPairLimitPaise' | 'orangeMonthlyMinPaise' | 'nanoGreensEachSide' | 'nanoBonusEachSide' | 'nanoBonusPaise' | 'adminChargeBp';
export type Plan = Record<Exclude<Field, Amounts>, unknown> & Record<Amounts, number> & {
  id: number; status: 'draft' | 'active'; createdAt: Date; effectiveFrom: string; orangeMinPaise: number | null; weekClosesOn: number | null; teamRatingRules: z.output<typeof rating> | null; levels: Level[] };

/**
 * The settings of a week or month: those that were active on its first day. New settings never change a week
 * that has already started. Only before the very first settings, the first ones are used.
 */
export const planOn = (day: string) => `(SELECT id FROM plan_versions WHERE status = 'active' ORDER BY effective_from <= ${day} DESC, abs(effective_from - ${day}) LIMIT 1)`;
export const levelAt = (levels: Level[], pairs: number): Level => levels.findLast(l => l.minPairs <= pairs)!;

export async function getPlan(db: Db, id: number, lock = false): Promise<Plan> {
  const fields = Object.entries(COLUMNS).map(([k, c]) => `${c} AS "${k}"`).join(', ');
  const plan = await one<Plan>(db, `SELECT id, status, created_at AS "createdAt", ${fields} FROM plan_versions WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!plan) throw notFound('This version of the settings');
  plan.levels = await rows<Level>(db, `SELECT level_no AS "levelNo", name, min_pairs AS "minPairs", commission_bp AS "commissionBp",
    monthly_min_paise AS "monthlyMinPaise", level_bonus_paise AS "levelBonusPaise" FROM plan_levels WHERE plan_version_id = $1 ORDER BY level_no`, [id]);
  return plan;
}

export async function savePlan(db: Db, id: number, changes: z.output<typeof planChanges>): Promise<void> {
  const { levels, ...fields } = changes;
  const set = Object.entries(fields) as [Field, unknown][];
  if (set.length) {
    const values = set.map(([, v]) => v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
    await db.query(`UPDATE plan_versions SET ${set.map(([k], i) => `${COLUMNS[k]} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...values]);
  }
  if (levels) {
    await db.query('DELETE FROM plan_levels WHERE plan_version_id = $1', [id]);
    await db.query(`INSERT INTO plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise, level_bonus_paise)
      SELECT $1, "levelNo", name, "minPairs", "commissionBp", "monthlyMinPaise", "levelBonusPaise"
      FROM jsonb_to_recordset($2::jsonb) AS l("levelNo" smallint, name text, "minPairs" int, "commissionBp" int, "monthlyMinPaise" bigint, "levelBonusPaise" bigint)`,
      [id, JSON.stringify(levels)]);
  }
}

/** A new draft with the same values as an older version. */
export async function copyPlan(db: Db, from: number): Promise<number> {
  const columns = Object.values(COLUMNS).join(', ');
  const made = await one<{ id: number }>(db, `INSERT INTO plan_versions (${columns}) SELECT ${columns} FROM plan_versions WHERE id = $1 RETURNING id`, [from]);
  await db.query(`INSERT INTO plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise, level_bonus_paise)
    SELECT $2, level_no, name, min_pairs, commission_bp, monthly_min_paise, level_bonus_paise FROM plan_levels WHERE plan_version_id = $1`, [from, made!.id]);
  return made!.id;
}

/** What is still empty. Income cannot be calculated until all of these are filled. */
export function missingValues(plan: Plan): string[] {
  const needed: [Field, string][] = [['orangeMinPaise', 'Orange minimum amount'], ['weekClosesOn', 'Weekly closing day'],
    ['redValidDays', 'Days a Red place is kept'], ['orangeUpgradeDays', 'Days for Orange to become Green'], ['tdsBp', 'TDS rate']];
  return [...needed.filter(([k]) => plan[k] === null).map(([, name]) => name),
    ...(plan.levels.length ? [] : ['Levels']),
    ...plan.levels.filter(l => l.commissionBp === null).map(l => `${l.name}: commission %`),
    ...plan.levels.filter(l => l.monthlyMinPaise === null).map(l => `${l.name}: monthly minimum`)];
}
export const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

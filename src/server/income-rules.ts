// The money rules of docs/income-rules.md as plain sums, without the database. Every example there is a test.

export type Sides = { left: number; right: number };

/**
 * Pairs of one week. "earlier" waited from before, "flushed" are pairs that were made while the member was Orange
 * for too long: they are used up without money. The very first pair also needs one more Green on either side (tail status).
 */
export function countPairs(w: { earlier: Sides; fresh: Sides; flushed?: number; isGreen: boolean; tailDone: boolean }) {
  const flushed = w.flushed ?? 0, left = w.earlier.left + w.fresh.left - flushed, right = w.earlier.right + w.fresh.right - flushed, both = Math.min(left, right);
  const tailDone = w.tailDone || (w.isGreen && both >= 1 && left + right >= 3), pairs = w.isGreen && tailDone ? both : 0;
  return { pairs, left: left - pairs, right: right - pairs, tailDone };
}

/** The limit is on money, not on pairs. What is above it is lost, but all pairs count for the level. */
export function pairMoney(pairs: number, pairPaise: number, limitPaise: number) {
  const earned = pairs * pairPaise;
  return { earned, paid: Math.min(earned, limitPaise), lost: Math.max(0, earned - limitPaise) };
}

/** The smaller side of the month is paid. The rest of the bigger side waits, for as long as needed. */
export function matchMonth(earlier: Sides, fresh: Sides) {
  const left = earlier.left + fresh.left, right = earlier.right + fresh.right, matched = Math.min(left, right);
  return { matched, left: left - matched, right: right - matched };
}

/** A part of a paisa is never paid. Split in two steps, so even a very large amount is exact. */
export const percentOf = (paise: number, bp: number) => Math.floor(paise / 10_000) * bp + Math.floor((paise % 10_000) * bp / 10_000);

/** Without this month's own purchase, the commission is not paid. The matched part is used up all the same. */
export function commission(matched: number, bp: number, bought: number, needed: number) {
  const full = percentOf(matched, bp);
  return bought >= needed ? { paid: full, missed: 0 } : { paid: 0, missed: full };
}

/** 10 on the left and 10 on the right, for the nano card and for its bonus. */
export const hasBoth = (s: Sides, each: number) => Math.min(s.left, s.right) >= each;

export function teamRating(month: Sides, r: { goodFromPaise: number; excellentFromPaise: number } | null): 'poor' | 'good' | 'excellent' | null {
  const small = Math.min(month.left, month.right);
  return !r ? null : small >= r.excellentFromPaise ? 'excellent' : small >= r.goodFromPaise ? 'good' : 'poor';
}

import type { Pending } from '../dashboard/types.ts';
import { WORK_KEYS, type WorkKey } from './types.ts';

export type Counts = Record<WorkKey, number>;
const NUMBER_OF: Record<WorkKey, (p: Pending) => number | undefined> = {
  memberOrders: p => p.memberOrdersToSend, retailOrders: p => p.retailOrdersToSend, kyc: p => p.kyc, payoutsToCheck: p => p.payoutsToCheck, payoutsToApprove: p => p.payoutsToApprove,
  retailBank: p => p.retailBankPayments, memberBank: p => p.memberBankPayments, returns: p => p.returns, refunds: p => (p.returnRefunds ?? 0) + (p.paymentRefunds ?? 0),
  tickets: p => p.tickets, nanoCards: p => p.nanoCards, reviews: p => p.reviews, lowStock: p => p.lowStock,
};
/** The numbers of the server, with what was done on this page after the server counted. */
export const countWork = (pending: Pending = {}, changes: { key: WorkKey; by: number }[] = []) =>
  Object.fromEntries(WORK_KEYS.map(k => [k, Math.max(0, changes.reduce((n, c) => c.key === k ? n + c.by : n, NUMBER_OF[k](pending) ?? 0))])) as Counts;

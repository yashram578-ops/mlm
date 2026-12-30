import type { WorkKey, WorkList } from '../types.ts';
import { kyc } from './kyc.tsx';
import { bankPayments, ordersToSend } from './orders.ts';
import { payoutsToApprove, payoutsToCheck } from './payouts.ts';
import { nanoCards, tickets } from './people.ts';
import { lowStock, reviews } from './products.ts';
import { refunds, returns } from './returns.ts';

/** Every list has its own kind of lines. The side panel only passes them back to the same list, so there they can be anything. */
export type AnyList = WorkList<any, any, any>;
export const LISTS: Record<WorkKey, AnyList> = {
  memberOrders: ordersToSend('member'), retailOrders: ordersToSend('retail'), memberBank: bankPayments('member'), retailBank: bankPayments('retail'),
  kyc, payoutsToCheck, payoutsToApprove, returns, refunds, tickets, nanoCards, reviews, lowStock,
};

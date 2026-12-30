/** The answer of GET /api/admin/dashboard. A part is missing when this admin may not see it. */
export type Sales = { ordersToday: number; todayPaise: number; ordersThisMonth: number; thisMonthPaise: number };
export type Members = { green: number; orange: number; red: number; blocked: number; total: number; joinedToday: number; joinedThisMonth: number; greenFromPaise: number | null };
export type RunSummary = { toPay: number; toPayPaise: number; waitForKyc: number; waitForKycPaise: number; blocked: number; blockedPaise: number; overLimit: number; samePan: number; byKind: Record<string, number> };
export type PayoutRun = { id: number; kind: 'week' | 'month'; from: string; to: string; status: 'prepared' | 'checked' | 'approved' | 'completed'; isEmpty: boolean; summary: RunSummary | null };
export type BusinessMonth = { month: string; salesPaise: number; payoutsPaise: number; leftPaise: number };
export type Business = { months: BusinessMonth[]; thisMonth: BusinessMonth; growth: { percent: number | null } };
export type Pending = Partial<Record<'kyc' | 'payoutsToCheck' | 'payoutsToApprove' | 'returns' | 'returnRefunds' | 'paymentRefunds' | 'tickets' | 'retailBankPayments' | 'memberBankPayments' | 'retailOrdersToSend' | 'memberOrdersToSend' | 'nanoCards' | 'reviews' | 'lowStock', number>>;
export type Dashboard = { at: string; members?: Members; retailSales?: Sales; memberSales?: Sales; latestPayouts?: PayoutRun[]; business?: Business; pending: Pending };

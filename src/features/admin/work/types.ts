import type { FormWords, Values } from '@/components/ActionForm/ActionForm.tsx';
import type { Permission } from '@/server/permissions.ts';

/** Every kind of work that can wait for staff. */
export const WORK_KEYS = ['memberOrders', 'retailOrders', 'kyc', 'payoutsToCheck', 'payoutsToApprove', 'retailBank', 'memberBank', 'returns', 'refunds', 'tickets', 'nanoCards', 'reviews', 'lowStock'] as const;
export type WorkKey = (typeof WORK_KEYS)[number];

export type Line = { id: string; title: string; under: string; mark?: { text: string; color: 'blue' | 'purple' } };
export type Detail = [name: string, value: React.ReactNode];
/** What happened. Without a "row" the line leaves the list. "adds" is new work that starts because of it. */
export type Done<Row> = { message: string; bad?: boolean; row?: Row; adds?: WorkKey };
export type WorkAction<Row> = {
  label: string; look?: 'main' | 'plain' | 'link'; access: Permission;
  /** The question before it is done. Without one, a tap does it at once. */
  form?: Omit<FormWords, 'confirm'> & { confirm?: string };
  /** The request number stays the same when the same button is tapped twice. */
  run: (values: Values, requestId: string) => Promise<Done<Row>>;
};
/** One list of the side panel. "More" is what is loaded when a line is opened. */
export type WorkList<Row = never, More = undefined, Next = number> = {
  title: string; where: string;
  load: (next?: Next) => Promise<{ rows: Row[]; next?: Next | null }>;
  line: (row: Row) => Line;
  open?: (row: Row) => Promise<More>;
  details: (row: Row, more: More) => Detail[];
  actions: (row: Row, more: More) => WorkAction<Row>[];
};
export const NO_VALUES: Values = { text: () => '', ticked: () => false };

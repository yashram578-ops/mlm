import { z } from 'zod';

/** What can be allowed in each module. Only the super admin can give access. */
export const MODULE_ACTIONS = {
  dashboard: ['view'],
  admins: ['view'],
  retail_customers: ['view', 'edit', 'reset_password'],
  retail_orders: ['view', 'edit', 'confirm_payment'],
  members: ['view', 'edit', 'switch_login', 'reset_password', 'correct_profile'],
  member_orders: ['view', 'edit', 'confirm_payment'],
  kyc: ['view', 'approve'],
  products: ['view', 'create', 'edit'],
  payouts: ['view', 'check', 'approve', 'edit', 'export'],
  returns: ['view', 'create', 'approve'],
  invoices: ['view', 'export'],
  reports: ['view', 'export'],
  settings: ['view', 'create', 'edit', 'approve'],
  payment_settings: ['view', 'edit'],
  cms: ['view', 'create', 'edit', 'delete', 'approve'],
  support: ['view', 'edit'],
  audit: ['view'],
} as const;

export type Module = keyof typeof MODULE_ACTIONS;
export type Permission = { [M in Module]: `${M}:${(typeof MODULE_ACTIONS)[M][number]}` }[Module];
export const isPermission = (p: string): p is Permission => {
  const [module, action] = p.split(':');
  return Object.hasOwn(MODULE_ACTIONS, module!) && (MODULE_ACTIONS[module as Module] as readonly string[]).includes(action!);
};

/** Access as a list, such as ["retail_orders:view"]. Any action also needs "view". */
export const accessList = z.array(z.string()).max(200).transform((list, ctx) => {
  const wrong = list.filter(p => !isPermission(p));
  if (wrong.length) { ctx.addIssue({ code: 'custom', message: `Unknown permission: ${wrong[0]}` }); return z.NEVER; }
  return [...new Set(list.flatMap(p => [`${p.split(':')[0]}:view`, p]))].sort() as Permission[];
});

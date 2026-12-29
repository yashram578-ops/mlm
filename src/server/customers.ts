import { listAddresses } from './addresses.ts';
import { one, rows, type Db } from './db.ts';
import { notFound } from './errors.ts';

type LockedCustomer = { loginId: number; isBlocked: boolean; fullName: string; mobile: string; email: string | null };
export async function lockCustomer(db: Db, id: number): Promise<LockedCustomer> {
  const c = await one<LockedCustomer>(db, 'SELECT login_id AS "loginId", is_blocked AS "isBlocked", full_name AS "fullName", mobile, email FROM customers WHERE id = $1 FOR NO KEY UPDATE', [id]);
  if (!c) throw notFound('This customer');
  return c;
}
export async function customerDetails(db: Db, id: number) {
  const c = await one(db, `SELECT c.id, c.full_name AS name, c.mobile, c.email, c.is_blocked AS "isBlocked", c.created_at AS "createdAt", l.last_login_at AS "lastLoginAt", coalesce(l.locked_until > now(), false) AS "loginLocked"
    FROM customers c JOIN logins l ON l.id = c.login_id WHERE c.id = $1`, [id]);
  if (!c) throw notFound('This customer');
  const orders = await rows(db, `SELECT id, order_no AS "orderNo", status, total_paise AS "totalPaise", created_at AS "createdAt" FROM orders WHERE customer_id = $1 ORDER BY id DESC LIMIT 20`, [id]);
  const memberAccounts = await rows(db, 'SELECT id, member_code AS code, full_name AS name, type, status FROM members WHERE customer_id = $1 ORDER BY id', [id]);
  return { ...c, addresses: await listAddresses(db, 'customer_id', id), latestOrders: orders, memberAccounts };
}

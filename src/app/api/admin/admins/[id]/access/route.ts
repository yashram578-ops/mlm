import { z } from 'zod';
import { getAdmin, ownPassword, setAccess } from '@/server/admins.ts';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { confirmPassword } from '@/server/login.ts';
import { accessList } from '@/server/permissions.ts';
import { route } from '@/server/route.ts';

const body = z.strictObject({ access: accessList, password: ownPassword });

export const PUT = route({ who: 'super', body }, async ({ actor, id, body, audit }) => {
  await confirmPassword(actor, body.password);
  return transaction(async db => {
    const old = await getAdmin(db, id, true);
    if (old.isSuper) throw new ApiError(409, 'SUPER_ADMIN', 'A super admin can already open everything.');
    await setAccess(db, id, body.access, actor.adminId);
    await audit(db, { action: 'access_changed', entity: 'admin', entityId: id, old: { access: old.access }, new: { access: body.access } });
    return { admin: await getAdmin(db, id) };
  });
});

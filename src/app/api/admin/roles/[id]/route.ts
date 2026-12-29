import { z } from 'zod';
import { transaction } from '@/server/db.ts';
import { getRole, roleFields, roleProblem, setRoleAccess } from '@/server/roles.ts';
import { route } from '@/server/route.ts';

const body = z.strictObject(roleFields).partial().refine(b => Object.keys(b).length > 0, 'Nothing to change.');

// A role is copied when it is given to an admin, so changing it later does not change that admin.
export const PATCH = route({ who: 'super', body }, async ({ id, body, audit }) => {
  try {
    return await transaction(async db => {
      const old = await getRole(db, id);
      if (body.name) await db.query('UPDATE roles SET name = $2 WHERE id = $1', [id, body.name]);
      if (body.access) await setRoleAccess(db, id, body.access);
      const role = await getRole(db, id);
      await audit(db, { action: 'role_changed', entity: 'role', entityId: id, old, new: role });
      return { role };
    });
  } catch (e) { throw roleProblem(e); }
});

export const DELETE = route({ who: 'super' }, ({ id, audit }) => transaction(async db => {
  const old = await getRole(db, id);
  await db.query('DELETE FROM roles WHERE id = $1', [id]);
  await audit(db, { action: 'role_deleted', entity: 'role', entityId: id, old });
}));

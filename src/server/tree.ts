import { one, rows, type Db } from './db.ts';
import { notFound } from './errors.ts';

export type Side = 'L' | 'R';
type Count = { members: number; greens: number };
export type TreePerson = { id: number; code: string; name: string; type: string; status: string; isNano: boolean; left: Count; right: Count };

/**
 * Where a place is in someone's team: on the left, on the right, or their own place.
 * Empty when it is not in the team, so this is also the permission check. Always live.
 */
export async function sideInTeam(db: Db, topPlace: number, place: number): Promise<Side | 'me' | undefined> {
  if (place === topPlace) return 'me';
  return (await one<{ side: Side }>(db, `
    WITH RECURSIVE up (id, parent_id, side) AS (
      SELECT id, parent_id, side FROM tree_places WHERE id = $2
      UNION ALL SELECT t.id, t.parent_id, t.side FROM tree_places t JOIN up ON t.id = up.parent_id WHERE up.parent_id > $1)
    SELECT side FROM up WHERE parent_id = $1`, [topPlace, place]))?.side;
}

export type EmptyPlace = { parentPlaceId: number; parentId: number; parentCode: string; parentName: string; side: Side };
export async function nearestPlace(db: Db, topPlace: number, side: Side): Promise<EmptyPlace | undefined> {
  return one<EmptyPlace>(db, `SELECT n.parent AS "parentPlaceId", m.id AS "parentId", m.member_code AS "parentCode", m.full_name AS "parentName", n.on_side AS side
    FROM nearest_empty_place($1, $2) n JOIN members m ON m.place_id = n.parent`, [topPlace, side]);
}

export async function findPlace(db: Db, memberId: number): Promise<number> {
  const m = await one<{ placeId: number | null }>(db, 'SELECT place_id AS "placeId" FROM members WHERE id = $1', [memberId]);
  if (!m) throw notFound('This person');
  if (m.placeId === null) throw notFound('A place in the tree for this person');
  return m.placeId;
}

/** One person with their left and right. An empty side is null. "up" is the person above, for going back. */
export async function showTree(db: Db, place: number, topPlace?: number) {
  const found = await rows<TreePerson & { placeId: number; side: Side; parentPlace: number | null }>(db, `
    SELECT t.id AS "placeId", t.side, t.parent_id AS "parentPlace", m.id, m.member_code AS code, m.full_name AS name, m.type, m.status, m.nano_achieved_at IS NOT NULL AS "isNano",
      json_build_object('members', coalesce(c.left_members, 0), 'greens', coalesce(c.left_greens, 0)) AS left,
      json_build_object('members', coalesce(c.right_members, 0), 'greens', coalesce(c.right_greens, 0)) AS right
    FROM (SELECT * FROM tree_places WHERE id = $1 UNION ALL SELECT * FROM tree_places WHERE parent_id = $1) t
    JOIN members m ON m.place_id = t.id LEFT JOIN team_counts c ON c.place_id = t.id`, [place]);
  const me = found.find(p => p.placeId === place);
  if (!me) throw notFound('This person');
  const up = place === topPlace || me.parentPlace === null ? undefined : await one<{ id: number }>(db, 'SELECT id FROM members WHERE place_id = $1', [me.parentPlace]);
  const clean = (p: (typeof found)[number] | undefined): TreePerson | null => { if (!p) return null; const { placeId: _p, side: _s, parentPlace: _u, ...person } = p; return person; };
  const below = (side: Side) => clean(found.find(p => p.parentPlace === place && p.side === side));
  return { person: clean(me)!, left: below('L'), right: below('R'), upId: up?.id ?? null, canAddBelow: me.type !== 'red' };
}

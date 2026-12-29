import { one, pool, rows } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { sideInTeam, type Side } from './tree.ts';

export const PAGE = 50;
type Listed = { id: number; code: string; name: string; type: string; status: string; joinedAt: Date; isDirect: boolean };
const COLUMNS = (me: string) => `m.id, m.member_code AS code, m.full_name AS name, m.type, m.status, m.joined_at AS "joinedAt", m.sponsor_id = ${me} AS "isDirect"`;

/** Text for searching inside a name. The signs % and _ have a special meaning, so they are made normal. */
export const inside = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
/**
 * A name search, newest people first. A common name can have lakhs of matches, and collecting them all
 * to show 50 is slow. So the newest 5,000 people are checked first: a common name fills the page there.
 * Only a rarer name needs the search in everyone. `before` is the parameter of the next page, like $2.
 */
export async function newestByName<T>(table: 'members' | 'customers', before: string | null, load: (from: string) => Promise<T[]>): Promise<T[]> {
  const recent = await load(`(SELECT * FROM ${table} ${before ? `WHERE id < ${before}` : ''} ORDER BY id DESC LIMIT 5000)`);
  return recent.length > PAGE ? recent : load(table);
}
/** ALM1234567, or only its 7 numbers. */
export const asMemberCode = (text: string) => /^(alm)?\d{7}$/i.test(text) ? `ALM${text.slice(-7)}` : undefined;

/** People I brought in myself. Always up to date. */
export async function listDirect(me: number, type?: string, after = 0) {
  const list = await rows<Listed>(pool, `SELECT ${COLUMNS('$1')} FROM members m
    WHERE m.sponsor_id = $1 AND m.place_id IS NOT NULL AND m.id > $2 AND ($3::text IS NULL OR m.type = $3) ORDER BY m.id LIMIT ${PAGE + 1}`, [me, after, type ?? null]);
  const people = list.slice(0, PAGE);
  return { people, next: list.length > PAGE ? people.at(-1)!.id : null, updatedAt: new Date() };
}

/**
 * The whole team. The worker gives every place a number in team order, so a team is one range of
 * numbers. A place never moves, so a person who is not in the team can never appear here.
 */
export async function listTeam(me: number, myPlace: number, q: { type?: string; side?: Side; after?: number }) {
  const range = await one<{ from: number; to: number; updatedAt: string | null }>(pool, `
    SELECT CASE WHEN $2::text IS NULL THEN o.pos ELSE o.pos - 1 END AS "from", o.last_pos AS "to",
           (SELECT value #>> '{}' FROM company_settings WHERE key = 'team_list_updated_at') AS "updatedAt"
    FROM tree_places t JOIN team_order o ON o.place_id = t.id
    WHERE CASE WHEN $2::text IS NULL THEN t.id = $1 ELSE t.parent_id = $1 AND t.side = $2 END`, [myPlace, q.side ?? null]);
  if (!range) return { people: [], next: null, updatedAt: null };
  if (q.after !== undefined) {
    const last = await one<{ pos: number }>(pool, 'SELECT pos FROM team_order WHERE place_id = $1', [q.after]);
    if (!last || last.pos <= range.from || last.pos > range.to) throw new ApiError(400, 'WRONG_PAGE', 'Please open the list again.');
    range.from = last.pos;
  }
  const list = await rows<Listed & { placeId: number }>(pool, `SELECT ${COLUMNS('$1')}, m.place_id AS "placeId" FROM team_order o JOIN members m ON m.place_id = o.place_id
    WHERE o.pos > $2 AND o.pos <= $3 AND ($4::text IS NULL OR m.type = $4) ORDER BY o.pos LIMIT ${PAGE + 1}`, [me, range.from, range.to, q.type ?? null]);
  const page = list.slice(0, PAGE), next = list.length > PAGE ? page.at(-1)!.placeId : null;
  return { people: page.map(({ placeId: _, ...p }) => p), next, updatedAt: range.updatedAt };
}

/** By member ID the answer is always live. By name, people who joined in the last few minutes may be missing. */
export async function searchTeam(myPlace: number, text: string) {
  const code = asMemberCode(text);
  const columns = 'm.id, m.member_code AS code, m.full_name AS name, m.type, m.status';
  if (code) {
    const m = await one<{ placeId: number }>(pool, `SELECT ${columns}, m.place_id AS "placeId" FROM members m WHERE m.member_code = $1 AND m.place_id IS NOT NULL`, [code]);
    if (!m || !await sideInTeam(pool, myPlace, m.placeId)) return [];
    const { placeId: _, ...person } = m;
    return [person];
  }
  // The range is read first: knowing the team's size, the database picks the fast way for small and for huge teams.
  const team = await one<{ from: number; to: number }>(pool, 'SELECT pos AS "from", last_pos AS "to" FROM team_order WHERE place_id = $1', [myPlace]);
  if (!team) return [];
  return rows(pool, `SELECT ${columns} FROM team_order o JOIN members m ON m.place_id = o.place_id
    WHERE o.pos BETWEEN $1 AND $2 AND m.full_name ILIKE $3 LIMIT 20`, [team.from, team.to, inside(text)]);
}

/** The mobile number is shown only to the person who brought them in. */
export async function teamPerson(me: number, myPlace: number, id: number) {
  const m = await one<{ placeId: number | null }>(pool, `SELECT ${COLUMNS('$2')}, m.place_id AS "placeId", CASE WHEN m.sponsor_id = $2 OR m.id = $2 THEN m.mobile END AS mobile,
      s.member_code AS "sponsorCode", s.full_name AS "sponsorName", m.level_no AS "levelNo", m.nano_achieved_at IS NOT NULL AS "isNano",
      CASE WHEN m.type = 'red' THEN m.red_expires_on END AS "payBefore",
      json_build_object('members', coalesce(c.left_members, 0), 'greens', coalesce(c.left_greens, 0)) AS left,
      json_build_object('members', coalesce(c.right_members, 0), 'greens', coalesce(c.right_greens, 0)) AS right
    FROM members m LEFT JOIN members s ON s.id = m.sponsor_id LEFT JOIN team_counts c ON c.place_id = m.place_id WHERE m.id = $1`, [id, me]);
  const side = m && m.placeId !== null ? await sideInTeam(pool, myPlace, m.placeId) : undefined;
  if (!m || !side) throw notFound('This person');
  const { placeId: _, ...person } = m;
  return { ...person, side };
}

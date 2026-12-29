import pg from 'pg';

// Ids and paise fit safely in a JavaScript number. Anything bigger is refused, never rounded.
const toNumber = (v: string) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error('number from the database is too large');
  return n;
};
const parsers: Record<number, (v: string) => unknown> = { 20: toNumber, 1082: v => v, 1016: v => (pg.types.getTypeParser(1016 as number)(v) as (string | null)[]).map(x => x === null ? null : toNumber(x)) }; // bigint, date, list of bigint
const types = { getTypeParser: (oid: number, format?: 'text' | 'binary') => parsers[oid] ?? pg.types.getTypeParser(oid, format as 'text') };

const store = globalThis as typeof globalThis & { almightyPool?: pg.Pool };
export const pool = store.almightyPool ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DATABASE_POOL ?? 20),
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,                       // one slow request must not hold everything
  idle_in_transaction_session_timeout: 10000,
  types: types as pg.CustomTypesConfig,
});
pool.on('error', e => console.error('database connection lost', e.message));

export type Db = Pick<pg.ClientBase, 'query'>;

export async function rows<T extends pg.QueryResultRow>(db: Db, sql: string, values: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, values)).rows;
}
export async function one<T extends pg.QueryResultRow>(db: Db, sql: string, values: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, values)).rows[0];
}

/** The same, but when two savings wait for each other, PostgreSQL stops one and it is simply done again. */
export async function transactionAgain<T>(work: (db: Db) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await transaction(work); }
    catch (e) { if (!(e instanceof Error && 'code' in e && e.code === '40P01') || attempt === 5) throw e; }
  }
}

/** Everything inside is saved together, or nothing is. */
export async function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => { broken = true; });
    throw e;
  } finally {
    client.release(broken);
  }
}

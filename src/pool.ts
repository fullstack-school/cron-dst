// The same scheduler on a real Postgres through node-postgres.
// DATABASE_URL=postgres://… node src/pool.ts
import pg from 'pg';
import type { Db } from './once.ts';
import { SCHEMA, scheduler } from './once.ts';

// #region pool
export function fromPool(pool: pg.Pool): Db {
  return {
    query: (sql, params) => pool.query(sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

export async function start(pool: pg.Pool) {
  await pool.query(SCHEMA);
  const job = { name: 'nightly-report', zone: 'Asia/Beirut', hour: 23, minute: 30 };
  const tick = scheduler(fromPool(pool), job, async (period) => {
    console.log(`report for ${period}`); // your work goes here
  });
  // A plain timer: no cron expression, no time zone, nothing for a clock change to move.
  return setInterval(() => tick().catch((err) => console.error(err)), 60_000);
}
// #endregion

if (import.meta.main) {
  if (!process.env.DATABASE_URL) throw new Error('set DATABASE_URL');
  await start(new pg.Pool({ connectionString: process.env.DATABASE_URL }));
}

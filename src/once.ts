// A daily job at a local time that runs once per local day, whatever the clocks do.
// A plain UTC timer ticks every minute; the job's local date is its run key in Postgres.
import { localDate, offsetAt, wallAt } from './clock.ts';

export type DailyJob = { name: string; zone: string; hour: number; minute: number };

export interface Tx {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}
export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS job_runs (
  job     text        NOT NULL,
  period  date        NOT NULL,
  ran_at  timestamptz NOT NULL,
  PRIMARY KEY (job, period)
)`;

// #region dueAt
/**
 * When the job is due on a local date. A time the spring change skips runs that many minutes
 * after the jump (02:30 becomes 03:30); a time the fall change repeats runs on its first pass.
 * That is how JavaScript's Date and RFC 5545 resolve a local time.
 */
export function dueAt(job: DailyJob, date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, job.hour, job.minute);
  const before = offsetAt(wall - 86_400_000, job.zone);
  const after = offsetAt(wall + 86_400_000, job.zone);
  const fits = (off: number) => {
    const w = wallAt(wall - off, job.zone);
    return w.day === d && w.hour === job.hour && w.minute === job.minute;
  };
  const candidates = [before, after].filter(fits).map((off) => wall - off);
  if (candidates.length) return Math.min(...candidates);
  return wall - before; // the time doesn't exist that night
}
// #endregion

// #region tick
/**
 * Call once a minute, from as many processes as you like. Runs the job at most once per local
 * date: the INSERT is the lock, and a failed run rolls it back so the next tick tries again.
 */
export function scheduler(db: Db, job: DailyJob, work: (period: string) => Promise<void>) {
  let settled = ''; // the last period this process saw run, to skip the query until tomorrow
  return async function tick(now = Date.now()): Promise<boolean> {
    const period = localDate(now, job.zone);
    if (period === settled || now < dueAt(job, period)) return false;
    const ran = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO job_runs (job, period, ran_at) VALUES ($1, $2, $3)
         ON CONFLICT (job, period) DO NOTHING RETURNING period`,
        [job.name, period, new Date(now)],
      );
      if (rows.length === 0) return false; // another tick or process has it
      await work(period);
      return true;
    });
    settled = period;
    return ran;
  };
}
// #endregion

// Drives the run-key scheduler through one clock change: a tick every minute for three days,
// every tick fired twice by each of two processes. `npm run once -- beirut-fall`
import { PGlite } from '@electric-sql/pglite';
import { CASES } from './cases.ts';
import { localDate, localTime } from './clock.ts';
import { type Db, dueAt, SCHEMA, scheduler } from './once.ts';

const id = process.argv[2] ?? 'beirut-fall';
const c = CASES.find((x) => x.id === id && !x.expr.startsWith('*/'));
if (!c)
  throw new Error(
    `pick a daily case: ${CASES.filter((x) => !x.expr.startsWith('*/')).map((x) => x.id)}`,
  );
const [minute, hour] = c.expr.split(' ').map(Number);
const job = { name: 'report', zone: c.zone, hour, minute };

const pg = new PGlite();
await pg.exec(SCHEMA);
let now = 0;
let calls = 0;
const ran: string[] = [];
const work = async (period: string) => {
  ran.push(`${period}  ran at ${localTime(now, c.zone)}`);
};
const a = scheduler(pg as unknown as Db, job, work);
const b = scheduler(pg as unknown as Db, job, work);
// Start an hour before the run on the night before the change.
const from = dueAt(job, localDate(Date.parse(c.at) - 36 * 3_600_000, c.zone)) - 3_600_000;
for (now = from; now < from + 3 * 86_400_000; now += 60_000) {
  await Promise.all([a(now), b(now), a(now), b(now)]);
  calls += 4;
}
const { rows } = await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM job_runs');
console.log(
  `${c.label}, ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${c.zone}, ${calls} ticks`,
);
for (const line of ran) console.log(`  ${line}`);
console.log(`rows in job_runs: ${rows[0].n}, change night ${localDate(Date.parse(c.at), c.zone)}`);
await pg.close();

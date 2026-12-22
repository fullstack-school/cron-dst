// Runs one scheduler on one case under a fake clock and prints every fire as JSON.
// Usage: TZ=<process zone> node src/fire.ts <library> <case id>
// The matrix starts one process per run, because the process TZ can only be set at start.
import FakeTimers from '@sinonjs/fake-timers';
import { CASES, HOURS_EACH_SIDE, type Library } from './cases.ts';

const [library, caseId] = process.argv.slice(2) as [Library, string];
const c = CASES.find((x) => x.id === caseId);
if (!c) throw new Error(`unknown case ${caseId}`);

const from = Date.parse(c.at) - HOURS_EACH_SIDE * 3_600_000;
const until = Date.parse(c.at) + HOURS_EACH_SIDE * 3_600_000;
const fires: number[] = [];
const MAX_FIRES = 1000;

function done(extra: Record<string, unknown> = {}) {
  process.stdout.write(
    `${JSON.stringify({ library, case: c?.id, tz: process.env.TZ, fires, ...extra })}\n`,
  );
  process.exit(0);
}

function onFire() {
  fires.push(Date.now());
  if (fires.length >= MAX_FIRES) done({ runaway: true });
}

async function withFakeTimers(start: () => Promise<() => void>) {
  const clock = FakeTimers.install({
    now: from,
    toFake: [
      'Date',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
    ],
  });
  const stop = await start();
  while (Date.now() < until) await clock.tickAsync(60_000);
  stop();
}

// #region libraries
if (library === 'node-cron') {
  const cron = (await import('node-cron')).default;
  await withFakeTimers(async () => {
    const task = cron.schedule(c.expr, onFire, { timezone: c.zone });
    return () => task.stop();
  });
} else if (library === 'cron') {
  const { CronJob } = await import('cron');
  await withFakeTimers(async () => {
    const job = CronJob.from({ cronTime: c.expr, onTick: onFire, start: true, timeZone: c.zone });
    return () => job.stop();
  });
} else if (library === 'croner') {
  const { Cron } = await import('croner');
  await withFakeTimers(async () => {
    const job = new Cron(c.expr, { timezone: c.zone }, onFire);
    return () => job.stop();
  });
} else if (library === 'pg-boss') {
  // pg-boss reads time from Postgres, so it gets its own TestClock, which moves now() in the
  // database too. PGlite is Postgres compiled to WebAssembly, in this process.
  const { PGlite } = await import('@electric-sql/pglite');
  const { PgBoss, TestClock, fromPglite } = await import('pg-boss');
  const pg = new PGlite();
  const clock = new TestClock(from);
  const boss = new PgBoss({ db: fromPglite(pg), backend: 'pglite', clock, supervise: false });
  boss.on('error', (e) => process.stderr.write(`pg-boss: ${e.message}\n`));
  await boss.start();
  await boss.createQueue('report');
  await boss.schedule('report', c.expr, null, { tz: c.zone });
  while (clock.now() < until) await clock.tick(60_000);
  const { rows } = await pg.query<{ created_on: Date }>(
    `SELECT created_on FROM pgboss.job WHERE name = 'report' ORDER BY created_on`,
  );
  fires.push(...rows.map((r) => new Date(r.created_on).getTime()));
}
// #endregion
else throw new Error(`unknown library ${library}`);

done();

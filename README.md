# cron-dst

[![ci](https://github.com/fullstack-school/cron-dst/actions/workflows/ci.yml/badge.svg)](https://github.com/fullstack-school/cron-dst/actions/workflows/ci.yml) [![Node 24.7+](https://img.shields.io/badge/node-24.7%2B-2f6f4f)](https://nodejs.org) [![Article](https://img.shields.io/badge/article-fullstack.school-2f6f4f)](https://fullstack.school/cron-job-daylight-savings/) [![Open in Codespaces](https://img.shields.io/badge/open_in-Codespaces-24292f?logo=github&logoColor=white)](https://codespaces.new/fullstack-school/cron-dst)

Runs node-cron, cron, croner and pg-boss through six daylight saving changes under a fake clock, records every fire, and has a daily job that runs once per local day.

<!-- run compare -->
```console
$ npm run -s matrix -- ny-spring beirut-fall
New York, 8 Mar, 30 2 * * *: 02:30 does not exist that night
                    process TZ=UTC              process TZ=America/New_York
  node-cron 4.6.0   skipped                     skipped
  cron 5.0.1        03:00 -04:00, at the jump   03:00 -04:00, at the jump
  croner 11.2.0     03:00 -04:00, at the jump   03:00 -04:00, at the jump
  pg-boss 12.43.0   skipped                     skipped
Beirut, 25 Oct, 30 23 * * *: 23:30 on the 24th happens twice
                    process TZ=UTC             process TZ=Asia/Beirut
  node-cron 4.6.0   23:30 +02:00, 1 h late     skipped
  cron 5.0.1        23:30 +03:00, first pass   23:30 +03:00, first pass
  croner 11.2.0     23:30 +03:00, first pass   23:30 +03:00, first pass
  pg-boss 12.43.0   23:30 +03:00, first pass   23:30 +03:00, first pass
```

## What it shows

The article, [Does your cron job skip or run twice at daylight savings?](https://fullstack.school/cron-job-daylight-savings/),
has the full table for New York, Lord Howe and Beirut.

- On the spring day, node-cron 4.6.0 and pg-boss 12.43.0 never run a daily job whose time the clocks skip.
  cron 5.0.1 and croner 11.2.0 run it the minute the clock jumps, as Vixie cron does.
- On the fall-back night west of UTC, all four run the repeated 01:30 once, on its first pass. East of UTC,
  node-cron runs it on the second pass (an hour late in Beirut, 30 minutes in Lord Howe) when the process is on
  UTC, and not at all when the process runs in the same zone, though its `timezone` option is set.
- Every 30 minutes through the repeated hour, cron, croner and pg-boss run 8 of 8 times. node-cron runs 6, or 4
  with the process in Beirut.
- The run-key scheduler in `src/once.ts`, ticked four times a minute from two processes, runs once per local day
  through all six changes.

## Run it

```bash
git clone https://github.com/fullstack-school/cron-dst.git && cd cron-dst
npm install
npm test
npm run matrix                 # every case, about 90 seconds; writes results/matrix.json
npm run once -- beirut-fall    # the run-key scheduler through one change
```

<!-- run -->
```console
$ npm run -s once -- beirut-fall
Beirut, 25 Oct, 23:30 Asia/Beirut, 17280 ticks
  2026-10-23  ran at 23:30 +03:00
  2026-10-24  ran at 23:30 +03:00
  2026-10-25  ran at 23:30 +02:00
rows in job_runs: 3, change night 2026-10-24
```

## Use it in your project

Tick with a plain timer and let a primary key on the job and its local date decide:

<!-- include: src/once.ts#tick -->
```ts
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
```

With node-postgres, `src/pool.ts` has the `Db` adapter and the `setInterval` that drives it.

## How it works

| File | What it does |
|---|---|
| `src/cases.ts` | The six 2026 clock changes and the expression each one tests, plus two every-30-minutes cases |
| `src/fire.ts` | Runs one library on one case under `@sinonjs/fake-timers`; pg-boss runs on PGlite with its own `TestClock`, which moves `now()` in the database too |
| `src/matrix.ts` | Starts `fire.ts` once per library, case and process TZ, and labels each result against what Vixie cron does |
| `src/once.ts` | `dueAt` (a local time on a date, gaps and repeats resolved) and `scheduler` (the run key) |
| `src/pool.ts` | The scheduler on node-postgres |
| `src/once-demo.ts` | Three days of ticks through one change |

## What the tests prove

- `matrix.test.ts`: each library and version does what the table above says, in both process time zones. A
  release that changes it fails here first.
- `once.test.ts`: through every change, ticks from two processes, each fired twice, give one run per local date;
  a time the spring change skips runs as many minutes after the jump; a run that throws is retried on the next tick.
- `clock.test.ts`: each case is a real change at the instant it names, and Lord Howe's is 30 minutes.

## Limits

The clock is fake: each run is 4 hours of schedule in a few seconds, and real timers drift. node-cron's fix for
the process-TZ stall ([#626](https://github.com/node-cron/node-cron/pull/626)) is merged but not in 4.6.0, the
version on npm. The run-key scheduler holds a transaction open while the job runs, so a long job wants a job
queue behind it. A process that starts after the due time runs that day's job on its first tick.

MIT licence. Questions and corrections: [open an issue](https://github.com/fullstack-school/cron-dst/issues).

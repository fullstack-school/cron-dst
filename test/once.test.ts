import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { CASES } from '../src/cases.ts';
import { localDate, localTime } from '../src/clock.ts';
import { type DailyJob, type Db, dueAt, SCHEMA, scheduler } from '../src/once.ts';

// Every daily case in the matrix, as a job at the same local time.
const daily = CASES.filter((c) => !c.expr.startsWith('*/'));

for (const c of daily) {
  const [minute, hour] = c.expr.split(' ').map(Number);
  const job: DailyJob = { name: `report-${c.id}`, zone: c.zone, hour, minute };

  test(`${c.label} (${c.change}): ${c.expr} runs once a day for four days, ticked twice a minute by two processes`, async () => {
    const pg = new PGlite();
    await pg.exec(SCHEMA);
    const db = pg as unknown as Db;
    const runs: { period: string; at: number }[] = [];
    let now = 0;
    const work = async (period: string) => {
      runs.push({ period, at: now });
    };
    const a = scheduler(db, job, work);
    const b = scheduler(db, job, work);
    const from = Date.parse(c.at) - 2 * 86_400_000;
    for (now = from; now < from + 4 * 86_400_000; now += 60_000) {
      // Every tick fires twice, as a library that double-fires would, from two processes at once.
      await Promise.all([a(now), b(now), a(now), b(now)]);
    }
    const periods = runs.map((r) => r.period);
    assert.equal(new Set(periods).size, periods.length, 'no local date ran twice');
    // Every local date the four days touch whose due time came before the end. A date that was
    // already due when the first tick ran (the process started late) runs on that first tick.
    const expected = new Set<string>();
    for (let t = from; t < from + 4 * 86_400_000; t += 3_600_000) {
      const d = localDate(t, c.zone);
      if (dueAt(job, d) < from + 4 * 86_400_000) expected.add(d);
    }
    assert.deepEqual(periods, [...expected], 'one run for each local date, in order');
    const night = localDate(Date.parse(c.at), c.zone);
    const onNight = runs.find((r) => r.period === night);
    assert.ok(onNight, 'the night of the change has its run');
    assert.equal(onNight.at, dueAt(job, night));
    const { rows } = await pg.query('SELECT count(*)::int AS n FROM job_runs');
    assert.deepEqual(rows, [{ n: expected.size }]);
    await pg.close();
  });
}

test('a skipped time runs as many minutes after the jump; a repeated one on its first pass', () => {
  const at = (zone: string, h: number, m: number, date: string) =>
    localTime(dueAt({ name: 'x', zone, hour: h, minute: m }, date), zone);
  assert.equal(at('America/New_York', 2, 30, '2026-03-08'), '03:30 -04:00');
  assert.equal(at('America/New_York', 1, 30, '2026-11-01'), '01:30 -04:00');
  assert.equal(at('Australia/Lord_Howe', 2, 15, '2026-10-04'), '02:45 +11:00');
  assert.equal(at('Australia/Lord_Howe', 1, 45, '2026-04-05'), '01:45 +11:00');
  assert.equal(at('Asia/Beirut', 0, 30, '2026-03-29'), '01:30 +03:00');
  assert.equal(at('Asia/Beirut', 23, 30, '2026-10-24'), '23:30 +03:00');
});

test('a run that throws is rolled back and runs again on the next tick', async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  const job: DailyJob = { name: 'flaky', zone: 'Asia/Beirut', hour: 23, minute: 30 };
  let calls = 0;
  const tick = scheduler(pg as unknown as Db, job, async () => {
    calls++;
    if (calls === 1) throw new Error('first try fails');
  });
  const due = dueAt(job, '2026-10-24');
  await assert.rejects(tick(due));
  assert.equal(await tick(due + 60_000), true);
  assert.equal(await tick(due + 120_000), false);
  assert.equal(calls, 2);
  await pg.close();
});

// Pins what each scheduler does today. When a release changes it, this fails: re-run
// `npm run matrix`, check the new behaviour, and update the table here and in the README.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { CASES, LIBRARIES } from '../src/cases.ts';
import { describe as cell, type Run, runMatrix } from '../src/matrix.ts';

let runs: Run[] = [];
before(async () => {
  runs = await runMatrix();
});

const got = (library: string, id: string, tz: 'UTC' | 'zone') => {
  const c = CASES.find((x) => x.id === id);
  if (!c) throw new Error(id);
  const r = runs.find(
    (x) => x.library === library && x.case === id && x.tz === (tz === 'UTC' ? 'UTC' : c.zone),
  );
  if (!r) throw new Error(`${library} ${id} ${tz}`);
  return cell(c, r);
};

test('on the spring day, node-cron and pg-boss skip a daily time that does not exist; cron and croner run it at the jump', () => {
  for (const tz of ['UTC', 'zone'] as const) {
    for (const id of ['ny-spring', 'lh-spring', 'beirut-spring']) {
      assert.equal(got('node-cron', id, tz), 'skipped', `node-cron ${id} ${tz}`);
      assert.equal(got('pg-boss', id, tz), 'skipped', `pg-boss ${id} ${tz}`);
      assert.match(got('cron', id, tz), /at the jump$/);
      assert.match(got('croner', id, tz), /at the jump$/);
    }
  }
  assert.equal(got('cron', 'ny-spring', 'UTC'), '03:00 -04:00, at the jump');
  assert.equal(got('croner', 'lh-spring', 'UTC'), '02:30 +11:00, at the jump');
});

test('in New York (west of UTC) every library runs the repeated 01:30 once, on its first pass', () => {
  for (const library of LIBRARIES)
    for (const tz of ['UTC', 'zone'] as const)
      assert.equal(got(library, 'ny-fall', tz), '01:30 -04:00, first pass', `${library} ${tz}`);
});

test('east of UTC, node-cron runs the repeated time on its second pass with the process on UTC, and not at all with the process in the zone', () => {
  assert.equal(got('node-cron', 'beirut-fall', 'UTC'), '23:30 +02:00, 1 h late');
  assert.equal(got('node-cron', 'beirut-fall', 'zone'), 'skipped');
  assert.equal(got('node-cron', 'lh-fall', 'UTC'), '01:45 +10:30, 30 min late');
  assert.equal(got('node-cron', 'lh-fall', 'zone'), 'skipped');
  for (const library of ['cron', 'croner', 'pg-boss'])
    for (const tz of ['UTC', 'zone'] as const) {
      assert.equal(got(library, 'beirut-fall', tz), '23:30 +03:00, first pass');
      assert.equal(got(library, 'lh-fall', tz), '01:45 +11:00, first pass');
    }
});

test('every 30 minutes: cron, croner and pg-boss run both passes of the repeated hour; node-cron misses a pass, or both', () => {
  for (const library of ['cron', 'croner', 'pg-boss'])
    for (const id of ['ny-fall-every30', 'beirut-fall-every30'])
      for (const tz of ['UTC', 'zone'] as const) assert.equal(got(library, id, tz), '8 of 8 runs');
  assert.equal(
    got('node-cron', 'ny-fall-every30', 'UTC'),
    '6 of 8 runs, none at 01:00 -05:00, 01:30 -05:00',
  );
  assert.equal(
    got('node-cron', 'beirut-fall-every30', 'UTC'),
    '6 of 8 runs, none at 23:00 +03:00, 23:30 +03:00',
  );
  assert.equal(
    got('node-cron', 'beirut-fall-every30', 'zone'),
    '4 of 8 runs, none at 23:00 +03:00, 23:30 +03:00, 23:00 +02:00, 23:30 +02:00',
  );
});

test('no run hung or looped', () => {
  assert.equal(runs.length, CASES.length * LIBRARIES.length * 2);
  for (const r of runs) assert.ok(!r.hung && !r.runaway, `${r.library} ${r.case} ${r.tz}`);
});

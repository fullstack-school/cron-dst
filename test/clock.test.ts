import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CASES } from '../src/cases.ts';
import { localTime, offsetAt } from '../src/clock.ts';

test('each case is a real clock change at the instant it names', () => {
  for (const c of CASES) {
    const at = Date.parse(c.at);
    const before = offsetAt(at - 60_000, c.zone);
    const after = offsetAt(at, c.zone);
    if (c.change === 'spring') assert.ok(after > before, c.id);
    else assert.ok(after < before, c.id);
  }
});

test('Lord Howe moves 30 minutes, the others an hour', () => {
  const shift = (id: string) => {
    const c = CASES.find((x) => x.id === id);
    if (!c) throw new Error(id);
    const at = Date.parse(c.at);
    return Math.abs(offsetAt(at, c.zone) - offsetAt(at - 60_000, c.zone)) / 60_000;
  };
  assert.equal(shift('lh-spring'), 30);
  assert.equal(shift('lh-fall'), 30);
  assert.equal(shift('ny-spring'), 60);
  assert.equal(shift('beirut-fall'), 60);
  assert.equal(localTime(Date.parse('2026-10-24T20:30:00Z'), 'Asia/Beirut'), '23:30 +03:00');
  assert.equal(localTime(Date.parse('2026-10-24T21:30:00Z'), 'Asia/Beirut'), '23:30 +02:00');
});

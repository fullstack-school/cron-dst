// Runs every library on every case, once with the process on UTC and once in the case's own zone,
// and prints what each run did. `npm run matrix` (add --json for the raw fires).
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { promisify } from 'node:util';
import { CASES, type Case, HOURS_EACH_SIDE, LIBRARIES, type Library } from './cases.ts';
import { localTime, wallAt } from './clock.ts';

const run = promisify(execFile);

export type Run = {
  library: Library;
  case: string;
  tz: string;
  fires: number[];
  runaway?: boolean;
  hung?: boolean;
};

export function version(library: Library): string {
  const url = new URL(`../node_modules/${library}/package.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')).version;
}

async function fire(library: Library, c: Case, tz: string): Promise<Run> {
  try {
    const { stdout } = await run(process.execPath, ['src/fire.ts', library, c.id], {
      env: { ...process.env, TZ: tz },
      timeout: 600_000,
      maxBuffer: 1 << 24,
    });
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
  } catch {
    return { library, case: c.id, tz, fires: [], hung: true };
  }
}

export async function runMatrix(cases: Case[] = CASES): Promise<Run[]> {
  const jobs: (() => Promise<Run>)[] = [];
  for (const c of cases)
    for (const library of LIBRARIES)
      for (const tz of ['UTC', c.zone]) jobs.push(() => fire(library, c, tz));
  const out: Run[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism()) }, worker));
  return out;
}

/** Every instant in the window whose local wall time matches a daily "M H * * *" expression. */
export function wallMatches(c: Case): number[] {
  const [m, h] = c.expr.split(' ').map(Number);
  const from = Date.parse(c.at) - HOURS_EACH_SIDE * 3_600_000;
  const out: number[] = [];
  for (let t = from; t < from + 2 * HOURS_EACH_SIDE * 3_600_000; t += 60_000) {
    const w = wallAt(t, c.zone);
    if (w.hour === h && w.minute === m) out.push(t);
  }
  return out;
}

// #region describe
/** One cell of the table: what a run did, measured against what Vixie cron does. */
export function describe(c: Case, r: Run): string {
  if (r.hung) return 'hung';
  if (r.runaway) return `runaway (${r.fires.length}+ fires)`;
  const t = (ms: number) => localTime(ms, c.zone);
  if (c.expr.startsWith('*/')) {
    // An interval job should run every 30 minutes of real time, both passes of a repeated hour.
    const from = Date.parse(c.at) - HOURS_EACH_SIDE * 3_600_000;
    const expected: number[] = [];
    for (let x = from + 1_800_000; x <= from + 2 * HOURS_EACH_SIDE * 3_600_000; x += 1_800_000)
      expected.push(x);
    const missing = expected.filter((x) => !r.fires.includes(x));
    const got = `${r.fires.length} of ${expected.length} runs`;
    return missing.length ? `${got}, none at ${missing.map(t).join(', ')}` : got;
  }
  if (r.fires.length === 0) return 'skipped';
  if (r.fires.length > 1) return `twice: ${r.fires.map(t).join(', ')}`;
  const [fired] = r.fires;
  const matches = wallMatches(c);
  if (c.change === 'spring') {
    // The time doesn't exist; Vixie cron runs it as soon as the clock jumps.
    return fired === Date.parse(c.at) ? `${t(fired)}, at the jump` : `${t(fired)}`;
  }
  const late = (fired - matches[0]) / 60_000;
  if (late === 0) return `${t(fired)}, first pass`;
  return `${t(fired)}, ${late % 60 === 0 ? `${late / 60} h` : `${late} min`} late`;
}
// #endregion

export function table(runs: Run[], cases: Case[] = CASES): string {
  const lines: string[] = [];
  for (const c of cases) {
    const cell = (library: Library, tz: string) => {
      const r = runs.find((x) => x.library === library && x.case === c.id && x.tz === tz);
      return r ? describe(c, r) : '?';
    };
    const width = Math.max(16, ...LIBRARIES.map((l) => cell(l, 'UTC').length)) + 3;
    lines.push(`${c.label}, ${c.expr}: ${c.meaning}`);
    lines.push(`  ${''.padEnd(18)}${'process TZ=UTC'.padEnd(width)}process TZ=${c.zone}`);
    for (const library of LIBRARIES)
      lines.push(
        `  ${`${library} ${version(library)}`.padEnd(18)}${cell(library, 'UTC').padEnd(width)}${cell(library, c.zone)}`,
      );
  }
  return lines.join('\n');
}

if (import.meta.main) {
  const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const cases = ids.length ? CASES.filter((c) => ids.includes(c.id)) : CASES;
  const runs = await runMatrix(cases);
  if (!ids.length)
    writeFileSync(
      new URL('../results/matrix.json', import.meta.url),
      `${JSON.stringify(runs, null, 1)}\n`,
    );
  if (process.argv.includes('--json')) console.log(JSON.stringify(runs));
  else console.log(table(runs, cases));
}

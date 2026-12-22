// The clock changes the matrix runs through, and the schedule each one tests.
// Dates are the 2026 transitions from the IANA tz database, as Node's ICU reports them.

export type Case = {
  id: string;
  zone: string;
  change: 'spring' | 'fall';
  label: string;
  /** The cron expression under test. */
  expr: string;
  /** The instant the clocks change, UTC. */
  at: string;
  /** What the expression means on that night, in words. */
  meaning: string;
};

// #region cases
export const CASES: Case[] = [
  {
    id: 'ny-spring',
    zone: 'America/New_York',
    change: 'spring',
    label: 'New York, 8 Mar',
    expr: '30 2 * * *',
    at: '2026-03-08T07:00:00Z', // 02:00 EST becomes 03:00 EDT
    meaning: '02:30 does not exist that night',
  },
  {
    id: 'ny-fall',
    zone: 'America/New_York',
    change: 'fall',
    label: 'New York, 1 Nov',
    expr: '30 1 * * *',
    at: '2026-11-01T06:00:00Z', // 02:00 EDT becomes 01:00 EST
    meaning: '01:30 happens twice',
  },
  {
    id: 'lh-spring',
    zone: 'Australia/Lord_Howe',
    change: 'spring',
    label: 'Lord Howe, 4 Oct',
    expr: '15 2 * * *',
    at: '2026-10-03T15:30:00Z', // 02:00 +10:30 becomes 02:30 +11, a 30-minute jump
    meaning: '02:15 does not exist that night',
  },
  {
    id: 'lh-fall',
    zone: 'Australia/Lord_Howe',
    change: 'fall',
    label: 'Lord Howe, 5 Apr',
    expr: '45 1 * * *',
    at: '2026-04-04T15:00:00Z', // 02:00 +11 becomes 01:30 +10:30
    meaning: '01:45 happens twice',
  },
  {
    id: 'beirut-spring',
    zone: 'Asia/Beirut',
    change: 'spring',
    label: 'Beirut, 29 Mar',
    expr: '30 0 * * *',
    at: '2026-03-28T22:00:00Z', // midnight EET becomes 01:00 EEST
    meaning: '00:30 does not exist that night',
  },
  {
    id: 'beirut-fall',
    zone: 'Asia/Beirut',
    change: 'fall',
    label: 'Beirut, 25 Oct',
    expr: '30 23 * * *',
    at: '2026-10-24T21:00:00Z', // midnight EEST becomes 23:00 EET on the 24th
    meaning: '23:30 on the 24th happens twice',
  },
  {
    id: 'ny-fall-every30',
    zone: 'America/New_York',
    change: 'fall',
    label: 'New York, 1 Nov',
    expr: '*/30 * * * *',
    at: '2026-11-01T06:00:00Z',
    meaning: 'every 30 minutes through the repeated hour',
  },
  {
    id: 'beirut-fall-every30',
    zone: 'Asia/Beirut',
    change: 'fall',
    label: 'Beirut, 25 Oct',
    expr: '*/30 * * * *',
    at: '2026-10-24T21:00:00Z',
    meaning: 'every 30 minutes through the repeated hour',
  },
];
// #endregion

export const LIBRARIES = ['node-cron', 'cron', 'croner', 'pg-boss'] as const;
export type Library = (typeof LIBRARIES)[number];

/** Hours of clock the runner drives on each side of the change. */
export const HOURS_EACH_SIDE = 2;

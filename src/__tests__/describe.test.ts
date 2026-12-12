import { describe, expect, it } from 'vitest';
import type { Entry, Routine, Variable } from '../db';
import { periodTotals, perPeriod, routineDetail, summarize, trackerDetail } from '../lib/describe';
import { rangeDays } from '../lib/overview';

const base = { household_id: null, updated_at: '', deleted_at: null };

describe('summarize', () => {
  it('gives mean, median, min, max and sample standard deviation', () => {
    const s = summarize([2, 4, 4, 4, 5, 5, 7, 9])!;
    expect(s).toMatchObject({ n: 8, sum: 40, mean: 5, median: 4.5, min: 2, max: 9 });
    // Sample SD of this set: sqrt(32 / 7)
    expect(s.sd).toBeCloseTo(Math.sqrt(32 / 7), 10);
    expect(summarize([3])!.sd).toBeNaN();
    expect(summarize([3, 1, 2])!.median).toBe(2);
    expect(summarize([])).toBeNull();
  });
});

describe('averages by mode', () => {
  it('divides by days, weeks or logged days', () => {
    expect(perPeriod(14, 14, 4, 'day')).toBe(1);
    expect(perPeriod(14, 14, 4, 'week')).toBe(7);
    expect(perPeriod(14, 14, 4, 'logged')).toBe(3.5);
    expect(perPeriod(3, 7, 0, 'logged')).toBeNaN();
  });

  it('groups totals per day, per complete week back from the last day, or per logged day', () => {
    const perDay = [1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 3];
    const logged = perDay.map((n) => n > 0);
    expect(periodTotals(perDay, logged, 'day')).toHaveLength(15);
    expect(periodTotals(perDay, logged, 'week')).toEqual([0, 5]); // days 2–8 and 9–15; the oldest day is not a whole week
    expect(periodTotals(perDay, logged, 'logged')).toEqual([1, 2, 3]);
  });
});

describe('trackerDetail', () => {
  const v = (o: Partial<Variable>): Variable => ({ ...base, id: 'x', tracker_id: 't', label: 'X', type: 'count', unit: null, levels: null, sort: 0, archived: false, ...o });
  const right = v({ id: 'r', label: 'Höger' });
  const ml = v({ id: 'ml', label: 'Flaska', type: 'number', unit: 'ml', sort: 1 });
  const fever = v({ id: 'f', label: 'Feber', type: 'binary', sort: 2 });
  const size = v({ id: 's', label: 'Mängd', type: 'ordinal', levels: ['Lite', 'Mycket'], sort: 3 });
  const e = (id: string, d: number, h: number, vals: Entry['vals']): Entry => ({ ...base, id, tracker_id: 't', at: new Date(2026, 11, d, h).toISOString(), note: null, created_by: null, vals });
  const today = new Date(2026, 11, 14);
  const days = rangeDays(today, 7); // 8–14 December
  const entries = [
    e('old', 1, 8, { r: true }), // before the range
    e('1', 8, 6, { r: 2, ml: 100 }),
    e('2', 8, 12, { ml: 200, f: 'Yes', s: 'Mycket' }),
    e('3', 10, 18, { r: true, f: 'No', s: 'Mycket' }),
  ];

  it('counts entries per period, time of day and gaps', () => {
    const d = trackerDetail([right, ml, fever, size], entries, days, 'logged');
    expect(d).toMatchObject({ days: 7, loggedDays: 2, entries: 3, perPeriod: 1.5 });
    expect(d.spread).toMatchObject({ n: 2, mean: 1.5, min: 1, max: 2 });
    expect(d.timeOfDay).toEqual({ first: 6 * 60, median: 12 * 60, last: 18 * 60 });
    expect(d.gap).toMatchObject({ n: 2, min: 6 * 60, max: 54 * 60 });
    expect(trackerDetail([right], entries, days, 'day').perPeriod).toBeCloseTo(3 / 7);
  });

  it('describes each variable by its type', () => {
    const [r, m, f, s] = trackerDetail([right, ml, fever, size], entries, days, 'logged').vars;
    expect(r).toMatchObject({ entries: 2, times: 3, perPeriod: 1.5 });
    expect(m.values).toMatchObject({ n: 2, sum: 300, mean: 150, median: 150 });
    expect(m.totalPerPeriod).toBe(150);
    expect(f).toMatchObject({ yes: 1, no: 1 });
    expect(s.levels).toEqual([{ level: 'Lite', n: 0 }, { level: 'Mycket', n: 2 }]);
  });
});

describe('routineDetail', () => {
  const r: Routine = { ...base, id: 'r', name: 'Medicin', days: [0, 1, 2, 3, 4, 5, 6], target: 2, times: ['08:00', '20:00'], pauses: [], sort: 0, created_at: new Date(2026, 11, 1).toISOString() };
  const today = new Date(2026, 11, 14); // a Monday
  const days = rangeDays(today, 7); // Tue 8 – Mon 14
  const done = new Set(['2026-12-08|0', '2026-12-08|1', '2026-12-09|0', '2026-12-14|0']);

  it('counts done, partly and missed days (not today), per weekday and per time', () => {
    const d = routineDetail(r, done, days, today);
    expect(d).toMatchObject({ planned: 7, done: 1, partly: 1, missed: 4 });
    expect(d.weekdays.find((w) => w.weekday === 1)).toEqual({ weekday: 1, planned: 1, done: 1 }); // Tuesday
    expect(d.slots).toEqual([{ slot: 0, time: '08:00', done: 3 }, { slot: 1, time: '20:00', done: 1 }]);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { saveRoutine } from '../data/routines';
import { byFirstTime, cleanOverrides, timesFor } from '../lib/routines';

const D = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const fri = D(2026, 12, 11), sat = D(2026, 12, 12), sun = D(2026, 12, 13), wed = D(2026, 12, 9);

describe('timesFor', () => {
  const r = { times: ['07:00'], time_overrides: [{ days: [5, 6], times: ['09:00'] }, { days: [2], times: ['06:30'] }] };

  it('uses the exception on its weekdays and the default otherwise', () => {
    expect(timesFor(r, fri)).toEqual(['07:00']);
    expect(timesFor(r, sat)).toEqual(['09:00']);
    expect(timesFor(r, sun)).toEqual(['09:00']);
    expect(timesFor(r, wed)).toEqual(['06:30']);
  });

  it('no times means no times, even with exceptions stored', () => {
    expect(timesFor({ times: null, time_overrides: r.time_overrides }, sat)).toBeNull();
  });

  it('works for routines saved before exceptions existed (field missing)', () => {
    expect(timesFor({ times: ['08:00'] }, sat)).toEqual(['08:00']);
  });

  it('sorts a day by that day’s times', () => {
    const a = { times: ['07:00'], time_overrides: [{ days: [5], times: ['10:00'] }], sort: 0, name: 'a' };
    const b = { times: ['08:00'], time_overrides: [], sort: 1, name: 'b' };
    expect([a, b].sort(byFirstTime(fri)).map((x) => x.name)).toEqual(['a', 'b']);
    expect([a, b].sort(byFirstTime(sat)).map((x) => x.name)).toEqual(['b', 'a']);
  });
});

describe('cleanOverrides', () => {
  it('keeps only the routine’s weekdays, each once, and drops empty exceptions', () => {
    const out = cleanOverrides(
      [{ days: [6, 5, 5], times: ['09:00'] }, { days: [6, 1], times: ['10:00'] }, { days: [3], times: ['11:00'] }, { days: [], times: ['12:00'] }],
      [0, 1, 2, 4, 5, 6],
      1,
    );
    expect(out).toEqual([{ days: [5, 6], times: ['09:00'] }, { days: [1], times: ['10:00'] }]);
  });

  it('fits times to the number of times per day', () => {
    expect(cleanOverrides([{ days: [5], times: ['09:00'] }], [5], 3)).toEqual([{ days: [5], times: ['09:00', '13:00', '17:00'] }]);
    expect(cleanOverrides([{ days: [5], times: ['09:00', '13:00', '17:00'] }], [5], 1)).toEqual([{ days: [5], times: ['09:00'] }]);
  });
});

describe('saving exceptions', () => {
  let db: HabitDB;
  beforeEach(() => { db = new HabitDB('overrides-' + Math.random()); });
  afterEach(async () => { await db.delete(); });
  const today = D(2026, 12, 8);

  it('stores cleaned exceptions with the routine', async () => {
    const id = await saveRoutine({
      name: 'Vitaminer', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: ['07:00'],
      overrides: [{ days: [5, 6], times: ['09:00'] }], paused: false,
    }, today, undefined, db);
    expect((await db.routines.get(id))!.time_overrides).toEqual([{ days: [5, 6], times: ['09:00'] }]);
  });

  it('drops exceptions when times are turned off', async () => {
    const id = await saveRoutine({
      name: 'Vitaminer', days: [5, 6], target: 1, times: null,
      overrides: [{ days: [5, 6], times: ['09:00'] }], paused: false,
    }, today, undefined, db);
    expect((await db.routines.get(id))!.time_overrides).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Entry, Routine, Variable } from '../db';
import { fmtGap, fmtMinutes, meanGapMinutes, overall, rangeDays, routineStart, routineStat, trackerStat } from '../lib/overview';
import { slotKey } from '../lib/routines';

const base = { household_id: null, updated_at: '', deleted_at: null };
const today = new Date(2026, 11, 8); // a Tuesday
const r = (o: Partial<Routine>): Routine => ({
  ...base, id: 'r', name: 'R', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, pauses: [], sort: 0, ...o,
});
const done = (...keys: [string, number][]) => new Set(keys.map(([d, s]) => slotKey(d, s)));

describe('gaps', () => {
  it('formats minutes like the design', () => {
    expect(fmtGap(45.4)).toBe('45 min');
    expect(fmtGap(195)).toBe('3 h 15 min');
    expect(fmtGap(NaN)).toBe('–');
    // A day or more is shown in days.
    expect(fmtGap(24 * 60)).toBe('1 dag');
    expect(fmtGap(36 * 60)).toBe('1,5 dagar');
    expect(fmtGap(96 * 60)).toBe('4 dagar');
    expect(fmtGap(14.4 * 24 * 60)).toBe('14 dagar');
    expect(fmtMinutes(3005)).toBe('50 h 5 min');
  });
  it('mean gap between consecutive times', () => {
    expect(meanGapMinutes([0, 60_000 * 30, 60_000 * 90])).toBe(45);
    expect(meanGapMinutes([5])).toBeNaN();
  });
});

describe('routine stats', () => {
  it('counts done, partly, missed and not planned days', () => {
    const days = rangeDays(today, 7); // 2–8 Dec
    expect(days.length).toBe(7);
    const rt = r({ target: 2, days: [0, 1, 2, 3, 4], created_at: new Date(2026, 10, 1).toISOString() }); // weekdays
    const s = routineStat(rt, done(['2026-12-07', 0], ['2026-12-07', 1], ['2026-12-08', 0], ['2026-12-06', 0], ['2026-12-06', 1]), days, today);
    // 2 Wed, 3 Thu, 4 Fri missed; 5 Sat, 6 Sun not planned (6 Sun done anyway); 7 Mon done; 8 Tue partly
    expect(s.dots).toEqual(['missed', 'missed', 'missed', 'none', 'done', 'done', 'partly']);
    expect(s.planned).toBe(5);
    expect(s.done).toBe(1);
    expect(s.pct).toBe(20);
    expect(s.streak).toBe(1);
  });

  it('days before a routine was created are not missed', () => {
    const days = rangeDays(today, 7);
    const s = routineStat(r({ created_at: new Date(2026, 11, 7, 15).toISOString() }), done(['2026-12-07', 0]), days, today);
    expect(s.dots).toEqual(['none', 'none', 'none', 'none', 'none', 'done', 'missed']);
    expect(s.planned).toBe(2);
    expect(s.done).toBe(1);
  });

  it('older routines without created_at count from their first check-off', () => {
    expect(routineStart(r({}), done(['2026-12-05', 0], ['2026-12-03', 0]))?.getDate()).toBe(3);
    expect(routineStart(r({}), new Set())).toBeNull();
  });

  it('paused days are not planned', () => {
    const days = rangeDays(today, 7);
    const s = routineStat(r({ created_at: new Date(2026, 0, 1).toISOString(), pauses: [{ from: '2026-12-05', to: null }] }), new Set(), days, today);
    expect(s.planned).toBe(3);
    expect(s.paused).toBe(true);
  });

  it('sums all routines', () => {
    expect(overall([{ done: 1, planned: 4 }, { done: 2, planned: 2 }] as never)).toEqual({ done: 3, planned: 6, pct: 50 });
    expect(overall([])).toEqual({ done: 0, planned: 0, pct: 0 });
  });
});

describe('tracker stats', () => {
  const v = (o: Partial<Variable>): Variable => ({
    ...base, id: 'x', tracker_id: 't', label: 'X', type: 'count', unit: null, levels: null, sort: 0, archived: false, ...o,
  });
  const vars = [v({ id: 'a', label: 'Kiss' }), v({ id: 'b', label: 'Flaska', type: 'number', unit: 'ml', sort: 1 }), v({ id: 'y', label: 'Feber', type: 'binary', sort: 2 }), v({ id: 'old', archived: true, sort: 3 })];
  const e = (id: string, d: number, h: number, vals: Entry['vals']): Entry => ({
    ...base, id, tracker_id: 't', at: new Date(2026, 11, d, h).toISOString(), note: null, created_by: null, vals,
  });
  const entries = [
    e('0', 1, 8, { a: true }), // before the range
    e('1', 7, 8, { a: true, b: 100 }),
    e('2', 7, 10, { b: 50.5, y: 'Yes' }),
    e('3', 8, 8, { a: true, old: true, y: 'No' }),
  ];

  it('bars per day, split by variable, and per-variable numbers', () => {
    const s = trackerStat(vars, entries, rangeDays(today, 7));
    expect(s.total).toBe(3);
    expect(s.max).toBe(2);
    expect(s.perDay).toBeCloseTo(3 / 7);
    expect(s.gapMin).toBe(12 * 60); // 8:00 → 8:00 next day over 2 gaps
    expect(s.bars.map((b) => b.entries)).toEqual([0, 0, 0, 0, 0, 2, 1]);
    expect(s.bars[5].segments).toEqual([{ variableId: 'a', count: 1 }, { variableId: 'b', count: 2 }, { variableId: 'y', count: 1 }]);
    expect(s.bars[6].segments).toEqual([{ variableId: 'a', count: 1 }, { variableId: 'y', count: 1 }, { variableId: null, count: 1 }]);
    const [kiss, flaska, feber] = s.vars;
    expect(kiss).toMatchObject({ count: 2, pct: 67, sum: null });
    expect(kiss.gapMin).toBe(24 * 60);
    expect(flaska).toMatchObject({ count: 2, sum: 150.5, gapMin: 120 });
    expect(feber).toMatchObject({ yes: 1, no: 1 });
    expect(s.vars.length).toBe(3); // archived variables get no row
  });
});

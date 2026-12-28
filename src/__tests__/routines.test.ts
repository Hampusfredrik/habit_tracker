import { describe, expect, it } from 'vitest';
import type { Pause } from '../db';
import { addDays, dayKey } from '../lib/dates';
import {
  applyPause, bestStreak, byFirstTime, firstCheckDay, isDone, isPausedNow, laterTime, ordinal, planned,
  resizeTimes, scheduleLabel, slotKey, slotsOf, streak, type RoutineLike,
} from '../lib/routines';

const D = (y: number, m: number, d: number) => new Date(y, m - 1, d);
const every = [0, 1, 2, 3, 4, 5, 6];
const r = (o: Partial<RoutineLike> = {}): RoutineLike => ({ days: every, target: 1, pauses: [], ...o });
const doneOn = (...days: Date[]) => new Set(days.map((d) => slotKey(dayKey(d), 0)));

describe('planned / slots', () => {
  it('respects weekdays (0 = Monday)', () => {
    const mwf = r({ days: [0, 2, 4] });
    expect(planned(mwf, D(2026, 12, 7))).toBe(true); // Mon
    expect(planned(mwf, D(2026, 12, 8))).toBe(false); // Tue
    expect(planned(mwf, D(2026, 12, 11))).toBe(true); // Fri
  });

  it('is not planned on paused days', () => {
    const p = r({ pauses: [{ from: '2026-12-03', to: '2026-12-05' }, { from: '2026-12-08', to: null }] });
    expect(planned(p, D(2026, 12, 2))).toBe(true);
    expect(planned(p, D(2026, 12, 3))).toBe(false);
    expect(planned(p, D(2026, 12, 5))).toBe(false);
    expect(planned(p, D(2026, 12, 6))).toBe(true);
    expect(planned(p, D(2026, 12, 8))).toBe(false);
    expect(planned(p, D(2027, 1, 30))).toBe(false);
    expect(isPausedNow(p)).toBe(true);
  });

  it('several times a day counts as done only when all slots are done', () => {
    const h = r({ target: 3 });
    const day = D(2026, 12, 8);
    const s = new Set([slotKey('2026-12-08', 0), slotKey('2026-12-08', 2)]);
    expect(slotsOf(h, s, day)).toEqual([true, false, true]);
    expect(isDone(h, s, day)).toBe(false);
    s.add(slotKey('2026-12-08', 1));
    expect(isDone(h, s, day)).toBe(true);
  });

  it('ignores slots beyond the target (after lowering times per day)', () => {
    const s = new Set([slotKey('2026-12-08', 0), slotKey('2026-12-08', 1)]);
    expect(slotsOf(r({ target: 1 }), s, D(2026, 12, 8))).toEqual([true]);
  });
});

describe('streaks', () => {
  const today = D(2026, 12, 8);

  it('counts consecutive done days; an unfinished today does not break it', () => {
    const done = doneOn(D(2026, 12, 5), D(2026, 12, 6), D(2026, 12, 7));
    expect(streak(r(), done, today)).toBe(3);
    done.add(slotKey('2026-12-08', 0));
    expect(streak(r(), done, today)).toBe(4);
  });

  it('a missed planned day breaks the streak', () => {
    const done = doneOn(D(2026, 12, 4), D(2026, 12, 6), D(2026, 12, 7));
    expect(streak(r(), done, today)).toBe(2);
  });

  it('days that are not planned are skipped', () => {
    const mwf = r({ days: [0, 2, 4] });
    const done = doneOn(D(2026, 12, 2), D(2026, 12, 4), D(2026, 12, 7)); // Wed, Fri, Mon
    expect(streak(mwf, done, today)).toBe(3); // Tue 8 Dec is not planned
  });

  it('paused days do not break the streak', () => {
    const p = r({ pauses: [{ from: '2026-12-05', to: '2026-12-06' }] });
    const done = doneOn(D(2026, 12, 3), D(2026, 12, 4), D(2026, 12, 7));
    expect(streak(p, done, today)).toBe(3);
    expect(streak(r(), done, today)).toBe(1); // without the pause, 5–6 Dec are missed
  });

  it('streak is computed from the selected day', () => {
    const done = doneOn(D(2026, 12, 1), D(2026, 12, 2));
    expect(streak(r(), done, D(2026, 12, 2))).toBe(2);
    expect(streak(r(), done, today)).toBe(0);
  });

  it('best streak finds the longest run', () => {
    const done = doneOn(D(2026, 11, 20), D(2026, 11, 21), D(2026, 11, 22), D(2026, 11, 23), D(2026, 11, 25), D(2026, 12, 7));
    expect(bestStreak(r(), done, D(2026, 11, 1), today)).toBe(4);
    expect(firstCheckDay(done)).toEqual(D(2026, 11, 20));
    expect(firstCheckDay(new Set())).toBeNull();
  });
});

describe('pause switch', () => {
  const today = D(2026, 12, 8);

  it('pausing opens an interval from today', () => {
    expect(applyPause([], true, today)).toEqual([{ from: '2026-12-08', to: null }]);
  });

  it('unpausing ends it yesterday, so today counts', () => {
    const out = applyPause([{ from: '2026-12-01', to: null }], false, today);
    expect(out).toEqual([{ from: '2026-12-01', to: '2026-12-07' }]);
    expect(planned(r({ pauses: out }), today)).toBe(true);
    expect(planned(r({ pauses: out }), D(2026, 12, 7))).toBe(false);
  });

  it('pausing and unpausing on the same day leaves no interval', () => {
    const paused = applyPause([], true, today);
    expect(applyPause(paused, false, today)).toEqual([]);
  });

  it('keeps earlier intervals and does nothing when the state is unchanged', () => {
    const old: Pause[] = [{ from: '2026-10-01', to: '2026-10-10' }];
    expect(applyPause(old, false, today)).toEqual(old);
    const open: Pause[] = [...old, { from: '2026-12-01', to: null }];
    expect(applyPause(open, true, today)).toEqual(open);
  });
});

describe('labels and times', () => {
  it('schedule labels in Swedish', () => {
    expect(scheduleLabel(every)).toBe('Varje dag');
    expect(scheduleLabel([4, 3, 2, 1, 0])).toBe('Vardagar');
    expect(scheduleLabel([6, 5])).toBe('Helger');
    expect(scheduleLabel([4, 0, 2])).toBe('mån · ons · fre');
  });

  it('new time fields default to 4 h after the previous one', () => {
    expect(laterTime('08:00')).toBe('12:00');
    expect(laterTime('22:30')).toBe('02:30');
    expect(resizeTimes(['07:15'], 3)).toEqual(['07:15', '11:15', '15:15']);
    expect(resizeTimes(['07:15', '11:15', '15:15'], 1)).toEqual(['07:15']);
    expect(resizeTimes([], 1)).toEqual(['08:00']);
  });

  it('Swedish ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 21, 22].map(ordinal)).toEqual(['1:a', '2:a', '3:e', '4:e', '11:e', '12:e', '21:a', '22:a']);
  });

  it('routines with a time come first, sorted by time', () => {
    const list = [
      { name: 'c', times: null, sort: 0 },
      { name: 'b', times: ['21:30'], sort: 1 },
      { name: 'a', times: ['07:00'], sort: 2 },
      { name: 'd', times: null, sort: 3 },
    ];
    expect(list.sort(byFirstTime(D(2026, 12, 8))).map((x) => x.name)).toEqual(['a', 'b', 'c', 'd']);
  });
});

// ---------------------------------------------------------------------------
// Cross-check against the design file's own logic (copied from the Component
// class in design/habit-tracker-design.html), on randomised data.
// ---------------------------------------------------------------------------
type DesignHabit = { days: number[]; target: number; pauses: { from: number; to: number | null }[] };
const design = {
  wd: (d: Date) => (d.getDay() + 6) % 7,
  addDays: (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n),
  dkey: (d: Date) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(),
  planned(h: DesignHabit, d: Date) {
    if (h.days.indexOf(this.wd(d)) < 0) return false;
    const t = d.getTime();
    return !(h.pauses || []).some((p) => t >= p.from && (p.to === null || p.to === undefined || t <= p.to));
  },
  slotsOf(slots: Record<string, boolean[]>, h: DesignHabit, d: Date) {
    const saved = slots[this.dkey(d)] || [];
    const arr = [];
    for (let i = 0; i < h.target; i++) arr.push(!!saved[i]);
    return arr;
  },
  isDone(slots: Record<string, boolean[]>, h: DesignHabit, d: Date) {
    return this.slotsOf(slots, h, d).filter(Boolean).length >= h.target;
  },
  streak(slots: Record<string, boolean[]>, h: DesignHabit, from: Date) {
    let d = from;
    if (!this.isDone(slots, h, d)) d = this.addDays(d, -1);
    let n = 0;
    for (let i = 0; i < 400; i++) {
      if (this.planned(h, d)) { if (this.isDone(slots, h, d)) n++; else break; }
      d = this.addDays(d, -1);
    }
    return n;
  },
  bestStreak(slots: Record<string, boolean[]>, h: DesignHabit, today: Date) {
    let run = 0, best = 0;
    for (let i = 120; i >= 0; i--) {
      const d = this.addDays(today, -i);
      if (!this.planned(h, d)) continue;
      if (this.isDone(slots, h, d)) { run++; if (run > best) best = run; }
      else if (i > 0) run = 0;
    }
    return best;
  },
};

describe('matches the design logic (randomised)', () => {
  it('streak and best streak agree on 300 random routines', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const today = D(2026, 12, 8);
    for (let n = 0; n < 300; n++) {
      const days = every.filter(() => rnd() < 0.6);
      if (!days.length) days.push(Math.floor(rnd() * 7));
      const target = 1 + Math.floor(rnd() * 3);
      const pauses: Pause[] = [];
      if (rnd() < 0.5) {
        const a = Math.floor(rnd() * 100), len = Math.floor(rnd() * 10);
        const to = rnd() < 0.3 ? null : dayKey(addDays(today, -a + len));
        pauses.push({ from: dayKey(addDays(today, -a)), to });
      }
      const mine = new Set<string>();
      const theirs: Record<string, boolean[]> = {};
      const rate = rnd();
      for (let i = 0; i <= 120; i++) {
        const d = addDays(today, -i);
        const arr = Array.from({ length: target }, () => rnd() < rate + 0.2);
        theirs[design.dkey(d)] = arr;
        arr.forEach((on, s) => on && mine.add(slotKey(dayKey(d), s)));
      }
      const ms = (k: string | null) => {
        if (k === null) return null;
        const [y, m, d] = k.split('-').map(Number);
        return new Date(y, m - 1, d).getTime();
      };
      const h: DesignHabit = { days, target, pauses: pauses.map((p) => ({ from: ms(p.from)!, to: ms(p.to) })) };
      const routine = r({ days, target, pauses });
      for (let i = 0; i < 10; i++) {
        const from = addDays(today, -i);
        expect(streak(routine, mine, from), `streak #${n} from -${i}`).toBe(design.streak(theirs, h, from));
      }
      expect(bestStreak(routine, mine, addDays(today, -120), today), `best #${n}`).toBe(design.bestStreak(theirs, h, today));
    }
  });
});

describe('start date', () => {
  it('skips the days before it, and keeps them skipped once it has passed', async () => {
    const { applyStart, startDay, notStartedOn, planned, START_FROM } = await import('../lib/routines');
    const today = new Date(2026, 11, 21); // Monday
    const p = applyStart([], '2026-12-27', today);
    expect(p).toEqual([{ from: START_FROM, to: '2026-12-26' }]);
    const r = { days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, pauses: p };
    expect(startDay(r)).toBe('2026-12-27');
    expect(notStartedOn(r, '2026-12-26')).toBe(true);
    expect(planned(r, new Date(2026, 11, 26))).toBe(false);
    expect(planned(r, new Date(2026, 11, 27))).toBe(true);
    // Moving it or starting now while it is still to come.
    expect(applyStart(p, '2026-12-30', today)).toEqual([{ from: START_FROM, to: '2026-12-29' }]);
    expect(applyStart(p, null, today)).toEqual([]);
    expect(applyStart(p, '2026-12-21', today)).toEqual([]);
    // After it has started, the earlier days stay skipped.
    expect(applyStart(p, null, new Date(2026, 11, 28))).toEqual(p);
    // A normal pause is left alone.
    const both = applyStart([{ from: '2026-12-01', to: null }], '2026-12-24', today);
    expect(both).toContainEqual({ from: '2026-12-01', to: null });
    expect(startDay({ pauses: both })).toBe('2026-12-24');
  });

  it('saves a new routine that starts later and counts from that day', async () => {
    const { saveRoutine } = await import('../data/routines');
    const { db } = await import('../db');
    const { routineStart } = await import('../lib/overview');
    const { dayKey } = await import('../lib/dates');
    // Relative to the real date: created_at is stamped with the clock.
    const { addDays } = await import('../lib/dates');
    const today = new Date();
    const start = dayKey(addDays(today, 6));
    const id = await saveRoutine({ name: 'Löpning', days: [6], target: 1, times: null, paused: false, startsOn: start }, today);
    const r = (await db.routines.get(id))!;
    expect(dayKey(routineStart(r, new Set())!)).toBe(start);
    // Editing without the field keeps the start.
    await saveRoutine({ name: 'Löpning', days: [5, 6], target: 1, times: null, paused: true }, today, id);
    const r2 = (await db.routines.get(id))!;
    expect(r2.pauses).toContainEqual({ from: '0001-01-01', to: dayKey(addDays(today, 5)) });
    expect(r2.pauses.some((p) => p.to === null)).toBe(true);
  });
});

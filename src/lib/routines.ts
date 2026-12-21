// Routine logic, ported from the design's Component class (planned, slotsOf,
// streak, bestStreak, schedLabel, laterTime, resizeTimes, pause handling).
// Days are local calendar dates as 'YYYY-MM-DD' strings, so they compare
// correctly with < and >.

import type { Pause, Routine, TimeOverride } from '../db';
import { addDays, dayKey, weekdayIndex } from './dates';
import { sv } from '../i18n/sv';

export type RoutineLike = Pick<Routine, 'days' | 'target' | 'pauses'>;

/** Map of `${day}|${slot}` → done, for one routine. */
export type SlotMap = ReadonlySet<string>;

export const slotKey = (day: string, slot: number) => `${day}|${slot}`;

/** Parse 'YYYY-MM-DD' as a local date. */
export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isPausedOn(r: Pick<Routine, 'pauses'>, day: string): boolean {
  return (r.pauses ?? []).some((p) => day >= p.from && (p.to === null || day <= p.to));
}

export function isPausedNow(r: Pick<Routine, 'pauses'>): boolean {
  return (r.pauses ?? []).some((p) => p.to === null);
}

/** Planned = on one of the routine's weekdays and not paused. */
export function planned(r: RoutineLike, d: Date): boolean {
  if (!r.days.includes(weekdayIndex(d))) return false;
  return !isPausedOn(r, dayKey(d));
}

/** Slot states for a day, always `target` long. */
export function slotsOf(r: RoutineLike, done: SlotMap, d: Date): boolean[] {
  const k = dayKey(d);
  return Array.from({ length: r.target }, (_, i) => done.has(slotKey(k, i)));
}

export function countDone(r: RoutineLike, done: SlotMap, d: Date): number {
  return slotsOf(r, done, d).filter(Boolean).length;
}

export function isDone(r: RoutineLike, done: SlotMap, d: Date): boolean {
  return countDone(r, done, d) >= r.target;
}

/**
 * Current streak as seen from `from`: consecutive planned days that were done.
 * If `from` itself isn't done yet, counting starts the day before, so an
 * unfinished today doesn't break the streak. Unplanned (and paused) days are skipped.
 */
export function streak(r: RoutineLike, done: SlotMap, from: Date, maxDays = 800): number {
  let d = from;
  if (!isDone(r, done, d)) d = addDays(d, -1);
  let n = 0;
  for (let i = 0; i < maxDays; i++) {
    if (planned(r, d)) {
      if (isDone(r, done, d)) n++;
      else break;
    }
    d = addDays(d, -1);
  }
  return n;
}

/**
 * Longest run of done planned days between `start` and `today` (inclusive).
 * Today being unfinished does not end a run (it may still be completed).
 */
export function bestStreak(r: RoutineLike, done: SlotMap, start: Date, today: Date): number {
  let run = 0;
  let best = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    if (!planned(r, d)) continue;
    if (isDone(r, done, d)) {
      run++;
      if (run > best) best = run;
    } else if (dayKey(d) !== dayKey(today)) {
      run = 0;
    }
  }
  return best;
}

/** Earliest day with any check, as a Date, or null. */
export function firstCheckDay(done: SlotMap): Date | null {
  let min: string | null = null;
  for (const k of done) {
    const day = k.slice(0, 10);
    if (min === null || day < min) min = day;
  }
  return min ? parseDay(min) : null;
}

/** "Varje dag", "Vardagar", "Helger" or "mån · ons · fre". */
export function scheduleLabel(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const s = sorted.join(',');
  if (s === '0,1,2,3,4,5,6') return sv.routines.everyDay;
  if (s === '0,1,2,3,4') return sv.routines.weekdays;
  if (s === '5,6') return sv.routines.weekends;
  return sorted.map((i) => sv.routines.shortDays[i]).join(' · ');
}

/** Default for a new time field: 4 hours after the previous one. */
export function laterTime(t: string | undefined): string {
  const [hh, mm] = (t || '08:00').split(':');
  const h = (parseInt(hh, 10) + 4) % 24;
  return `${String(h).padStart(2, '0')}:${mm || '00'}`;
}

export function resizeTimes(times: string[], n: number): string[] {
  const out = times.slice(0, n);
  while (out.length < n) out.push(out.length ? laterTime(out[out.length - 1]) : '08:00');
  return out;
}

/** The times that apply on a given day: an override for that weekday, else the default times. */
export function timesFor(r: Pick<Routine, 'times' | 'time_overrides'>, d: Date): string[] | null {
  if (!r.times?.length) return null;
  const wd = weekdayIndex(d);
  const o = (r.time_overrides ?? []).find((x) => x.days.includes(wd));
  return o ? o.times : r.times;
}

/**
 * Tidy overrides before saving: keep only the routine's own weekdays, let each
 * weekday appear once (first wins), drop empty ones, fit times to the target.
 */
export function cleanOverrides(overrides: TimeOverride[], days: number[], target: number): TimeOverride[] {
  const used = new Set<number>();
  const out: TimeOverride[] = [];
  for (const o of overrides) {
    const ds = [...new Set(o.days)].filter((x) => days.includes(x) && !used.has(x)).sort((a, b) => a - b);
    if (!ds.length) continue;
    ds.forEach((x) => used.add(x));
    out.push({ days: ds, times: resizeTimes(o.times, target) });
  }
  return out;
}

/** Sort for a day's list: routines with a time that day first, by time; others keep their order. */
export function byFirstTime(day: Date) {
  return (a: Pick<Routine, 'times' | 'time_overrides' | 'sort'>, b: Pick<Routine, 'times' | 'time_overrides' | 'sort'>): number => {
    const ta = timesFor(a, day)?.[0] || null;
    const tb = timesFor(b, day)?.[0] || null;
    if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
    if (ta && !tb) return -1;
    if (tb && !ta) return 1;
    return a.sort - b.sort;
  };
}

/**
 * Apply a pause switch change. Pausing opens an interval from today.
 * Unpausing ends the open interval yesterday, so today counts again; an
 * interval that would end before it started (paused and unpaused the same day)
 * is dropped.
 */
// A start date is kept as a pause from the beginning of time to the day
// before it, so everything that already skips paused days (reminders on the
// server, the widget, streaks, the overview) skips the days before it too.
export const START_FROM = '0001-01-01';

const isStartPause = (p: Pause) => p.from === START_FROM && p.to !== null;

/** The first day the routine counts from by its start date (YYYY-MM-DD), or null if it has none. */
export function startDay(r: Pick<Routine, 'pauses'>): string | null {
  const p = (r.pauses ?? []).find(isStartPause);
  return p ? dayKey(addDays(parseDay(p.to!), 1)) : null;
}

/** Hasn't the routine started yet on this day? */
export function notStartedOn(r: Pick<Routine, 'pauses'>, day: string): boolean {
  const s = startDay(r);
  return s !== null && day < s;
}

/**
 * Set the start date (YYYY-MM-DD): days before it are skipped. A start on or
 * before today, or null, removes a start that is still to come; one that has
 * passed stays, so its days keep not counting as missed.
 */
export function applyStart(pauses: Pause[], start: string | null, today: Date): Pause[] {
  const t = dayKey(today);
  const old = pauses.find(isStartPause);
  const oldStart = old ? dayKey(addDays(parseDay(old.to!), 1)) : null;
  if (oldStart !== null && oldStart <= t) return pauses; // already started: history
  const rest = pauses.filter((p) => !isStartPause(p));
  if (!start || start <= t) return rest;
  return [{ from: START_FROM, to: dayKey(addDays(parseDay(start), -1)) }, ...rest];
}

export function applyPause(pauses: Pause[], paused: boolean, today: Date): Pause[] {
  const t = dayKey(today);
  const y = dayKey(addDays(today, -1));
  const wasPaused = pauses.some((p) => p.to === null);
  let out = pauses.map((p) => ({ ...p }));
  if (paused && !wasPaused) out.push({ from: t, to: null });
  if (!paused && wasPaused) {
    out = out.map((p) => (p.to === null ? { ...p, to: y } : p)).filter((p) => p.to === null || p.to >= p.from);
  }
  return out;
}

/** Swedish ordinal for time-field labels: 1:a, 2:a, 3:e … 11:e, 12:e, 21:a. */
export function ordinal(n: number): string {
  const last2 = n % 100;
  const last = n % 10;
  const a = (last === 1 || last === 2) && last2 !== 11 && last2 !== 12;
  return `${n}:${a ? 'a' : 'e'}`;
}

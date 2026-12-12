// Descriptive statistics for the overview's detail sheets, and the choice of
// what an average is taken over (per day, per week or per logged day).
//
// Definitions used (standard ones, stated here so the UI can say what it shows):
// - mean: sum / n
// - median: the middle value of the sorted values, or the mean of the two middle ones
// - standard deviation: sample standard deviation, sqrt(Σ(x − mean)² / (n − 1)); none for n < 2

import type { Entry, Routine, Variable } from '../db';
import { dayKey, weekdayIndex } from './dates';
import { countDone, planned, type SlotMap } from './routines';
import { routineStart } from './overview';
import { amountOf, choicesOf, countQty, levelsOf } from './trackers';

export type AvgMode = 'day' | 'week' | 'logged';
export const AVG_MODES: AvgMode[] = ['day', 'week', 'logged'];

export interface Summary {
  n: number;
  sum: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  sd: number; // NaN for fewer than two values
}

export function summarize(xs: number[]): Summary | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  const sum = s.reduce((a, x) => a + x, 0);
  const mean = sum / n;
  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const sd = n > 1 ? Math.sqrt(s.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : NaN;
  return { n, sum, mean, median, min: s[0], max: s[n - 1], sd };
}

/**
 * The mean of a total over the range, by mode: per day of the range, per week
 * (the range's days / 7), or per day that has anything logged. NaN if there
 * is nothing to divide by.
 */
export function perPeriod(total: number, days: number, loggedDays: number, mode: AvgMode): number {
  if (mode === 'day') return days ? total / days : NaN;
  if (mode === 'week') return days ? total / (days / 7) : NaN;
  return loggedDays ? total / loggedDays : NaN;
}

/**
 * The totals the mean is taken over, by mode: one per day of the range, one
 * per complete week counted back from the last day, or one per logged day.
 * `perDay` has one value per day of the range, oldest first.
 */
export function periodTotals(perDay: number[], logged: boolean[], mode: AvgMode): number[] {
  if (mode === 'day') return perDay;
  if (mode === 'logged') return perDay.filter((_, i) => logged[i]);
  const out: number[] = [];
  for (let end = perDay.length; end - 7 >= 0; end -= 7) out.unshift(perDay.slice(end - 7, end).reduce((a, x) => a + x, 0));
  return out;
}

// ---- Trackers ----------------------------------------------------------------

export interface VariableDetail {
  variable: Variable;
  entries: number; // entries holding it
  times: number; // for a count: every time (Höger ×2 is 2); otherwise = entries
  perPeriod: number; // times per period (mode)
  values: Summary | null; // number / duration: per entry
  totalPerPeriod: number | null; // number / duration: the sum per period (mode)
  yes: number | null; // binary
  no: number | null;
  levels: { level: string; n: number }[] | null; // scale: how often each level, in level order
  notes: string[] | null; // text: the latest ones, newest first
}

export interface TrackerDetail {
  days: number;
  loggedDays: number;
  entries: number;
  perPeriod: number; // entries per period (mode)
  spread: Summary | null; // entries per period, over the periods of the mode
  timeOfDay: { first: number; median: number; last: number } | null; // minutes after midnight
  gap: Summary | null; // minutes between consecutive entries
  vars: VariableDetail[];
}

const minutesOfDay = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};

export function trackerDetail(vars: Variable[], entries: Entry[], days: Date[], mode: AvgMode): TrackerDetail {
  const keys = days.map(dayKey);
  const index = new Map(keys.map((k, i) => [k, i]));
  const inRange = entries
    .filter((e) => index.has(dayKey(new Date(e.at))))
    .sort((a, b) => a.at.localeCompare(b.at));
  const dayOf = (e: Entry) => index.get(dayKey(new Date(e.at)))!;
  const perDay = days.map(() => 0);
  for (const e of inRange) perDay[dayOf(e)]++;
  const logged = perDay.map((n) => n > 0);
  const loggedDays = logged.filter(Boolean).length;

  const times = inRange.map((e) => new Date(e.at).getTime());
  const gaps = times.slice(1).map((t, i) => (t - times[i]) / 60000);
  const tod = summarize(inRange.map((e) => minutesOfDay(e.at)));

  const active = vars.filter((v) => !v.archived);
  const varDetails = active.map((v): VariableDetail => {
    const mine = inRange.filter((e) => v.id in e.vals);
    const timesN = mine.reduce((a, e) => a + amountOf(v, e.vals[v.id]), 0);
    const numeric = v.type === 'number' || v.type === 'duration';
    const nums = numeric ? mine.map((e) => e.vals[v.id]).filter((x): x is number => typeof x === 'number') : [];
    const levelList = v.type === 'ordinal' ? (choicesOf(v) ?? levelsOf(v)) : null;
    let levels: VariableDetail['levels'] = null;
    if (v.type === 'ordinal') {
      const counts = new Map<string, number>();
      for (const e of mine) counts.set(String(e.vals[v.id]), (counts.get(String(e.vals[v.id])) ?? 0) + 1);
      const order = [...(levelList ?? []), ...[...counts.keys()].filter((k) => !(levelList ?? []).includes(k))];
      levels = order.map((level) => ({ level, n: counts.get(level) ?? 0 }));
    }
    const total = nums.reduce((a, x) => a + x, 0);
    return {
      variable: v,
      entries: mine.length,
      times: v.type === 'count' ? mine.reduce((a, e) => a + countQty(e.vals[v.id]), 0) : timesN,
      perPeriod: perPeriod(timesN, days.length, loggedDays, mode),
      values: numeric ? summarize(nums) : null,
      totalPerPeriod: numeric ? perPeriod(total, days.length, loggedDays, mode) : null,
      yes: v.type === 'binary' ? mine.filter((e) => e.vals[v.id] === 'Yes').length : null,
      no: v.type === 'binary' ? mine.filter((e) => e.vals[v.id] === 'No').length : null,
      levels,
      notes: v.type === 'text' ? mine.map((e) => String(e.vals[v.id])).reverse().slice(0, 5) : null,
    };
  });

  return {
    days: days.length,
    loggedDays,
    entries: inRange.length,
    perPeriod: perPeriod(inRange.length, days.length, loggedDays, mode),
    spread: summarize(periodTotals(perDay, logged, mode)),
    timeOfDay: tod ? { first: tod.min, median: tod.median, last: tod.max } : null,
    gap: summarize(gaps),
    vars: varDetails,
  };
}

// ---- Routines ----------------------------------------------------------------

export interface RoutineDetail {
  planned: number; // planned days in the range, from the routine's start
  done: number;
  partly: number; // past planned days with some but not all
  missed: number; // past planned days with nothing (today is not counted until it is over)
  weekdays: { weekday: number; planned: number; done: number }[]; // the routine's weekdays, Monday first
  slots: { slot: number; time: string | null; done: number }[] | null; // more than once a day: how often each time was done
}

export function routineDetail(r: Routine, done: SlotMap, days: Date[], today: Date): RoutineDetail {
  const start = routineStart(r, done);
  const startKey = start ? dayKey(start) : null;
  const todayKey = dayKey(today);
  const weekdays = [...r.days].sort((a, b) => a - b).map((weekday) => ({ weekday, planned: 0, done: 0 }));
  const slots = r.target > 1 ? Array.from({ length: r.target }, (_, i) => ({ slot: i, time: r.times?.[i] ?? null, done: 0 })) : null;
  let plannedN = 0;
  let doneN = 0;
  let partly = 0;
  let missed = 0;
  for (const d of days) {
    const k = dayKey(d);
    if (!planned(r, d) || (startKey !== null && k < startKey)) continue;
    const c = countDone(r, done, d);
    plannedN++;
    const w = weekdays.find((x) => x.weekday === weekdayIndex(d));
    if (w) w.planned++;
    if (slots) for (const s of slots) if (done.has(`${k}|${s.slot}`)) s.done++;
    if (c >= r.target) {
      doneN++;
      if (w) w.done++;
    } else if (k < todayKey) {
      if (c > 0) partly++;
      else missed++;
    }
  }
  return { planned: plannedN, done: doneN, partly, missed, weekdays, slots };
}

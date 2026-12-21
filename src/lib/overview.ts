// Overview statistics, ported from the design's Component.renderVals (stats,
// trackerStats, meanGap, fmtGap). In the real app one entry holds all of its
// variables (entry.vals), so "entries" here are the design's grouped events.

import type { Entry, Routine, Variable } from '../db';
import { addDays, dayKey } from './dates';
import { bestStreak, countDone, firstCheckDay, isPausedNow, parseDay, planned, startDay, streak, type SlotMap } from './routines';
import { amountOf, formatNumber, round2 } from './trackers';
import { sv } from '../i18n/sv';

export type RangeDays = 7 | 30 | 90;
export const RANGES: RangeDays[] = [7, 30, 90];

/** The days of a range, oldest first, ending with today. */
export function rangeDays(today: Date, r: number): Date[] {
  const out: Date[] = [];
  for (let i = r - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}

/**
 * The days of a range that are shown for one routine or tracker: from the
 * first day anything was logged. With nothing logged, only the last day (today).
 */
export function fromFirstLog(days: Date[], first: Date | null): Date[] {
  if (!first) return days.slice(-1);
  const k = dayKey(first);
  const out = days.filter((d) => dayKey(d) >= k);
  return out.length ? out : days.slice(-1);
}

/** The first day a tracker's entries were logged, or null. */
export function firstEntryDay(entries: Pick<Entry, 'at'>[]): Date | null {
  let min: number | null = null;
  for (const e of entries) {
    const t = new Date(e.at).getTime();
    if (min === null || t < min) min = t;
  }
  if (min === null) return null;
  const d = new Date(min);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** A length of time in minutes, never in days: "45 min", "50 h 5 min". For totals. */
export function fmtMinutes(min: number): string {
  if (!Number.isFinite(min)) return '–';
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** How long between things: "45 min", "3 h 15 min", "1,5 dagar", "4 dagar", "–" for no value. */
export function fmtGap(min: number): string {
  if (!Number.isFinite(min)) return '–';
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  // A day or more: in days, with one decimal below 10 days.
  const days = m / (24 * 60);
  const shown = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return `${String(shown).replace('.', ',')} ${shown === 1 ? 'dag' : 'dagar'}`;
}

/** Mean minutes between consecutive times (sorted ascending); NaN for fewer than two. */
export function meanGapMinutes(times: number[]): number {
  return times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) / 60000 : NaN;
}

// ---- Routines ----------------------------------------------------------------

export type DotState = 'done' | 'partly' | 'missed' | 'none';

export interface RoutineStat {
  routine: Routine;
  done: number; // planned days fully done
  planned: number;
  pct: number;
  dots: DotState[];
  streak: number;
  best: number;
  paused: boolean;
}

/**
 * The first day a routine counts from: the day it was created, or for routines
 * made before created_at existed, the first day anything was checked off.
 * Days before it show as "not planned" instead of "missed".
 */
export function routineStart(r: Pick<Routine, 'created_at' | 'pauses'>, done: SlotMap): Date | null {
  let start: Date | null = null;
  if (r.created_at) {
    const c = new Date(r.created_at);
    start = new Date(c.getFullYear(), c.getMonth(), c.getDate());
  } else {
    start = firstCheckDay(done);
  }
  // A start date later than that wins.
  const s = startDay(r);
  return s && (!start || s > dayKey(start)) ? parseDay(s) : start;
}

export function routineStat(r: Routine, done: SlotMap, days: Date[], today: Date): RoutineStat {
  const start = routineStart(r, done);
  const startKey = start ? dayKey(start) : null;
  let p = 0;
  let dn = 0;
  const dots = days.map((d): DotState => {
    const c = countDone(r, done, d);
    const pl = planned(r, d) && (startKey === null || dayKey(d) >= startKey);
    if (pl) {
      p++;
      if (c >= r.target) dn++;
    }
    if (c >= r.target) return 'done';
    if (c > 0) return 'partly';
    return pl ? 'missed' : 'none';
  });
  return {
    routine: r,
    done: dn,
    planned: p,
    pct: p ? Math.round((dn / p) * 100) : 0,
    dots,
    streak: streak(r, done, today),
    best: bestStreak(r, done, start ?? today, today),
    paused: isPausedNow(r),
  };
}

/** Planned days done over all routines, as in the design's summary card. */
export function overall(stats: RoutineStat[]): { done: number; planned: number; pct: number } {
  const done = stats.reduce((a, s) => a + s.done, 0);
  const plannedN = stats.reduce((a, s) => a + s.planned, 0);
  return { done, planned: plannedN, pct: plannedN ? Math.round((done / plannedN) * 100) : 0 };
}

// ---- Trackers ----------------------------------------------------------------

export interface BarSegment {
  variableId: string | null; // null = a removed variable
  count: number;
}

export interface DayBar {
  day: Date;
  entries: number;
  sums: Record<string, number>; // day's total per number or duration variable
  segments: BarSegment[]; // in variable order; counts are variable occurrences that day
}

export interface VariableStat {
  variable: Variable;
  count: number; // entries containing this variable
  pct: number; // of all entries in the range
  gapMin: number; // mean minutes between its entries (NaN if < 2)
  sum: number | null; // number and duration
  yes: number | null; // binary
  no: number | null;
}

export interface TrackerStat {
  total: number;
  perDay: number; // mean entries per day over the range
  gapMin: number;
  max: number; // most entries on one day
  bars: DayBar[];
  vars: VariableStat[];
}

/**
 * Stats for one tracker over the given days. `vars` are its variables in order
 * (archived ones included, so their entries still have a colour group);
 * `entries` are this tracker's entries, oldest first.
 */
export function trackerStat(vars: Variable[], entries: Entry[], days: Date[]): TrackerStat {
  const from = days[0].getTime();
  const end = addDays(days[days.length - 1], 1).getTime();
  const inRange = entries.filter((e) => {
    const t = new Date(e.at).getTime();
    return t >= from && t < end;
  });
  const active = vars.filter((v) => !v.archived);
  const known = new Set(active.map((v) => v.id));

  const byDay = new Map<string, Entry[]>();
  for (const e of inRange) {
    const k = dayKey(new Date(e.at));
    const list = byDay.get(k);
    if (list) list.push(e);
    else byDay.set(k, [e]);
  }

  const bars = days.map((day): DayBar => {
    const list = byDay.get(dayKey(day)) ?? [];
    const segments: BarSegment[] = [];
    for (const v of active) {
      const n = list.reduce((a, e) => a + amountOf(v, e.vals[v.id]), 0);
      if (n) segments.push({ variableId: v.id, count: n });
    }
    const other = list.reduce((a, e) => a + Object.keys(e.vals).filter((id) => !known.has(id)).length, 0);
    if (other) segments.push({ variableId: null, count: other });
    const sums: Record<string, number> = {};
    for (const v of active) {
      if (v.type !== 'number' && v.type !== 'duration') continue;
      sums[v.id] = round2(list.reduce((a, e) => a + (typeof e.vals[v.id] === 'number' ? (e.vals[v.id] as number) : 0), 0));
    }
    return { day, entries: list.length, segments, sums };
  });

  const total = inRange.length;
  const times = inRange.map((e) => new Date(e.at).getTime()).sort((a, b) => a - b);
  const varStats = active.map((v): VariableStat => {
    const mine = inRange.filter((e) => v.id in e.vals);
    const nums = mine.map((e) => e.vals[v.id]).filter((x): x is number => typeof x === 'number');
    const yes = mine.filter((e) => e.vals[v.id] === 'Yes').length;
    return {
      variable: v,
      count: mine.reduce((a, e) => a + amountOf(v, e.vals[v.id]), 0),
      pct: total ? Math.round((mine.length / total) * 100) : 0,
      gapMin: meanGapMinutes(mine.map((e) => new Date(e.at).getTime()).sort((a, b) => a - b)),
      sum: v.type === 'number' || v.type === 'duration' ? round2(nums.reduce((a, x) => a + x, 0)) : null,
      yes: v.type === 'binary' ? yes : null,
      no: v.type === 'binary' ? mine.filter((e) => e.vals[v.id] === 'No').length : null,
    };
  });

  return {
    total,
    perDay: total / days.length,
    gapMin: meanGapMinutes(times),
    max: Math.max(0, ...bars.map((b) => b.entries)),
    bars,
    vars: varStats,
  };
}

/**
 * What one day of a tracker holds, per active variable, for the bar's info box:
 * counts as times, numbers and durations as the day's total, yes/no as counts,
 * scale levels as the values logged, text as the number of notes.
 */
/** A number or duration variable's value as shown: "1 h 5 min" or "3,5 km". */
export function fmtAmount(v: Variable, x: number): string {
  if (!Number.isFinite(x)) return '–';
  return v.type === 'duration' ? fmtMinutes(x) : formatNumber(round2(x)) + (v.unit ? ` ${v.unit}` : '');
}

export function daySummary(vars: Variable[], dayEntries: Entry[]): { variable: Variable; value: string }[] {
  const out: { variable: Variable; value: string }[] = [];
  for (const v of vars.filter((x) => !x.archived)) {
    const mine = dayEntries.filter((e) => v.id in e.vals);
    if (!mine.length) continue;
    const vals = mine.map((e) => e.vals[v.id]);
    let value: string;
    if (v.type === 'number' || v.type === 'duration') {
      value = fmtAmount(v, vals.reduce<number>((a, x) => a + (typeof x === 'number' ? x : 0), 0));
    } else if (v.type === 'binary') {
      value = sv.overview.yesNo(vals.filter((x) => x === 'Yes').length, vals.filter((x) => x === 'No').length);
    } else if (v.type === 'ordinal') {
      value = vals.map(String).join(', ');
    } else if (v.type === 'text') {
      value = sv.overview.notes(mine.length);
    } else {
      value = String(mine.reduce((a, e) => a + amountOf(v, e.vals[v.id]), 0));
    }
    out.push({ variable: v, value });
  }
  return out;
}

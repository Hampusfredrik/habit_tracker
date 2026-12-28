// Figures for the start page (the dashboard shown on a computer).

import type { Entry, Routine, Todo } from '../db';
import { addDays, dayKey } from './dates';
import { isDone, isPausedNow, planned, slotsOf, streak, type SlotMap } from './routines';

const EMPTY: SlotMap = new Set();

/** One day's routines: how many are done of those planned, and the share of check-offs made. */
export interface DayProgress {
  day: Date;
  done: number;
  planned: number;
  /** Check-offs made of those planned, 0–100; null when nothing was planned. */
  pct: number | null;
}

/** As the bar on the Rutiner tab: a routine done 1 of 2 times counts as half. */
export function dayProgress(routines: Routine[], done: Map<string, SlotMap>, day: Date): DayProgress {
  const list = routines.filter((r) => planned(r, day));
  const slots = (r: Routine) => done.get(r.id) ?? EMPTY;
  const want = list.reduce((a, r) => a + r.target, 0);
  const got = list.reduce((a, r) => a + Math.min(r.target, slotsOf(r, slots(r), day).filter(Boolean).length), 0);
  return {
    day,
    done: list.filter((r) => isDone(r, slots(r), day)).length,
    planned: list.length,
    pct: want ? Math.round((got / want) * 100) : null,
  };
}

/** The last n days up to today, oldest first. */
export function recentProgress(routines: Routine[], done: Map<string, SlotMap>, today: Date, n: number): DayProgress[] {
  return Array.from({ length: n }, (_, i) => dayProgress(routines, done, addDays(today, i - n + 1)));
}

/** The routine (not paused) with the longest streak going on now (none if every streak is 0). */
export function longestStreak(routines: Routine[], done: Map<string, SlotMap>, today: Date): { routine: Routine; days: number } | null {
  let best: { routine: Routine; days: number } | null = null;
  for (const r of routines) {
    if (isPausedNow(r)) continue;
    const days = streak(r, done.get(r.id) ?? EMPTY, today);
    if (days > 0 && (!best || days > best.days)) best = { routine: r, days };
  }
  return best;
}

/** Open to-dos (not subtasks) by when they are due. */
export interface Agenda {
  /** Due before today, or today at a time that has passed. */
  late: Todo[];
  /** Due today, time not passed. */
  today: Todo[];
  /** Due in the next 7 days after today. */
  soon: Todo[];
  /** No date. */
  undated: number;
  open: number;
}

const byDue = (a: Todo, b: Todo) =>
  (a.due_day ?? '').localeCompare(b.due_day ?? '') || (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || b.priority - a.priority;

export function agenda(todos: Todo[], now: Date): Agenda {
  const open = todos.filter((t) => !t.deleted_at && !t.done_at && !t.parent_id);
  const today = dayKey(now);
  const week = dayKey(addDays(now, 7));
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const isLate = (t: Todo) => !!t.due_day && (t.due_day < today || (t.due_day === today && !!t.due_time && t.due_time < hm));
  return {
    late: open.filter(isLate).sort(byDue),
    today: open.filter((t) => t.due_day === today && !isLate(t)).sort(byDue),
    soon: open.filter((t) => !!t.due_day && t.due_day > today && t.due_day <= week).sort(byDue),
    undated: open.filter((t) => !t.due_day).length,
    open: open.length,
  };
}

/** Entries logged on this day, per tracker. */
export function entriesOn(entries: Entry[], day: Date): Map<string, Entry[]> {
  const key = dayKey(day);
  const out = new Map<string, Entry[]>();
  for (const e of entries) {
    if (e.deleted_at || dayKey(new Date(e.at)) !== key) continue;
    const list = out.get(e.tracker_id) ?? [];
    list.push(e);
    out.set(e.tracker_id, list);
  }
  return out;
}

/** "God morgon" before 10, "God dag" to 18, else "God kväll". */
export function greeting(now: Date): 'morning' | 'day' | 'evening' {
  const h = now.getHours();
  return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 18 ? 'day' : 'evening';
}

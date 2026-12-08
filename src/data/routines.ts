import { useLiveQuery } from 'dexie-react-hooks';
import { db, type HabitDB, type Routine, type TimeOverride } from '../db';
import { applyPause, cleanOverrides, resizeTimes, slotKey } from '../lib/routines';

const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

export interface RoutineDraft {
  name: string;
  days: number[];
  target: number;
  times: string[] | null;
  /** Different times on some weekdays; ignored when times is null. */
  overrides?: TimeOverride[];
  paused: boolean;
}

/** Live list of routines that aren't deleted, in their saved order. */
export function useRoutines(): Routine[] | undefined {
  return useLiveQuery(async () => (await db.routines.orderBy('sort').toArray()).filter((r) => !r.deleted_at), []);
}

/** Live map: routine id → set of `${day}|${slot}` that are done. */
export function useDoneSlots(): Map<string, Set<string>> | undefined {
  return useLiveQuery(async () => loadDoneSlots(db), []);
}

export async function loadDoneSlots(d: HabitDB): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  await d.routineChecks.each((c) => {
    if (!c.done || c.deleted_at) return;
    let s = map.get(c.routine_id);
    if (!s) map.set(c.routine_id, (s = new Set()));
    s.add(slotKey(c.day, c.slot));
  });
  return map;
}

/** Create a routine (editId undefined) or update one. Returns its id. */
export async function saveRoutine(draft: RoutineDraft, today: Date, editId?: string, d: HabitDB = db): Promise<string> {
  const days = [...draft.days].sort((a, b) => a - b);
  const target = Math.min(12, Math.max(1, Math.round(draft.target)));
  const times = draft.times && draft.times.length ? resizeTimes(draft.times, target) : null;
  const base = {
    name: draft.name.trim(),
    days,
    target,
    times,
    time_overrides: times ? cleanOverrides(draft.overrides ?? [], days, target) : [],
    updated_at: nowIso(),
    dirty: 1 as const,
  };
  return d.transaction('rw', d.routines, async () => {
    if (editId) {
      const old = await d.routines.get(editId);
      if (!old) throw new Error('Routine not found');
      await d.routines.put({ ...old, ...base, pauses: applyPause(old.pauses ?? [], draft.paused, today) });
      return editId;
    }
    const last = await d.routines.orderBy('sort').last();
    const id = newId();
    await d.routines.add({
      ...base,
      id,
      household_id: null,
      deleted_at: null,
      pauses: draft.paused ? applyPause([], true, today) : [],
      sort: (last?.sort ?? -1) + 1,
      created_at: nowIso(),
    });
    return id;
  });
}

/** Soft delete (kept for sync; hidden everywhere). */
export async function deleteRoutine(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.routines.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

/** Mark one slot of a routine on a day as done or not done. */
export async function setSlot(routineId: string, day: string, slot: number, done: boolean, d: HabitDB = db): Promise<void> {
  await d.transaction('rw', d.routineChecks, async () => {
    const existing = await d.routineChecks.where('[routine_id+day+slot]').equals([routineId, day, slot]).first();
    const t = nowIso();
    if (existing) {
      await d.routineChecks.update(existing.id, { done, deleted_at: null, updated_at: t, dirty: 1 });
    } else if (done) {
      await d.routineChecks.add({
        id: newId(), routine_id: routineId, day, slot, done: true,
        household_id: null, updated_at: t, deleted_at: null, dirty: 1,
      });
    }
  });
}

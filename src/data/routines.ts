import { useLiveQuery } from 'dexie-react-hooks';
import { db, type CheckMode, type HabitDB, type Routine, type RoutineCheck, type TimeOverride } from '../db';
import { loadAccount } from './account';
import { applyPause, applyStart, cleanOverrides, resizeTimes, slotKey } from '../lib/routines';
import { dayKey } from '../lib/dates';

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
  /** First day (YYYY-MM-DD) when it starts later than today; null or today starts now. Left as it is when missing. */
  startsOn?: string | null;
  /** When shared: one check for everyone or one each. Left as it is when missing. */
  checkMode?: CheckMode;
  /** Delrutiner, in order (id for ones that exist). Left as they are when missing; [] removes them all. */
  steps?: StepDraft[];
}

export interface StepDraft {
  id?: string;
  name: string;
}

/** Live list of main routines (not steps) that aren't deleted, in their saved order. */
export function useRoutines(): Routine[] | undefined {
  return useLiveQuery(async () => (await db.routines.orderBy('sort').toArray()).filter((r) => !r.deleted_at && !r.parent_id), []);
}

/** Live map: main routine id → its delrutiner that aren't deleted, in order. */
export function useSteps(): Map<string, Routine[]> | undefined {
  return useLiveQuery(async () => loadSteps(db), []);
}

export async function loadSteps(d: HabitDB): Promise<Map<string, Routine[]>> {
  const map = new Map<string, Routine[]>();
  for (const r of await d.routines.orderBy('sort').toArray()) {
    if (!r.parent_id || r.deleted_at) continue;
    const list = map.get(r.parent_id) ?? [];
    list.push(r);
    map.set(r.parent_id, list);
  }
  return map;
}

/** Live map: routine id → set of `${day}|${slot}` that are done. */
export function useDoneSlots(): Map<string, Set<string>> | undefined {
  return useLiveQuery(async () => loadDoneSlots(db), []);
}

export async function loadDoneSlots(d: HabitDB): Promise<Map<string, Set<string>>> {
  const me = (await loadAccount(d))?.userId ?? null;
  const modes = new Map((await d.routines.toArray()).map((r) => [r.id, r.check_mode ?? 'shared']));
  // A slot can have several rows (one each, or older rows); the newest that counts decides.
  const newest = new Map<string, RoutineCheck>();
  await d.routineChecks.each((c) => {
    if (!countsFor(c, modes.get(c.routine_id) ?? 'shared', me)) return;
    const k = `${c.routine_id}|${c.day}|${c.slot}`;
    const cur = newest.get(k);
    if (!cur || c.updated_at > cur.updated_at) newest.set(k, c);
  });
  const map = new Map<string, Set<string>>();
  for (const c of newest.values()) {
    if (!c.done || c.deleted_at) continue;
    let s = map.get(c.routine_id);
    if (!s) map.set(c.routine_id, (s = new Set()));
    s.add(slotKey(c.day, c.slot));
  }
  return map;
}

/** Live map for routines with one check each: routine id → other user id → done `${day}|${slot}`. */
export function useOthersDone(): Map<string, Map<string, Set<string>>> | undefined {
  return useLiveQuery(async () => loadOthersDone(db), []);
}

export async function loadOthersDone(d: HabitDB): Promise<Map<string, Map<string, Set<string>>>> {
  const me = (await loadAccount(d))?.userId ?? null;
  const each = new Set((await d.routines.toArray()).filter((r) => r.check_mode === 'each').map((r) => r.id));
  const out = new Map<string, Map<string, Set<string>>>();
  if (!each.size) return out;
  // One row per person and slot (their own check id); the newest decides.
  const newest = new Map<string, RoutineCheck>();
  await d.routineChecks.where('routine_id').anyOf([...each]).each((c) => {
    if (!c.user_id || c.user_id === me) return;
    const k = `${c.routine_id}|${c.user_id}|${c.day}|${c.slot}`;
    const cur = newest.get(k);
    if (!cur || c.updated_at > cur.updated_at) newest.set(k, c);
  });
  for (const c of newest.values()) {
    if (!c.done || c.deleted_at) continue;
    let byUser = out.get(c.routine_id);
    if (!byUser) out.set(c.routine_id, (byUser = new Map()));
    let s = byUser.get(c.user_id!);
    if (!s) byUser.set(c.user_id!, (s = new Set()));
    s.add(slotKey(c.day, c.slot));
  }
  return out;
}

/** With one check each, only your own checks count (and ones made before signing in). */
function countsFor(c: RoutineCheck, mode: CheckMode, me: string | null): boolean {
  return mode === 'shared' || !c.user_id || c.user_id === me;
}

/** Create a routine (editId undefined) or update one. Returns its id. */
export async function saveRoutine(draft: RoutineDraft, today: Date, editId?: string, d: HabitDB = db): Promise<string> {
  const days = [...draft.days].sort((a, b) => a - b);
  const steps = draft.steps?.map((s) => ({ ...s, name: s.name.trim() })).filter((s) => s.name);
  // A main routine with delrutiner is done once a day, when all its steps are.
  const target = steps?.length ? 1 : Math.min(12, Math.max(1, Math.round(draft.target)));
  const times = draft.times && draft.times.length ? resizeTimes(draft.times, target) : null;
  const base = {
    name: draft.name.trim(),
    days,
    target,
    times,
    time_overrides: times ? cleanOverrides(draft.overrides ?? [], days, target) : [],
    ...(draft.checkMode ? { check_mode: draft.checkMode } : {}),
    updated_at: nowIso(),
    dirty: 1 as const,
  };
  const id = await d.transaction('rw', d.routines, async () => {
    let saved: Routine;
    if (editId) {
      const old = await d.routines.get(editId);
      if (!old) throw new Error('Routine not found');
      const paused = applyPause(old.pauses ?? [], draft.paused, today);
      const pauses = draft.startsOn === undefined ? paused : applyStart(paused, draft.startsOn, today);
      saved = { ...old, ...base, pauses };
      await d.routines.put(saved);
    } else {
      const last = await d.routines.orderBy('sort').last();
      saved = {
        ...base,
        id: newId(),
        household_id: null,
        deleted_at: null,
        pauses: applyStart(draft.paused ? applyPause([], true, today) : [], draft.startsOn ?? null, today),
        sort: (last?.sort ?? -1) + 1,
        created_at: nowIso(),
      };
      await d.routines.add(saved);
    }
    if (steps) await saveSteps(d, saved, steps);
    return saved.id;
  });
  // Steps added or removed can change whether the main routine is done today.
  if (steps) await syncMain(id, dayKey(today), d);
  return id;
}

/** Make the main routine's delrutiner match the list: update, add and soft delete. Runs inside a transaction on routines. */
async function saveSteps(d: HabitDB, main: Routine, steps: StepDraft[]): Promise<void> {
  const t = nowIso();
  const old = (await d.routines.toArray()).filter((r) => r.parent_id === main.id && !r.deleted_at);
  const keep = new Set(steps.map((s) => s.id).filter(Boolean));
  for (const r of old) if (!keep.has(r.id)) await d.routines.update(r.id, { deleted_at: t, updated_at: t, dirty: 1 });
  // A step follows its main routine: same days, pauses, household and check mode; once a day, no time.
  const follow = {
    days: [...main.days], target: 1, times: null, time_overrides: [], pauses: (main.pauses ?? []).map((p) => ({ ...p })),
    check_mode: main.check_mode ?? 'shared', household_id: main.household_id, parent_id: main.id, updated_at: t, dirty: 1 as const,
  };
  for (const [i, s] of steps.entries()) {
    const cur = s.id ? old.find((r) => r.id === s.id) : undefined;
    if (cur) await d.routines.put({ ...cur, ...follow, name: s.name, sort: i });
    else await d.routines.add({ ...follow, id: newId(), name: s.name, sort: i, deleted_at: null, created_at: t });
  }
}

/** Soft delete (kept for sync; hidden everywhere). A main routine's delrutiner go with it. */
export async function deleteRoutine(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.routines, async () => {
    await d.routines.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
    await d.routines.filter((r) => r.parent_id === id && !r.deleted_at).modify({ deleted_at: t, updated_at: t, dirty: 1 });
  });
}

/** Undo a delete (Ångra), with the delrutiner that were deleted with it. */
export async function restoreRoutine(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.routines, async () => {
    const gone = (await d.routines.get(id))?.deleted_at;
    await d.routines.update(id, { deleted_at: null, updated_at: t, dirty: 1 });
    if (gone) await d.routines.filter((r) => r.parent_id === id && r.deleted_at === gone).modify({ deleted_at: null, updated_at: t, dirty: 1 });
  });
}

/** Check or uncheck a delrutin on a day; the main routine is then done if all its steps are. */
export async function setStep(stepId: string, day: string, done: boolean, d: HabitDB = db): Promise<void> {
  await setSlot(stepId, day, 0, done, d);
  const mainId = (await d.routines.get(stepId))?.parent_id;
  if (mainId) await syncMain(mainId, day, d);
}

/** Set the main routine's own check for a day from its steps (nothing to do if it has none). */
export async function syncMain(mainId: string, day: string, d: HabitDB = db): Promise<void> {
  const steps = (await loadSteps(d)).get(mainId);
  if (!steps?.length) return;
  const done = await loadDoneSlots(d);
  const all = steps.every((s) => done.get(s.id)?.has(slotKey(day, 0)));
  const now = !!done.get(mainId)?.has(slotKey(day, 0));
  if (all !== now) await setSlot(mainId, day, 0, all, d);
}

/**
 * Id of a routine check, derived from routine, day and slot (a name-based UUID,
 * RFC 9562 version 5 layout, SHA-1). Two phones checking the same slot then
 * write the same row, and sync keeps the newest change instead of a duplicate.
 * With one check each, the user id is part of the name, so each person has their own row.
 */
export async function checkId(routineId: string, day: string, slot: number, userId?: string): Promise<string> {
  const name = `habit-check|${routineId}|${day}|${slot}` + (userId ? `|${userId}` : '');
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(name))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Mark one slot of a routine on a day as done or not done. */
export async function setSlot(routineId: string, day: string, slot: number, done: boolean, d: HabitDB = db): Promise<void> {
  const routine = await d.routines.get(routineId);
  const me = (await loadAccount(d))?.userId ?? null;
  const mode = routine?.check_mode ?? 'shared';
  // Computed before the transaction: Dexie transactions end at a non-Dexie await.
  const id = await checkId(routineId, day, slot, mode === 'each' && me ? me : undefined);
  await d.transaction('rw', d.routineChecks, async () => {
    const t = nowIso();
    const existing = await d.routineChecks.get(id);
    if (existing) {
      await d.routineChecks.update(id, { done, deleted_at: null, updated_at: t, dirty: 1, user_id: me ?? existing.user_id ?? null });
      return;
    }
    // Older rows for the slot (other ids) lose to this newer one when read.
    const others = (await d.routineChecks.where('[routine_id+day+slot]').equals([routineId, day, slot]).toArray()).filter((c) => countsFor(c, mode, me));
    if (!done && !others.some((c) => c.done && !c.deleted_at)) return;
    await d.routineChecks.add({
      id, routine_id: routineId, day, slot, done, user_id: me,
      household_id: routine?.household_id ?? null, updated_at: t, deleted_at: null, dirty: 1,
    });
  });
}

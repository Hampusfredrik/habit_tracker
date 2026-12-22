import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Entry, type HabitDB, type Tracker, type Variable, type VariableType } from '../db';
import { MAX_VARIABLES, parseLevels, timerMinutes, type Val } from '../lib/trackers';
import { newId } from './routines';

const nowIso = () => new Date().toISOString();
const sync = () => ({ household_id: null, deleted_at: null, updated_at: nowIso(), dirty: 1 as const });

export interface VariableDraft {
  id?: string; // existing variable
  label: string;
  type: VariableType;
  unit: string;
  levels: string; // comma-separated
}

export interface TrackerDraft {
  name: string;
  combine: boolean;
  variables: VariableDraft[];
}

export function useTrackers(): Tracker[] | undefined {
  return useLiveQuery(async () => (await db.trackers.orderBy('sort').toArray()).filter((t) => !t.deleted_at), []);
}

/** All variables, archived ones included (old entries still need their labels), in order. */
export function useVariables(): Variable[] | undefined {
  return useLiveQuery(async () => (await db.variables.toArray()).filter((v) => !v.deleted_at).sort((a, b) => a.sort - b.sort), []);
}

/** All entries that aren't deleted, oldest first. */
export function useEntries(): Entry[] | undefined {
  return useLiveQuery(async () => (await db.entries.orderBy('at').toArray()).filter((e) => !e.deleted_at), []);
}

// ---- Trackers ----------------------------------------------------------------

/**
 * Create or update a tracker and its variables. Variables with an empty name are
 * dropped; if none is left, one count variable named after the tracker is made
 * (a single "log" button). Variables removed while editing are archived, so old
 * entries keep their label.
 */
export async function saveTracker(draft: TrackerDraft, editId?: string, d: HabitDB = db): Promise<string> {
  const name = draft.name.trim();
  let vars = draft.variables
    .map((v) => ({ ...v, label: v.label.trim() }))
    .filter((v) => v.label)
    .slice(0, MAX_VARIABLES);
  if (!vars.length) vars = [{ label: name, type: 'count', unit: '', levels: '' }];
  const combine = draft.combine && vars.length >= 2;

  return d.transaction('rw', d.trackers, d.variables, async () => {
    let id = editId;
    if (id) {
      const old = await d.trackers.get(id);
      if (!old) throw new Error('Tracker not found');
      await d.trackers.put({ ...old, name, combine, updated_at: nowIso(), dirty: 1 });
    } else {
      const last = await d.trackers.orderBy('sort').last();
      id = newId();
      await d.trackers.add({ id, name, combine, sort: (last?.sort ?? -1) + 1, ...sync() });
    }
    const existing = await d.variables.where('tracker_id').equals(id).toArray();
    const keep = new Set<string>();
    for (const [i, v] of vars.entries()) {
      const fields = {
        label: v.label,
        type: v.type,
        unit: v.type === 'number' ? v.unit.trim() || null : null,
        levels: v.type === 'ordinal' ? parseLevels(v.levels) : null,
        sort: i,
        archived: false,
      };
      const old = v.id ? existing.find((x) => x.id === v.id) : undefined;
      if (old) {
        keep.add(old.id);
        await d.variables.put({ ...old, ...fields, updated_at: nowIso(), dirty: 1 });
      } else {
        await d.variables.add({ id: newId(), tracker_id: id, ...fields, ...sync() });
      }
    }
    for (const old of existing) {
      if (!keep.has(old.id) && !old.archived) await d.variables.update(old.id, { archived: true, updated_at: nowIso(), dirty: 1 });
    }
    return id;
  });
}

export async function deleteTracker(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.trackers.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

/** Archive a tracker (hidden, kept with its entries), or bring it back. */
export async function archiveTracker(id: string, archived: boolean, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.trackers.update(id, { archived_at: archived ? t : null, updated_at: t, dirty: 1 });
}

/** Undo a delete (Ångra). */
export async function restoreTracker(id: string, d: HabitDB = db): Promise<void> {
  await d.trackers.update(id, { deleted_at: null, updated_at: nowIso(), dirty: 1 });
}

// ---- Entries -----------------------------------------------------------------

export async function addEntry(trackerId: string, at: Date, vals: Record<string, Val>, note: string | null = null, d: HabitDB = db): Promise<string> {
  const id = newId();
  await d.entries.add({ id, tracker_id: trackerId, at: at.toISOString(), note, created_by: null, vals, ...sync() });
  return id;
}

export async function updateEntry(id: string, patch: Partial<Pick<Entry, 'at' | 'vals' | 'note'>>, d: HabitDB = db): Promise<void> {
  await d.entries.update(id, { ...patch, updated_at: nowIso(), dirty: 1 });
}

export async function deleteEntry(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.entries.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

/** Undo a delete (Ångra). */
export async function restoreEntry(id: string, d: HabitDB = db): Promise<void> {
  await d.entries.update(id, { deleted_at: null, updated_at: nowIso(), dirty: 1 });
}

// ---- Timers ------------------------------------------------------------------
// Running timers are stored by start time, so they keep running when the app
// is closed. Key: `${trackerId}|${variableId}` → start time in ms.

export type Timers = Record<string, number>;
const TIMERS = 'timers';
export const timerKey = (trackerId: string, variableId: string) => `${trackerId}|${variableId}`;

export function useTimers(): Timers | undefined {
  return useLiveQuery(async () => ((await db.meta.get(TIMERS))?.value as Timers | undefined) ?? {}, []);
}

export async function startTimer(trackerId: string, variableId: string, startMs: number, d: HabitDB = db): Promise<void> {
  await d.transaction('rw', d.meta, async () => {
    const cur = ((await d.meta.get(TIMERS))?.value as Timers | undefined) ?? {};
    await d.meta.put({ key: TIMERS, value: { ...cur, [timerKey(trackerId, variableId)]: startMs } });
  });
}

/** Stop a timer and log its minutes as an entry at the start time. Returns the entry id, or null if it wasn't running. */
export async function stopTimer(trackerId: string, variableId: string, endMs: number, d: HabitDB = db): Promise<string | null> {
  return d.transaction('rw', d.meta, d.entries, async () => {
    const cur = { ...(((await d.meta.get(TIMERS))?.value as Timers | undefined) ?? {}) };
    const k = timerKey(trackerId, variableId);
    const start = cur[k];
    if (start === undefined) return null;
    delete cur[k];
    await d.meta.put({ key: TIMERS, value: cur });
    const minutes = timerMinutes(start, endMs);
    return addEntry(trackerId, new Date(start), { [variableId]: minutes }, null, d);
  });
}

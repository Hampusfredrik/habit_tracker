// Sync engine (BUILD_BRIEF §6). The UI only ever reads and writes Dexie; this
// pushes rows marked dirty to the server and pulls rows other devices changed,
// merging by last-write-wins on updated_at. Soft deletes are ordinary updates.
//
// Each user has one own household. Routines and trackers can also be shared
// one at a time: the person invited gets the item (read-only) and can add
// checks and entries in it. Rows keep the household of the item they belong to.

import type { HabitDB } from '../db';
import { loadAccount, saveAccount } from '../data/account';
import type { Access, Cursor, Person, Remote, RemoteTable, Row, SharedIn } from './remote';

type LocalTable = 'routines' | 'routineChecks' | 'trackers' | 'variables' | 'entries' | 'todoCategories' | 'todos';

/** Tables someone an item is shared with may write to. Routines, trackers, variables and categories are the owner's. */
const SHARED_WRITABLE: ReadonlySet<LocalTable> = new Set(['routineChecks', 'entries', 'todos']);

/** Parents before children, so foreign keys hold on the server. */
export const TABLES: { local: LocalTable; remote: RemoteTable; columns: string[]; timestamps: string[] }[] = [
  {
    local: 'routines', remote: 'habit_routines',
    columns: ['id', 'household_id', 'name', 'days', 'target', 'times', 'time_overrides', 'pauses', 'sort', 'created_at', 'check_mode', 'parent_id', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    local: 'trackers', remote: 'habit_trackers',
    columns: ['id', 'household_id', 'name', 'combine', 'sort', 'archived_at', 'updated_at', 'deleted_at'],
    timestamps: ['archived_at', 'updated_at', 'deleted_at'],
  },
  {
    local: 'variables', remote: 'habit_variables',
    columns: ['id', 'household_id', 'tracker_id', 'label', 'type', 'unit', 'levels', 'sort', 'archived', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'routineChecks', remote: 'habit_routine_checks',
    columns: ['id', 'household_id', 'routine_id', 'day', 'slot', 'done', 'user_id', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'entries', remote: 'habit_entries',
    columns: ['id', 'household_id', 'tracker_id', 'at', 'note', 'created_by', 'vals', 'updated_at', 'deleted_at'],
    timestamps: ['at', 'updated_at', 'deleted_at'],
  },
  {
    local: 'todoCategories', remote: 'habit_todo_categories',
    columns: ['id', 'household_id', 'name', 'sort', 'parent_id', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'todos', remote: 'habit_todos',
    columns: ['id', 'household_id', 'title', 'note', 'category_id', 'priority', 'due_day', 'due_time', 'done_at', 'created_at', 'parent_id', 'remind_before', 'remind_tz', 'updated_at', 'deleted_at'],
    timestamps: ['done_at', 'created_at', 'updated_at', 'deleted_at'],
  },
];

export const PUSH_BATCH = 500;
export const PULL_PAGE = 500;
/**
 * Each sync re-reads this far back from the last cursor. A row's server time is
 * its transaction's start, so a slow transaction can commit a row "in the past"
 * after we already pulled past it; re-reading a window catches it. Merging the
 * same row twice is harmless.
 */
export const PULL_OVERLAP_MS = 2 * 60_000;

export const SYNC_KEY = 'sync';
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export interface SyncState {
  userId: string;
  /** The user's own household. */
  householdId: string;
  /** Pull position per household and table, keyed `${householdId}|${table}`. */
  cursors: Record<string, Cursor>;
  /** Per shared-in household, the items shared from it the last time (to notice new ones). */
  sharedKeys?: Record<string, string>;
  /** What others share with you, as of the last sync. */
  shared?: SharedIn[];
  /** Per shared routine or tracker, the other people in it (to show their checks and entries). */
  people?: Record<string, Person[]>;
  lastSyncedAt: string | null;
}

export async function loadState(d: HabitDB): Promise<SyncState | null> {
  return ((await d.meta.get(SYNC_KEY))?.value as SyncState | undefined) ?? null;
}

async function saveState(d: HabitDB, s: SyncState): Promise<void> {
  await d.meta.put({ key: SYNC_KEY, value: s });
}

/** ISO with "Z" and milliseconds, the same shape the app writes, so strings compare in time order. */
export function normTime(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(String(v));
  return Number.isNaN(t.getTime()) ? String(v) : t.toISOString();
}

export function toRemote(table: (typeof TABLES)[number], row: Record<string, unknown>): Row {
  const out: Record<string, unknown> = {};
  for (const c of table.columns) out[c] = row[c] ?? null;
  if (table.local === 'routines' && out.time_overrides === null) out.time_overrides = [];
  if (table.local === 'routines' && out.pauses === null) out.pauses = [];
  if (table.local === 'routines' && out.check_mode === null) out.check_mode = 'shared';
  if (table.local === 'entries' && out.vals === null) out.vals = {};
  return out as Row;
}

export function fromRemote(table: (typeof TABLES)[number], row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of table.columns) out[c] = row[c] ?? null;
  for (const c of table.timestamps) out[c] = normTime(out[c]);
  if (table.local === 'routineChecks') out.day = String(out.day).slice(0, 10);
  if (table.local === 'todos' && out.due_day !== null) out.due_day = String(out.due_day).slice(0, 10);
  if (table.local === 'todos' && out.priority === null) out.priority = 0;
  if (table.local === 'routines' && out.created_at === null) delete out.created_at;
  if (table.local === 'routineChecks' && out.user_id === null) delete out.user_id;
  out.dirty = 0;
  return out;
}

/**
 * Sign-in on this device: accept shares, find the user's own household or
 * create one, and remember it.
 */
export async function ensureHousehold(d: HabitDB, remote: Remote, userId: string, newId: () => string): Promise<SyncState> {
  const prev = await loadState(d);
  const access = await remote.access();
  if (prev && prev.userId === userId && access.households.includes(prev.householdId)) {
    // Phones signed in before the account was stored.
    if (!(await loadAccount(d))) await saveAccount(d, { userId, householdId: prev.householdId });
    return prev;
  }
  const householdId = access.households[0] ?? newId();
  if (!access.households.length) await remote.createHousehold(householdId);

  const before = (await loadAccount(d)) ?? (prev ? { userId: prev.userId, householdId: prev.householdId } : null);
  if (before && before.userId !== userId) await leaveAccount(d);
  await saveAccount(d, { userId, householdId });
  const state: SyncState = { userId, householdId, cursors: {}, sharedKeys: {}, lastSyncedAt: null };
  await saveState(d, state);
  return state;
}

/**
 * Another account signs in on this phone. What is already in the previous
 * account (or shared with it) stays there and leaves this phone; rows that were
 * never uploaded are kept and go to the new account. (Rows can't move between
 * accounts on the server: their ids are taken.)
 */
async function leaveAccount(d: HabitDB): Promise<void> {
  for (const t of TABLES) {
    const table = d.table(t.local);
    await d.transaction('rw', table, async () => {
      await table.filter((r: { household_id: string | null }) => r.household_id !== null).delete();
    });
  }
}

/**
 * Rows made before signing in, or not yet uploaded, get a household: items your
 * own, checks and entries the household of their routine or tracker. Your own
 * checks and entries are marked as yours.
 */
async function claimLocalRows(d: HabitDB, state: SyncState): Promise<void> {
  const own = state.householdId;
  const parentHousehold = async (table: 'routines' | 'trackers', id: string) => (await d.table(table).get(id))?.household_id ?? own;
  await d.transaction('rw', [d.routines, d.trackers, d.variables, d.routineChecks, d.entries, d.todoCategories, d.todos], async () => {
    await d.todoCategories.filter((r) => r.household_id === null).modify({ household_id: own, dirty: 1 });
    // A to-do goes with its category: into someone else's list if it is in one shared with you.
    for (const t of await d.todos.filter((r) => r.household_id === null).toArray()) {
      const cat = t.category_id ? await d.todoCategories.get(t.category_id) : undefined;
      await d.todos.update(t.id, { household_id: cat?.household_id ?? own, dirty: 1 });
    }
    await d.routines.filter((r) => r.household_id === null).modify({ household_id: own, dirty: 1 });
    await d.trackers.filter((r) => r.household_id === null).modify({ household_id: own, dirty: 1 });
    for (const v of await d.variables.filter((r) => r.household_id === null).toArray()) {
      await d.variables.update(v.id, { household_id: await parentHousehold('trackers', v.tracker_id), dirty: 1 });
    }
    for (const c of await d.routineChecks.filter((r) => r.household_id === null).toArray()) {
      await d.routineChecks.update(c.id, { household_id: await parentHousehold('routines', c.routine_id), user_id: c.user_id ?? state.userId, dirty: 1 });
    }
    for (const e of await d.entries.filter((r) => r.household_id === null).toArray()) {
      await d.entries.update(e.id, { household_id: await parentHousehold('trackers', e.tracker_id), created_by: e.created_by ?? state.userId, dirty: 1 });
    }
  });
}

/**
 * Drop shared-in items that are no longer shared with you (the owner removed
 * the share, or you left), with their checks, variables and entries.
 */
async function dropUnshared(d: HabitDB, state: SyncState, access: Access): Promise<number> {
  const own = new Set(access.households.length ? access.households : [state.householdId]);
  const routines = new Set(access.shared.map((s) => s.routine_id).filter(Boolean));
  const trackers = new Set(access.shared.map((s) => s.tracker_id).filter(Boolean));
  const lists = new Set(access.shared.map((s) => s.todo_category_id).filter(Boolean));
  const foreign = (r: { household_id: string | null }) => r.household_id !== null && !own.has(r.household_id);
  let dropped = 0;
  await d.transaction('rw', [d.todoCategories, d.todos], async () => {
    // A shared list keeps its subcategories; to-dos stay while their category does.
    const keep = new Set((await d.todoCategories.filter((c) => foreign(c) && (lists.has(c.id) || (!!c.parent_id && lists.has(c.parent_id)))).primaryKeys()) as string[]);
    const goneC = (await d.todoCategories.filter((c) => foreign(c) && !keep.has(c.id)).primaryKeys()) as string[];
    const goneTodos = (await d.todos.filter((t) => foreign(t) && !(t.category_id && keep.has(t.category_id))).primaryKeys()) as string[];
    dropped += goneC.length;
    if (goneTodos.length) await d.todos.bulkDelete(goneTodos);
    if (goneC.length) await d.todoCategories.bulkDelete(goneC);
  });
  await d.transaction('rw', [d.routines, d.trackers, d.variables, d.routineChecks, d.entries], async () => {
    const goneR = (await d.routines.filter((r) => foreign(r) && !routines.has(r.id)).primaryKeys()) as string[];
    const goneT = (await d.trackers.filter((r) => foreign(r) && !trackers.has(r.id)).primaryKeys()) as string[];
    dropped += goneR.length + goneT.length;
    if (goneR.length) {
      await d.routineChecks.where('routine_id').anyOf(goneR).delete();
      await d.routines.bulkDelete(goneR);
    }
    if (goneT.length) {
      await d.variables.where('tracker_id').anyOf(goneT).delete();
      await d.entries.where('tracker_id').anyOf(goneT).delete();
      await d.trackers.bulkDelete(goneT);
    }
  });
  return dropped;
}

async function push(d: HabitDB, remote: Remote, state: SyncState): Promise<number> {
  let sent = 0;
  for (const t of TABLES) {
    const table = d.table(t.local);
    // Changes you can't make on someone else's item (e.g. reordering it) stay on this phone.
    if (!SHARED_WRITABLE.has(t.local)) {
      await d.transaction('rw', table, async () => {
        await table.where('dirty').equals(1).filter((r: { household_id: string | null }) => r.household_id !== state.householdId).modify({ dirty: 0 });
      });
    }
    for (;;) {
      const batch = (await table.where('dirty').equals(1).limit(PUSH_BATCH).toArray()) as Record<string, unknown>[];
      if (!batch.length) break;
      await remote.upsert(t.remote, batch.map((r) => toRemote(t, r)));
      sent += batch.length;
      // Clear the flag only where nobody changed the row while it was on its way.
      await d.transaction('rw', table, async () => {
        for (const r of batch) {
          const cur = (await table.get(r.id as string)) as Record<string, unknown> | undefined;
          if (cur && cur.updated_at === r.updated_at) await table.update(r.id as string, { dirty: 0 });
        }
      });
      if (batch.length < PUSH_BATCH) break;
    }
  }
  return sent;
}

/** Merge one pulled row. Returns true if the local copy changed. */
export async function mergeRow(d: HabitDB, t: (typeof TABLES)[number], incoming: Record<string, unknown>): Promise<boolean> {
  const table = d.table(t.local);
  const local = (await table.get(incoming.id as string)) as Record<string, unknown> | undefined;
  if (local) {
    // Ours is newer (and, if dirty, will be pushed): keep it.
    if (String(local.updated_at) > String(incoming.updated_at)) return false;
    // Already have exactly this version.
    if (!local.dirty && local.updated_at === incoming.updated_at) return false;
  }
  await table.put(incoming);
  return true;
}

async function pullHousehold(d: HabitDB, remote: Remote, state: SyncState, householdId: string): Promise<number> {
  let changed = 0;
  for (const t of TABLES) {
    const key = `${householdId}|${t.remote}`;
    const saved = state.cursors[key];
    let after: Cursor | null = saved ? { ts: new Date(new Date(saved.ts).getTime() - PULL_OVERLAP_MS).toISOString(), id: NIL_UUID } : null;
    let last = saved ?? null;
    for (;;) {
      const rows = await remote.pull(t.remote, householdId, after, PULL_PAGE);
      await d.transaction('rw', d.table(t.local), async () => {
        for (const r of rows) if (await mergeRow(d, t, fromRemote(t, r))) changed++;
      });
      if (rows.length) {
        const end = rows[rows.length - 1];
        after = { ts: String(end.server_updated_at), id: end.id };
        if (!last || normTime(after.ts)! >= normTime(last.ts)!) last = after;
      }
      if (rows.length < PULL_PAGE) break;
    }
    if (last) state.cursors[key] = last;
  }
  return changed;
}

async function pull(d: HabitDB, remote: Remote, state: SyncState, access: Access): Promise<number> {
  let changed = await pullHousehold(d, remote, state, state.householdId);
  const sharedKeys: Record<string, string> = {};
  const byHousehold = new Map<string, string[]>();
  for (const s of access.shared) {
    if (s.household_id === state.householdId) continue;
    const ids = byHousehold.get(s.household_id) ?? [];
    ids.push(String(s.routine_id ?? s.tracker_id ?? s.todo_category_id));
    byHousehold.set(s.household_id, ids);
  }
  for (const [hid, ids] of byHousehold) {
    const key = ids.sort().join(',');
    // Something new was shared from this household: read it from the start,
    // since rows older than the cursor weren't visible before.
    if (state.sharedKeys?.[hid] !== key) for (const t of TABLES) delete state.cursors[`${hid}|${t.remote}`];
    sharedKeys[hid] = key;
    changed += await pullHousehold(d, remote, state, hid);
  }
  // Forget cursors of households nothing is shared from any more (and the old single-household format).
  for (const k of Object.keys(state.cursors)) {
    const hid = k.split('|')[0];
    if (hid !== state.householdId && !byHousehold.has(hid)) delete state.cursors[k];
  }
  state.sharedKeys = sharedKeys;
  return changed;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
}

/** One full round: see what is shared, claim local rows, push, pull. */
export async function syncOnce(d: HabitDB, remote: Remote, state: SyncState, now = new Date()): Promise<SyncResult> {
  const access = await remote.access();
  await dropUnshared(d, state, access);
  await claimLocalRows(d, state);
  const pushed = await push(d, remote, state);
  const pulled = await pull(d, remote, state, access);
  const people = await remote.sharedPeople(state.userId);
  const next: SyncState = { ...state, shared: access.shared, people, lastSyncedAt: now.toISOString() };
  await saveState(d, next);
  return { pushed, pulled };
}

/**
 * A change the server announced (Realtime): is it something this phone doesn't
 * have yet? Our own uploads come back as announcements too; those are skipped.
 */
export async function isNews(d: HabitDB, remoteTable: string, row: { id?: unknown; updated_at?: unknown } | null | undefined): Promise<boolean> {
  const t = TABLES.find((x) => x.remote === remoteTable);
  if (!t || !row?.id) return true;
  const local = (await d.table(t.local).get(String(row.id))) as { updated_at?: string } | undefined;
  return !local || local.updated_at !== normTime(row.updated_at);
}

/** Count rows waiting to be uploaded. */
export async function dirtyCount(d: HabitDB): Promise<number> {
  let n = 0;
  for (const t of TABLES) n += await d.table(t.local).where('dirty').equals(1).count();
  return n;
}

/** Signing out: forget the cursors; the data stays on the phone (and the account, so it still knows what is yours). */
export async function forgetSync(d: HabitDB): Promise<void> {
  await d.meta.delete(SYNC_KEY);
}

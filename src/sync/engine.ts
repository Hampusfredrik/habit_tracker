// Sync engine (BUILD_BRIEF §6). The UI only ever reads and writes Dexie; this
// pushes rows marked dirty to the server and pulls rows other devices changed,
// merging by last-write-wins on updated_at. Soft deletes are ordinary updates.

import type { HabitDB } from '../db';
import type { Cursor, Remote, RemoteTable, Row } from './remote';

type LocalTable = 'routines' | 'routineChecks' | 'trackers' | 'variables' | 'entries';

/** Parents before children, so foreign keys hold on the server. */
export const TABLES: { local: LocalTable; remote: RemoteTable; columns: string[]; timestamps: string[] }[] = [
  {
    local: 'routines', remote: 'habit_routines',
    columns: ['id', 'household_id', 'name', 'days', 'target', 'times', 'time_overrides', 'pauses', 'sort', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    local: 'trackers', remote: 'habit_trackers',
    columns: ['id', 'household_id', 'name', 'combine', 'sort', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'variables', remote: 'habit_variables',
    columns: ['id', 'household_id', 'tracker_id', 'label', 'type', 'unit', 'levels', 'sort', 'archived', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'routineChecks', remote: 'habit_routine_checks',
    columns: ['id', 'household_id', 'routine_id', 'day', 'slot', 'done', 'updated_at', 'deleted_at'],
    timestamps: ['updated_at', 'deleted_at'],
  },
  {
    local: 'entries', remote: 'habit_entries',
    columns: ['id', 'household_id', 'tracker_id', 'at', 'note', 'created_by', 'vals', 'updated_at', 'deleted_at'],
    timestamps: ['at', 'updated_at', 'deleted_at'],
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
  householdId: string;
  cursors: Partial<Record<RemoteTable, Cursor>>;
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
  if (table.local === 'entries' && out.vals === null) out.vals = {};
  return out as Row;
}

export function fromRemote(table: (typeof TABLES)[number], row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of table.columns) out[c] = row[c] ?? null;
  for (const c of table.timestamps) out[c] = normTime(out[c]);
  if (table.local === 'routineChecks') out.day = String(out.day).slice(0, 10);
  if (table.local === 'routines' && out.created_at === null) delete out.created_at;
  out.dirty = 0;
  return out;
}

/**
 * First sign-in on this device: find the user's household (joining any they
 * are invited to) or create one, and remember it.
 */
export async function ensureHousehold(d: HabitDB, remote: Remote, userId: string, newId: () => string): Promise<SyncState> {
  const prev = await loadState(d);
  const households = await remote.myHouseholds();
  let householdId: string;
  if (prev && prev.userId === userId && households.includes(prev.householdId)) {
    return prev;
  } else if (households.length) {
    householdId = households[0];
  } else {
    householdId = newId();
    await remote.createHousehold(householdId);
  }
  const state: SyncState = { userId, householdId, cursors: {}, lastSyncedAt: null };
  await saveState(d, state);
  return state;
}

/** Rows made before signing in (or on another household) join this household and are marked for upload. */
async function claimLocalRows(d: HabitDB, householdId: string): Promise<void> {
  for (const t of TABLES) {
    const table = d.table(t.local);
    await d.transaction('rw', table, async () => {
      await table.filter((r: { household_id: string | null }) => r.household_id !== householdId).modify({ household_id: householdId, dirty: 1 });
    });
  }
}

async function push(d: HabitDB, remote: Remote): Promise<number> {
  let sent = 0;
  for (const t of TABLES) {
    const table = d.table(t.local);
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
  if (t.local === 'routineChecks') {
    // The same routine, day and slot checked on two devices before they synced:
    // keep the newer row (the local unique index allows only one).
    const other = (await d.routineChecks.where('[routine_id+day+slot]').equals([incoming.routine_id as string, incoming.day as string, incoming.slot as number]).first()) as
      | Record<string, unknown>
      | undefined;
    if (other && other.id !== incoming.id) {
      if (String(other.updated_at) > String(incoming.updated_at)) return false;
      await d.routineChecks.delete(other.id as string);
    }
  }
  await table.put(incoming);
  return true;
}

async function pull(d: HabitDB, remote: Remote, state: SyncState): Promise<number> {
  let changed = 0;
  for (const t of TABLES) {
    const saved = state.cursors[t.remote];
    let after: Cursor | null = saved ? { ts: new Date(new Date(saved.ts).getTime() - PULL_OVERLAP_MS).toISOString(), id: NIL_UUID } : null;
    let last = saved ?? null;
    for (;;) {
      const rows = await remote.pull(t.remote, state.householdId, after, PULL_PAGE);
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
    if (last) state.cursors[t.remote] = last;
  }
  return changed;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
}

/** One full round: claim local rows, push, pull. */
export async function syncOnce(d: HabitDB, remote: Remote, state: SyncState, now = new Date()): Promise<SyncResult> {
  await claimLocalRows(d, state.householdId);
  const pushed = await push(d, remote);
  const pulled = await pull(d, remote, state);
  const next: SyncState = { ...state, lastSyncedAt: now.toISOString() };
  await saveState(d, next);
  return { pushed, pulled };
}

/** Count rows waiting to be uploaded. */
export async function dirtyCount(d: HabitDB): Promise<number> {
  let n = 0;
  for (const t of TABLES) n += await d.table(t.local).where('dirty').equals(1).count();
  return n;
}

/** Signing out: forget the household and cursors; the data stays on the phone. */
export async function forgetSync(d: HabitDB): Promise<void> {
  await d.meta.delete(SYNC_KEY);
}

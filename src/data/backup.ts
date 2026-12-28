// Backup and restore (BUILD_BRIEF §4.6). A backup is one versioned JSON file
// with every row of every table, soft-deleted rows included, so a restore gives
// back exactly the same data (and later syncs correctly).

import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Entry, type HabitDB, type Meta, type Routine, type RoutineCheck, type Todo, type TodoCategory, type Tracker, type Variable } from '../db';
import { dayKey } from '../lib/dates';
import { ACCOUNT_KEY } from './account';

export const BACKUP_APP = 'vanor';
export const BACKUP_VERSION = 1;
/** Meta key for when the last backup was saved. Not part of backups itself. */
export const LAST_BACKUP_KEY = 'lastBackup';
/** This phone's sync sign-in state (src/sync/engine.ts). Never part of a backup. */
const SYNC_KEY = 'sync';
/** Which account this phone uses (src/data/account.ts). Never part of a backup either. */
const LOCAL_ONLY = new Set([LAST_BACKUP_KEY, SYNC_KEY, ACCOUNT_KEY, 'pendingShares']);

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  savedAt: string; // ISO
  tables: {
    routines: Routine[];
    routineChecks: RoutineCheck[];
    trackers: Tracker[];
    variables: Variable[];
    entries: Entry[];
    meta: Meta[];
    /** Att göra; missing in backups made before it existed. */
    todoCategories?: TodoCategory[];
    todos?: Todo[];
  };
}

const TABLES = ['routines', 'routineChecks', 'trackers', 'variables', 'entries', 'meta'] as const;

export async function makeBackup(d: HabitDB = db, now = new Date()): Promise<Backup> {
  return d.transaction('r', [d.routines, d.routineChecks, d.trackers, d.variables, d.entries, d.meta, d.todoCategories, d.todos], async () => ({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    savedAt: now.toISOString(),
    tables: {
      routines: await d.routines.toArray(),
      routineChecks: await d.routineChecks.toArray(),
      trackers: await d.trackers.toArray(),
      variables: await d.variables.toArray(),
      entries: await d.entries.toArray(),
      meta: (await d.meta.toArray()).filter((m) => !LOCAL_ONLY.has(m.key)),
      todoCategories: await d.todoCategories.toArray(),
      todos: await d.todos.toArray(),
    },
  }));
}

export function backupFileName(now: Date): string {
  return `rutiner-backup_${dayKey(now)}.json`;
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; reason: 'invalid' | 'newer' };

/** Check a backup file's text before anything is replaced. */
export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  const b = data as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP || typeof b.version !== 'number' || typeof b.savedAt !== 'string') {
    return { ok: false, reason: 'invalid' };
  }
  if (b.version > BACKUP_VERSION) return { ok: false, reason: 'newer' };
  const t = b.tables as Record<string, unknown> | undefined;
  if (!t || typeof t !== 'object') return { ok: false, reason: 'invalid' };
  for (const name of TABLES) {
    const rows = t[name];
    if (!Array.isArray(rows)) return { ok: false, reason: 'invalid' };
    const idField = name === 'meta' ? 'key' : 'id';
    if (!rows.every((r) => r && typeof r === 'object' && typeof (r as Record<string, unknown>)[idField] === 'string')) {
      return { ok: false, reason: 'invalid' };
    }
  }
  for (const name of ['todoCategories', 'todos']) {
    const rows = t[name];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object' && typeof (r as Record<string, unknown>).id === 'string')) {
      return { ok: false, reason: 'invalid' };
    }
  }
  return { ok: true, backup: b as Backup };
}

/** Routines and trackers in a backup that aren't deleted, for the confirmation question. */
export function backupCounts(b: Backup): { routines: number; trackers: number } {
  return {
    routines: b.tables.routines.filter((r) => !r.deleted_at).length,
    trackers: b.tables.trackers.filter((t) => !t.deleted_at).length,
  };
}

/** Replace everything on this device with the backup, in one transaction. */
export async function restoreBackup(b: Backup, d: HabitDB = db): Promise<void> {
  await d.transaction('rw', [d.routines, d.routineChecks, d.trackers, d.variables, d.entries, d.meta, d.todoCategories, d.todos], async () => {
    const lastBackup = await d.meta.get(LAST_BACKUP_KEY);
    const syncState = await d.meta.get(SYNC_KEY);
    const account = await d.meta.get(ACCOUNT_KEY);
    await Promise.all([d.routines.clear(), d.routineChecks.clear(), d.trackers.clear(), d.variables.clear(), d.entries.clear(), d.meta.clear(), d.todoCategories.clear(), d.todos.clear()]);
    await d.routines.bulkAdd(b.tables.routines);
    await d.routineChecks.bulkAdd(b.tables.routineChecks);
    await d.trackers.bulkAdd(b.tables.trackers);
    await d.variables.bulkAdd(b.tables.variables);
    await d.entries.bulkAdd(b.tables.entries);
    await d.todoCategories.bulkAdd(b.tables.todoCategories ?? []);
    await d.todos.bulkAdd(b.tables.todos ?? []);
    await d.meta.bulkAdd(b.tables.meta.filter((m) => !LOCAL_ONLY.has(m.key)));
    if (lastBackup) await d.meta.put(lastBackup);
    if (account) await d.meta.put(account);
    // Stay signed in, but pull everything again: the local rows were replaced.
    // Restored rows are marked for upload; newer server copies still win.
    if (syncState) {
      await d.meta.put({ key: SYNC_KEY, value: { ...(syncState.value as object), cursors: {} } });
      for (const name of ['routines', 'routineChecks', 'trackers', 'variables', 'entries', 'todoCategories', 'todos']) await d.table(name).toCollection().modify({ dirty: 1 });
    }
  });
}

export async function markBackupSaved(at: Date, d: HabitDB = db): Promise<void> {
  await d.meta.put({ key: LAST_BACKUP_KEY, value: at.toISOString() });
}

export function useLastBackup(): string | null | undefined {
  return useLiveQuery(async () => {
    const m = await db.meta.get(LAST_BACKUP_KEY);
    return typeof m?.value === 'string' ? m.value : null;
  }, []);
}

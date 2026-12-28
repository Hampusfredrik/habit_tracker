import Dexie, { type EntityTable } from 'dexie';

// Local-first storage. The shapes match BUILD_BRIEF.md §5 so the same rows can
// later sync to Supabase. All ids are client-generated UUIDs.

export interface SyncFields {
  household_id: string | null;
  updated_at: string; // ISO time, client clock (last-write-wins)
  deleted_at: string | null; // soft delete
  dirty?: 0 | 1; // 1 = not yet pushed (used from Phase 5)
}

export interface Pause {
  from: string; // YYYY-MM-DD
  to: string | null;
}

/** Different times on some weekdays, e.g. { days: [5, 6], times: ['09:00'] }. */
export interface TimeOverride {
  days: number[]; // 0 = Monday … 6 = Sunday; a weekday is in at most one override
  times: string[]; // same length as target
}

export interface Routine extends SyncFields {
  id: string;
  name: string;
  days: number[]; // 0 = Monday … 6 = Sunday
  target: number; // times per day
  times: string[] | null; // "HH:MM", the default times
  time_overrides?: TimeOverride[]; // only used when times is set; missing = []
  pauses: Pause[];
  sort: number;
  /** When the routine was made (ISO). Missing on routines made before Phase 4. */
  created_at?: string;
  /** When shared: one check for everyone ('shared', the default) or one each ('each'). */
  check_mode?: CheckMode;
  /**
   * Set on a delrutin (step): the main routine it belongs to. A step follows its
   * main routine's days and pauses, is checked once a day, and the main routine
   * counts as done when all its steps are. Missing or null on ordinary routines.
   */
  parent_id?: string | null;
}

export type CheckMode = 'shared' | 'each';

export interface RoutineCheck extends SyncFields {
  id: string;
  routine_id: string;
  day: string; // YYYY-MM-DD
  slot: number;
  done: boolean;
  /** Who made the check (set once signed in). Missing on checks made before sharing existed. */
  user_id?: string | null;
}

export interface Tracker extends SyncFields {
  id: string;
  name: string;
  combine: boolean;
  sort: number;
  /** When it was archived (hidden but kept), or null/missing if in use. */
  archived_at?: string | null;
}

export type VariableType = 'count' | 'number' | 'duration' | 'binary' | 'ordinal' | 'text';

export interface Variable extends SyncFields {
  id: string;
  tracker_id: string;
  label: string;
  type: VariableType;
  unit: string | null;
  levels: string[] | null;
  sort: number;
  archived: boolean;
}

export interface Entry extends SyncFields {
  id: string;
  tracker_id: string;
  at: string; // ISO timestamp
  note: string | null;
  created_by: string | null;
  vals: Record<string, true | number | string>;
}

export interface Meta {
  key: string;
  value: unknown;
}

/** A to-do list category (Att göra). */
export interface TodoCategory extends SyncFields {
  id: string;
  name: string;
  sort: number;
  /** Set on a subcategory: the category it sits under. One level only. */
  parent_id?: string | null;
}

/** 0 none, 1 low, 2 medium, 3 high. */
export type Priority = 0 | 1 | 2 | 3;

/** Something to do: with a day (and maybe a time), or in general. */
export interface Todo extends SyncFields {
  id: string;
  title: string;
  note: string | null;
  category_id: string | null;
  priority: Priority;
  due_day: string | null; // YYYY-MM-DD
  due_time: string | null; // HH:MM, only with due_day
  done_at: string | null; // ISO, when it was ticked off
  created_at: string; // ISO
  /** Set on a subtask (deluppgift): the to-do it belongs to. One level only. */
  parent_id?: string | null;
  /** Reminder: minutes before the time (0 = at the time); null = none. Needs a day and a time. */
  remind_before?: number | null;
  /** The time zone the day and time are in, for the server that sends the reminder. */
  remind_tz?: string | null;
}

export class HabitDB extends Dexie {
  routines!: EntityTable<Routine, 'id'>;
  routineChecks!: EntityTable<RoutineCheck, 'id'>;
  trackers!: EntityTable<Tracker, 'id'>;
  variables!: EntityTable<Variable, 'id'>;
  entries!: EntityTable<Entry, 'id'>;
  meta!: EntityTable<Meta, 'key'>;
  todoCategories!: EntityTable<TodoCategory, 'id'>;
  todos!: EntityTable<Todo, 'id'>;

  constructor(name = 'habit-tracker') {
    super(name);
    // Only indexed fields are listed. Schema changes need a new version().
    this.version(1).stores({
      routines: 'id, sort, dirty',
      routineChecks: 'id, routine_id, day, &[routine_id+day+slot], dirty',
      trackers: 'id, sort, dirty',
      variables: 'id, tracker_id, dirty',
      entries: 'id, tracker_id, at, [tracker_id+at], dirty',
      meta: 'key',
    });
    // Sharing: with one check each, a slot can have one row per person, so
    // routine + day + slot is no longer unique.
    this.version(2).stores({
      routineChecks: 'id, routine_id, day, [routine_id+day+slot], dirty',
    });
    // Att göra: to-dos and their categories.
    this.version(3).stores({
      todoCategories: 'id, sort, dirty',
      todos: 'id, category_id, dirty',
    });
    // Subtasks.
    this.version(4).stores({
      todos: 'id, category_id, parent_id, dirty',
    });
  }
}

export const db = new HabitDB();

/**
 * Ask the browser not to evict our data under storage pressure.
 * https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
 * Returns whether storage is persisted (false if unsupported or refused).
 */
export async function requestPersistence(nav: Pick<Navigator, 'storage'> | undefined = globalThis.navigator): Promise<boolean> {
  const sm = nav?.storage;
  if (!sm?.persist) return false;
  try {
    if (sm.persisted && (await sm.persisted())) return true;
    return await sm.persist();
  } catch {
    return false;
  }
}

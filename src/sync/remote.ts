// The server side of sync, behind a small interface so the engine can be
// unit-tested against an in-memory fake (src/__tests__/sync.test.ts).

import type { Contact } from './contacts';

export type RemoteTable = 'habit_routines' | 'habit_routine_checks' | 'habit_trackers' | 'habit_variables' | 'habit_entries' | 'habit_todo_categories' | 'habit_todos';
export type Row = Record<string, unknown> & { id: string };

/** Where a pull left off: the last row's server time and id (rows are ordered by both). */
export interface Cursor {
  ts: string;
  id: string;
}

/** A routine or tracker someone shared with the signed-in user. */
export interface SharedIn {
  id: string; // the share, used to leave it
  household_id: string;
  routine_id: string | null;
  tracker_id: string | null;
  /** A to-do list (category), with its subcategories. */
  todo_category_id?: string | null;
  from_email: string | null;
}

/** What the signed-in user can reach: their own households and items shared with them. */
export interface Access {
  households: string[];
  shared: SharedIn[];
}

export type ShareKind = 'routine' | 'tracker' | 'todo_category';

/** Someone else taking part in a shared routine. */
export interface Person {
  userId: string;
  email: string | null;
}

/** A share of one of your items, as the owner sees it. */
export interface Share {
  id: string;
  email: string;
  accepted_at: string | null;
}

export interface Remote {
  /** Insert or update rows (the server keeps the newest updated_at). */
  upsert(table: RemoteTable, rows: Row[]): Promise<void>;
  /** Rows of the household (that the user may see) changed after the cursor, oldest first, at most `limit`. */
  pull(table: RemoteTable, householdId: string, after: Cursor | null, limit: number): Promise<Row[]>;
  /** Accept shares sent to the user's email, then list what the user can reach. */
  access(): Promise<Access>;
  createHousehold(id: string): Promise<void>;
  shares(kind: ShareKind, itemId: string): Promise<Share[]>;
  share(kind: ShareKind, itemId: string, householdId: string, email: string): Promise<void>;
  /** Every email you have shared something with (to suggest them again). */
  sharedWith(me: string): Promise<string[]>;
  /** Your saved people (with names), removed ones included. */
  contacts(): Promise<Contact[]>;
  /** Save people (insert or replace by email). */
  putContacts(me: string, rows: Contact[]): Promise<void>;
  /** Withdraw a share (owner) or leave it (the person it was shared with). */
  unshare(id: string): Promise<void>;
  /** Per shared routine or tracker, the other people in it (the owner, or those it is shared with). */
  sharedPeople(me: string): Promise<Record<string, Person[]>>;
  /** Send feedback from Settings. Only readable in the Supabase dashboard. */
  sendFeedback(message: string, appVersion: string): Promise<void>;
}

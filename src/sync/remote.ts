// The server side of sync, behind a small interface so the engine can be
// unit-tested against an in-memory fake (src/__tests__/sync.test.ts).

export type RemoteTable = 'habit_routines' | 'habit_routine_checks' | 'habit_trackers' | 'habit_variables' | 'habit_entries';
export type Row = Record<string, unknown> & { id: string };

/** Where a pull left off: the last row's server time and id (rows are ordered by both). */
export interface Cursor {
  ts: string;
  id: string;
}

export interface Member {
  user_id: string;
  email: string | null;
  role: 'owner' | 'member';
}

export interface Invite {
  id: string;
  email: string;
  accepted_at: string | null;
}

export interface Remote {
  /** Insert or update rows (the server keeps the newest updated_at). */
  upsert(table: RemoteTable, rows: Row[]): Promise<void>;
  /** Rows of the household changed after the cursor, oldest first, at most `limit`. */
  pull(table: RemoteTable, householdId: string, after: Cursor | null, limit: number): Promise<Row[]>;
  /** Join households the user is invited to, then list the user's households. */
  myHouseholds(): Promise<string[]>;
  createHousehold(id: string): Promise<void>;
  members(householdId: string): Promise<Member[]>;
  invites(householdId: string): Promise<Invite[]>;
  invite(householdId: string, email: string): Promise<void>;
  withdrawInvite(id: string): Promise<void>;
}

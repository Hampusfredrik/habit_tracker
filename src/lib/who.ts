// Who logged what in a shared tracker: one lane per person on the day's timeline.
import type { Entry } from '../db';
import type { Person } from '../sync/remote';

export interface Lane {
  key: string; // user id, or 'me' / 'other'
  label: string;
  entries: Entry[];
}

/**
 * Split a shared tracker's entries by who logged them: you first, then each
 * other person in it, then "someone else" for entries by people the app does
 * not know (for example someone who has left). Entries without an author were
 * logged on this phone before it synced, so they are yours.
 */
export function whoLanes(entries: Entry[], me: string | null, others: Person[], labels: { me: string; other: string; of: (p: Person) => string }): Lane[] {
  const lanes: Lane[] = [{ key: 'me', label: labels.me, entries: [] }, ...others.map((p) => ({ key: p.userId, label: labels.of(p), entries: [] as Entry[] }))];
  const other: Lane = { key: 'other', label: labels.other, entries: [] };
  for (const e of entries) {
    if (!e.created_by || e.created_by === me) lanes[0].entries.push(e);
    else (lanes.find((l) => l.key === e.created_by) ?? other).entries.push(e);
  }
  return other.entries.length ? [...lanes, other] : lanes;
}

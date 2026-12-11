import { describe, expect, it } from 'vitest';
import type { Entry } from '../db';
import { whoLanes } from '../lib/who';
import { peopleFromShares } from '../sync/supabase';

const e = (id: string, created_by: string | null): Entry =>
  ({ id, tracker_id: 't', at: '2026-12-11T08:00:00.000Z', note: null, created_by, vals: {}, household_id: 'h', updated_at: '', deleted_at: null, dirty: 0 }) as Entry;

const labels = { me: 'Du', other: 'Någon', of: (p: { email: string | null }) => p.email ?? '?' };

describe('whoLanes', () => {
  it('puts your entries (and unsynced ones) first, then each other person, even with no entries', () => {
    const lanes = whoLanes([e('1', 'me'), e('2', null), e('3', 'anna')], 'me', [{ userId: 'anna', email: 'Anna' }, { userId: 'bo', email: 'Bo' }], labels);
    expect(lanes.map((l) => [l.label, l.entries.map((x) => x.id)])).toEqual([['Du', ['1', '2']], ['Anna', ['3']], ['Bo', []]]);
  });

  it('adds a lane for people the app does not know only when needed', () => {
    const lanes = whoLanes([e('1', 'gone')], 'me', [{ userId: 'anna', email: 'Anna' }], labels);
    expect(lanes.map((l) => [l.label, l.entries.length])).toEqual([['Du', 0], ['Anna', 0], ['Någon', 1]]);
  });
});

describe('peopleFromShares for trackers', () => {
  it('keys tracker shares by the tracker id', () => {
    const rows = [
      { routine_id: null, tracker_id: 't1', user_id: 'u2', email: 'b@example.test', created_by: 'me', from_email: 'me@example.test' },
      { routine_id: null, tracker_id: 't2', user_id: 'me', email: 'me@example.test', created_by: 'u3', from_email: 'c@example.test' },
    ];
    expect(peopleFromShares(rows, 'me')).toEqual({ t1: [{ userId: 'u2', email: 'b@example.test' }], t2: [{ userId: 'u3', email: 'c@example.test' }] });
  });
});

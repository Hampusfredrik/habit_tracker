import { describe, expect, it } from 'vitest';
import { contactLabel, mergeContacts, mergeRemote, missingEmails, nameFor, sortContacts } from '../sync/contacts';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';
const T3 = '2026-12-03T10:00:00.000Z';

describe('share contacts', () => {
  it('adds new emails in lower case and keeps names unless a new one is given', () => {
    let list = mergeContacts([], [{ email: ' Anna@Example.com ', name: ' Anna ' }], T1);
    expect(list).toEqual([{ email: 'anna@example.com', name: 'Anna', updated_at: T1 }]);
    list = mergeContacts(list, [{ email: 'anna@example.com' }, { email: 'bo@example.com' }], T2);
    expect(list).toEqual([{ email: 'anna@example.com', name: 'Anna', updated_at: T1 }, { email: 'bo@example.com', name: '', updated_at: T2 }]);
    list = mergeContacts(list, [{ email: 'ANNA@example.com', name: 'Anna S' }], T3);
    expect(list[0]).toEqual({ email: 'anna@example.com', name: 'Anna S', updated_at: T3 });
  });

  it('brings back a removed person when you add them again', () => {
    const list = mergeContacts([{ email: 'a@example.com', name: 'A', deleted: true, updated_at: T1 }], [{ email: 'a@example.com', name: 'Ann' }], T2);
    expect(list).toEqual([{ email: 'a@example.com', name: 'Ann', deleted: false, updated_at: T2 }]);
  });

  it('only suggests emails that were never saved, so a removal sticks', () => {
    const list = [{ email: 'a@example.com', name: '', deleted: true, updated_at: T1 }];
    expect(missingEmails(list, ['A@example.com', 'b@example.com', 'b@example.com'])).toEqual(['b@example.com']);
  });

  it('merges with the server: the newest change per email wins, and newer local changes are pushed', () => {
    const local = [
      { email: 'a@example.com', name: 'A local', updated_at: T3 },
      { email: 'b@example.com', name: 'B local', updated_at: T1 },
      { email: 'c@example.com', name: 'C only here' },
    ];
    const server = [
      { email: 'a@example.com', name: 'A server', deleted: false, updated_at: T2 },
      { email: 'b@example.com', name: '', deleted: true, updated_at: T2 },
      { email: 'd@example.com', name: 'D other phone', deleted: false, updated_at: T1 },
    ];
    const { merged, push } = mergeRemote(local, server);
    expect(merged.map((c) => [c.email, c.name, !!c.deleted])).toEqual([
      ['a@example.com', 'A local', false],
      ['b@example.com', '', true],
      ['c@example.com', 'C only here', false],
      ['d@example.com', 'D other phone', false],
    ]);
    expect(push.map((c) => c.email)).toEqual(['a@example.com', 'c@example.com']);
    expect(push[1].updated_at).toBe(new Date(0).toISOString());
  });

  it('labels by name, else email, and sorts by label', () => {
    const list = sortContacts([{ email: 'zed@example.com', name: 'Åsa' }, { email: 'b@example.com', name: '' }, { email: 'c@example.com', name: 'Cecilia' }]);
    expect(list.map(contactLabel)).toEqual(['b@example.com', 'Cecilia', 'Åsa']);
  });

  it('finds a saved name by email, case-insensitively, but not for removed people', () => {
    const list = [{ email: 'anna@example.com', name: 'Anna' }, { email: 'bo@example.com', name: '' }, { email: 'c@example.com', name: 'C', deleted: true }];
    expect(nameFor(list, 'ANNA@example.com')).toBe('Anna');
    expect(nameFor(list, 'bo@example.com')).toBeNull();
    expect(nameFor(list, 'c@example.com')).toBeNull();
    expect(nameFor(list, null)).toBeNull();
  });
});

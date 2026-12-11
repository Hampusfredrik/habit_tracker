import { describe, expect, it } from 'vitest';
import { contactLabel, mergeContacts, nameFor, sortContacts } from '../sync/contacts';

describe('share contacts', () => {
  it('adds new emails in lower case and keeps names unless a new one is given', () => {
    let list = mergeContacts([], [{ email: ' Anna@Example.com ', name: ' Anna ' }]);
    expect(list).toEqual([{ email: 'anna@example.com', name: 'Anna' }]);
    list = mergeContacts(list, [{ email: 'anna@example.com' }, { email: 'bo@example.com' }]);
    expect(list).toEqual([{ email: 'anna@example.com', name: 'Anna' }, { email: 'bo@example.com', name: '' }]);
    list = mergeContacts(list, [{ email: 'ANNA@example.com', name: 'Anna S' }]);
    expect(list[0].name).toBe('Anna S');
  });

  it('labels by name, else email, and sorts by label', () => {
    const list = sortContacts([{ email: 'zed@example.com', name: 'Åsa' }, { email: 'b@example.com', name: '' }, { email: 'c@example.com', name: 'Cecilia' }]);
    expect(list.map(contactLabel)).toEqual(['b@example.com', 'Cecilia', 'Åsa']);
  });

  it('finds a saved name by email, case-insensitively', () => {
    const list = [{ email: 'anna@example.com', name: 'Anna' }, { email: 'bo@example.com', name: '' }];
    expect(nameFor(list, 'ANNA@example.com')).toBe('Anna');
    expect(nameFor(list, 'bo@example.com')).toBeNull();
    expect(nameFor(list, null)).toBeNull();
  });
});

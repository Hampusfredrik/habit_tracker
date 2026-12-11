import { describe, expect, it } from 'vitest';
import { peopleFromShares } from '../sync/supabase';

describe('peopleFromShares', () => {
  it('marks a routine as shared even before the other person has signed in', () => {
    const rows = [
      { routine_id: 'r1', user_id: null, email: 'new@example.test', created_by: 'me', from_email: 'me@example.test' },
      { routine_id: 'r2', user_id: 'u2', email: 'b@example.test', created_by: 'me', from_email: 'me@example.test' },
      { routine_id: 'r3', user_id: 'me', email: 'me@example.test', created_by: 'u3', from_email: 'c@example.test' },
    ];
    expect(peopleFromShares(rows, 'me')).toEqual({
      r1: [],
      r2: [{ userId: 'u2', email: 'b@example.test' }],
      r3: [{ userId: 'u3', email: 'c@example.test' }],
    });
  });
});

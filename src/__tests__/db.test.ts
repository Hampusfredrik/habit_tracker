import { afterEach, describe, expect, it } from 'vitest';
import { HabitDB, requestPersistence } from '../db';

describe('database', () => {
  let db: HabitDB;
  afterEach(async () => {
    await db?.delete();
  });

  it('opens empty on first launch (no demo data)', async () => {
    db = new HabitDB('test-empty');
    await db.open();
    expect(await db.routines.count()).toBe(0);
    expect(await db.routineChecks.count()).toBe(0);
    expect(await db.trackers.count()).toBe(0);
    expect(await db.variables.count()).toBe(0);
    expect(await db.entries.count()).toBe(0);
  });

  it('allows one check per person for the same routine, day and slot (shared routines)', async () => {
    db = new HabitDB('test-unique');
    const base = { household_id: null, updated_at: '2026-12-08T10:00:00Z', deleted_at: null, done: true };
    await db.routineChecks.add({ ...base, id: 'a', routine_id: 'r1', day: '2026-12-08', slot: 0, user_id: 'u1' });
    await db.routineChecks.add({ ...base, id: 'b', routine_id: 'r1', day: '2026-12-08', slot: 0, user_id: 'u2' });
    expect(await db.routineChecks.where('[routine_id+day+slot]').equals(['r1', '2026-12-08', 0]).count()).toBe(2);
  });
});

describe('requestPersistence', () => {
  it('returns false when the Storage API is missing', async () => {
    expect(await requestPersistence(undefined)).toBe(false);
    expect(await requestPersistence({ storage: {} as StorageManager })).toBe(false);
  });

  it('does not ask again when already persisted', async () => {
    let asked = false;
    const storage = { persisted: async () => true, persist: async () => ((asked = true), true) } as unknown as StorageManager;
    expect(await requestPersistence({ storage })).toBe(true);
    expect(asked).toBe(false);
  });

  it('asks when not yet persisted and reports the answer', async () => {
    const storage = { persisted: async () => false, persist: async () => false } as unknown as StorageManager;
    expect(await requestPersistence({ storage })).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { deleteRoutine, loadDoneSlots, saveRoutine, setSlot } from '../data/routines';

const today = new Date(2026, 11, 8);
let db: HabitDB;
beforeEach(() => { db = new HabitDB('routines-data-' + Math.random()); });
afterEach(async () => { await db.delete(); });

describe('routine storage', () => {
  it('adds a routine with sync fields and increasing sort', async () => {
    const a = await saveRoutine({ name: '  Stretcha ', days: [4, 0], target: 1, times: null, paused: false }, today, undefined, db);
    const b = await saveRoutine({ name: 'Läsa', days: [0], target: 2, times: ['08:00', '12:00', '16:00'], paused: false }, today, undefined, db);
    const ra = (await db.routines.get(a))!;
    const rb = (await db.routines.get(b))!;
    expect(ra.name).toBe('Stretcha');
    expect(ra.days).toEqual([0, 4]);
    expect(ra.pauses).toEqual([]);
    expect(ra.household_id).toBeNull();
    expect(ra.deleted_at).toBeNull();
    expect(ra.dirty).toBe(1);
    expect(rb.sort).toBe(ra.sort + 1);
    expect(rb.times).toEqual(['08:00', '12:00']); // trimmed to target
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('edits, pauses and unpauses', async () => {
    const id = await saveRoutine({ name: 'Gå', days: [0, 1, 2], target: 1, times: null, paused: false }, today, undefined, db);
    await saveRoutine({ name: 'Gå ut', days: [0], target: 1, times: ['07:00'], paused: true }, today, id, db);
    let r = (await db.routines.get(id))!;
    expect(r.name).toBe('Gå ut');
    expect(r.times).toEqual(['07:00']);
    expect(r.pauses).toEqual([{ from: '2026-12-08', to: null }]);
    const later = new Date(2026, 11, 15);
    await saveRoutine({ name: 'Gå ut', days: [0], target: 1, times: ['07:00'], paused: false }, later, id, db);
    r = (await db.routines.get(id))!;
    expect(r.pauses).toEqual([{ from: '2026-12-08', to: '2026-12-14' }]);
  });

  it('check-offs are stored once per slot and survive reopening the database', async () => {
    const name = 'routines-persist-' + Math.random();
    const d1 = new HabitDB(name);
    const id = await saveRoutine({ name: 'Vatten', days: [0, 1, 2, 3, 4, 5, 6], target: 3, times: null, paused: false }, today, undefined, d1);
    await setSlot(id, '2026-12-08', 0, true, d1);
    await setSlot(id, '2026-12-08', 0, true, d1);
    await setSlot(id, '2026-12-08', 1, true, d1);
    await setSlot(id, '2026-12-08', 1, false, d1);
    await setSlot(id, '2026-12-08', 2, false, d1); // unchecking a never-checked slot writes nothing
    d1.close();

    const d2 = new HabitDB(name);
    expect(await d2.routineChecks.count()).toBe(2);
    const map = await loadDoneSlots(d2);
    expect([...(map.get(id) ?? [])]).toEqual(['2026-12-08|0']);
    await d2.delete();
  });

  it('delete is a soft delete', async () => {
    const id = await saveRoutine({ name: 'X', days: [0], target: 1, times: null, paused: false }, today, undefined, db);
    await deleteRoutine(id, db);
    const r = (await db.routines.get(id))!;
    expect(r.deleted_at).not.toBeNull();
    expect(r.dirty).toBe(1);
  });
});

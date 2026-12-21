import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { deleteRoutine, loadDoneSlots, loadSteps, restoreRoutine, saveRoutine, setStep } from '../data/routines';
import { TABLES, toRemote } from '../sync/engine';

const today = new Date(2026, 11, 8);
const day = '2026-12-08';
let db: HabitDB;
beforeEach(() => { db = new HabitDB('steps-' + Math.random()); });
afterEach(async () => { await db.delete(); });

const morning = (steps: { id?: string; name: string }[], extra = {}) =>
  ({ name: 'Morgonrutin', days: [0, 1, 2, 3, 4], target: 3, times: ['07:00', '12:00', '18:00'], paused: false, steps, ...extra });

describe('delrutiner', () => {
  it('saves steps that follow the main routine, once a day', async () => {
    const id = await saveRoutine(morning([{ name: ' Ta medicin ' }, { name: 'Borsta tänderna' }, { name: '  ' }]), today, undefined, db);
    const main = (await db.routines.get(id))!;
    expect(main.target).toBe(1);
    expect(main.times).toEqual(['07:00']);
    const steps = (await loadSteps(db)).get(id)!;
    expect(steps.map((s) => s.name)).toEqual(['Ta medicin', 'Borsta tänderna']);
    for (const s of steps) {
      expect(s.parent_id).toBe(id);
      expect(s.days).toEqual([0, 1, 2, 3, 4]);
      expect(s.target).toBe(1);
      expect(s.times).toBeNull();
      expect(s.dirty).toBe(1);
    }
  });

  it('the main routine is done when all steps are, and undone when one is unchecked', async () => {
    const id = await saveRoutine(morning([{ name: 'Ta medicin' }, { name: 'Borsta tänderna' }]), today, undefined, db);
    const [a, b] = (await loadSteps(db)).get(id)!;
    await setStep(a.id, day, true, db);
    expect((await loadDoneSlots(db)).get(id)?.has(`${day}|0`) ?? false).toBe(false);
    await setStep(b.id, day, true, db);
    expect((await loadDoneSlots(db)).get(id)?.has(`${day}|0`)).toBe(true);
    await setStep(a.id, day, false, db);
    expect((await loadDoneSlots(db)).get(id)?.has(`${day}|0`) ?? false).toBe(false);
  });

  it('renames, removes and adds steps on edit; a new step undoes a done day', async () => {
    const id = await saveRoutine(morning([{ name: 'A' }, { name: 'B' }]), today, undefined, db);
    const [a, b] = (await loadSteps(db)).get(id)!;
    await setStep(a.id, day, true, db);
    await setStep(b.id, day, true, db);
    await saveRoutine(morning([{ id: b.id, name: 'B2' }, { name: 'C' }]), today, id, db);
    const steps = (await loadSteps(db)).get(id)!;
    expect(steps.map((s) => s.name)).toEqual(['B2', 'C']);
    expect(steps[0].id).toBe(b.id);
    expect((await db.routines.get(a.id))!.deleted_at).not.toBeNull();
    expect((await loadDoneSlots(db)).get(id)?.has(`${day}|0`) ?? false).toBe(false);
  });

  it('deleting the main routine deletes its steps, and undo brings them back', async () => {
    const id = await saveRoutine(morning([{ name: 'A' }, { name: 'B' }]), today, undefined, db);
    await deleteRoutine(id, db);
    expect((await loadSteps(db)).get(id)).toBeUndefined();
    await restoreRoutine(id, db);
    expect((await loadSteps(db)).get(id)!.length).toBe(2);
  });

  it('a routine saved without steps keeps its target', async () => {
    const id = await saveRoutine({ name: 'Vatten', days: [0], target: 3, times: null, paused: false }, today, undefined, db);
    expect((await db.routines.get(id))!.target).toBe(3);
  });

  it('parent_id is synced', async () => {
    const t = TABLES.find((x) => x.local === 'routines')!;
    expect(toRemote(t, { id: 'x', parent_id: 'p' }).parent_id).toBe('p');
    expect(toRemote(t, { id: 'x' }).parent_id).toBeNull();
  });
});

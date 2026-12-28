import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB, type Routine, type Todo, type TodoCategory } from '../db';
import { addCategory, moveCategory, moveTodo, undoMove, fixSubtaskCategories, clearDone, deleteCategory, deleteTodo, renameCategory, restoreTodo, restoreTodos, saveTodo, setTodoDone, undoDone } from '../data/todos';
import { categoryPath, doneTodos, isLate, subtasksByParent, todoLists } from '../lib/todos';
import { todoBody } from '../../supabase/functions/habit_push/messages';
import { makeBackup, parseBackup, restoreBackup } from '../data/backup';

let n = 0;
const t = (o: Partial<Todo>): Todo => ({
  id: `t${++n}`, title: 'x', note: null, category_id: null, priority: 0, due_day: null, due_time: null, done_at: null,
  created_at: `2026-12-01T00:00:${String(n).padStart(2, '0')}Z`, household_id: null, updated_at: '', deleted_at: null, ...o,
});
const c = (id: string, name: string, sort: number): TodoCategory => ({ id, name, sort, household_id: null, updated_at: '', deleted_at: null });
const now = new Date(2026, 11, 28, 12, 0); // Mon 28 Dec 12:00
const titles = (g: { items: Todo[] }) => g.items.map((x) => x.title);

describe('to-do order', () => {
  it('one list per category in their order, empty ones too, then those without one', () => {
    const cats = [c('b', 'Jobb', 1), c('a', 'Föreningen', 0), c('e', 'Tom', 2), { ...c('z', 'Gammal', 3), deleted_at: 'x' }];
    const list = [
      t({ title: 'jobb', category_id: 'b' }), t({ title: 'årsmöte', category_id: 'a' }), t({ title: 'gammal', category_id: 'z' }),
      t({ title: 'ingen' }), t({ title: 'klar', category_id: 'a', done_at: 'x' }), t({ title: 'borta', category_id: 'a', deleted_at: 'x' }),
      t({ title: 'del', category_id: 'a', parent_id: 'p' }),
    ];
    const g = todoLists(list, cats, 'due');
    expect(g.map((x) => x.category?.name ?? 'none')).toEqual(['Föreningen', 'Jobb', 'Tom', 'none']);
    expect(titles(g[0])).toEqual(['årsmöte']);
    expect(g[2].items).toEqual([]);
    expect(titles(g[3])).toEqual(['gammal', 'ingen']); // a removed category counts as none
    // No "none" list when everything has a category; one list when there are no categories.
    expect(todoLists([t({ category_id: 'a' })], cats, 'due').map((x) => x.key)).toEqual(['a', 'b', 'e']);
    expect(todoLists([t({ title: 'x' })], [], 'due').map((x) => x.key)).toEqual(['none']);
  });

  it('lists shared with you come after your own', () => {
    const cats = [{ ...c('x', 'Delad', 0), household_id: 'other' }, c('a', 'Egen', 5)];
    expect(todoLists([], cats, 'created', (k) => k.household_id === 'other').map((g) => g.key)).toEqual(['a', 'x']);
  });

  it('subcategories are lists inside their category, counted with it', () => {
    const cats = [c('a', 'Föreningen', 0), { ...c('s', 'Årsmöte', 0), parent_id: 'a' }, { ...c('o', 'Föräldralös', 1), parent_id: 'gone' }];
    const list = [t({ title: 'stämma', category_id: 'a' }), t({ title: 'fika', category_id: 's' }), t({ title: 'lokal', category_id: 's' })];
    const g = todoLists(list, cats, 'created');
    expect(g.map((x) => x.key)).toEqual(['a', 'o']); // a subcategory whose category is gone stands alone
    expect(titles(g[0])).toEqual(['stämma']);
    expect(g[0].children.map((x) => x.key)).toEqual(['s']);
    expect(titles(g[0].children[0])).toEqual(['lokal', 'fika']);
    expect(g[0].total).toBe(3);
    expect(categoryPath(cats[1], cats)).toBe('Föreningen › Årsmöte');
    expect(categoryPath(cats[0], cats)).toBe('Föreningen');
  });

  it('within a list: by date (overdue first, undated last), by priority, or newest first', () => {
    const list = [
      t({ title: 'utan', priority: 1 }), t({ title: 'utanHög', priority: 3 }),
      t({ title: 'igår', due_day: '2026-12-27' }), t({ title: 'idag15', due_day: '2026-12-28', due_time: '15:00' }),
      t({ title: 'idag', due_day: '2026-12-28' }), t({ title: 'nyår', due_day: '2027-01-01', priority: 3 }),
    ];
    expect(titles(todoLists(list, [], 'due')[0])).toEqual(['igår', 'idag15', 'idag', 'nyår', 'utanHög', 'utan']);
    expect(titles(todoLists(list, [], 'priority')[0])).toEqual(['nyår', 'utanHög', 'utan', 'igår', 'idag15', 'idag']);
    expect(titles(todoLists(list, [], 'created')[0])).toEqual(['nyår', 'idag', 'idag15', 'igår', 'utanHög', 'utan']);
  });

  it('late and done', () => {
    expect(isLate(t({ due_day: '2026-12-28', due_time: '11:59' }), now)).toBe(true);
    expect(isLate(t({ due_day: '2026-12-28', due_time: '12:00' }), now)).toBe(false);
    expect(isLate(t({ due_day: '2026-12-28' }), now)).toBe(false);
    expect(isLate(t({ due_day: '2026-12-01', done_at: 'x' }), now)).toBe(false);
    const done = [t({ title: 'a', done_at: '2026-12-01T00:00:00Z' }), t({ title: 'b', done_at: '2026-12-02T00:00:00Z' }), t({ title: 'c' })];
    expect(doneTodos(done).map((x) => x.title)).toEqual(['b', 'a']);
  });
});

describe('to-do data', () => {
  let db: HabitDB;
  beforeEach(() => { db = new HabitDB('todos-' + Math.random()); });
  afterEach(async () => { await db.delete(); });

  it('saves with or without a day; a time needs a day', async () => {
    const id = await saveTodo({ title: '  Handla ', note: ' ', categoryId: null, priority: 2, dueDay: null, dueTime: '10:00' }, undefined, db);
    expect(await db.todos.get(id)).toMatchObject({ title: 'Handla', note: null, priority: 2, due_day: null, due_time: null, done_at: null, dirty: 1 });
    await saveTodo({ title: 'Handla', note: 'mjölk', categoryId: null, priority: 2, dueDay: '2026-12-30', dueTime: '10:00' }, id, db);
    expect(await db.todos.get(id)).toMatchObject({ note: 'mjölk', due_day: '2026-12-30', due_time: '10:00' });
  });

  it('ticks off, clears the done ones shown, and brings them back', async () => {
    const a = await saveTodo({ title: 'A', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null }, undefined, db);
    const b = await saveTodo({ title: 'B', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null }, undefined, db);
    await setTodoDone(a, true, db);
    await setTodoDone(b, true, db);
    expect(await clearDone([a], db)).toEqual([a]);
    expect((await db.todos.get(a))?.deleted_at).toBeTruthy();
    expect((await db.todos.get(b))?.deleted_at).toBeNull();
    await restoreTodos([a], db);
    expect((await db.todos.get(a))?.deleted_at).toBeNull();
  });

  it('categories: no duplicates, rename, and removing keeps the to-dos', async () => {
    const cat = await addCategory('Hemma', db);
    expect(await addCategory(' hemma ', db)).toBe(cat);
    const other = await addCategory('Jobb', db);
    expect((await db.todoCategories.get(other))?.sort).toBe(1);
    await renameCategory(cat, 'Huset', db);
    expect((await db.todoCategories.get(cat))?.name).toBe('Huset');
    const id = await saveTodo({ title: 'Diska', note: '', categoryId: cat, priority: 0, dueDay: null, dueTime: null }, undefined, db);
    await deleteCategory(cat, db);
    expect((await db.todoCategories.get(cat))?.deleted_at).toBeTruthy();
    expect(await db.todos.get(id)).toMatchObject({ category_id: null, deleted_at: null, dirty: 1 });
  });

  it('subtasks: saved in order, edited, and kept out of the list itself', async () => {
    const cat = await addCategory('Föreningen', db);
    const draft = { title: 'Fixa med årsmötet', note: '', categoryId: cat, priority: 2 as const, dueDay: null, dueTime: null };
    const id = await saveTodo({ ...draft, subtasks: [{ title: 'Köpa fika' }, { title: ' ' }, { title: 'Boka lokal' }] }, undefined, db);
    let subs = subtasksByParent(await db.todos.toArray()).get(id)!;
    expect(subs.map((s) => s.title)).toEqual(['Köpa fika', 'Boka lokal']);
    expect(subs.every((s) => s.parent_id === id && s.dirty === 1)).toBe(true);
    // Only the to-do itself is in the list; its subtasks go with it.
    const g = todoLists(await db.todos.toArray(), [], 'created');
    expect(g[0].items.map((x) => x.title)).toEqual(['Fixa med årsmötet']);
    // Rename one, drop one, add one; leaving subtasks out keeps them.
    await saveTodo({ ...draft, subtasks: [{ id: subs[1].id, title: 'Boka stor lokal' }, { title: 'Skriva kallelse' }] }, id, db);
    await saveTodo({ ...draft, title: 'Årsmötet' }, id, db);
    subs = subtasksByParent(await db.todos.toArray()).get(id)!;
    expect(subs.map((s) => s.title)).toEqual(['Boka stor lokal', 'Skriva kallelse']);
    expect((await db.todos.toArray()).find((x) => x.title === 'Köpa fika')?.deleted_at).toBeTruthy();
  });

  it('subtasks: the last one ticked ticks the to-do; opening one opens it again', async () => {
    const id = await saveTodo({ title: 'Årsmöte', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null, subtasks: [{ title: 'A' }, { title: 'B' }] }, undefined, db);
    const [a, b] = subtasksByParent(await db.todos.toArray()).get(id)!;
    expect((await setTodoDone(a.id, true, db)).parentDone).toBe(false);
    expect((await db.todos.get(id))?.done_at).toBeNull();
    const res = await setTodoDone(b.id, true, db);
    expect(res.parentDone).toBe(true);
    expect((await db.todos.get(id))?.done_at).toBeTruthy();
    await undoDone(res.changed, db); // Ångra: B and the to-do open again, A stays done
    expect((await db.todos.get(id))?.done_at).toBeNull();
    expect((await db.todos.get(b.id))?.done_at).toBeNull();
    expect((await db.todos.get(a.id))?.done_at).toBeTruthy();
    await setTodoDone(id, true, db); // ticking the to-do ticks what is left
    expect((await db.todos.get(b.id))?.done_at).toBeTruthy();
    await setTodoDone(a.id, false, db);
    expect((await db.todos.get(id))?.done_at).toBeNull();
  });

  it('subtasks go and come back with their to-do', async () => {
    const id = await saveTodo({ title: 'Årsmöte', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null, subtasks: [{ title: 'A' }] }, undefined, db);
    const [a] = subtasksByParent(await db.todos.toArray()).get(id)!;
    await deleteTodo(id, db);
    expect((await db.todos.get(a.id))?.deleted_at).toBeTruthy();
    await restoreTodo(id, db);
    expect((await db.todos.get(a.id))?.deleted_at).toBeNull();
    await setTodoDone(id, true, db);
    const cleared = await clearDone([id], db);
    expect(cleared.sort()).toEqual([id, a.id].sort());
  });

  it('reminders: only with a day and a time, in this phone\'s time zone', async () => {
    const base = { title: 'Ringa', note: '', categoryId: null, priority: 0 as const };
    const id = await saveTodo({ ...base, dueDay: '2026-12-30', dueTime: '09:30', remindBefore: 15 }, undefined, db);
    expect(await db.todos.get(id)).toMatchObject({ remind_before: 15, remind_tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await saveTodo({ ...base, dueDay: '2026-12-30', dueTime: null, remindBefore: 15 }, id, db);
    expect(await db.todos.get(id)).toMatchObject({ remind_before: null, remind_tz: null });
    await saveTodo({ ...base, dueDay: null, dueTime: null, remindBefore: 0 }, id, db);
    expect((await db.todos.get(id))?.remind_before).toBeNull();
    await saveTodo({ ...base, dueDay: '2026-12-30', dueTime: '09:30', remindBefore: 0 }, id, db);
    expect((await db.todos.get(id))?.remind_before).toBe(0);
    await saveTodo({ ...base, dueDay: '2026-12-30', dueTime: '09:30' }, id, db);
    expect((await db.todos.get(id))?.remind_before).toBeNull();
  });

  it('subcategories: added under a category, one level, removed with it', async () => {
    const top = await addCategory('Föreningen', db);
    const sub = await addCategory('Årsmöte', db, top);
    expect(await db.todoCategories.get(sub)).toMatchObject({ parent_id: top, sort: 0 });
    expect(await addCategory('årsmöte', db, top)).toBe(sub); // no duplicates in the same place
    expect(await addCategory('Årsmöte', db)).not.toBe(sub); // the same name elsewhere is another one
    const deeper = await addCategory('Fika', db, sub); // under a subcategory: goes beside it
    expect((await db.todoCategories.get(deeper))?.parent_id).toBe(top);
    const id = await saveTodo({ title: 'Kallelse', note: '', categoryId: sub, priority: 0, dueDay: null, dueTime: null }, undefined, db);
    await deleteCategory(top, db);
    expect((await db.todoCategories.get(sub))?.deleted_at).toBeTruthy();
    expect((await db.todos.get(id))?.category_id).toBeNull();
  });

  it('subtasks carry their to-do\'s category, also when it changes and for older ones', async () => {
    const a = await addCategory('A', db);
    const b = await addCategory('B', db);
    const draft = { title: 'X', note: '', priority: 0 as const, dueDay: null, dueTime: null };
    const id = await saveTodo({ ...draft, categoryId: a, subtasks: [{ title: 'x1' }] }, undefined, db);
    const [s1] = subtasksByParent(await db.todos.toArray()).get(id)!;
    expect(s1.category_id).toBe(a);
    await saveTodo({ ...draft, categoryId: b }, id, db);
    expect((await db.todos.get(s1.id))?.category_id).toBe(b);
    await db.todos.update(s1.id, { category_id: null }); // as saved by an older version
    expect(await fixSubtaskCategories(db)).toBe(1);
    expect((await db.todos.get(s1.id))?.category_id).toBe(b);
    expect(await fixSubtaskCategories(db)).toBe(0);
  });

  it('categories: moved before another one or last, and numbered again', async () => {
    const a = await addCategory('A', db);
    const b = await addCategory('B', db);
    const c = await addCategory('C', db);
    const order = async () => (await db.todoCategories.toArray()).filter((x) => !x.parent_id).sort((x, y) => x.sort - y.sort).map((x) => x.name).join('');
    expect(await moveCategory(c, a, db)).toBe(true);
    expect(await order()).toBe('CAB');
    expect(await moveCategory(c, null, db)).toBe(true);
    expect(await order()).toBe('ABC');
    expect(await moveCategory(a, b, db)).toBe(false); // already there
    const s1 = await addCategory('s1', db, b);
    const s2 = await addCategory('s2', db, b);
    expect(await moveCategory(s2, s1, db)).toBe(true);
    expect((await db.todoCategories.get(s2))?.sort).toBe(0);
    expect(await order()).toBe('ABC'); // other levels untouched
  });

  it('to-dos: moved with their subtasks to another category, and back', async () => {
    const a = await addCategory('A', db);
    const b = await addCategory('B', db);
    const id = await saveTodo({ title: 'X', note: '', categoryId: a, priority: 0, dueDay: null, dueTime: null, subtasks: [{ title: 'x1' }] }, undefined, db);
    const before = await moveTodo(id, b, db);
    expect(before).toHaveLength(2);
    expect((await db.todos.toArray()).every((t) => t.category_id === b)).toBe(true);
    expect(await moveTodo(id, b, db)).toEqual([]); // already there
    await undoMove(before, db);
    expect((await db.todos.toArray()).every((t) => t.category_id === a)).toBe(true);
  });

  it('is part of backups, and older backups without it still restore', async () => {
    const cat = await addCategory('Hemma', db);
    await saveTodo({ title: 'Diska', note: '', categoryId: cat, priority: 1, dueDay: null, dueTime: null }, undefined, db);
    const b = await makeBackup(db);
    expect(b.tables.todos).toHaveLength(1);
    const other = new HabitDB('todos-r-' + Math.random());
    try {
      const parsed = parseBackup(JSON.stringify(b));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) await restoreBackup(parsed.backup, other);
      expect(await other.todos.count()).toBe(1);
      expect(await other.todoCategories.count()).toBe(1);
      const old = { ...b, tables: { ...b.tables } } as Record<string, unknown> & typeof b;
      delete old.tables.todos;
      delete old.tables.todoCategories;
      const p2 = parseBackup(JSON.stringify(old));
      expect(p2.ok).toBe(true);
      if (p2.ok) await restoreBackup(p2.backup, other);
      expect(await other.todos.count()).toBe(0);
    } finally {
      await other.delete();
    }
  });
});

describe('to-do reminder texts', () => {
  it('says when it is', () => {
    expect(todoBody('14:00', 0)).toBe('Kl. 14:00.');
    expect(todoBody('14:00', 15)).toBe('Om 15 min, kl. 14:00.');
    expect(todoBody('14:00', 60)).toBe('Om 1 tim, kl. 14:00.');
    expect(todoBody('14:00', 1440)).toBe('I morgon kl. 14:00.');
  });
});

import { agenda, dayProgress, greeting, longestStreak } from '../lib/dashboard';

describe('start page figures', () => {
  const now = new Date(2027, 0, 10, 12, 0);
  const todo = (o: Partial<Todo>): Todo => ({ id: Math.random().toString(36), title: 'x', note: null, category_id: null, priority: 0, due_day: null, due_time: null,
    done_at: null, created_at: '2027-01-01T00:00:00Z', household_id: null, updated_at: '', deleted_at: null, ...o });
  it('sorts open to-dos into late, today, the next 7 days and undated', () => {
    const a = agenda([
      todo({ title: 'igår', due_day: '2027-01-09' }),
      todo({ title: 'imorse', due_day: '2027-01-10', due_time: '08:00' }),
      todo({ title: 'ikväll', due_day: '2027-01-10', due_time: '19:00' }),
      todo({ title: 'om en vecka', due_day: '2027-01-17' }),
      todo({ title: 'om åtta dagar', due_day: '2027-01-18' }),
      todo({ title: 'klar', due_day: '2027-01-10', done_at: 'x' }),
      todo({ title: 'deluppgift', due_day: '2027-01-10', parent_id: 'p' }),
      todo({ title: 'odaterad' }),
    ], now);
    expect(a.late.map((t) => t.title)).toEqual(['igår', 'imorse']);
    expect(a.today.map((t) => t.title)).toEqual(['ikväll']);
    expect(a.soon.map((t) => t.title)).toEqual(['om en vecka']);
    expect(a.undated).toBe(1);
    expect(a.open).toBe(6);
  });
  it('counts check-offs and greets by the time of day', () => {
    const r = { id: 'r', name: 'Läsa', days: [0, 1, 2, 3, 4, 5, 6], target: 2, pauses: [], created_at: '2026-01-01T00:00:00Z' } as unknown as Routine;
    const done = new Map([['r', new Set(['2027-01-10|0', '2027-01-09|0', '2027-01-09|1'])]]);
    expect(dayProgress([r], done, now)).toMatchObject({ done: 0, planned: 1, pct: 50 });
    expect(longestStreak([r], done, now)?.days).toBe(1);
    expect(greeting(new Date(2027, 0, 10, 7))).toBe('morning');
    expect(greeting(new Date(2027, 0, 10, 21))).toBe('evening');
  });
});

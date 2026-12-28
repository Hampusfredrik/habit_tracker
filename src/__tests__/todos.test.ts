import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB, type Todo, type TodoCategory } from '../db';
import { addCategory, clearDone, deleteCategory, deleteTodo, renameCategory, restoreTodo, restoreTodos, saveTodo, setTodoDone, undoDone } from '../data/todos';
import { doneTodos, filterByCategory, groupTodos, isLate, subtasksByParent } from '../lib/todos';
import { todoBody } from '../../supabase/functions/habit_push/messages';
import { makeBackup, parseBackup, restoreBackup } from '../data/backup';

const labels = {
  late: 'Försenade', today: 'Idag', tomorrow: 'Imorgon', later: 'Senare', noDate: 'Utan datum',
  priority: { 0: 'Ingen', 1: 'Låg', 2: 'Medel', 3: 'Hög' } as const, noCategory: 'Utan kategori',
};
let n = 0;
const t = (o: Partial<Todo>): Todo => ({
  id: `t${++n}`, title: 'x', note: null, category_id: null, priority: 0, due_day: null, due_time: null, done_at: null,
  created_at: `2026-12-01T00:00:${String(n).padStart(2, '0')}Z`, household_id: null, updated_at: '', deleted_at: null, ...o,
});
const c = (id: string, name: string, sort: number): TodoCategory => ({ id, name, sort, household_id: null, updated_at: '', deleted_at: null });
const now = new Date(2026, 11, 28, 12, 0); // Mon 28 Dec 12:00
const titles = (g: { items: Todo[] }) => g.items.map((x) => x.title);

describe('to-do order', () => {
  it('by date: late, today, tomorrow, later, without a date', () => {
    const list = [
      t({ title: 'utan', priority: 1 }), t({ title: 'utanHög', priority: 3 }),
      t({ title: 'igår', due_day: '2026-12-27' }), t({ title: 'idag10', due_day: '2026-12-28', due_time: '10:00' }),
      t({ title: 'idag15', due_day: '2026-12-28', due_time: '15:00' }), t({ title: 'idag', due_day: '2026-12-28' }),
      t({ title: 'imorgon', due_day: '2026-12-29' }), t({ title: 'nyår', due_day: '2027-01-01' }),
      t({ title: 'klar', due_day: '2026-12-27', done_at: '2026-12-27T10:00:00Z' }), t({ title: 'borta', deleted_at: 'x' }),
    ];
    const g = groupTodos(list, [], 'due', now, labels);
    expect(g.map((x) => x.key)).toEqual(['late', 'today', 'tomorrow', 'later', 'none']);
    expect(titles(g[0])).toEqual(['igår', 'idag10']); // 10:00 has passed at 12:00
    expect(g[0].late).toBe(true);
    expect(titles(g[1])).toEqual(['idag15', 'idag']); // a time before none
    expect(titles(g[3])).toEqual(['nyår']);
    expect(titles(g[4])).toEqual(['utanHög', 'utan']); // undated by priority
  });

  it('by priority, high first, each by date with undated last', () => {
    const list = [t({ title: 'låg', priority: 1 }), t({ title: 'hög sen', priority: 3 }), t({ title: 'hög snart', priority: 3, due_day: '2026-12-29' }), t({ title: 'ingen' })];
    const g = groupTodos(list, [], 'priority', now, labels);
    expect(g.map((x) => x.title)).toEqual(['Hög', 'Låg', 'Ingen']);
    expect(titles(g[0])).toEqual(['hög snart', 'hög sen']);
  });

  it('by category, in the categories\' order; a removed category counts as none', () => {
    const cats = [c('b', 'Jobb', 1), c('a', 'Hemma', 0), { ...c('z', 'Gammal', 2), deleted_at: 'x' }];
    const list = [t({ title: 'jobb', category_id: 'b' }), t({ title: 'hem', category_id: 'a' }), t({ title: 'gammal', category_id: 'z' }), t({ title: 'ingen' })];
    const g = groupTodos(list, cats, 'category', now, labels);
    expect(g.map((x) => x.title)).toEqual(['Hemma', 'Jobb', 'Utan kategori']);
    expect(titles(g[2])).toEqual(['gammal', 'ingen']);
  });

  it('newest first, in one list', () => {
    const list = [t({ title: 'först' }), t({ title: 'sen' })];
    const g = groupTodos(list, [], 'created', now, labels);
    expect(g).toHaveLength(1);
    expect(g[0].title).toBeNull();
    expect(titles(g[0])).toEqual(['sen', 'först']);
  });

  it('late, done and filtered', () => {
    expect(isLate(t({ due_day: '2026-12-28', due_time: '11:59' }), now)).toBe(true);
    expect(isLate(t({ due_day: '2026-12-28', due_time: '12:00' }), now)).toBe(false);
    expect(isLate(t({ due_day: '2026-12-28' }), now)).toBe(false);
    expect(isLate(t({ due_day: '2026-12-01', done_at: 'x' }), now)).toBe(false);
    const done = [t({ title: 'a', done_at: '2026-12-01T00:00:00Z' }), t({ title: 'b', done_at: '2026-12-02T00:00:00Z' }), t({ title: 'c' })];
    expect(doneTodos(done).map((x) => x.title)).toEqual(['b', 'a']);
    expect(filterByCategory([t({ category_id: 'a' }), t({})], 'a')).toHaveLength(1);
    expect(filterByCategory([t({ category_id: 'a' }), t({})], null)).toHaveLength(2);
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
    const g = groupTodos(await db.todos.toArray(), [], 'created', new Date(), labels);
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

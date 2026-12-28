// Att göra: reading and writing to-dos and their categories in Dexie. Every
// write marks the row dirty so the sync engine uploads it; deletes are soft.

import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useState } from 'react';
import { db, type HabitDB, type Priority, type Todo, type TodoCategory } from '../db';
import { TODO_SORTS, type TodoSort } from '../lib/todos';

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

/** Live list of to-dos that aren't deleted (done ones included). */
export function useTodos(): Todo[] | undefined {
  return useLiveQuery(async () => (await db.todos.toArray()).filter((t) => !t.deleted_at), []);
}

/** Live list of categories that aren't deleted, in their order. */
export function useTodoCategories(): TodoCategory[] | undefined {
  return useLiveQuery(async () => (await db.todoCategories.orderBy('sort').toArray()).filter((c) => !c.deleted_at), []);
}

export interface TodoDraft {
  title: string;
  note: string;
  categoryId: string | null;
  priority: Priority;
  dueDay: string | null;
  dueTime: string | null;
}

export const TITLE_MAX = 200;
export const NOTE_MAX = 2000;
export const CATEGORY_MAX = 40;

/** Create a to-do (editId undefined) or update one. Returns its id. */
export async function saveTodo(draft: TodoDraft, editId?: string, d: HabitDB = db): Promise<string> {
  const base = {
    title: draft.title.trim().slice(0, TITLE_MAX),
    note: draft.note.trim() ? draft.note.trim().slice(0, NOTE_MAX) : null,
    category_id: draft.categoryId,
    priority: draft.priority,
    due_day: draft.dueDay,
    due_time: draft.dueDay ? draft.dueTime : null,
    updated_at: nowIso(),
    dirty: 1 as const,
  };
  if (editId) {
    await d.todos.update(editId, base);
    return editId;
  }
  const id = newId();
  await d.todos.add({ ...base, id, household_id: null, deleted_at: null, done_at: null, created_at: nowIso() });
  return id;
}

/** Tick off a to-do, or open it again. */
export async function setTodoDone(id: string, done: boolean, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.todos.update(id, { done_at: done ? t : null, updated_at: t, dirty: 1 });
}

export async function deleteTodo(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.todos.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

export async function restoreTodo(id: string, d: HabitDB = db): Promise<void> {
  await d.todos.update(id, { deleted_at: null, updated_at: nowIso(), dirty: 1 });
}

/** Remove these done to-dos (Rensa klara: those shown). Returns the ids removed, for Ångra. */
export async function clearDone(shown: string[], d: HabitDB = db): Promise<string[]> {
  const t = nowIso();
  const want = new Set(shown);
  const ids = (await d.todos.filter((x) => want.has(x.id) && !x.deleted_at && !!x.done_at).primaryKeys()) as string[];
  await d.transaction('rw', d.todos, async () => {
    for (const id of ids) await d.todos.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
  });
  return ids;
}

export async function restoreTodos(ids: string[], d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todos, async () => {
    for (const id of ids) await d.todos.update(id, { deleted_at: null, updated_at: t, dirty: 1 });
  });
}

/** Add a category, or return the one with that name (case ignored). */
export async function addCategory(name: string, d: HabitDB = db): Promise<string> {
  const clean = name.trim().slice(0, CATEGORY_MAX);
  if (!clean) throw new Error('empty name');
  const all = await d.todoCategories.toArray();
  const same = all.find((c) => !c.deleted_at && c.name.toLocaleLowerCase('sv') === clean.toLocaleLowerCase('sv'));
  if (same) return same.id;
  const id = newId();
  const sort = Math.max(-1, ...all.map((c) => c.sort)) + 1;
  await d.todoCategories.add({ id, name: clean, sort, household_id: null, updated_at: nowIso(), deleted_at: null, dirty: 1 });
  return id;
}

export async function renameCategory(id: string, name: string, d: HabitDB = db): Promise<void> {
  const clean = name.trim().slice(0, CATEGORY_MAX);
  if (!clean) return;
  await d.todoCategories.update(id, { name: clean, updated_at: nowIso(), dirty: 1 });
}

/** Remove a category. Its to-dos stay, with no category. */
export async function deleteCategory(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todoCategories, d.todos, async () => {
    await d.todoCategories.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
    await d.todos.where('category_id').equals(id).modify({ category_id: null, updated_at: t, dirty: 1 });
  });
}

// The chosen order and category filter are a view choice on this phone (localStorage).
const SORT_KEY = 'todoSort';

export function useTodoSort(): [TodoSort, (s: TodoSort) => void] {
  const [sort, setSort] = useState<TodoSort>(() => {
    try {
      const v = localStorage.getItem(SORT_KEY);
      return TODO_SORTS.includes(v as TodoSort) ? (v as TodoSort) : 'due';
    } catch {
      return 'due';
    }
  });
  const set = useCallback((s: TodoSort) => {
    setSort(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {
      // Not remembered; still used now.
    }
  }, []);
  return [sort, set];
}

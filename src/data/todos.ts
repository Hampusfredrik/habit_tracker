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

export interface SubtaskDraft {
  id?: string;
  title: string;
}

export interface TodoDraft {
  /** The subtasks in order; leave out to keep them as they are. Empty titles are dropped. */
  subtasks?: SubtaskDraft[];
  title: string;
  note: string;
  categoryId: string | null;
  priority: Priority;
  dueDay: string | null;
  dueTime: string | null;
  /** Minutes before the time to remind (0 = at the time); null or left out = no reminder. */
  remindBefore?: number | null;
}

export const TITLE_MAX = 200;
export const NOTE_MAX = 2000;
export const CATEGORY_MAX = 40;

/** The phone's time zone, which the day and time are in. */
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** A reminder only with a day and a time. */
function remindFields(draft: TodoDraft): { remind_before: number | null; remind_tz: string | null } {
  const on = !!draft.dueDay && !!draft.dueTime && draft.remindBefore != null;
  return on ? { remind_before: draft.remindBefore!, remind_tz: zone() } : { remind_before: null, remind_tz: null };
}

/** Create a to-do (editId undefined) or update one. Returns its id. */
export async function saveTodo(draft: TodoDraft, editId?: string, d: HabitDB = db): Promise<string> {
  const base = {
    title: draft.title.trim().slice(0, TITLE_MAX),
    note: draft.note.trim() ? draft.note.trim().slice(0, NOTE_MAX) : null,
    category_id: draft.categoryId,
    priority: draft.priority,
    due_day: draft.dueDay,
    due_time: draft.dueDay ? draft.dueTime : null,
    ...remindFields(draft),
    updated_at: nowIso(),
    dirty: 1 as const,
  };
  return d.transaction('rw', d.todos, async () => {
    let id = editId;
    if (id) await d.todos.update(id, base);
    else {
      id = newId();
      await d.todos.add({ ...base, id, household_id: null, deleted_at: null, done_at: null, created_at: nowIso(), parent_id: null });
    }
    if (draft.subtasks) await saveSubtasks(d, id, draft.subtasks, draft.categoryId);
    // Subtasks carry their to-do's category, so they are shared along with it.
    for (const s of await liveSubtasks(d, id)) {
      if ((s.category_id ?? null) !== draft.categoryId) await d.todos.update(s.id, { category_id: draft.categoryId, updated_at: nowIso(), dirty: 1 });
    }
    return id;
  });
}

/** Make a to-do's subtasks match the list: rename, add, and remove (soft) the ones left out. */
async function saveSubtasks(d: HabitDB, parentId: string, drafts: SubtaskDraft[], categoryId: string | null): Promise<void> {
  const t = nowIso();
  const base = Date.now();
  const existing = (await d.todos.where('parent_id').equals(parentId).toArray()).filter((s) => !s.deleted_at);
  const keep = drafts.map((s) => ({ ...s, title: s.title.trim().slice(0, TITLE_MAX) })).filter((s) => s.title);
  const kept = new Set(keep.map((s) => s.id).filter(Boolean));
  for (const s of existing) if (!kept.has(s.id)) await d.todos.update(s.id, { deleted_at: t, updated_at: t, dirty: 1 });
  for (const [i, s] of keep.entries()) {
    // created_at keeps their order.
    const created_at = new Date(base + i).toISOString();
    const old = s.id ? existing.find((x) => x.id === s.id) : undefined;
    if (old) {
      if (old.title !== s.title || old.created_at !== created_at) await d.todos.update(old.id, { title: s.title, created_at, updated_at: t, dirty: 1 });
    } else {
      await d.todos.add({
        id: newId(), parent_id: parentId, title: s.title, note: null, category_id: categoryId, priority: 0, due_day: null, due_time: null,
        done_at: null, created_at, household_id: null, updated_at: t, deleted_at: null, dirty: 1,
      });
    }
  }
}

const liveSubtasks = async (d: HabitDB, parentId: string) =>
  (await d.todos.where('parent_id').equals(parentId).toArray()).filter((s) => !s.deleted_at);

/**
 * Tick off a to-do, or open it again. Returns the ids that changed, for Ångra.
 * - A to-do with subtasks: ticking it ticks the open subtasks too.
 * - A subtask: ticking the last one ticks its to-do; opening one opens the to-do again.
 */
export async function setTodoDone(id: string, done: boolean, d: HabitDB = db): Promise<{ changed: string[]; parentDone: boolean }> {
  const t = nowIso();
  const changed: string[] = [];
  let parentDone = false;
  await d.transaction('rw', d.todos, async () => {
    const todo = await d.todos.get(id);
    if (!todo) return;
    const set = async (x: string, on: boolean) => {
      await d.todos.update(x, { done_at: on ? t : null, updated_at: t, dirty: 1 });
      changed.push(x);
    };
    await set(id, done);
    if (!todo.parent_id) {
      if (done) for (const s of await liveSubtasks(d, id)) if (!s.done_at) await set(s.id, true);
      return;
    }
    const parent = await d.todos.get(todo.parent_id);
    if (!parent || parent.deleted_at) return;
    const siblings = await liveSubtasks(d, parent.id);
    if (done && !parent.done_at && siblings.every((s) => s.id === id || !!s.done_at)) {
      await set(parent.id, true);
      parentDone = true;
    }
    if (!done && parent.done_at) await set(parent.id, false);
  });
  return { changed, parentDone };
}

/** Ångra after ticking: open these again. */
export async function undoDone(ids: string[], d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todos, async () => {
    for (const id of ids) await d.todos.update(id, { done_at: null, updated_at: t, dirty: 1 });
  });
}

/** Remove a to-do and its subtasks. */
export async function deleteTodo(id: string, d: HabitDB = db): Promise<void> {
  await clearIds(d, [id]);
}

/** Bring back a removed to-do with the subtasks removed with it. */
export async function restoreTodo(id: string, d: HabitDB = db): Promise<void> {
  const todo = await d.todos.get(id);
  if (!todo?.deleted_at) return;
  const subs = (await d.todos.where('parent_id').equals(id).toArray()).filter((s) => s.deleted_at === todo.deleted_at).map((s) => s.id);
  await restoreTodos([id, ...subs], d);
}

/** Soft-delete these and their subtasks; returns every id removed. */
async function clearIds(d: HabitDB, ids: string[]): Promise<string[]> {
  const t = nowIso();
  const out: string[] = [];
  await d.transaction('rw', d.todos, async () => {
    for (const id of ids) {
      for (const x of [id, ...(await liveSubtasks(d, id)).map((s) => s.id)]) {
        await d.todos.update(x, { deleted_at: t, updated_at: t, dirty: 1 });
        out.push(x);
      }
    }
  });
  return out;
}

/** Remove these done to-dos (Rensa klara: those shown). Returns the ids removed, for Ångra. */
export async function clearDone(shown: string[], d: HabitDB = db): Promise<string[]> {
  const want = new Set(shown);
  const ids = (await d.todos.filter((x) => want.has(x.id) && !x.deleted_at && !!x.done_at).primaryKeys()) as string[];
  return clearIds(d, ids);
}

export async function restoreTodos(ids: string[], d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todos, async () => {
    for (const id of ids) await d.todos.update(id, { deleted_at: null, updated_at: t, dirty: 1 });
  });
}

/** Add a category, or return the one with that name (case ignored). */
/**
 * Add a category, or a subcategory under parentId, or return the one with that
 * name in the same place (case ignored). A subcategory goes in its parent's list
 * (household), and a subcategory can't have its own: one level.
 */
export async function addCategory(name: string, d: HabitDB = db, parentId: string | null = null): Promise<string> {
  const clean = name.trim().slice(0, CATEGORY_MAX);
  if (!clean) throw new Error('empty name');
  const all = await d.todoCategories.toArray();
  const parent = parentId ? all.find((c) => c.id === parentId && !c.deleted_at) : undefined;
  const under = parent ? (parent.parent_id ?? parent.id) : null;
  const siblings = all.filter((c) => !c.deleted_at && (c.parent_id ?? null) === under);
  const same = siblings.find((c) => c.name.toLocaleLowerCase('sv') === clean.toLocaleLowerCase('sv'));
  if (same) return same.id;
  const id = newId();
  const sort = Math.max(-1, ...siblings.map((c) => c.sort)) + 1;
  const household = under ? (all.find((c) => c.id === under)?.household_id ?? null) : null;
  await d.todoCategories.add({ id, name: clean, sort, parent_id: under, household_id: household, updated_at: nowIso(), deleted_at: null, dirty: 1 });
  return id;
}

export async function renameCategory(id: string, name: string, d: HabitDB = db): Promise<void> {
  const clean = name.trim().slice(0, CATEGORY_MAX);
  if (!clean) return;
  await d.todoCategories.update(id, { name: clean, updated_at: nowIso(), dirty: 1 });
}

/** Remove a category and its subcategories. Their to-dos stay, with no category. */
export async function deleteCategory(id: string, d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todoCategories, d.todos, async () => {
    const subs = (await d.todoCategories.filter((c) => c.parent_id === id && !c.deleted_at).primaryKeys()) as string[];
    for (const c of [id, ...subs]) {
      await d.todoCategories.update(c, { deleted_at: t, updated_at: t, dirty: 1 });
      await d.todos.where('category_id').equals(c).modify({ category_id: null, updated_at: t, dirty: 1 });
    }
  });
}

/**
 * Put a category before another one at the same level (or last when beforeId is null),
 * and number that level's order again. Returns false if nothing moved.
 */
export async function moveCategory(id: string, beforeId: string | null, d: HabitDB = db): Promise<boolean> {
  if (id === beforeId) return false;
  const t = nowIso();
  return d.transaction('rw', d.todoCategories, async () => {
    const all = (await d.todoCategories.toArray()).filter((c) => !c.deleted_at);
    const me = all.find((c) => c.id === id);
    if (!me) return false;
    const level = (c: TodoCategory) => c.parent_id ?? null;
    const siblings = all
      .filter((c) => level(c) === level(me) && c.household_id === me.household_id)
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'sv'));
    const rest = siblings.filter((c) => c.id !== id);
    const at = beforeId ? rest.findIndex((c) => c.id === beforeId) : rest.length;
    if (at < 0) return false;
    rest.splice(at, 0, me);
    if (rest.every((c, i) => c.id === siblings[i].id)) return false;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i].sort !== i) await d.todoCategories.update(rest[i].id, { sort: i, updated_at: t, dirty: 1 });
    }
    return true;
  });
}

/** Move a to-do, with its subtasks, to another category (null: none). Returns what to undo it with. */
export async function moveTodo(id: string, categoryId: string | null, d: HabitDB = db): Promise<[string, string | null][]> {
  const t = nowIso();
  return d.transaction('rw', d.todos, async () => {
    const todo = await d.todos.get(id);
    if (!todo || (todo.category_id ?? null) === categoryId) return [];
    const rows = [todo, ...(await liveSubtasks(d, id))];
    const before: [string, string | null][] = rows.map((r) => [r.id, r.category_id ?? null]);
    for (const r of rows) await d.todos.update(r.id, { category_id: categoryId, updated_at: t, dirty: 1 });
    return before;
  });
}

/** Put to-dos back in the categories they had. */
export async function undoMove(before: [string, string | null][], d: HabitDB = db): Promise<void> {
  const t = nowIso();
  await d.transaction('rw', d.todos, async () => {
    for (const [id, c] of before) await d.todos.update(id, { category_id: c, updated_at: t, dirty: 1 });
  });
}

/** Older subtasks were saved without their to-do's category: give it to them (once, on start). */
export async function fixSubtaskCategories(d: HabitDB = db): Promise<number> {
  let n = 0;
  await d.transaction('rw', d.todos, async () => {
    const all = await d.todos.toArray();
    const byId = new Map(all.map((t) => [t.id, t]));
    for (const s of all) {
      if (!s.parent_id || s.deleted_at) continue;
      const parent = byId.get(s.parent_id);
      // Only rows in the parent's own household can follow it (the household can't change).
      if (!parent || parent.household_id !== s.household_id) continue;
      if ((s.category_id ?? null) !== (parent.category_id ?? null)) {
        await d.todos.update(s.id, { category_id: parent.category_id ?? null, updated_at: nowIso(), dirty: 1 });
        n++;
      }
    }
  });
  return n;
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

// Which category lists are closed, on this phone (localStorage). Open by default.
const COLLAPSED_KEY = 'todoCollapsed';

export function useTodoCollapsed(): [Set<string>, (key: string) => void] {
  const [closed, setClosed] = useState<Set<string>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
      return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback((key: string) => {
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Not remembered; still used now.
      }
      return next;
    });
  }, []);
  return [closed, toggle];
}

const VIEW_KEY = 'todoView';

/** On a computer: the list shown ('today', 'upcoming', 'all', 'none' or a category's id). */
export function useTodoView(): [string, (v: string) => void] {
  const [view, setView] = useState<string>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) || 'all';
    } catch {
      return 'all';
    }
  });
  const set = useCallback((v: string) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Not remembered; still used now.
    }
  }, []);
  return [view, set];
}

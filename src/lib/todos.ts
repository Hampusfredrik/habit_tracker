// Att göra: ordering and grouping of the to-do list. Pure, so it is tested
// without a database. Days are YYYY-MM-DD strings, which compare in order.

import type { Todo, TodoCategory } from '../db';
import { dayKey } from './dates';

export type TodoSort = 'due' | 'priority' | 'created';
export const TODO_SORTS: TodoSort[] = ['due', 'priority', 'created'];

/** One category's list (or the to-dos without one). */
export interface TodoList {
  /** The category's id, or 'none'. */
  key: string;
  category: TodoCategory | null;
  items: Todo[];
}

/** When it is due, for comparing: undated sort after everything dated. */
const dueKey = (t: Todo) => (t.due_day ? `${t.due_day} ${t.due_time ?? '99:99'}` : '9999-99-99');
const byDue = (a: Todo, b: Todo) => dueKey(a).localeCompare(dueKey(b));
const byPriority = (a: Todo, b: Todo) => b.priority - a.priority;
const byNewest = (a: Todo, b: Todo) => b.created_at.localeCompare(a.created_at);
const byOldest = (a: Todo, b: Todo) => a.created_at.localeCompare(b.created_at);

function chain(...cmp: ((a: Todo, b: Todo) => number)[]) {
  return (a: Todo, b: Todo) => {
    for (const c of cmp) {
      const n = c(a, b);
      if (n) return n;
    }
    return a.id.localeCompare(b.id);
  };
}

/** Is it past its day (or its time today)? */
export function isLate(t: Todo, now: Date): boolean {
  if (!t.due_day || t.done_at) return false;
  const today = dayKey(now);
  if (t.due_day < today) return true;
  if (t.due_day > today || !t.due_time) return false;
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return t.due_time < hm;
}

/**
 * The order within a list.
 * - due: soonest first (overdue at the top), undated last; then priority.
 * - priority: highest first; then soonest.
 * - created: newest first.
 */
export function sortTodos(todos: Todo[], sort: TodoSort): Todo[] {
  const cmp = sort === 'due' ? chain(byDue, byPriority, byOldest) : sort === 'priority' ? chain(byPriority, byDue, byOldest) : chain(byNewest);
  return [...todos].sort(cmp);
}

/**
 * The open to-dos (not done, not deleted, not subtasks), one list per category
 * in the categories' order, empty ones included, then those with no category
 * (or one that was removed) if there are any.
 */
export function todoLists(todos: Todo[], categories: TodoCategory[], sort: TodoSort): TodoList[] {
  const open = todos.filter((t) => !t.deleted_at && !t.done_at && !t.parent_id);
  const live = categories.filter((c) => !c.deleted_at).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'sv'));
  const known = new Set(live.map((c) => c.id));
  const out: TodoList[] = live.map((c) => ({ key: c.id, category: c, items: sortTodos(open.filter((t) => t.category_id === c.id), sort) }));
  const none = open.filter((t) => !t.category_id || !known.has(t.category_id));
  if (none.length || !live.length) out.push({ key: 'none', category: null, items: sortTodos(none, sort) });
  return out;
}

/** Done to-dos, most recently done first. */
export function doneTodos(todos: Todo[]): Todo[] {
  return todos.filter((t) => !t.deleted_at && !!t.done_at && !t.parent_id).sort((a, b) => b.done_at!.localeCompare(a.done_at!));
}

/** Each to-do's subtasks that aren't removed, in order. */
export function subtasksByParent(todos: Todo[]): Map<string, Todo[]> {
  const out = new Map<string, Todo[]>();
  for (const t of todos) {
    if (!t.parent_id || t.deleted_at) continue;
    const list = out.get(t.parent_id) ?? [];
    list.push(t);
    out.set(t.parent_id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return out;
}

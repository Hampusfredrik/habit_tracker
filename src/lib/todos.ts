// Att göra: ordering and grouping of the to-do list. Pure, so it is tested
// without a database. Days are YYYY-MM-DD strings, which compare in order.

import type { Todo, TodoCategory } from '../db';
import { dayKey } from './dates';

export type TodoSort = 'due' | 'priority' | 'created';
export const TODO_SORTS: TodoSort[] = ['due', 'priority', 'created'];

/** One category's list (or the to-dos without one), with its subcategories' lists. */
export interface TodoList {
  /** The category's id, or 'none'. */
  key: string;
  category: TodoCategory | null;
  /** The to-dos directly in this category. */
  items: Todo[];
  /** Subcategories, in order (empty for a subcategory). */
  children: TodoList[];
  /** Open to-dos here and in the subcategories. */
  total: number;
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
 * in the categories' order, empty ones included, each with its subcategories'
 * lists; then those with no category (or one that was removed) if there are any.
 * A subcategory whose category is gone is shown as a category of its own.
 */
export function todoLists(todos: Todo[], categories: TodoCategory[], sort: TodoSort, foreign: (c: TodoCategory) => boolean = () => false): TodoList[] {
  const open = todos.filter((t) => !t.deleted_at && !t.done_at && !t.parent_id);
  // Your own lists in your order, then those shared with you in their owner's.
  const order = (a: TodoCategory, b: TodoCategory) =>
    Number(foreign(a)) - Number(foreign(b)) || (a.household_id ?? '').localeCompare(b.household_id ?? '') * Number(foreign(a)) ||
    a.sort - b.sort || a.name.localeCompare(b.name, 'sv');
  const live = categories.filter((c) => !c.deleted_at);
  const ids = new Set(live.map((c) => c.id));
  const isTop = (c: TodoCategory) => !c.parent_id || !ids.has(c.parent_id);
  const list = (c: TodoCategory, children: TodoList[]): TodoList => {
    const items = sortTodos(open.filter((t) => t.category_id === c.id), sort);
    return { key: c.id, category: c, items, children, total: items.length + children.reduce((n, x) => n + x.total, 0) };
  };
  const out = live.filter(isTop).sort(order).map((c) => list(c, live.filter((x) => x.parent_id === c.id).sort(order).map((x) => list(x, []))));
  const none = open.filter((t) => !t.category_id || !ids.has(t.category_id));
  if (none.length || !live.length) out.push({ key: 'none', category: null, items: sortTodos(none, sort), children: [], total: none.length });
  return out;
}

/** "Föreningen › Årsmöte" for a subcategory, the name for a category. */
export function categoryPath(c: TodoCategory, categories: TodoCategory[]): string {
  const parent = c.parent_id ? categories.find((x) => x.id === c.parent_id && !x.deleted_at) : undefined;
  return parent ? `${parent.name} › ${c.name}` : c.name;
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

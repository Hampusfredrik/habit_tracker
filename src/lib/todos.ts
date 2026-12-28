// Att göra: ordering and grouping of the to-do list. Pure, so it is tested
// without a database. Days are YYYY-MM-DD strings, which compare in order.

import type { Todo, TodoCategory } from '../db';
import { addDays, dayKey } from './dates';

export type TodoSort = 'due' | 'priority' | 'category' | 'created';
export const TODO_SORTS: TodoSort[] = ['due', 'priority', 'category', 'created'];

export interface TodoGroup {
  /** Stable key for React and tests: a day bucket, a priority, a category id, or 'all'. */
  key: string;
  /** Heading; null for a list with one group and no heading. */
  title: string | null;
  items: Todo[];
  /** Overdue items: shown with a warning colour. */
  late?: boolean;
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

export interface GroupLabels {
  late: string;
  today: string;
  tomorrow: string;
  later: string;
  noDate: string;
  priority: Record<0 | 1 | 2 | 3, string>;
  noCategory: string;
}

/**
 * The open to-dos (not done, not deleted) in groups for the chosen order.
 * - due: Försenade, Idag, Imorgon, Senare, Utan datum; each by time, then priority.
 * - priority: Hög, Medel, Låg, Ingen; each by when it is due.
 * - category: in the categories' order, then those with none; each by due, then priority.
 * - created: one list, newest first.
 */
export function groupTodos(todos: Todo[], categories: TodoCategory[], sort: TodoSort, now: Date, labels: GroupLabels): TodoGroup[] {
  const open = todos.filter((t) => !t.deleted_at && !t.done_at && !t.parent_id);
  const out: TodoGroup[] = [];
  const push = (g: TodoGroup) => {
    if (g.items.length) out.push(g);
  };

  if (sort === 'created') {
    push({ key: 'all', title: null, items: [...open].sort(chain(byNewest)) });
    return out;
  }

  if (sort === 'due') {
    const today = dayKey(now);
    const tomorrow = dayKey(addDays(now, 1));
    const cmp = chain(byDue, byPriority, byOldest);
    const late = open.filter((t) => isLate(t, now));
    const lateIds = new Set(late.map((t) => t.id));
    const rest = open.filter((t) => !lateIds.has(t.id));
    push({ key: 'late', title: labels.late, items: late.sort(cmp), late: true });
    push({ key: 'today', title: labels.today, items: rest.filter((t) => t.due_day === today).sort(cmp) });
    push({ key: 'tomorrow', title: labels.tomorrow, items: rest.filter((t) => t.due_day === tomorrow).sort(cmp) });
    push({ key: 'later', title: labels.later, items: rest.filter((t) => !!t.due_day && t.due_day > tomorrow).sort(cmp) });
    push({ key: 'none', title: labels.noDate, items: rest.filter((t) => !t.due_day).sort(chain(byPriority, byOldest)) });
    return out;
  }

  if (sort === 'priority') {
    const cmp = chain(byDue, byOldest);
    for (const p of [3, 2, 1, 0] as const) {
      push({ key: `p${p}`, title: labels.priority[p], items: open.filter((t) => t.priority === p).sort(cmp) });
    }
    return out;
  }

  // category
  const cmp = chain(byDue, byPriority, byOldest);
  const live = categories.filter((c) => !c.deleted_at).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'sv'));
  const known = new Set(live.map((c) => c.id));
  for (const c of live) push({ key: c.id, title: c.name, items: open.filter((t) => t.category_id === c.id).sort(cmp) });
  push({ key: 'none', title: labels.noCategory, items: open.filter((t) => !t.category_id || !known.has(t.category_id)).sort(cmp) });
  return out;
}

/** Done to-dos, most recently done first. */
export function doneTodos(todos: Todo[]): Todo[] {
  return todos.filter((t) => !t.deleted_at && !!t.done_at && !t.parent_id).sort((a, b) => b.done_at!.localeCompare(a.done_at!));
}

/** Only those in a category (null = all). An id that no longer exists shows those with none. */
export function filterByCategory(todos: Todo[], categoryId: string | null): Todo[] {
  return categoryId === null ? todos : todos.filter((t) => t.category_id === categoryId);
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

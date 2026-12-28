import { useState } from 'react';
import type { Todo, TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, dayKey, formatShortDate, formatWeekday, addDays } from '../lib/dates';
import { parseDay } from '../lib/routines';
import { doneTodos, filterByCategory, groupTodos, isLate, TODO_SORTS } from '../lib/todos';
import { clearDone, restoreTodos, setTodoDone, useTodoSort } from '../data/todos';
import { showToast } from '../lib/toast';
import { CheckIcon, ChevronDownIcon, ClockIcon, PlusIcon } from './Icons';

interface Props {
  todos: Todo[];
  categories: TodoCategory[];
  now: Date;
  onAdd: () => void;
  onEdit: (t: Todo) => void;
  onManage: () => void;
}

/** "Idag 14:00", "Imorgon", "fre 2 jan", "2 jan 2027" (another year). */
export function dueLabel(t: Todo, now: Date): string | null {
  if (!t.due_day) return null;
  const today = dayKey(now);
  const d = parseDay(t.due_day);
  let day: string;
  if (t.due_day === today) day = sv.todo.today;
  else if (t.due_day === dayKey(addDays(now, 1))) day = sv.todo.tomorrow;
  else if (t.due_day === dayKey(addDays(now, -1))) day = sv.header.yesterday;
  else {
    const short = `${formatWeekday(d).slice(0, 3)} ${formatShortDate(d)}`;
    day = d.getFullYear() === now.getFullYear() ? short : `${formatShortDate(d)} ${d.getFullYear()}`;
  }
  return t.due_time ? `${capitalize(day)} ${t.due_time}` : capitalize(day);
}

export function TodoView(p: Props) {
  const [sort, setSort] = useTodoSort();
  const [filter, setFilter] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  // A category that was removed (here or on another phone) falls back to all.
  const cat = filter && p.categories.some((c) => c.id === filter) ? filter : null;
  const visible = filterByCategory(p.todos, cat);
  const groups = groupTodos(visible, p.categories, sort, p.now, {
    late: sv.todo.late, today: sv.todo.today, tomorrow: sv.todo.tomorrow, later: sv.todo.later, noDate: sv.todo.noDate,
    priority: sv.todo.priorityHeads, noCategory: sv.todo.noCategory,
  });
  const done = doneTodos(visible);
  const catName = new Map(p.categories.map((c) => [c.id, c.name]));
  const openCount = groups.reduce((a, g) => a + g.items.length, 0);

  const toggle = async (t: Todo) => {
    const on = !t.done_at;
    await setTodoDone(t.id, on);
    if (on) showToast(sv.todo.doneToast(t.title), { label: sv.undo.undo, run: () => setTodoDone(t.id, false) });
  };

  const row = (t: Todo, late = false) => {
    const due = dueLabel(t, p.now);
    const isDone = !!t.done_at;
    const lateNow = late || isLate(t, p.now);
    const category = t.category_id ? catName.get(t.category_id) : undefined;
    return (
      <div key={t.id} className={'card row-card todo-row' + (isDone ? ' is-done' : '')}>
        <div className="row-main">
          <button type="button" className={'check-btn' + (isDone ? ' finished' : '')} aria-label={isDone ? sv.todo.ariaUndo(t.title) : sv.todo.ariaDone(t.title)}
            onClick={() => void toggle(t)}>
            <span className={'box round' + (isDone ? ' on' : '')}>{isDone && <CheckIcon size={16} color="var(--on-accent)" />}</span>
          </button>
          <button type="button" className={'row-open' + (isDone ? ' finished' : '')} aria-label={sv.todo.ariaEdit(t.title)} onClick={() => p.onEdit(t)}>
            <span className="row-text">
              <span className={'row-name todo-title' + (isDone ? ' struck' : '')}>{t.title}</span>
              {(due || category || t.note) && !isDone && (
                <span className="row-sub">
                  {due && <span className={'row-time' + (lateNow ? ' late' : '')}>{t.due_time && <ClockIcon />}{due}</span>}
                  {due && category && <span aria-hidden="true">·</span>}
                  {category && <span className="todo-cat">{category}</span>}
                  {t.note && <span className="todo-note">{t.note}</span>}
                </span>
              )}
            </span>
            {t.priority > 0 && !isDone && (
              <span className={`prio p${t.priority}`} role="img" aria-label={sv.todo.priorityAria(sv.todo.priorities[t.priority])} title={sv.todo.priorities[t.priority]}>
                {'!'.repeat(t.priority)}
              </span>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="hdr">
        <div className="hdr-text">
          <h1 className="h1">{sv.todo.title}</h1>
        </div>
        <div className="hdr-actions">
          <button type="button" className="btn-add" aria-label={sv.todo.add} onClick={p.onAdd}>
            <PlusIcon />
          </button>
        </div>
      </div>

      {p.todos.length > 0 && (
        <>
          <div className="todo-tools">
            <span id="todo-sort" className="label">{sv.todo.sortLabel}</span>
            <div className="seg four" role="group" aria-labelledby="todo-sort">
              {TODO_SORTS.map((s) => (
                <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}>{sv.todo.sorts[s]}</button>
              ))}
            </div>
            {p.categories.length > 0 && (
              <div className="todo-filter" role="group" aria-label={sv.todo.filterAria}>
                <button type="button" className="chip" aria-pressed={cat === null} onClick={() => setFilter(null)}>{sv.todo.all}</button>
                {p.categories.map((c) => (
                  <button key={c.id} type="button" className="chip" aria-pressed={cat === c.id} onClick={() => setFilter(c.id)}>{c.name}</button>
                ))}
                <button type="button" className="link-btn strong todo-manage" onClick={p.onManage}>{sv.todo.manage}</button>
              </div>
            )}
          </div>

          {openCount === 0 && <p className="hint todo-alldone">{sv.todo.allDone}</p>}
          {groups.map((g) => (
            <div key={g.key} className="section">
              {g.title && <h2 className={'h2' + (g.late ? ' late' : '')}>{g.title}<span className="count-badge inline">{g.items.length}</span></h2>}
              <div className="stack-tight">{g.items.map((t) => row(t, g.late))}</div>
            </div>
          ))}

          {done.length > 0 && (
            <div className="section">
              <button type="button" className="disclosure" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                <span className="disclosure-title">
                  {sv.todo.doneSection}
                  <span className="count-badge">{done.length}</span>
                </span>
                <span className="disclosure-action">
                  {showDone ? sv.routines.hide : sv.routines.show}
                  <ChevronDownIcon rotate={showDone ? 180 : 0} />
                </span>
              </button>
              {showDone && (
                <>
                  <div className="stack-tight">{done.map((t) => row(t))}</div>
                  <button type="button" className="text-btn danger" onClick={async () => {
                    const ids = await clearDone(done.map((t) => t.id));
                    showToast(sv.todo.cleared(ids.length), { label: sv.undo.undo, run: () => restoreTodos(ids) });
                  }}>
                    {sv.todo.clearDone}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

import { useState } from 'react';
import type { Todo, TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, dayKey, formatShortDate, formatWeekday, addDays } from '../lib/dates';
import { parseDay } from '../lib/routines';
import { doneTodos, isLate, subtasksByParent, todoLists, TODO_SORTS, type TodoSort } from '../lib/todos';
import { clearDone, restoreTodos, setTodoDone, undoDone, useTodoCollapsed, useTodoSort } from '../data/todos';
import { showToast } from '../lib/toast';
import { BellIcon, CheckIcon, ChevronDownIcon, ClockIcon, PlusIcon } from './Icons';

interface Props {
  todos: Todo[];
  categories: TodoCategory[];
  now: Date;
  /** Add a to-do, in this category if one is given. */
  onAdd: (categoryId?: string | null) => void;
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
  const [closed, toggleList] = useTodoCollapsed();
  const [showDone, setShowDone] = useState(false);
  const lists = todoLists(p.todos, p.categories, sort);
  const done = doneTodos(p.todos);
  const catName = new Map(p.categories.map((c) => [c.id, c.name]));
  const openCount = lists.reduce((a, g) => a + g.items.length, 0);
  // With no categories there is one list without a heading.
  const headed = p.categories.length > 0;

  const subs = subtasksByParent(p.todos);
  const toggle = async (t: Todo) => {
    const on = !t.done_at;
    const res = await setTodoDone(t.id, on);
    if (!on) return;
    // Ticking the last subtask ticks its to-do: say so, and let Ångra open both.
    const parent = t.parent_id ? p.todos.find((x) => x.id === t.parent_id) : undefined;
    const msg = res.parentDone && parent ? sv.todo.doneToast(parent.title) : t.parent_id ? null : sv.todo.doneToast(t.title);
    if (msg) showToast(msg, { label: sv.undo.undo, run: () => undoDone(res.changed) });
  };

  const row = (t: Todo, showCategory = false) => {
    const due = dueLabel(t, p.now);
    const isDone = !!t.done_at;
    const lateNow = isLate(t, p.now);
    const category = showCategory && t.category_id ? catName.get(t.category_id) : undefined;
    const children = subs.get(t.id) ?? [];
    const doneKids = children.filter((s) => !!s.done_at).length;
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
              {(due || category || t.note || children.length > 0) && !isDone && (
                <span className="row-sub">
                  {children.length > 0 && <span className="todo-count">{sv.todo.subCount(doneKids, children.length)}</span>}
                  {children.length > 0 && (due || category) && <span aria-hidden="true">·</span>}
                  {due && (
                    <span className={'row-time' + (lateNow ? ' late' : '')}>
                      {t.due_time && (t.remind_before != null ? <span className="todo-bell" role="img" aria-label={sv.todo.remindAria}><BellIcon /></span> : <ClockIcon />)}
                      {due}
                    </span>
                  )}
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
        {children.length > 0 && !isDone && (
          <div className="steps" role="group" aria-label={sv.todo.ariaSubtasks(t.title)}>
            {children.map((s) => {
              const on = !!s.done_at;
              return (
                <button key={s.id} type="button" className="step" aria-pressed={on}
                  aria-label={on ? sv.todo.ariaUndo(s.title) : sv.todo.ariaDone(s.title)} onClick={() => void toggle(s)}>
                  <span className={'box small round' + (on ? ' on' : '')}>{on && <CheckIcon size={14} color="var(--on-accent)" />}</span>
                  <span className={'step-name' + (on ? ' struck' : '')}>{s.title}</span>
                </button>
              );
            })}
          </div>
        )}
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
          <button type="button" className="btn-add" aria-label={sv.todo.add} onClick={() => p.onAdd()}>
            <PlusIcon />
          </button>
        </div>
      </div>

      {p.todos.length > 0 && (
        <>
          <div className="todo-tools">
            <label className="todo-sort">
              <span className="todo-sort-label">{sv.todo.sortLabel}</span>
              <span className="todo-sort-pick">
                <select value={sort} onChange={(e) => setSort(e.target.value as TodoSort)}>
                  {TODO_SORTS.map((s) => <option key={s} value={s}>{sv.todo.sorts[s]}</option>)}
                </select>
                <ChevronDownIcon />
              </span>
            </label>
            <button type="button" className="link-btn strong todo-manage" onClick={p.onManage}>{sv.todo.manage}</button>
          </div>

          {openCount === 0 && <p className="hint todo-alldone">{sv.todo.allDone}</p>}
          {lists.map((g) => {
            if (!headed) return <div key={g.key} className="stack-tight">{g.items.map((t) => row(t))}</div>;
            const name = g.category?.name ?? sv.todo.noCategory;
            const open = !closed.has(g.key);
            const late = g.items.filter((t) => isLate(t, p.now)).length;
            return (
              <div key={g.key} className="todo-list">
                <div className="todo-list-head">
                  <button type="button" className="todo-list-toggle" aria-expanded={open} onClick={() => toggleList(g.key)}>
                    <ChevronDownIcon rotate={open ? 0 : -90} />
                    <span className="todo-list-name">{name}</span>
                    <span className="count-badge">{g.items.length}</span>
                    {late > 0 && <span className="todo-list-late">{sv.todo.lateCount(late)}</span>}
                  </button>
                  <button type="button" className="icon-btn todo-list-add" aria-label={sv.todo.addIn(name)} onClick={() => p.onAdd(g.category?.id ?? null)}>
                    <PlusIcon />
                  </button>
                </div>
                {open && (g.items.length ? (
                  <div className="stack-tight">{g.items.map((t) => row(t))}</div>
                ) : (
                  <p className="hint todo-list-empty">{sv.todo.listEmpty}</p>
                ))}
              </div>
            );
          })}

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
                  <div className="stack-tight">{done.map((t) => row(t, true))}</div>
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

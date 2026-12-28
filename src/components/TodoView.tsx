import { useState, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { beforeOrAfter, startDrag } from '../lib/drag';
import { isWide } from '../lib/nav';
import type { Todo, TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, dayKey, formatShortDate, formatWeekday, addDays } from '../lib/dates';
import { parseDay } from '../lib/routines';
import { doneTodos, isLate, subtasksByParent, todoLists, TODO_SORTS, type TodoList, type TodoSort } from '../lib/todos';
import { addCategory, CATEGORY_MAX, moveCategory, moveTodo, undoMove, clearDone, restoreTodos, setTodoDone, undoDone, useTodoCollapsed, useTodoSort } from '../data/todos';
import { useSharedPeople } from '../sync/controller';
import { isSharedIn, useAccount } from '../data/account';
import { showToast } from '../lib/toast';
import { BellIcon, CheckIcon, ChevronDownIcon, ClockIcon, GripIcon, PlusIcon, SharedIcon, SmallPlusIcon } from './Icons';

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
  const account = useAccount();
  const foreign = (x: { household_id: string | null }) => isSharedIn(x, account);
  const lists = todoLists(p.todos, p.categories, sort, foreign);
  const done = doneTodos(p.todos);
  const catName = new Map(p.categories.map((c) => [c.id, c.name]));
  const openCount = lists.reduce((a, g) => a + g.total, 0);
  const people = useSharedPeople();
  const byId = new Map(p.categories.map((c) => [c.id, c]));

  // A to-do can move between your own lists, or between the lists one person shared with you
  // (its household can't change on the server).
  const canMoveTo = (t: Todo, catId: string | null): boolean => {
    const cat = catId ? byId.get(catId) : undefined;
    if (!cat) return !foreign(t);
    return foreign(t) === foreign(cat) && (!foreign(t) || cat.household_id === t.household_id);
  };
  const dragTodo = (e: PointerEvent<HTMLElement>, t: Todo) => {
    const source = e.currentTarget;
    startDrag(e, {
      label: t.title, hold: 380, source, scroller: source.closest<HTMLElement>('.screen'),
      target: (under) => {
        const el = under?.closest<HTMLElement>('[data-drop-cat]');
        if (!el) return null;
        const key = el.dataset.dropCat!;
        const to = key === 'none' ? null : key;
        const from = t.category_id && byId.has(t.category_id) ? t.category_id : null;
        return to !== from && canMoveTo(t, to) ? { el, mark: 'drop-into' } : null;
      },
      drop: async (el) => {
        const to = el.dataset.dropCat === 'none' ? null : el.dataset.dropCat!;
        const before = await moveTodo(t.id, to);
        if (before.length) showToast(sv.todo.movedTo(t.title, to ? (byId.get(to)?.name ?? '') : sv.todo.noCategory), { label: sv.undo.undo, run: () => undoMove(before) });
      },
    });
  };
  // Your lists at one level (top, or one category's subcategories), in the order shown.
  const levelOf = (c: TodoCategory) => c.parent_id ?? 'top';
  const siblingsOf = (c: TodoCategory): string[] => {
    const level = levelOf(c);
    const out: string[] = [];
    const walk = (ls: TodoList[]) => ls.forEach((g) => {
      if (g.category && !foreign(g.category) && levelOf(g.category) === level) out.push(g.category.id);
      walk(g.children);
    });
    walk(lists);
    return out;
  };
  const placeCategory = (c: TodoCategory, targetId: string, mark: 'drop-before' | 'drop-after') => {
    const order = siblingsOf(c).filter((id) => id !== c.id);
    const i = order.indexOf(targetId);
    if (i >= 0) void moveCategory(c.id, mark === 'drop-before' ? targetId : (order[i + 1] ?? null));
  };
  const dragCategory = (e: PointerEvent<HTMLElement>, c: TodoCategory) => {
    const source = e.currentTarget.closest<HTMLElement>('.todo-list');
    startDrag(e, {
      label: c.name, hold: 0, source, scroller: source?.closest<HTMLElement>('.screen'),
      target: (under, x, y) => {
        const el = under?.closest<HTMLElement>(`[data-cat-level="${levelOf(c)}"]`);
        // On a computer the lists stand side by side as columns.
        const sideways = !!el?.parentElement?.classList.contains('todo-board') && isWide();
        return el && el.dataset.catId !== c.id ? { el, mark: beforeOrAfter(el, x, y, sideways) } : null;
      },
      drop: (el, mark) => placeCategory(c, el.dataset.catId!, mark === 'drop-before' ? 'drop-before' : 'drop-after'),
    });
  };
  const keyCategory = (e: KeyboardEvent<HTMLElement>, c: TodoCategory) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const order = siblingsOf(c);
    const i = order.indexOf(c.id);
    if (e.key === 'ArrowUp' && i > 0) void moveCategory(c.id, order[i - 1]);
    if (e.key === 'ArrowDown' && i < order.length - 1) void moveCategory(c.id, order[i + 2] ?? null);
  };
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
      <div key={t.id} className={'card row-card todo-row' + (isDone ? ' is-done' : '')}
        onPointerDown={!isDone && !t.parent_id && headed ? (e) => dragTodo(e, t) : undefined}>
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

  /** A category's list (or a subcategory's, inside it), opened and closed by its heading. */
  const listBlock = (g: TodoList, sub: boolean): ReactNode => {
    const name = g.category?.name ?? sv.todo.noCategory;
    const open = !closed.has(g.key);
    const all = [...g.items, ...g.children.flatMap((c) => c.items)];
    const late = all.filter((t) => isLate(t, p.now)).length;
    const shared = !!g.category && (g.category.id in people || (!!g.category.parent_id && g.category.parent_id in people) || isSharedIn(g.category, account));
    return (
      <div key={g.key} className={'todo-list' + (sub ? ' sub' : '')} data-drop-cat={g.key}
        data-cat-id={g.category?.id} data-cat-level={g.category && !foreign(g.category) ? levelOf(g.category) : undefined}>
        <div className="todo-list-head">
          {g.category && !foreign(g.category) && (
            <button type="button" className="drag-handle" aria-label={sv.todo.moveCategory(name)}
              onPointerDown={(e) => dragCategory(e, g.category!)} onKeyDown={(e) => keyCategory(e, g.category!)}>
              <GripIcon />
            </button>
          )}
          <button type="button" className="todo-list-toggle" aria-expanded={open} onClick={() => toggleList(g.key)}>
            <ChevronDownIcon rotate={open ? 0 : -90} />
            <span className="todo-list-name">{name}</span>
            {shared && <span className="shared-tag" role="img" aria-label={sv.share.active}><SharedIcon /></span>}
            <span className="count-badge">{g.total}</span>
            {late > 0 && <span className="todo-list-late">{sv.todo.lateCount(late)}</span>}
          </button>
          <button type="button" className={'icon-btn todo-list-add' + (sub ? ' small' : '')} aria-label={sv.todo.addIn(name)} onClick={() => p.onAdd(g.category?.id ?? null)}>
            <PlusIcon />
          </button>
        </div>
        {open && (
          <>
            {g.items.length > 0 && <div className="stack-tight">{g.items.map((t) => row(t))}</div>}
            {g.children.map((c) => listBlock(c, true))}
            {!g.items.length && !g.children.length && <p className="hint todo-list-empty">{sv.todo.listEmpty}</p>}
          </>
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

      {(p.todos.length > 0 || p.categories.length > 0) && (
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

          {openCount === 0 && done.length > 0 && <p className="hint todo-alldone">{sv.todo.allDone}</p>}
          <div className={'todo-board' + (headed ? '' : ' single')}>
            {lists.map((g) => (headed ? listBlock(g, false) : <div key={g.key} className="stack-tight">{g.items.map((t) => row(t))}</div>))}
            <NewCategory />
          </div>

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

/** "+ Ny kategori" under the lists: type a name and add it, without opening a to-do. */
export function NewCategory() {
  const [name, setName] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name?.trim()) return;
    await addCategory(name);
    setName(null);
  };
  if (name === null) {
    return (
      <button type="button" className="add-dashed todo-newlist" onClick={() => setName('')}>
        <SmallPlusIcon /> {sv.todo.newCategory}
      </button>
    );
  }
  return (
    <form className="todo-newcat" onSubmit={submit}>
      <input className="input" type="text" value={name} maxLength={CATEGORY_MAX} placeholder={sv.todo.newCategoryPlaceholder}
        aria-label={sv.todo.newCategory} autoFocus autoComplete="off" enterKeyHint="done"
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setName(null); }} />
      <button type="submit" className="btn-primary small" disabled={!name.trim()}>{sv.todo.addCategory}</button>
      <button type="button" className="link-btn" onClick={() => setName(null)}>{sv.sheet.cancel}</button>
    </form>
  );
}

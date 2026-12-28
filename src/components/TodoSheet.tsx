import { useEffect, useId, useState } from 'react';
import type { Priority, Todo, TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { dayKey } from '../lib/dates';
import { addCategory, CATEGORY_MAX, deleteTodo, NOTE_MAX, restoreTodo, saveTodo, TITLE_MAX, type SubtaskDraft } from '../data/todos';
import { showToast } from '../lib/toast';
import { MinusIcon, SmallPlusIcon } from './Icons';
import { Switch } from './RoutineSheet';
import { isSharedIn, useAccount } from '../data/account';
import { categoryPath } from '../lib/todos';
import { useSyncStatus } from '../sync/controller';
import { enableDevice, pushSupport, type EnableResult } from '../push/push';

interface Props {
  todo: Todo | null;
  /** The to-do's subtasks, in order (empty for a new one). */
  subtasks: Todo[];
  categories: TodoCategory[];
  today: Date;
  /** For a new to-do: the category the list is filtered to. */
  initialCategory?: string | null;
  onClose: () => void;
}

const PRIORITIES: Priority[] = [0, 1, 2, 3];

export function TodoSheet({ todo, subtasks, categories, today, initialCategory = null, onClose }: Props) {
  const ids = useId();
  const editing = !!todo;
  const [title, setTitle] = useState(todo?.title ?? '');
  const [note, setNote] = useState(todo?.note ?? '');
  const [dateOn, setDateOn] = useState(!!todo?.due_day);
  const [day, setDay] = useState(todo?.due_day ?? dayKey(today));
  const [timeOn, setTimeOn] = useState(!!todo?.due_time);
  const st = useSyncStatus();
  const signedIn = st.configured && !!st.email;
  // New to-dos with a time remind at the time, if reminders can work at all.
  const [remind, setRemind] = useState<number | null>(todo ? (todo.remind_before ?? null) : signedIn ? 0 : null);
  const [remindNote, setRemindNote] = useState('');
  const pickRemind = async (v: number | null) => {
    setRemind(v);
    setRemindNote('');
    if (v === null || !signedIn) return;
    // Asks for permission the first time; needs this tap (browsers only ask on a user action).
    if (pushSupport() !== 'ok' || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      const r: EnableResult = await enableDevice();
      if (r !== 'ok') setRemindNote(sv.reminder[r]);
    }
  };
  const [time, setTime] = useState(todo?.due_time ?? '09:00');
  const [categoryId, setCategoryId] = useState<string | null>(todo ? todo.category_id : initialCategory);
  const [priority, setPriority] = useState<Priority>(todo?.priority ?? 0);
  const [newCat, setNewCat] = useState<string | null>(null);
  const account = useAccount();
  // A saved to-do stays in its owner's lists (its household can't change on the server):
  // one in a list shared with you can only move between that person's categories.
  const foreign = !!todo && isSharedIn(todo, account);
  const order = (a: TodoCategory, b: TodoCategory) => categoryPath(a, categories).localeCompare(categoryPath(b, categories), 'sv');
  const choices = categories
    .filter((c) => (!todo ? true : foreign ? c.household_id === todo.household_id : !isSharedIn(c, account)))
    .sort((a, b) => (a.household_id === b.household_id ? 0 : isSharedIn(a, account) ? 1 : -1) || order(a, b));
  const [subs, setSubs] = useState<SubtaskDraft[]>(() => subtasks.map((s) => ({ id: s.id, title: s.title })));
  const setSubAt = (i: number, title: string) => setSubs((x) => x.map((s, j) => (j === i ? { ...s, title } : s)));
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const valid = title.trim().length > 0 && (!dateOn || /^\d{4}-\d{2}-\d{2}$/.test(day));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      let cat = categoryId;
      // A new category typed but not added yet is added on save.
      if (newCat !== null && newCat.trim()) cat = await addCategory(newCat);
      await saveTodo({
        title, note, categoryId: cat, priority, subtasks: subs,
        dueDay: dateOn ? day : null,
        dueTime: dateOn && timeOn && /^\d{2}:\d{2}$/.test(time) ? time : null,
        remindBefore: remind,
      }, todo?.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const addNewCategory = async () => {
    if (newCat === null || !newCat.trim()) return;
    const id = await addCategory(newCat);
    setCategoryId(id);
    setNewCat(null);
  };

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-bar">
          <button type="button" className="link-btn" onClick={onClose}>{sv.sheet.cancel}</button>
          <button type="button" className="link-btn strong" disabled={!valid || busy} onClick={save}>{editing ? sv.sheet.save : sv.sheet.add}</button>
        </div>
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{editing ? sv.todo.editTodo : sv.todo.newTodo}</h2>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-what`} className="label">{sv.todo.what}</label>
          <input id={`${ids}-what`} className="input" type="text" value={title} maxLength={TITLE_MAX} placeholder={sv.todo.whatPlaceholder}
            autoComplete="off" enterKeyHint="done" autoFocus={!editing}
            onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
        </div>

        <div className="group-box">
          <div className="group-row">
            <span className="row-labels">
              <span className="row-label">{sv.todo.subtasks}</span>
              <span className="hint">{subs.some((s) => s.title.trim()) ? sv.todo.subtasksHint : sv.todo.subtasksEmpty}</span>
            </span>
          </div>
          <div className="steps-edit">
            {subs.map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="step-edit">
                <input className="input small" type="text" value={s.title} placeholder={sv.todo.subtaskPlaceholder} aria-label={sv.todo.subtaskLabel(i + 1)}
                  enterKeyHint="next" autoComplete="off" maxLength={TITLE_MAX} autoFocus={!s.id && i === subs.length - 1 && !s.title}
                  onChange={(e) => setSubAt(i, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && s.title.trim()) setSubs((x) => [...x, { title: '' }]); }} />
                <button type="button" className="icon-btn outline" aria-label={sv.todo.removeSubtask(s.title.trim())}
                  onClick={() => setSubs((x) => x.filter((_, j) => j !== i))}>
                  <MinusIcon />
                </button>
              </div>
            ))}
            <button type="button" className="add-dashed" onClick={() => setSubs((x) => [...x, { title: '' }])}>
              <SmallPlusIcon /> {sv.todo.addSubtask}
            </button>
          </div>
        </div>

        <div className="group-box">
          <div className="group-row">
            <span className="row-labels">
              <span id={`${ids}-date`} className="row-label">{sv.todo.dateOn}</span>
              {!dateOn && <span className="hint">{sv.todo.dateHint}</span>}
            </span>
            <Switch on={dateOn} labelledBy={`${ids}-date`} onToggle={() => setDateOn((v) => !v)} />
          </div>
          {dateOn && (
            <>
              <div className="group-row">
                <input className="input small todo-date" type="date" aria-labelledby={`${ids}-date`} value={day}
                  onChange={(e) => setDay(e.target.value || dayKey(today))} />
              </div>
              <div className="group-row">
                <span className="row-labels">
                  <span id={`${ids}-time`} className="row-label">{sv.todo.timeOn}</span>
                  {!timeOn && <span className="hint">{sv.todo.timeHint}</span>}
                </span>
                {timeOn && (
                  <input className="input small todo-time" type="time" aria-labelledby={`${ids}-time`} value={time}
                    onChange={(e) => setTime(e.target.value)} />
                )}
                <Switch on={timeOn} labelledBy={`${ids}-time`} onToggle={() => setTimeOn((v) => !v)} />
              </div>
              {timeOn && (
                <div className="group-row todo-remind">
                  <span id={`${ids}-remind`} className="row-label">{sv.todo.remind}</span>
                  <div className="todo-remind-chips" role="group" aria-labelledby={`${ids}-remind`}>
                    {sv.todo.remindOptions.map(([v, label]) => (
                      <button key={label} type="button" className="chip" aria-pressed={remind === v} onClick={() => void pickRemind(v)}>{label}</button>
                    ))}
                  </div>
                  {remind !== null && (
                    <span className="hint">{remindNote || (signedIn ? sv.todo.remindHint : sv.todo.remindSignIn)}</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="field">
          <span id={`${ids}-prio`} className="label">{sv.todo.priority}</span>
          <div className="seg four" role="group" aria-labelledby={`${ids}-prio`}>
            {PRIORITIES.map((p) => (
              <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}>
                {p > 0 && <span className={`prio p${p}`} aria-hidden="true">{'!'.repeat(p)}</span>}
                {sv.todo.priorities[p]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span id={`${ids}-cat`} className="label">{sv.todo.category}</span>
          <div className="person-chips" role="group" aria-labelledby={`${ids}-cat`}>
            {!foreign && (
              <button type="button" className="chip" aria-pressed={categoryId === null && newCat === null} onClick={() => { setCategoryId(null); setNewCat(null); }}>
                {sv.todo.noneCategory}
              </button>
            )}
            {choices.map((c) => (
              <button key={c.id} type="button" className="chip" aria-pressed={categoryId === c.id && newCat === null}
                onClick={() => { setCategoryId(c.id); setNewCat(null); }}>
                {categoryPath(c, categories)}
              </button>
            ))}
            {newCat === null && !foreign && (
              <button type="button" className="person-chip" onClick={() => setNewCat('')}><SmallPlusIcon />{sv.todo.newCategory}</button>
            )}
          </div>
          {newCat !== null && (
            <div className="todo-newcat">
              <input className="input" type="text" value={newCat} maxLength={CATEGORY_MAX} placeholder={sv.todo.newCategoryPlaceholder}
                aria-label={sv.todo.newCategory} autoFocus autoComplete="off" enterKeyHint="done"
                onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addNewCategory(); }} />
              <button type="button" className="btn-primary small" disabled={!newCat.trim()} onClick={() => void addNewCategory()}>{sv.todo.addCategory}</button>
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor={`${ids}-note`} className="label">{sv.todo.note}</label>
          <textarea id={`${ids}-note`} className="input textarea todo-notefield" rows={3} maxLength={NOTE_MAX} value={note}
            placeholder={sv.todo.notePlaceholder} onChange={(e) => setNote(e.target.value)} />
        </div>

        <button type="button" className="btn-primary" disabled={!valid || busy} onClick={save}>
          {editing ? sv.sheet.saveChanges : sv.todo.add}
        </button>
        {editing && (
          <button type="button" className="btn-danger-link" onClick={async () => {
            if (!confirmDelete) return setConfirmDelete(true);
            const t = todo!;
            await deleteTodo(t.id);
            onClose();
            showToast(sv.undo.deleted(t.title), { label: sv.undo.undo, run: () => restoreTodo(t.id) });
          }}>
            {confirmDelete ? sv.sheet.confirmDelete : sv.todo.deleteTodo}
          </button>
        )}
      </div>
    </div>
  );
}

import { useEffect, useId, useState } from 'react';
import type { TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { CATEGORY_MAX, deleteCategory, renameCategory } from '../data/todos';

/** Rename or remove the to-do list's categories. */
export function TodoCategoriesSheet({ categories, onClose }: { categories: TodoCategory[]; onClose: () => void }) {
  const ids = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{sv.todo.categoriesTitle}</h2>
          <button type="button" className="link-btn strong" onClick={onClose}>{sv.todo.close}</button>
        </div>
        {categories.length ? (
          <>
            <ul className="member-list">
              {categories.map((c) => <CategoryRow key={c.id} c={c} />)}
            </ul>
            <span className="hint">{sv.todo.categoriesBody}</span>
          </>
        ) : (
          <span className="hint">{sv.todo.categoriesEmpty}</span>
        )}
      </div>
    </div>
  );
}

function CategoryRow({ c }: { c: TodoCategory }) {
  const [name, setName] = useState(c.name);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setName(c.name), [c.name]);
  const commit = () => {
    if (name.trim() && name.trim() !== c.name) void renameCategory(c.id, name);
    else setName(c.name);
  };
  return (
    <li className="contact-row">
      <span className="contact-fields">
        <input className="input" type="text" autoComplete="off" value={name} maxLength={CATEGORY_MAX} aria-label={sv.todo.categoryNameAria(c.name)}
          onChange={(e) => setName(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </span>
      <button type="button" className="text-btn danger" aria-label={sv.todo.removeCategoryAria(c.name)}
        onClick={() => (confirm ? void deleteCategory(c.id) : setConfirm(true))} onBlur={() => setConfirm(false)}>
        {confirm ? sv.contacts.confirmRemove : sv.contacts.remove}
      </button>
    </li>
  );
}

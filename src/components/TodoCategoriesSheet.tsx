import { useEffect, useId, useState, type FormEvent } from 'react';
import type { TodoCategory } from '../db';
import { sv } from '../i18n/sv';
import { addCategory, CATEGORY_MAX, deleteCategory, renameCategory } from '../data/todos';
import { isSharedIn, useAccount } from '../data/account';
import { nameFor, useContacts } from '../sync/contacts';
import { unshare, useSharedIn } from '../sync/controller';
import { NewCategory } from './TodoView';
import { ShareSection } from './ShareSection';
import { SmallPlusIcon } from './Icons';

/** The to-do list's categories: add, rename, add subcategories, share, remove; leave lists shared with you. */
export function TodoCategoriesSheet({ categories, onClose }: { categories: TodoCategory[]; onClose: () => void }) {
  const ids = useId();
  const account = useAccount();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const order = (a: TodoCategory, b: TodoCategory) => a.sort - b.sort || a.name.localeCompare(b.name, 'sv');
  const known = new Set(categories.map((c) => c.id));
  const tops = categories.filter((c) => !c.parent_id || !known.has(c.parent_id)).sort(order);
  const subsOf = (id: string) => categories.filter((c) => c.parent_id === id).sort(order);
  const own = tops.filter((c) => !isSharedIn(c, account));
  const sharedIn = tops.filter((c) => isSharedIn(c, account));
  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{sv.todo.categoriesTitle}</h2>
          <button type="button" className="link-btn strong" onClick={onClose}>{sv.todo.close}</button>
        </div>
        <NewCategory />
        {own.length > 0 ? (
          <>
            <div className="cat-list">
              {own.map((c) => <CategoryBlock key={c.id} c={c} subs={subsOf(c.id)} />)}
            </div>
            <span className="hint">{sv.todo.categoriesBody} {sv.todo.dragHint}</span>
          </>
        ) : (
          !sharedIn.length && <span className="hint">{sv.todo.categoriesEmpty}</span>
        )}
        {sharedIn.length > 0 && (
          <div className="field">
            <span className="label">{sv.share.sharedWithYou}</span>
            <div className="cat-list">
              {sharedIn.map((c) => <SharedInCategory key={c.id} c={c} subs={subsOf(c.id)} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** One of your categories with its subcategories, and its sharing. */
export function CategoryBlock({ c, subs, shareOpen = false }: { c: TodoCategory; subs: TodoCategory[]; shareOpen?: boolean }) {
  const [adding, setAdding] = useState<string | null>(null);
  const [sharing, setSharing] = useState(shareOpen);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adding?.trim()) return;
    await addCategory(adding, undefined, c.id);
    setAdding(null);
  };
  return (
    <div className="cat-block">
      <NameRow c={c} />
      {subs.length > 0 && (
        <ul className="member-list cat-subs">
          {subs.map((s) => <NameRow key={s.id} c={s} sub />)}
        </ul>
      )}
      {adding === null ? (
        <div className="cat-actions">
          <button type="button" className="text-btn with-icon" onClick={() => setAdding('')}>
            <SmallPlusIcon /> {sv.todo.addSubcategory}
          </button>
          <button type="button" className="text-btn" aria-expanded={sharing} onClick={() => setSharing((v) => !v)}>
            {sharing ? sv.todo.hideShare : sv.todo.shareList}
          </button>
        </div>
      ) : (
        <form className="todo-newcat" onSubmit={submit}>
          <input className="input" type="text" value={adding} maxLength={CATEGORY_MAX} placeholder={sv.todo.subcategoryPlaceholder}
            aria-label={sv.todo.subcategoryAria(c.name)} autoFocus autoComplete="off" enterKeyHint="done"
            onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setAdding(null); }} />
          <button type="submit" className="btn-primary small" disabled={!adding.trim()}>{sv.todo.addCategory}</button>
          <button type="button" className="link-btn" onClick={() => setAdding(null)}>{sv.sheet.cancel}</button>
        </form>
      )}
      {sharing && <ShareSection kind="todo_category" itemId={c.id} body={sv.todo.shareBody} />}
    </div>
  );
}

/** A category's name, editable, and a way to remove it. */
function NameRow({ c, sub = false }: { c: TodoCategory; sub?: boolean }) {
  const [name, setName] = useState(c.name);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setName(c.name), [c.name]);
  const commit = () => {
    if (name.trim() && name.trim() !== c.name) void renameCategory(c.id, name);
    else setName(c.name);
  };
  const Tag = sub ? 'li' : 'div';
  return (
    <Tag className={'contact-row cat-row' + (sub ? ' sub' : '')}>
      <span className="contact-fields">
        <input className={'input' + (sub ? ' small' : '')} type="text" autoComplete="off" value={name} maxLength={CATEGORY_MAX}
          aria-label={sv.todo.categoryNameAria(c.name)}
          onChange={(e) => setName(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </span>
      <button type="button" className="text-btn danger" aria-label={sv.todo.removeCategoryAria(c.name)}
        onClick={() => (confirm ? void deleteCategory(c.id) : setConfirm(true))} onBlur={() => setConfirm(false)}>
        {confirm ? sv.contacts.confirmRemove : sv.contacts.remove}
      </button>
    </Tag>
  );
}

/** A list someone shared with you: who shared it, and a way to leave. */
export function SharedInCategory({ c, subs }: { c: TodoCategory; subs: TodoCategory[] }) {
  const shared = useSharedIn();
  const contacts = useContacts();
  const share = shared.find((s) => s.todo_category_id === c.id);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const from = share?.from_email ? (nameFor(contacts, share.from_email) ?? share.from_email) : null;
  const leave = async () => {
    if (!share) return;
    if (!confirm) return setConfirm(true);
    if (!(await unshare(share.id, true))) setNote(sv.share.leaveFailed);
  };
  return (
    <div className="cat-block">
      <div className="cat-shared">
        <span className="member-email">
          {c.name}
          {subs.length > 0 && <span className="member-sub">{subs.map((s) => s.name).join(', ')}</span>}
          {from && <span className="member-sub">{sv.share.sharedBy(from)}</span>}
        </span>
        {share && (
          <button type="button" className="text-btn danger" onClick={() => void leave()} onBlur={() => setConfirm(false)}>
            {confirm ? sv.share.confirmLeave : sv.share.leave}
          </button>
        )}
      </div>
      {note && <span className="status-note" role="status">{note}</span>}
    </div>
  );
}

/** One list's settings (computer, from its ⋯): name, subcategories, sharing, remove. */
export function ListSheet({ category, categories, onClose }: { category: TodoCategory; categories: TodoCategory[]; onClose: () => void }) {
  const ids = useId();
  const account = useAccount();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const subs = categories.filter((c) => c.parent_id === category.id).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'sv'));
  const top = !category.parent_id || !categories.some((c) => c.id === category.parent_id);
  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{category.name}</h2>
          <button type="button" className="link-btn strong" onClick={onClose}>{sv.todo.close}</button>
        </div>
        {isSharedIn(category, account) ? (
          <SharedInCategory c={category} subs={subs} />
        ) : top ? (
          <CategoryBlock c={category} subs={subs} shareOpen />
        ) : (
          <div className="cat-block"><NameRow c={category} /></div>
        )}
      </div>
    </div>
  );
}

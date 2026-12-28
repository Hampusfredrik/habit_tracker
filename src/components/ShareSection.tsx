import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { CheckMode } from '../db';
import { sv } from '../i18n/sv';
import { SmallPlusIcon } from './Icons';
import { addContacts, contactLabel, nameFor, useContacts } from '../sync/contacts';
import { syncContacts, listShares, shareItem, shareNewItem, unshare, useSyncStatus } from '../sync/controller';
import type { Share, ShareKind } from '../sync/remote';

interface Props {
  kind: ShareKind;
  /** The saved item; missing while creating one. */
  itemId?: string;
  /** While creating: emails to share with once it is saved. */
  pending?: string[];
  onPending?: (emails: string[]) => void;
  /** Other text under the heading than the routines' and trackers' one. */
  body?: string;
  /** Routines only: one check for everyone or one each. */
  mode?: CheckMode;
  onMode?: (m: CheckMode) => void;
}

/** "Dela" at the bottom of a routine's or tracker's sheet (your own items, new or saved). */
export function ShareSection({ kind, itemId, pending = [], onPending, mode, onMode, body }: Props) {
  const ids = useId();
  const st = useSyncStatus();
  const [shares, setShares] = useState<Share[]>([]);
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const contacts = useContacts();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = st.configured && !!st.email;

  const load = useCallback(async () => {
    if (!itemId) return;
    const list = await listShares(kind, itemId);
    if (list) setShares(list);
  }, [kind, itemId]);
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);
  useEffect(() => {
    if (signedIn) void syncContacts();
  }, [signedIn]);

  if (!st.configured) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const a = address.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) return setNote(sv.share.badEmail);
    if (a !== st.email?.toLowerCase()) await addContacts([{ email: a, name }]);
    const ok = await shareWith(a);
    if (ok) {
      setAddress('');
      setName('');
    }
  };

  /** Share with one address (saved item) or remember it until the item is saved. True when it went through. */
  const shareWith = async (a: string): Promise<boolean> => {
    if (!itemId) {
      // Not saved yet: remember it; it is shared when the item is saved.
      if (a === st.email?.toLowerCase()) {
        setNote(sv.share.self);
        return false;
      }
      if (pending.includes(a)) {
        setNote(sv.share.exists);
        return false;
      }
      onPending?.([...pending, a]);
      setNote('');
      return true;
    }
    setBusy(true);
    const res = await shareItem(kind, itemId, a);
    setBusy(false);
    setNote(res === 'ok' ? sv.share.shared(label(a)) : sv.share[res]);
    if (res === 'ok') await load();
    return res === 'ok';
  };

  const label = (email: string) => nameFor(contacts, email) ?? email;
  const taken = new Set([...(itemId ? shares.map((x) => x.email) : pending)]);
  const suggestions = contacts.filter((c) => !taken.has(c.email) && c.email !== st.email?.toLowerCase());
  const typed = address.trim().toLowerCase();
  const known = contacts.some((c) => c.email === typed);

  const remove = async (id: string) => {
    if (!(await unshare(id))) setNote(sv.share.failed);
    await load();
  };

  return (
    <div className="group-box share-box">
      <span className="row-labels">
        <span className="row-label">{sv.share.title}</span>
        <span className="hint">{signedIn ? (body ?? (itemId ? sv.share.body : sv.share.bodyNew)) : sv.share.signInFirst}</span>
      </span>
      {signedIn && (
        <>
          {!itemId && pending.length > 0 && (
            <ul className="member-list">
              {pending.map((e) => (
                <li key={e}>
                  <Who email={e} name={nameFor(contacts, e)} />
                  <span className="hint">{sv.share.onSave}</span>
                  <button type="button" className="text-btn danger" aria-label={sv.share.removePendingAria(label(e))} onClick={() => onPending?.(pending.filter((x) => x !== e))}>
                    {sv.share.removePending}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {itemId && shares.length > 0 && (
            <ul className="member-list">
              {shares.map((s) => (
                <li key={s.id}>
                  <Who email={s.email} name={nameFor(contacts, s.email)} />
                  <span className="hint">{s.accepted_at ? sv.share.active : sv.share.pending}</span>
                  <button type="button" className="text-btn danger" aria-label={sv.share.removeAria(label(s.email))} onClick={() => void remove(s.id)}>
                    {sv.share.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {suggestions.length > 0 && (
            <div className="field">
              <span id={`${ids}-people`} className="label">{sv.share.people}</span>
              <div className="person-chips" role="group" aria-labelledby={`${ids}-people`}>
                {suggestions.map((c) => (
                  <button key={c.email} type="button" className="person-chip" disabled={busy}
                    aria-label={sv.share.pickAria(contactLabel(c))} onClick={() => void shareWith(c.email)}>
                    <SmallPlusIcon /> {contactLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <form className="field" onSubmit={submit}>
            <label htmlFor={`${ids}-email`} className="label">{contacts.length ? sv.share.emailOther : sv.share.email}</label>
            <div className="invite-row">
              <input id={`${ids}-email`} className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off"
                value={address} onChange={(e) => { setAddress(e.target.value); setNote(''); }} />
              <button type="submit" className="btn-primary small" disabled={busy || !address.trim()}>{busy ? sv.share.sending : itemId ? sv.share.send : sv.share.add}</button>
            </div>
            {typed && !known && (
              <>
                <label htmlFor={`${ids}-name`} className="label share-name-label">{sv.share.name}</label>
                <input id={`${ids}-name`} className="input" type="text" autoComplete="off" value={name}
                  placeholder={sv.share.namePlaceholder} onChange={(e) => setName(e.target.value)} />
                <span className="hint">{sv.share.nameHint}</span>
              </>
            )}
          </form>
          {note && <span className="status-note" role="status">{note}</span>}
          {kind === 'routine' && mode && onMode && (itemId ? shares.length > 0 : pending.length > 0) && (
            <div className="field">
              <span id={`${ids}-mode`} className="label">{sv.share.checkMode}</span>
              <div className="seg two" role="group" aria-labelledby={`${ids}-mode`}>
                <button type="button" aria-pressed={mode === 'shared'} onClick={() => onMode('shared')}>{sv.share.modeShared}</button>
                <button type="button" aria-pressed={mode === 'each'} onClick={() => onMode('each')}>{sv.share.modeEach}</button>
              </div>
              <span className="hint">{mode === 'each' ? sv.share.modeEachHint : sv.share.modeSharedHint}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A person in a share list: their saved name, with the email under it. */
function Who({ email, name }: { email: string; name: string | null }) {
  return (
    <span className="member-email">
      {name ?? email}
      {name && <span className="member-sub">{email}</span>}
    </span>
  );
}

/** After saving a new item: share it with the emails added while creating it, and say how it went. */
export async function shareAfterSave(kind: ShareKind, itemId: string, emails: string[], onToast?: (msg: string) => void): Promise<void> {
  if (!emails.length) return;
  const res = await shareNewItem(kind, itemId, emails);
  const list = res.emails.join(', ');
  if (res.status === 'ok' && res.emails.length) onToast?.(sv.share.sharedNew(list));
  else if (res.status === 'queued') onToast?.(sv.share.queuedNew);
  else if (res.status === 'failed') onToast?.(sv.share.failedNew(list));
}

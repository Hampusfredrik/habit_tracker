import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { CheckMode } from '../db';
import { sv } from '../i18n/sv';
import { listShares, shareItem, unshare, useSyncStatus } from '../sync/controller';
import type { Share, ShareKind } from '../sync/remote';

interface Props {
  kind: ShareKind;
  itemId: string;
  /** Routines only: one check for everyone or one each. */
  mode?: CheckMode;
  onMode?: (m: CheckMode) => void;
}

/** "Dela" at the bottom of a routine's or tracker's edit sheet (your own items). */
export function ShareSection({ kind, itemId, mode, onMode }: Props) {
  const ids = useId();
  const st = useSyncStatus();
  const [shares, setShares] = useState<Share[]>([]);
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = st.configured && !!st.email;

  const load = useCallback(async () => {
    const list = await listShares(kind, itemId);
    if (list) setShares(list);
  }, [kind, itemId]);
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (!st.configured) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const a = address.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) return setNote(sv.share.badEmail);
    setBusy(true);
    const res = await shareItem(kind, itemId, a);
    setBusy(false);
    setNote(res === 'ok' ? sv.share.shared(a) : sv.share[res]);
    if (res === 'ok') {
      setAddress('');
      await load();
    }
  };

  const remove = async (id: string) => {
    if (!(await unshare(id))) setNote(sv.share.failed);
    await load();
  };

  return (
    <div className="group-box share-box">
      <span className="row-labels">
        <span className="row-label">{sv.share.title}</span>
        <span className="hint">{signedIn ? sv.share.body : sv.share.signInFirst}</span>
      </span>
      {signedIn && (
        <>
          {shares.length > 0 && (
            <ul className="member-list">
              {shares.map((s) => (
                <li key={s.id}>
                  <span className="member-email">{s.email}</span>
                  <span className="hint">{s.accepted_at ? sv.share.active : sv.share.pending}</span>
                  <button type="button" className="text-btn danger" aria-label={sv.share.removeAria(s.email)} onClick={() => void remove(s.id)}>
                    {sv.share.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="field" onSubmit={submit}>
            <label htmlFor={`${ids}-email`} className="label">{sv.share.email}</label>
            <div className="invite-row">
              <input id={`${ids}-email`} className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off"
                value={address} onChange={(e) => { setAddress(e.target.value); setNote(''); }} />
              <button type="submit" className="btn-primary small" disabled={busy || !address.trim()}>{busy ? sv.share.sending : sv.share.send}</button>
            </div>
          </form>
          {note && <span className="status-note" role="status">{note}</span>}
          {kind === 'routine' && mode && onMode && (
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

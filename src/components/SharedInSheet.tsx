import { useEffect, useId, useState } from 'react';
import { sv } from '../i18n/sv';
import { nameFor, useContacts } from '../sync/contacts';
import { unshare, useSharedIn } from '../sync/controller';
import { isSharedIn, useAccount } from '../data/account';
import { SharedIcon } from './Icons';
import { ReminderSection } from './ReminderSection';

interface Props {
  kind: 'routine' | 'tracker';
  item: { id: string; name: string; check_mode?: 'shared' | 'each'; times?: string[] | null; target?: number };
  onClose: () => void;
}

/** Opening a routine or tracker someone else shared with you: who shared it, and a way to leave. */
export function SharedInSheet({ kind, item, onClose }: Props) {
  const ids = useId();
  const shared = useSharedIn();
  const share = shared.find((s) => (kind === 'routine' ? s.routine_id : s.tracker_id) === item.id);
  const contacts = useContacts();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const leave = async () => {
    if (!share) return;
    if (!confirm) return setConfirm(true);
    setBusy(true);
    const ok = await unshare(share.id, true);
    setBusy(false);
    if (ok) onClose();
    else setNote(sv.share.leaveFailed);
  };

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{item.name}</h2>
          <button type="button" className="link-btn" onClick={onClose}>{sv.share.close}</button>
        </div>
        <div className="group-box share-box">
          <span className="row-labels">
            <span className="row-label">{share?.from_email ? sv.share.sharedBy(nameFor(contacts, share.from_email) ?? share.from_email) : sv.share.sharedWithYou}</span>
            <span className="hint">{sv.share.sharedInBody}</span>
          </span>
          {kind === 'routine' && (
            <span className="hint">
              <strong>{sv.share.checkMode}: </strong>
              {item.check_mode === 'each' ? sv.share.modeEachHint : sv.share.modeSharedHint}
            </span>
          )}
        </div>
        {kind === 'routine' && <ReminderSection routineId={item.id} times={item.times ?? null} multi={(item.target ?? 1) > 1} />}
        {share && (
          <>
            <button type="button" className="btn-danger-link" disabled={busy} onClick={() => void leave()}>
              {confirm ? sv.share.confirmLeave : sv.share.leave}
            </button>
            <span className="hint">{sv.share.leaveHint}</span>
          </>
        )}
        {note && <span className="status-note" role="status">{note}</span>}
      </div>
    </div>
  );
}

/** Small "Delad" next to the name of something shared with you. */
/** A small people symbol after the name of something shared: with you, or by you (`shared`). */
export function SharedTag({ item, shared = false }: { item: { household_id: string | null }; shared?: boolean }) {
  const account = useAccount();
  if (!shared && !isSharedIn(item, account)) return null;
  return (
    <span className="shared-tag" role="img" aria-label={sv.share.active} title={sv.share.active}>
      <SharedIcon />
    </span>
  );
}

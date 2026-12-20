import { useEffect, useState } from 'react';
import { sv } from '../i18n/sv';
import { formatShortDate } from '../lib/dates';
import { newWidgetLink, removeWidgetLink, widgetCodeMadeAt } from '../sync/widget';

/**
 * Settings: the private link a Home Screen widget reads today's routines from.
 * Not shown yet: the Claude widget can't hold a secret code, so it waits until
 * the owner picks a widget app. Render it in AccountSection to turn it on.
 */
export function WidgetCard() {
  // undefined: not known yet; null: no link.
  const [madeAt, setMadeAt] = useState<string | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'new' | 'remove' | null>(null);

  useEffect(() => {
    widgetCodeMadeAt().then(setMadeAt, () => setMadeAt(undefined));
  }, []);

  const make = async () => {
    if (madeAt && confirm !== 'new') return setConfirm('new');
    setConfirm(null);
    setBusy(true);
    setNote(null);
    try {
      setUrl(await newWidgetLink());
      setMadeAt(new Date().toISOString());
    } catch {
      setNote(sv.widget.failed);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (confirm !== 'remove') return setConfirm('remove');
    setConfirm(null);
    setBusy(true);
    setNote(null);
    try {
      await removeWidgetLink();
      setMadeAt(null);
      setUrl(null);
    } catch {
      setNote(sv.widget.failed);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setNote(sv.widget.copied);
    } catch {
      setNote(sv.widget.copyFailed);
    }
  };

  return (
    <div className="card stack">
      <span className="row-label">{sv.widget.title}</span>
      <span className="hint">{sv.widget.body}</span>
      {url ? (
        <>
          <span className="hint-13 strong">{sv.widget.showOnce}</span>
          <input className="input widget-url" type="text" readOnly value={url} aria-label={sv.widget.urlAria} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn-primary small" onClick={() => void copy()}>{sv.widget.copy}</button>
        </>
      ) : madeAt ? (
        <span className="hint-13">{sv.widget.active(formatShortDate(new Date(madeAt)))}</span>
      ) : madeAt === null ? (
        <span className="hint-13">{sv.widget.none}</span>
      ) : null}
      <div className="two-btns">
        <button type="button" className={url ? 'btn-outline' : 'btn-primary small'} disabled={busy} onClick={() => void make()} onBlur={() => setConfirm(null)}>
          {confirm === 'new' ? sv.widget.confirmNew : madeAt ? sv.widget.renew : sv.widget.create}
        </button>
        {madeAt && (
          <button type="button" className="btn-outline" disabled={busy} onClick={() => void remove()} onBlur={() => setConfirm(null)}>
            {confirm === 'remove' ? sv.widget.confirmRemove : sv.widget.remove}
          </button>
        )}
      </div>
      {confirm === 'new' && <span className="hint">{sv.widget.renewHint}</span>}
      {note && <span className="hint-13" role="status">{note}</span>}
    </div>
  );
}

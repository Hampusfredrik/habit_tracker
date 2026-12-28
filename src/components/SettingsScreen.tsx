import { useId, useState, type ChangeEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AccountSection } from './AccountSection';
import { FeedbackSection } from './FeedbackSection';
import { useSyncStatus } from '../sync/controller';
import { sv } from '../i18n/sv';
import type { ThemePref } from '../lib/theme';
import { dayKey, formatTime } from '../lib/dates';
import { saveFile } from '../lib/files';
import {
  backupCounts, backupFileName, makeBackup, markBackupSaved, parseBackup, restoreBackup, useLastBackup, type Backup,
} from '../data/backup';

interface Props {
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  persisted: boolean | null;
}

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: sv.settings.themeSystem },
  { value: 'light', label: sv.settings.themeLight },
  { value: 'dark', label: sv.settings.themeDark },
];

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${dayKey(d)} ${formatTime(d)}`;
};

export function SettingsScreen({ theme, onTheme, persisted }: Props) {
  const ids = useId();
  const lastBackup = useLastBackup();
  // Kept ready so a tap can share the file at once: iOS only opens the share
  // sheet while the tap still counts as the user's action.
  const snapshot = useLiveQuery(() => makeBackup(), []);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setNote('');
    try {
      const now = new Date();
      const backup = { ...(snapshot ?? (await makeBackup())), savedAt: now.toISOString() };
      const name = backupFileName(now);
      const res = await saveFile(name, new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      if (res === 'shared' || res === 'downloaded') {
        await markBackupSaved(now);
        setNote(sv.settings.savedFile(name));
      } else setNote(res === 'cancelled' ? sv.settings.saveCancelled : sv.settings.saveFailed);
    } catch {
      setNote(sv.settings.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    const res = parseBackup(await file.text());
    if (res.ok) setPending(res.backup);
    else {
      setPending(null);
      setNote(res.reason === 'newer' ? sv.settings.newerBackup : sv.settings.notBackup);
    }
  };

  const confirmRestore = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await restoreBackup(pending);
      setNote(sv.settings.restored);
    } catch {
      setNote(sv.settings.restoreFailed);
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  const counts = pending ? backupCounts(pending) : null;
  // Signed in, the data is also in the account, so the texts about it differ.
  const st = useSyncStatus();
  const synced = st.configured && !!st.email;

  return (
    <>
      <h1 className="h1">{sv.tabs.settings}</h1>
      <div className="settings-cols">

      <section className="section">
        <h2 className="h2">{sv.settings.sync}</h2>
        <AccountSection />
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.appearance}</h2>
        <div className="card stack">
          <div className="seg" role="group" aria-label={sv.settings.appearance}>
            {THEMES.map((t) => (
              <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => onTheme(t.value)}>
                {t.label}
              </button>
            ))}
          </div>
          <span className="hint">{sv.settings.themeHint}</span>
        </div>
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.backup}</h2>
        <div className="card stack">
          <span className="text">{synced ? sv.settings.backupBodySynced : sv.settings.backupBody}</span>
          {lastBackup !== undefined && (
            <span className="hint-13 strong">{lastBackup ? sv.settings.lastBackup(stamp(lastBackup)) : sv.settings.noBackup}</span>
          )}
          <div className="two-btns">
            <button type="button" className="btn-primary small" onClick={save} disabled={busy}>{sv.settings.saveBackup}</button>
            <label htmlFor={`${ids}-restore`} className="btn-outline">{sv.settings.restore}</label>
            <input id={`${ids}-restore`} className="vh" type="file" accept="application/json,.json" onChange={onFile} disabled={busy} />
          </div>
          {pending && counts && (
            <div className="confirm-box" role="alert">
              <span className="text ink">{sv.settings.restoreQuestion(dayKey(new Date(pending.savedAt)), counts.routines, counts.trackers)}</span>
              <div className="two-btns">
                <button type="button" className="btn-secondary on-card" onClick={() => setPending(null)} disabled={busy}>{sv.settings.restoreCancel}</button>
                <button type="button" className="btn-solid-danger" onClick={confirmRestore} disabled={busy}>{sv.settings.restoreConfirm}</button>
              </div>
            </div>
          )}
          {note && <span className="status-note" role="status">{note}</span>}
        </div>
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.data}</h2>
        <div className="card stack">
          <span className="text">{synced ? sv.settings.dataSynced : sv.settings.dataLocal}</span>
          {persisted !== null && (
            <span className="hint">{persisted ? sv.settings.storagePersisted : sv.settings.storageNotPersisted}</span>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="h2">{sv.settings.feedback}</h2>
        <FeedbackSection />
      </section>
      </div>
    </>
  );
}

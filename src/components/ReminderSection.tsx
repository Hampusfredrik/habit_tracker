import { useEffect, useId, useRef, useState } from 'react';
import { sv } from '../i18n/sv';
import { useSyncStatus } from '../sync/controller';
import { enableDevice, loadReminder, pushSupport, removeReminder, setReminder, type EnableResult, type ReminderResult } from '../push/push';
import { Switch } from './RoutineSheet';

interface Props {
  /** The saved routine; missing while creating one. */
  routineId?: string;
  /** Time to start from when turning it on. */
  defaultTime: string;
  /** While creating: the chosen time (null = off), saved after the routine is. */
  pending?: string | null;
  onPending?: (at: string | null) => void;
}

const SAVE_DELAY_MS = 600;

function noteFor(r: EnableResult | ReminderResult): string {
  return r === 'ok' ? '' : sv.reminder[r];
}

/** "Påminn mig": a push notification at a chosen time, for this person only. */
export function ReminderSection({ routineId, defaultTime, pending = null, onPending }: Props) {
  const ids = useId();
  const st = useSyncStatus();
  const signedIn = st.configured && !!st.email;
  const support = pushSupport();
  // Saved routine: the server's value (undefined while loading).
  const [saved, setSaved] = useState<string | null | undefined>(routineId ? undefined : null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!routineId || !signedIn) return;
    let live = true;
    void loadReminder(routineId).then((v) => {
      if (!live) return;
      if (v === undefined) setNote(sv.reminder.offline);
      setSaved(v ?? null);
    });
    return () => {
      live = false;
    };
  }, [routineId, signedIn]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!st.configured) return null;

  const at = routineId ? saved : pending;
  const on = at != null;

  const toggle = async () => {
    if (busy) return;
    setNote('');
    if (on) {
      if (!routineId) return onPending?.(null);
      setBusy(true);
      const r = await removeReminder(routineId);
      setBusy(false);
      if (r === 'ok') setSaved(null);
      else setNote(noteFor(r));
      return;
    }
    setBusy(true);
    // Straight from the tap: the permission prompt needs the user's gesture.
    const dev = await enableDevice();
    if (dev !== 'ok') {
      setBusy(false);
      return setNote(noteFor(dev));
    }
    if (!routineId) {
      setBusy(false);
      return onPending?.(defaultTime);
    }
    const r = await setReminder(routineId, defaultTime);
    setBusy(false);
    if (r === 'ok') setSaved(defaultTime);
    else setNote(noteFor(r));
  };

  const changeTime = (v: string) => {
    if (!/^\d\d:\d\d$/.test(v)) return;
    setNote('');
    if (!routineId) return onPending?.(v);
    setSaved(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void setReminder(routineId, v).then((r) => setNote(noteFor(r)));
    }, SAVE_DELAY_MS);
  };

  const blocked = !signedIn ? sv.reminder.signInFirst : support === 'ok' ? '' : sv.reminder[support];

  return (
    <div className="group-box">
      <div className="group-row">
        <span className="row-labels">
          <span id={`${ids}-rem`} className="row-label">{sv.reminder.title}</span>
          <span className="hint">{blocked || (saved === undefined ? sv.reminder.loading : sv.reminder.body)}</span>
        </span>
        {!blocked && saved !== undefined && <Switch on={on} labelledBy={`${ids}-rem`} onToggle={() => void toggle()} />}
      </div>
      {!blocked && on && (
        <div className="time-grid">
          <div className="time-field">
            <label htmlFor={`${ids}-at`} className="hint strong">{sv.reminder.time}</label>
            <input id={`${ids}-at`} type="time" className="time-input" value={at ?? ''} onChange={(e) => changeTime(e.target.value)} />
          </div>
        </div>
      )}
      {note && <span className="status-note" role="status">{note}</span>}
    </div>
  );
}

/** After a new routine is saved: turn on the reminder chosen while creating it. */
export async function reminderAfterSave(routineId: string, at: string | null, onToast?: (msg: string) => void): Promise<void> {
  if (!at) return;
  const r = await setReminder(routineId, at);
  onToast?.(r === 'ok' ? sv.reminder.savedNew(at) : sv.reminder[r]);
}

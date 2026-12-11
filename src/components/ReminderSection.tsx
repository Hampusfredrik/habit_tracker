import { useEffect, useId, useRef, useState } from 'react';
import { sv } from '../i18n/sv';
import { useSyncStatus } from '../sync/controller';
import {
  defaultReminder, defaultReminderTime, enableDevice, hasTimes, loadReminder, pushSupport, removeReminder, setReminder,
  type EnableResult, type Reminder, type ReminderResult,
} from '../push/push';
import { Switch } from './RoutineSheet';

interface Props {
  /** The saved routine; missing while creating one. */
  routineId?: string;
  /** The routine's times of day (as currently set in the form), null when it has none. */
  times: string[] | null;
  /** The routine is done more than once a day. */
  multi: boolean;
  /** While creating: the chosen reminder (null = off), saved after the routine is. */
  pending?: Reminder | null;
  onPending?: (r: Reminder | null) => void;
}

const SAVE_DELAY_MS = 600;

function noteFor(r: EnableResult | ReminderResult): string {
  return r === 'ok' ? '' : sv.reminder[r];
}

/**
 * "Påminn mig": a push notification for this person only. By default at the
 * routine's own times (one per time of day); a chosen time is the alternative.
 */
export function ReminderSection({ routineId, times, multi, pending = null, onPending }: Props) {
  const ids = useId();
  const st = useSyncStatus();
  const signedIn = st.configured && !!st.email;
  const support = pushSupport();
  // Saved routine: the server's value (undefined while loading).
  const [saved, setSaved] = useState<Reminder | null | undefined>(routineId ? undefined : null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const timed = hasTimes(times);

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

  const current = routineId ? saved : pending;
  const on = current != null;

  /** Save a change: right away for a saved routine (time edits a moment later), on save for a new one. */
  const apply = async (next: Reminder, delay = false) => {
    setNote('');
    if (!routineId) return onPending?.(next);
    setSaved(next);
    window.clearTimeout(timer.current);
    const run = () => void setReminder(routineId, next.at).then((r) => setNote(noteFor(r)));
    if (delay) timer.current = window.setTimeout(run, SAVE_DELAY_MS);
    else run();
  };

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
    const first = defaultReminder(times);
    if (!routineId) {
      setBusy(false);
      return onPending?.(first);
    }
    const r = await setReminder(routineId, first.at);
    setBusy(false);
    if (r === 'ok') setSaved(first);
    else setNote(noteFor(r));
  };

  const blocked = !signedIn ? sv.reminder.signInFirst : support === 'ok' ? '' : sv.reminder[support];
  const atRoutine = on && current.at === null;
  const customTime = current?.at ?? defaultReminderTime(times);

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
        <div className="reminder-opts">
          {timed && (
            <div className="seg two" role="group" aria-label={sv.reminder.when}>
              <button type="button" aria-pressed={atRoutine} onClick={() => void apply({ at: null })}>
                {multi ? sv.reminder.atRoutineTimes : sv.reminder.atRoutineTime}
              </button>
              <button type="button" aria-pressed={!atRoutine} onClick={() => void apply({ at: customTime })}>
                {sv.reminder.custom}
              </button>
            </div>
          )}
          {atRoutine && timed && <span className="hint">{multi ? sv.reminder.atRoutineTimesHint : sv.reminder.atRoutineTimeHint}</span>}
          {atRoutine && !timed && <span className="hint">{sv.reminder.noTimesLeft}</span>}
          {(!atRoutine || !timed) && (
            <>
              {!timed && !atRoutine && <span className="hint">{sv.reminder.noTimes}</span>}
              {timed && multi && !atRoutine && <span className="hint">{sv.reminder.customOnce(customTime)}</span>}
              <div className="time-grid">
                <div className="time-field">
                  <label htmlFor={`${ids}-at`} className="hint strong">{sv.reminder.time}</label>
                  <input id={`${ids}-at`} type="time" className="time-input" value={customTime}
                    onChange={(e) => /^\d\d:\d\d$/.test(e.target.value) && void apply({ at: e.target.value }, true)} />
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {note && <span className="status-note" role="status">{note}</span>}
    </div>
  );
}

/** After a new routine is saved: turn on the reminder chosen while creating it. */
export async function reminderAfterSave(routineId: string, reminder: Reminder | null, onToast?: (msg: string) => void): Promise<void> {
  if (!reminder) return;
  const r = await setReminder(routineId, reminder.at);
  onToast?.(r === 'ok' ? (reminder.at ? sv.reminder.savedAt(reminder.at) : sv.reminder.savedRoutine) : sv.reminder[r]);
}

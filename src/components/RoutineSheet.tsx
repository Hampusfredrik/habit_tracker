import { useEffect, useId, useState } from 'react';
import type { Routine } from '../db';
import { sv } from '../i18n/sv';
import { WEEKDAY_LETTERS } from '../lib/dates';
import { isPausedNow, ordinal, resizeTimes } from '../lib/routines';
import { deleteRoutine, saveRoutine, type RoutineDraft } from '../data/routines';
import { MinusIcon, SmallPlusIcon } from './Icons';

interface Props {
  /** Routine to edit, or null for a new one. */
  routine: Routine | null;
  today: Date;
  onClose: () => void;
  onSaved?: (id: string, isNew: boolean) => void;
}

const PRESETS: [string, number[]][] = [
  [sv.routines.everyDay, [0, 1, 2, 3, 4, 5, 6]],
  [sv.routines.weekdays, [0, 1, 2, 3, 4]],
  [sv.routines.weekends, [5, 6]],
];

export function draftFrom(r: Routine | null): RoutineDraft & { timeOn: boolean; timeList: string[] } {
  if (!r) return { name: '', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, paused: false, timeOn: false, timeList: ['08:00'] };
  const hasTimes = !!r.times?.length;
  return {
    name: r.name, days: [...r.days], target: r.target, times: r.times, paused: isPausedNow(r),
    timeOn: hasTimes, timeList: resizeTimes(hasTimes ? r.times! : ['08:00'], r.target),
  };
}

export function RoutineSheet({ routine, today, onClose, onSaved }: Props) {
  const ids = useId();
  const [d, setD] = useState(() => draftFrom(routine));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const editing = !!routine;
  const valid = d.name.trim().length > 0 && d.days.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setTarget = (n: number) => {
    const t = Math.min(12, Math.max(1, n));
    setD((x) => ({ ...x, target: t, timeList: resizeTimes(x.timeList, t) }));
  };

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const draft: RoutineDraft = { name: d.name, days: d.days, target: d.target, times: d.timeOn ? d.timeList : null, paused: d.paused };
      const id = await saveRoutine(draft, today, routine?.id);
      onSaved?.(id, !editing);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!routine) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await deleteRoutine(routine.id);
    onClose();
  };

  const title = editing ? sv.sheet.editRoutine : sv.sheet.newRoutine;

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{title}</h2>
          <button type="button" className="link-btn" onClick={onClose}>{sv.sheet.cancel}</button>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-name`} className="label">{sv.sheet.name}</label>
          <input id={`${ids}-name`} className="input" type="text" value={d.name} placeholder={sv.sheet.namePlaceholder}
            enterKeyHint="done" autoComplete="off" onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>

        <div className="field">
          <span id={`${ids}-repeat`} className="label">{sv.sheet.repeatOn}</span>
          <div className="day-toggles" role="group" aria-labelledby={`${ids}-repeat`}>
            {WEEKDAY_LETTERS.map((l, i) => {
              const on = d.days.includes(i);
              return (
                <button key={i} type="button" className="day-toggle" aria-pressed={on} aria-label={sv.routines.longDays[i]}
                  onClick={() => setD({ ...d, days: on ? d.days.filter((x) => x !== i) : [...d.days, i] })}>
                  {l}
                </button>
              );
            })}
          </div>
          <div className="presets">
            {PRESETS.map(([label, days]) => (
              <button key={label} type="button" className="preset" onClick={() => setD({ ...d, days: [...days] })}>{label}</button>
            ))}
          </div>
        </div>

        <div className="group-box">
          <div className="group-row">
            <span className="row-labels">
              <span className="row-label">{sv.sheet.timesPerDay}</span>
              <span className="hint">{d.target > 1 ? sv.sheet.targetHintMany(d.target) : sv.sheet.targetHintOne}</span>
            </span>
            <div className="stepper">
              <button type="button" className="step-btn" aria-label={sv.sheet.fewer} disabled={d.target <= 1} onClick={() => setTarget(d.target - 1)}><MinusIcon /></button>
              <span className="step-val" aria-live="polite">{d.target}</span>
              <button type="button" className="step-btn" aria-label={sv.sheet.more} disabled={d.target >= 12} onClick={() => setTarget(d.target + 1)}><SmallPlusIcon /></button>
            </div>
          </div>
          <div className="divider" />
          <div className="group-row">
            <span className="row-labels">
              <span id={`${ids}-time`} className="row-label">{d.target > 1 ? sv.sheet.setTimes : sv.sheet.setTime}</span>
              <span className="hint">{sv.sheet.optional}</span>
            </span>
            <Switch on={d.timeOn} labelledBy={`${ids}-time`} onToggle={() => setD({ ...d, timeOn: !d.timeOn })} />
          </div>
          {d.timeOn && (
            <div className="time-grid">
              {d.timeList.map((v, i) => (
                <div key={i} className="time-field">
                  <label htmlFor={`${ids}-t${i}`} className="hint strong">{d.target > 1 ? ordinal(i + 1) : sv.sheet.time}</label>
                  <input id={`${ids}-t${i}`} type="time" className="time-input" value={v}
                    onChange={(e) => { const next = [...d.timeList]; next[i] = e.target.value; setD({ ...d, timeList: next }); }} />
                </div>
              ))}
            </div>
          )}
        </div>

        {editing && (
          <div className="group-box">
            <div className="group-row">
              <span className="row-labels">
                <span id={`${ids}-pause`} className="row-label">{sv.sheet.pause}</span>
                <span className="hint">{sv.sheet.pauseHint}</span>
              </span>
              <Switch on={d.paused} labelledBy={`${ids}-pause`} onToggle={() => setD({ ...d, paused: !d.paused })} />
            </div>
          </div>
        )}

        <button type="button" className="btn-primary" disabled={!valid || busy} onClick={save}>
          {editing ? sv.sheet.saveChanges : sv.sheet.addRoutine}
        </button>
        {editing && (
          <button type="button" className="btn-danger-link" onClick={remove}>
            {confirmDelete ? sv.sheet.confirmDelete : sv.sheet.deleteRoutine}
          </button>
        )}
      </div>
    </div>
  );
}

export function Switch({ on, labelledBy, onToggle }: { on: boolean; labelledBy: string; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-labelledby={labelledBy} className="switch" onClick={onToggle}>
      <span className="track"><span className="knob" /></span>
    </button>
  );
}

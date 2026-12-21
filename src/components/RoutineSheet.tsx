import { useEffect, useId, useState } from 'react';
import type { CheckMode, Routine, TimeOverride } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, dayKey, formatLongDate, WEEKDAY_LETTERS } from '../lib/dates';
import { isPausedNow, ordinal, parseDay, resizeTimes, startDay } from '../lib/routines';
import { deleteRoutine, restoreRoutine, saveRoutine, useSteps, type RoutineDraft, type StepDraft } from '../data/routines';
import { showToast } from '../lib/toast';
import { MinusIcon, SmallPlusIcon } from './Icons';
import { ShareSection, shareAfterSave } from './ShareSection';
import { ReminderSection, reminderAfterSave } from './ReminderSection';
import type { Reminder } from '../push/push';

type Draft = RoutineDraft & { timeOn: boolean; timeList: string[]; overrides: TimeOverride[] };

interface Props {
  /** Routine to edit, or null for a new one. */
  routine: Routine | null;
  today: Date;
  initialName?: string;
  onClose: () => void;
  onSaved?: (id: string, isNew: boolean) => void;
  /** Short messages after saving (sharing a new routine). */
  onToast?: (msg: string) => void;
}

const PRESETS: [string, number[]][] = [
  [sv.routines.everyDay, [0, 1, 2, 3, 4, 5, 6]],
  [sv.routines.weekdays, [0, 1, 2, 3, 4]],
  [sv.routines.weekends, [5, 6]],
];

export function draftFrom(r: Routine | null): Draft {
  if (!r) return { name: '', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, paused: false, timeOn: false, timeList: ['08:00'], overrides: [] };
  const hasTimes = !!r.times?.length;
  return {
    name: r.name, days: [...r.days], target: r.target, times: r.times, paused: isPausedNow(r),
    timeOn: hasTimes, timeList: resizeTimes(hasTimes ? r.times! : ['08:00'], r.target),
    overrides: (r.time_overrides ?? []).map((o) => ({ days: [...o.days], times: resizeTimes(o.times, r.target) })),
  };
}

/** Weekdays a new exception can take: the routine's days not used by another exception. */
function freeDays(d: Draft, except = -1): number[] {
  const used = new Set(d.overrides.flatMap((o, i) => (i === except ? [] : o.days)));
  return d.days.filter((x) => !used.has(x));
}

export function RoutineSheet({ routine, today, initialName = '', onClose, onSaved, onToast }: Props) {
  const ids = useId();
  const [d, setD] = useState<Draft>(() => ({ ...draftFrom(routine), ...(routine ? {} : { name: initialName }) }));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<CheckMode>(routine?.check_mode ?? 'shared');
  const [pending, setPending] = useState<string[]>([]);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  // Delrutiner: null until the saved ones have loaded.
  const allSteps = useSteps();
  const [steps, setSteps] = useState<StepDraft[] | null>(routine ? null : []);
  useEffect(() => {
    if (steps === null && routine && allSteps) setSteps((allSteps.get(routine.id) ?? []).map((r) => ({ id: r.id, name: r.name })));
  }, [steps, routine, allSteps]);
  const hasSteps = !!steps?.some((s) => s.name.trim());
  const setStepAt = (i: number, name: string) => setSteps((x) => (x ?? []).map((s, j) => (j === i ? { ...s, name } : s)));
  const editing = !!routine;
  // Start date: for a new routine, or one that hasn't started yet.
  const todayKey = dayKey(today);
  const savedStart = routine ? startDay(routine) : null;
  const canStart = !editing || (savedStart !== null && savedStart > todayKey);
  const [start, setStart] = useState(() => (savedStart && savedStart > todayKey ? savedStart : todayKey));
  const later = start > todayKey;
  const valid = d.name.trim().length > 0 && d.days.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setTarget = (n: number) => {
    const t = Math.min(12, Math.max(1, n));
    setD((x) => ({
      ...x, target: t, timeList: resizeTimes(x.timeList, t),
      overrides: x.overrides.map((o) => ({ ...o, times: resizeTimes(o.times, t) })),
    }));
  };

  // A routine with delrutiner is done once a day.
  useEffect(() => {
    if (hasSteps && d.target !== 1) setTarget(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSteps, d.target]);

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const draft: RoutineDraft = {
        name: d.name, days: d.days, target: d.target, times: d.timeOn ? d.timeList : null, overrides: d.overrides, paused: d.paused,
        checkMode: mode,
        ...(steps ? { steps } : {}),
        ...(canStart ? { startsOn: later ? start : null } : {}),
      };
      const id = await saveRoutine(draft, today, routine?.id);
      onSaved?.(id, !editing);
      onClose();
      void (async () => {
        await shareAfterSave('routine', id, pending, onToast);
        if (!editing) await reminderAfterSave(id, reminder, onToast);
      })();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!routine) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await deleteRoutine(routine.id);
    onClose();
    const id = routine.id;
    showToast(sv.undo.deleted(routine.name), { label: sv.undo.undo, run: () => restoreRoutine(id) });
  };

  const title = editing ? sv.sheet.editRoutine : sv.sheet.newRoutine;

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        {/* Cancel and save at the top too, so saving never needs a scroll to the bottom. */}
        <div className="sheet-bar">
          <button type="button" className="link-btn" onClick={onClose}>{sv.sheet.cancel}</button>
          <button type="button" className="link-btn strong" disabled={!valid || busy} onClick={save}>{editing ? sv.sheet.save : sv.sheet.add}</button>
        </div>
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{title}</h2>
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
              <span className="row-label">{sv.sheet.stepsTitle}</span>
              <span className="hint">{hasSteps ? sv.sheet.stepsHint : sv.sheet.stepsEmpty}</span>
            </span>
          </div>
          <div className="steps-edit">
            {(steps ?? []).map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="step-edit">
                <input className="input small" type="text" value={s.name} placeholder={sv.sheet.stepPlaceholder} aria-label={sv.sheet.stepLabel(i + 1)}
                  enterKeyHint="done" autoComplete="off" maxLength={200} onChange={(e) => setStepAt(i, e.target.value)} />
                <button type="button" className="icon-btn outline" aria-label={sv.sheet.removeStep(s.name.trim())}
                  onClick={() => setSteps((x) => (x ?? []).filter((_, j) => j !== i))}>
                  <MinusIcon />
                </button>
              </div>
            ))}
            {steps && (
              <button type="button" className="add-dashed" onClick={() => setSteps((x) => [...(x ?? []), { name: '' }])}>
                <SmallPlusIcon /> {sv.sheet.addStep}
              </button>
            )}
          </div>
        </div>

        {canStart && (
          <div className="group-box">
            <div className="group-row">
              <span className="row-labels">
                <label htmlFor={`${ids}-start`} className="row-label">{sv.sheet.start}</label>
                <span className="hint">{later ? sv.sheet.startLater(capitalize(formatLongDate(parseDay(start)))) : sv.sheet.startNow}</span>
              </span>
              <input id={`${ids}-start`} type="date" className="input small start-input" value={start} min={todayKey}
                onChange={(e) => setStart(e.target.value && e.target.value >= todayKey ? e.target.value : todayKey)} />
            </div>
          </div>
        )}

        <div className="group-box">
          <div className="group-row">
            <span className="row-labels">
              <span className="row-label">{sv.sheet.timesPerDay}</span>
              <span className="hint">{hasSteps ? sv.sheet.onceWithSteps : d.target > 1 ? sv.sheet.targetHintMany(d.target) : sv.sheet.targetHintOne}</span>
            </span>
            {!hasSteps && <div className="stepper">
              <button type="button" className="step-btn" aria-label={sv.sheet.fewer} disabled={d.target <= 1} onClick={() => setTarget(d.target - 1)}><MinusIcon /></button>
              <span className="step-val" aria-live="polite">{d.target}</span>
              <button type="button" className="step-btn" aria-label={sv.sheet.more} disabled={d.target >= 12} onClick={() => setTarget(d.target + 1)}><SmallPlusIcon /></button>
            </div>}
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
          {d.timeOn && (
            <>
              <div className="divider" />
              <div className="overrides">
                <span className="row-labels">
                  <span className="row-label">{sv.sheet.overridesTitle}</span>
                  <span className="hint">{sv.sheet.overridesHint}</span>
                </span>
                {d.overrides.map((o, oi) => {
                  const free = freeDays(d, oi);
                  const setO = (patch: Partial<TimeOverride>) =>
                    setD({ ...d, overrides: d.overrides.map((x, j) => (j === oi ? { ...x, ...patch } : x)) });
                  return (
                    <div key={oi} className="override">
                      <div className="day-toggles small" role="group" aria-label={sv.sheet.overrideDays(oi + 1)}>
                        {WEEKDAY_LETTERS.map((l, i) => {
                          const on = o.days.includes(i);
                          const can = on || free.includes(i);
                          return (
                            <button key={i} type="button" className="day-toggle" aria-pressed={on} disabled={!can} aria-label={sv.routines.longDays[i]}
                              onClick={() => setO({ days: on ? o.days.filter((x) => x !== i) : [...o.days, i] })}>
                              {l}
                            </button>
                          );
                        })}
                      </div>
                      <div className="time-grid flush">
                        {o.times.map((v, i) => (
                          <div key={i} className="time-field">
                            <label htmlFor={`${ids}-o${oi}-t${i}`} className="hint strong">{d.target > 1 ? ordinal(i + 1) : sv.sheet.time}</label>
                            <input id={`${ids}-o${oi}-t${i}`} type="time" className="time-input" value={v}
                              onChange={(e) => { const next = [...o.times]; next[i] = e.target.value; setO({ times: next }); }} />
                          </div>
                        ))}
                      </div>
                      <button type="button" className="text-btn danger" onClick={() => setD({ ...d, overrides: d.overrides.filter((_, j) => j !== oi) })}>
                        {sv.sheet.removeOverride}
                      </button>
                    </div>
                  );
                })}
                {freeDays(d).length > 0 && (
                  <button type="button" className="add-dashed" onClick={() => {
                    const free = freeDays(d);
                    const weekend = free.filter((x) => x >= 5);
                    setD({ ...d, overrides: [...d.overrides, { days: weekend.length ? weekend : [], times: [...d.timeList] }] });
                  }}>
                    <SmallPlusIcon /> {sv.sheet.addOverride}
                  </button>
                )}
              </div>
            </>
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

        <ReminderSection routineId={routine?.id} times={d.timeOn ? d.timeList : null} multi={d.target > 1}
          pending={reminder} onPending={setReminder} />

        <ShareSection kind="routine" itemId={routine?.id} pending={pending} onPending={setPending} mode={mode} onMode={setMode} />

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

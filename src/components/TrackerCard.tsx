import { useId, useState } from 'react';
import type { Entry, Tracker, Variable } from '../db';
import { sv } from '../i18n/sv';
import { SharedTag } from './SharedInSheet';
import { personName, useContacts } from '../sync/contacts';
import { useMyUserId, useSharedPeople } from '../sync/controller';
import { whoLanes } from '../lib/who';
import { dayKey, formatLongDate, formatTime, fromDayAndTime, isSameDay } from '../lib/dates';
import {
  ago, binaryLabel, choicesOf, dayPercent, entryLabel, fmtDur, formatNumber, logTime, onColor, toVal, typeTag, type Val,
  amountOf, countQty, MAX_QTY,
} from '../lib/trackers';
import { addEntry, deleteEntry, restoreEntry, startTimer, stopTimer, timerKey, updateEntry, type Timers } from '../data/trackers';
import { showToast } from '../lib/toast';
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, MinusIcon, PencilIcon, SmallPlusIcon, StopIcon, TimerIcon } from './Icons';

export interface TrackerData {
  tracker: Tracker;
  vars: Variable[]; // active (not archived), in order
  allVars: Variable[]; // including archived, for labels of old entries
  entries: Entry[]; // this tracker's entries, oldest first
  colorOf: (variableId: string) => string;
}

interface Props extends TrackerData {
  selected: Date;
  now: number;
  timers: Timers;
  onEdit: () => void;
  /** Minimised to one row (the Trackers list only). */
  collapsed?: boolean;
  onToggle?: () => void;
}

const WHENS = [0, 5, 15, 30];

export function lastLabelFor(d: TrackerData, selected: Date, now: number): string {
  const isToday = isSameDay(selected, new Date(now));
  if (isToday) {
    const last = d.entries[d.entries.length - 1];
    return last ? sv.trackers.last(formatTime(new Date(last.at)), entryLabel(last, d.allVars), ago(Date.parse(last.at), now)) : sv.trackers.nothingYet;
  }
  const key = dayKey(selected);
  const day = d.entries.filter((e) => dayKey(new Date(e.at)) === key);
  const last = day[day.length - 1];
  return last ? sv.trackers.lastThatDay(formatTime(new Date(last.at)), entryLabel(last, d.allVars)) : sv.trackers.nothingThisDay;
}

export function dayEntries(entries: Entry[], selected: Date): Entry[] {
  const key = dayKey(selected);
  return entries.filter((e) => dayKey(new Date(e.at)) === key);
}

export function TrackerCard(p: Props) {
  const ids = useId();
  const { tracker: tr, vars, entries, selected, now, timers } = p;
  const isToday = isSameDay(selected, new Date(now));
  const day = dayEntries(entries, selected);
  const combine = tr.combine && vars.length > 1;

  const [backdate, setBackdate] = useState(0);
  const [pending, setPending] = useState<{ varId: string; value: string } | null>(null);
  const [combo, setCombo] = useState<Record<string, string | true>>({});
  const [showLog, setShowLog] = useState(false);
  const [edit, setEdit] = useState<{ id: string; date: string; time: string; value: string; note: string } | null>(null);

  const at = () => logTime(selected, new Date(), backdate);
  const log = async (vals: Record<string, Val>) => {
    await addEntry(tr.id, at(), vals);
    setBackdate(0);
  };

  const lastOf = (vid: string) => {
    for (let i = entries.length - 1; i >= 0; i--) if (vid in entries[i].vals) return entries[i];
    return null;
  };
  const countOf = (v: Variable) => day.reduce((a, e) => a + amountOf(v, e.vals[v.id]), 0);
  const sub = (v: Variable) => {
    const tag = typeTag(v);
    const last = lastOf(v.id);
    // Today: how long ago. Another day: when that day (the count is already on the right).
    const lastThatDay = [...day].reverse().find((e) => v.id in e.vals);
    const when = isToday
      ? (last ? sv.trackers.lastAgo(ago(Date.parse(last.at), now)) : sv.trackers.notYet)
      : lastThatDay ? sv.trackers.lastAt(formatTime(new Date(lastThatDay.at))) : sv.trackers.notThatDay;
    return (tag ? `${tag} · ` : '') + when;
  };

  const tapVariable = async (v: Variable) => {
    if (v.type === 'count') return log({ [v.id]: true });
    // Another day: a stopwatch makes no sense, so type the minutes instead.
    if (v.type === 'duration' && isToday) {
      const k = timerKey(tr.id, v.id);
      if (timers[k] !== undefined) await stopTimer(tr.id, v.id, Date.now());
      else await startTimer(tr.id, v.id, Date.now() - backdate * 60000);
      setBackdate(0);
      return;
    }
    setPending(pending?.varId === v.id ? null : { varId: v.id, value: '' });
  };

  // Combined entry
  const picked = vars.filter((v) => v.id in combo);
  const comboVals: Record<string, Val> = {};
  let comboOk = picked.length > 0;
  for (const v of picked) {
    const val = toVal(v, combo[v.id] as string | true);
    if (val === null) comboOk = false;
    else comboVals[v.id] = val;
  }

  // Pending single value
  const pv = pending ? vars.find((v) => v.id === pending.varId) : undefined;
  const pChoices = pv ? choicesOf(pv) : null;
  const pVal = pv && !pChoices ? toVal(pv, pending!.value) : null;

  const timeline = [...day].sort((a, b) => a.at.localeCompare(b.at));
  // Shared tracker: one lane per person, and their name in the log.
  const others = useSharedPeople()[tr.id];
  const me = useMyUserId();
  const contacts = useContacts();
  const lanes = others ? whoLanes(timeline, me, others, { me: sv.trackers.you, other: sv.routines.someone, of: (x) => personName(contacts, x.email) }) : null;
  const whoOf = (e: Entry) => lanes?.find((l) => l.entries.includes(e))?.label ?? null;
  const tick = (e: Entry) => {
    const keys = Object.keys(e.vals);
    return <span key={e.id} className="tick" style={{ left: `${dayPercent(new Date(e.at))}%`, background: keys.length > 1 ? 'var(--ink)' : p.colorOf(keys[0]) }} />;
  };
  const nowMark = isToday && <span className="now-mark" style={{ left: `${dayPercent(new Date(now))}%` }} />;
  const axis = <div className="timeline-axis" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>;
  const logList = [...day].sort((a, b) => b.at.localeCompare(a.at));

  const openEdit = (e: Entry) => {
    if (edit?.id === e.id) return setEdit(null);
    const keys = Object.keys(e.vals);
    const single = keys.length === 1 ? p.allVars.find((v) => v.id === keys[0]) : undefined;
    const raw = single ? e.vals[single.id] : undefined;
    setEdit({
      id: e.id,
      date: dayKey(new Date(e.at)),
      time: formatTime(new Date(e.at)),
      value: raw === undefined || raw === true ? '' : typeof raw === 'number' ? formatNumber(raw).replace(/\s/g, '') : raw,
      note: e.note ?? '',
    });
  };

  const saveEdit = async (e: Entry) => {
    if (!edit) return;
    const d = new Date(e.at);
    // A new date or time; an unusable one keeps what was there. Never in the future.
    const picked = fromDayAndTime(edit.date, edit.time) ?? fromDayAndTime(dayKey(d), edit.time) ?? d;
    const newAt = picked.getTime() > Date.now() ? d : picked;
    const keys = Object.keys(e.vals);
    let vals = e.vals;
    if (keys.length === 1) {
      const v = p.allVars.find((x) => x.id === keys[0]);
      if (v && v.type !== 'count') {
        const val = toVal(v, edit.value);
        if (val !== null) vals = { [v.id]: val };
      }
    }
    await updateEntry(e.id, { at: newAt.toISOString(), vals, note: edit.note.trim() || null });
    setEdit(null);
    if (picked.getTime() > Date.now()) showToast(sv.trackers.notFuture);
    else if (!isSameDay(newAt, d)) showToast(sv.trackers.movedTo(formatLongDate(newAt)));
  };

  if (p.collapsed) {
    return (
      <div className="card tracker-compact-wrap tracker-collapsed">
        <button type="button" className="tracker-compact" aria-expanded={false} aria-label={sv.trackers.expandAria(tr.name)} onClick={p.onToggle}>
          <span className="tc-title grow">
            <span className="tc-name">{tr.name}<SharedTag item={tr} shared={!!others} /></span>
            <span className="tc-last">{lastLabelFor(p, selected, now)}</span>
          </span>
          <span className="tc-count">
            <span className="tc-num">{day.length}</span>
            <span className="tc-day">{isToday ? sv.trackers.today : sv.trackers.thisDay}</span>
          </span>
          <span className="chev"><ChevronDownIcon /></span>
        </button>
      </div>
    );
  }

  return (
    <div className="card tracker-card">
      <div className="tc-head">
        <div className="tc-title">
          <span className="tc-name">{tr.name}<SharedTag item={tr} shared={!!others} /></span>
          <span className="tc-last">{lastLabelFor(p, selected, now)}</span>
        </div>
        <div className="tc-right">
          <div className="tc-count">
            <span className="tc-num">{day.length}</span>
            <span className="tc-day">{isToday ? sv.trackers.today : sv.trackers.thisDay}</span>
          </div>
          <button type="button" className="edit-btn tc-edit" aria-label={sv.trackers.editAria(tr.name)} onClick={p.onEdit}><PencilIcon /></button>
          {p.onToggle && (
            <button type="button" className="edit-btn tc-edit" aria-expanded={true} aria-label={sv.trackers.collapseAria(tr.name)} onClick={p.onToggle}><ChevronDownIcon rotate={180} /></button>
          )}
        </div>
      </div>

      {lanes ? (
        <div className="timeline-wrap lanes">
          {lanes.map((l) => (
            <div key={l.key} className="lane">
              <span className="lane-label">{l.label}</span>
              <div className="timeline lane-line" role="img"
                aria-label={sv.trackers.laneAria(l.label, l.entries.length, l.entries[0] && formatTime(new Date(l.entries[0].at)), l.entries.length ? formatTime(new Date(l.entries[l.entries.length - 1].at)) : undefined)}>
                {l.entries.map(tick)}
                {nowMark}
              </div>
            </div>
          ))}
          <div className="lane"><span className="lane-label" aria-hidden="true" />{axis}</div>
        </div>
      ) : (
        <div className="timeline-wrap">
          <div className="timeline" role="img"
            aria-label={sv.trackers.timelineAria(timeline.length, timeline[0] && formatTime(new Date(timeline[0].at)), timeline.length ? formatTime(new Date(timeline[timeline.length - 1].at)) : undefined)}>
            {timeline.map(tick)}
            {nowMark}
          </div>
          {axis}
        </div>
      )}

      <div className="whens" role="group" aria-label={sv.trackers.whenAria}>
        <span className="whens-label">{sv.trackers.when}</span>
        {WHENS.map((m) => (
          <button key={m} type="button" className="when" aria-pressed={backdate === m} aria-label={m ? sv.trackers.whenAgoAria(m) : undefined} onClick={() => setBackdate(m)}>
            {m === 0 ? (isToday ? sv.trackers.whenNow : sv.trackers.whenAt(formatTime(new Date(now)))) : sv.trackers.whenAgo(m)}
          </button>
        ))}
      </div>

      {combine ? (
        <div className="combo">
          <span className="hint">{sv.trackers.comboHint}</span>
          <div className="var-list" role="group" aria-label={sv.trackers.comboAria}>
            {vars.map((v) => {
              const on = v.id in combo;
              const col = p.colorOf(v.id);
              return (
                <button key={v.id} type="button" className="var-row" aria-pressed={on} aria-label={v.label}
                  style={on ? { background: col, borderColor: col, color: onColor(col) } : undefined}
                  onClick={() => {
                    const c = { ...combo };
                    if (on) delete c[v.id];
                    else c[v.id] = v.type === 'count' ? true : '';
                    setCombo(c);
                  }}>
                  <span className="var-box" aria-hidden="true" style={{ borderColor: on ? 'currentColor' : col }}>{on && <CheckIcon size={16} />}</span>
                  <span className="var-text">
                    <span className="var-label">{v.label}</span>
                    <span className="var-sub" style={on ? { color: 'inherit' } : undefined}>{sub(v)}</span>
                  </span>
                  <span className="var-count">{countOf(v)}</span>
                </button>
              );
            })}
          </div>
          {picked.map((v) => {
            const choices = choicesOf(v);
            const fid = `${ids}-c-${v.id}`;
            if (v.type === 'count') {
              const q = countQty(comboVals[v.id]);
              const setQ = (n: number) => setCombo({ ...combo, [v.id]: String(Math.min(MAX_QTY, Math.max(1, n))) });
              return (
                <div key={v.id} className="qty-row">
                  <span id={fid} className="label">{v.label}</span>
                  <div className="stepper" role="group" aria-labelledby={fid}>
                    <button type="button" className="step-btn" aria-label={sv.trackers.qtyLess(v.label)} disabled={q <= 1} onClick={() => setQ(q - 1)}><MinusIcon /></button>
                    <span className="step-val" aria-live="polite">{sv.trackers.qty(q)}</span>
                    <button type="button" className="step-btn" aria-label={sv.trackers.qtyMore(v.label)} disabled={q >= MAX_QTY} onClick={() => setQ(q + 1)}><SmallPlusIcon /></button>
                  </div>
                </div>
              );
            }
            return (
              <div key={v.id} className="field">
                <label htmlFor={fid} className="label">
                  {v.label}{v.type === 'duration' ? sv.trackers.minutesSuffix : v.type === 'number' && v.unit ? sv.trackers.unitSuffix(v.unit) : ''}
                </label>
                {choices ? (
                  <div id={fid} role="group" className="choices" style={{ gridTemplateColumns: `repeat(${Math.min(choices.length, 3)}, minmax(0,1fr))` }}>
                    {choices.map((c) => (
                      <button key={c} type="button" className="choice" aria-pressed={combo[v.id] === c} onClick={() => setCombo({ ...combo, [v.id]: c })}>
                        {v.type === 'binary' ? binaryLabel(c) : c}
                      </button>
                    ))}
                  </div>
                ) : (
                  <input id={fid} className="input small" type="text" inputMode={v.type === 'text' ? 'text' : 'decimal'} autoComplete="off"
                    value={String(combo[v.id] ?? '')} placeholder={v.type === 'text' ? sv.trackers.writeNote : sv.trackers.amount}
                    onChange={(e) => setCombo({ ...combo, [v.id]: e.target.value })} />
                )}
              </div>
            );
          })}
          <button type="button" className="btn-primary small" disabled={!comboOk}
            onClick={async () => { if (!comboOk) return; await log(comboVals); setCombo({}); }}>
            {picked.length ? sv.trackers.comboLog(picked.map((v) => v.label + (v.type === 'count' && countQty(comboVals[v.id]) > 1 ? ` ×${countQty(comboVals[v.id])}` : ''))) : sv.trackers.comboPick}
          </button>
        </div>
      ) : (
        <div className="var-list">
          {vars.map((v) => {
            const col = p.colorOf(v.id);
            const start = timers[timerKey(tr.id, v.id)];
            const running = v.type === 'duration' && start !== undefined;
            const fg = onColor(col);
            return (
              <button key={v.id} type="button" className="var-row"
                aria-label={running ? sv.trackers.stopAria(v.label) : v.type === 'duration' && isToday ? sv.trackers.startAria(v.label) : sv.trackers.logAria(v.label)}
                aria-expanded={v.type !== 'count' && !(v.type === 'duration' && isToday) ? pending?.varId === v.id : undefined}
                style={running ? { background: col, borderColor: col, color: fg } : undefined}
                onClick={() => void tapVariable(v)}>
                <span className="var-icon" aria-hidden="true" style={running ? { background: 'rgba(255,255,255,0.22)', color: fg } : { background: col, color: onColor(col) }}>
                  {running ? <StopIcon /> : v.type === 'duration' && isToday ? <TimerIcon /> : <SmallPlusIcon />}
                </span>
                <span className="var-text">
                  <span className="var-label">{v.label}</span>
                  <span className="var-sub" style={running ? { color: 'inherit' } : undefined}>{running ? sv.trackers.running : sub(v)}</span>
                </span>
                <span className="var-count">{running ? fmtDur(now - start) : countOf(v)}</span>
              </button>
            );
          })}
        </div>
      )}

      {pv && !combine && (
        <div className="pending" style={{ borderColor: p.colorOf(pv.id) }}>
          <label htmlFor={`${ids}-pending`} className="label">
            {pv.label}{pChoices ? sv.trackers.pickOne : pv.type === 'text' ? sv.trackers.noteSuffix : pv.type === 'duration' ? sv.trackers.minutesSuffix : sv.trackers.howMuch}
          </label>
          {pChoices ? (
            <div id={`${ids}-pending`} role="group" className="choices" style={{ gridTemplateColumns: `repeat(${Math.min(pChoices.length, 3)}, minmax(0,1fr))` }}>
              {pChoices.map((c) => (
                <button key={c} type="button" className="choice" style={{ borderColor: p.colorOf(pv.id) }}
                  onClick={async () => { await log({ [pv.id]: c }); setPending(null); }}>
                  {pv.type === 'binary' ? binaryLabel(c) : c}
                </button>
              ))}
            </div>
          ) : (
            <div className="pending-input">
              <input id={`${ids}-pending`} className="input small" type="text" autoFocus autoComplete="off"
                inputMode={pv.type === 'text' ? 'text' : 'decimal'} value={pending!.value}
                placeholder={pv.type === 'text' ? sv.trackers.writeNote : sv.trackers.amount}
                onChange={(e) => setPending({ varId: pv.id, value: e.target.value })}
                onKeyDown={async (e) => { if (e.key === 'Enter' && pVal !== null) { await log({ [pv.id]: pVal }); setPending(null); } }} />
              {pv.type === 'number' && pv.unit && <span className="unit">{pv.unit}</span>}
            </div>
          )}
          <div className="pending-actions" style={{ gridTemplateColumns: pChoices ? '1fr' : '1fr 1fr' }}>
            <button type="button" className="btn-secondary" onClick={() => setPending(null)}>{sv.trackers.cancel}</button>
            {!pChoices && (
              <button type="button" className="btn-primary small" disabled={pVal === null}
                onClick={async () => { if (pVal === null) return; await log({ [pv.id]: pVal }); setPending(null); }}>
                {sv.trackers.log}
              </button>
            )}
          </div>
        </div>
      )}

      {day.length > 0 ? (
        <div className="log">
          <button type="button" className="log-toggle" aria-expanded={showLog} onClick={() => setShowLog((v) => !v)}>
            <span>{isToday ? sv.trackers.todaysLog : sv.trackers.dayLog}</span>
            <span className="log-toggle-action">{showLog ? sv.trackers.hide : sv.trackers.show(day.length)}<ChevronDownIcon rotate={showLog ? 180 : 0} /></span>
          </button>
          {showLog && logList.map((e) => {
            const keys = Object.keys(e.vals);
            const single = keys.length === 1 ? p.allVars.find((v) => v.id === keys[0]) : undefined;
            const label = entryLabel(e, p.allVars);
            const time = formatTime(new Date(e.at));
            const editing = edit?.id === e.id;
            const who = whoOf(e);
            const choices = single ? choicesOf(single) : null;
            const hasInput = !!single && (single.type === 'number' || single.type === 'duration' || (single.type === 'text') || (single.type === 'ordinal' && !choices));
            return (
              <div key={e.id} className="log-item">
                <button type="button" className="log-row" aria-label={sv.trackers.entryAria(who ? `${label}, ${who}` : label, time)} aria-expanded={editing} onClick={() => openEdit(e)}>
                  <span className="log-time">{time}</span>
                  <span className="log-dot" style={{ background: keys.length > 1 ? 'var(--ink)' : p.colorOf(keys[0]) }} />
                  <span className="log-text">
                    <span className="log-label">{label}</span>
                    {who && <span className="log-who">{who}</span>}
                    {e.note && <span className="log-note">{e.note}</span>}
                  </span>
                  <span className="log-pencil"><PencilIcon /></span>
                </button>
                {editing && edit && (
                  <div className="entry-editor">
                    <div className="editor-row">
                      <div className="editor-field grow">
                        <label htmlFor={`${ids}-ed-${e.id}`} className="hint strong">{sv.trackers.date}</label>
                        <input id={`${ids}-ed-${e.id}`} type="date" className="input small" value={edit.date} max={dayKey(new Date(now))}
                          onChange={(ev) => setEdit({ ...edit, date: ev.target.value })} />
                      </div>
                      <div className="editor-field time">
                        <label htmlFor={`${ids}-et-${e.id}`} className="hint strong">{sv.trackers.time}</label>
                        <input id={`${ids}-et-${e.id}`} type="time" className="input small" value={edit.time} onChange={(ev) => setEdit({ ...edit, time: ev.target.value })} />
                      </div>
                    </div>
                    <div className="editor-row">
                      {single && hasInput && (
                        <div className="editor-field grow">
                          <label htmlFor={`${ids}-ev-${e.id}`} className="hint strong">
                            {single.type === 'duration' ? sv.trackers.minutes : single.type === 'number' ? sv.trackers.amount + (single.unit ? sv.trackers.unitSuffix(single.unit) : '') : sv.trackers.text}
                          </label>
                          <input id={`${ids}-ev-${e.id}`} className="input small" type="text" autoComplete="off"
                            inputMode={single.type === 'text' || single.type === 'ordinal' ? 'text' : 'decimal'}
                            value={edit.value} onChange={(ev) => setEdit({ ...edit, value: ev.target.value })} />
                        </div>
                      )}
                      {single && choices && (
                        <div className="editor-field grow">
                          <label htmlFor={`${ids}-ev-${e.id}`} className="hint strong">{sv.trackers.value}</label>
                          <select id={`${ids}-ev-${e.id}`} className="input small" value={edit.value} onChange={(ev) => setEdit({ ...edit, value: ev.target.value })}>
                            {(choices.includes(edit.value) || !edit.value ? choices : [edit.value, ...choices]).map((c) => (
                              <option key={c} value={c}>{single.type === 'binary' ? binaryLabel(c) : c}</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <div className="editor-field">
                      <label htmlFor={`${ids}-en-${e.id}`} className="hint strong">{sv.trackers.note}</label>
                      <input id={`${ids}-en-${e.id}`} className="input small" type="text" autoComplete="off" value={edit.note}
                        placeholder={sv.trackers.notePlaceholder} onChange={(ev) => setEdit({ ...edit, note: ev.target.value })} />
                    </div>
                    <div className="editor-actions">
                      <button type="button" className="btn-danger" onClick={async () => { await deleteEntry(e.id); setEdit(null); showToast(sv.undo.entryDeleted, { label: sv.undo.undo, run: () => restoreEntry(e.id) }); }}>{sv.trackers.delete}</button>
                      <button type="button" className="btn-secondary" onClick={() => setEdit(null)}>{sv.trackers.cancel}</button>
                      <button type="button" className="btn-primary small" onClick={() => void saveEdit(e)}>{sv.trackers.save}</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <span className="tc-spacer" />
      )}
    </div>
  );
}

/** Compact card for trackers with more than three variables. */
export function TrackerCompactCard(p: TrackerData & { selected: Date; now: number; onOpen: () => void; onEdit: () => void }) {
  const sharedPeople = useSharedPeople();
  const day = dayEntries(p.entries, p.selected);
  const isToday = isSameDay(p.selected, new Date(p.now));
  return (
    <div className="card tracker-compact-wrap">
    <button type="button" className="tracker-compact" aria-label={sv.trackers.openAria(p.tracker.name)} onClick={p.onOpen}>
      <span className="tc-title grow">
        <span className="tc-name">{p.tracker.name}<SharedTag item={p.tracker} shared={p.tracker.id in sharedPeople} /></span>
        <span className="tc-last">{lastLabelFor(p, p.selected, p.now)}</span>
        <span className="swatches" aria-hidden="true">{p.vars.map((v) => <span key={v.id} className="swatch" style={{ background: p.colorOf(v.id) }} />)}</span>
        <span className="hint">{sv.trackers.varSummary(p.vars.length)}</span>
      </span>
      <span className="tc-count">
        <span className="tc-num">{day.length}</span>
        <span className="tc-day">{isToday ? sv.trackers.today : sv.trackers.thisDay}</span>
      </span>
      <span className="chev"><ChevronRightIcon /></span>
    </button>
    <button type="button" className="edit-btn" aria-label={sv.trackers.editAria(p.tracker.name)} onClick={p.onEdit}><PencilIcon /></button>
    </div>
  );
}


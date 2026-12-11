import { useState, type ReactNode } from 'react';
import type { Routine } from '../db';
import { sv } from '../i18n/sv';
import { SharedTag } from './SharedInSheet';
import { dayKey, isSameDay } from '../lib/dates';
import { byFirstTime, isDone, isPausedOn, planned, scheduleLabel, slotsOf, streak, timesFor } from '../lib/routines';
import { setSlot, useOthersDone } from '../data/routines';
import { nameFor, useContacts, type Contact } from '../sync/contacts';
import { useRoutinePeople } from '../sync/controller';
import type { Person } from '../sync/remote';
import { CheckIcon, ClockIcon, MinusIcon, ChevronDownIcon } from './Icons';

interface Props {
  routines: Routine[];
  done: Map<string, Set<string>>;
  selected: Date;
  today: Date;
  onEdit: (r: Routine) => void;
}

const EMPTY: ReadonlySet<string> = new Set();

export function RoutinesView({ routines, done, selected, today, onEdit }: Props) {
  const [showFinished, setShowFinished] = useState(true);
  const day = dayKey(selected);
  const isToday = isSameDay(selected, today);
  const slotsFor = (r: Routine) => done.get(r.id) ?? EMPTY;

  const plannedList = routines.filter((r) => planned(r, selected)).sort(byFirstTime(selected));
  const active = plannedList.filter((r) => !isDone(r, slotsFor(r), selected));
  const finished = plannedList.filter((r) => isDone(r, slotsFor(r), selected));
  const others = routines.filter((r) => !planned(r, selected));
  // The bar counts check-offs, so a routine done 1 of 2 times shows as progress.
  const slotsPlanned = plannedList.reduce((a, r) => a + r.target, 0);
  const slotsDone = plannedList.reduce((a, r) => a + Math.min(r.target, slotsOf(r, slotsFor(r), selected).filter(Boolean).length), 0);
  const pct = slotsPlanned ? Math.round((slotsDone / slotsPlanned) * 100) : 0;

  const toggle = (r: Routine, slot: number, on: boolean) => void setSlot(r.id, day, slot, on);
  // Routines with one check each: how the others are doing on this day.
  const othersDone = useOthersDone();
  const people = useRoutinePeople();
  const contacts = useContacts();
  const othersFor = (r: Routine) => (r.check_mode === 'each' ? people[r.id] ?? [] : []);
  const others_ = (r: Routine) => <OthersLine r={r} people={othersFor(r)} done={othersDone?.get(r.id)} selected={selected} contacts={contacts} />;

  return (
    <>
      {plannedList.length > 0 && (
        <div className="progress">
          <div className="progress-top">
            <span className="progress-label">{sv.routines.progress(finished.length, plannedList.length)}</span>
            <span className="progress-pct">{pct}%</span>
          </div>
          <div className="bar"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
        </div>
      )}

      <div className="stack">
        {active.map((r) => (
          <RoutineRow key={r.id} shared={r.id in people} r={r} times={timesFor(r, selected)} slots={slotsOf(r, slotsFor(r), selected)} streakN={streak(r, slotsFor(r), selected)}
            isToday={isToday} onToggle={toggle} onEdit={onEdit} others={others_(r)} />
        ))}
        {plannedList.length === 0 && <div className="card note">{sv.routines.nothingPlanned}</div>}
        {plannedList.length > 0 && active.length === 0 && (
          <div className="card all-done">
            <span className="all-done-icon"><CheckIcon size={24} /></span>
            <span className="empty-title">{sv.routines.allDone}</span>
          </div>
        )}
      </div>

      {finished.length > 0 && (
        <div className="section">
          <button type="button" className="disclosure" aria-expanded={showFinished} onClick={() => setShowFinished((v) => !v)}>
            <span className="disclosure-title">
              {sv.routines.doneSection}
              <span className="count-badge">{finished.length}</span>
            </span>
            <span className="disclosure-action">
              {showFinished ? sv.routines.hide : sv.routines.show}
              <ChevronDownIcon rotate={showFinished ? 180 : 0} />
            </span>
          </button>
          {showFinished && (
            <div className="stack-tight">
              {finished.map((r) => {
                const slots = slotsOf(r, slotsFor(r), selected);
                const n = streak(r, slotsFor(r), selected);
                const multi = r.target > 1;
                const times = timesFor(r, selected);
                const hasChips = multi && !!times;
                return (
                  <div key={r.id} className="card row-card">
                    <div className="row-main">
                      <button type="button" className="check-btn finished" aria-label={multi ? sv.routines.ariaUndoLast(r.name) : sv.routines.ariaDone(r.name)}
                        onClick={() => { const i = slots.lastIndexOf(true); if (i >= 0) toggle(r, i, false); }}>
                        <span className="box small on"><CheckIcon size={16} color="var(--on-accent)" /></span>
                      </button>
                      <button type="button" className="row-open finished" aria-label={sv.routines.ariaEdit(r.name)} onClick={() => onEdit(r)}>
                        <span className="row-text">
                          <span><span className="row-name struck">{r.name}</span><SharedTag item={r} shared={r.id in people} /></span>
                          {others_(r)}
                        </span>
                        {n > 0 && <span className="streak on">{sv.routines.streak(n)}</span>}
                      </button>
                    </div>
                    {hasChips && <TimeChips r={r} times={times} slots={slots} onToggle={toggle} indent={56} />}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {others.length > 0 && (
        <div className="section">
          <h2 className="h2">{sv.routines.notPlanned}</h2>
          {others.map((r) => (
            <button type="button" key={r.id} className="other-row" aria-label={sv.routines.ariaEdit(r.name)} onClick={() => onEdit(r)}>
              <span className="other-name">{r.name}<SharedTag item={r} shared={r.id in people} /></span>
              <span className="other-sched">{isPausedOn(r, day) ? sv.routines.paused : scheduleLabel(r.days)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function TimeChips({ r, times, slots, onToggle, indent }: { r: Routine; times: string[] | null; slots: boolean[]; onToggle: (r: Routine, i: number, on: boolean) => void; indent: number }) {
  return (
    <div className="chips" role="group" aria-label={sv.routines.ariaChips(r.name)} style={{ paddingLeft: indent }}>
      {slots.map((on, i) => {
        const label = times?.[i] || '–';
        return (
          <button key={i} type="button" className="chip" aria-pressed={on} aria-label={sv.routines.ariaChip(label, on)} onClick={() => onToggle(r, i, !on)}>
            {on && <CheckIcon size={14} />}
            {label}
          </button>
        );
      })}
    </div>
  );
}

interface RowProps {
  r: Routine;
  times: string[] | null;
  slots: boolean[];
  streakN: number;
  isToday: boolean;
  onToggle: (r: Routine, slot: number, on: boolean) => void;
  onEdit: (r: Routine) => void;
  others?: ReactNode;
  shared?: boolean;
}

function RoutineRow({ r, times, slots, streakN, isToday, onToggle, onEdit, others, shared }: RowProps) {
  const c = slots.filter(Boolean).length;
  const done = c >= r.target;
  const multi = r.target > 1;
  const hasChips = multi && !!times;
  const showPips = multi && !times;

  const tap = () => {
    if (multi) {
      const i = slots.indexOf(false);
      if (i >= 0) onToggle(r, i, true);
    } else onToggle(r, 0, !done);
  };

  return (
    <div className="card row-card">
      <div className="row-main">
        <button type="button" className="check-btn" onClick={tap}
          aria-label={multi ? sv.routines.ariaMulti(r.name, c, r.target, done) : done ? sv.routines.ariaDone(r.name) : sv.routines.ariaNotDone(r.name)}>
          <span className={'box' + (done ? ' on' : c > 0 ? ' partial' : '')}>
            {done ? <CheckIcon size={18} color="var(--on-accent)" /> : multi && c > 0 ? <span className="box-num">{c}</span> : null}
          </span>
        </button>
        <button type="button" className="row-open" aria-label={sv.routines.ariaEdit(r.name)} onClick={() => onEdit(r)}>
          <span className="row-text">
            <span className="row-name">{r.name}<SharedTag item={r} shared={shared} /></span>
            <span className="row-sub">
              {!multi && times && (
                <>
                  <span className="row-time"><ClockIcon />{times[0]}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{scheduleLabel(r.days)}</span>
            </span>
            {hasChips && <span className="row-count">{sv.routines.countOf(c, r.target, isToday)}</span>}
            {showPips && (
              <span className="pips-row">
                <span className="pips" aria-hidden="true">
                  {slots.map((on, i) => <span key={i} className={'pip' + (on ? ' on' : '')} />)}
                </span>
                <span className="row-count">{sv.routines.countOf(c, r.target, isToday)}</span>
              </span>
            )}
            {others}
          </span>
          {streakN > 0 && <span className={'streak' + (done ? ' on' : '')}>{sv.routines.streak(streakN)}</span>}
        </button>
        {showPips && c > 0 && (
          <button type="button" className="icon-btn outline" aria-label={sv.routines.ariaMinus(r.name)}
            onClick={() => { const i = slots.lastIndexOf(true); if (i >= 0) onToggle(r, i, false); }}>
            <MinusIcon />
          </button>
        )}
      </div>
      {hasChips && <TimeChips r={r} times={times} slots={slots} onToggle={onToggle} indent={60} />}
    </div>
  );
}

/** "anna.svensson@…" → "Anna". */
export function displayName(email: string | null): string {
  const first = (email ?? '').split('@')[0].split(/[._+-]/)[0];
  return first ? first[0].toUpperCase() + first.slice(1) : sv.routines.someone;
}

/** Under a routine with one check each: whether the others have done it on this day. */
function OthersLine({ r, people, done, selected, contacts }: { r: Routine; people: Person[]; done?: Map<string, Set<string>>; selected: Date; contacts: Contact[] }) {
  if (!people.length) return null;
  return (
    <span className="row-others">
      {people.map((p) => {
        const n = slotsOf(r, done?.get(p.userId) ?? EMPTY, selected).filter(Boolean).length;
        const name = nameFor(contacts, p.email) ?? displayName(p.email);
        return (
          <span key={p.userId} className={'other' + (n >= r.target ? ' on' : '')}>
            <span className={'dot' + (n >= r.target ? ' done' : '')} aria-hidden="true" />
            {n >= r.target ? sv.routines.otherDone(name) : n > 0 ? sv.routines.otherPartly(name, n, r.target) : sv.routines.otherNotYet(name)}
          </span>
        );
      })}
    </span>
  );
}

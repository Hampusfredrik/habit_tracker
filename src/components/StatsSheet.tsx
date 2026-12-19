import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { Entry, Routine, Tracker, Variable } from '../db';
import { sv } from '../i18n/sv';
import { AVG_MODES, routineDetail, trackerDetail, type AvgMode, type Summary } from '../lib/describe';
import { firstEntryDay, fmtGap, fmtMinutes, fromFirstLog, rangeDays, RANGES, routineStat, type RangeDays } from '../lib/overview';
import { binaryLabel, formatNumber } from '../lib/trackers';
import { firstCheckDay } from '../lib/routines';

type Props = {
  today: Date;
  range: RangeDays;
  mode: AvgMode;
  onMode: (m: AvgMode) => void;
  onClose: () => void;
} & (
  | { kind: 'routine'; routine: Routine; done: ReadonlySet<string> }
  | { kind: 'tracker'; tracker: Tracker; variables: Variable[]; entries: Entry[] }
);

const one = (x: number) => (Number.isFinite(x) ? formatNumber(Math.round(x * 10) / 10) : '–');
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)} %` : '–');
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min) % 60).padStart(2, '0')}`;

/** Descriptive statistics for one routine or tracker, opened from the overview. */
export function StatsSheet(p: Props) {
  const ids = useId();
  const [range, setRange] = useState<RangeDays>(p.range);
  // Shown from the first day anything was logged, as on the overview.
  const firstMs = (p.kind === 'routine' ? firstCheckDay(p.done) : firstEntryDay(p.entries))?.getTime() ?? null;
  const days = useMemo(() => fromFirstLog(rangeDays(p.today, range), firstMs === null ? null : new Date(firstMs)), [p.today, range, firstMs]);
  const { onClose } = p;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const name = p.kind === 'routine' ? p.routine.name : p.tracker.name;

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet stats-sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{name}</h2>
          <button type="button" className="link-btn" onClick={onClose}>{sv.stats.close}</button>
        </div>
        <div className="seg" role="group" aria-label={sv.overview.rangeAria}>
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>{sv.overview.ranges[r]}</button>
          ))}
        </div>
        {p.kind === 'routine' ? (
          <RoutineStats routine={p.routine} done={p.done} days={days} today={p.today} />
        ) : (
          <>
            <ModePicker mode={p.mode} onMode={p.onMode} />
            <TrackerStats variables={p.variables} entries={p.entries} days={days} mode={p.mode} />
          </>
        )}
        {p.kind === 'tracker' && <span className="hint">{sv.stats.definitions}</span>}
      </div>
    </div>
  );
}

export function ModePicker({ mode, onMode }: { mode: AvgMode; onMode: (m: AvgMode) => void }) {
  const ids = useId();
  return (
    <div className="field">
      <span id={`${ids}-m`} className="label">{sv.stats.avgOver}</span>
      <div className="seg three" role="group" aria-labelledby={`${ids}-m`}>
        {AVG_MODES.map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)}>{sv.stats.modes[m]}</button>
        ))}
      </div>
      <span className="hint">{sv.stats.modeHints[mode]}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stats-section">
      <h3 className="stats-h">{title}</h3>
      <dl className="stats-list">{children}</dl>
    </section>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="stats-row">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

/** Mean, median, min–max and standard deviation, formatted with `f`. */
function SummaryRows({ s, f, label }: { s: Summary; f: (x: number) => string; label?: string }) {
  const pre = label ? `${label}: ` : '';
  return (
    <>
      <Row k={pre + sv.stats.mean} v={f(s.mean)} />
      <Row k={pre + sv.stats.median} v={f(s.median)} />
      <Row k={pre + sv.stats.minMax} v={`${f(s.min)} – ${f(s.max)}`} />
      {Number.isFinite(s.sd) && <Row k={pre + sv.stats.sd} v={f(s.sd)} />}
    </>
  );
}

function RoutineStats({ routine: r, done, days, today }: { routine: Routine; done: ReadonlySet<string>; days: Date[]; today: Date }) {
  const d = routineDetail(r, done, days, today);
  const st = routineStat(r, done, days, today);
  const longDays = sv.stats.weekdays;
  return (
    <>
      <Section title={sv.stats.summary}>
        <Row k={sv.stats.doneDays} v={`${d.done} ${sv.stats.of} ${d.planned} (${pct(d.done, d.planned)})`} />
        <Row k={sv.stats.partlyDays} v={String(d.partly)} />
        <Row k={sv.stats.missedDays} v={String(d.missed)} />
        <Row k={sv.stats.streak} v={sv.stats.inARow(st.streak)} />
        <Row k={sv.stats.best} v={sv.stats.inARow(st.best)} />
      </Section>
      {d.weekdays.length > 1 && (
        <Section title={sv.stats.perWeekday}>
          {d.weekdays.map((w) => (
            <Row key={w.weekday} k={longDays[w.weekday]} v={w.planned ? `${w.done} ${sv.stats.of} ${w.planned} (${pct(w.done, w.planned)})` : '–'} />
          ))}
        </Section>
      )}
      {d.slots && (
        <Section title={sv.stats.perTime}>
          {d.slots.map((s) => (
            <Row key={s.slot} k={s.time ? sv.stats.at(s.time) : sv.stats.nth(s.slot + 1)} v={`${s.done} ${sv.stats.of} ${d.planned} (${pct(s.done, d.planned)})`} />
          ))}
        </Section>
      )}
      <span className="hint">{sv.stats.routineNote}</span>
    </>
  );
}

function TrackerStats({ variables, entries, days, mode }: { variables: Variable[]; entries: Entry[]; days: Date[]; mode: AvgMode }) {
  const d = trackerDetail(variables, entries, days, mode);
  const per = sv.stats.per[mode];
  if (!d.entries) return <p className="hint">{sv.stats.nothing}</p>;
  return (
    <>
      <Section title={sv.stats.summary}>
        <Row k={sv.stats.entries} v={String(d.entries)} />
        <Row k={sv.stats.loggedDays} v={`${d.loggedDays} ${sv.stats.of} ${d.days}`} />
        <Row k={sv.stats.entriesPer(per)} v={one(d.perPeriod)} />
        {d.spread && d.spread.n > 1 && (
          <>
            <Row k={sv.stats.medianPer(per)} v={one(d.spread.median)} />
            <Row k={sv.stats.minMaxPer(per)} v={`${one(d.spread.min)} – ${one(d.spread.max)}`} />
            {Number.isFinite(d.spread.sd) && <Row k={sv.stats.sd} v={one(d.spread.sd)} />}
          </>
        )}
        {mode === 'week' && <Row k={sv.stats.wholeWeeks} v={String(d.spread?.n ?? 0)} />}
      </Section>
      {d.timeOfDay && (
        <Section title={sv.stats.timeOfDay}>
          <Row k={sv.stats.first} v={clock(d.timeOfDay.first)} />
          <Row k={sv.stats.medianTime} v={clock(d.timeOfDay.median)} />
          <Row k={sv.stats.last} v={clock(d.timeOfDay.last)} />
        </Section>
      )}
      {d.gap && (
        <Section title={sv.stats.gaps}>
          <Row k={sv.stats.mean} v={fmtGap(d.gap.mean)} />
          <Row k={sv.stats.median} v={fmtGap(d.gap.median)} />
          <Row k={sv.stats.minMax} v={`${fmtGap(d.gap.min)} – ${fmtGap(d.gap.max)}`} />
        </Section>
      )}
      {d.vars.map((v) => {
        const unit = v.variable.type === 'number' && v.variable.unit ? ` ${v.variable.unit}` : '';
        const f = v.variable.type === 'duration' ? fmtMinutes : (x: number) => one(x) + unit;
        return (
          <Section key={v.variable.id} title={v.variable.label}>
            <Row k={v.variable.type === 'count' ? sv.stats.times : sv.stats.entries} v={`${v.times} (${pct(v.entries, d.entries)} ${sv.stats.ofEntries})`} />
            {v.variable.type === 'count' && <Row k={sv.stats.timesPer(per)} v={one(v.perPeriod)} />}
            {v.values && (
              <>
                <Row k={sv.stats.total} v={f(v.values.sum)} />
                {v.totalPerPeriod !== null && <Row k={sv.stats.totalPer(per)} v={f(v.totalPerPeriod)} />}
                <SummaryRows s={v.values} f={f} label={sv.stats.perEntry} />
              </>
            )}
            {v.yes !== null && (
              <>
                <Row k={binaryLabel('Yes')} v={`${v.yes} (${pct(v.yes, v.yes + (v.no ?? 0))})`} />
                <Row k={binaryLabel('No')} v={`${v.no ?? 0} (${pct(v.no ?? 0, v.yes + (v.no ?? 0))})`} />
              </>
            )}
            {v.levels?.map((l) => <Row key={l.level} k={l.level} v={`${l.n} (${pct(l.n, v.entries)})`} />)}
            {v.notes && v.notes.length > 0 && <Row k={sv.stats.latest} v={v.notes.join(' · ')} />}
          </Section>
        );
      })}
    </>
  );
}

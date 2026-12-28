import { useState } from 'react';
import type { Entry, Routine, Tracker, Variable } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, dayKey, formatLongDate, formatShortDate, formatTime } from '../lib/dates';
import { daySummary, firstEntryDay, fmtAmount, fmtGap, fromFirstLog, fmtMinutes, overall, rangeDays, RANGES, routineStat, trackerStat, type DotState, type RangeDays } from '../lib/overview';
import { firstCheckDay, parseDay, scheduleLabel, startDay } from '../lib/routines';
import { entryLabel, formatNumber, variableColors } from '../lib/trackers';
import { ChevronRightIcon, CloseIcon, DownloadIcon, PencilIcon } from './Icons';
import { ModePicker, StatsSheet } from './StatsSheet';
import { useAvgMode } from '../lib/avgMode';
import { perPeriod } from '../lib/describe';
import { niceAxis, tickLabel } from '../lib/axis';
import { COUNT, measurable, measureOf, useBarMeasures } from '../lib/barMeasure';

interface Props {
  routines: Routine[];
  done: Map<string, Set<string>>;
  trackers: Tracker[];
  variables: Variable[];
  entries: Entry[];
  today: Date;
  dark: boolean;
  onEditRoutine: (r: Routine) => void;
  onEditTracker: (t: Tracker) => void;
  onExport: (t: Tracker) => void;
  onOpenDay: (t: Tracker, day: Date) => void;
}

// Dot grid geometry per range, from the design.
const GRID: Record<RangeDays, { size: number; gap: number; cols: number; rad: number }> = {
  7: { size: 34, gap: 8, cols: 7, rad: 9 },
  30: { size: 16, gap: 4, cols: 15, rad: 4 },
  90: { size: 7, gap: 3, cols: 30, rad: 2 },
};
const BAR_GAP: Record<RangeDays, number> = { 7: 8, 30: 3, 90: 1 };
const CHART_H = 80;
const EMPTY: ReadonlySet<string> = new Set();

export function OverviewScreen(p: Props) {
  const [range, setRange] = useState<RangeDays>(30);
  const [mode, setMode] = useAvgMode();
  const [measures, setMeasure] = useBarMeasures();
  // The tapped bar of a tracker's chart, whose day is shown under it.
  const [bar, setBarRaw] = useState<{ trackerId: string; day: string } | null>(null);
  const [allEntries, setAllEntries] = useState(false);
  const setBar = (b: { trackerId: string; day: string } | null) => {
    setBarRaw(b);
    setAllEntries(false);
  };
  const [details, setDetails] = useState<{ kind: 'routine'; id: string } | { kind: 'tracker'; id: string } | null>(null);
  const detailRoutine = details?.kind === 'routine' ? p.routines.find((r) => r.id === details.id) : undefined;
  const detailTracker = details?.kind === 'tracker' ? p.trackers.find((t) => t.id === details.id) : undefined;
  const days = rangeDays(p.today, range);
  // Each routine and tracker is shown from the first day anything was logged.
  const stats = p.routines.map((r) => {
    const done = p.done.get(r.id) ?? EMPTY;
    return routineStat(r, done, fromFirstLog(days, firstCheckDay(done)), p.today);
  });
  const all = overall(stats);
  const colors = variableColors(p.dark);
  const rangeText = sv.overview.rangeLabel(range);

  return (
    <>
      <h1 className="h1">{sv.tabs.overview}</h1>

      <div className="seg" role="group" aria-label={sv.overview.rangeAria}>
        {RANGES.map((r) => (
          <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>
            {sv.overview.ranges[r]}
          </button>
        ))}
      </div>

      {stats.length > 0 && (
        <>
          <div className="card ov-summary">
            <div className="ov-pct">{all.pct}%</div>
            <div className="ov-summary-text">
              <span className="ov-summary-main">{sv.overview.overallDone(all.done, all.planned)}</span>
              <span className="hint-13">{sv.overview.allRoutines(rangeText)}</span>
            </div>
          </div>

          <div className="ov-cards">
          {stats.map((s) => {
            const r = s.routine;
            const meta: string[] = [scheduleLabel(r.days)];
            if (r.target > 1) meta.push(sv.overview.perDay(r.target));
            if (r.times?.length) meta.push(r.times.join(', ') + (r.time_overrides?.length ? ` (${sv.overview.otherTimes})` : ''));
            meta.push(s.streak > 0 ? sv.overview.streakNow(s.streak) : sv.overview.noStreak);
            if (s.best > 0) meta.push(sv.overview.best(s.best));
            if (s.paused) meta.unshift(sv.overview.paused);
            const st0 = startDay(r);
            if (st0 && st0 > dayKey(p.today)) meta.unshift(sv.routines.startsOn(formatShortDate(parseDay(st0))));
            // Dot size by how many days are shown, so a short history isn't tiny.
            const n = s.dots.length;
            const g = GRID[n <= 7 ? 7 : n <= 30 ? 30 : 90];
            const gridW = g.cols * g.size + (g.cols - 1) * g.gap;
            return (
              <div key={r.id} className="card ov-card">
                <button type="button" className="ov-head ov-head-btn" aria-label={sv.overview.detailsAria(r.name)} onClick={() => setDetails({ kind: 'routine', id: r.id })}>
                  <span className="ov-name">{r.name}</span>
                  <span className="ov-count">{s.done}<span className="ov-count-of"> {sv.overview.days(s.planned)}</span></span>
                  <span className="chev" aria-hidden="true"><ChevronRightIcon /></span>
                </button>
                <div className="ov-bar-row">
                  <div className="bar"><div className="bar-fill" style={{ width: `${s.pct}%` }} /></div>
                  <span className="ov-bar-pct">{s.pct}%</span>
                </div>
                <div className="ov-grid" role="img" aria-label={sv.overview.gridAria(r.name, s.done, s.planned)} style={{ gap: g.gap, width: gridW, maxWidth: '100%' }}>
                  {s.dots.map((d, i) => <Dot key={i} state={d} size={g.size} radius={g.rad} />)}
                </div>
                <div className="ov-foot">
                  <span className="hint-13">{meta.join(' · ')}</span>
                  <button type="button" className="ov-link" aria-label={sv.overview.editAria(r.name)} onClick={() => p.onEditRoutine(r)}>
                    <PencilIcon />
                    {sv.overview.edit}
                  </button>
                </div>
              </div>
            );
          })}
          </div>

          <div className="ov-legend" aria-hidden="true">
            <span><Dot state="done" size={10} radius={3} />{sv.overview.legendDone}</span>
            <span><Dot state="partly" size={10} radius={3} />{sv.overview.legendPartly}</span>
            <span><Dot state="missed" size={10} radius={3} />{sv.overview.legendMissed}</span>
            <span><Dot state="none" size={10} radius={3} />{sv.overview.legendNone}</span>
          </div>
        </>
      )}

      {p.trackers.length > 0 && (
        <section className="section">
          <h2 className="h2">{sv.overview.trackers}</h2>
          <ModePicker mode={mode} onMode={setMode} />
          <div className="ov-cards">
          {p.trackers.map((t) => {
            const vars = p.variables.filter((v) => v.tracker_id === t.id);
            const active = vars.filter((v) => !v.archived);
            const colorOf = (id: string | null) => {
              const i = id === null ? -1 : active.findIndex((v) => v.id === id);
              return i < 0 ? 'var(--line3)' : colors[i % colors.length];
            };
            const mine = p.entries.filter((e) => e.tracker_id === t.id);
            const tDays = fromFirstLog(days, firstEntryDay(mine));
            const st = trackerStat(vars, mine, tDays);
            // At least a week's columns, so a few days don't make huge bars.
            const cols = Math.max(7, tDays.length);
            const perDay = formatNumber(Math.round(st.perDay * 10) / 10);
            // What the bars show: entries, or the day's total of a number or duration variable.
            const opts = measurable(vars);
            const meas = measureOf(measures[t.id], vars);
            const valueOf = (b: (typeof st.bars)[number]) => (meas ? b.sums[meas.id] ?? 0 : b.entries);
            const loggedDays = st.bars.filter((b) => valueOf(b) > 0).length;
            const sumAll = st.bars.reduce((a, b) => a + valueOf(b), 0);
            const avg = perPeriod(sumAll, tDays.length, loggedDays, mode);
            const avgText = meas ? fmtAmount(meas, avg) : Number.isFinite(avg) ? formatNumber(Math.round(avg * 10) / 10) : '–';
            const minutes = meas?.type === 'duration';
            const axis = niceAxis(Math.max(0, ...st.bars.map(valueOf)), minutes, !meas);
            const max = axis.max;
            const yLabels = axis.ticks.map((x) => tickLabel(x, minutes));
            const yW = Math.max(...yLabels.map((x) => x.length));
            return (
              <div key={t.id} className="card ov-card ov-tracker">
                <button type="button" className="ov-head ov-head-btn" aria-label={sv.overview.detailsAria(t.name)} onClick={() => setDetails({ kind: 'tracker', id: t.id })}>
                  <span className="ov-name">{t.name}</span>
                  <span className="ov-count">{st.total}<span className="ov-count-of"> {sv.overview.logged}</span></span>
                  <span className="chev" aria-hidden="true"><ChevronRightIcon /></span>
                </button>
                <span className="hint-13 ov-avg">{sv.overview.avg(avgText, sv.stats.per[mode], Number.isFinite(st.gapMin) ? fmtGap(st.gapMin) : null)}</span>
                <div className="ov-plot">
                <div className="ov-yaxis" aria-hidden="true" style={{ width: `${yW * 0.62 + 0.4}em` }}>
                  {axis.ticks.map((x, i) => <span key={x} style={{ bottom: (x / max) * CHART_H + 1.5 }}>{yLabels[i]}</span>)}
                </div>
                <div className="ov-chart-wrap">
                  <div className="ov-chart" role="group" aria-label={sv.overview.chartAria(t.name, st.total, tDays.length, perDay)} style={{ gap: BAR_GAP[range], gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {axis.ticks.slice(1).map((x) => <span key={x} className="ov-gridline" aria-hidden="true" style={{ bottom: (x / max) * CHART_H }} />)}
                    {st.bars.map((b) => {
                      const h = Math.round((Math.max(0, valueOf(b)) / max) * CHART_H);
                      const occ = b.segments.reduce((a, x) => a + x.count, 0) || 1;
                      let used = 0;
                      const segs = meas ? [<span key={meas.id} style={{ height: h, background: colorOf(meas.id) }} />] : b.segments.map((x, i) => {
                        const sh = i === b.segments.length - 1 ? h - used : Math.round((x.count / occ) * h);
                        used += sh;
                        return <span key={x.variableId ?? 'other'} style={{ height: sh, background: colorOf(x.variableId) }} />;
                      });
                      const k = dayKey(b.day);
                      const on = bar?.trackerId === t.id && bar.day === k;
                      const dim = bar?.trackerId === t.id && !on;
                      return (
                        <button key={b.day.getTime()} type="button" className={'ov-bar' + (dim ? ' dim' : '')} aria-pressed={on}
                          aria-label={meas ? sv.overview.barAmountAria(formatShortDate(b.day), meas.label, fmtAmount(meas, valueOf(b))) : sv.overview.barAria(formatShortDate(b.day), b.entries)} onClick={() => setBar(on ? null : { trackerId: t.id, day: k })}>
                          <span className="ov-bar-stack" style={{ height: h }}>{segs}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="ov-chart-labels" aria-hidden="true" style={{ gap: BAR_GAP[range], gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {tDays.length > 2 && <span className="ov-lbl-first">{formatShortDate(tDays[0])}</span>}
                    <span className="ov-lbl-last" style={{ gridColumn: tDays.length }}>{sv.overview.today}</span>
                  </div>
                </div>
                </div>
                <span className="hint-13 ov-chart-hint" aria-hidden="true">{sv.overview.tapHint}</span>
                {opts.length > 0 && (
                  <div className="ov-measure" role="group" aria-label={sv.overview.barsShow}>
                    <span className="ov-measure-label" aria-hidden="true">{sv.overview.barsShow}</span>
                    {[null, ...opts].map((v) => (
                      <button key={v?.id ?? COUNT} type="button" className="chip" aria-pressed={(meas?.id ?? null) === (v?.id ?? null)}
                        onClick={() => setMeasure(t.id, v?.id ?? COUNT)}>
                        {v ? v.label : sv.overview.barsEntries}
                      </button>
                    ))}
                  </div>
                )}
                {bar?.trackerId === t.id && (() => {
                  const b = st.bars.find((x) => dayKey(x.day) === bar.day);
                  if (!b) return null;
                  const dayList = p.entries.filter((e) => e.tracker_id === t.id && dayKey(new Date(e.at)) === bar.day).sort((x, y) => x.at.localeCompare(y.at));
                  const shown = allEntries ? dayList : dayList.slice(0, 6);
                  return (
                    <div className="ov-bar-info" role="status">
                      <div className="ov-bar-info-head">
                        <span className="ov-bar-info-title">{sv.overview.barTitle(capitalize(formatLongDate(b.day)), dayList.length)}</span>
                        <button type="button" className="icon-btn" aria-label={sv.overview.closeBar} onClick={() => setBar(null)}><CloseIcon /></button>
                      </div>
                      {daySummary(vars, dayList).map((x) => (
                        <div key={x.variable.id} className="ov-brk-row">
                          <span className="ov-swatch" style={{ background: colorOf(x.variable.id) }} />
                          <span className="ov-brk-label">{x.variable.label} <b>{x.value}</b></span>
                        </div>
                      ))}
                      {shown.length > 0 && (
                        <ul className="ov-bar-entries">
                          {shown.map((e) => <li key={e.id}><span className="ov-bar-time">{formatTime(new Date(e.at))}</span>{entryLabel(e, vars)}</li>)}
                          {dayList.length > 6 && (
                            <li>
                              <button type="button" className="link-btn strong ov-more" aria-expanded={allEntries} onClick={() => setAllEntries(!allEntries)}>
                                {allEntries ? sv.overview.fewerEntries : sv.overview.moreEntries(dayList.length - 6)}
                              </button>
                            </li>
                          )}
                        </ul>
                      )}
                      <button type="button" className="ov-link left" onClick={() => p.onOpenDay(t, b.day)}>
                        {sv.overview.openDay}<ChevronRightIcon />
                      </button>
                    </div>
                  );
                })()}
                {st.vars.length > 1 || (st.vars.length === 1 && st.vars[0].variable.label !== t.name) ? (
                  <div className="ov-breakdown">
                    {st.vars.map((v) => {
                      const extra = v.sum !== null
                        ? ' · ' + (v.variable.type === 'duration' ? sv.overview.total(fmtMinutes(v.sum)) : formatNumber(v.sum) + (v.variable.unit ? ` ${v.variable.unit}` : ''))
                        : v.yes !== null ? ` · ${sv.overview.yesNo(v.yes, v.no ?? 0)}` : '';
                      return (
                        <div key={v.variable.id} className="ov-brk-row">
                          <span className="ov-swatch" style={{ background: colorOf(v.variable.id) }} />
                          <span className="ov-brk-label">
                            {v.variable.label} <b>{v.count}</b> <span className="muted">({v.pct}%){extra}</span>
                          </span>
                          <span className="muted ov-brk-gap">{Number.isFinite(v.gapMin) ? sv.overview.every(fmtGap(v.gapMin)) : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                <div className="ov-foot">
                  <button type="button" className="ov-link left" aria-label={sv.overview.exportAria(t.name)} onClick={() => p.onExport(t)}>
                    <DownloadIcon />
                    {sv.overview.export}
                  </button>
                  <button type="button" className="ov-link" aria-label={sv.overview.editAria(t.name)} onClick={() => p.onEditTracker(t)}>
                    <PencilIcon />
                    {sv.overview.edit}
                  </button>
                </div>
              </div>
            );
          })}
          </div>
        </section>
      )}
      {detailRoutine && (
        <StatsSheet kind="routine" routine={detailRoutine} done={p.done.get(detailRoutine.id) ?? EMPTY} today={p.today} range={range}
          mode={mode} onMode={setMode} onClose={() => setDetails(null)} />
      )}
      {detailTracker && (
        <StatsSheet kind="tracker" tracker={detailTracker} variables={p.variables.filter((v) => v.tracker_id === detailTracker.id)}
          entries={p.entries.filter((e) => e.tracker_id === detailTracker.id)} today={p.today} range={range}
          mode={mode} onMode={setMode} onClose={() => setDetails(null)} />
      )}
    </>
  );
}

function Dot({ state, size, radius }: { state: DotState; size: number; radius: number }) {
  return <span className={`ov-dot ${state}`} style={{ width: size, height: size, borderRadius: radius, borderWidth: state === 'partly' ? (size >= 16 ? 2.5 : 1.5) : state === 'missed' ? 1.5 : 0 }} />;
}

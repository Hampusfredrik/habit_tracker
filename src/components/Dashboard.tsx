import { useState } from 'react';
import type { Entry, Routine, Todo, TodoCategory, Tracker, Variable } from '../db';
import { sv } from '../i18n/sv';
import { capitalize, formatLongDate, formatShortDate, formatWeekday, isSameDay } from '../lib/dates';
import { agenda, entriesOn, greeting, longestStreak, recentProgress, type DayProgress } from '../lib/dashboard';
import { daySummary } from '../lib/overview';
import { setTodoDone, undoDone } from '../data/todos';
import { showToast } from '../lib/toast';
import { RoutinesView } from './RoutinesView';
import { dueLabel } from './TodoView';
import type { Tab } from '../lib/nav';
import { ChevronRightIcon, ClockIcon, PlusIcon } from './Icons';

interface Props {
  routines: Routine[];
  done: Map<string, Set<string>>;
  todos: Todo[];
  categories: TodoCategory[];
  trackers: Tracker[];
  variables: Variable[];
  entries: Entry[];
  today: Date;
  now: Date;
  onEditRoutine: (r: Routine) => void;
  onAddRoutine: () => void;
  onAddTodo: () => void;
  onEditTodo: (t: Todo) => void;
  onOpenTracker: (t: Tracker) => void;
  onGo: (t: Tab) => void;
}

const DAYS = 14;

/** The start page: today at a glance, for a big screen (one column on a phone). */
export function Dashboard(p: Props) {
  const t = sv.dash;
  const progress = recentProgress(p.routines, p.done, p.today, DAYS);
  const todayP = progress[progress.length - 1];
  const best = longestStreak(p.routines, p.done, p.today);
  const plan = agenda(p.todos, p.now);
  const logged = entriesOn(p.entries, p.today);
  const loggedCount = [...logged.values()].reduce((a, l) => a + l.length, 0);
  const catName = new Map(p.categories.map((c) => [c.id, c.name]));
  const week = progress.slice(-7).filter((d) => d.pct !== null);
  const weekPct = week.length ? Math.round(week.reduce((a, d) => a + (d.pct ?? 0), 0) / week.length) : null;

  const tick = async (todo: Todo) => {
    const res = await setTodoDone(todo.id, true);
    showToast(sv.todo.doneToast(todo.title), { label: sv.undo.undo, run: () => undoDone(res.changed) });
  };
  const todoRow = (todo: Todo, late = false) => {
    const due = dueLabel(todo, p.now);
    const cat = todo.category_id ? catName.get(todo.category_id) : undefined;
    return (
      <li key={todo.id} className="dash-todo">
        <button type="button" className="check-btn" aria-label={sv.todo.ariaDone(todo.title)} onClick={() => void tick(todo)}>
          <span className="box round" />
        </button>
        <button type="button" className="dash-todo-open" aria-label={sv.todo.ariaEdit(todo.title)} onClick={() => p.onEditTodo(todo)}>
          <span className="dash-todo-title">{todo.title}</span>
          <span className="dash-todo-sub">
            {due && <span className={'row-time' + (late ? ' late' : '')}>{todo.due_time && <ClockIcon />}{due}</span>}
            {due && cat && <span aria-hidden="true">·</span>}
            {cat && <span>{cat}</span>}
          </span>
        </button>
        {todo.priority > 0 && <span className={`prio p${todo.priority}`} role="img" aria-label={sv.todo.priorityAria(sv.todo.priorities[todo.priority])}>{'!'.repeat(todo.priority)}</span>}
      </li>
    );
  };
  const group = (title: string, list: Todo[], late = false) =>
    list.length > 0 && (
      <div className="dash-group">
        <h3 className={'dash-group-title' + (late ? ' late' : '')}>{title} <span className="count-badge">{list.length}</span></h3>
        <ul className="dash-todos">{list.slice(0, 8).map((x) => todoRow(x, late))}</ul>
        {list.length > 8 && <button type="button" className="link-btn" onClick={() => p.onGo('attgora')}>{t.more(list.length - 8)}</button>}
      </div>
    );

  return (
    <div className="dash">
      <div className="hdr dash-hdr">
        <div className="hdr-text">
          <span className="kicker">{capitalize(formatLongDate(p.today))}</span>
          <h1 className="h1">{t.greeting[greeting(p.now)]}</h1>
        </div>
        <div className="dash-actions">
          <button type="button" className="btn-secondary with-icon" onClick={p.onAddRoutine}><PlusIcon /> {t.addRoutine}</button>
          <button type="button" className="btn-primary with-icon" onClick={p.onAddTodo}><PlusIcon /> {t.addTodo}</button>
        </div>
      </div>

      <section className="dash-kpis" aria-label={t.kpiAria}>
        <button type="button" className="card dash-kpi" onClick={() => p.onGo('rutiner')}>
          <span className="dash-kpi-label">{t.routinesToday}</span>
          <span className="dash-kpi-value">{todayP.planned ? t.ofN(todayP.done, todayP.planned) : '–'}</span>
          {todayP.pct !== null && <span className="bar" aria-hidden="true"><span className="bar-fill" style={{ width: `${todayP.pct}%` }} /></span>}
          <span className="dash-kpi-sub">{todayP.pct !== null ? t.checkedPct(todayP.pct) : t.nothingToday}</span>
        </button>
        <button type="button" className="card dash-kpi" onClick={() => p.onGo('attgora')}>
          <span className="dash-kpi-label">{t.todos}</span>
          <span className="dash-kpi-value">{plan.open}</span>
          <span className={'dash-kpi-sub' + (plan.late.length ? ' late' : '')}>
            {plan.late.length ? t.lateN(plan.late.length) : plan.today.length ? t.todayN(plan.today.length) : t.noneLate}
          </span>
        </button>
        <button type="button" className="card dash-kpi" onClick={() => p.onGo('oversikt')}>
          <span className="dash-kpi-label">{t.streak}</span>
          <span className="dash-kpi-value">{best ? t.days(best.days) : '–'}</span>
          <span className="dash-kpi-sub">{best ? best.routine.name : t.noStreak}</span>
        </button>
        <button type="button" className="card dash-kpi" onClick={() => p.onGo('oversikt')}>
          <span className="dash-kpi-label">{t.week}</span>
          <span className="dash-kpi-value">{weekPct !== null ? `${weekPct} %` : '–'}</span>
          <span className="dash-kpi-sub">{t.weekSub}</span>
        </button>
      </section>

      <div className="dash-grid">
        <section className="card dash-card dash-routines">
          <div className="dash-card-head">
            <h2 className="dash-card-title">{t.routinesTitle}</h2>
            <button type="button" className="link-btn strong with-icon" onClick={() => p.onGo('rutiner')}>{t.all}<ChevronRightIcon /></button>
          </div>
          {p.routines.length ? (
            <RoutinesView routines={p.routines} done={p.done} selected={p.today} today={p.today} onEdit={p.onEditRoutine} />
          ) : (
            <p className="hint">{t.noRoutines}</p>
          )}
        </section>

        <section className="card dash-card dash-agenda">
          <div className="dash-card-head">
            <h2 className="dash-card-title">{t.todoTitle}</h2>
            <button type="button" className="link-btn strong with-icon" onClick={() => p.onGo('attgora')}>{t.all}<ChevronRightIcon /></button>
          </div>
          {group(t.late, plan.late, true)}
          {group(t.today, plan.today)}
          {group(t.soon, plan.soon)}
          {!plan.late.length && !plan.today.length && !plan.soon.length && (
            <p className="hint">{plan.open ? t.nothingDated(plan.undated) : t.noTodos}</p>
          )}
          {(plan.late.length > 0 || plan.today.length > 0 || plan.soon.length > 0) && plan.undated > 0 && (
            <button type="button" className="link-btn" onClick={() => p.onGo('attgora')}>{t.undated(plan.undated)}</button>
          )}
        </section>

        <section className="card dash-card dash-chart-card">
          <div className="dash-card-head">
            <h2 className="dash-card-title">{t.chartTitle}</h2>
            <button type="button" className="link-btn strong with-icon" onClick={() => p.onGo('oversikt')}>{sv.tabs.overview}<ChevronRightIcon /></button>
          </div>
          <ProgressChart days={progress} today={p.today} />
        </section>

        <section className="card dash-card dash-trackers">
          <div className="dash-card-head">
            <h2 className="dash-card-title">{t.trackersTitle}</h2>
            <button type="button" className="link-btn strong with-icon" onClick={() => p.onGo('trackers')}>{t.all}<ChevronRightIcon /></button>
          </div>
          {p.trackers.length ? (
            <>
              <span className="hint">{loggedCount ? t.loggedN(loggedCount) : t.nothingLogged}</span>
              <ul className="dash-trackers-list">
                {p.trackers.map((tr) => {
                  const list = logged.get(tr.id) ?? [];
                  const sum = daySummary(p.variables.filter((v) => v.tracker_id === tr.id), list);
                  return (
                    <li key={tr.id}>
                      <button type="button" className="dash-tracker" onClick={() => p.onOpenTracker(tr)}>
                        <span className="dash-tracker-name">{tr.name}</span>
                        <span className="dash-tracker-vals">
                          {sum.length ? sum.slice(0, 3).map((s) => `${s.variable.label}: ${s.value}`).join(' · ') : t.notLogged}
                        </span>
                        <ChevronRightIcon />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="hint">{t.noTrackers}</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** Routines checked off per day, the last two weeks: one bar a day, hover or focus for the figures. */
export function ProgressChart({ days, today, narrow = false }: { days: DayProgress[]; today: Date; narrow?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at about the size it is shown, so the text keeps its size.
  const W = narrow ? 336 : 560;
  const H = narrow ? 170 : 180;
  const top = 12;
  const bottom = 26;
  const left = 34;
  const plotH = H - top - bottom;
  const col = (W - left) / days.length;
  const barW = Math.min(26, col - 6);
  const y = (pct: number) => top + plotH * (1 - pct / 100);
  const label = (d: DayProgress) =>
    `${capitalize(formatWeekday(d.day))} ${formatShortDate(d.day)}: ` +
    (d.pct === null ? sv.dash.chartNone : sv.dash.chartDay(d.done, d.planned, d.pct));
  const shown = hover ?? days.length - 1;
  return (
    <div className="dash-chart">
      <p className="dash-chart-readout" aria-live="polite">{label(days[shown])}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="dash-chart-svg" role="group" aria-label={sv.dash.chartAria} onMouseLeave={() => setHover(null)}>
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={left} x2={W} y1={y(g)} y2={y(g)} className="dash-grid-line" />
            <text x={left - 8} y={y(g) + 4} textAnchor="end" className="dash-axis">{g} %</text>
          </g>
        ))}
        {days.map((d, i) => {
          const cx = left + col * i + col / 2;
          const isToday = isSameDay(d.day, today);
          const h = d.pct ? Math.max(4, plotH * (d.pct / 100)) : 0;
          const r = Math.min(4, h / 2);
          const x = cx - barW / 2;
          const y0 = top + plotH;
          return (
            <g key={i} className={'dash-bar' + (hover === i ? ' on' : '') + (isToday ? ' today' : '')}>
              {d.pct === null ? (
                <line x1={cx - 4} x2={cx + 4} y1={y0 - 1} y2={y0 - 1} className="dash-bar-none" />
              ) : h > 0 && (
                <path d={`M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + barW - r} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + r} V${y0} Z`} className="dash-bar-fill" />
              )}
              {(i % 2 === days.length % 2 || isToday) && (
                <text x={cx} y={H - 8} textAnchor="middle" className={'dash-axis' + (isToday ? ' strong' : '')}>
                  {isToday ? sv.todo.today : formatWeekday(d.day).slice(0, 2)}
                </text>
              )}
              <rect x={left + col * i} y={top} width={col} height={plotH + bottom} fill="transparent" tabIndex={0} role="img" aria-label={label(d)}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}



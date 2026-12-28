import type { Routine } from '../db';
import { sv } from '../i18n/sv';
import { recentProgress } from '../lib/dashboard';
import { routineStart } from '../lib/overview';
import { bestStreak, isPausedNow, streak } from '../lib/routines';
import { ProgressChart } from './Dashboard';

const EMPTY: ReadonlySet<string> = new Set();

/** Beside the routines on a computer: the last two weeks, and how long each streak is. */
export function RoutinesSide({ routines, done, today, onEdit }: {
  routines: Routine[];
  done: Map<string, Set<string>>;
  today: Date;
  onEdit: (r: Routine) => void;
}) {
  const rows = routines
    .filter((r) => !isPausedNow(r))
    .map((r) => {
      const slots = done.get(r.id) ?? EMPTY;
      const start = routineStart(r, slots);
      return { r, now: streak(r, slots, today), best: start ? bestStreak(r, slots, start, today) : 0 };
    })
    .sort((a, b) => b.now - a.now || b.best - a.best || a.r.name.localeCompare(b.r.name, 'sv'));
  return (
    <aside className="split-side" aria-label={sv.side.aria}>
      <section className="card dash-card">
        <h2 className="dash-card-title">{sv.dash.chartTitle}</h2>
        <ProgressChart days={recentProgress(routines, done, today, 14)} today={today} narrow />
      </section>
      {rows.length > 0 && (
        <section className="card dash-card">
          <h2 className="dash-card-title">{sv.side.streaks}</h2>
          <ul className="side-streaks">
            {rows.map(({ r, now, best }) => (
              <li key={r.id}>
                <button type="button" className="side-streak" aria-label={sv.overview.editAria(r.name)} onClick={() => onEdit(r)}>
                  <span className="side-streak-name">{r.name}</span>
                  <span className="side-streak-now">{now > 0 ? sv.dash.days(now) : '–'}</span>
                  <span className="side-streak-best">{sv.side.best(best)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

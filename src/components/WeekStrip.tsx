import { sv } from '../i18n/sv';
import { ChevronLeftIcon } from './Icons';
import { addDays, dayKey, formatLongDate, isSameDay, WEEKDAY_LETTERS, weekdayIndex, weekWindow } from '../lib/dates';

interface Props {
  today: Date;
  selected: Date;
  onSelect: (d: Date) => void;
  /** Days (YYYY-MM-DD) where everything planned was done: shown with a dot. */
  doneDays?: Set<string>;
}

/** Seven days to pick from, with arrows to go a week back (and forward again, up to today). */
export function WeekStrip({ today, selected, onSelect, doneDays }: Props) {
  const days = weekWindow(today, selected);
  const atEnd = isSameDay(days[6], today);
  const shift = (n: number) => {
    const next = addDays(selected, n);
    onSelect(next > today ? today : next);
  };
  return (
    <div className="week" role="group" aria-label={sv.header.weekAria}>
      <button type="button" className="week-arrow" aria-label={sv.header.prevWeek} onClick={() => shift(-7)}>
        <ChevronLeftIcon />
      </button>
      {days.map((d) => {
        const key = dayKey(d);
        const allDone = doneDays?.has(key) ?? false;
        return (
          <button
            key={key}
            type="button"
            className={'day' + (allDone ? ' all-done' : '')}
            aria-pressed={isSameDay(d, selected)}
            aria-label={formatLongDate(d)}
            onClick={() => onSelect(d)}
          >
            <span className="day-letter" aria-hidden="true">{WEEKDAY_LETTERS[weekdayIndex(d)]}</span>
            <span className="day-num" aria-hidden="true">{d.getDate()}</span>
            <span className="day-dot" aria-hidden="true" />
          </button>
        );
      })}
      <button type="button" className="week-arrow next" aria-label={sv.header.nextWeek} disabled={atEnd} onClick={() => shift(7)}>
        <ChevronLeftIcon />
      </button>
    </div>
  );
}

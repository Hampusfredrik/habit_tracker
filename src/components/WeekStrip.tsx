import { sv } from '../i18n/sv';
import { WEEKDAY_LETTERS, dayKey, formatLongDate, isSameDay, lastSevenDays, weekdayIndex } from '../lib/dates';

interface Props {
  today: Date;
  selected: Date;
  onSelect: (d: Date) => void;
  /** Day keys (YYYY-MM-DD) where everything planned was done; they get a dot. */
  doneDays?: Set<string>;
}

export function WeekStrip({ today, selected, onSelect, doneDays }: Props) {
  return (
    <div className="week" role="group" aria-label={sv.header.weekAria}>
      {lastSevenDays(today).map((d) => {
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
    </div>
  );
}

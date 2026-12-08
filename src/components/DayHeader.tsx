import { sv } from '../i18n/sv';
import { PlusIcon } from './Icons';
import { capitalize, formatLongDate, formatWeekday, isSameDay } from '../lib/dates';
import { WeekStrip } from './WeekStrip';

interface Props {
  section: string; // "Rutiner" | "Trackers"
  today: Date;
  selected: Date;
  onSelect: (d: Date) => void;
  editMode: boolean;
  onToggleEdit: () => void;
  addLabel: string;
  onAdd: () => void;
  doneDays?: Set<string>;
}

/** Shared header for the Routines and Trackers tabs (kicker, title, Edit/Done, +, week strip). */
export function DayHeader(p: Props) {
  const isToday = isSameDay(p.selected, p.today);
  return (
    <>
      <div className="hdr">
        <div className="hdr-text">
          <span className="kicker">{p.section} · {formatLongDate(p.selected)}</span>
          <h1 className="h1">{isToday ? sv.header.today : capitalize(formatWeekday(p.selected))}</h1>
        </div>
        <div className="hdr-actions">
          <button type="button" className="btn-pill" aria-pressed={p.editMode} onClick={p.onToggleEdit}>
            {p.editMode ? sv.header.done : sv.header.edit}
          </button>
          <button type="button" className="btn-add" aria-label={p.addLabel} onClick={p.onAdd}>
            <PlusIcon />
          </button>
        </div>
      </div>
      <WeekStrip today={p.today} selected={p.selected} onSelect={p.onSelect} doneDays={p.doneDays} />
    </>
  );
}

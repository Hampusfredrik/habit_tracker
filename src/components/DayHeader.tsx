import { sv } from '../i18n/sv';
import { PlusIcon } from './Icons';
import { capitalize, daysBetween, formatLongDate, formatWeekday } from '../lib/dates';
import { WeekStrip } from './WeekStrip';

interface Props {
  section: string; // "Rutiner" | "Trackers"
  today: Date;
  selected: Date;
  onSelect: (d: Date) => void;
  addLabel: string;
  onAdd: () => void;
  doneDays?: Set<string>;
}

/** Shared header for the Routines and Trackers tabs (kicker, title, Edit/Done, +, week strip). */
export function DayHeader(p: Props) {
  const back = daysBetween(p.selected, p.today);
  const title = back === 0 ? sv.header.today : back === 1 ? sv.header.yesterday : capitalize(formatWeekday(p.selected));
  return (
    <>
      <div className="hdr">
        <div className="hdr-text">
          {/* The tab bar already says which tab this is; the kicker gives the full date. */}
          <span className="kicker">{capitalize(formatLongDate(p.selected))}</span>
          <h1 className="h1">{title}</h1>
        </div>
        <div className="hdr-actions">
          <button type="button" className="btn-add" aria-label={p.addLabel} onClick={p.onAdd}>
            <PlusIcon />
          </button>
        </div>
      </div>
      <WeekStrip today={p.today} selected={p.selected} onSelect={p.onSelect} doneDays={p.doneDays} />
    </>
  );
}

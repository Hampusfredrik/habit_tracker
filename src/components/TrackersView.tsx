import type { Entry, Tracker, Variable } from '../db';
import type { Timers } from '../data/trackers';
import { variableColors } from '../lib/trackers';
import { useCollapsedTrackers } from '../lib/collapsed';
import { TrackerCard, TrackerCompactCard, type TrackerData } from './TrackerCard';

interface Props {
  trackers: Tracker[];
  variables: Variable[];
  entries: Entry[];
  timers: Timers;
  selected: Date;
  now: number;
  dark: boolean;
  /** Id of the tracker shown on its own screen, or null for the list. */
  openId: string | null;
  onOpen: (id: string) => void;
  onEdit: (t: Tracker) => void;
}

/** Trackers with more than this many variables get a compact card that opens a tracker screen. */
export const FULL_CARD_MAX = 3;

export function buildTrackerData(t: Tracker, variables: Variable[], entries: Entry[], dark: boolean): TrackerData {
  const allVars = variables.filter((v) => v.tracker_id === t.id);
  const vars = allVars.filter((v) => !v.archived);
  const colors = variableColors(dark);
  const colorById = new Map(vars.map((v, i) => [v.id, colors[i % colors.length]]));
  return {
    tracker: t,
    vars,
    allVars,
    entries: entries.filter((e) => e.tracker_id === t.id),
    colorOf: (id) => colorById.get(id) ?? 'var(--line3)',
  };
}

export function TrackersView(p: Props) {
  const list = p.openId ? p.trackers.filter((t) => t.id === p.openId) : p.trackers;
  const [collapsed, toggle] = useCollapsedTrackers();
  return (
    <div className={'stack' + (p.openId ? '' : ' tracker-grid')}>
      {list.map((t) => {
        const data = buildTrackerData(t, p.variables, p.entries, p.dark);
        if (!p.openId && data.vars.length > FULL_CARD_MAX) {
          return <TrackerCompactCard key={t.id} {...data} selected={p.selected} now={p.now} onOpen={() => p.onOpen(t.id)} onEdit={() => p.onEdit(t)} />;
        }
        return (
          <TrackerCard key={t.id} {...data} selected={p.selected} now={p.now} timers={p.timers} onEdit={() => p.onEdit(t)}
            collapsed={!p.openId && collapsed.has(t.id)} onToggle={p.openId ? undefined : () => toggle(t.id)} />
        );
      })}
    </div>
  );
}

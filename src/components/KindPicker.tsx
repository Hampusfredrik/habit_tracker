import { sv } from '../i18n/sv';

export type Kind = 'routine' | 'tracker';

/** Rutin / Tracker switch at the top of the add sheet. */
export function KindPicker({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  return (
    <div className="field">
      <div className="seg two" role="group" aria-label={sv.trackerSheet.kindAria}>
        <button type="button" aria-pressed={kind === 'routine'} onClick={() => onChange('routine')}>{sv.trackerSheet.routine}</button>
        <button type="button" aria-pressed={kind === 'tracker'} onClick={() => onChange('tracker')}>{sv.trackerSheet.tracker}</button>
      </div>
      <span className="hint">{kind === 'tracker' ? sv.trackerSheet.trackerHint : sv.trackerSheet.routineHint}</span>
    </div>
  );
}

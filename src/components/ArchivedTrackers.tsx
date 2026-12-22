import { useState } from 'react';
import type { Tracker } from '../db';
import { sv } from '../i18n/sv';
import { formatShortDate } from '../lib/dates';
import { archiveTracker } from '../data/trackers';
import { showToast } from '../lib/toast';
import { ChevronDownIcon } from './Icons';

/** The Trackers tab's archived trackers: hidden by default, each can be brought back or opened to edit. */
export function ArchivedTrackers({ trackers, onEdit }: { trackers: Tracker[]; onEdit: (t: Tracker) => void }) {
  const [open, setOpen] = useState(false);
  if (!trackers.length) return null;
  return (
    <div className="section archived">
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="disclosure-title">
          {sv.archive.section}
          <span className="count-badge">{trackers.length}</span>
        </span>
        <span className="disclosure-action">
          {open ? sv.routines.hide : sv.routines.show}
          <ChevronDownIcon rotate={open ? 180 : 0} />
        </span>
      </button>
      {open && (
        <div className="stack-tight">
          {trackers.map((t) => (
            <div key={t.id} className="archived-row">
              <button type="button" className="archived-open" aria-label={sv.archive.editAria(t.name)} onClick={() => onEdit(t)}>
                <span className="other-name">{t.name}</span>
                {t.archived_at && <span className="other-sched">{sv.archive.since(formatShortDate(new Date(t.archived_at)))}</span>}
              </button>
              <button type="button" className="text-btn strong" aria-label={sv.archive.restoreAria(t.name)} onClick={async () => {
                await archiveTracker(t.id, false);
                showToast(sv.archive.restored(t.name));
              }}>
                {sv.archive.restore}
              </button>
            </div>
          ))}
          <span className="hint">{sv.archive.hint}</span>
        </div>
      )}
    </div>
  );
}

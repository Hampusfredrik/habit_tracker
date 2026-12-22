import { useEffect, useId, useState } from 'react';
import type { Tracker, Variable, VariableType } from '../db';
import { sv } from '../i18n/sv';
import { MAX_VARIABLES, VARIABLE_TYPES, variableColors } from '../lib/trackers';
import { archiveTracker, deleteTracker, restoreTracker, saveTracker, type VariableDraft } from '../data/trackers';
import { showToast } from '../lib/toast';
import { ChevronDownIcon, CloseIcon, SmallPlusIcon, SlidersIcon } from './Icons';
import { Switch } from './RoutineSheet';
import { ShareSection, shareAfterSave } from './ShareSection';

interface Props {
  tracker: Tracker | null; // null = new
  variables: Variable[]; // the tracker's variables (when editing)
  dark: boolean;
  initialName?: string;
  onClose: () => void;
  onSaved?: (id: string, isNew: boolean) => void;
  /** Short messages after saving (sharing a new tracker). */
  onToast?: (msg: string) => void;
}

type Row = VariableDraft & { key: string };
let keySeq = 0;
const blank = (): Row => ({ key: `n${keySeq++}`, label: '', type: 'count', unit: '', levels: '' });

export function TrackerSheet({ tracker, variables, dark, initialName = '', onClose, onSaved, onToast }: Props) {
  const ids = useId();
  const editing = !!tracker;
  const active = variables.filter((v) => !v.archived).sort((a, b) => a.sort - b.sort);
  const [name, setName] = useState(tracker?.name ?? initialName);
  const [rows, setRows] = useState<Row[]>(() =>
    editing
      ? active.map((v) => ({ key: v.id, id: v.id, label: v.label, type: v.type, unit: v.unit ?? '', levels: (v.levels ?? []).join(', ') }))
      : [blank(), blank()],
  );
  const [combine, setCombine] = useState(!!tracker?.combine);
  const [advanced, setAdvanced] = useState(() => active.some((v) => v.type !== 'count'));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const colors = variableColors(dark);
  const named = rows.filter((r) => r.label.trim()).length;
  const valid = name.trim().length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const id = await saveTracker({ name, combine, variables: rows }, tracker?.id);
      onSaved?.(id, !editing);
      onClose();
      void shareAfterSave('tracker', id, pending, onToast);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        {/* Cancel and save at the top too, so saving never needs a scroll to the bottom. */}
        <div className="sheet-bar">
          <button type="button" className="link-btn" onClick={onClose}>{sv.sheet.cancel}</button>
          <button type="button" className="link-btn strong" disabled={!valid || busy} onClick={save}>{editing ? sv.sheet.save : sv.sheet.add}</button>
        </div>
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{editing ? sv.trackerSheet.editTracker : sv.trackerSheet.newTracker}</h2>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-name`} className="label">{sv.sheet.name}</label>
          <input id={`${ids}-name`} className="input" type="text" value={name} placeholder={sv.trackerSheet.namePlaceholder}
            enterKeyHint="done" autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="field">
          <span className="row-labels">
            <span className="label">{sv.trackerSheet.variables}</span>
            <span className="hint">{sv.trackerSheet.variablesHint}</span>
          </span>
          {rows.map((r, i) => (
            <div key={r.key} className="var-edit">
              <div className="var-edit-row">
                <span className="swatch big" style={{ background: colors[i % colors.length] }} aria-hidden="true" />
                <input type="text" className="input mid" aria-label={sv.trackerSheet.variableAria(i + 1)} value={r.label} autoComplete="off"
                  placeholder={sv.trackerSheet.placeholders[i] ?? sv.trackerSheet.placeholderOther}
                  onChange={(e) => setRow(r.key, { label: e.target.value })} />
                <button type="button" className="icon-btn" aria-label={sv.trackerSheet.removeVariable(r.label || String(i + 1))}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                  <CloseIcon />
                </button>
              </div>
              {advanced && (
                <div className="var-adv">
                  <div className="seg three" role="group" aria-label={sv.trackerSheet.typeAria(r.label || String(i + 1))}>
                    {VARIABLE_TYPES.map((t) => (
                      <button key={t} type="button" aria-pressed={r.type === t} onClick={() => setRow(r.key, { type: t as VariableType })}>
                        {sv.trackerSheet.types[t]}
                      </button>
                    ))}
                  </div>
                  <span className="hint">{sv.trackerSheet.typeHints[r.type]}</span>
                  {r.type === 'ordinal' && (
                    <div className="field tight">
                      <label htmlFor={`${ids}-lv-${r.key}`} className="label">{sv.trackerSheet.levels}</label>
                      <input id={`${ids}-lv-${r.key}`} className="input small" type="text" value={r.levels} autoComplete="off"
                        placeholder={sv.trackerSheet.levelsPlaceholder} onChange={(e) => setRow(r.key, { levels: e.target.value })} />
                      <span className="hint">{sv.trackerSheet.levelsHint}</span>
                    </div>
                  )}
                  {r.type === 'number' && (
                    <div className="unit-row">
                      <label htmlFor={`${ids}-u-${r.key}`} className="label">{sv.trackerSheet.unit}</label>
                      <input id={`${ids}-u-${r.key}`} className="input small unit-input" type="text" value={r.unit} autoComplete="off"
                        placeholder={sv.trackerSheet.unitPlaceholder} onChange={(e) => setRow(r.key, { unit: e.target.value })} />
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {rows.length < MAX_VARIABLES && (
            <button type="button" className="add-dashed" onClick={() => setRows((rs) => [...rs, blank()])}>
              <SmallPlusIcon /> {sv.trackerSheet.addVariable}
            </button>
          )}
          <button type="button" className="text-btn with-icon" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)}>
            <SlidersIcon /> {sv.trackerSheet.advanced} <ChevronDownIcon rotate={advanced ? 180 : 0} />
          </button>
          {advanced && <span className="hint">{sv.trackerSheet.advancedHint}</span>}
        </div>

        {named >= 2 && (
          <div className="group-box">
            <div className="group-row">
              <span className="row-labels">
                <span id={`${ids}-combine`} className="row-label">{sv.trackerSheet.combine}</span>
                <span className="hint">{sv.trackerSheet.combineHint}</span>
              </span>
              <Switch on={combine} labelledBy={`${ids}-combine`} onToggle={() => setCombine((c) => !c)} />
            </div>
          </div>
        )}

        <ShareSection kind="tracker" itemId={tracker?.id} pending={pending} onPending={setPending} />

        <button type="button" className="btn-primary" disabled={!valid || busy} onClick={save}>
          {editing ? sv.sheet.saveChanges : sv.trackerSheet.addTracker}
        </button>
        {editing && (
          <>
            <button type="button" className="btn-outline" onClick={async () => {
              const t = tracker!;
              const on = !t.archived_at;
              await archiveTracker(t.id, on);
              onClose();
              if (on) showToast(sv.archive.archived(t.name), { label: sv.undo.undo, run: () => archiveTracker(t.id, false) });
              else showToast(sv.archive.restored(t.name));
            }}>
              {tracker!.archived_at ? sv.archive.unarchiveTracker : sv.archive.archiveTracker}
            </button>
            {!tracker!.archived_at && <span className="hint center">{sv.archive.sheetHint}</span>}
          </>
        )}
        {editing && (
          <button type="button" className="btn-danger-link" onClick={async () => {
            if (!confirmDelete) return setConfirmDelete(true);
            const t = tracker!;
            await deleteTracker(t.id);
            onClose();
            showToast(sv.undo.deleted(t.name), { label: sv.undo.undo, run: () => restoreTracker(t.id) });
          }}>
            {confirmDelete ? sv.sheet.confirmDelete : sv.trackerSheet.deleteTracker}
          </button>
        )}
      </div>
    </div>
  );
}

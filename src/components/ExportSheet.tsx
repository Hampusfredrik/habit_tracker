import { useId, useMemo, useState } from 'react';
import type { Entry, Tracker, Variable } from '../db';
import { sv } from '../i18n/sv';
import { buildExport, csvFile, exportFileName, type Cell, type CsvSep, type ExportLayout, type ExportRange } from '../lib/export';
import { saveFile } from '../lib/files';
import { DownloadIcon } from './Icons';

interface Props {
  tracker: Tracker;
  variables: Variable[]; // this tracker's, archived included
  entries: Entry[]; // this tracker's
  today: Date;
  onClose: () => void;
}

type Format = 'csv' | 'xlsx';
const PERIODS: ExportRange[] = [7, 30, 90, 'all'];
const LAYOUTS: ExportLayout[] = ['entries', 'variables', 'daily'];
const PREVIEW_ROWS = 5;

export function ExportSheet({ tracker, variables, entries, today, onClose }: Props) {
  const ids = useId();
  const [format, setFormat] = useState<Format>('csv');
  const [range, setRange] = useState<ExportRange>(30);
  const [layout, setLayout] = useState<ExportLayout>('entries');
  const [sep, setSep] = useState<CsvSep>(';');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const data = useMemo(() => buildExport(tracker, variables, entries, range, layout, today), [tracker, variables, entries, range, layout, today]);
  // Newest rows first in the preview; the file itself is oldest first.
  const preview = data.rows.slice(-PREVIEW_ROWS).reverse();
  const show = (c: Cell) => (typeof c === 'number' && !(format === 'csv' && sep === ',') ? String(c).replace('.', ',') : String(c));

  const pick = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setNote('');
  };
  // Load SheetJS as soon as Excel is picked, so saving needs no network wait and
  // iOS still treats the share as part of the tap.
  const pickFormat = (f: Format) => {
    pick(setFormat)(f);
    if (f === 'xlsx') void import('../lib/xlsx').then((m) => m.preload()).catch(() => {});
  };

  const save = async () => {
    setBusy(true);
    setNote('');
    try {
      const name = exportFileName(tracker.name, layout, today, format);
      let blob: Blob;
      if (format === 'csv') {
        blob = new Blob([csvFile(data, sep)], { type: 'text/csv;charset=utf-8' });
      } else {
        const { toXlsx } = await import('../lib/xlsx');
        blob = await toXlsx(data, tracker.name);
      }
      const res = await saveFile(name, blob);
      setNote(res === 'cancelled' ? sv.settings.saveCancelled : res === 'failed' ? sv.settings.saveFailed : sv.settings.savedFile(name));
    } catch {
      setNote(sv.settings.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        <div className="grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={`${ids}-title`} className="sheet-title">{sv.export.title(tracker.name)}</h2>
          <button type="button" className="link-btn" onClick={onClose}>{sv.export.close}</button>
        </div>

        <Segment label={sv.export.fileType} cols={2} options={[['csv', 'CSV'], ['xlsx', 'Excel']]} value={format} onPick={pickFormat} />
        <Segment label={sv.export.period} cols={4} options={PERIODS.map((r) => [r, sv.export.periods[String(r)]])} value={range} onPick={pick(setRange)} />
        <Segment label={sv.export.layout} cols={3} options={LAYOUTS.map((l) => [l, sv.export.layouts[l]])} value={layout} onPick={pick(setLayout)}
          hint={sv.export.layoutHints[layout]} />
        {format === 'csv' && (
          <Segment label={sv.export.separator} cols={2} options={[[';', sv.export.semicolon], [',', sv.export.comma]]} value={sep} onPick={pick(setSep)}
            hint={sv.export.separatorHint} />
        )}

        <div className="field">
          <span className="label">{sv.export.preview(data.rows.length)}</span>
          <div className="preview-wrap">
            <div className="preview" style={{ gridTemplateColumns: `repeat(${data.header.length}, max-content)` }}>
              {data.header.map((h, i) => <span key={'h' + i} className="pv-head">{h}</span>)}
              {preview.map((r, ri) => r.map((c, ci) => <span key={ri + '-' + ci}>{show(c)}</span>))}
            </div>
          </div>
          {data.rows.length === 0 && <span className="hint">{sv.export.noRows}</span>}
        </div>

        {note && <span className="status-note" role="status">{note}</span>}

        <button type="button" className="btn-primary with-icon" onClick={save} disabled={busy}>
          <DownloadIcon size={18} />
          {busy ? sv.export.working : sv.export.save(format)}
        </button>
      </div>
    </div>
  );
}

function Segment<T extends string | number>(p: { label: string; cols: number; options: [T, string][]; value: T; onPick: (v: T) => void; hint?: string }) {
  return (
    <div className="field">
      <span className="label">{p.label}</span>
      <div className="seg" role="group" aria-label={p.label} style={{ gridTemplateColumns: `repeat(${p.cols}, minmax(0, 1fr))` }}>
        {p.options.map(([v, l]) => (
          <button key={String(v)} type="button" aria-pressed={p.value === v} onClick={() => p.onPick(v)}>{l}</button>
        ))}
      </div>
      {p.hint && <span className="hint">{p.hint}</span>}
    </div>
  );
}

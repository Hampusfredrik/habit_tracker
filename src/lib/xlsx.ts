// Excel export with SheetJS Community Edition, installed from the SheetJS CDN
// tarball (https://cdn.sheetjs.com/), not the outdated `xlsx` on the npm
// registry. It is imported lazily, so it only loads when someone exports to Excel.
// The Community Edition writes values, column widths and an autofilter, but no
// cell styles (bold headers need SheetJS Pro).

import { columnWidths, sheetName, type ExportData } from './export';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Fetch SheetJS ahead of time. */
export async function preload(): Promise<void> {
  await import('xlsx');
}

export async function toXlsx(data: ExportData, trackerName: string): Promise<Blob> {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([data.header, ...data.rows]);
  ws['!cols'] = columnWidths(data).map((wch) => ({ wch }));
  if (data.header.length) {
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.rows.length, c: data.header.length - 1 } }) };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName(trackerName));
  const out: ArrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  return new Blob([out], { type: XLSX_MIME });
}

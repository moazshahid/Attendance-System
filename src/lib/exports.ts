// CSV and Excel exports. SheetJS is loaded only when someone exports to Excel.
export type Cell = string | number | null | undefined;

export function toCSV(rows: Cell[][]) {
  return rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\n');
}

function save(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function downloadCSV(filename: string, rows: Cell[][]) {
  // BOM so Excel opens UTF-8 names correctly.
  save(new Blob(['﻿' + toCSV(rows)], { type: 'text/csv;charset=utf-8' }), filename);
}

export interface SheetSpec { name: string; rows: Cell[][]; rtl?: boolean }

/** One Excel file with one or more sheets. */
export async function downloadWorkbook(filename: string, sheets: SheetSpec[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  if (sheets.some((s) => s.rtl)) wb.Workbook = { Views: [{ RTL: true }] };
  const used = new Set<string>();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows.map((r) => r.map((c) => (c == null ? '' : c))));
    const width = s.rows.reduce((m, r) => Math.max(m, r.length), 0);
    ws['!cols'] = Array.from({ length: width }, (_, i) => ({ wch: Math.min(40, s.rows.slice(0, 400).reduce((m, r) => Math.max(m, String(r[i] ?? '').length + 2), 6)) }));
    // Excel sheet names: at most 31 characters, no []:*?/\ and unique.
    let name = s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet';
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${name.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, filename);
}

export const downloadXLSX = (filename: string, sheetName: string, rows: Cell[][]) => downloadWorkbook(filename, [{ name: sheetName, rows }]);

/** A safe file name part: letters, digits, dashes. */
export const fileSafe = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'export';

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

export async function downloadXLSX(filename: string, sheetName: string, rows: Cell[][]) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (c == null ? '' : c))));
  ws['!cols'] = (rows[1] ?? rows[0] ?? []).map((_, i) => ({ wch: Math.min(40, Math.max(8, ...rows.map((r) => String(r[i] ?? '').length + 2))) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}

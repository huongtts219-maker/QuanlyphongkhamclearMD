import * as XLSX from 'xlsx';
import { getVietnamDateIso } from './finance';

export interface ExportSheet {
  sheetName: string;
  rows: Record<string, string | number | boolean | null | undefined>[];
}

function autoFitColumns(rows: Record<string, unknown>[]): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    let maxLen = key.length;
    for (const row of rows) {
      const val = row[key];
      const str = val == null ? '' : String(val);
      if (str.length > maxLen) maxLen = str.length;
    }
    return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
  });
}

export function exportToExcel(filePrefix: string, sheets: ExportSheet[]): void {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const safeRows = sheet.rows.length > 0 ? sheet.rows : [{ 'Thông báo': 'Không có dữ liệu trong khoảng thời gian đã chọn' }];
    const worksheet = XLSX.utils.json_to_sheet(safeRows);
    worksheet['!cols'] = autoFitColumns(safeRows);
    const cleanName = sheet.sheetName.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'DuLieu';
    XLSX.utils.book_append_sheet(workbook, worksheet, cleanName);
  }
  const filename = `${filePrefix}_${getVietnamDateIso()}.xlsx`;
  XLSX.writeFile(workbook, filename);
}

export function exportToCsv(filePrefix: string, rows: Record<string, string | number | boolean | null | undefined>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escapeCell = (value: unknown): string => {
    const str = value == null ? '' : String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(',')),
  ];
  // UTF-8 BOM so Microsoft Excel opens Vietnamese characters properly
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filePrefix}_${getVietnamDateIso()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportJsonBackup(filePrefix: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filePrefix}_${getVietnamDateIso()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

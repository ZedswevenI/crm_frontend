import { Injectable } from '@angular/core';
import * as XLSX from 'xlsx';

export interface ExportColumn {
  key: string;
  label: string;
  /** Value is a date (epoch ms or ISO string) — written as dd-MM-yyyy instead of the raw value. */
  date?: boolean;
}

@Injectable({ providedIn: 'root' })
export class ExcelExportService {
  private getByPath(obj: any, path: string): any {
    if (obj === null || obj === undefined) return undefined;
    return path
      .split('.')
      .reduce((acc, part) => (acc === null || acc === undefined ? undefined : acc[part]), obj);
  }

  private formatDate(value: any): any {
    if (value === null || value === undefined || value === '') return '-';
    const d = new Date(value);
    if (isNaN(d.getTime())) return value;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  }

  private formatValue(value: any): any {
    if (value === null || value === undefined || value === '') return '-';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) return value.length ? JSON.stringify(value) : '-';
    if (typeof value === 'object') return JSON.stringify(value);
    return value;
  }

  /**
   * Flattens each row via dotted-path column keys (e.g. "student.name")
   * and writes an .xlsx file — never CSV.
   */
  exportRows(rows: any[], columns: ExportColumn[], fileName: string): void {
    const excelRows = (rows || []).map((row) => {
      const out: Record<string, any> = {};
      columns.forEach((col) => {
        const value = this.getByPath(row, col.key);
        out[col.label] = col.date ? this.formatDate(value) : this.formatValue(value);
      });
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Export');
    const finalName = fileName.toLowerCase().endsWith('.xlsx')
      ? fileName
      : `${fileName}.xlsx`;
    XLSX.writeFile(wb, finalName);
  }
}

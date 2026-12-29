import type { ExportFormat, FieldDef } from '../shared/fields';
import { bad } from './errors';

export function selectFields<T>(defs: FieldDef<T>[], keys: unknown): FieldDef<T>[] {
  if (!Array.isArray(keys) || keys.length === 0) throw bad('Select at least one field to export');
  const seen = new Set<string>();
  return keys.map((k) => {
    const f = defs.find((d) => d.key === k);
    if (!f) throw bad(`Unknown export field: ${String(k).slice(0, 50)}`);
    if (seen.has(f.key)) throw bad(`Duplicate export field: ${f.key}`);
    seen.add(f.key);
    return f;
  });
}

export function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v);
  let s = v;
  if (/^[=+\-@\t\r\n]/.test(s) || /^\s+[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const txtCell = (v: string | number) => String(v).replace(/[\t\r\n]+/g, ' ');

export function serialize<T>(rows: T[], fields: FieldDef<T>[], format: ExportFormat, header: boolean): string {
  const csv = format === 'csv';
  const cell = csv ? csvCell : txtCell;
  const sep = csv ? ',' : '\t';
  const eol = csv ? '\r\n' : '\n';
  const lines: string[] = [];
  if (header) lines.push(fields.map((f) => cell(f.label)).join(sep));
  for (const r of rows) lines.push(fields.map((f) => cell(f.get(r))).join(sep));
  return lines.length ? lines.join(eol) + eol : '';
}

export function safeFilename(name: string, suffix: string, format: ExportFormat) {
  const base = name.replace(/\.(csv|tsv|txt)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'inboxiq';
  return `${base}-${suffix}.${format}`;
}

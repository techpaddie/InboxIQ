import type { ParsePreview } from '../shared/types';
import { parseEmail, unwrap } from './verify/syntax';

export interface Table {
  columns: string[];
  hasHeader: boolean;
  rows: string[][];
  emailColumn: number;
}

const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(unwrap(s));
const HEADER_RE = /e-?mail|courriel|correo/i;

export function parseCsv(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim()));
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else cell += c;
  }
  endRow();
  return rows;
}

function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  let best = ',';
  let bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map((l) => l.replace(/"[^"]*"/g, '').split(d).length - 1);
    if (!counts[0]) continue;
    const consistent = counts.filter((c) => c === counts[0]).length / counts.length;
    const score = consistent * 100 + Math.min(counts[0], 50);
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

function flat(text: string): Table {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n|\r/)) {
    const t = line.trim();
    if (!t) continue;
    if (/^[^,;]*<[^<>]*@[^<>]*>$/.test(t)) { rows.push([t]); continue; }
    for (const part of t.split(/[,;\t]+|\s+/)) if (part.trim()) rows.push([part.trim()]);
  }
  return { columns: ['Email'], hasHeader: false, rows, emailColumn: 0 };
}

export function parseList(input: string, filename = '', hasHeaderOverride?: boolean): Table {
  const text = input.replace(/^\uFEFF/, '');
  const isCsv = /\.(csv|tsv)$/i.test(filename);
  const delim = detectDelimiter(text);
  const grid = parseCsv(text, delim);
  if (!grid.length) return { columns: ['Email'], hasHeader: false, rows: [], emailColumn: 0 };

  const sample = grid.slice(0, 200);
  const width = sample.reduce((m, r) => Math.max(m, r.length), 1);
  const hits = Array.from({ length: width }, (_, c) => sample.filter((r) => looksLikeEmail(r[c] ?? '')).length);

  if (!isCsv) {
    // Pasted or TXT input is a free-form list unless it is clearly tabular.
    const multi = hits.filter((h) => h > 0).length > 1;
    const uniform = sample.every((r) => r.length === width);
    const headerish = !grid[0].some(looksLikeEmail) && grid[0].some((c) => HEADER_RE.test(c));
    if (width === 1 || multi || !uniform || (!headerish && hits.every((h) => h === 0))) {
      if (width === 1 && (hasHeaderOverride ?? headerish)) return { columns: [grid[0][0] || 'Email'], hasHeader: true, rows: grid.slice(1), emailColumn: 0 };
      const f = flat(text);
      return hasHeaderOverride && f.rows.length ? { ...f, columns: [f.rows[0][0]], hasHeader: true, rows: f.rows.slice(1) } : f;
    }
  }

  let emailColumn = hits.indexOf(Math.max(...hits));
  const first = grid[0];
  const headerCol = first.findIndex((c) => HEADER_RE.test(c) && !c.includes('@'));
  if (hits[emailColumn] === 0 && headerCol >= 0) emailColumn = headerCol;
  const hasHeader = hasHeaderOverride ?? (!first.some((c) => c.includes('@')) && (headerCol >= 0 || hits[emailColumn] > 0));
  const columns = Array.from({ length: width }, (_, c) => (hasHeader && first[c]) || `Column ${c + 1}`);
  return { columns, hasHeader, rows: hasHeader ? grid.slice(1) : grid, emailColumn };
}

export function extractEmails(table: Table, column = table.emailColumn) {
  const seen = new Set<string>();
  const out: { original: string; email: string; duplicate: boolean }[] = [];
  for (const r of table.rows) {
    const original = (r[column] ?? '').trim().slice(0, 500);
    if (!original) continue;
    const email = parseEmail(original).email || original;
    out.push({ original, email, duplicate: seen.has(email) });
    seen.add(email);
  }
  return out;
}

export function preview(table: Table, column = table.emailColumn): ParsePreview {
  const rows = extractEmails(table, column);
  const duplicateCount = rows.filter((r) => r.duplicate).length;
  return {
    columns: table.columns, hasHeader: table.hasHeader, emailColumn: column, totalRows: rows.length,
    sample: table.rows.slice(0, 5), uniqueCount: rows.length - duplicateCount, duplicateCount,
  };
}

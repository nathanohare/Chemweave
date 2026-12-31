// Which rows of a sheet an SD file holds as records, and what it leaves out. Small and apart from
// sheet-files.ts, so the question asked before a save needs no more loaded.
import type { Sheet } from '../sheet/workbook';
import { colOf, keyOf, rowOf } from '../sheet/refs';
import { isError, readTyped, type CellError } from '../sheet/values';
import { sdHeader, sdValue } from './sd-text';

/** The structure of a cell, or none. */
type Structured = NonNullable<ReturnType<Sheet['cell']>>['structure'];

/** What a cell shows, as text for a file. */
// duplicate-ok: the grid's own (sheet-mode.ts) says #BUSY! for a value still being worked out, which no file should hold
export function cellText(s: Sheet, r: number, c: number): string {
  const v = s.values.get(keyOf(r, c));
  if (s.cell(r, c)?.structure) return typeof v === 'string' ? v : '';
  if (v === undefined || v === null) return '';
  if (isError(v)) return (v as CellError).code === '#BUSY!' ? '' : (v as CellError).code;
  return s.shownText(r, c);
}

/** A data item's header that SD export takes for the records' titles (sdfText). */
export const TITLE_HEAD = /^(name|compound|title)$/i;

/** The structure column of a sheet: the one with the most structures. */
export function structureColumn(s: Sheet): number {
  const count = new Map<number, number>();
  for (const [k, c] of s.cells) if (c.structure) count.set(k % 16384, (count.get(k % 16384) ?? 0) + 1);
  let best = -1, n = 0;
  for (const [c, m] of count) if (m > n) { best = c; n = m; }
  return best;
}

/**
 * A cell as an SD data item: as it shows, except a number typed into the cell and shown in the
 * format its typing gave it (none, or 1.00E-05 for 1e-5), which is written as typed: 7.50 stays
 * 7.50, and General's 1.23456789 is written in full. A format chosen for the cell is kept.
 */
function sdfItemText(s: Sheet, r: number, c: number): string {
  const input = s.cell(r, c)?.input;
  const v = s.values.get(keyOf(r, c));
  if (input && typeof v === 'number') {
    const typed = readTyped(input);
    const fmt = s.styleAt(r, c)?.numFmt;
    const same = typed.format ? fmt === typed.format : !fmt || fmt === 'General';
    if (typed.formula === undefined && typed.value === v && same) return input.trim();
  }
  return cellText(s, r, c);
}

/** Marks the title column's entry among a record's data items. */
export const TITLE = Symbol('title');

/** What an SD file of a sheet holds: its records (row, structure, data items), which column is their title, and whether text above the header row or in a note under the table is left out. Null with no structures. */
export function sdfPlan(s: Sheet): { records: { r: number; st: Structured; data: (readonly [string | typeof TITLE, string])[] }[]; titleCol: number | undefined; leavesText: boolean } | null {
  // (only what is in use is looked at: one value far down and right would have it look at every empty cell between)
  const byRow = new Map<number, Set<number>>(), used = new Set<number>(s.colDefs.keys());
  const use = (k: number) => { const r = rowOf(k), c = colOf(k); used.add(c); const row = byRow.get(r); if (row) row.add(c); else byRow.set(r, new Set([c])); };
  for (const keys of [s.cells.keys(), s.values.keys(), s.spillOwner.keys()]) for (const k of keys) use(k);
  const cols = [...used].filter((c) => c <= s.lastCol).sort((a, b) => a - b);
  // (a wide row and a long column of values make a grid of mostly nothing: a row's own columns are looked at, not every one.
  // A property column has values where no cell is)
  const colsOf = (r: number) => [...new Set([...(byRow.get(r) ?? []), ...s.colDefs.keys()])].filter((c) => c <= s.lastCol).sort((a, b) => a - b);
  const isHead = (r: number, c: number) => /^structures?$/i.test(s.shownText(r, c).trim());
  let col = structureColumn(s);
  // (records with no atoms only: the column headed Structure, as an SD file opens)
  for (let r = 0; col < 0 && r <= Math.min(s.lastRow, 20); r++) for (const c of cols) if (col < 0 && isHead(r, c)) col = c;
  if (col < 0) return null;
  // the header row: the row whose structure column reads "Structure" (as an SD file opens), above
  // the first structure; else the frozen header row; else the first row with text and no
  // structure in the structure column (found upward from the first structure, past blank rows)
  let first = 0;
  while (first <= s.lastRow && !s.cell(first, col)?.structure) first++;
  // (a row with nothing in it, and no property column)
  const blank = (r: number) => !byRow.has(r) && !s.colDefs.size;
  const hasText = (r: number) => { if (blank(r)) return false; for (const c of colsOf(r)) if (c !== col && s.shownText(r, c).trim()) return true; return false; };
  let headRow = first - 1;
  while (headRow >= 0 && !isHead(headRow, col)) headRow--;
  // (a first record with no atoms has no structure, and must not be taken for the header, so the
  // frozen row is the header; but a frozen title row over the real header row is not: a row
  // between it and the first structure that holds only text, in more cells than the frozen row
  // or under a frozen row of one cell, is the header)
  const frozen = s.frozen.rows;
  if (headRow < 0) {
    let near = first - 1;
    while (near >= 0 && !hasText(near)) near--;
    const f = frozen - 1;
    const filled = (r: number) => { let n = 0; for (const c of cols) if (c !== col && s.shownText(r, c).trim()) n++; return n; };
    const allText = (r: number) => { for (const c of cols) if (c !== col && s.shownText(r, c).trim() && typeof s.value(r, c) !== 'string') return false; return true; };
    headRow = frozen > 0 && f < first && hasText(f) ? f : near;
    if (headRow === f && near > f && allText(near) && (filled(near) > filled(f) || filled(f) === 1)) headRow = near;
    // (a row whose only text is a renamed structure column's header, its data columns' headers
    // left blank, is the header row under a frozen title of one cell: a title is not a header)
    const colOnly = (r: number) => s.shownText(r, col).trim() !== '' && !hasText(r);
    if (headRow === f && f >= 0 && filled(f) + (s.shownText(f, col).trim() ? 1 : 0) === 1) {
      let r = first - 1;
      while (r > f && !hasText(r) && !colOnly(r)) r--;
      if (r > f && colOnly(r)) headRow = r;
    }
  }
  const names: [number, string][] = [];
  for (const c of cols) {
    if (c === col) continue;
    const h = headRow >= 0 ? s.shownText(headRow, c).trim() : '';
    names.push([c, h || `Column ${c + 1}`]);
  }
  const titleCol = names.find(([, h]) => TITLE_HEAD.test(h))?.[0];
  // the structure column's own header, for text typed there in place of a structure ("pending"). A
  // text alone in its row over the first structure is a note or a renamed header, unless the column is headed Structure
  const colHead = headRow >= 0 ? s.shownText(headRow, col).trim() : '', headed = headRow >= 0 && isHead(headRow, col);
  const records: { r: number; st: Structured; data: (readonly [string | typeof TITLE, string])[] }[] = [];
  let leavesText = false;
  for (let r = 0; r < headRow && !leavesText; r++) if (hasText(r) || s.shownText(r, col).trim()) leavesText = true;
  const last = Math.max(s.lastRow, s.lastDataRow);
  // (from under the header: records with no structure above the first drawn one are records too)
  const place = new Map(names.map(([c], i) => [c, i]));
  const namesOf = (r: number) => colsOf(r).filter((c) => c !== col).map((c) => names[place.get(c)!]);
  const items = (r: number) => (blank(r) ? [] : namesOf(r)).map(([c, h]) => [c === titleCol ? TITLE : h, sdfItemText(s, r, c)] as const).filter(([h, v]) => (h === TITLE ? v !== '' : sdValue(v) !== ''));
  // (two columns of one header are told apart by their order in the record, so an empty one with a filled one after it is written, empty)
  const repeated = new Set<string>(), once = new Set<string>();
  for (const [c, h] of names) if (c !== titleCol) { const k = sdHeader(h); if (once.has(k)) repeated.add(k); once.add(k); }
  const twice = repeated.size ? names.flatMap(([c, h], i) => (c !== titleCol && repeated.has(sdHeader(h)) ? [i] : [])) : [];
  const placed = (r: number, had: ReturnType<typeof items>): ReturnType<typeof items> => {
    if (!repeated.size || !had.some(([h]) => h !== TITLE && repeated.has(sdHeader(h)))) return had;
    const later = new Set<string>(), out: (readonly [string | typeof TITLE, string])[] = [];
    // (its own columns, and those of a header that is there twice up to the last one filled)
    const own = namesOf(r).map(([c]) => place.get(c)!), at = [...new Set([...own, ...twice.filter((i) => i < own[own.length - 1])])].sort((a, b) => b - a);
    for (const i of at) {
      const [c, h] = names[i], v = sdfItemText(s, r, c), k = sdHeader(h);
      if (c === titleCol) { if (v !== '') out.push([TITLE, v]); continue; }
      if (sdValue(v) === '' && !later.has(k)) continue;
      if (repeated.has(k)) later.add(k);
      out.push([h, v]);
    }
    return out.reverse();
  };
  // (the row of the last record written)
  let lastRecord = -1;
  // (and of the last one that is a record whatever is in the structure column: one with a structure or another item)
  let lastSure = last;
  while (lastSure > headRow && !s.cell(lastSure, col)?.structure && !items(lastSure).length) lastSure--;
  for (let r = headRow + 1; r <= last; r++) {
    if (blank(r)) continue;
    const st = s.cell(r, col)?.structure;
    // (the title column's text is the record's title, not a data item; another column of the same header is one)
    const data: (readonly [string | typeof TITLE, string])[] = placed(r, items(r));
    // (nor is one alone in its row under the table, with an empty row between it and the last record: a footnote)
    const note = !data.length && ((r < first && !headed) || (lastRecord >= 0 && r > lastRecord + 1 && r > lastSure));
    const instead = st || note ? '' : sdValue(sdfItemText(s, r, col));
    if (instead) data.push([colHead || 'Structure', instead]);
    if (note && !st && sdValue(sdfItemText(s, r, col))) leavesText = true;
    if (!st && !data.length) continue;
    lastRecord = r;
    records.push({ r, st, data });
  }
  return { records, titleCol, leavesText };
}

/** Whether an SD file of a sheet would leave out text: a title or notes above its header row, or a note under its table. */
export function sdfLeavesText(s: Sheet): boolean {
  return sdfPlan(s)?.leavesText ?? false;
}

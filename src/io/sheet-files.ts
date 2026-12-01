// Sheet files: Excel workbooks (.xlsx, and .xlsm with their macros kept), CSV text, and SD files
// of structures with their data. Old Excel (.xls) and OpenDocument (.ods) spreadsheets open too,
// and save as .xlsx.
// CSV and SD files hold only values, so they keep one sheet (the one showing) as it looks:
// numbers as they are shown, structures as SMILES (CSV) or molfiles (SD).

import { flattenNote, type Flattened } from './molfile-3d';
import { Doc, Contents } from '../model';
import type { DocStyle } from '../style';
import { addMolfile, writeMolFile } from './chem-formats';
import { Workbook, Sheet } from '../sheet/workbook';
import { molProgramLine } from '../chem/molfile-header';
import { keyOf, fixSheetName } from '../sheet/refs';
import { isError, CellError, readTyped } from '../sheet/values';
import { parseDelimited, toDelimited } from '../sheet/csv';
import { structureDoc, structurePrint } from '../sheet/structure-doc';
import { writeXlsx, readXlsx, XlsxPictures } from './xlsx';
import { readXls, isXls } from './xls';
import { readOds, isOds } from './ods';
import { baseName } from './path-name';

export interface SheetFileDeps extends XlsxPictures {
  /** Waits until every structure's properties (and SMILES) are worked out. */
  settled(): Promise<void>;
  /** An SD record's 3-D structure laid out flat with its stereochemistry kept (src/io/molfile-3d.ts); left out where there is no engine. */
  flattenMolfile?(molblock: string): Promise<Flattened>;
}

/** The start of a zip file (PK, then 3 and 4): two letters alone could be the head of a CSV column. */
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
const extOf = (name: string) => (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const baseOf = (name: string) => baseName(name).replace(/\.[^.]+$/, '');

/** Open a sheet file. */
export async function readSheetFile(bytes: Uint8Array, name: string, deps: SheetFileDeps): Promise<{ book: Workbook; warnings: string[] }> {
  const ext = extOf(name);
  if (ext === 'ods' || isOds(bytes)) return readOds(bytes);
  if (ext === 'xlsx' || ext === 'xlsm' || (isZip(bytes) && !['csv', 'tsv', 'txt', 'sdf', 'sd'].includes(ext))) return withMacroNote(await readXlsx(bytes, deps), ext);
  if (ext === 'xls' || isXls(bytes)) return readXls(bytes);
  const text = decodeText(bytes);
  if (ext === 'sdf' || ext === 'sd') {
    // a record whose stereo is given only by 3-D coordinates is drawn from the engine's flat layout
    // of it (one at a time); the record itself is still what is kept and written back
    if (!deps.flattenMolfile) return readSdf(text, baseOf(name));
    const drawn: (string | undefined)[] = [];
    let failed = 0;
    for (const rec of parseSdf(text)) {
      const f = await deps.flattenMolfile(rec.molblock);
      drawn.push(f.flattened ? f.molblock : undefined);
      if (f.failed) failed++;
    }
    const got = readSdf(text, baseOf(name), undefined, drawn);
    return failed ? { ...got, warnings: [...got.warnings, flattenNote(failed)] } : got;
  }
  return { book: bookFromText(text, baseOf(name), ext === 'tsv' ? '\t' : 'auto'), warnings: [] };
}

/** Save a workbook in the format its name ends with. */
export async function writeSheetFile(book: Workbook, name: string, deps: SheetFileDeps): Promise<Uint8Array | string> {
  const ext = extOf(name);
  // structures' SMILES (and property columns) must be worked out before saving
  book.recalc();
  await deps.settled();
  book.recalc();
  if (ext === 'csv') return '﻿' + csvText(book.sheet);
  if (ext === 'sdf' || ext === 'sd') return sdfText(book.sheet, book.drawingStyle);
  return writeXlsx(book, deps, { macros: ext === 'xlsm' });
}

/** Says that a workbook's macros are kept but never run (and lost when it is saved as .xlsx). */
function withMacroNote(got: { book: Workbook; warnings: string[] }, ext: string): { book: Workbook; warnings: string[] } {
  if (got.book.macros) {
    got.warnings.unshift(ext === 'xlsm'
      ? 'This workbook has macros (VBA). They are kept as they are and saved back into the .xlsm file, but never run here.'
      : 'This workbook has macros (VBA), which are never run here. Save it as .xlsm to keep them.');
  }
  return got;
}

/**
 * UTF-8 (with or without a byte-order mark), UTF-16 with its byte-order mark (FF FE little-endian,
 * FE FF big-endian: the Unicode Standard, 23.8), else Windows' Western European code page, as Excel writes CSV.
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// ---------------------------------------------------------------- CSV

/** A table of text as a workbook of one sheet; numbers, percentages and formulas are read as Excel reads them. */
export function bookFromText(text: string, sheetName: string, sep: ',' | '\t' | 'auto' = 'auto'): Workbook {
  const rows = parseDelimited(text, sep);
  const wb = new Workbook([safeSheetName(sheetName)]);
  // the file's text is shown as it was written (Q1 stays Q1, not Q₁)
  wb.autoChem = false;
  const s = wb.sheets[0];
  wb.build(() => {
    rows.forEach((row, r) => row.forEach((field, c) => { if (field !== '') s.setInput(r, c, field); }));
  });
  return wb;
}

/** A sheet as CSV: each cell as it shows (structures as SMILES). */
export function csvText(s: Sheet): string {
  const rows = sheetRows(s).map((line, r) => line.map((f, c) => (formulaLike(s, r, c, f) ? `'${f}` : f)));
  return toDelimited(rows, ',', (f) => f.startsWith("'") && FORMULA_START.test(f.slice(1)));
}

/** A field another program reading the CSV would take for a formula (OWASP, CSV Injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** A number as a number format writes it, with a sign and perhaps a unit (-5, +1.5E+03, -12.5%, -78 °C). */
const SIGNED_NUMBER = /^[+-][\d.,]*\d[\d.,]*(?:E[+-]?\d+)?%?(?: [\p{L}°µ%/]+)*$/u;

/**
 * After a leading + or -, what makes the rest a formula: a bracket, ! (another sheet), | (DDE),
 * =, a cell reference (A1, $B$2) not run into other letters or digits, or sums of numbers (1+2).
 */
const SIGNED_FORMULA = /[()!|=]|(?:^|[^\p{L}\d_.$])\$?[A-Za-z]{1,3}\$?\d+(?![\p{L}\d_.(])|\d\s*[-+*/^&]\s*[\d.$]/u;

/**
 * Does this field need an apostrophe before it, so that Excel and other spreadsheet programs
 * opening the CSV show it rather than run it as a formula? Text (and a structure's SMILES)
 * starting with = @ a tab or a return always does, as OWASP's CSV Injection guidance has it;
 * starting with + or -, when the rest reads as a formula (so "-", "+/-" and -OH stay as they
 * are). A number is written as it shows (-5 stays -5) unless its format makes it start like a formula.
 */
function formulaLike(s: Sheet, r: number, c: number, field: string): boolean {
  if (!FORMULA_START.test(field)) return false;
  const v = s.values.get(keyOf(r, c));
  if (typeof v === 'number' && !s.cell(r, c)?.structure) return !SIGNED_NUMBER.test(field);
  return !/^[+-]/.test(field) || SIGNED_FORMULA.test(field.slice(1));
}

/** The used part of a sheet as rows of text. */
export function sheetRows(s: Sheet): string[][] {
  const rows: string[][] = [];
  const r2 = Math.max(s.lastRow, s.lastDataRow), c2 = s.lastCol;
  for (let r = 0; r <= r2; r++) {
    const line: string[] = [];
    for (let c = 0; c <= c2; c++) line.push(cellText(s, r, c));
    rows.push(line);
  }
  return rows;
}

function cellText(s: Sheet, r: number, c: number): string {
  const v = s.values.get(keyOf(r, c));
  if (s.cell(r, c)?.structure) return typeof v === 'string' ? v : '';
  if (v === undefined || v === null) return '';
  if (isError(v)) return (v as CellError).code === '#BUSY!' ? '' : (v as CellError).code;
  return s.shownText(r, c);
}

/** Excel's rules for sheet names: at most 31 characters, none of \ / ? * [ ] :, no apostrophe at either end, not History, and none of `others` ("Name (2)" then). */
export function safeSheetName(name: string, others: readonly string[] = []): string {
  return fixSheetName(name, others);
}

/** A safe sheet name that no name in `taken` matches ignoring capitals (the reading loops' name). */
export function uniqueSheetName(name: string, taken: readonly string[]): string {
  return safeSheetName(name, taken);
}

// ---------------------------------------------------------------- SD files

/** The records of an SD file: each molfile with its data items. */
export function parseSdf(text: string): { molblock: string; title: string; data: [string, string][] }[] {
  const out: { molblock: string; title: string; data: [string, string][] }[] = [];
  // (the line break after each $$$$ goes with it, so a first record with an empty title line keeps that line)
  for (const rec of text.replace(/\r\n?/g, '\n').split(/^\$\$\$\$[^\n]*(?:\n|$)/m)) {
    if (!rec.trim()) continue;
    const lines = rec.split('\n');
    const end = lines.findIndex((l) => l.startsWith('M  END'));
    if (end < 0) continue;
    const molblock = lines.slice(0, end + 1).join('\n');
    const data: [string, string][] = [];
    for (let i = end + 1; i < lines.length; i++) {
      const m = /^>.*?<([^>]+)>/.exec(lines[i]);
      if (!m) continue;
      const value: string[] = [];
      for (i++; i < lines.length && lines[i].trim() !== ''; i++) value.push(lines[i]);
      data.push([m[1].trim(), value.join('\n')]);
    }
    out.push({ molblock, title: lines[0].trim(), data });
  }
  return out;
}

/** An SD file as a sheet: a structure column, the names (titles) if any, then a column for each data item. */
export function readSdf(text: string, sheetName: string, style?: DocStyle, drawn: (string | undefined)[] = []): { book: Workbook; warnings: string[] } {
  const recs = parseSdf(text);
  const wb = new Workbook([safeSheetName(sheetName)]);
  const st = style ?? wb.drawingStyle;
  const s = wb.sheets[0];
  const fields: string[] = [];
  for (const r of recs) for (const [k] of r.data) if (!fields.includes(k)) fields.push(k);
  const named = recs.some((r) => r.title);
  let failed = 0;
  wb.build(() => {
    const head = ['Structure', ...(named ? ['Name'] : []), ...fields];
    head.forEach((h, c) => { s.setInput(0, c, h); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: head.length - 1 }, { bold: true, borders: { bottom: { style: 'thin' } } });
    s.setColWidth(0, 160);
    recs.forEach((rec, i) => {
      const r = i + 1;
      // (an SD file's record: a real file, so its crossed double bonds stay crossed)
      // (`drawn`: a 3-D record laid out flat by the engine, drawn in its place)
      const contents = molblockContents(drawn[i] ?? rec.molblock, st, { fromFile: true });
      // (the record itself is kept with the drawing, to be written back while it is unchanged)
      if (contents) { if (contents.atoms.length) s.setStructure(r, 0, contents, { molblock: rec.molblock, print: structurePrint(contents) }); }
      else failed++;
      let c = 1;
      if (named) { if (rec.title) s.setInput(r, c, rec.title); c++; }
      const byName = new Map(rec.data);
      for (const f of fields) {
        const v = byName.get(f);
        if (v !== undefined && v !== '') s.setInput(r, c, sdfInput(v.includes('\n') ? v : v.trim()));
        c++;
      }
    });
    s.setFrozen(1, 0);
  });
  const warnings = failed ? [`${failed} structure${failed > 1 ? 's' : ''} could not be read.`] : [];
  return { book: wb, warnings };
}

/**
 * An SD data item as a cell's typing: the item exactly as written. A number stays a number (for
 * sorting and formulas), however it is written (7.50, 1e-5, .5, +3), as does a plain percentage
 * (85%); the cell keeps the item as typed, and saving writes it back so (sdfItemText). Anything
 * the sheet would read as something else (a formula, a date, 00123, TRUE, 1,234) is kept as text.
 */
function sdfInput(v: string): string {
  const t = readTyped(v);
  if (t.formula === undefined && t.value === v && v[0] !== "'") return v;
  if (typeof t.value === 'number' && SD_NUMBER.test(v)) return v;
  return `'${v}`;
}

/** A number in an SD data item that stays a number: no leading zeros (00123 is a code), or a plain percentage. */
const SD_NUMBER = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$|^-?(?:0|[1-9]\d*)(?:\.\d+)?%$/;

/** A molfile (V2000 or V3000) drawn in a style, through the same reader as File > Open (null when it can't be read). */
export function molblockContents(molblock: string, style: DocStyle, opts: { fromFile?: boolean } = {}): Contents | null {
  const d = new Doc();
  d.style = { ...style };
  try {
    d.bulk(() => { addMolfile(d, molblock, 0, 0, opts); });
  } catch {
    return null;
  }
  return d.contents();
}

/** The structure column of a sheet: the one with the most structures. */
function structureColumn(s: Sheet): number {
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
const TITLE = Symbol('title');

/** A sheet as an SD file: a record for each row with a structure, the other columns as data items named by their headers. */
export function sdfText(s: Sheet, style: DocStyle): string {
  const isHead = (r: number, c: number) => /^structures?$/i.test(s.shownText(r, c).trim());
  let col = structureColumn(s);
  // (records with no atoms only: the column headed Structure, as an SD file opens)
  for (let r = 0; col < 0 && r <= Math.min(s.lastRow, 20); r++) for (let c = 0; col < 0 && c <= s.lastCol; c++) if (isHead(r, c)) col = c;
  if (col < 0) throw new Error('There are no structures in this sheet to save as an SD file.');
  // the header row: the row whose structure column reads "Structure" (as an SD file opens), above
  // the first structure; else the frozen header row; else the first row with text and no
  // structure in the structure column (found upward from the first structure, past blank rows)
  let first = 0;
  while (first <= s.lastRow && !s.cell(first, col)?.structure) first++;
  const hasText = (r: number) => { for (let c = 0; c <= s.lastCol; c++) if (c !== col && s.shownText(r, c).trim()) return true; return false; };
  let headRow = first - 1;
  while (headRow >= 0 && !isHead(headRow, col)) headRow--;
  // (a first record with no atoms has no structure, and must not be taken for the header)
  const frozen = s.frozen.rows;
  if (headRow < 0 && frozen > 0 && frozen - 1 < first && hasText(frozen - 1)) headRow = frozen - 1;
  else if (headRow < 0) { headRow = first - 1; while (headRow >= 0 && !hasText(headRow)) headRow--; }
  const names: [number, string][] = [];
  for (let c = 0; c <= s.lastCol; c++) {
    if (c === col) continue;
    const h = headRow >= 0 ? s.shownText(headRow, c).trim() : '';
    names.push([c, h || `Column ${c + 1}`]);
  }
  const titleCol = names.find(([, h]) => /^(name|compound|title)$/i.test(h))?.[0];
  const out: string[] = [];
  const last = Math.max(s.lastRow, s.lastDataRow);
  // (from under the header: records with no structure above the first drawn one are records too)
  for (let r = headRow + 1; r <= last; r++) {
    const st = s.cell(r, col)?.structure;
    // (the title column's text is the record's title, not a data item; another column of the same header is one)
    const data = names.map(([c, h]) => [c === titleCol ? TITLE : h, sdfItemText(s, r, c)] as const).filter(([, v]) => v !== '');
    if (!st && !data.length) continue;
    // a record read from an SD file goes back as it was while its drawing is unchanged; any other
    // is written as a file molfile (labels kept as aliases, abbreviations as superatom groups)
    let mb = st?.source && structurePrint(st.contents) === st.source.print ? st.source.molblock
      : st?.contents.atoms.length ? writeMolFile(structureDoc(st.contents, style)).text.replace(/\n$/, '') : null;
    if (!mb) mb = `\n${molProgramLine()}\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END`;
    const lines = mb.replace(/\r\n?/g, '\n').split('\n');
    lines[0] = titleCol !== undefined ? cellText(s, r, titleCol).replace(/\n/g, ' ').slice(0, 80) : '';
    out.push(lines.join('\n'));
    for (const [h, v] of data) {
      if (h === TITLE) continue;
      out.push(`> <${h.replace(/[<>]/g, '')}>`, v.replace(/\n\s*\n/g, '\n'), '');
    }
    out.push('$$$$');
  }
  return out.join('\n') + '\n';
}

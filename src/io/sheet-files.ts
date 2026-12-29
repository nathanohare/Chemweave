// Sheet files: Excel workbooks (.xlsx, and .xlsm with their macros kept), CSV text, and SD files
// of structures with their data. Old Excel (.xls) and OpenDocument (.ods) spreadsheets open too,
// and save as .xlsx.
// CSV and SD files hold only values, so they keep one sheet (the one showing) as it looks:
// numbers as they are shown, structures as SMILES (CSV) or molfiles (SD).

import { CSV_SEPARATORS, sheetPrefs } from '../sheet/sheet-prefs';
import { flattenEach, flattenNote, type Flattened } from './molfile-3d';
import { Doc, Contents } from '../model';
import type { DocStyle } from '../style';
import { addMolfile, molfileToSave, molNoteSentences, queryNotes, type MolNoteSource, type QueryCounts } from './chem-formats';
import { Workbook, Sheet, makeStructure } from '../sheet/workbook';
import { molProgramLine } from '../chem/molfile-header';
import { keyOf, colOf, fixSheetName, MAX_COLS, MAX_ROWS } from '../sheet/refs';
import { ChemistryEngineError, readTyped } from '../sheet/values';
import { detectSeparator, SEPARATOR_HEAD, parseDelimited, toDelimited } from '../sheet/csv';
import { structureDoc, structurePrint } from '../sheet/structure-doc';
import { writeXlsx, readXlsx, XlsxPictures } from './xlsx';
import { readXls, isXls } from './xls';
import { readOds, isOds } from './ods';
import { ODF_PASSWORD_NOTE } from './sheet-sniff';
import { baseName } from './path-name';
import { PASSWORD_NOTE, passwordKind, odfWithPassword } from './ooxml';
import { sdHeader, sdTitle, sdValue, titleCut } from './sd-text';
import { TITLE, TITLE_HEAD, cellText, sdfPlan, structureColumn } from './sdf-plan';
import { withoutBom } from '../text/bom';
import { guessCodePage } from '../text/code-page';

export interface SheetFileDeps extends XlsxPictures {
  /** Waits until every structure's properties (and SMILES) are worked out. */
  settled(): Promise<void>;
  busy?(): boolean;
  /** Why the chemistry engine cannot work anything out (it failed to load or stopped for good), or undefined. */
  failure?(): string | undefined;
  /** An SD record's 3-D structure laid out flat with its stereochemistry kept (src/io/molfile-3d.ts); left out where there is no engine. */
  flattenMolfile?(molblock: string): Promise<Flattened>;
  /** How far laying out an SD file's 3-D records has got (`done` of `total`), for a big file's progress. */
  progress?(done: number, total: number): void;
}

/** The start of a zip file (PK, then 3 and 4): two letters alone could be the head of a CSV column. */
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
const extOf = (name: string) => (/\.([^.\\/]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const baseOf = (name: string) => baseName(name).replace(/\.[^.]+$/, '');

/** Open a sheet file. */
export async function readSheetFile(bytes: Uint8Array, name: string, deps: SheetFileDeps, query?: QueryCounts): Promise<{ book: Workbook; warnings: string[] }> {
  const ext = extOf(name);
  // (a file with a password to open is a compound file whatever its name says: not read as text, nor called damaged)
  // (a legacy Word or Excel file with a password too, before the name is looked at: it is not a workbook whatever it is called)
  if (passwordKind(bytes) !== null) throw new Error(PASSWORD_NOTE);
  // (and an OpenDocument file with one, a text or a spreadsheet, named .csv or .txt: not read as the text of its zip)
  if (odfWithPassword(bytes)) throw new Error(ODF_PASSWORD_NOTE);
  if (ext === 'ods' || isOds(bytes)) return readOds(bytes);
  if (ext === 'xlsx' || ext === 'xlsm' || (isZip(bytes) && !['csv', 'tsv', 'txt', 'sdf', 'sd'].includes(ext))) return withMacroNote(await readXlsx(bytes, deps), ext);
  if (ext === 'xls' || isXls(bytes)) return readXls(bytes);
  const text = decodeCsvText(bytes);
  if (ext === 'sdf' || ext === 'sd') {
    // a record whose stereo is given only by 3-D coordinates is drawn from the engine's flat layout
    // of it (one at a time); the record itself is still what is kept and written back
    if (!deps.flattenMolfile) return readSdf(text, baseOf(name), undefined, [], { query });
    // (the file is split into records once, and the same records are read into the sheet)
    const parsed = readSdRecords(text);
    // (only the records that fit on the sheet below its header: readSdf leaves the others out)
    const flat = await flattenEach(parsed.records.slice(0, MAX_ROWS - 1).map((r) => r.molblock), deps.flattenMolfile, deps.progress);
    const drawn = flat.map((f) => (f.flattened ? f.molblock : undefined));
    const flatFailed = flat.map((f) => f.failed);
    return readSdf(text, baseOf(name), undefined, drawn, { parsed, flatFailed, query });
  }
  const warnings: string[] = [];
  return { book: bookFromText(text, baseOf(name), ext === 'tsv' ? '\t' : 'auto', warnings), warnings };
}

/**
 * Save a workbook in the format its name ends with. `notes`, when given, is told in sentences what an SD file's
 * molfiles hold differently from the structures (molNoteSentences).
 */
export async function writeSheetFile(book: Workbook, name: string, deps: SheetFileDeps, notes?: string[], opts: { sheet?: Sheet; whole?: boolean } = {}): Promise<Uint8Array | string> {
  // (the sheet a CSV or SD file is of: read now, before any wait in which another sheet may be shown)
  const showing = opts.sheet ?? book.sheet;
  const ext = extOf(name);
  const sd = ext === 'sdf' || ext === 'sd';
  const sdText = () => { const mols: MolNoteSource[] = []; const text = sdfText(showing, book.drawingStyle, mols); notes?.push(...molNoteSentences(mols)); return text; };
  // structures' SMILES (and property columns) must be worked out before saving
  book.recalc();
  // (bounded: a formula that asks the engine something new on every recalculation can't hold a save forever)
  for (let round = 0; round < 20; round++) {
    await deps.settled();
    book.recalc();
    if (!deps.busy?.()) break;
  }
  // only while the engine can't work anything out: one structure it skipped while it works is that
  // cell's own error, saved as the error it is, not a reason to refuse the whole file
  if (!deps.failure?.()) {
    if (ext === 'csv') return '\ufeff' + csvText(showing);
    if (sd) return sdText();
    return writeXlsx(book, deps, { macros: ext === 'xlsm', notes, whole: opts.whole });
  }
  const sheets = ext === 'csv' || sd ? [showing] : book.sheets;
  for (const s of sheets) {
    const failed = s.chemistryFailures.values().next().value;
    if (failed) throw new Error(`${deps.failure?.() ?? failed.detail} The file was not saved because some chemistry results could not be calculated.`);
  }
  if (ext === 'csv' || sd) {
    const s = showing;
    const molCol = sd ? structureColumn(s) : -1;
    for (const [key, cell] of s.cells) {
      if (!cell.structure || colOf(key) === molCol) continue;
      const failed = s.values.get(key);
      if (failed instanceof ChemistryEngineError) throw new Error(`${deps.failure?.() ?? failed.detail} The file was not saved because some structures could not be written as SMILES. Saving as .xlsx keeps the drawn structures.`);
    }
  }
  if (ext === 'csv') return '﻿' + csvText(showing);
  if (sd) return sdText();
  return writeXlsx(book, deps, { macros: ext === 'xlsm', notes, whole: opts.whole });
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
 * FE FF big-endian: the Unicode Standard, 23.8), else Windows' Western European code page (1252).
 * `encoding` (a TextDecoder label, such as windows-1250), when given, is the one chosen by hand
 * (Get Data's File Origin), and is used whatever the bytes are. For a CSV or other delimited text
 * file, which may be in another Windows code page, see decodeCsvText.
 */
export function decodeText(bytes: Uint8Array, encoding?: string): string {
  return decodeWith(bytes, encoding, false);
}

/**
 * A CSV or other delimited text file's text, as decodeText, but with text that isn't UTF-8 read in
 * the Windows code page its bytes look like, as Excel writes CSV in the system's own: Cyrillic
 * (1251) when the letters past ASCII come in words of their own, as Russian text's do, else
 * Western European (1252).
 */
export function decodeCsvText(bytes: Uint8Array, encoding?: string): string {
  return decodeWith(bytes, encoding, true);
}

/**
 * The File Origin (query.ts FILE_ORIGINS) a CSV or other delimited text file is read in when none is
 * chosen (decodeCsvText): shown chosen in Get Data's list, as Excel shows the one it takes.
 */
export function detectFileOrigin(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {
    return guessCodePage(bytes);
  }
}

function decodeWith(bytes: Uint8Array, encoding: string | undefined, guess: boolean): string {
  // (ISO 8859-1 itself, each byte the character of that number: TextDecoder's iso-8859-1 is windows-1252)
  if (encoding === 'iso-8859-1') {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return out;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe && (!encoding || encoding === 'auto' || encoding === 'utf-16le')) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff && (!encoding || encoding === 'auto' || encoding === 'utf-16be')) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (encoding && encoding !== 'auto') {
    try {
      return withoutBom(new TextDecoder(encoding).decode(bytes));
    } catch {
      // (a label this browser doesn't know: read as if none were chosen)
    }
  }
  try {
    return withoutBom(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return new TextDecoder(guess ? guessCodePage(bytes) : 'windows-1252').decode(bytes);
  }
}

// ---------------------------------------------------------------- CSV

/** A table of text as a workbook of one sheet; numbers, percentages and formulas are read as Excel reads them. */
export function bookFromText(text: string, sheetName: string, sep: ',' | '\t' | 'auto' = 'auto', warnings: string[] = []): Workbook {
  const rows = parseDelimited(text, sep);
  const wb = new Workbook([safeSheetName(sheetName)]);
  // the file's text is shown as it was written (Q1 stays Q1, not Q₁)
  wb.autoChem = false;
  const s = wb.sheets[0];
  // (a sheet ends at column XFD and row 1,048,576, as Excel's does: what lies past them is left
  // out, as Excel leaves it, rather than landing in the next row's cells)
  let wide = false;
  wb.build(() => {
    rows.forEach((row, r) => {
      if (r >= MAX_ROWS) return;
      if (row.length > MAX_COLS && row.slice(MAX_COLS).some((f) => f !== '')) wide = true;
      for (let c = 0; c < Math.min(row.length, MAX_COLS); c++) if (row[c] !== '') s.setInput(r, c, row[c]);
    });
  });
  const tall = rows.length > MAX_ROWS && rows.slice(MAX_ROWS).some((row) => row.some((f) => f !== ''));
  if (wide) warnings.push('Some rows of this file have more than 16,384 columns. The fields past column XFD were not opened.');
  if (tall) warnings.push(`This file has more than ${MAX_ROWS.toLocaleString('en-US')} rows. The rows past the end of the sheet were not opened.`);
  return wb;
}

/**
 * A sheet as CSV: each cell as it shows (structures as SMILES), its fields separated as Settings ▸
 * Documents, Sheets and Export ▸ CSV separator says (a comma unless changed). With a semicolon or tab, a field that holds any of the three is quoted,
 * so that the file is read back in the same columns (csv.ts detectSeparator); with a comma, only when it wouldn't be otherwise.
 */
export function csvText(s: Sheet, sep: ',' | ';' | '\t' = CSV_SEPARATORS[sheetPrefs.csv]): string {
  const rows = sheetRows(s);
  if (!rows.length) return '';
  // (how it would be read back is told from its first lines alone, detectSeparator, so the rest is written once)
  let n = 0, head = '';
  const most = SEPARATOR_HEAD * 2 + (sep === ',' ? csvRows(s, rows.slice(0, 1), sep, false).length : 0);
  // bounded: one step for each 50 rows
  for (; sep === ',' && n < rows.length && head.length <= most; n += 50) head += csvRows(s, rows.slice(n, n + 50), sep, false, n);
  if (sep !== ',' || (/[;\t]/.test(head) && detectSeparator(head) !== ',')) return csvRows(s, rows, sep, true);
  return n < rows.length ? head + csvRows(s, rows.slice(n), sep, false, n) : head;
}

/** csvText's lines (`rows` start at the sheet's row `from`); `quoteAll`: a field that holds any of the three separators is quoted. */
function csvRows(s: Sheet, rows: string[][], sep: ',' | ';' | '\t', quoteAll: boolean, from = 0): string {
  // an empty row is written once and repeated (the file is as big as the used rectangle, as
  // Excel's is, but no field of it is looked at)
  const done = new Map<string[], string>();
  return rows.map((line, r) => {
    const was = done.get(line);
    if (was !== undefined) return was;
    const out = toDelimited([line.map((f, c) => (f && formulaLike(s, r + from, c, f) ? `'${f}` : f))], sep, (f) => (f.startsWith("'") && FORMULA_START.test(f.slice(1))) || (quoteAll && /[,;\t]/.test(f)));
    done.set(line, out);
    return out;
  }).join('');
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

/**
 * The used part of a sheet as rows of text. Only the cells that hold something are read: an empty
 * cell is '' without being looked at, so a sheet with a cell far down and far right costs the
 * size of the text written, not a lookup for each cell of the rectangle.
 */
export function sheetRows(s: Sheet): string[][] {
  const r2 = Math.max(s.lastRow, s.lastDataRow), c2 = s.lastCol;
  // the cells to read, by row: those with something typed or drawn, or a value
  const byRow = new Map<number, Set<number>>();
  const add = (k: number) => {
    const r = Math.floor(k / MAX_COLS), c = k % MAX_COLS;
    if (r > r2 || c > c2) return;
    let set = byRow.get(r);
    if (!set) byRow.set(r, (set = new Set()));
    set.add(c);
  };
  for (const k of s.cells.keys()) add(k);
  for (const k of s.values.keys()) add(k);
  const rows: string[][] = [];
  // (rows with nothing in them share one empty row: no array is made for each)
  const empty: string[] = new Array(c2 + 1).fill('');
  for (let r = 0; r <= r2; r++) {
    const cols = byRow.get(r);
    if (!cols) { rows.push(empty); continue; }
    const line: string[] = new Array(c2 + 1).fill('');
    for (const c of cols) line[c] = cellText(s, r, c);
    rows.push(line);
  }
  return rows;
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

/** An SD file's record: its molfile, its title (the molfile's first line) and its data items in order. */
export interface SdRecord { molblock: string; title: string; data: [string, string][] }

/** The records of an SD file: each molfile with its data items. */
export function parseSdf(text: string): SdRecord[] {
  return readSdRecords(text).records;
}

/**
 * The records of an SD file, and how many were left out because they end before their molfile's
 * M  END line (a file cut short, most often its last record).
 */
export function readSdRecords(text: string): { records: SdRecord[]; truncated: number } {
  const out: SdRecord[] = [];
  let truncated = 0;
  // (the line break after each $$$$ goes with it, so a first record with an empty title line keeps that line)
  for (const rec of text.replace(/\r\n?/g, '\n').split(/^\$\$\$\$[^\n]*(?:\n|$)/m)) {
    // (a DOS end-of-file mark, Ctrl+Z, after the last record is not a record)
    if (!rec.replace(/\x1a/g, '').trim()) continue;
    const lines = rec.split('\n');
    // (after the three header lines and the counts line: a title may start "M  END" too)
    const end = lines.findIndex((l, i) => i >= 4 && l.startsWith('M  END'));
    if (end < 0) { truncated++; continue; }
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
  // (a name cut to fit the title line is whole in an item of its own: sdfText. Another program's item of that name stays one)
  const isWhole = (v: string, r: SdRecord) => r.title !== '' && titleCut(v) && sdTitle(v).trim() === r.title;
  const tags = new Set(out.flatMap((r) => r.data.map(([k]) => k).filter((k) => FULL_TITLE.test(k))));
  // (of several, the last by number: fullTitle passes the names that columns have)
  const number = (t: string) => Number(/\((\d+)\)$/.exec(t)?.[1] ?? 1);
  const tag = [...tags].sort((a, b) => number(b) - number(a)).find((t) => out.every((r) => r.data.every(([k, v]) => k !== t || isWhole(v, r))));
  if (tag !== undefined) for (const r of out) { const i = r.data.findIndex(([k]) => k === tag); if (i >= 0) r.title = r.data.splice(i, 1)[0][1].replace(/^ (?=\$\$\$\$)/, ''); }
  return { records: out, truncated };
}

/** The data item a name too long for a record's title line is written to whole: Full Name, or Full Name (2) beside a column of that name. */
const FULL_TITLE = /^Full Name(?: \(\d{1,4}\))?$/;
function fullTitle(headers: ReadonlySet<string>): string {
  let tag = 'Full Name';
  for (let n = 2; headers.has(tag); n++) tag = `Full Name (${n})`;
  return tag;
}

/** The note for SD records left out because they were cut short. */
export function truncatedNote(n: number): string {
  return n === 1
    ? 'One record of this SD file ends before its structure does (no M  END line), most likely because the file was cut short. It was left out.'
    : `${n} records of this SD file end before their structures do (no M  END line), most likely because the file was cut short. They were left out.`;
}



/** An SD file as a sheet: a structure column, the names (titles) if any, then a column for each data item. */
export function readSdf(
  text: string, sheetName: string, style?: DocStyle, drawn: (string | undefined)[] = [],
  /** `parsed`: the file's records when already read (readSheetFile); `flatFailed`: which records the engine couldn't lay out flat */
  more: { parsed?: { records: SdRecord[]; truncated: number }; flatFailed?: boolean[]; query?: QueryCounts } = {},
): { book: Workbook; warnings: string[] } {
  const { records: recs, truncated } = more.parsed ?? readSdRecords(text);
  const wb = new Workbook([safeSheetName(sheetName)]);
  const st = style ?? wb.drawingStyle;
  const s = wb.sheets[0];
  // a column for each data item, and as many of one item as a record repeats it (a header twice,
  // as SD export writes two columns of the same header back: two items of that name)
  const fields: string[] = [];
  const most = new Map<string, number>();
  for (const r of recs) {
    const seen = new Map<string, number>();
    for (const [k] of r.data) {
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      if ((most.get(k) ?? 0) < n) { most.set(k, n); fields.push(k); }
    }
  }
  // (one item's columns together, in the order the items first come)
  const order = new Map<string, number>();
  fields.forEach((f) => { if (!order.has(f)) order.set(f, order.size); });
  fields.sort((a, b) => order.get(a)! - order.get(b)!);
  // the titles' column, Name: there when a record has a title, and also when a data item would be
  // taken for the titles on saving (a Name item), so that the item stays an item
  const named = recs.some((r) => r.title) || fields.some((f) => TITLE_HEAD.test(f));
  let failed = 0, wide = 0, flatLost = 0;
  // (a sheet ends at row 1,048,576: the header row and then as many records as fit; the rest are said to be left out)
  const tall = Math.max(0, recs.length - (MAX_ROWS - 1));
  // (atom lists and query bonds a drawing can't hold, said as opening a molfile says them)
  const query: QueryCounts = more.query ?? {};
  wb.build(() => {
    // (a sheet ends at column XFD: items past it are left out, and said so)
    if (fields.length + (named ? 2 : 1) > MAX_COLS) { wide = fields.length + (named ? 2 : 1) - MAX_COLS; fields.length = MAX_COLS - (named ? 2 : 1); }
    const head = ['Structure', ...(named ? ['Name'] : []), ...fields];
    /** Each item's columns: a record looks up its own few, not every item the file has. */
    const columns = new Map<string, number[]>();
    fields.forEach((f, i) => { const at = i + (named ? 2 : 1), had = columns.get(f); if (had) had.push(at); else columns.set(f, [at]); });
    // (the headers and titles are names, kept as literal text: a field named 2024 or 1/2, or a
    // title 00123, is not read as a number, a date or a formula)
    head.forEach((h, c) => { s.setInput(0, c, textInput(h)); });
    s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: head.length - 1 }, { bold: true, borders: { bottom: { style: 'thin' } } });
    s.setColWidth(0, 160);
    recs.forEach((rec, i) => {
      const r = i + 1;
      if (r >= MAX_ROWS) return;
      // (an SD file's record: a real file, so its crossed double bonds stay crossed)
      // (`drawn`: a 3-D record laid out flat by the engine, drawn in its place)
      const contents = molblockContents(drawn[i] ?? rec.molblock, st, { fromFile: true, query });
      // (the record itself is kept with the drawing, to be written back while it is unchanged)
      // (a record that can't be drawn, or has no atoms, keeps its molfile too, in an empty
      // structure cell, so saving writes it back as it was rather than as an empty one)
      const kept = contents ?? new Doc().contents();
      if (contents && contents.atoms.length) s.setStructure(r, 0, contents, { molblock: rec.molblock, print: structurePrint(contents) });
      else s.setCell(r, 0, { structure: makeStructure(kept, { molblock: rec.molblock, print: structurePrint(kept) }) });
      // (a record that can't be read at all is counted once, as unreadable, not also as not laid out flat)
      if (!contents) failed++;
      else if (more.flatFailed?.[i]) flatLost++;
      if (named && rec.title) s.setInput(r, 1, textInput(rec.title));
      // (each item in the next of its header's columns, in the order the record gives them)
      const next = new Map<string, number>();
      for (const [k, v] of rec.data) {
        const n = next.get(k) ?? 0, c = columns.get(k)?.[n];
        next.set(k, n + 1);
        if (c !== undefined && v !== '') s.setInput(r, c, sdfInput(v.includes('\n') ? v : v.trim()));
      }
    });
    s.setFrozen(1, 0);
  });
  const warnings = failed ? [`${failed} structure${failed > 1 ? 's' : ''} could not be read.`] : [];
  if (flatLost) warnings.push(flattenNote(flatLost));
  for (const n of queryNotes(query)) warnings.push(`${n.charAt(0).toUpperCase()}${n.slice(1)}.`);
  if (truncated) warnings.push(truncatedNote(truncated));
  if (tall) warnings.push(`This file has more records than the ${(MAX_ROWS - 1).toLocaleString('en-US')} rows below the header that a sheet holds. The last ${tall.toLocaleString('en-US')} record${tall > 1 ? 's were' : ' was'} not opened.`);
  if (wide) warnings.push(`${wide} data item column${wide > 1 ? 's' : ''} past column XFD, the end of the sheet, ${wide > 1 ? 'were' : 'was'} not opened.`);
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

/** Text as a cell's typing that keeps it as that very text (an apostrophe before it when the sheet would read it as anything else). */
function textInput(v: string): string {
  const t = readTyped(v);
  return t.formula === undefined && t.value === v && v[0] !== "'" ? v : `'${v}`;
}

/** A number in an SD data item that stays a number: no leading zeros (00123 is a code), or a plain percentage. */
const SD_NUMBER = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$|^-?(?:0|[1-9]\d*)(?:\.\d+)?%$/;

/** A molfile (V2000 or V3000) drawn in a style, through the same reader as File > Open (null when it can't be read). */
export function molblockContents(molblock: string, style: DocStyle, opts: { fromFile?: boolean; query?: QueryCounts } = {}): Contents | null {
  const d = new Doc();
  d.style = { ...style };
  try {
    d.bulk(() => { addMolfile(d, molblock, 0, 0, opts); });
  } catch {
    return null;
  }
  return d.contents();
}

/** A sheet as an SD file: a record for each row with a structure, the other columns as data items named by their headers.
 * `mols`, when given, is given each molfile written from a drawing (a record read from a file and unchanged is written as it was). */
export function sdfText(s: Sheet, style: DocStyle, mols?: MolNoteSource[]): string {
  const plan = sdfPlan(s);
  if (!plan) throw new Error('There are no structures in this sheet to save as an SD file.');
  const { titleCol } = plan;
  const tag = fullTitle(new Set(plan.records.flatMap(({ data }) => data.map(([h]) => (h === TITLE ? '' : sdHeader(h))))));
  const out: string[] = [];
  // (as Save As MOL writes a drawing: writeMolFile)
  const written = (d: Doc): string => { const ex = molfileToSave(d, [...d.atoms.keys()]); mols?.push(ex); return ex.molblock.replace(/\n$/, ''); };
  for (const { r, st, data } of plan.records) {
    // a record read from an SD file goes back as it was while its drawing is unchanged; any other
    // is written as a file molfile (labels kept as aliases, abbreviations as superatom groups)
    let mb = st?.source && structurePrint(st.contents) === st.source.print ? st.source.molblock
      : st?.contents.atoms.length ? written(structureDoc(st.contents, style)) : null;
    if (!mb) mb = `\n${molProgramLine()}\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END`;
    const lines = mb.replace(/\r\n?/g, '\n').split('\n');
    const title = titleCol !== undefined ? cellText(s, r, titleCol) : '';
    lines[0] = sdTitle(title);
    out.push(lines.join('\n'));
    // (a title line holds 80 characters: a longer name is written whole as an item, and read back from there)
    if (titleCut(title)) out.push(`> <${tag}>`, sdValue(title), '');
    for (const [h, v] of data) {
      if (h === TITLE) continue;
      const item = sdValue(v);
      out.push(`> <${sdHeader(h)}>${item ? `\n${item}` : ''}`, '');
    }
    out.push('$$$$');
  }
  return out.join('\n') + '\n';
}

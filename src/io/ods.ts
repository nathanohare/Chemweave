// OpenDocument spreadsheets (.ods: LibreOffice Calc, Google Sheets, Numbers' exports), read
// from the zip's content.xml as the OpenDocument 1.3 standard (OASIS) lays it out. Cells,
// values, formulas (OpenFormula, turned into Excel's way of writing them), merged cells, column
// widths, row heights, defined names, links, comments, and bold, italic, colours and alignment are read. Files are only read:
// saving writes .xlsx.

import { strFromU8 } from 'fflate';
import { xmlPart } from './xml';
import { legacyFormula, namesOfBlocks } from '../sheet/array-formulas';
import { Workbook, mergesApart, MERGES_OVER, CellStyle, type CompareOp, type Condition, type Filter, type Sheet } from '../sheet/workbook';
import type { CellNote } from '../sheet/notes';
import { COLUMNS_CUT, ColumnRoom } from './repeat-room';
import { fixSheetNames, keyOf, parseRange, quoteSheet, quoteSheets, rangeName, Range, MAX_COLS, MAX_ROWS } from '../sheet/refs';
import { formulaRefs, nameFormulaAt, normalizeFormula, parseFormula } from '../sheet/formula';
import { maxOf } from './min-max';
import { dateSerial } from '../sheet/dates';
import { isBuiltInName, nameProblem, type DefinedName } from '../sheet/names';
import { kids, kid, unzipPackage, PackageError } from './ooxml';
import { textInput } from './xlsx';
import { keepFileValues, type FileValue } from './xlsx-cached';
import { readTyped } from '../sheet/values';
import { DEFAULT_COL_W, MAX_LINE_PX } from '../sheet/layout';
import { LINK_COLOUR, linkFromTarget } from '../links';
import { allowedLink } from '../text/own-copy';

const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const CALCEXT = 'urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0';
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const STYLE = 'urn:oasis:names:tc:opendocument:xmlns:style:1.0';
const FO = 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0';
const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const XLINK = 'http://www.w3.org/1999/xlink';

export { isOds } from './sheet-sniff';

/** A length in an OpenDocument file ("2.258cm", "0.1665in", "12pt") in pixels (96 to the inch). */
export function lengthPx(v: string | null): number | null {
  const m = /^([\d.]+)(cm|mm|in|pt|pc|px)$/.exec(v ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  const perInch = { cm: 2.54, mm: 25.4, in: 1, pt: 72, pc: 6, px: 96 }[m[2] as 'cm']!;
  return Math.min(Math.round((n / perInch) * 96), MAX_LINE_PX);
}

/**
 * An OpenFormula ("of:=SUM([.A1:.B3]; [Sheet2.$C$1])") as Excel writes it
 * ("=SUM(A1:B3,Sheet2!$C$1)"): references out of their brackets, ; between arguments.
 */
export function excelFromOpenFormula(f: string, renamed?: ReadonlyMap<string, string>, how: OpenRefs = {}): string {
  // (msoxl: is Excel's own formula, already written as Excel writes it: , between arguments and ; between an array's rows)
  const excel = /^msoxl:/i.test(f);
  let text = f.replace(/^(of|oooc|msoxl):/i, '');
  if (!text.startsWith('=')) text = '=' + text;
  let out = '';
  // (inside an inline array, {1;2|3;4}, OpenFormula's ; is between columns and | between rows: Excel's , and ;)
  let inArray = false;
  if (excel) out = text;
  else for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      // text in quotes is copied as it is ("" is a quote inside)
      let j = i + 1;
      while (j < text.length && !(text[j] === '"' && text[j + 1] !== '"')) j += text[j] === '"' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (ch === '[') {
      const end = bracketEnd(text, i);
      if (end < 0) { out += text.slice(i); break; }
      const first = refFromOpen(text.slice(i + 1, end), renamed, how);
      i = end;
      // references joined by ~ (all of their cells) or ! (the cells they share), OpenDocument 1.3 Part 4:
      // Excel's comma, in brackets so it isn't read as the one between arguments, and space
      let joined = first, union = false;
      const join = /\s*([~!])\s*\[/y;
      // bounded: each step is past one more bracket of the text
      for (;;) {
        join.lastIndex = i + 1;
        const m = join.exec(text), to = m ? bracketEnd(text, join.lastIndex - 1) : -1;
        if (!m || to < 0) break;
        joined += (m[1] === '~' ? ',' : ' ') + refFromOpen(text.slice(join.lastIndex, to), renamed, how);
        union ||= m[1] === '~';
        i = to;
      }
      out += how.check ? first : union ? `(${joined})` : joined;
    } else if (ch === '{') { inArray = true; out += ch; }
    else if (ch === '}') { inArray = false; out += ch; }
    else if (ch === ';') out += ',';
    else if (ch === '|' && inArray) out += ';';
    else out += ch;
  }
  // functions under another program's name, and names LibreOffice gives Excel's newer ones
  if (!excel) out = cumulativeNames(out, /^oooc:/i.test(f));
  out = outsideQuotes(out, (t) => t.replace(/\b(?:COM\.MICROSOFT|ORG\.OPENOFFICE|ORG\.LIBREOFFICE|LEGACY|_xlfn)\.(?:_xlws\.)?([A-Z][A-Z0-9.]*)\s*\(/gi, '$1('));
  // OpenFormula writes TRUE and FALSE as functions
  return outsideQuotes(out, (t) => t.replace(/\b(TRUE|FALSE)\(\)/gi, (_, b: string) => b.toUpperCase()));
}

/**
 * OpenFormula's own distribution functions that Excel has under another name (OpenDocument 1.3 Part 4, 6.18.12,
 * 6.18.14, 6.18.22 and 6.18.24): FDIST and FINV there are the left tail, where Excel's functions of those names are the
 * right one (OpenFormula's LEGACY.FDIST and LEGACY.FINV). The Cumulative argument Excel needs is TRUE where left out.
 */
const CUMULATIVE: Record<string, { name: string; args?: number }> = {
  FDIST: { name: 'F.DIST', args: 4 }, FINV: { name: 'F.INV' }, CHISQDIST: { name: 'CHISQ.DIST', args: 3 }, CHISQINV: { name: 'CHISQ.INV' },
};

/** A formula with those functions under Excel's names. `old`: from OpenOffice 2 and before, whose FDIST and FINV are Excel's. */
function cumulativeNames(f: string, old: boolean): string {
  if (!/\b(?:FDIST|FINV|CHISQDIST|CHISQINV)\s*\(/i.test(f)) return f;
  let out = '';
  // each open bracket: how many arguments are done, and what to put before it closes
  const open: { commas: number; args?: number }[] = [];
  // bounded: each step takes one or more characters of the formula
  for (let i = 0; i < f.length;) {
    const ch = f[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      // bounded: to the end of the formula, one or two characters a step
      while (j < f.length && !(f[j] === ch && f[j + 1] !== ch)) j += f[j] === ch ? 2 : 1;
      out += f.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const word = /[A-Z_a-z][\w.]*/y;
    word.lastIndex = i;
    const m = word.exec(f);
    if (m) {
      const rest = /\s*\(/y;
      rest.lastIndex = i + m[0].length;
      const call = rest.exec(f);
      const to = call && Object.hasOwn(CUMULATIVE, m[0].toUpperCase()) && !(old && /^F/i.test(m[0])) ? CUMULATIVE[m[0].toUpperCase()] : undefined;
      out += to ? to.name : m[0];
      i += m[0].length;
      if (call) { out += '('; i += call[0].length; open.push({ commas: 0, ...(to?.args ? { args: to.args } : {}) }); }
      continue;
    }
    if (ch === '(' || ch === '{') open.push({ commas: 0 });
    else if (ch === ')' || ch === '}') {
      const was = open.pop();
      if (was?.args !== undefined && was.commas === was.args - 2) out += ',TRUE';
      // (or there and empty)
      else if (was?.args !== undefined && was.commas === was.args - 1 && /,\s*$/.test(out)) out += 'TRUE';
    } else if (ch === ',' && open.length) open[open.length - 1].commas++;
    out += ch;
    i++;
  }
  return out;
}

/** What to do with an OpenFormula's references besides writing them as Excel's, and what was found in them. */
interface OpenRefs {
  /** Write every reference as fixed ($A$1). */
  fixed?: boolean;
  /** The sheet the formula is on, for a range that starts on it with no name for it and ends on another ([.A1:$Sheet3.B3]). */
  home?: string;
  /**
   * Only to see whether the formula can be read here: joined references and ranges across sheets, which Excel has and this
   * program's reader doesn't, as the first of them. `sheets`: those named; `external`: is a cell of another file read;
   * `relative`: is any reference not fixed.
   */
  check?: { sheets: Set<string>; external: boolean; relative: boolean };
}

/** Where the bracket opened at `at` closes: the first ] outside a quoted sheet name ('Data]1'), or -1. */
function bracketEnd(text: string, at: number): number {
  let q = false;
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === "'") q = !q;
    else if (text[i] === ']' && !q) return i;
  }
  return -1;
}

/** A formula with `fn` applied to the parts outside text in quotes and sheet names in single quotes ('TRUE()'!A1). */
function outsideQuotes(f: string, fn: (t: string) => string): string {
  return f.split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map((part, i) => (i % 2 ? part : fn(part))).join('');
}

/** One bracketed reference ("$Sheet2.$A$1:.B3", ".A1", "'My data'.C4") as Excel's ("Sheet2!$A$1:B3"). */
function refFromOpen(ref: string, renamed: ReadonlyMap<string, string> | undefined, { fixed, home, check }: OpenRefs): string {
  // cells that are gone ([.#REF!$1]), or their sheet is ([$#REF!.$A$1])
  const bare = ref.replace(/'(?:[^']|'')*'/g, '');
  if (bare.includes('#REF!')) return '#REF!';
  // (another file's cell: 'file:///runs.ods'#$Sheet1.A1)
  if (check && bare.includes('#')) check.external = true;
  const parts = splitRef(ref);
  const sheets: string[] = [];
  // (the sheet's own name when the first part names another file: a second part, with or without the file, is in it too)
  let inFile: string | null = null;
  const cells = parts.map((p) => {
    const dot = lastDot(p);
    const s = dot > 0 ? p.slice(0, dot).replace(/^\$/, '') : '';
    // (another file's sheet: 'file:///data/runs.ods'#$Sheet1, as Excel names one: file:///data/[runs.ods]Sheet1)
    const file = /^'((?:[^']|'')*)'#\$?([^$].*)$/.exec(s);
    const plain = (n: string) => (n.startsWith("'") ? n.slice(1, -1).replace(/''/g, "'") : n);
    if (inFile !== null) {
      const name = plain(file ? file[2] : s);
      if (name && name !== inFile) sheets.push(name);
    } else if (file) {
      const path = file[1].replace(/''/g, "'"), at = path.lastIndexOf('/') + 1;
      inFile = plain(file[2]);
      sheets.push(`${path.slice(0, at)}[${path.slice(at)}]${inFile}`);
    } else if (s) {
      const name = plain(s);
      // (a sheet this program had to rename keeps its references, under the name it was given)
      sheets.push(renamed?.get(name) ?? name);
    }
    const cell = p.slice(dot + 1);
    if (check && !/^(?:\$[A-Z]+(?:\$\d+)?|\$\d+)$/i.test(cell)) check.relative = true;
    return fixed ? cell.replace(/^(\d+)$/, '$$$1').replace(/^\$?([A-Z]+)(?:\$?(\d+))?$/i, (_, c: string, row?: string) => `$${c}${row ? `$${row}` : ''}`) : cell;
  });
  // (a second part on another sheet, the first with none: from the formula's own sheet to it)
  if (home !== undefined && inFile === null && parts.length === 2 && sheets.length === 1 && sheets[0].toLowerCase() !== home.toLowerCase() && lastDot(parts[0]) <= 0) sheets.unshift(home);
  for (const s of sheets) check?.sheets.add(s);
  if (!sheets.length) return cells.join(':');
  // a range across sheets ("$Sheet1.A1:$Sheet3.A1") is a 3-D reference ("Sheet1:Sheet3!A1")
  return `${quoteSheets(sheets[0], check ? sheets[0] : sheets[sheets.length - 1])}!${cells.join(':')}`;
}

/** The parts of a range either side of its colon (not one inside a quoted sheet name). */
function splitRef(ref: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (const ch of ref) {
    if (ch === "'") q = !q;
    if (ch === ':' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Where a reference's sheet name ends (the dot outside quotes), or -1. */
function lastDot(p: string): number {
  let q = false, at = -1;
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "'") q = !q;
    else if (p[i] === '.' && !q) at = i;
  }
  return at;
}

/** A date or date and time ("2024-03-01", "2024-03-01T13:30:00") as a day number. */
function dateValue(v: string): number | null {
  const m = /^(-?\d{4,})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d(?:\.\d+)?))?/.exec(v);
  if (!m) return null;
  // (a time of day alone, as some programs write it: on the null date, day 0, which dateSerial has no number for)
  const day = m[4] && v.startsWith('1899-12-30') ? 0 : dateSerial(Number(m[1]), Number(m[2]), Number(m[3]));
  if (day === null) return null;
  return day + (m[4] ? (Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6])) / 86400 : 0);
}

/** A duration ("PT13H30M00S") as a fraction of a day. */
function timeValue(v: string): number | null {
  const m = /^-?P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(v);
  if (!m) return null;
  const n = Number(m[1] ?? 0) + (Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) / 86400;
  return v.startsWith('-') ? -n : n;
}

/** The most characters a cell holds (as in Excel). */
const CELL_CHARS = 32767;

/** A cell's text: its paragraphs on lines of their own, spaces and tabs as written. */
function cellText(cell: Element): string {
  // (the spaces' room is the cell's, shared by all its paragraphs and spans: coordinators #805)
  const left = { n: CELL_CHARS };
  return kids(cell, 'p').map((p) => paraText(p, left)).join('\n');
}

/**
 * A repeat or span count (table:number-rows-repeated, number-columns-repeated or a span): a whole number of at least
 * 1, so a damaged negative or fractional one can't cancel another in the repeat budget (review of PR #1085).
 */
function repeats(v: string | null | undefined): number {
  const n = Math.floor(Number(v ?? 1));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * The block an array formula fills from its cell (table:number-matrix-columns-spanned and
 * number-matrix-rows-spanned of a table:table-cell, OpenDocument 1.3 Part 3, 9.1.4), or null for a cell that isn't one.
 */
function matrixSpan(cell: Element): { rows: number; cols: number } | null {
  const cols = tAttr(cell, 'number-matrix-columns-spanned'), rows = tAttr(cell, 'number-matrix-rows-spanned');
  // (an attribute that isn't there is null, or '' in some readers)
  if ((!cols && !rows) || !tAttr(cell, 'formula')) return null;
  return { rows: repeats(rows), cols: repeats(cols) };
}

/** A cell's comment (office:annotation, OpenDocument 1.3 Part 3, 14.1) as a note, with its author. */
function readAnnotation(el: Element): CellNote {
  const author = kid(el, 'creator')?.textContent?.trim() ?? '', date = kid(el, 'date')?.textContent?.trim() ?? '';
  // (its paragraphs, those of a list in it included, and not one inside another again; no more than a cell's characters)
  const left = { n: CELL_CHARS };
  const inside = (p: Element) => { for (let up = p.parentElement; up && up !== el; up = up.parentElement) if (up.localName === 'p') return true; return false; };
  const lines = Array.from(el.getElementsByTagNameNS(TEXT, 'p')).filter((p) => !inside(p)).map((p) => paraText(p, left));
  return {
    kind: 'note', author, date: Number.isNaN(Date.parse(date)) ? '' : date, text: lines.join('\n').slice(0, CELL_CHARS),
    ...(author ? { noAuthorLine: true as const } : {}),
    ...(oAttr(el, 'display') === 'true' ? { shown: true } : {}),
  };
}

/** Runs of spaces shortened to fit their cell, in the file being read (reset by readOds). */
let spacesCut = 0;

function paraText(el: Element, left: { n: number }): string {
  let s = '';
  // (walked without calling itself: spans can be thousands deep. `open`: the elements the walk is inside of)
  const open: Node[] = [];
  let n: Node | null = el.firstChild;
  while (n || open.length) {
    if (!n) { n = open.pop()!.nextSibling; continue; }
    if (n.nodeType === 3 || n.nodeType === 4) { const t = n.nodeValue ?? ''; s += t; left.n = Math.max(0, left.n - t.length); }
    else if (n.nodeType === 1) {
      const e = n as Element;
      // (text:c, the number of spaces: at least 1, and never past the 32,767 characters a cell
      // holds, so a damaged 5e8 or −1 neither fills the memory nor stops the file opening)
      if (e.localName === 's') {
        const c = Math.floor(Number(e.getAttributeNS(e.namespaceURI, 'c') ?? e.getAttribute('text:c') ?? 1)) || 1;
        const k = Math.max(0, Math.min(Math.max(1, c), left.n));
        s += ' '.repeat(k);
        left.n -= k;
        // (a run shortened to fit is said: review of PR #1085)
        if (k < Math.max(1, c)) spacesCut++;
      }
      else if (e.localName === 'tab') s += '\t';
      else if (e.localName === 'line-break') s += '\n';
      // (nor a phonetic guide's small text, over the text read)
      else if (e.localName !== 'annotation' && e.localName !== 'ruby-text') { open.push(e); n = e.firstChild; continue; }
    }
    n = n.nextSibling;
  }
  return s;
}

/**
 * Where a link of the file (xlink:href) goes, as a cell's link here, or null for an address no link here may have
 * (allowedLink). `sheets`: the file's sheets in lower case, by the names they have here.
 */
function linkFromOds(href: string, sheets: ReadonlyMap<string, string>): string | null {
  let link = linkFromTarget(href);
  if (link.startsWith('#')) {
    // a cell of this file (#Sheet2.A1, #$'My data'.$A$1:.$B$3) or a sheet of it; else a name
    const to = link.slice(1);
    const unquoted = (s: string) => { const n = s.replace(/^\$/, ''); return n.startsWith("'") ? n.slice(1, -1).replace(/''/g, "'") : n; };
    const parts = splitRef(to), dot = lastDot(parts[0]);
    const range = dot < 0 ? null : parseRange(parts.map((p) => p.slice(lastDot(p) + 1).replace(/\$/g, '').toUpperCase()).join(':'));
    const on = dot > 0 ? sheets.get(unquoted(parts[0].slice(0, dot)).toLowerCase()) : undefined, whole = sheets.get(unquoted(to).toLowerCase());
    if (range && (on !== undefined || dot === 0)) link = `#${on !== undefined ? `${quoteSheet(on)}!` : ''}${rangeName(range)}`;
    else if (whole !== undefined) link = `#${quoteSheet(whole)}!A1`;
  } else {
    // (a relative address starts inside the file's own zip: the first ../ is out of it, to the folder the file is in)
    link = link.replace(/^\.\.\//, '');
  }
  return /^#?$/.test(link) || !allowedLink(link, true) ? null : link;
}

/**
 * The links of the document's cells: the first address among each cell's text:a, as a cell here holds one. `lost`: how many
 * others there are. A comment's or a drawing's links are not its cell's.
 */
function readLinks(content: Document, sheets: ReadonlyMap<string, string>): { links: Map<Element, string>; lost: number } {
  const links = new Map<Element, string>();
  let lost = 0;
  for (const a of Array.from(content.getElementsByTagNameNS(TEXT, 'a'))) {
    let el = a.parentElement;
    // (a cell's text is paragraphs, links and spans: only a damaged file has it 100 deep)
    for (let up = 0; el && up < 100 && el.namespaceURI === TEXT; up++) el = el.parentElement;
    if (!el || el.namespaceURI !== TABLE || el.localName !== 'table-cell') continue;
    const link = linkFromOds(a.getAttributeNS(XLINK, 'href') ?? '', sheets), had = links.get(el);
    if (link === null || (had !== undefined && had !== link)) lost++;
    else links.set(el, link);
  }
  return { links, lost };
}

interface Styles {
  cells: Map<string, CellStyle>;
  colWidths: Map<string, number>;
  rowHeights: Map<string, number>;
  /** The table styles whose sheets are hidden (table:display="false" on their table properties, 17.15). */
  hidden: Set<string>;
}

/**
 * The automatic styles a content.xml (and styles.xml) defines: cell looks, column widths, row heights.
 * A cell style is laid over its parent's (style:parent-style-name, OpenDocument 1.3 Part 3, 16.2:
 * LibreOffice saves ce1, ce2... with only what differs from a named style such as Heading 1 or Accent).
 */
function readStyles(docs: (Document | null)[]): Styles {
  const out: Styles = { cells: new Map(), colWidths: new Map(), rowHeights: new Map(), hidden: new Set() };
  // each cell style's own settings (false or null: set off here, over the parent's) and its parent
  const own = new Map<string, { s: Record<string, unknown>; parent: string | null }>();
  for (const doc of docs) {
    if (!doc) continue;
    for (const st of Array.from(doc.getElementsByTagNameNS(STYLE, 'style'))) {
      const name = st.getAttributeNS(STYLE, 'name');
      if (!name) continue;
      const family = st.getAttributeNS(STYLE, 'family');
      if (family === 'table-column') {
        const w = lengthPx(kid(st, 'table-column-properties')?.getAttributeNS(STYLE, 'column-width') ?? null);
        if (w !== null) out.colWidths.set(name, w);
      } else if (family === 'table') {
        if (kid(st, 'table-properties')?.getAttributeNS(TABLE, 'display') === 'false') out.hidden.add(name); else out.hidden.delete(name);
      } else if (family === 'table-row') {
        const p = kid(st, 'table-row-properties');
        const h = lengthPx(p?.getAttributeNS(STYLE, 'row-height') ?? null);
        // (a row of no height is hidden, unless it says its height is fitted to what it holds)
        const fits = p?.getAttributeNS(STYLE, 'use-optimal-row-height');
        if (h !== null && (fits === 'false' || (h === 0 && fits !== 'true'))) out.rowHeights.set(name, h);
      } else if (family === 'table-cell') {
        const s: Record<string, unknown> = {};
        const t = kid(st, 'text-properties');
        const fw = t?.getAttributeNS(FO, 'font-weight');
        if (fw === 'bold') s.bold = true; else if (fw === 'normal') s.bold = false;
        const fs = t?.getAttributeNS(FO, 'font-style');
        if (fs === 'italic') s.italic = true; else if (fs === 'normal') s.italic = false;
        const ul = t?.getAttributeNS(STYLE, 'text-underline-style');
        if (ul) s.underline = ul !== 'none';
        // (a double line as Excel's own; the other kinds have none there. A setting of its own, which a style can have from its parent)
        const type = t?.getAttributeNS(STYLE, 'text-underline-type');
        if (type) s.excel = type === 'double' ? { u: 'double' } : null;
        const col = t?.getAttributeNS(FO, 'color');
        if (col && /^#[0-9a-f]{6}$/i.test(col)) s.color = col.toLowerCase() !== '#000000' ? col.toLowerCase() : null;
        const c = kid(st, 'table-cell-properties');
        const bg = c?.getAttributeNS(FO, 'background-color');
        if (bg && /^#[0-9a-f]{6}$/i.test(bg)) s.fill = bg.toLowerCase(); else if (bg === 'transparent') s.fill = null;
        const wo = c?.getAttributeNS(FO, 'wrap-option');
        if (wo === 'wrap') s.wrap = true; else if (wo === 'no-wrap') s.wrap = false;
        const va = c?.getAttributeNS(STYLE, 'vertical-align');
        if (va === 'top' || va === 'bottom') s.valign = va; else if (va === 'middle') s.valign = 'middle';
        const al = kid(st, 'paragraph-properties')?.getAttributeNS(FO, 'text-align');
        if (al === 'center') s.align = 'center'; else if (al === 'end' || al === 'right') s.align = 'right'; else if (al === 'start' || al === 'left') s.align = 'left';
        own.set(name, { s, parent: st.getAttributeNS(STYLE, 'parent-style-name') || null });
      }
    }
  }
  // the parent's settings first, then the style's own (a loop of parents is cut where it repeats)
  // (the nearest 100 at most, a real file's going a few deep: a damaged file can base tens of thousands
  // each on the next, which overflowed the stack when read by calling itself)
  const resolved = (name: string): Record<string, unknown> => {
    const levels: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (let at: string | null = name; at !== null && levels.length < 100 && !seen.has(at);) {
      const o = own.get(at);
      if (!o) break;
      seen.add(at);
      levels.push(o.s);
      at = o.parent;
    }
    return Object.assign({}, ...levels.reverse()) as Record<string, unknown>;
  };
  for (const name of own.keys()) {
    const all = resolved(name);
    const s: CellStyle = {};
    for (const [k, v] of Object.entries(all)) if (v !== false && v !== null) (s as Record<string, unknown>)[k] = v;
    if (!s.underline) delete s.excel;
    out.cells.set(name, s);
  }
  return out;
}

/** A table's parts called `name`, in order, inside the groups and headers called one of `within` as well (any number deep). */
function partsOf(table: Element, name: string, within: readonly string[]): Element[] {
  const out: Element[] = [], open = [kids(table)[Symbol.iterator]()];
  while (open.length) {
    const next = open[open.length - 1].next();
    if (next.done) open.pop();
    else if (next.value.localName === name) out.push(next.value);
    else if (within.includes(next.value.localName)) open.push(kids(next.value)[Symbol.iterator]());
  }
  return out;
}
const rowsOf = (table: Element) => partsOf(table, 'table-row', ['table-header-rows', 'table-row-group', 'table-rows']);
const columnsOf = (table: Element) => partsOf(table, 'table-column', ['table-header-columns', 'table-column-group', 'table-columns']);

const tAttr = (el: Element, name: string) => el.getAttributeNS(TABLE, name);
const oAttr = (el: Element, name: string) => el.getAttributeNS(OFFICE, name);

/**
 * The most cells an .ods file's repeated rows (table:number-rows-repeated) make, all its runs
 * together: a row of values repeated to the foot of the sheet is a million rows here, each cell its
 * own, and many such cells make a workbook too big to open or to change (inserting a row moves them all).
 */
export const REPEATED_CELLS = 2_000_000;

/**
 * The most copies of merges an .ods file's repeated rows make, beyond each row's first, all its runs
 * together: a merge across the columns of a repeated row is in each copy read, and a small file of
 * such rows would otherwise make millions of merges (review of PR #1300).
 */
export const REPEATED_MERGES = 10_000;

/** Names left out: `refused`, those Excel doesn't take; `unread`, those for something that can't be written in an Excel file. */
interface LostNames { refused: number; unread: number }

/** Text a formula can use as a name. */
const NAME_LIKE = /^[\p{L}_][\p{L}\p{M}\p{Nd}_.]*$/u;

/**
 * The names a spreadsheet (or one sheet, `sheet`) defines: its table:named-expressions (OpenDocument 1.3
 * Part 3, 9.4.11), with a table:named-range for a block of cells and a table:named-expression for a formula or
 * a constant. Each once in its scope, whatever its case, and none of Excel's own (print areas). The spreadsheet's
 * database ranges (table:database-range) are names too: LibreOffice's formulas use them so (=SUM(Runs)).
 */
function readNames(el: Element, renamed: ReadonlyMap<string, string>, sheets: ReadonlySet<string>, lost: LostNames, sheet?: Sheet): DefinedName[] {
  const out: DefinedName[] = [];
  const seen = new Set<string>();
  const add = (name: string, text: string, base: string | null) => {
    if (!name || !text || isBuiltInName(name) || seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    if (unusableName(name)) { lost.refused++; return; }
    const formula = nameFormula(text, renamed, sheets, base);
    if (formula === null) { lost.unread++; return; }
    out.push({ name, formula, ...(sheet ? { sheet } : {}) });
  };
  for (const list of kids(el, 'named-expressions')) for (const n of kids(list)) {
    // (a range's address is a reference without its brackets: $Sheet1.$B$2:.$B$10)
    const at = n.localName === 'named-range' ? tAttr(n, 'cell-range-address')?.trim() : '';
    const text = at ? `[${at}]` : n.localName === 'named-expression' ? tAttr(n, 'expression')?.trim() : '';
    // (with no base cell to count from, its cells are the ones written)
    add(tAttr(n, 'name') ?? '', text ?? '', tAttr(n, 'base-cell-address')?.trim() || null);
  }
  if (!sheet) for (const list of kids(el, 'database-ranges')) for (const n of kids(list, 'database-range')) {
    const name = tAttr(n, 'name') ?? '', at = tAttr(n, 'target-range-address')?.trim();
    // (LibreOffice's own for a sheet's filter, and one whose name no formula could use, are no names)
    if (at && !/^__Anonymous_Sheet_DB__/i.test(name) && NAME_LIKE.test(name)) add(name, `[${at}]`, null);
  }
  return out;
}

/**
 * What a name stands for, as Excel's file has it, or null for what would damage that file or mean another thing there:
 * nothing, a cell of another file or of a sheet there isn't, a formula this program can't read, and a reference counted
 * from a base cell that can't be read. `base`: the name's base cell (table:base-cell-address), which its references with no $
 * are written for ("the cell to the left"); with none, they are fixed ones though written without $.
 */
function nameFormula(text: string, renamed: ReadonlyMap<string, string>, sheets: ReadonlySet<string>, base: string | null): string | null {
  const fixed = base === null;
  const check = { sheets: new Set<string>(), external: false, relative: false };
  const plain = excelFromOpenFormula(text, renamed, { check });
  for (const r of formulaRefs(plain)) if (r.sheet !== undefined) check.sheets.add(r.sheet);
  const from = base !== null && check.relative ? formulaRefs(excelFromOpenFormula(`of:=[${base}]`))[0] : undefined;
  if (check.external || (check.relative && !fixed && (from?.kind !== 'cell' || from.broken)) || [...check.sheets].some((s) => !sheets.has(s.toLowerCase()))) return null;
  let one = false;
  // (letters past A to Z, which Excel takes in a name and this program's reader doesn't, are no reason to leave it out)
  try { one = parseFormula(plain.replace(/[^\x00-\x7f]/g, 'a')).t === 'ref'; } catch { return null; }
  const written = normalizeFormula(excelFromOpenFormula(text, renamed, { fixed }));
  // (kept as cell A1 reads them)
  const f = from ? nameFormulaAt(written, -from.a.row, -from.a.col) : written;
  // (several blocks are a name's as Excel writes them, without the brackets round them)
  return one && f.startsWith('=(') && f.endsWith(')') ? `=${f.slice(2, -1)}` : f;
}

/** Is a name one Excel would refuse (one that reads as a cell, such as TAX2024, which a file with one would be damaged for)? */
const unusableName = (name: string): boolean => (/^[\x20-\x7e]*$/.test(name) ? nameProblem(name) !== null : !NAME_LIKE.test(name));

/** The most cells looked at to see whether the file's filters can be kept, for all of them. */
const FILTER_CELLS = 4e6;
/** A filter's comparisons (OpenDocument 1.3 Part 3, 19.684 table:operator) as they are here. */
const FILTER_OPS = new Map<string, CompareOp>([['<', '<'], ['<=', '<='], ['>', '>'], ['>=', '>='], ['!=', '<>']]);

/**
 * The filters of the file's database ranges (table:filter, 9.5.2) that hid rows, put on their sheets, so totals made with
 * SUBTOTAL leave those rows out. A comparison with a number is that comparison; any other test of a column (text, a list of
 * values, a pattern) is the list of what its rows that still show have in it. Kept only where the filter made so hides the
 * very rows the file has hidden. The rows of `filtered` whose filter is kept are taken off it.
 */
function readFilters(sheet: Element, book: Workbook, names: string[], renamed: ReadonlyMap<string, string>, filtered: Map<Sheet, Set<number>>): void {
  const kept: [Sheet, Filter, number[]][] = [];
  let room = FILTER_CELLS;
  for (const list of kids(sheet, 'database-ranges')) for (const el of kids(list, 'database-range')) {
    const test = kid(el, 'filter'), at = tAttr(el, 'target-range-address');
    if (!test || !at || tAttr(el, 'contains-header') === 'false' || tAttr(el, 'orientation') === 'column') continue;
    const [ref] = formulaRefs(excelFromOpenFormula(`of:=[${at}]`, renamed));
    const s = book.sheets[names.indexOf(ref?.sheet ?? '')], hid = s && filtered.get(s);
    if (!ref?.b || !s || !hid || kept.some(([x]) => x === s)) continue;
    const range = { r1: ref.a.row, c1: ref.a.col, r2: Math.min(ref.b.row, Math.max(s.lastRow, maxOf([...hid]))), c2: ref.b.col };
    // (one that starts past the last row has no rows to filter)
    if (range.r2 <= range.r1) continue;
    const tests = Array.from(test.getElementsByTagNameNS(TABLE, 'filter-condition'));
    const uses = new Map<string | null, number>();
    for (const x of tests) uses.set(tAttr(x, 'field-number'), (uses.get(tAttr(x, 'field-number')) ?? 0) + 1);
    // (each tested column is read down its rows: more cells than a spreadsheet's own filter could need are not gone through)
    const looked = uses.size * (range.r2 - range.r1);
    if (looked > room) continue;
    room -= looked;
    const conditions: Record<number, Condition> = {};
    for (const x of tests) {
      const field = Number(tAttr(x, 'field-number') ?? NaN), col = range.c1 + field;
      if (!Number.isInteger(field) || field < 0 || col > range.c2 || conditions[col]) continue;
      const op = FILTER_OPS.get(tAttr(x, 'operator') ?? ''), value = Number(tAttr(x, 'value') || NaN);
      if (op && tAttr(x, 'data-type') === 'number' && Number.isFinite(value) && uses.get(tAttr(x, 'field-number')) === 1) { conditions[col] = { kind: 'compare', op, value }; continue; }
      const shown = new Set<string>();
      for (let r = range.r1 + 1; r <= range.r2; r++) if (!hid.has(r)) shown.add(s.shownText(r, col));
      conditions[col] = { kind: 'values', allowed: [...shown] };
    }
    const tried = Object.entries(conditions).map(([c, cond]) => [Number(c), cond] as const);
    let same = tried.length > 0;
    for (let r = range.r1 + 1; r <= range.r2 && same; r++) same = (hid.has(r) || s.hiddenRows.has(r)) ? !hid.has(r) || tried.some(([c, cond]) => s.passes(r, c, cond) === false) : tried.every(([c, cond]) => s.passes(r, c, cond) !== false);
    if (!same) continue;
    const own = [...hid].filter((r) => r > range.r1 && r <= range.r2);
    kept.push([s, { range, conditions }, own]);
    for (const r of own) hid.delete(r);
  }
  if (kept.length) book.build(() => { for (const [s, f, own] of kept) { s.restoreFilter(f); for (const r of own) s.setRowHidden(r, true, 'filter'); } });
}

/** Open an OpenDocument spreadsheet. */
export function readOds(bytes: Uint8Array): { book: Workbook; warnings: string[] } {
  spacesCut = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipPackage(bytes);
  } catch (e) {
    throw e instanceof PackageError ? e : new Error('This is not an OpenDocument spreadsheet (or it is damaged).');
  }
  if (files['META-INF/manifest.xml'] && /encryption-data/.test(strFromU8(files['META-INF/manifest.xml']))) {
    throw new Error('This spreadsheet is protected with a password. Open it in LibreOffice, take the password off, and save it again.');
  }
  // (its DOCTYPE cut out and one declaring entities refused, as the other XML readers do: an
  // entity swelling into a huge text would hang the app; a part that isn't XML is left out)
  const parse = (name: string) => xmlPart(files[name], name);
  const content = parse('content.xml');
  const sheet = content?.getElementsByTagNameNS(OFFICE, 'spreadsheet')[0];
  if (!content || !sheet) throw new Error('This is not an OpenDocument spreadsheet.');
  // (styles.xml is optional: a damaged one, an unclosed comment or an entity, costs the cells' looks, not the values)
  let stylesDoc: Document | null = null, stylesLost = false;
  try { stylesDoc = parse('styles.xml'); } catch { stylesLost = true; }
  // (one that fails to parse is no document: the same said)
  if (!stylesDoc && files['styles.xml']) stylesLost = true;
  const styles = readStyles([stylesDoc, content]);
  const tables = kids(sheet, 'table');
  if (!tables.length) throw new Error('This spreadsheet has no sheets.');
  const names = fixSheetNames(tables.map((t, i) => tAttr(t, 'name') || `Sheet${i + 1}`));
  // the sheets given another name than the file's, so formulas reading them follow
  const renamed = new Map<string, string>();
  tables.forEach((t, i) => { const was = tAttr(t, 'name') || `Sheet${i + 1}`; if (was !== names[i]) renamed.set(was, names[i]); });
  const book = new Workbook(names);
  // another program's text is shown as it wrote it (Q1 stays Q1, not Q₁)
  book.autoChem = false;
  const warnings: string[] = [];
  if (stylesLost) warnings.push('The styles of this file were damaged and were left out; the values were read.');
  const lostNames: LostNames = { refused: 0, unread: 0 };
  const columnRoom = new ColumnRoom();
  let pictures = 0, hiddenSheets = 0, cutRows = 0, cutCells = 0, cutCols = 0, cutLooks = 0, cutLookCols = 0, cutLookRows = 0, cutLookRowCells = 0, cutMerges = 0, overMerges = 0, repeatBudget = REPEATED_CELLS, mergeBudget = REPEATED_MERGES;
  // (cells and rows with formatting alone have a budget of their own, so they never cut the values after them)
  let lookBudget = REPEATED_CELLS;
  // (and the blocks array formulas fill, all together: each is made cell by cell, whatever size the file says)
  let arrayBudget = REPEATED_CELLS;
  const { links, lost: lostLinks } = readLinks(content, new Map(tables.map((t, i) => [(tAttr(t, 'name') || `Sheet${i + 1}`).toLowerCase(), names[i]])));
  /** The rows a filter hid, by sheet. */
  const filtered = new Map<Sheet, Set<number>>();
  /** The value the file last had for each formula. */
  const fileVals = new Map<Sheet, Map<number, FileValue>>();
  const known = new Set(names.map((n) => n.toLowerCase()));
  const defined = [...tables.flatMap((t, si) => readNames(t, renamed, known, lostNames, book.sheets[si])), ...readNames(sheet, renamed, known, lostNames)], blocks = namesOfBlocks(defined);
  book.build(() => {
    tables.forEach((t, si) => {
      const s = book.sheets[si];
      if (/^(collapse|hidden|false)$/.test(tAttr(t, 'display') ?? '') || tAttr(t, 'visibility') === 'collapse' || styles.hidden.has(tAttr(t, 'style-name') ?? '')) hiddenSheets++;
      pictures += t.getElementsByTagNameNS('urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', 'frame').length;
      // columns: widths, hiding, and the look of their cells
      const colStyle: (string | null)[] = [];
      // runs of more than 1024 columns: their widths and hiding go on the columns up to the last one
      // in use (below), and their cells' look is looked up here
      const longRuns: { c: number; n: number; w: number | undefined; hidden: boolean; style: string | null }[] = [];
      let c = 0;
      for (const col of columnsOf(t)) {
        const n = Math.min(repeats(tAttr(col, 'number-columns-repeated')), MAX_COLS - c);
        const w = styles.colWidths.get(tAttr(col, 'style-name') ?? '');
        // ('filter' too, and a column dragged shut, of no width: hidden, of the usual width once shown again)
        const vis = tAttr(col, 'visibility'), hidden = vis === 'collapse' || vis === 'filter' || w === 0;
        if (n <= 1024) {
          s.readColumns(c, columnRoom.upTo(c, c + n - 1, (w ? 1 : 0) + (hidden ? 1 : 0)), { ...(w ? { width: w } : {}), hidden });
          for (let k = 0; k < n; k++) colStyle[c + k] = tAttr(col, 'default-cell-style-name');
        } else longRuns.push({ c, n, w, hidden, style: tAttr(col, 'default-cell-style-name') });
        c += n;
      }
      const colStyleAt = (at: number): string | null | undefined => {
        if (colStyle[at] !== undefined) return colStyle[at];
        for (const x of longRuns) if (at >= x.c && at < x.c + x.n) return x.style;
        return undefined;
      };
      // the columns at which the columns' default look changes, found once for the sheet (in order):
      // where a run of cells with no style of their own takes another column's look
      const styleBreaks: number[] = [];
      {
        // (by the look each gives: none named, one that says nothing, and no column listed, are the same)
        const lookAt = (k: number) => { const n = colStyleAt(k) ?? '', st = styles.cells.get(n); return st && Object.keys(st).length ? n : ''; };
        let was = lookAt(0);
        for (let k = 1; k < c;) {
          const long = colStyle[k] === undefined ? longRuns.find((x) => k >= x.c && k < x.c + x.n) : undefined;
          const now = lookAt(k);
          if (now !== was) { styleBreaks.push(k); was = now; }
          // (a long run has one look all along: past it in one step)
          k = long ? long.c + long.n : k + 1;
        }
        // (past the columns listed, none)
        if (c > 0 && was !== '') styleBreaks.push(c);
      }
      const colStyleBreaks = (at: number, n: number): number[] => {
        let lo = 0, hi = styleBreaks.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (styleBreaks[m] <= at) lo = m + 1; else hi = m; }
        const out: number[] = [];
        for (let i = lo; i < styleBreaks.length && styleBreaks[i] < at + n; i++) out.push(styleBreaks[i]);
        return out;
      };
      // the last column holding something or a look of its own
      let lastUsed = -1;
      const merges: Range[] = [];
      // the last row of the array formulas' blocks over each column (and of them all)
      const blockEnd: number[] = [];
      let lastBlockRow = -1;
      let r = 0;
      const rowEls = rowsOf(t);
      for (const row of rowEls) {
        const rn = Math.min(repeats(tAttr(row, 'number-rows-repeated')), MAX_ROWS - r);
        const cells = kids(row).filter((k) => k.localName === 'table-cell' || k.localName === 'covered-table-cell');
        // each cell read once for all the row's copies: its columns, what it holds and its look
        let col = 0;
        const read = cells.flatMap((cell) => {
          const from = col;
          const all = Math.min(repeats(tAttr(cell, 'number-columns-repeated')), MAX_COLS - col);
          if (all <= 0) return [];
          col += all;
          // (an empty string with no look holds nothing: it neither uses the repeat budget nor counts as a value)
          const link = links.get(cell);
          const got = cell.localName === 'covered-table-cell' ? undefined : cellInput(cell, renamed, s.name, blocks) ?? (link ? { text: '' } : undefined);
          const own = tAttr(cell, 'style-name');
          // (a repeated cell with no style of its own takes each column's look: split where that changes)
          // (but only where a piece could make something: an empty cell wider than 256 columns makes
          // no look alone, and once the repeat budget is spent a value's pieces after its first make
          // nothing either; a small file of such rows would make billions of pieces: outside review
          // of PR #1300)
          const split = own === null && all > 1 && (got === undefined ? all <= 256 : repeatBudget > 0);
          const starts = [from, ...(split ? colStyleBreaks(from, all) : [])];
          return starts.map((at, j) => {
            const cn = (starts[j + 1] ?? from + all) - at;
            const style = styles.cells.get(own ?? colStyleAt(at) ?? '');
            // (the file has no look for a link, which LibreOffice draws as one by itself: Excel's, where the cell has no color of its own)
            const look = link && !style?.color ? { ...style, color: LINK_COLOUR, underline: true } : style;
            const shown = look && Object.keys(look).length ? look : undefined;
            // (one with a look of its own is kept as before, so its look isn't lost on a long run)
            const input = got && got.text === '' && !got.numFmt && !shown ? undefined : got;
            // (a look alone is made for a cell of at most 256 columns, the whole cell as the file
            // wrote it, not each piece: an empty row ending at the sheet's edge under a formatted
            // column makes nothing, as before the split; review of PR #1300)
            const narrow = all <= 256;
            if (input !== undefined || (shown && narrow)) lastUsed = Math.max(lastUsed, at + cn - 1);
            // (`first`: the piece the cell starts with, which alone holds its merge)
            return { cell, at, cn, input, shown, narrow, first: j === 0 };
          });
        });
        const h = styles.rowHeights.get(tAttr(row, 'style-name') ?? '');
        // ('filter': hidden by the sheet's filter, which isn't read: said below)
        const vis = tAttr(row, 'visibility'), hidden = vis === 'collapse' || vis === 'filter' || h === 0;
        // values and formulas go in every copy, each copy holding the same cells, while the file's
        // repeated rows come to no more than REPEATED_CELLS cells in all (the rest of a run is left
        // out, and said); a look on cells that hold nothing in the first 1000
        const holds = read.some((x) => x.input !== undefined);
        const looks = read.some((x) => x.shown && x.input === undefined && x.narrow);
        // (a cell of a row the file doesn't repeat, repeated across the columns, counts against the
        // same budget: a small file of 16,384-column rows would make billions of cells)
        // (and so do cells with a look alone, and a repeated row's cells once the budget hasn't room
        // for even one copy of it: its copies are counted below, but the first is always kept)
        // (values from the values' budget, looks alone from the looks')
        const made = (x: (typeof read)[number]) => x.input !== undefined || (!!x.shown && x.narrow);
        const lookAlone = (x: (typeof read)[number]) => x.input === undefined && !!x.shown && x.narrow;
        // (a repeated row's values are charged for every copy below, so they are cut and charged here
        // only when they themselves are more than the room left, not when only the looks are)
        const valuesOver = rn === 1 || read.reduce((n, x) => n + (x.input !== undefined ? x.cn : 0), 0) > repeatBudget;
        if (valuesOver || read.reduce((n, x) => n + (lookAlone(x) ? x.cn : 0), 0) > lookBudget) {
          // (one cell of each XML cell is always kept, free; a cell cut into pieces at the columns'
          // looks is charged for every other cell of every piece, so the pieces can't get past the
          // budget: review of PR #1300)
          const freeTaken = new Set<Element>();
          for (const x of read) {
            if (!made(x)) continue;
            const free = freeTaken.has(x.cell) ? 0 : 1;
            freeTaken.add(x.cell);
            if (x.cn <= free) continue;
            const value = x.input !== undefined;
            if (value && !valuesOver) continue;
            const keep = Math.min(x.cn, free + (value ? repeatBudget : lookBudget));
            if (value) repeatBudget -= keep - free; else lookBudget -= keep - free;
            if (keep < x.cn) { if (value) cutCols += x.cn - keep; else cutLookCols += x.cn - keep; x.cn = keep; }
          }
        }
        const perRow = read.reduce((n, x) => n + (x.input !== undefined ? x.cn : 0), 0);
        let copies = holds ? rn : looks ? Math.min(rn, 1000) : 0;
        if (holds && rn > 1) {
          copies = Math.min(rn, Math.max(1, Math.floor(repeatBudget / perRow)));
          repeatBudget = Math.max(0, repeatBudget - copies * perRow);
          if (copies < rn) { cutRows += rn - copies; cutCells += (rn - copies) * perRow; }
        }
        // the run's height and hiding: for each copy of it, but for empty rows that run on to the
        // foot of the sheet (LibreOffice ends a sheet with a million of them): hidden ones are held as
        // the sheet's own setting, rows not listed being hidden (Excel's zeroHeight, ECMA-376 Part 1,
        // 18.3.1.81), and a height goes on the first 1000 only
        if (h !== undefined || hidden) {
          const tail = !holds && rn > 1000 && (r + rn >= MAX_ROWS || row === rowEls[rowEls.length - 1]);
          // (empty rows a filter hid to the foot of the sheet are left showing: the filter isn't kept, and Show Hidden Rows has no such setting to clear)
          // (`shownTo`: the last row before that hidden tail, so the rows shown above it, empty ones
          // too, are listed again when the sheet is saved as .xlsx and don't come back hidden; to as many as an .xls file has)
          if (tail && hidden && vis !== 'filter') s.fileRowHeight = { pt: 15, zero: true, ...(r > 0 && r <= 65_536 ? { shownTo: r - 1 } : {}) };
          // (empty rows' heights and hiding count against the budget too, a row each: run after
          // run of them in a small file would each set a million rows)
          let n = holds ? copies : tail ? Math.min(rn, 1000) : rn;
          // (a hidden tail is the sheet's own setting above, whatever height it has: a row given one would show)
          if (tail && hidden && (!h || vis !== 'filter')) n = 0;
          if (!holds && n > 1) {
            const want = n;
            n = Math.min(n, Math.max(1, lookBudget));
            lookBudget = Math.max(0, lookBudget - n);
            cutLooks += want - n;
          }
          for (let k = 0; k < n; k++) {
            if (h) s.setRowHeight(r + k, h);
            if (hidden && !tail) { s.setRowHidden(r + k, true); if (vis === 'filter') { const on = filtered.get(s); if (on) on.add(r + k); else filtered.set(s, new Set([r + k])); } }
          }
        }
        // the row's cells, made once: those that hold something in every copy, a look alone in the first 1000
        const full: { col: number; cell: { input?: string; style?: CellStyle; link?: string; array?: { rows: number; cols: number } } }[] = [];
        const lookOnly: typeof full = [];
        for (const { cell: el, input, shown, at, cn, narrow } of read) {
          if (input === undefined && (!shown || !narrow)) continue;
          const fmt = input?.numFmt, link = links.get(el);
          const array = matrixSpan(el);
          if (array) {
            array.rows = Math.min(array.rows, MAX_ROWS - r);
            array.cols = Math.min(array.cols, MAX_COLS - at);
            const area = array.rows * array.cols;
            // (a block in a repeated cell, inside another block, or past the blocks' budget, as only a damaged
            // file has, keeps to its own cell: the values around it stay as the file has them)
            if (area > 1 && (rn > 1 || cn > 1 || (blockEnd[at] ?? -1) >= r || area > arrayBudget)) array.rows = array.cols = 1;
            else if (area > 1) {
              arrayBudget -= area;
              for (let k = at; k < at + array.cols; k++) blockEnd[k] = Math.max(blockEnd[k] ?? -1, r + array.rows - 1);
              lastBlockRow = Math.max(lastBlockRow, r + array.rows - 1);
            }
          }
          const cell = { input: input?.text || undefined, style: fmt ? { ...shown, numFmt: fmt } : shown, ...(link ? { link } : {}), ...(array ? { array } : {}) };
          for (let j = 0; j < (input !== undefined ? cn : Math.min(cn, 256)); j++) (input !== undefined ? full : lookOnly).push({ col: at + j, cell });
        }
        // (looks alone count against the same budget when the row repeats: coordinators #779)
        let lookCopies = Math.min(copies, 1000);
        if (lookOnly.length && lookCopies > 1) {
          const want = lookCopies;
          lookCopies = Math.min(lookCopies, Math.max(1, Math.floor(lookBudget / lookOnly.length)));
          lookBudget = Math.max(0, lookBudget - lookCopies * lookOnly.length);
          // (what is left out is said, as for values)
          if (lookCopies < want) { cutLookRows += want - lookCopies; cutLookRowCells += (want - lookCopies) * lookOnly.length; }
        }
        // (a block's other cells hold the values the array formula gave them: they keep their look, and the
        // formula fills them again. A repeated row can reach past a block's end, so it is loaded in parts)
        for (let k = 0; k < copies;) {
          let next = copies;
          const part = r + k > lastBlockRow ? full : full.map((x) => {
            const end = blockEnd[x.col] ?? -1;
            if (end < r + k || !x.cell.input || x.cell.input.startsWith('=')) return x;
            next = Math.min(next, end - r + 1);
            return { col: x.col, cell: { style: x.cell.style, ...(x.cell.link ? { link: x.cell.link } : {}) } };
          });
          s.loadRepeatedRows(r + k, next - k, part);
          k = next;
        }
        s.loadRepeatedRows(r, lookCopies, lookOnly);
        // (the value the file last had for each formula, and for the other cells of an array formula's block, for one that can't be calculated here)
        for (const { cell, at, cn, input } of read) {
          if (!input) continue;
          const formula = input.text.startsWith('=');
          // (a repeated cell can reach past a block's side, and a repeated row past its end)
          const inBlock = (k: number, c: number) => formula || (blockEnd[c] ?? -1) >= r + k;
          let some = formula;
          for (let c = at; !some && c < at + cn; c++) some = inBlock(0, c);
          const value = some ? formulaValue(cell) : undefined;
          if (!value) continue;
          let list = fileVals.get(s);
          if (!list) fileVals.set(s, (list = new Map()));
          for (let k = 0; k < copies; k++) for (let c = at; c < at + cn; c++) if (inBlock(k, c)) list.set(keyOf(r + k, c), value);
        }
        for (const { cell, at, first } of read) {
          if (!first) continue;
          // (a comment goes on the cell's first copy, as only a damaged file repeats a cell with one)
          const note = kid(cell, 'annotation');
          if (note) s.setNote(r, at, readAnnotation(note));
          // (whole numbers of at least 1, kept inside the sheet: a damaged span can't reach past its edge; review of PR #1085)
          const cs = Math.min(repeats(tAttr(cell, 'number-columns-spanned')), MAX_COLS - at), rs = Math.min(repeats(tAttr(cell, 'number-rows-spanned')), MAX_ROWS - r);
          if (cell.localName !== 'table-cell' || (cs <= 1 && rs <= 1) || cs < 1 || rs < 1) continue;
          // (a merge across the columns of a repeated row is in each copy of the row, as many as are read
          // and the merge budget allows, the first always; one down the rows only in the first, as the
          // rows below it are covered)
          const want = rs === 1 ? Math.max(1, holds ? copies : lookCopies) : 1;
          const times = Math.min(want, 1 + mergeBudget);
          mergeBudget -= times - 1;
          cutMerges += want - times;
          for (let k = 0; k < times; k++) merges.push({ r1: r + k, c1: at, r2: r + k + rs - 1, c2: at + cs - 1 });
        }
        r += rn;
      }
      const apart = mergesApart(merges);
      overMerges += merges.length - apart.length;
      if (apart.length) s.setMerges(apart);
      // a long run's width, up to the column after the last in use (not on the thousands of empty columns
      // past it, which would each be kept and saved), and not when it is the width every column has;
      // a hidden run is hidden all along (at most MAX_COLS columns), as in LibreOffice's "hide all columns after C"
      for (const x of longRuns) {
        const end = x.c + x.n - 1, wideTo = x.w && x.w !== DEFAULT_COL_W ? Math.min(end, lastUsed + 1) : -1;
        if (wideTo >= x.c) s.readColumns(x.c, columnRoom.upTo(x.c, wideTo, 1), { width: x.w });
        if (x.hidden) s.readColumns(x.c, columnRoom.upTo(x.c, end, 1), { hidden: true });
      }
    });
    if (defined.length) book.setNames(defined);
  });
  // (a formula that can't be calculated here saves with the value the file had, as one of an .xlsx file does)
  keepFileValues(book, fileVals);
  // (values and formatting alone each have a budget of their own, and each warning names its own)
  const VALUES = `values the file repeats are read up to ${REPEATED_CELLS.toLocaleString('en-US')} cells in all.`;
  const LOOKS = `formatting alone that the file repeats is read up to ${REPEATED_CELLS.toLocaleString('en-US')} cells in all, besides the cells with values.`;
  if (filtered.size) {
    readFilters(sheet, book, names, renamed, filtered);
    let n = 0;
    book.build(() => { for (const [s, rows] of filtered) for (const r of rows) { n++; s.setRowHidden(r, true, 'filter'); } });
    if (n) warnings.push(`${n.toLocaleString('en-US')} row${n > 1 ? 's' : ''} hidden by a filter ${n > 1 ? 'stay' : 'stays'} hidden, but the filter was left out: show ${n > 1 ? 'them' : 'it'} with Show Hidden Rows.`);
  }
  if (hiddenSheets) warnings.push(`${hiddenSheets} hidden sheet${hiddenSheets > 1 ? 's show' : ' shows'} here.`);
  const leftOut = (n: number, why: (many: boolean) => string) => { if (n) warnings.push(`${n} name${n > 1 ? 's were' : ' was'} left out, ${why(n > 1)}.`); };
  leftOut(lostNames.refused, (many) => `as Excel can't use ${many ? 'them (names' : 'it (a name'} that can be read as a cell, or with a character Excel doesn't take)`);
  leftOut(lostNames.unread, (many) => `as what ${many ? 'they stand' : 'it stands'} for can't be kept (cells counted from the cell using the name, cells of another file, or a formula that can't be read)`);
  if (lostLinks) warnings.push(`${lostLinks} link${lostLinks > 1 ? 's were' : ' was'} left out: a cell holds one link, to a web page, an email address, a file or a cell.`);
  if (pictures) warnings.push(`${pictures} picture${pictures > 1 ? 's' : ''}, chart${pictures > 1 ? 's' : ''} or shape${pictures > 1 ? 's were' : ' was'} left out.`);
  if (cutRows) warnings.push(`${cutRows.toLocaleString('en-US')} repeated row${cutRows > 1 ? 's' : ''} of values (${cutCells.toLocaleString('en-US')} cell${cutCells > 1 ? 's' : ''}) ${cutRows > 1 ? 'were' : 'was'} left out: ${VALUES}`);
  // (rows of formatting alone said apart from rows of values; review of PR #1085)
  if (cutLookRows) warnings.push(`${cutLookRows.toLocaleString('en-US')} repeated row${cutLookRows > 1 ? 's' : ''} with formatting only (${cutLookRowCells.toLocaleString('en-US')} cell${cutLookRowCells > 1 ? 's' : ''}) ${cutLookRows > 1 ? 'were' : 'was'} left out: ${LOOKS}`);
  if (cutLooks) warnings.push(`Heights or hiding on ${cutLooks.toLocaleString('en-US')} empty row${cutLooks > 1 ? 's' : ''} ${cutLooks > 1 ? 'were' : 'was'} left out: ${LOOKS}`);
  if (columnRoom.cut) warnings.push(COLUMNS_CUT);
  if (overMerges) warnings.push(MERGES_OVER);
  if (cutMerges) warnings.push(`${cutMerges.toLocaleString('en-US')} merge${cutMerges > 1 ? 's' : ''} in repeated rows ${cutMerges > 1 ? 'were' : 'was'} left out: merges the file repeats are read up to ${REPEATED_MERGES.toLocaleString('en-US')} in all, besides each row's first.`);
  if (cutCols) warnings.push(`${cutCols.toLocaleString('en-US')} repeated cell${cutCols > 1 ? 's' : ''} of values ${cutCols > 1 ? 'were' : 'was'} left out: ${VALUES}`);
  if (cutLookCols) warnings.push(`${cutLookCols.toLocaleString('en-US')} repeated cell${cutLookCols > 1 ? 's' : ''} with formatting only ${cutLookCols > 1 ? 'were' : 'was'} left out: ${LOOKS}`);
  if (spacesCut) warnings.push(`${spacesCut.toLocaleString('en-US')} run${spacesCut > 1 ? 's' : ''} of spaces ${spacesCut > 1 ? 'were' : 'was'} shortened to fit a cell's 32,767 characters.`);
  warnings.push('.ods files open here but save as .xlsx.');
  return { book, warnings };
}

/** A percentage's format: whole percents, else two places (45% and 12.50%). */
const percentFormat = (v: number): string => (Number.isInteger(+(v * 100).toFixed(9)) ? '0%' : '0.00%');
/** A date's format: with its time of day when the date-value has one, and that alone before day 1, which has no date to show. */
const dateFormat = (raw: string, v: number): string => (raw.includes('T') && v < 1 ? 'h:mm:ss' : raw.includes('T') && v % 1 ? 'yyyy-mm-dd h:mm' : 'yyyy-mm-dd');

/** The number format a formula cell's value type needs (as the same type of constant gets, below). */
function formulaFormat(cell: Element, type: string | null): string | undefined {
  switch (type) {
    case 'date': {
      const raw = oAttr(cell, 'date-value') ?? '';
      const v = dateValue(raw);
      return v === null ? 'yyyy-mm-dd' : dateFormat(raw, v);
    }
    case 'percentage': {
      const v = Number(oAttr(cell, 'value') ?? NaN);
      return Number.isFinite(v) ? percentFormat(v) : '0%';
    }
    case 'currency': return '#,##0.00';
    case 'time': {
      // (a duration of a day or more shows its hours past 24, as a typed one does)
      const v = timeValue(oAttr(cell, 'time-value') ?? '');
      return v !== null && Math.abs(v) >= 1 ? '[h]:mm:ss' : 'h:mm:ss';
    }
    default: return undefined;
  }
}

/** The value a formula's cell was saved with (LibreOffice says an error by a type of its own, and shows it). */
function formulaValue(cell: Element): FileValue | undefined {
  if (cell.getAttributeNS(CALCEXT, 'value-type') === 'error') {
    const v = cellText(cell).trim();
    return v.startsWith('#') ? { v, error: true } : undefined;
  }
  const number = (v: number | null): FileValue | undefined => (v !== null && Number.isFinite(v) ? { v } : undefined);
  switch (oAttr(cell, 'value-type')) {
    case 'float': case 'currency': case 'percentage': { const v = oAttr(cell, 'value'); return v?.trim() ? number(Number(v)) : undefined; }
    case 'date': return number(dateValue(oAttr(cell, 'date-value') ?? ''));
    case 'time': return number(timeValue(oAttr(cell, 'time-value') ?? ''));
    case 'boolean': { const v = oAttr(cell, 'boolean-value'); return v === 'true' || v === 'false' ? { v: v === 'true' } : undefined; }
    case 'string': return { v: oAttr(cell, 'string-value') || cellText(cell) };
    default: return undefined;
  }
}

/**
 * What to type into the cell for an OpenDocument cell, and the number format its value needs. A formula that is no array formula takes one
 * value where a block stands for one: the cell in its own row or column (`blocks`: the names of blocks), but for the arguments Calc works out as arrays.
 */
function cellInput(cell: Element, renamed?: ReadonlyMap<string, string>, home?: string, blocks?: ReadonlySet<string>): { text: string; numFmt?: string } | undefined {
  const f = tAttr(cell, 'formula');
  const type = oAttr(cell, 'value-type');
  if (f) { const text = excelFromOpenFormula(f, renamed, { home }); return { text: normalizeFormula(matrixSpan(cell) ? text : legacyFormula(text, blocks, 'calc')), numFmt: formulaFormat(cell, type) }; }
  switch (type) {
    case 'float': case 'currency': {
      const v = oAttr(cell, 'value');
      return v !== null ? { text: Number.isFinite(Number(v)) ? String(Number(v)) : textInput(v.trim()), ...(type === 'currency' ? { numFmt: '#,##0.00' } : {}) } : undefined;
    }
    case 'percentage': {
      const raw = oAttr(cell, 'value');
      if (raw === null) {
        // no value attribute: text written as a percentage ("45%") is read as one, other text is kept as text, and no text is an empty cell
        const shown = cellText(cell);
        const t = shown.trim();
        if (!t) return undefined;
        const typed = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*%$/.test(t) ? readTyped(t) : null;
        return typed && typeof typed.value === 'number' ? { text: String(typed.value), numFmt: typed.format ?? '0%' } : { text: textInput(shown) };
      }
      const v = Number(raw);
      return Number.isFinite(v) ? { text: String(v), numFmt: percentFormat(v) } : { text: textInput(raw.trim()) };
    }
    case 'date': {
      const raw = oAttr(cell, 'date-value') ?? '';
      const v = dateValue(raw);
      if (v === null) return { text: textInput(cellText(cell)) };
      return { text: String(v), numFmt: dateFormat(raw, v) };
    }
    case 'time': {
      const v = timeValue(oAttr(cell, 'time-value') ?? '');
      return v === null ? { text: textInput(cellText(cell)) } : { text: String(v), numFmt: Math.abs(v) >= 1 ? '[h]:mm:ss' : 'h:mm:ss' };
    }
    case 'boolean': return { text: oAttr(cell, 'boolean-value') === 'true' ? 'TRUE' : 'FALSE' };
    case 'string': {
      // (the text as shown, or the value alone where a writer gives no text:p: coordinators #781)
      const shown = cellText(cell);
      return { text: textInput(shown === '' ? oAttr(cell, 'string-value') ?? '' : shown) };
    }
    default: {
      const text = cellText(cell);
      return text ? { text: textInput(text) } : undefined;
    }
  }
}

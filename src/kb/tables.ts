// The Knowledge Base's tables: each one a list of rows with named columns, its sources, and how
// it is searched. A search box finds rows by any text (name, CAS number, formula, note); a number
// typed alone (2.17, or "2.17 ppm") finds rows whose chemical shift columns are near it, which is
// how a stray NMR peak is looked up. Columns of a few repeated values (Solvent, Nucleus) can be
// filtered to one value.

import type { Template } from '../chem/templates';
import { hasScripts, plainScripts, scriptsRegExp } from '../text/plain-scripts';
import { prettyChem } from './pretty';
import { elementNumber } from '../chem/elements';

export type Cell = string | number | null;

export interface KbColumn {
  key: string;
  label: string;
  /** An imported table's heading as its file has it, where the label is that with a number after it: the file has the heading more than once. */
  heading?: string;
  /** Numbers: sorted as numbers, right-aligned. */
  numeric?: boolean;
  /** A chemical shift column (ppm): a number typed in the search box is matched against it. */
  shift?: '1H' | '13C';
  /** Offer a filter list of this column's values ('present': only "with one" or all). */
  filter?: boolean | 'present';
  /** Narrow column (multiplicity, units). */
  narrow?: boolean;
  /** A column of sentences: given more room. */
  prose?: boolean;
  /** Searched but not shown or copied (SMILES, a CAS number kept for searching). */
  hidden?: boolean;
  /** What the column's scale or class means and where it comes from, behind an "i" by its heading (by its filter list, for a hidden column). */
  info?: string;
  /** A picture of the row's structure (the table's `picture`), not text. */
  picture?: boolean;
  /**
   * The row field holding a note on this column's value (the source's own words: "at 10 mm Hg",
   * "decomposes", a value first given in °F), shown behind an "i" in the cell. The note is searched
   * but never copied, so the value pastes as a plain number.
   */
  note?: string;
  /** The row field marking this column's value as an estimate (shown in italics; its note says how it was worked out). */
  estimate?: string;
  /** The row field saying what the compound does at this temperature instead of, or as well as, melting or boiling ("sublimes", "decomposes"). */
  change?: string;
}

export interface KbSource {
  label: string;
  url?: string;
}

/** Whether an entry of the imported tables' file is a table this version can show and search. */
export function isKbTable(t: unknown): t is KbTable {
  const isObject = (x: unknown): boolean => !!x && typeof x === 'object';
  const v = t as KbTable;
  return isObject(t) && typeof v.id === 'string' && Array.isArray(v.columns) && v.columns.every(isObject) && Array.isArray(v.rows) && v.rows.every(isObject);
}

export interface KbTable {
  id: string;
  title: string;
  /** One line under the title: what the table holds. */
  about: string;
  columns: KbColumn[];
  rows: Record<string, Cell>[];
  sources: KbSource[];
  /** Kept on this computer only (imported by the user from their own copy): never part of the program. */
  personal?: boolean;
  /** Links shown at the end of each row (the compound's PubChem page, its NIOSH entry…). */
  links?: (row: Record<string, Cell>) => KbSource[];
  /** Its rows' SMILES are RDKit's canonical form already (no need to work them out to compare). */
  canonicalSmiles?: boolean;
  /** The drawing shown in a `picture` column (a Hammett group with its attachment point). */
  picture?: (row: Record<string, Cell>) => Template | null;
  /** How big those drawings are, in pixels (48 when not given): whole molecules need more room than groups. */
  pictureSize?: number;
  /** Fit the window's width, wrapping its sentences, instead of scrolling sideways (tall rows with notes and sources). */
  fit?: boolean;
  /** Read whole, not searched: the search box and Draw… are hidden on it, and a search typed elsewhere leaves it as it is. */
  noSearch?: boolean;
  /**
   * A table of groups (substituents): Draw… starts from an attachment point (a wavy line, as its
   * `picture` column draws them) to build the group out from, and in the search the attachment
   * point is joined to this structure, by its first atom (the benzene ring the groups sit on).
   */
  drawOn?: string;
  /** The structure shown when the pointer rests on a row's name (a solvent's), when it has one. */
  structure?: (row: Record<string, Cell>) => Template | null;
  /**
   * Shown as a chart of which pairs mix instead of a list: `names` along both sides (in this
   * order), `pairs` the ones marked (two phases form). The rows stay one a name, for searching and
   * copying.
   */
  matrix?: { names: string[]; pairs: [string, string][]; mark: string; markInfo: string; other: string };
  /**
   * Shown as several tables one under another, each with its own columns: a row belongs to the
   * part named in its `part` cell. The table's own `columns` are all of them, for searching.
   */
  parts?: { key: string; title: string; columns: KbColumn[] }[];
  /**
   * Rows shown under a heading for each value of this column (a functional group), in the order
   * the groups first appear in `rows`; each heading folds its rows away, and sorting by a column
   * sorts within each group.
   */
  group?: string;
  /**
   * Group headings sit among the rows, each where its group's first row falls in the order shown
   * (the most acidic, in pKa order), instead of in a fixed order; rows with no group (an empty
   * cell) stand alone; and the groups start folded (pKa Values' series).
   */
  groupInline?: boolean;
  /** A group heading's drawing (the series' parent compound) and a note after its count (its pKa range). */
  groupHeading?: (name: string, rows: RowMatch[]) => { picture?: Template | null; note?: string };
}

/** The rows in groups by the table's `group` column, groups in the order they first appear (rows keep their order). */
export function groupRows(t: KbTable, rows: RowMatch[]): { name: string; rows: RowMatch[] }[] {
  if (!t.group) return [{ name: '', rows }];
  const order = new Map<string, number>();
  for (const r of t.rows) { const g = String(r[t.group] ?? ''); if (!order.has(g)) order.set(g, order.size); }
  const by = new Map<string, RowMatch[]>();
  for (const m of rows) { const g = String(m.row[t.group] ?? ''); (by.get(g) ?? by.set(g, []).get(g)!).push(m); }
  return [...by.entries()].sort((a, b) => (order.get(a[0]) ?? 1e9) - (order.get(b[0]) ?? 1e9)).map(([name, rs]) => ({ name, rows: rs }));
}

/**
 * The rows with their group headings among them ({@link KbTable.groupInline}): a heading where its
 * group's first row falls in `rows`' order, followed by the group's rows unless it is `closed`;
 * a row with no group stands alone where it falls.
 */
export function inlineGroups(t: KbTable, rows: RowMatch[], closed: (name: string) => boolean): (RowMatch | { group: string; rows: RowMatch[] })[] {
  if (!t.group) return rows;
  const by = new Map<string, RowMatch[]>();
  for (const m of rows) { const g = String(m.row[t.group] ?? ''); if (g) (by.get(g) ?? by.set(g, []).get(g)!).push(m); }
  const out: (RowMatch | { group: string; rows: RowMatch[] })[] = [];
  for (const m of rows) {
    const g = String(m.row[t.group] ?? '');
    if (!g) { out.push(m); continue; }
    const mine = by.get(g);
    if (!mine) continue; // its heading is out already
    by.delete(g);
    out.push({ group: g, rows: mine });
    if (!closed(g)) out.push(...mine);
  }
  return out;
}

/** The filter value meaning "has something in this column". */
export const PRESENT = '\u0000present';

/** How near a typed shift must be to match: 1H peaks within 0.05 ppm, 13C within 0.5 ppm. */
export const SHIFT_TOLERANCE = { '1H': 0.05, '13C': 0.5 } as const;

/** A number typed alone in the search box ("2.17", "2.17 ppm", "δ 77.2"), or null. */
export function searchedShift(q: string): number | null {
  // (a typographic minus, "−0.05", is a minus, as in cellNumbers)
  const m = /^\s*(?:δ|delta)?\s*([-−]?\d+(?:\.\d+)?)\s*(?:ppm)?\s*$/i.exec(inFull(q));
  return m ? Number(m[1].replace('−', '-')) : null;
}

/** One number as the tables write one: 7.26, −0.5, 9.8E-11, 1e-5 (or 9.8 E-11: a space only before a signed power, so "5 E2" stays two) or with a power of ten (1.5 × 10⁻⁵, 1.5 x 10^-5, 1.5 × 10−5). An en dash typed as the power's minus (1.2E–5) is one. */
const NUMBERS = /([-−]?\d+(?:\.\d+)?)(?:\s*[×xX]\s*10(?:([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|\s*\^\s*([-−–+]?\d+)|([-−–]\d+))|[eE]([-−–+]?\d+)|\s+[eE]([-−–+]\d+))?/g;
/** A cell that is one number and nothing else, in any of those forms. */
// (the same pattern, kept in step with NUMBERS)
const WHOLE_NUMBER = /^([-−]?\d+(?:\.\d+)?)(?:\s*[×xX]\s*10(?:([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|\s*\^\s*([-−–+]?\d+)|([-−–]\d+))|[eE]([-−–+]?\d+)|\s+[eE]([-−–+]\d+))?$/;

/** Words a number follows in its own right, whatever is before them. */
const LEAD_WORDS = new Set(['to', 'and', 'or', 'at', 'from', 'between', 'below', 'above', 'under', 'over', 'than', 'vs', 'versus', 'about', 'approx', 'ca', 'circa', 'lit']);

/**
 * Whether an en dash after the word that ends `before` is a minus: "mp –5", "δ–0.5" and "–78 to –70" have one, "7.2 ppm–7.3"
 * (a unit after a number) and "Table–1" (joined to a word) don't. A nucleus is no unit: "1H –0.5".
 * A power of ten is a number ("10⁻³ M–2.0"); other raised digits are a label's ("¹¹⁹Sn –20", "Zn²⁺/Zn –0.76").
 */
function minusAfterWord(before: string, spaced: boolean): boolean {
  const [, digit, gap, word] = /(\d|10⁻[⁰¹²³⁴-⁹]+|[×·]\s?10[⁰¹²³⁴-⁹]+)?(\s*)([^\s\d(\[,;:<>~≤≥≈±=–]+)$/u.exec(before) ?? []; // redos-ok: `before` is at most 25 characters (inFull cuts it)
  if (word === undefined) return true;
  const bare = word.replace(/\.$/, '');
  if (LEAD_WORDS.has(bare.toLowerCase())) return true;
  if (digit) return spaced && !gap && /^(?:H|C|F|N|P|B|Si)$/.test(bare);
  return spaced || [...bare].length === 1;
}

/**
 * A cell's text with its numbers written in full: ".5" as "0.5" (a point after a digit, a letter or another point is not
 * a number's first), and an en dash typed as a minus as one: at the start of the cell, or after a sign, a bracket, a comma,
 * a colon, a word (see minusAfterWord) or a range's own dash ("–78 to –70", "–1.2 – –0.5"). One after a number or its unit is
 * a range's. The hyphens that don't break a line, or are as wide as a digit, count as a plain one.
 */
const inFull = (t: string): string => t
  .replace(/[‐‑‒]/g, '-')
  .replace(/(^|[^\d.\p{L}])\.(?=\d)/gu, (_, before: string) => `${before}0.`)
  .replace(/(^|[(\[,;:<>~≤≥≈±=–]|\p{L}\.?)(\s*)–(?=\d)/gu, (all, before: string, gap: string, at: number, whole: string) =>
    (/^\p{L}/u.test(before) && !minusAfterWord(whole.slice(Math.max(0, at - 24), at + before.length), gap !== '') ? all : `${before}${gap}−`));

/**
 * A cell's text with a range's en dash that would read as a power's minus set apart: compounds 3e to 3g ("3e–3g": a whole
 * number, a small e, and one small letter joined to the digits, or in capitals with the same number and no unit's letter, "3E–3G", not "5E–5M"; kept in step with firstNumber in document/sort.ts), and
 * portions ("3 × 10–15 mL": a power below -10 is never in mL, µL, cm³, mg, mmol or min). "3e–5" and "3 × 10–15" alone stay powers.
 */
const rangesApart = (t: string): string => t
  .replace(/(^|[^\d.])(\d+e)–(?=\d+[a-z](?![\p{L}\d/]))/gu, '$1$2 – ')
  .replace(/(^|[^\d.])((\d+)E)–(?=\3[F-JO-RUX-Z](?![\p{L}\d/]))/gu, '$1$2 – ')
  .replace(/([×xX]\s*10)–(?=(?:1[1-9]|[2-9]\d)\s*(?:[mµμu][Ll]|mg|min|cm[3³]|mmol)(?![\p{L}\d]))/gu, '$1 – ');

/** What makes a number a limit, or about right: < 7.09, ≤ −0.5, <=3, ~3. */
const LIMIT = /^(?:[<>]=|[<>~≤≥≈])\s*/;

/** Every number in a cell: "3.76, 1.85" or "7.09 (m), 2.08 (quint)" give each shift. */
export function cellNumbers(c: Cell): number[] {
  if (c === null) return [];
  if (typeof c === 'number') return [c];
  // (a typographic minus, as the tables show negative values, counts as a minus; a power of ten is one number:
  // 9.8 × 10⁻¹¹, 1.5 x 10⁻⁵, 1.5 × 10^-5, 1.5 × 10−5 or 10-5 (its raised digits lost in a paste) and 9.8E-11 or 1e-5, as
  // the table's own Copy writes it)
  return [...rangesApart(inFull(c)).matchAll(NUMBERS)].map((m) => Number(plainNumber(m)));
}

/** A number as NUMBERS or WHOLE_NUMBER matched it, written as a sheet reads one: -6.4, 9.8E-11. */
function plainNumber(m: RegExpMatchArray): string {
  const pow = m[2] ? plainRaised(m[2]) : (m[3] ?? m[4] ?? m[5] ?? m[6])?.replace(/[−–]/, '-');
  return m[1].replace('−', '-') + (pow !== undefined ? `E${pow}` : '');
}

/** Raised digits and signs (⁻¹¹) as plain ones (-11). */
function plainRaised(t: string): string {
  return t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (c) => (c === '⁻' ? '-' : c === '⁺' ? '+' : String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))));
}

/** Where a coupling constant starts: "J = ", "3J(H,H) = ", "J1 = ", "J1,2 = ", or "J 7.1" with no sign. */
const COUPLINGS = /\d?J(?:\s?\([^()=;]{1,11}\)|(?:[A-Za-z]\d|[^=;\d()δ]){1,12})\s*=\s*|\d?J(?:\d(?:,?\d)?)?\s*=\s*|\d?J\s+(?=\d)/g;
const COUPLED = /^\d+(?:\.\d+)?(?:(?:\s*(?:,|and|&|–)\s*\d+(?:\.\d+)?){0,8}\s*Hz)?/;
const COUPLED_LIST = /^\d+(?:\.\d+)?(?:\s*(?:,|and|&|–)\s*\d+(?:\.\d+)?){0,8}/;

/** A shift cell's text (its ranges with an en dash) without the numbers beside its shifts: coupling constants, counts of hydrogens or carbons (3H, 2 H, 2H-3, 1C, 2 CH3), a spectrometer's MHz, and those in a formula or an atom's number (CDCl3, C6D6, DMSO-d6, H-2). */
function onlyShifts(t: string): string {
  let out = '', from = 0;
  for (const m of t.matchAll(COUPLINGS)) {
    if (m.index < from) continue;
    const at = m.index + m[0].length, after = t.slice(at, at + 200);
    // (in brackets every number of the list is a coupling; outside them and with no Hz, one after a comma may be a shift)
    const inside = /^[^()]*\)/.test(after);
    out += t.slice(from, m.index);
    from = at + ((inside ? COUPLED_LIST : COUPLED).exec(after)?.[0].length ?? 0);
  }
  return (out + t.slice(from))
    .replace(/(^|[^\d.])\d+(?:\.\d+)?(?:\s?–\s?\d+(?:\.\d+)?)?\s?M?Hz(?![\p{L}\d])/gu, '$1 ')
    // (a whole number: 7.26 H is a shift, and its hydrogen; and 128C one, not a count)
    .replace(/(^|[^\d.])(?:\d+\s?H(?:[-–]\d+)?|1?\dC|\d\sC|\d+\s?[×x]\s?(?=[A-Z])|\d\s(?=CH[23]))(?![\p{Ll}\d])/gu, '$1 ')
    .replace(/\)\d{1,2}(?=[A-Z])/g, ')')
    .replace(/(δ?)([A-Za-z]-?)\d{1,2}(?![\d.])(?:[,–]\d{1,2}(?![\d.])){0,5}/g, (all, delta: string, letter: string) => (delta ? all : `${letter} `));
}

/** A shift cell's peaks as ranges: "3.69–3.46" (or "3.69−3.46", "3.69-3.46") is one multiplet spanning
 *  both, a lone number a point. */
export function cellShiftRanges(c: Cell): [number, number][] {
  if (c === null) return [];
  if (typeof c === 'number') return [[c, c]];
  const out: [number, number][] = [];
  // (a hyphen or minus sign right between two digits is the range's dash, "7.40−7.28", not a minus;
  // one after a space, "7.26 −0.50", is a minus)
  for (const m of onlyShifts(inFull(c).replace(/(\d)[-−](?=\d)/g, '$1–')).matchAll(/([-−]?\d+(?:\.\d+)?)(?:\s*–\s*([-−]?\d+(?:\.\d+)?))?/g)) {
    const a = Number(m[1].replace('−', '-'));
    const b = m[2] === undefined ? a : Number(m[2].replace('−', '-'));
    out.push([Math.min(a, b), Math.max(a, b)]);
  }
  return out;
}

const ROW_TEXT = new WeakMap<Record<string, Cell>, string>();

/** Rows whose SMILES is already RDKit's canonical form (the big tables, made so when built). */
export const CANONICAL_ROWS = new WeakSet<Record<string, Cell>>();

/**
 * A row's text for searching: every cell, lower case, subscripts as plain digits so D2O finds D₂O
 * (kept, so a long table searches quickly).
 */
export function rowText(row: Record<string, Cell>): string {
  let s = ROW_TEXT.get(row);
  if (s === undefined) {
    s = plainScripts(Object.values(row).filter((v) => v !== null).join(' • ').toLowerCase());
    ROW_TEXT.set(row, s);
  }
  return s;
}

const ROW_SHOWN = new WeakMap<Record<string, Cell>, string>();

/**
 * A row's text as the table shows it, for a search with subscripts or superscripts: CDCl3 is shown
 * CDCl₃ and SO3- SO₃⁻ (prettyChem, as the cells are drawn), so O³⁻ must not find it. Lower case, kept.
 */
function rowShown(row: Record<string, Cell>): string {
  let s = ROW_SHOWN.get(row);
  if (s === undefined) {
    s = Object.entries(row).filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => (typeof v !== 'string' || k === 'atom' ? String(v) : prettyChem(v, k === 'nucleus'))).join(' • ').toLowerCase();
    ROW_SHOWN.set(row, s);
  }
  return s;
}

/** Is this a CAS Registry Number with a correct check digit (109-99-9)? */
export function isCas(text: string): boolean {
  const m = /^(\d{2,7})-(\d{2})-(\d)$/.exec(text.trim());
  if (!m) return false;
  const digits = (m[1] + m[2]).split('').reverse();
  const sum = digits.reduce((s, d, i) => s + Number(d) * (i + 1), 0);
  return sum % 10 === Number(m[3]);
}

/** Does this look like SMILES rather than a word or number (has ring digits, bonds or brackets)? */
export function looksLikeSmiles(q: string): boolean {
  const s = q.trim();
  if (!s || /\s/.test(s) || isCas(s) || searchedShift(s) !== null) return false;
  return /[=#()[\]@]|[a-z]\d|\d[A-Za-z]/.test(s) && /^[A-Za-z0-9@+\-[\]()=#$/\\%.:*]+$/.test(s) && smilesSyntax(s);
}

/** Atoms written without brackets (OpenSMILES specification, the organic subset, and its aromatic atoms), longest first. */
const ORGANIC = ['Cl', 'Br', 'B', 'C', 'N', 'O', 'P', 'S', 'F', 'I', 'b', 'c', 'n', 'o', 'p', 's', '*'];
/** Aromatic atoms in brackets (OpenSMILES specification). */
const AROMATIC_BRACKET = new Set(['b', 'c', 'n', 'o', 'p', 's', 'se', 'as', 'te']);
/** A bracket atom (OpenSMILES specification): isotope, symbol, chirality, hydrogens, charge and class. */
const BRACKET_ATOM = /^\d*([A-Z][a-z]?|[a-z]{1,2}|\*)(?:@(?:@|TH[12]|AL[12]|SP[123]|TB\d{1,2}|OH\d{1,2})?)?(?:H\d*)?(?:[+-]{1,3}\d{0,2})?(?::\d+)?$/;

/**
 * Whether a string is written as SMILES can be (OpenSMILES specification): atoms of the organic subset
 * or in brackets with an element's symbol, bonds and ring numbers after an atom, a branch "(" only
 * after an atom and closed, "." between atoms. A name is not: (S)-proline (a branch with no atom
 * before it), L-(+)-tartaric (L is no atom), N-Boc-(S)-proline (a bond before a branch), [18]crown-6
 * (a bracket with no element), 4-(dimethylamino)pyridine (a ring number before any atom; m and e are
 * no atoms). A SMILES that uses (S) as a branch, CC(S)C, is one. Ring numbers aren't paired up.
 */
function smilesSyntax(s: string): boolean {
  // (what came last: an atom, or a ring number after one; a bond after an atom, or after a branch's "(")
  let prev: 'start' | 'atom' | 'bond' | 'branchBond' | 'open' | 'dot' = 'start', depth = 0, i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '[') {
      const end = s.indexOf(']', i);
      const m = end < 0 ? null : BRACKET_ATOM.exec(s.slice(i + 1, end));
      if (!m) return false;
      const sym = m[1];
      if (sym !== '*' && (sym === sym.toLowerCase() ? !AROMATIC_BRACKET.has(sym) : elementNumber(sym) === undefined || sym === 'D' || sym === 'T')) return false;
      prev = 'atom'; i = end + 1; continue;
    }
    const organic = ORGANIC.find((a) => s.startsWith(a, i));
    if (organic) { prev = 'atom'; i += organic.length; continue; }
    if (/\d/.test(c) || c === '%') {
      const len = c === '%' ? (/^%\d\d/.test(s.slice(i, i + 3)) ? 3 : 0) : 1;
      if (!len || (prev !== 'atom' && prev !== 'bond')) return false;
      prev = 'atom'; i += len; continue;
    }
    if ('-=#$:/\\'.includes(c)) {
      if (prev !== 'atom' && prev !== 'open') return false;
      prev = prev === 'open' ? 'branchBond' : 'bond'; i++; continue;
    }
    if (c === '(') { if (prev !== 'atom') return false; depth++; prev = 'open'; i++; continue; }
    if (c === ')') { if (prev !== 'atom' || depth === 0) return false; depth--; prev = 'atom'; i++; continue; }
    if (c === '.') { if (prev !== 'atom') return false; prev = 'dot'; i++; continue; }
    return false;
  }
  return prev === 'atom' && depth === 0;
}

export interface RowMatch {
  row: Record<string, Cell>;
  /** For a shift search: how far the nearest shift is from the one typed (ppm). */
  off?: number;
  /** For a shift search: which nucleus's peak matched. */
  nucleus?: '1H' | '13C';
  /** For a structure search: the same compound (true) or one containing it (false). */
  same?: boolean;
}

/**
 * The rows of a table that match a search and the filters picked, in the table's order (a shift
 * search: nearest first). Words must all be found (in any column); a CAS number matches its row
 * exactly; extra SMILES the caller found equal (canonical forms) match too.
 */
export function findRows(t: KbTable, query: string, filters: Record<string, string> = {}, sameSmiles?: Set<string>): RowMatch[] {
  const rows = t.rows.filter((r) => Object.entries(filters).every(([k, v]) => !v || (v === PRESENT ? r[k] !== null && r[k] !== undefined && r[k] !== '' : String(r[k] ?? '') === v)));
  const q = query.trim();
  if (!q) return rows.map((row) => ({ row }));
  const shift = searchedShift(q);
  const shiftCols = t.columns.filter((c) => c.shift);
  if (shift !== null && shiftCols.length) {
    const out: RowMatch[] = [];
    for (const row of rows) {
      // the nearest shift, a 1H peak before a 13C one (a number under 12 is far more often a proton)
      let best: { nucleus: '1H' | '13C'; off: number } | null = null;
      for (const c of shiftCols) {
        for (const [lo, hi] of cellShiftRanges(row[c.key])) {
          const d = shift < lo ? lo - shift : shift > hi ? shift - hi : 0;
          if (d > SHIFT_TOLERANCE[c.shift!]) continue;
          if (!best || (c.shift === '1H' && best.nucleus === '13C') || (c.shift === best.nucleus && d < best.off)) best = { nucleus: c.shift!, off: d };
        }
      }
      if (best) out.push({ row, off: best.off, nucleus: best.nucleus });
    }
    return out.sort((a, b) => (a.nucleus === b.nucleus ? 0 : a.nucleus === '1H' ? -1 : 1) || a.off! - b.off!);
  }
  if (sameSmiles?.size) {
    const hit = rows.filter((r) => typeof r.smiles === 'string' && sameSmiles.has(r.smiles));
    if (hit.length) return hit.map((row) => ({ row }));
  }
  if (isCas(q) && t.columns.some((c) => c.key === 'cas')) return rows.filter((r) => r.cas === q).map((row) => ({ row }));
  // (a word with a subscript or superscript keeps it: O²⁻ finds oxide, not the O₂⁻ of nitrite NO₂⁻)
  const words = q.toLowerCase().split(/\s+/).map((w) => (hasScripts(w) ? scriptsRegExp(w, 'u', true) : plainScripts(w)));
  return rows.filter((r) => words.every((w) => (typeof w === 'string' ? rowText(r).includes(w) : !!w?.test(rowShown(r))))).map((row) => ({ row }));
}

/** The values a filter list offers for a column: each value once, in order of first appearance. */
export function filterValues(t: KbTable, key: string): string[] {
  const seen = new Set<string>();
  for (const r of t.rows) {
    const v = r[key];
    if (v !== null && v !== undefined && v !== '') seen.add(String(v));
  }
  return [...seen];
}

/** Rows sorted by a column (numbers as numbers, blanks last). */
export function sortRows(rows: RowMatch[], col: KbColumn, down: boolean): RowMatch[] {
  const key = (m: RowMatch): number | string | null => {
    const v = m.row[col.key];
    if (v === null || v === undefined || v === '') return null;
    // "Miscible" in a solubility column sorts above every number
    if (col.numeric || col.shift) {
      if (/^miscible/i.test(String(v))) return Infinity;
      const n = cellNumbers(v)[0];
      // (a number too large to hold, 1 × 10³⁰⁹, is the largest there is: still below "miscible")
      return n === undefined ? null : Number.isFinite(n) ? n : n > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
    }
    return String(v).toLowerCase();
  };
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return down ? -c : c;
  });
}

/** The rows as tab-separated text with a header line: to paste into a sheet, a Word table or Excel. */
export function tableTsv(t: KbTable, rows: RowMatch[], order?: (columns: KbColumn[], part?: string) => KbColumn[]): string {
  const clean = (v: Cell) => (v === null || v === undefined ? '' : String(v).replace(/[\t\n]+/g, ' '));
  // a number with a typographic minus or a power of ten pastes as text: in a numeric column it goes
  // as a plain one (−6.4 as -6.4, 9.8 × 10⁻¹¹ or 9.8 x 10^-11 as 9.8E-11), which a sheet reads as a
  // number (a limit's as <4E-8)
  // A number in brackets (a Hammett constant the paper marks as less certain) goes without them, since a
  // sheet reads (0.53) as −0.53; an Uncertain column at the end then names the columns it was in.
  const bracketed = (c: KbColumn, v: Cell) => ((c.numeric || c.shift) && typeof v === 'string' ? /^\(\s*\+?([-−]?\d+(?:\.\d+)?)\s*\)$/.exec(inFull(v.trim()))?.[1] ?? null : null);
  // A number the table marks with a * or a † after it, the "24.4*" of a vapor pressure measured at 25 °C rather than 20 °C:
  // the mark would make a sheet read the cell as text, so the number goes plain and a Marked column at the end says where
  // the mark was and which one it is.
  const marked = (c: KbColumn, v: Cell) => {
    if (!(c.numeric || c.shift) || typeof v !== 'string') return null;
    const t = inFull(v.trim()), mark = /[*†‡]$/.exec(t)?.[0];
    return mark && WHOLE_NUMBER.test(t.slice(LIMIT.exec(t)?.[0].length ?? 0, -1).trim()) ? mark : null;
  };
  const cell = (c: KbColumn, v: Cell) => {
    const inner = bracketed(c, v);
    if (inner !== null) return inner.replace('−', '-');
    // (a shift column's cell with one shift is a number too; one with several peaks goes as it is shown)
    if (!(c.numeric || c.shift) || typeof v !== 'string') return clean(v);
    const t = marked(c, v) ? inFull(v.trim()).slice(0, -1).trim() : inFull(v.trim());
    const limit = LIMIT.exec(t)?.[0] ?? '';
    const m = WHOLE_NUMBER.exec(t.slice(limit.length));
    return m ? limit.trim() + plainNumber(m) : clean(v);
  };
  // (`order`: the columns in the order the window shows them, by table part; a heading is cleaned
  // as a cell is, since an imported CSV heading can hold a line break; outside review of #1302)
  const block = (columns: KbColumn[], rs: RowMatch[], part?: string) => {
    const cols = (order ? order(columns, part) : columns).filter((c) => !c.hidden && !c.picture);
    // (what the value alone no longer says, each in a column of its own at the end, and only where some row has it:
    //  which values the source was less sure of, which the app worked out rather than measured,
    //  which are where the compound sublimes or decomposes rather than melts or boils, and which carry a mark)
    const ends = [
      { label: 'Uncertain', of: (m: RowMatch) => cols.filter((c) => bracketed(c, m.row[c.key]) !== null).map((c) => clean(c.label)).join(', ') },
      { label: 'Estimated', of: (m: RowMatch) => cols.filter((c) => c.estimate && m.row[c.estimate]).map((c) => clean(c.label)).join(', ') },
      { label: 'Sublimes or Decomposes', of: (m: RowMatch) => cols.filter((c) => c.change && m.row[c.change]).map((c) => `${clean(c.label)}: ${m.row[c.change!]}`).join(', ') },
      { label: 'Marked', of: (m: RowMatch) => cols.filter((c) => marked(c, m.row[c.key])).map((c) => `${clean(c.label)} ${marked(c, m.row[c.key])!}`).join(', ') },
    ].map((e) => ({ ...e, cells: rs.map(e.of) })).filter((e) => e.cells.some(Boolean));
    return [[...cols.map((c) => clean(c.label)), ...ends.map((e) => e.label)].join('\t'),
      ...rs.map((m, i) => [...cols.map((c) => cell(c, m.row[c.key])), ...ends.map((e) => e.cells[i])].join('\t'))].join('\n');
  };
  // a table in parts: each part under its title, a blank line between
  if (t.parts) return t.parts.map((p) => ({ p, rs: rows.filter((m) => m.row.part === p.key) })).filter((x) => x.rs.length).map(({ p, rs }) => `${p.title}\n${block(p.columns, rs, p.key)}`).join('\n\n');
  return block(t.columns, rows);
}

/** Nuclei other than ¹H and ¹³C an NMR column is headed with; deuterium's ²H is asked for on its own, as it is also written for two protons or an atom H-2. */
const OTHER_NUCLEI = new Set(('3He 6Li 7Li 9Be 10B 11B 14N 15N 17O 19F 23Na 25Mg 27Al 29Si 31P 33S 35Cl 37Cl 43Ca 45Sc 51V 53Cr 55Mn 57Fe 59Co 63Cu 65Cu 67Zn 71Ga 73Ge 75As 77Se 79Br 81Br 87Rb '
  + '89Y 91Zr 93Nb 95Mo 99Ru 103Rh 107Ag 109Ag 111Cd 113Cd 115In 115Sn 117Sn 119Sn 121Sb 125Te 127I 129Xe 133Cs 139La 171Yb 183W 187Os 195Pt 197Au 199Hg 203Tl 205Tl 207Pb 209Bi').split(' '));
/** The same in small letters, but for those that are a compound's letter as often ("compound 11b", "15n"): 19f and 31p, and the elements of two letters. */
const IN_SMALL_LETTERS = new Set([...OTHER_NUCLEI].filter((n) => /[a-z]$|^19F$|^31P$/.test(n)).map((n) => n.toLowerCase()));
/** Whether a heading names one of them: in capitals anywhere, or in any case where it starts or right after δ ("19f shift", "δ 31p"). */
const namesOther = (h: string): boolean => [...h.matchAll(/(?:^|[^\d.])(\d{1,3}[A-Z][a-z]?)(?![A-Za-z0-9])/g)].some((m) => OTHER_NUCLEI.has(m[1]))
  || IN_SMALL_LETTERS.has(/(?:^|δ[ _]?\(?)(\d{1,3}[a-z]{1,2})(?![a-z0-9])/i.exec(h)?.[1].toLowerCase() ?? '');
/** Whether the shifts are said to be one of them before anything else is named: "15N shift (1H-15N HMBC)", "δ 31P (1H-31P HMBC)". */
const startsOther = (h: string): boolean => OTHER_NUCLEI.has((/^(\d{1,3}[A-Z][a-z]?)[- ]{1,3}(?:(?:chemical )?shift|δ|NMR|\(?ppm|\(\d{1,3}[A-Z][a-z]?[-–‐‑,])/.exec(h) ?? /^(?:δ[ _]?\(?|[Cc]hemical shift )(\d{1,3}[A-Z][a-z]?)(?![A-Za-z0-9])/.exec(h))?.[1] ?? '')
  || /^δ_?(?:F|P|N|B|Si|Se|Sn) ?\(\d{1,3}[A-Z]/.test(h);
/** Deuterium's; "δ 2H, d" and "δ 2H (m)" are two protons, and "2h shift" compound 2h's. */
const DEUTERIUM = /^2H[- ]{1,3}(?:NMR|(?:[Cc]hemical )?[Ss]hift)\b|^[δΔ] ?2H(?: ?\(ppm\))?$/;
/** δ and another element: "δF", "δP1", "δN-1", "δ Si", "δ F1"; not "δ N-H", "δ Si-H" or "δ Si(iPr)3", a proton's, nor "δ P" with a space, whose P can be a product's letter. */
const OTHER_ELEMENT = /[δΔ](?:_?\(?(?:F|P|N|B|Si|Se|Sn|Li|Pt)|[ _]\(?(?:Si|Se|Sn|Li|Pt|(?:F|P|N|B)(?=[-–]?\d)))(?:[-–]?\d{1,3}[a-z]?)?(?![A-Za-z0-9]|[-–‐‑−]|\(Ph\)| ?\(?(?:[tnis]-?|iso|tert-)?(?:CH|C\d+H|O?(?:Me|Et|Pr|Bu)))/;
/** An element's name that starts the heading; the second group's are first words of a salt's name too, so only right before a shift. */
const OTHER_NAMED = /^(?:(?:fluorine|phosphorus|nitrogen|boron|silicon|selenium|tin|lithium|platinum)\b|(?:deuterium|sodium|alumini?um|tellurium|mercury|vanadium|xenon)(?:-\d{1,3})?[- ](?:NMR|(?:chemical )?shift)\b)/i;
/** The same after δ, with nothing more to its name: "δ Fluorine (ppm)", "δ Phosphorus-31"; not "δ Nitrogen-H" or "δ Fluorine-bearing CH", a proton's. */
const OTHER_AFTER_DELTA = /^[δΔ][ _]{0,2}\(?(?:fluorine|phosphorus|nitrogen|boron|silicon|selenium|tin|lithium|platinum|deuterium)(?:-\d{1,3})?(?=\s{0,3}(?:$|[,;()/]|ppm\b|NMR\b|(?:chemical )?shift\b))/i;
/** What was or wasn't decoupled, which is not whose shifts they are: "(1H-decoupled)", "1H broadband decoupled", "(1H and 13C decoupled)", "(1H dec.)". */
const DECOUPLED = /(?:^|[^A-Za-z0-9])(?:\d{1,3} ?[A-Z][a-z]?|proton|hydrogen|deuterium|carbon|fluorine|phosphorus|nitrogen|boron)(?:(?: ?[,/&+] ?| and )(?:\d{1,3} ?[A-Z][a-z]?|proton|hydrogen|deuterium|carbon|fluorine|phosphorus|nitrogen|boron)){0,3}[-‐‑– ]{0,3}(?:(?:broad-?band|BB|WALTZ(?:-?\d{1,3})?|GARP|composite[- ]pulse|CPD|(?:inverse[- ])?gated|fully)[- ]){0,2}(?:(?:de)?coupl(?:ed|ing)|dec(?:oup(?:l)?)?(?![a-z]))\.?(?![a-z])/gi;
/** The same with the nucleus after it: "decoupled from 31P", "(dec. 1H)". */
const DECOUPLED_FROM = /\b(?:(?:de)?coupl(?:ed|ing) (?:from|to|with|of)|dec\.?) (?:\d{1,3} ?[A-Z][a-z]?|proton|hydrogen|deuterium|carbon|fluorine|phosphorus|nitrogen|boron)(?![A-Za-z0-9])/gi;
/** The braces of a decoupled spectrum written as other brackets: "31P[1H]", "31P(1H)". */
const IN_BRACKETS = /(\d{1,3}[A-Z][a-z]?) ?[[(](?:1H|13C|19F|31P)[\])]/g;
/**
 * A change of something else, not a shift, by its symbol: "ΔH°", "TΔS", "−ΔG‡", "ΔΔG", "ΔTm", "ΔpKa", "Δλmax", "Δee"; not "ΔH1" or "ΔHa", an
 * atom's δH with a capital, nor "Δδ".
 */
const DIFFERENCE = /^(?:(?:calc|exp)[a-z]{0,8}\.? )?[-−–]?(?:T ?)?Δ{1,2}[ _]?(?:[ABE-GI-Z]|D(?![2M])|Cp|H(?![-–]?\d|[a-z](?![a-z]))|p[A-Z]|(?:[rfc]|vap|sub|fus) ?[HGS]|H ?298|[λνε]|(?:mp|bp|ee|yield|mass|m|t)(?![A-Za-z]))/i;
/** The same by its unit, whatever the symbol: "Δ (mDa)", "Δ (%)". */
const DIFFERENCE_UNIT = /Δ[^Δ]{0,200}?(?:\bk?J ?(?:[/·]|mol|K)|\bkJ\b|\bk?cal\b|\bm?eV\b|°|%|\b(?:K|nm|cm|mg|g|min|m?Da|mV)\b)/;
/** A plain ΔH or ΔC, which can be a shift's column; one with more to its symbol (ΔHf°, ΔH298, ΔCp) is a change of something else. */
const PLAIN_SHIFT = /^Δ ?(?:H|Cq?)(?= ?[(,]|$)/;
/** What says that a ΔH is a proton's shift: a multiplicity's name, an integration, a coupling, a two-dimensional experiment or a deuterated solvent. */
const PROTON_SPECTRUM = /mult|\b(?:g|ed|ge)?-?(?:HSQC|HMQC|HMBC|H2BC|HETCOR|COSY|TOCSY|NOESY|ROESY)(?:AD)?\b|integ|\bHz\b|MHz|CDCl|\bCD[23]|C6D6|\bD2O\b|MeOD|\b(?:DMSO|DMF|THF|TFA|acetone|benzene|toluene|pyridine|dioxane|chloroform|CHCl3|methanol|ethanol|MeOH|EtOH|MeCN|acetonitrile)-d(?:\d{1,2})?\b/i;
/** A solvent with its deuterium atoms counted, "d6-acetone", "nitrobenzene-d5", in small letters: a capital D is a dispersion correction's (B3LYP-D3, D3-BJ). */
const DEUTERATED = /[a-z]-d\d{1,2}\b|\bd\d{1,2}-[A-Za-z]/;
/** A method of calculation, whose ΔH is an enthalpy: "B3LYP-D3", "ωB97X-D", "DFT-D". */
const COMPUTED = /\bDFT|LYP|B97|PBE|TPSS|\bM0[56]|\bBP86|\bMP2|CCSD|def2|\bD[34]-?(?:BJ|0)|\b6-31/i;
/** The same by a multiplicity's letters or a count of protons, in the case they are written in: "(br s)", "(dt, 2H)", but no "(M)" or "(T)"; nor "(J)", joules as often. */
const PROTON_LETTERS = /[(,] ?(?:br )?(?:[sm]|[dtq]{1,4}|\d{1,2}H)(?= ?[,)]|$)/;
/** What says that it is an enthalpy after all: its standard-state or activation sign, or a unit of energy, "ΔH° (s, kJ/mol)", "ΔH (kJ/mol, DMSO)". */
const ENTHALPY = /Δ ?H ?[°⁰⊖‡]|\bk?J ?(?:[/·] ?)?\(?(?:mol|k?g\b|K)|\bkJ\b|\bk?cal\b|\bm?eV\b/;
/** Whether a heading names a nucleus at all. */
/** A solvent's formula, or a frequency with no space, in a heading: their digits before a capital are no nucleus, "CD3OD", "(CD3)2CO", "101MHz". */
const NO_NUCLEUS = /\((?:[A-Z][a-z]?\d?){1,4}\)\d[A-Z]{1,2}|(?:[A-Z][a-z]?\d{0,2}){1,6}[A-Z][a-z]?\d{0,2}|\d{1,4}(?:\.\d{1,3})? ?MHz/g;
const NAMES_ANY = /\d[A-Z]|[δΔ][ _]?\(?[A-Z]|proton|carbon|fluorine|phosphorus|nitrogen|boron|silicon/i;

/**
 * Whose shifts an imported column holds, by its heading, or null when it holds none. The nucleus is
 * looked for first, anywhere in a heading that names a shift ("δ 13C (ppm)", "¹³C (ppm)"); δC and δH
 * count only with no letter after them (an atom's number may, and what a carbon is: "δC1", "δC4a", "δC3ax", "δCq", "δCO"), so "δ CDCl3" is a proton column in CDCl₃, not carbon.
 * ppm beside another word is not a shift, "TLV (ppm)" being a concentration; a column named just ppm is.
 */
function headingShift(heading: string): '1H' | '13C' | null {
  // (¹³C as 13C; what was decoupled, the {1H} of 31P{1H}, is not whose shifts they are)
  const whole = heading.normalize('NFKC').replace(/\{[^{}]{0,20}\}/g, '').replace(IN_BRACKETS, '$1').trim();
  const from = whole.replace(DECOUPLED_FROM, ' '), all = from.replace(DECOUPLED, ' ').trim();
  // (the nucleus before a comma is the measured one where the heading names no other: "δ 13C, 1H-decoupled")
  const rest = NAMES_ANY.test(all.replace(NO_NUCLEUS, (m) => (/\d(?:[A-Z]| ?MHz)/.test(m) ? ' ' : m))) ? all : from.replace(DECOUPLED, (m) => /^[^A-Za-z0-9]?(\d{1,3} ?[A-Z][a-z]?|(?:[Pp]roton|[Hh]ydrogen|[Dd]euterium|[Cc]arbon|[Ff]luorine|[Pp]hosphorus|[Nn]itrogen|[Bb]oron)) ?[,/]/.exec(m)?.[0].replace(/[,/]/, ' ') ?? ' ').trim();
  // (where that is the only nucleus the heading names, "13C decoupled (ppm)", "δ (ppm), 13C decoupled", it means a decoupled spectrum of that one;
  // in brackets or with a hyphen, "shift (13C-decoupled)", what was decoupled from it)
  const alone = /(?:^|[^A-Za-z0-9({[])(?:13 ?C|carbon(?:-13)?) (?!-)/i.test(from.replace(/[([] ?(?:13 ?C|carbon)[^()[\]]{0,60}[)\]]/gi, ' '));
  // (nor where another word says whose shifts they are, "OH shift, 13C decoupled", "Methyl shift, 13C decoupled", or "with 13C decoupled")
  const other = /(?:^|[^A-Za-z])(?:[CNOS]?H\d?|H-?\d{1,3}[a-z]?|methyl(?:ene)?|methine|aryl|aromatic|vinyl|HSQC|HMQC|HMBC|with|under)(?![A-Za-z\d])/i.test(from.replace(DECOUPLED, ' '));
  const h = ((alone && !other) || (/^[\da-z]/i.test(whole) && whole.search(DECOUPLED) === 0)) && !NAMES_ANY.test(rest.replace(/\(?\bppm\b/gi, ' ').replace(NO_NUCLEUS, (m) => (/\d(?:[A-Z]| ?MHz)/.test(m) ? ' ' : m))) ? whole.replace(/\b13 C\b/, '13C') : rest;
  const named = /shift|ppm|δ/i.test(h);
  if (named && startsOther(h)) return null;
  if (/Δ/.test(h) && !/ppm|shift|NMR|δ/i.test(h.replace(/Δ/g, '')) && !(PLAIN_SHIFT.test(h) && !ENTHALPY.test(h) && !COMPUTED.test(h) && (PROTON_SPECTRUM.test(h) || DEUTERATED.test(h) || PROTON_LETTERS.test(h))) && (DIFFERENCE.test(h) || DIFFERENCE_UNIT.test(h))) return null;
  // (δC and δH before the experiment they were measured by, "δC (1H-13C HMBC)")
  const measured = /^[δΔ][ _]?([CH])(?:q|O|ipso|quat|ar|\d{1,3}(?:[a-z]|ax|eq)?)? ?\(\d/.exec(h);
  if (measured) return measured[1] === 'C' ? '13C' : '1H';
  const lead = /^(1h|13c)/i.exec(h) ?? (named ? /(?:^|[^\d.])(1H|13C)(?![A-Za-z0-9])/.exec(h) : null) ?? /δ[ _]?\(?(1h|13c)(?![a-z0-9])/i.exec(h)
    ?? /[δΔ][ _]?\(?([CcHh])(?:\d{1,3}[a-z]?)?(?![A-Za-z0-9])/.exec(h)
    ?? /[δΔ][ _]?\(?(C)(?:q|O|ipso|quat|ar|\d{1,3}(?:ax|eq))(?![A-Za-z0-9])/.exec(h) ?? /^([ch]) shift/i.exec(h) ?? /^([ch])\s*\(ppm\)/i.exec(h);
  if (lead) return /c$/i.test(lead[1]) ? '13C' : '1H';
  // (another nucleus's: "19F shift", "δ 31P", "δF", "Fluorine shift")
  if (named && !/\bproton\b/i.test(h) && (namesOther(h) || DEUTERIUM.test(h) || OTHER_ELEMENT.test(h) || OTHER_NAMED.test(h) || OTHER_AFTER_DELTA.test(h))) return null;
  // (not carbon monoxide's ppm, a concentration)
  if (named && /\bcarbon\b(?!\s+(?:mon|di|tetra|black))/i.test(h)) return '13C';
  // (ppm beside a deuterated solvent's name, "CDCl3 (ppm)", "(CD3)2SO", "d6-DMSO", "TFA-d", or plain DMSO's, heads a column of an impurity table)
  return /shift|δ|^\(?ppm\)?$/i.test(h) || (named && /\bproton\b|\bNMR\b|\b(?:CDCl3|CD2Cl2|C6D6|D2O|DMSO)\b|\bCD3|\bd\d{0,2}-|-d\d{0,2}\b/i.test(h)) ? '1H' : null;
}

/**
 * A table typed or pasted by the user, or saved from a spreadsheet as CSV or tab-separated text:
 * the first line names the columns. Columns named like "1H", "δH", "13C" or "shift" (headingShift) are
 * searched as shifts; a column called Solvent, Nucleus or Kind gets a filter list.
 */
export function parseUserTable(text: string, title: string, id: string): KbTable | null {
  const plain = text.replace(/\r\n?/g, '\n');
  // (a heading with a line break in it, in quotes, is stepped over: the first tab or comma after it says which text this is)
  const wrapped = /^\s*"(?:[^"\t]|"")*"(?=[\t,\n])/.exec(plain.slice(0, 20_000));
  const heading = wrapped?.[0].trim().includes('\n') ? plain.slice(wrapped[0].length) : plain;
  const sep = (heading.split('\n').find((l) => l.trim()) ?? '').includes('\t') ? '\t' : ',';
  // the rows, read over the whole text rather than line by line: a quoted cell may hold a line
  // break, as a spreadsheet's CSV writes one (tab-separated text keeps its quotes as typed, but for a
  // cell with a line break in it, which a spreadsheet's copy puts in quotes: quotedLines). A quote
  // opens a quoted cell only at the cell's start (as the sheet's own CSV reader does); one inside a
  // cell, such as an inch mark, is just a character. A quote that is never closed is read again line
  // by line, so it takes the rest of its own line, not every row after it (review of #1302).
  /**
   * The end of a quoted cell with a line break in it that starts at `from` (the place of its closing
   * quote) in tab-separated text, or -1 when the quote is just a character: a tab before the closing
   * quote, or anything but a tab or the line's end after it, is another cell's.
   */
  const quotedLines = (from: number): number => {
    let lines = false;
    for (let i = from + 1; i < plain.length; i++) {
      const ch = plain[i];
      if (ch === '\t') return -1;
      if (ch === '\n') lines = true;
      else if (ch === '"') {
        if (plain[i + 1] === '"') i++;
        else return lines && (i + 1 >= plain.length || plain[i + 1] === '\t' || plain[i + 1] === '\n') ? i : -1;
      }
    }
    return -1;
  };
  const read = (spanLines: boolean): string[][] | null => {
    const out: string[][] = [];
    // (`filled`: the cell so far has more than spaces in it, kept as a flag rather than looked for
    // in the cell at each quote, which a long cell of quotes made slow; outside review of #1302.
    // `broke`: the quoted cell open now has a line break in it)
    let row: string[] = [], cur = '', quoted = false, seen = false, filled = false, broke = false;
    const endCell = () => { row.push(cur.trim()); cur = ''; filled = false; };
    const endRow = () => {
      endCell();
      // (a line with only separators on it is still a row, as when lines were read one by one)
      if (seen) out.push(row);
      row = []; seen = false;
    };
    for (let i = 0; i < plain.length; i++) {
      const ch = plain[i];
      const space = /\s/.test(ch);
      if (!space) seen = true;
      if (quoted) {
        if (ch === '"' && plain[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') {
          quoted = false; filled = true;
          // a quoted cell that ran over a line break ends at a separator or a line's end: a quote
          // with more of the cell after it is a later row's, and the cell's own was never closed,
          // so the text is read again line by line, each row kept apart (outside review of #1302)
          if (broke && !/^[ \t]*(?:,|\n|$)/.test(plain.slice(i + 1, i + 200))) return null;
          broke = false;
        } else if (ch === '\n' && !spanLines) { quoted = false; endRow(); }
        else { if (ch === '\n') broke = true; cur += ch; }
      } else if (ch === '"' && sep === ',' && !filled) { quoted = true; broke = false; cur = ''; }
      else if (ch === '"' && !filled) {
        // (looked for once a cell: `filled` from here on)
        const end = quotedLines(i);
        cur = end < 0 ? cur + ch : plain.slice(i + 1, end).replaceAll('""', '"');
        if (end > 0) i = end;
        filled = true;
      }
      else if (ch === sep) endCell();
      else if (ch === '\n') endRow();
      else { cur += ch; if (!space) filled = true; }
    }
    if (quoted && spanLines) return null;
    endRow();
    return out;
  };
  const lines = read(true) ?? read(false)!;
  if (lines.length < 2) return null;
  const cellsOf = lines.slice(1);
  // (a column with no heading, such as the row names of a table copied from a spreadsheet, is named
  // by its place, so each heading stays over its own values; one with no heading and nothing in it,
  // from a separator at the end of the line, is left out)
  // (which columns have anything in them, found in one look over the rows: not a look over every row for each
  // column with no heading, which a file of thousands of empty headings would take minutes over; outside review of #1287)
  const filled = new Set<number>();
  for (const c of cellsOf) c.forEach((v, i) => { if (v !== '') filled.add(i); });
  const keep = lines[0].map((h, i) => ({ h, i })).filter(({ h, i }) => h || filled.has(i));
  // (a name by place that a heading of the file already has, "Column 1", is made unique, "Column 1 (2)",
  // so two columns never have one name)
  const taken = new Set(keep.filter(({ h }) => h).map(({ h }) => h.toLowerCase()));
  // (and a heading the file itself gives twice, "Yield", "Yield": the second is "Yield (2)")
  // (`next`: the number the next one of each heading gets, so thousands of one heading are named in one pass)
  const next = new Map<string, number>();
  const heads = keep.map(({ h, i }) => {
    if (h) {
      let k = next.get(h.toLowerCase()) ?? 1, name = k === 1 ? h : `${h} (${k})`;
      while (k > 1 && taken.has(name.toLowerCase())) name = `${h} (${++k})`; // bounded: one more name per column taken
      next.set(h.toLowerCase(), k + 1);
      taken.add(name.toLowerCase());
      return name;
    }
    let name = `Column ${i + 1}`;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `Column ${i + 1} (${k})`; // bounded: one more name per column taken
    taken.add(name.toLowerCase());
    return name;
  });
  if (heads.length < 2) return null;
  const used = new Set<string>();
  const columns: KbColumn[] = heads.map((h, i) => {
    let key = h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `c${i}`;
    while (used.has(key)) key += '_';
    used.add(key);
    const c: KbColumn = { key, label: h, ...(keep[i].h && keep[i].h !== h ? { heading: keep[i].h } : {}) };
    const shift = headingShift(h);
    if (shift) c.shift = shift;
    if (/^(solvent|nucleus|kind|type|class|group)(?: \(\d{1,5}\))?$/i.test(h)) c.filter = true;
    return c;
  });
  if (columns.some((c) => c.key === 'cas')) { /* searched as CAS */ }
  const rows = cellsOf.map((cells) => {
    const r: Record<string, Cell> = {};
    columns.forEach((c, i) => {
      const v = cells[keep[i].i] ?? '';
      // (kept as typed when the number would be written another way: a lot 00123, a shift 7.20, 20 digits)
      r[c.key] = v === '' ? null : /^-?\d+(?:\.\d+)?$/.test(v) && String(Number(v)) === v ? Number(v) : v;
    });
    return r;
  });
  // (a column of numbers sorts as numbers, those written with a power of ten, 9.8E-11 or 1.5 × 10⁻⁵, too: kept as
  // typed, read by cellNumbers when sorted; outside review of #1304; and limits, <3 or ≤ −0.5)
  for (const c of columns) if (!c.shift && rows.every((r) => { const v = r[c.key]; return v === null || typeof v === 'number' || WHOLE_NUMBER.test(inFull(v.trim()).replace(LIMIT, '')); })) c.numeric = true;
  return { id, title, about: 'A table you imported, kept on this computer.', columns, rows, sources: [{ label: 'Imported by you' }], personal: true };
}

/**
 * A group's SMILES with its one attachment point (* or [*]) joined to `on` (by `on`'s first atom,
 * or its last when the point comes first): "*C(F)(F)F" on benzene is trifluoromethylbenzene.
 * Null when the SMILES has no attachment point or more than one.
 */
export function joinAttachment(smiles: string, on: string): string | null {
  const star = /\[\d*\*(?:[@H\d+-]*)(?::\d+)?\]|\*/g;
  const found = smiles.match(star) ?? [];
  if (found.length !== 1) return null;
  // `on`'s ring closures numbered out of the way of the group's own (%91 for 1)
  const ring = on.replace(/\[[^\]]*\]|%\d\d|\d/g, (t) => (/^\d$/.test(t) ? `%9${t}` : t));
  return smiles.replace(star, ring);
}

/**
 * How the user laid out a table's columns (dragged wider or narrower, moved): kept per table in the
 * settings file. `order` names the columns by key ({@link LINKS_COL} for Look up); `widths` are in
 * pixels. A column left out of either keeps its default.
 */
export interface KbLayout {
  order?: string[];
  widths?: Record<string, number>;
}

/** The Look up column's key in a layout (it has no column of its own). */
export const LINKS_COL = '@links';

/** Narrowest and widest a column can be dragged, in pixels. */
export const COL_MIN = 36, COL_MAX = 900;

/** The key a table's layout is kept under: a table in parts keeps one for each part. */
export function layoutId(t: KbTable, part?: string): string {
  return part ? `${t.id}:${part}` : t.id;
}

/**
 * The columns' keys in the order the user put them: the saved order first (keys no longer in the
 * table dropped), and a column the saved order doesn't know (added since) after the column it
 * follows by default.
 */
export function orderColumns(keys: string[], order?: string[]): string[] {
  if (!order?.length) return [...keys];
  const known = new Set(keys);
  const out = order.filter((k, i) => known.has(k) && order.indexOf(k) === i);
  keys.forEach((k, i) => {
    if (out.includes(k)) return;
    const before = keys.slice(0, i).reverse().find((p) => out.includes(p));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, k);
  });
  return out;
}

/** `keys` with `key` moved to index `to` (counted in the list before the move; clamped to the ends). */
export function moveColumn(keys: string[], key: string, to: number): string[] {
  const from = keys.indexOf(key);
  if (from < 0) return [...keys];
  const out = keys.filter((k) => k !== key);
  const at = Math.max(0, Math.min(out.length, to > from ? to - 1 : to));
  out.splice(at, 0, key);
  return out;
}

/** The saved layouts read back from the settings file, keeping only what makes sense. */
export function parseKbLayouts(raw: unknown): Record<string, KbLayout> {
  const out: Record<string, KbLayout> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const l = v as Record<string, unknown>;
    const got: KbLayout = {};
    if (Array.isArray(l.order)) { const o = l.order.filter((k): k is string => typeof k === 'string'); if (o.length) got.order = o; }
    if (l.widths && typeof l.widths === 'object' && !Array.isArray(l.widths)) {
      const w: Record<string, number> = {};
      for (const [k, n] of Object.entries(l.widths as Record<string, unknown>)) if (typeof n === 'number' && Number.isFinite(n)) w[k] = Math.round(Math.max(COL_MIN, Math.min(COL_MAX, n)));
      if (Object.keys(w).length) got.widths = w;
    }
    if (got.order || got.widths) out[id] = got;
  }
  return out;
}

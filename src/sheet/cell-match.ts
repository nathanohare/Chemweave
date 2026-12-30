// Which cells of a sheet hold the same thing, for Remove Duplicates, Advanced Filter's unique rows and
// Highlight Duplicate Values: text as Excel compares it, ignoring capitals, but molecules exactly.

import type { Sheet } from './workbook';
import type { Range } from './refs';
import { isError } from './values';
import { structurePrint } from './structure-print';
import { elementNumber } from '../chem/elements';
import { cxMatch } from '../chem/reaction-io';
import { isomerShown } from '../chem/left-out-stereo';

/**
 * Common words spelled with element symbols ("No" is nobelium, "OK" oxygen and potassium): read
 * as words, so "No" and "no" are still a repeat. Under an explicit chemistry heading, an
 * all-capitals formula made of separate element symbols (NO) keeps its own spelling.
 */
const WORDS = new Set(['no', 'in', 'as', 'be', 'he', 'at', 'am', 'i', 'on', 'of', 'if', 'is', 'so', 'us', 'ok', 'hi', 'ho', 'now', 'sun']);

/** The longest text Remove Duplicates and Advanced Filter read as a formula. */
const FORMULA_MAX = 256;

/** One piece of a chemical formula: element symbols, counts, (), [], isotope tags and an optional charge suffix. */
function formulaPart(part: string, allowLeadCount: boolean): boolean {
  let body = part.replace(/(?:\s+[1-9]\d*[+\-−]|\^?(?:[1-9]\d*)?[+\-−]|[\u00b9\u00b2\u00b3\u2074-\u2079][\u2070\u00b9\u00b2\u00b3\u2074-\u2079]*[⁺⁻+\-−]|[⁺⁻])$/, '');
  if (allowLeadCount) body = body.replace(/^\d+(?:\.\d+)?/, '');
  if (!/^[A-Z([]/.test(body)) return false;
  const stack: string[] = [];
  let hasAtom = false;
  for (const m of body.matchAll(/(\[\d+[A-Z][a-z]?\]|[A-Z][a-z]?)(\d*)|([([])|([)\]])(\d*)|(.)/g)) {
    if (m[6] !== undefined) return false;
    if (m[1] !== undefined) {
      const el = m[1].startsWith('[') ? m[1].replace(/^\[\d+|\]$/g, '') : m[1];
      if (elementNumber(el) === undefined) return false;
      if (m[2] === '' || Number(m[2]) > 0) hasAtom = true;
    } else if (m[3] !== undefined) {
      stack.push(m[3] === '(' ? ')' : ']');
    } else if (stack.pop() !== m[4]) {
      return false;
    }
  }
  return stack.length === 0 && hasAtom;
}

/** Does this read as a formula: element symbols, counts, brackets, ion charges and hydrate dots (CO, Co+, CoCl2·6H2O, [Co(NH3)6]3+, D2O)? */
function readsAsFormula(t: string): boolean {
  // (no formula is this long; longer text, such as a long run of spaces, is compared as text, without
  // the charge and hydrate patterns below taking time that grows with the square of its length)
  if (t.length > FORMULA_MAX || !/^[A-Z([]/.test(t) || WORDS.has(t.toLowerCase())) return false;
  const parts = t.split(/(?:\s*[·•]\s*|\.(?=\d*[A-Z([]))/);
  if (parts.some((p) => !p)) return false;
  return parts.every((p, i) => formulaPart(p, i > 0));
}

/**
 * SMILES atoms and the other pieces of a SMILES string: a bracket atom, the organic subset
 * (aliphatic and aromatic) and the open end *, bonds, branches, ring closures, the dot, and the > of a reaction.
 */
const SMILES_PIECE = /\[[^\][]+\]|Cl|Br|[BCNOPSFI*]|[bcnops]|[-=#$:~/\\.()<>]|%\d\d|\d/g;

/** Is the whole text made of SMILES pieces, with branches and ring closures that pair up? */
function smilesPieces(t: string): string[] | null {
  const pieces = t.match(SMILES_PIECE);
  if (!pieces || pieces.join('') !== t) return null;
  let depth = 0;
  const open = new Set<string>();
  for (const p of pieces) {
    if (p === '(') depth++;
    else if (p === ')' && --depth < 0) return null;
    else if (/^(?:\d|%\d\d)$/.test(p)) { if (open.has(p)) open.delete(p); else open.add(p); }
  }
  return depth === 0 && !open.size ? pieces : null;
}

/**
 * Does this text carry a sign only SMILES has: a bracket atom, a double, triple or stereo mark,
 * or a ring-closure digit right after an atom (c1ccccc1, C1CCCCC1, C=O, [Na+])?
 */
function smilesSignal(t: string): boolean {
  const pieces = smilesPieces(cxPlain(t) ?? t);
  if (!pieces) return false;
  return pieces.some((p, i) => p.startsWith('[') || p === '=' || p === '#' || p.includes('@')
    || (/^(?:\d|%\d\d)$/.test(p) && i > 0 && /^(?:\[|[A-Za-z])/.test(pieces[i - 1]) && /[A-Za-z\]]$/.test(pieces[i - 1])));
}

/** Not-available marks that say nothing about what a column holds. */
const PLACEHOLDERS = new Set(['n/a', 'na', 'none', '-', '--', '\u2014', '\u2013', '?', 'nd', 'n.d.', 'tbd']);

/** The SMILES of a CXSMILES (SMILES, a space, then |…|: ChemAxon CXSMILES), or null for other text. */
function cxPlain(t: string): string | null {
  const m = cxMatch(t);
  return m && !m[3] ? m[1] : null;
}

/**
 * Could this entry be a molecule if its column holds molecules: SMILES (CCO, c1ccccc1) or a
 * formula (CO, Co, CoCl2, Ca(OH)2)? Never a single letter, a word in capitals (BOOK), a common
 * word spelled with element symbols (No, OK), or an ID or address (Sample1, jd1-045, Lot3,
 * an email): those compare as Excel compares text.
 */
function moleculeLike(t: string): boolean {
  // a CXSMILES (a racemate's SMILES as a structure cell gives it: C[C@H](N)C(=O)O |&1:1|; ChemAxon
  // CXSMILES) is a molecule if its SMILES is, so c1ccc… |&1:4| isn't matched to C1CCC… |&1:4|
  const cx = cxPlain(t);
  if (cx !== null) return cx.length >= 2 && !!smilesPieces(cx);
  if (t.length < 2 || WORDS.has(t.toLowerCase())) return false;
  if (!/\s/.test(t) && smilesPieces(t)) return true;
  return readsAsFormula(t) && !/^[A-Z]{4,}$/.test(t);
}

/** Does a heading name a column of molecules? */
const CHEMICAL_HEADING = /smiles|structure|formula/i;

/** Which texts read as molecules, each read once however many cells hold it. */
function moleculeReader(): (t: string) => boolean {
  const known = new Map<string, boolean>();
  return (t) => {
    let is = known.get(t);
    if (is === undefined) known.set(t, (is = moleculeLike(t)));
    return is;
  };
}

/** Counts what a column holds: is there strong evidence that it is molecules (most entries read as molecules, and one is a drawing or has a sign only SMILES has)? */
class Column {
  private n = 0;
  private like = 0;
  private signal = false;
  constructor(private reads: (t: string) => boolean) {}
  drawing(): void { this.n++; this.like++; this.signal = true; }
  text(t: string): void {
    if (!t || PLACEHOLDERS.has(t.toLowerCase())) return;
    this.n++;
    if (this.reads(t)) { this.like++; if (!this.signal && smilesSignal(t)) this.signal = true; }
  }
  get chemical(): boolean { return this.signal && this.like * 2 > this.n; }
}

/** Is this one of the two-letter words (NO, IN) that a column headed as formulas means as a formula of two elements? */
const twoElements = (t: string): boolean => /^[A-Z]{2}$/.test(t) && WORDS.has(t.toLowerCase());
const elementsOf = (t: string): boolean => formulaPart(t, false) && formulaPart(t[0] + t[1].toLowerCase(), false);

/**
 * How the texts of one column of an array are told apart, for UNIQUE: molecules exactly where the column holds
 * molecules (benzene's c1ccccc1 isn't cyclohexane's C1CCCCC1), other text ignoring capitals, as Excel's does.
 */
export function textKey(texts: Iterable<string>): (t: string) => string {
  const reads = moleculeReader(), col = new Column(reads);
  for (const t of texts) col.text(t.trim());
  return col.chemical ? (t) => (reads(t.trim()) ? `=${t}` : `~${t.toLowerCase()}`) : (t) => `~${t.toLowerCase()}`;
}

/**
 * How cells are told apart in these columns: by what the cells show, ignoring capitals as Excel
 * does, except where there is strong evidence that capitals mean something (c is aromatic
 * carbon, C aliphatic; Co is cobalt, CO carbon monoxide). A drawn structure always matches only
 * itself exactly. Typed text does so only in a column of molecules (its heading names SMILES,
 * structures or formulas, or most of its entries read as SMILES or formulas and at least one
 * carries a sign only SMILES has) and only when the entry itself reads as a molecule; single
 * letters, words and IDs never do.
 */
export function cellKey(s: Sheet, cols: number[], head: number | null, first: number, last: number): (r: number, c: number) => string {
  const chemical = new Map<number, boolean>();
  const explicit = new Set<number>();
  const reads = moleculeReader();
  for (const c of cols) {
    if (head !== null && CHEMICAL_HEADING.test(s.shownText(head, c))) { chemical.set(c, true); explicit.add(c); continue; }
    const col = new Column(reads);
    for (let r = first; r <= last; r++) {
      if (s.cell(r, c)?.structure) col.drawing(); else col.text(s.shownText(r, c).trim());
    }
    chemical.set(c, col.chemical);
  }
  return keyOfCell(s, reads, (c) => !!chemical.get(c), (c) => explicit.has(c), (r, c) => s.shownText(r, c));
}

/**
 * The same for Highlight Duplicate Values, which looks for repeats among these cells of text whatever their columns, by the
 * text itself (a number format can hide it): one column of molecules makes them all read so, or CCO in one would not match
 * CCO in the next. A column's heading is the cell above the first of them, or that one (a rule on the whole column).
 */
export function textCellKey(s: Sheet, cells: readonly (readonly [number, number])[], /** The blocks they are of, which may start above them. */ over: readonly Range[] = []): (r: number, c: number) => string {
  const text = (r: number, c: number): string => { const v = s.value(r, c); return typeof v === 'string' ? v : s.shownText(r, c); };
  const reads = moleculeReader(), cols = new Map<number, { top: number; col: Column }>();
  let drawn = false;
  for (const [r, c] of cells) {
    let at = cols.get(c);
    if (!at) cols.set(c, (at = { top: r, col: new Column(reads) }));
    else if (r < at.top) at.top = r;
    if (s.cell(r, c)?.structure) { drawn = true; at.col.drawing(); } else at.col.text(text(r, c).trim());
  }
  const headed = (r: number, c: number) => r >= 0 && CHEMICAL_HEADING.test(text(r, c));
  // (the first text of a column, or what is above it or above the block: blank cells or numbers may come first)
  const explicit = [...cols].some(([c, { top }]) => headed(top, c) || headed(top - 1, c) || over.some((R) => c >= R.c1 && c <= R.c2 && headed(R.r1 - 1, c)));
  const chemical = explicit || drawn || [...cols.values()].some(({ col }) => col.chemical);
  return keyOfCell(s, reads, () => chemical, () => explicit, text);
}

/** The key of a cell, by whether its column holds molecules, and is headed so, and what it says. */
function keyOfCell(s: Sheet, reads: (t: string) => boolean, chemical: (c: number) => boolean, explicit: (c: number) => boolean, text: (r: number, c: number) => string): (r: number, c: number) => string {
  // a drawing with no molecule worked out (still calculating, which shows as …, an error, or no
  // SMILES: a diagram, or no chemistry engine) is matched by the drawing itself, never by what it
  // shows: two different drawings both showing … are not duplicates (review: Remove Duplicates
  // deleted them while they calculated)
  return (r, c) => {
    const v = s.value(r, c);
    // anything still being worked out (a drawing, =MW(…), a property column) matches nothing yet
    if (isError(v) && v.code === '#BUSY!') return `\u0002${r}:${c}`;
    const st = s.cell(r, c)?.structure;
    if (st && (typeof v !== 'string' || v === '')) return '#' + structurePrint(st.contents);
    // (a drawing whose number format hides it, ;;;, by the molecule it is)
    const t = text(r, c) || (st ? String(v) : ''), bare = t.trim();
    if (!st && !(chemical(c) && (explicit(c) && twoElements(bare) ? elementsOf(bare) : reads(bare)))) return '~' + t.toLowerCase();
    // (cisplatin and transplatin have one SMILES: their drawings tell them apart)
    const isomer = st ? isomerShown(s.wb.structureIsomer(st)) : '';
    return '=' + t + (isomer && `\n${isomer}`);
  };
}

/** How rows are told apart in these columns (cellKey), as text to compare. */
export function rowKey(s: Sheet, cols: number[], head: number | null, first: number, last: number): (r: number) => string {
  const one = cellKey(s, cols, head, first, last);
  return (r) => cols.map((c) => one(r, c)).join('\u0001');
}

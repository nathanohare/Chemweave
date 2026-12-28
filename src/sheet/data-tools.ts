// Excel's tools for cleaning and arranging data, on a sheet: Find and Replace, Go To Special,
// the Series window, Paste Special, Text to Columns, Remove Duplicates and Advanced Filter.
// Flash Fill has a file of its own (flash-fill.ts). Each change here is made inside the caller's
// Workbook.edit, so it is one step to undo.

import { raisedOnly } from './rich-text';
import type { Sheet, Cell, CellBlock, CellStyle } from './workbook';
import { sumRangesFrom, sumRangesIn, valueInput } from './workbook';
import { openShownGroups } from './outline';
import { Range, keyOf, rangeName, rowOf, colOf, inRange, rangesOverlap, MAX_ROWS, MAX_COLS } from './refs';
import { shiftFormula, transposeFormula, formulaRefs, mapRefs, parseFormula, type RefToken } from './formula';
import { dateKind } from './numfmt';
import { Value, isError, isPercent, percentEntry, readTyped, compareValues, sigFigs15, CellError } from './values';
import { serialParts, dateSerial, daysInMonth } from './dates';
import { copyNote } from './notes';
import { structurePrint } from './structure-doc';
import { fillOnSpill, type SpillHit } from './spill-guard';
import { elementNumber } from '../chem/elements';
import { cxMatch } from '../chem/reaction-io';
import { criteriaNumber, wildcardFinder, wildcardSource } from './fn-criteria';
import { blockExtras, pasteExtras } from './paste-extras';
import { pushAll } from '../io/min-max';
import { calculatedAt, calculatedIn, cellHoldsContent } from './cell-holds';
import { plainScripts } from '../text/plain-scripts';

// ---------------------------------------------------------------- areas

/** Cells (by key) as few blocks as is quick to find: runs along each row, joined down when they line up. */
export function cellsToAreas(keys: number[]): Range[] {
  const sorted = [...new Set(keys)].sort((a, b) => a - b);
  const runs: Range[] = [];
  for (const k of sorted) {
    const r = rowOf(k), c = colOf(k);
    const last = runs[runs.length - 1];
    if (last && last.r1 === r && last.c2 === c - 1) last.c2 = c;
    else runs.push({ r1: r, c1: c, r2: r, c2: c });
  }
  // a run under one of the same width in the row above joins it
  const open = new Map<string, Range>();
  const out: Range[] = [];
  for (const run of runs) {
    const id = `${run.c1}:${run.c2}`;
    const above = open.get(id);
    if (above && above.r2 === run.r1 - 1) { above.r2 = run.r1; continue; }
    open.set(id, run);
    out.push(run);
  }
  return out;
}

/**
 * The blocks to select for cells found on a sheet: a cell in a merged block is a block of its own, since a
 * larger block touching a merged one grows to take all of it (Copy), and cells nobody found with it.
 */
export function foundAreas(s: Sheet, keys: number[]): Range[] {
  if (!s.merges.length) return cellsToAreas(keys);
  const merged = new Set<number>();
  const all = new Set(keys);
  for (const k of all) if (s.mergeAt(rowOf(k), colOf(k))) merged.add(k);
  if (!merged.size) return cellsToAreas(keys);
  const out = cellsToAreas([...all].filter((k) => !merged.has(k)));
  for (const k of merged) out.push({ r1: rowOf(k), c1: colOf(k), r2: rowOf(k), c2: colOf(k) });
  return out.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1);
}

/** Runs along rows (each a row, or rows alike one under another), in order from the top: those over the same columns that touch joined. */
function joinRuns(runs: Range[]): Range[] {
  const open = new Map<string, Range>(), out: Range[] = [];
  for (const run of runs) {
    const id = `${run.c1}:${run.c2}`, above = open.get(id);
    if (above && above.r2 === run.r1 - 1) { above.r2 = run.r2; continue; }
    open.set(id, run);
    out.push(run);
  }
  return out;
}

/** The places from lo to hi that `taken` leaves, as runs. */
function gaps(lo: number, hi: number, taken: Iterable<number>): [number, number][] {
  const out: [number, number][] = [];
  let from = lo;
  for (const c of [...new Set(taken)].sort((a, b) => a - b)) {
    if (c < lo || c > hi) continue;
    if (c > from) out.push([from, c - 1]);
    from = c + 1;
  }
  if (from <= hi) out.push([from, hi]);
  return out;
}

/** More cells than this are not gone through one by one: a sheet with one cell far out has thousands of millions. */
const WALKED = 200_000;
const cellsOf = (R: Range): number => (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);

/** The cells of a large block that `filled` doesn't hold, as blocks: the filled ones row by row, and the rows with none whole. Merged cells are blocks of their own, by their first cell. */
function emptyAreas(s: Sheet, R: Range, filled: (r: number, c: number) => boolean): Range[] {
  const rows = new Map<number, number[]>();
  const take = (r: number, c: number) => { const row = rows.get(r); if (row) row.push(c); else rows.set(r, [c]); };
  for (const k of new Set([...s.cells.keys(), ...s.values.keys()])) { const r = rowOf(k), c = colOf(k); if (inRange(R, r, c) && filled(r, c)) take(r, c); }
  const runs: Range[] = [];
  for (const [a, b] of gaps(R.r1, R.r2, rows.keys())) runs.push({ ...R, r1: a, r2: b });
  for (const [r, cols] of rows) for (const [c1, c2] of gaps(R.c1, R.c2, cols)) runs.push({ r1: r, c1, r2: r, c2 });
  return apartFromMerges(s, joinRuns(runs.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1)));
}

/**
 * Blocks found (none over another) with the merged cells cut out of them, and each merged cell whose first cell was in one as a
 * block of its own. Each block meets only the merged cells on its rows, from the top: what is left above one is done with.
 */
function apartFromMerges(s: Sheet, areas: Range[]): Range[] {
  const merges = [...s.merges].sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1);
  if (!merges.length) return areas.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1);
  // (the lowest row of each merged cell and those before it, to skip the ones that all end above a block)
  let low = -1;
  const ends = merges.map((m) => (low = Math.max(low, m.r2)));
  const left: Range[] = [], firsts: Range[] = [];
  for (const area of areas) {
    let lo = 0, hi = merges.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] < area.r1) lo = mid + 1; else hi = mid; } // bounded: halves
    let open = [area];
    for (let i = lo; i < merges.length && merges[i].r1 <= area.r2; i++) {
      const m = merges[i];
      if (!rangesOverlap(area, m)) continue;
      if (inRange(area, m.r1, m.c1)) firsts.push({ r1: m.r1, c1: m.c1, r2: m.r1, c2: m.c1 });
      const next: Range[] = [];
      for (const a of open) {
        if (a.r2 < m.r1) left.push(a);
        else for (const piece of cut(a, m)) next.push(piece);
      }
      open = next;
    }
    for (const a of open) left.push(a);
  }
  const inOrder = (a: Range, b: Range) => a.r1 - b.r1 || a.c1 - b.c1;
  return [...joinRuns(left.sort(inOrder)), ...firsts].sort(inOrder);
}

/** Every cell of some blocks, in reading order, without repeats. */
export function* areaCells(areas: Range[]): Generator<{ r: number; c: number }> {
  const seen = new Set<number>();
  for (const a of areas) {
    for (let r = a.r1; r <= a.r2; r++) {
      for (let c = a.c1; c <= a.c2; c++) {
        const k = keyOf(r, c);
        if (seen.has(k)) continue;
        seen.add(k);
        yield { r, c };
      }
    }
  }
}

const isSingle = (R: Range) => R.r1 === R.r2 && R.c1 === R.c2;

/** Where a search or Go To Special looks: the selection, or the sheet's used cells when one cell is selected. */
export function searchArea(s: Sheet, sel: Range): Range | null {
  if (!isSingle(sel)) return s.clip(sel);
  const last = Math.max(s.lastRow, s.lastDataRow);
  return last < 0 ? null : { r1: 0, c1: 0, r2: last, c2: Math.max(0, s.lastCol) };
}

// ---------------------------------------------------------------- find and replace

export interface FindOptions {
  text: string;
  matchCase?: boolean;
  /** Match entire cell contents. */
  whole?: boolean;
  /** Formulas: what was typed (a formula's text); values: what the cell shows; notes: the text of notes and comments. */
  lookIn?: 'formulas' | 'values' | 'notes';
  /** Search down each column in turn, rather than along each row. */
  byColumns?: boolean;
  /** Subscript and superscript digits and signs match plain ones (m2 finds m²). For finding only: Replace changes just what was typed. */
  scripts?: boolean;
}

/**
 * The words looked for as a pattern, with Excel's wildcards: ? any one character, * any run of
 * them, and ~ before either (or before ~) for the character itself.
 */
export function findPattern(o: FindOptions, global = false): RegExp {
  // Replace takes * greedily, so it replaces the rest of the run as Excel does ("Pd*" on Pd(OAc)2 is the whole text)
  return new RegExp(wildcardSource(o.text, !!o.whole, global), `${o.matchCase ? '' : 'i'}${global ? 'g' : ''}u`);
}

/** The words looked for, made ready once for many texts (Find All, Replace All). */
export interface FindMatcher {
  /** The words are in the text (anywhere in it, or the whole of it with Match Entire Cell Contents). */
  test(text: string): boolean;
  /** The text with the words replaced (all of them, or the whole text with Match Entire Cell Contents). */
  replace(text: string, by: string): string;
}

const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉₊₋−\u2010\u2011', PLAIN_FOR = '0123456789+----';
/**
 * A cell's text, or the words looked for, with subscript digits and signs as plain ones, so H2O
 * finds H₂O and H₂O finds H2O, as the app's other searches do (text/plain-scripts.ts, charPattern;
 * a minus sign, the Unicode hyphen and a non-breaking hyphen count as a hyphen there too). A superscript stays itself: a search for 2 must not
 * find m². Each character stays one character, so a place in the result is the same place in the text.
 */
const plainSubscripts = (text: string): string => text.replace(/[₀-₉₊₋−\u2010\u2011]/g, (c) => PLAIN_FOR[SUBSCRIPTS.indexOf(c)]);

/** The words looked for as a FindMatcher, its patterns built once. `asIs`: subscripts are told from plain characters (they were folded already). */
export function findMatcher(asked: FindOptions, asIs = false): FindMatcher {
  if (asked.scripts) {
    const plain = findMatcher({ ...asked, text: plainScripts(asked.text), scripts: false }, true), exact = findMatcher({ ...asked, scripts: false });
    // (a superscript looked for is found as itself or plain, never as the subscript, and the other way round, as in
    // Document's Find: O²⁻ is not O₂⁻)
    const up = /[⁰¹²³⁴-⁹⁺⁻]/.test(asked.text), down = /[₀-₉₊₋]/.test(asked.text);
    const other = up && !down ? /[₀-₉₊₋]/ : down && !up ? /[⁰¹²³⁴-⁹⁺⁻]/ : null;
    const fold = (text: string) => (other?.test(text) ? [...text].map((c) => (other.test(c) ? c : plainScripts(c))).join('') : plainScripts(text));
    return { test: (text) => plain.test(fold(text)), replace: exact.replace };
  }
  const fold = asIs ? (text: string) => text : plainSubscripts;
  const o = { ...asked, text: fold(asked.text) };
  if (o.whole) {
    const re = findPattern(o);
    const test = (text: string) => re.test(fold(text));
    return { test, replace: (text, by) => (test(text) ? by : text) };
  }
  // anywhere: without trying every starting place in a long text (see wildcardFinder). Each *
  // takes as much as it can, as Replace wants; whether there is a match doesn't depend on that.
  const f = wildcardFinder(o.text, { matchCase: o.matchCase, unicode: true, greedy: true });
  let all: RegExp | null = null;
  return {
    test: (text) => f.find(fold(text)) !== null,
    replace: (text, by) => {
      const plain = fold(text);
      // with a *, the first match runs to the last place the piece after the last * occurs (or to
      // the end), so there is no second one: it is found once, without the regex engine trying
      // every later starting place, which takes time about the square of a long text's length
      if (f.stars) {
        const hit = f.find(plain);
        // an empty match (a lone * on an empty text aside) is not a hit
        return !hit || (hit.end === hit.index && text !== '') ? text : text.slice(0, hit.index) + by + text.slice(hit.end);
      }
      // the replacement is taken as it is ($ has no special meaning); an empty match is not a hit
      all ??= findPattern(o, true);
      // (found in the plain text and replaced in the cell's own, so subscripts outside a match stay)
      let out = '', from = 0;
      for (const m of plain.matchAll(all)) {
        if (m[0] === '' && text !== '') continue;
        out += text.slice(from, m.index) + by;
        from = m.index + m[0].length;
      }
      return out + text.slice(from);
    },
  };
}

/** The text a cell is searched in, by Look In. */
export function searchedText(s: Sheet, r: number, c: number, lookIn: FindOptions['lookIn'] = 'formulas'): string | null {
  if (lookIn === 'notes') {
    const n = s.noteAt(r, c);
    if (!n) return null;
    return [n.text, ...(n.replies ?? []).map((x) => x.text)].join('\n');
  }
  const cell = s.cell(r, c);
  const input = s.editInput(r, c);
  const v = s.values.get(keyOf(r, c));
  if (!input && !cell?.structure && (v === undefined || v === null)) return null;
  if (lookIn === 'formulas' && input) return typedPart(input);
  return s.shownText(r, c);
}

/** What was typed in a cell without the ' that only marks it as text (00123 in a cell formatted as Text is kept as '00123). */
const typedPart = (input: string): string => (input.startsWith("'") ? input.slice(1) : input);

/** Whether a cell is in any of these ranges. Many small ones (Select All Found makes one of each cell) are looked up by row or column, not one after another. */
function insideAny(areas: readonly Range[]): (r: number, c: number) => boolean {
  const MOST = 50, rows = new Map<number, Range[]>(), cols = new Map<number, Range[]>(), rest: Range[] = [];
  const add = (m: Map<number, Range[]>, k: number, R: Range) => { const l = m.get(k); if (l) l.push(R); else m.set(k, [R]); };
  for (const R of areas) {
    if (R.r2 - R.r1 < MOST) for (let r = R.r1; r <= R.r2; r++) add(rows, r, R);
    else if (R.c2 - R.c1 < MOST) for (let c = R.c1; c <= R.c2; c++) add(cols, c, R);
    else rest.push(R);
  }
  return (r, c) => [rows.get(r), cols.get(c), rest].some((l) => l?.some((R) => inRange(R, r, c)));
}

/** The cells that hold the words looked for, in the order Find Next visits them. */
export function findCells(s: Sheet, o: FindOptions, within: Range | readonly Range[] | null = null): { r: number; c: number }[] {
  if (!o.text) return [];
  const test = findMatcher(o).test;
  const keys = new Set<number>(o.lookIn === 'notes' ? s.notes.keys() : [...s.cells.keys(), ...s.values.keys()]);
  // property columns' cells that are worked out are in values; a filter or chart doesn't matter here
  const hits: { r: number; c: number }[] = [], areas: readonly Range[] | null = within && ('r1' in within ? [within] : within);
  const inAreas = areas && insideAny(areas);
  for (const k of keys) {
    const r = rowOf(k), c = colOf(k);
    if (inAreas && !inAreas(r, c)) continue;
    const m = s.mergeAt(r, c);
    if (m && (m.r1 !== r || m.c1 !== c)) continue;
    const text = searchedText(s, r, c, o.lookIn);
    if (text !== null && test(text)) hits.push({ r, c });
  }
  return hits.sort(o.byColumns ? (a, b) => a.c - b.c || a.r - b.r : (a, b) => a.r - b.r || a.c - b.c);
}

/** Text with the words looked for replaced (all of them, or the whole text with Match Entire Cell Contents). */
export function replaceIn(text: string, o: FindOptions, by: string): string {
  return findMatcher(o).replace(text, by);
}

/** A number with nothing round it: 90, 1,200, .5, 1e-2 (not 5 equiv, $5 or 5%). */
const PLAIN_NUMBER = /^[-+\u2212]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;

/**
 * Replace in one cell: what was typed (a formula's text, or a constant) changes, as Excel's
 * Replace does. Structures and cells worked out by a property column are left alone. True when
 * the cell changed.
 */
export function replaceCell(s: Sheet, r: number, c: number, o: FindOptions, by: string, m: FindMatcher = findMatcher(o)): boolean {
  const cell = s.cell(r, c);
  if (!cell?.input || cell.structure) return false;
  // (text marked with a leading ' is matched without it, and stays text)
  const was = s.editInput(r, c)!, typed = typedPart(was);
  if (!m.test(typed)) return false;
  let next = m.replace(typed, by);
  // (a percentage stays one without its %: 95% with 95% replaced by 90 is 90%, and with the % taken out still 95%, not 9500%)
  // (text marked with a ' is no percentage; 1,200 is read without its commas, and a date or 1e-2 goes in as it is)
  if (typed === was && /[\d.]\s*%$/.test(typed) && typeof readTyped(next).value === 'number' && isPercent(s.styleAt(r, c)?.numFmt, readTyped(next).value as number)) {
    const pct = `${next.trim().replace(/,/g, '')}%`;
    if (typeof readTyped(pct).value === 'number') next = pct;
  }
  // (and with only its number replaced, by one written with commas or as 1e-2, it is that number of percent: 1200%, 0.01%)
  else if (typed === was && /[\d.]\s*%$/.test(typed) && /%\s*$/.test(next) && typeof readTyped(next).value !== 'number') {
    const number = next.replace(/%\s*$/, '').trim(), { value, format } = readTyped(number);
    // (one that is a percentage itself, 5% in 95%, is no number of percent: 5%% is text, as in Excel; nor is one with a unit: 5 equiv% and -78 °C% are text)
    if (typeof value === 'number' && Number.isFinite(value) && PLAIN_NUMBER.test(number) && !dateKind(format)) next = /e/i.test(String(value)) ? String(+(value / 100).toPrecision(15)) : `${value}%`;
  }
  // (a 0 shown with no % sign, 0.0%;0.0%;General, is found as 0: what takes its place is typed there, 5 being 5%)
  else if (typed === was && Number(typed) === 0 && Number(cell.input) === 0) next = percentEntry(next, s.styleAt(r, c)?.numFmt);
  if (next === typed) return false;
  s.setInput(r, c, next && typed !== was ? `'${next}` : next);
  return true;
}

// ---------------------------------------------------------------- go to special

export type ValueTypes = { numbers?: boolean; text?: boolean; logicals?: boolean; errors?: boolean };

export type SpecialKind =
  | 'notes' | 'constants' | 'formulas' | 'blanks' | 'region' | 'lastcell' | 'visible'
  | 'rowdiff' | 'coldiff' | 'precedents' | 'dependents' | 'condformats' | 'validation' | 'structures';

export interface SpecialOptions {
  kind: SpecialKind;
  /** Constants and formulas: which kinds of value. */
  types?: ValueTypes;
  /** Precedents and dependents: every level, not only the cells named directly. */
  allLevels?: boolean;
  /** Conditional formats and data validation: only cells with the same rules as the active cell. */
  same?: boolean;
}

const ofType = (v: Value | undefined, t: ValueTypes): boolean =>
  v instanceof CellError ? !!t.errors : typeof v === 'number' ? !!t.numbers : typeof v === 'boolean' ? !!t.logicals : typeof v === 'string' ? !!t.text : false;

/** The block a reference covers on a sheet (whole columns reach down to the last row in use). */
function refRange(ref: RefToken, s: Sheet): Range {
  if (ref.kind === 'cols') return { r1: 0, c1: Math.min(ref.a.col, ref.b!.col), r2: Math.max(0, s.lastRow, s.lastDataRow), c2: Math.max(ref.a.col, ref.b!.col) };
  const b = ref.b ?? ref.a;
  return { r1: Math.min(ref.a.row, b.row), c1: Math.min(ref.a.col, b.col), r2: Math.max(ref.a.row, b.row), c2: Math.max(ref.a.col, b.col) };
}

/** The references of a cell's formula that point at this sheet (its own sheet, or named by it). */
function sameSheetRefs(s: Sheet, r: number, c: number): Range[] {
  const f = s.formulas.get(keyOf(r, c)) ?? s.effectiveInput(r, c);
  if (!f?.startsWith('=')) return [];
  // (with the cells its names stand for, and those SUMIF(A1:A10,">0",B1) adds: B1:B10, or from any that INDEX or IF can pick)
  const refs = [...s.wb.refsAt(f, s, r, c)];
  if (/\b(?:SUMIF|AVERAGEIF)\s*\(/i.test(f)) try { sumRangesIn(parseFormula(f.slice(1)), () => undefined, (criteria, sum) => pushAll(refs, sumRangesFrom(criteria, sum) ?? [])); } catch { /* not a formula that can be read */ }
  return refs.filter((x) => !x.broken && (!x.sheet || x.sheet.toLowerCase() === s.name.toLowerCase())).map((x) => refRange(x, s));
}

/** The runs of rows (or columns) from lo to hi that show, between the hidden ones. */
function shownRuns(lo: number, hi: number, hidden: Map<number, unknown>): [number, number][] {
  const out: [number, number][] = [];
  let from = lo;
  for (const i of [...hidden.keys()].filter((x) => x >= lo && x <= hi).sort((a, b) => a - b)) {
    if (i > from) out.push([from, i - 1]);
    from = i + 1;
  }
  if (from <= hi) out.push([from, hi]);
  return out;
}

/**
 * Go To Special: the cells of a kind, as blocks. It looks within the selection, or the whole
 * sheet when one cell is selected. Null when there are none.
 */
export function goToSpecial(s: Sheet, sel: Range, active: { r: number; c: number }, o: SpecialOptions): Range[] | null {
  const area = searchArea(s, sel);
  const keys: number[] = [];
  const each = (fn: (r: number, c: number) => boolean) => {
    if (!area) return;
    // only the cells in use, unless the area is small enough to walk
    const span = (area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1);
    if (span <= WALKED) {
      for (let r = area.r1; r <= area.r2; r++) for (let c = area.c1; c <= area.c2; c++) if (fn(r, c)) keys.push(keyOf(r, c));
    } else {
      for (const k of new Set([...s.cells.keys(), ...s.values.keys()])) if (inRange(area, rowOf(k), colOf(k)) && fn(rowOf(k), colOf(k))) keys.push(k);
    }
  };
  const types = o.types ?? { numbers: true, text: true, logicals: true, errors: true };
  switch (o.kind) {
    case 'notes':
      // every note when one cell is selected; otherwise the notes inside the selection itself
      // (a note can sit on an empty cell past the last one in use)
      for (const k of s.notes.keys()) if (isSingle(sel) || inRange(sel, rowOf(k), colOf(k))) keys.push(k);
      break;
    case 'constants':
      each((r, c) => { const cell = s.cell(r, c); return !!cell?.input && !cell.input.startsWith('=') && !s.defAt(r, c) && ofType(s.values.get(keyOf(r, c)), types); });
      break;
    case 'formulas':
      each((r, c) => s.formulas.has(keyOf(r, c)) && ofType(s.values.get(keyOf(r, c)), types));
      break;
    case 'structures':
      each((r, c) => !!s.cell(r, c)?.structure);
      break;
    case 'blanks': {
      // as Excel: empty cells up to the last cell in use (not the endless rows below)
      const R = isSingle(sel) ? area : s.clip(sel);
      // (a picture placed in a cell, or a link on one, is something in it)
      const filled = (r: number, c: number): boolean => {
        const v = s.values.get(keyOf(r, c)), cell = s.cell(r, c);
        return !(v === undefined || v === null || v === '') || !!(cell?.structure || cell?.input || cell?.rich || cell?.link || cell?.compound);
      };
      if (R && cellsOf(R) > WALKED) { const found = emptyAreas(s, R, filled); return found.length ? found : null; }
      if (R) for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) {
        const m = s.mergeAt(r, c);
        if (m && (m.r1 !== r || m.c1 !== c)) continue;
        if (!filled(r, c)) keys.push(keyOf(r, c));
      }
      break;
    }
    case 'region':
      return [s.currentRegion(active.r, active.c)];
    case 'lastcell': {
      const r = Math.max(s.lastRow, s.lastDataRow), c = s.lastCol;
      return r < 0 || c < 0 ? null : [{ r1: r, c1: c, r2: r, c2: c }];
    }
    case 'visible': {
      const R = isSingle(sel) ? area : sel;
      if (!R) return null;
      const out: Range[] = [];
      // runs of shown rows, each split at hidden columns
      const colRuns = shownRuns(R.c1, R.c2, s.hiddenCols);
      for (const [r1, r2] of shownRuns(R.r1, R.r2, s.hiddenRows)) for (const [c1, c2] of colRuns) out.push({ r1, c1, r2, c2 });
      return out.length ? out : null;
    }
    case 'rowdiff': case 'coldiff': {
      // each row (column) compared with the cell in the active cell's column (row)
      // (a block past the cells in use, on a blank sheet everything selected say, has nothing to
      // compare: no cells found, as Excel says, rather than a walk over every cell of the sheet)
      const R = s.clip(sel) ?? (isSingle(sel) ? sel : null);
      if (!R) return null;
      const byRow = o.kind === 'rowdiff';
      const comparison = (r: number, c: number) => (byRow ? [r, active.c] : [active.r, c]);
      const look = (r: number, c: number): string => {
        const v = s.values.get(keyOf(r, c));
        return s.cell(r, c)?.structure ? 's' + String(v) : 'v' + (v === undefined || v === null ? '' : typeof v === 'string' ? v.toLowerCase() : String(v));
      };
      const broken = (f: string) => formulaRefs(f).filter((x) => x.broken).length;
      // formulas compare by what they work out relative to their cell (=A2*2 and =A3*2 are alike):
      // each is moved to the comparison cell, where it must read as that cell's own formula (moving
      // both to A1 would turn every reference left of or above them into #REF!)
      const differs = (r: number, c: number, cr: number, cc: number): boolean => {
        const a = s.effectiveInput(r, c), b = s.effectiveInput(cr, cc);
        const af = !!a?.startsWith('='), bf = !!b?.startsWith('=');
        if (!af && !bf) return look(r, c) !== look(cr, cc);
        if (!af || !bf) return true;
        const moved = shiftFormula(a!, cr - r, cc - c);
        if (broken(moved) !== broken(a!)) return true;
        return moved !== mapRefs(b!, (x) => x);
      };
      const test = (r: number, c: number): boolean => { const [cr, cc] = comparison(r, c); return (r !== cr || c !== cc) && differs(r, c, cr, cc); };
      if (cellsOf(R) > WALKED) {
        // (only the cells that hold something, line by line; the empty ones of a line all differ from what the active cell's line has there, or none do)
        const lines = new Map<number, number[]>();
        const has = (r: number, c: number) => !!s.effectiveInput(r, c) || look(r, c) !== 'v';
        for (const k of new Set([...s.cells.keys(), ...s.values.keys()])) {
          const r = rowOf(k), c = colOf(k), [line, at] = byRow ? [r, c] : [c, r];
          if (line < (byRow ? R.r1 : R.c1) || line > (byRow ? R.r2 : R.c2) || !has(r, c)) continue;
          const l = lines.get(line);
          if (l) l.push(at); else lines.set(line, [at]);
        }
        const [lo, hi] = byRow ? [R.c1, R.c2] : [R.r1, R.r2], base = byRow ? active.c : active.r;
        const cell = (line: number, at: number): [number, number] => (byRow ? [line, at] : [at, line]);
        // (as `differs` has it for a cell with nothing: a lone ' shows nothing either)
        const shows = (r: number, c: number) => !!s.effectiveInput(r, c)?.startsWith('=') || look(r, c) !== 'v';
        const runs: Range[] = [];
        for (const line of [...lines.keys()].sort((a, b) => a - b)) {
          const held = lines.get(line)!.filter((at) => at >= lo && at <= hi);
          const spans = shows(...cell(line, base)) ? gaps(lo, hi, [base, ...held.filter((at) => !test(...cell(line, at)))])
            : held.filter((at) => test(...cell(line, at))).map((at) => [at, at] as [number, number]);
          for (const [a, b] of spans) runs.push({ r1: line, c1: a, r2: line, c2: b });
        }
        const found = apartFromMerges(s, joinRuns(runs).map((x) => (byRow ? x : { r1: x.c1, c1: x.r1, r2: x.c2, c2: x.r2 })));
        return found.length ? found : null;
      }
      for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) if (test(r, c)) keys.push(keyOf(r, c));
      break;
    }
    case 'precedents': {
      // every block a formula reads is selected whole (=SUM(A1:A25000) selects all of A1:A25000);
      // for every level, the formulas inside those blocks are followed in turn
      // (a block past the cells in use has no formulas to follow)
      const R = s.clip(sel) ?? (isSingle(sel) ? sel : null);
      if (!R) return null;
      const blocks: Range[] = [];
      const named = new Set<string>();
      const visited = new Set<number>();
      let frontier: number[] = [];
      for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) frontier.push(keyOf(r, c));
      while (frontier.length) {
        const next: number[] = [];
        for (const k of frontier) {
          if (visited.has(k)) continue;
          visited.add(k);
          for (const ref of sameSheetRefs(s, rowOf(k), colOf(k))) {
            const clip = s.clip(ref) ?? ref;
            const id = `${clip.r1}:${clip.c1}:${clip.r2}:${clip.c2}`;
            if (named.has(id)) continue;
            named.add(id);
            blocks.push(clip);
            if (!o.allLevels) continue;
            // the cells in it that could hold a formula of their own
            if ((clip.r2 - clip.r1 + 1) * (clip.c2 - clip.c1 + 1) <= 200000) {
              for (let r = clip.r1; r <= clip.r2; r++) for (let c = clip.c1; c <= clip.c2; c++) next.push(keyOf(r, c));
            } else {
              for (const kk of new Set([...s.formulas.keys(), ...s.cells.keys()])) if (inRange(clip, rowOf(kk), colOf(kk))) next.push(kk);
            }
          }
        }
        frontier = next;
      }
      const apart = blocksApart(blocks);
      return apart.length ? apart : null;
    }
    case 'dependents': {
      // formulas on this sheet that read the selected cells (and, for every level, those reading them)
      // (a reference to a few cells is looked up by cell, so a chain of running totals is followed
      // one formula at a time rather than by reading every formula again at each level)
      const SMALL = 64;
      const byCell = new Map<number, number[]>();
      const wide: { k: number; refs: Range[] }[] = [];
      const all: { k: number; refs: Range[] }[] = [];
      for (const k of s.formulas.keys()) {
        const refs = sameSheetRefs(s, rowOf(k), colOf(k));
        all.push({ k, refs });
        const big = refs.filter((x) => (x.r2 - x.r1 + 1) * (x.c2 - x.c1 + 1) > SMALL);
        if (big.length) wide.push({ k, refs: big });
        for (const x of refs) {
          if ((x.r2 - x.r1 + 1) * (x.c2 - x.c1 + 1) > SMALL) continue;
          for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) {
            const at = keyOf(r, c);
            const list = byCell.get(at);
            if (list) list.push(k); else byCell.set(at, [k]);
          }
        }
      }
      // (the selection itself: a formula may read empty cells past the ones in use)
      const R = sel;
      const overlaps = (x: Range, t: Range) => x.r1 <= t.r2 && t.r1 <= x.r2 && x.c1 <= t.c2 && t.c1 <= x.c2;
      const seen = new Set<number>();
      // the first level: every formula reading the selection
      let found: number[] = [];
      for (const f of all) if (f.refs.some((x) => overlaps(x, R))) { seen.add(f.k); found.push(f.k); }
      while (o.allLevels && found.length) {
        const next: number[] = [];
        const add = (k: number) => { if (!seen.has(k)) { seen.add(k); next.push(k); } };
        for (const t of found) for (const k of byCell.get(t) ?? []) add(k);
        if (wide.length) {
          const cells = found.map((k) => ({ r1: rowOf(k), c1: colOf(k), r2: rowOf(k), c2: colOf(k) }));
          for (const f of wide) if (!seen.has(f.k) && f.refs.some((x) => cells.some((t) => overlaps(x, t)))) add(f.k);
        }
        found = next;
      }
      for (const k of seen) keys.push(k);
      break;
    }
    case 'condformats': case 'validation': {
      const ranges: Range[] = [];
      if (o.kind === 'condformats') {
        const here = s.condFormats.filter((cf) => cf.ranges.some((x) => inRange(x, active.r, active.c)));
        for (const cf of s.condFormats) if (!o.same || here.includes(cf)) pushAll(ranges, cf.ranges);
        if (o.same && !here.length) return null;
      } else {
        const here = s.validationAt(active.r, active.c);
        if (o.same && !here) return null;
        for (const v of s.validations) if (!o.same || v === here) pushAll(ranges, v.ranges);
      }
      return ranges.length ? ranges.map((x) => ({ ...x })) : null;
    }
  }
  if (!keys.length) return null;
  return foundAreas(s, keys);
}

/**
 * Overlapping blocks (=SUM(A1:A10)+A5) as blocks that don't overlap, so no cell counts twice.
 * Blocks that line up are joined first and small ones taken cell by cell, so the thousands of
 * references of a formula filled down a long column don't each have to be cut against the others.
 */
function blocksApart(blocks: Range[]): Range[] {
  // blocks over the same columns that touch or overlap, joined down; then those over the same rows, joined across
  const joined = joinLined(joinLined(blocks, 'r1', 'r2', 'c1', 'c2'), 'c1', 'c2', 'r1', 'r2');
  const SMALL = 64;
  const size = (b: Range) => (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1);
  const large: Range[] = [];
  for (const b of joined) {
    if (size(b) <= SMALL) continue;
    let pieces = [b];
    for (const o of large) pieces = pieces.flatMap((p) => cut(p, o));
    pushAll(large, pieces);
  }
  const cells: number[] = [];
  for (const b of joined) {
    if (size(b) > SMALL) continue;
    const near = large.filter((o) => rangesOverlap(o, b));
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) if (!near.some((o) => inRange(o, r, c))) cells.push(keyOf(r, c));
  }
  return [...large, ...cellsToAreas(cells)].sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1);
}

/** Blocks with the same `lo` and `hi` sides (c1 and c2, say) that touch or overlap along the other axis (`from` to `to`), joined into one. */
function joinLined(blocks: Range[], from: 'r1' | 'c1', to: 'r2' | 'c2', lo: 'r1' | 'c1', hi: 'r2' | 'c2'): Range[] {
  const out: Range[] = [];
  let last: Range | undefined;
  for (const b of [...blocks].sort((x, y) => x[lo] - y[lo] || x[hi] - y[hi] || x[from] - y[from])) {
    if (last && last[lo] === b[lo] && last[hi] === b[hi] && b[from] <= last[to] + 1) last[to] = Math.max(last[to], b[to]);
    else out.push((last = { ...b }));
  }
  return out;
}

// ---------------------------------------------------------------- the Series window

/** 9999-12-31, the last date there is. */
const LAST_DATE = 2958465;

export interface SeriesOptions {
  /** Series in rows (along each row) or columns (down each column). */
  by: 'rows' | 'cols';
  type: 'linear' | 'growth' | 'date' | 'auto';
  /** Dates: the step is in days, weekdays, months or years. */
  unit?: 'day' | 'weekday' | 'month' | 'year';
  step: number;
  /** The series stops before passing this value. */
  stop?: number;
  /** Trend: a best-fit line (or growth curve) through the values already there, as Excel's Trend box. */
  trend?: boolean;
}

/** A date number moved on by some days, weekdays, months or years (the time of day kept). */
export function addDate(serial: number, n: number, unit: SeriesOptions['unit'] = 'day'): number {
  const whole = Math.floor(serial), time = serial - whole;
  const { y, m, d: day } = serialParts(whole);
  if (unit === 'month' || unit === 'year') {
    const months = (m - 1) + (unit === 'year' ? n * 12 : n);
    const ty = y + Math.floor(months / 12), tm = ((months % 12) + 12) % 12 + 1;
    // the 31st becomes the last day of a shorter month, as Excel's EDATE
    return (dateSerial(ty, tm, Math.min(day, daysInMonth(ty, tm))) ?? whole) + time;
  }
  if (unit === 'weekday') {
    // counted in whole weeks, not day by day (a long series asks for every item from the start):
    // a weekend start moves as if from the Friday before when going on, the Monday after going back
    const steps = Math.abs(Math.round(n)), dir = Math.sign(n);
    if (!steps) return whole + time;
    const sinceMonday = (serialParts(whole).weekday + 6) % 7;
    const weekend = sinceMonday >= 5;
    const monday = whole - sinceMonday + (weekend && dir < 0 ? 7 : 0);
    const at = (weekend ? (dir < 0 ? 0 : 4) : sinceMonday) + dir * steps;
    return monday + 7 * Math.floor(at / 5) + (((at % 5) + 5) % 5) + time;
  }
  return serial + n;
}

/** Least squares through points (x = 0, 1, 2…): the line's start and step. */
function fitLine(ys: number[]): { a: number; b: number } {
  const n = ys.length;
  const mx = (n - 1) / 2, my = ys.reduce((p, q) => p + q, 0) / n;
  let sxy = 0, sxx = 0;
  ys.forEach((y, x) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; });
  const b = sxx ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

/**
 * Fill each row (or column) of the selection from its first cell, or the cells filled at its
 * start: linear steps, growth (times the step), dates, or AutoFill. With a stop value the
 * series ends before passing it (and goes on past a one-cell selection as far as it needs).
 * Returns how many cells were filled.
 */
export function fillSeries(s: Sheet, R: Range, o: SeriesOptions, refused: SpillHit[] = []): number {
  const along = o.by === 'rows';
  const lineCount = along ? R.r2 - R.r1 + 1 : R.c2 - R.c1 + 1;
  let selected = along ? R.c2 - R.c1 + 1 : R.r2 - R.r1 + 1;
  let len = selected;
  // a single cell with a stop value: the series runs on until it passes it, or to the edge of the sheet
  const openEnded = len === 1 && o.stop !== undefined && o.type !== 'auto';
  if (openEnded) len = along ? MAX_COLS - R.c1 : MAX_ROWS - R.r1;
  let filled = 0;
  // (records the filter hides are passed over, as Fill Down passes over them)
  const out = s.filteredOut();
  // (nor do the cells hidden under a merged one take a value: it would sit there unseen)
  const under = s.underMerge(openEnded ? { r1: R.r1, c1: R.c1, r2: along ? R.r2 : MAX_ROWS - 1, c2: along ? MAX_COLS - 1 : R.c2 } : R);
  const shown: number[] = [];
  const rowAt = (i: number): number => {
    for (let r = shown.length ? shown[shown.length - 1] + 1 : R.r1; shown.length <= i; r++) if (r >= MAX_ROWS || !out(r)) shown.push(r);
    return shown[i];
  };
  if (!along) { let hid = 0; for (let r = R.r1; r <= R.r2; r++) if (out(r)) hid++; selected -= hid; if (!openEnded) len = selected; }
  for (let l = 0; l < lineCount; l++) {
    if (along && out(R.r1 + l)) continue;
    const at = (i: number): [number, number] => (along ? [R.r1 + l, R.c1 + i] : [rowAt(i), R.c1 + l]);
    const num = (i: number): number | null => {
      const [r, c] = at(i);
      const v = s.values.get(keyOf(r, c));
      return typeof v === 'number' ? v : null;
    };
    // the values at the start (Trend fits through all of them; otherwise the first is the start)
    // (AutoFill goes on from whatever is there, text and structures too, as the fill handle does)
    const holds = (i: number): boolean => {
      const [r, c] = at(i);
      const cell = s.cell(r, c);
      return !!cell?.structure || !!cell?.compound || (s.values.get(keyOf(r, c)) ?? null) !== null;
    };
    let known = 0;
    while (known < selected && (o.type === 'auto' ? holds(known) : num(known) !== null)) known++;
    if (!known) continue;
    const [r0, c0] = at(0);
    const style: CellStyle | undefined = s.cell(r0, c0)?.style;
    if (o.type === 'auto') {
      const src: Range = along ? { r1: R.r1 + l, c1: R.c1, r2: R.r1 + l, c2: R.c1 + known - 1 } : { r1: R.r1, c1: R.c1 + l, r2: rowAt(known - 1), c2: R.c1 + l };
      const dst: Range = along ? { ...src, c2: R.c2 } : { ...src, r2: R.r2 };
      const hit = fillOnSpill(s, src, dst);
      if (hit) { refused.push(hit); continue; }
      if ((along ? dst.c2 : dst.r2) > (along ? src.c2 : src.r2)) { s.fill(src, dst, true); filled += (along ? dst.c2 - src.c2 : dst.r2 - src.r2); }
      continue;
    }
    const ys = Array.from({ length: known }, (_, i) => num(i)!);
    let value: (i: number) => number;
    let from = 1;
    if (o.trend && known > 1 && o.type !== 'date') {
      // as in Excel, the values there are replaced by the trend's too
      from = 0;
      if (o.type === 'growth' && ys.every((y) => y > 0)) {
        const f = fitLine(ys.map(Math.log));
        value = (i) => Math.exp(f.a + f.b * i);
      } else {
        const f = fitLine(ys);
        value = (i) => f.a + f.b * i;
      }
    } else {
      const start = ys[0];
      value = o.type === 'growth' ? (i) => start * o.step ** i : o.type === 'date' ? (i) => addDate(start, o.step * i, o.unit) : (i) => start + o.step * i;
    }
    // an open-ended series whose step never moves away from the start would otherwise fill the sheet to its edge
    if (openEnded && (o.type === 'growth' ? (Math.abs(o.step) === 1 || o.step === 0 || ys[0] === 0) : o.step === 0)) continue;
    // (a trend goes the way its own line does: its step comes from the values, not from the Step box)
    const up = from === 0 ? value(1) >= value(0) : o.type === 'growth' ? (o.step >= 1) === (ys[0] >= 0) : o.step >= 0;
    let last = ys[0];
    for (let i = from; i < len; i++) {
      const v = sigFigs15(value(i));
      if (!Number.isFinite(v)) break;
      if (o.stop !== undefined && (up ? v > o.stop + 1e-12 : v < o.stop - 1e-12)) break;
      // (nor one that can get no nearer: steps too small to show, halving down to 0, dates past the last there is)
      if (openEnded && i > 0 && (o.type === 'date' ? (up ? v < last : v > last) || (v === last && Math.abs(o.step) >= 1) || v >= LAST_DATE + 1 || v < 0 : v === last)) break;
      last = v;
      const [r, c] = at(i);
      if (r >= MAX_ROWS || c >= MAX_COLS) break;
      if (under(r, c)) continue;
      const old = s.cell(r, c);
      // (a new value, as typing one: the old one's Compound card, structure and text looks go with it)
      s.setCell(r, c, { input: String(v), style: old?.style ?? style, link: old?.link });
      filled++;
    }
  }
  return filled;
}

// ---------------------------------------------------------------- Paste Special

export type PasteWhat = 'all' | 'formulas' | 'values' | 'formats' | 'notes' | 'validation' | 'no-borders' | 'widths' | 'formulas-numfmt' | 'values-numfmt';
export type PasteOp = 'none' | 'add' | 'subtract' | 'multiply' | 'divide';

export interface PasteSpecialOptions {
  what: PasteWhat;
  op?: PasteOp;
  /** Empty cells copied don't replace what is under them. */
  skipBlanks?: boolean;
  /** Rows become columns. */
  transpose?: boolean;
}

/** Where the cells were copied from, for column widths and data validation (null for text from elsewhere). */
export interface PasteSource { sheet: Sheet; range: Range }

const OPS: Record<Exclude<PasteOp, 'none'>, string> = { add: '+', subtract: '-', multiply: '*', divide: '/' };

/** A value combined with another by an operation (empty counts as 0, as in Excel). */
function combine(a: Value, b: Value, op: Exclude<PasteOp, 'none'>): Value | null {
  const x = a === null ? 0 : a, y = b === null ? 0 : b;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  switch (op) {
    case 'add': return x + y;
    case 'subtract': return x - y;
    case 'multiply': return x * y;
    case 'divide': return y === 0 ? new CellError('#DIV/0!') : x / y;
  }
}

/**
 * The places (row and column in the target) Paste Special visits: every one for a small block;
 * for a large one (a long column, whole rows copied: 16,384 columns each) only those the copied
 * block holds something for and those of the target that hold something, since an empty place
 * given an empty one stays as it is (with an operation too: empty added to empty is left empty).
 */
function* pastePlaces(s: Sheet, block: CellBlock, transpose: boolean | undefined, target: Range, rows: number, cols: number): Generator<[number, number]> {
  if (rows * cols <= 50_000) {
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) yield [i, j];
    return;
  }
  const seen = new Set<number>();
  const put = (i: number, j: number) => { if (i < rows && j < cols) seen.add(i * cols + j); };
  block.cells.forEach((line, si) => line?.forEach((cell, sj) => { if (cell) put(transpose ? sj : si, transpose ? si : sj); }));
  // (a value shown with no cell of its own, a spilled one: forEach skips the holes of a line)
  block.shown?.forEach((line, si) => line?.forEach((v, sj) => { if (v != null) put(transpose ? sj : si, transpose ? si : sj); }));
  block.notes?.forEach((line, si) => line?.forEach((n, sj) => { if (n) put(transpose ? sj : si, transpose ? si : sj); }));
  for (const k of s.keysIn(target)) put(rowOf(k) - target.r1, colOf(k) - target.c1);
  for (const k of s.notes.keys()) if (inRange(target, rowOf(k), colOf(k))) put(rowOf(k) - target.r1, colOf(k) - target.c1);
  for (const x of [...seen].sort((a, b) => a - b)) yield [Math.floor(x / cols), x % cols];
}

/**
 * Paste Special: some part of the copied cells (values, formats, formulas, notes, validation,
 * column widths…), maybe combined with what is there by an operation, skipping blanks, or
 * turned rows to columns. Returns the block pasted into.
 */
export function pasteSpecial(s: Sheet, at: { row: number; col: number }, block: CellBlock, o: PasteSpecialOptions, src: PasteSource | null = null, leftOut?: () => void, /** Told of each cell an operation passes over: one of the two holds text or a structure. */ passed?: () => void, /** Told once when a merged cell it makes covers cells with values, which stay. */ covers?: () => void): Range {
  const rows = o.transpose ? block.cols : block.rows, cols = o.transpose ? block.rows : block.cols;
  const target: Range = { r1: at.row, c1: at.col, r2: Math.min(MAX_ROWS - 1, at.row + rows - 1), c2: Math.min(MAX_COLS - 1, at.col + cols - 1) };
  const op = o.op && o.op !== 'none' ? o.op : null;
  // cells that may take their property column's formula from it again (takeColumns)
  const again: number[] = [];
  // where each row and column of the block came from, as the distance from the copied range's corner (a block of only the rows and columns shown, or of several areas, skips some)
  const rowAt = (i: number) => block.rowFrom?.[i] ?? i, colAt = (j: number) => block.colFrom?.[j] ?? j;
  if (o.what === 'widths') {
    if (src) for (let j = 0; j < cols; j++) {
      const from = o.transpose ? null : src.range.c1 + colAt(j);
      const w = from === null ? undefined : src.sheet.colWidths.get(from);
      if (from !== null) s.setColWidth(at.col + j, w);
    }
    return target;
  }
  if (o.what === 'validation') {
    if (src && !pasteExtras(s, block.extras ?? blockExtras(src.sheet, src.range), block, { ...at, transpose: o.transpose }, { validation: true })) leftOut?.();
    return target;
  }
  // whole rows and columns copied bring their own formatting, and that of their empty cells, as with
  // Paste (not with Skip Blanks, whose blank cells change nothing)
  const noBorders = (st: CellStyle): CellStyle | undefined => { const { borders: _b, ...rest } = st; return Object.keys(rest).length ? rest : undefined; };
  const looks = (o.what === 'all' || o.what === 'formats' || o.what === 'no-borders') && !block.foreign;
  if (looks && !o.skipBlanks) s.pasteLineLooks(at, block, !!o.transpose, o.what === 'no-borders' ? noBorders : undefined);
  for (const [i, j] of pastePlaces(s, block, o.transpose, target, rows, cols)) {
    {
      const si = o.transpose ? j : i, sj = o.transpose ? i : j;
      const from = block.cells[si]?.[sj];
      const r = at.row + i, c = at.col + j;
      if (r >= MAX_ROWS || c >= MAX_COLS) continue;
      // (a cell an array spilled into has no input but shows a value: not blank for Paste Values)
      const spilled = from?.input === undefined && block.shown?.[si]?.[sj] !== undefined;
      // (a cell holding only a picture placed in it is not blank while the picture is pasted with it: see `asIs` below)
      const valuesOnly = o.what === 'values' || o.what === 'values-numfmt';
      const richGoes = !!from?.rich && !op && !block.foreign && block.from === s.wb && (o.what === 'all' || o.what === 'no-borders' || valuesOnly);
      const blank = !from?.input && !from?.structure && !richGoes && !spilled;
      // (a picture in a cell is no number, and an empty cell is 0, so times or divided by it changes a number: neither is done to text or a structure)
      const counts = !!from?.structure || (!!from?.rich && !from.input) || o.op === 'multiply' || o.op === 'divide';
      if (o.skipBlanks && blank) { if (op && from?.rich && o.what !== 'notes' && o.what !== 'formats') passed?.(); continue; }
      const old = s.cell(r, c);
      if (o.what === 'notes') {
        const n = block.notes?.[si]?.[sj];
        if (n) s.setNote(r, c, copyNote(n));
        continue;
      }
      const lined = !o.transpose && !!block.rowStyles?.[si];
      if (o.what === 'formats') { s.setCell(r, c, { ...old, style: s.pastedStyle(r, c, from?.style, lined) }); continue; }
      // what goes in: a formula moved to its new cell, or what it showed when copied
      let input = from?.input;
      const shown = block.shown?.[si]?.[sj];
      if (valuesOnly && input === undefined && shown !== undefined) input = shown;
      else if (input?.startsWith('=')) {
        if (valuesOnly && shown !== undefined) input = shown;
        else if (block.origin && o.transpose) input = transposeFormula(input, { row: block.origin.row + rowAt(si), col: block.origin.col + colAt(sj) }, { row: r, col: c });
        else if (block.origin) input = shiftFormula(input, r - (block.origin.row + rowAt(si)), c - (block.origin.col + colAt(sj)));
      }
      // text from another program is typing: kept as text in a cell formatted as Text, and a number with a
      // unit converted to the cell's unit, as a plain paste does (its own look stays on the cell)
      let foreignStyle = old?.style;
      const foreignLook = !!block.foreign && !op;
      if (block.foreign && input && !op) {
        const e = s.foreignEntry(r, c, input, old?.style);
        input = e.input; foreignStyle = e.style;
      }
      // (a drawn structure has no number to add or multiply: a cell copied from one, or pasted onto one,
      // is passed over, so the destination keeps what it held, #378; and so is one with only a picture in it)
      if (op && (from?.structure || old?.structure || (from?.rich && !from.input) || (old?.rich && !old.input))) { if (counts || input) passed?.(); continue; }
      if (op) {
        // (empty over empty stays empty, however big the block)
        if (!input && !s.effectiveInput(r, c)) input = undefined;
        else {
          const combined = combineInputs(s, r, c, input, op);
          if (combined === null) { if (counts || input) passed?.(); continue; }
          input = combined;
        }
      }
      let style: CellStyle | undefined;
      switch (o.what) {
        case 'all': style = s.pastedStyle(r, c, from?.style, lined); break;
        case 'no-borders': style = s.pastedStyle(r, c, from?.style && noBorders(from.style), lined); break;
        case 'formulas-numfmt': case 'values-numfmt': {
          // (a cell formatted by its column, row or block keeps that look, with the copied number format)
          const { numFmt: was, ...look } = s.baseStyle(r, c) ?? {}, numFmt = (from?.style ?? block.rowStyles?.[si] ?? block.colStyles?.[sj])?.numFmt;
          style = numFmt === was ? old?.style : numFmt ? { ...look, numFmt } : look;
          break;
        }
        default: style = old?.style;
      }
      if (op && (o.what === 'formulas' || o.what === 'values')) style = old?.style;
      // (text from another program has no look of its own: the cell keeps its own, with the format a unit suggests)
      if (foreignLook) style = foreignStyle;
      const keepStructure = from?.structure && !op ? from.structure : undefined;
      const link = o.what === 'all' || o.what === 'no-borders' ? from?.link : old?.link;
      // Paste Special ▸ All keeps what a cell is: its rich text and Compound card when its text is
      // pasted as it was, and a legacy array formula (not turned on its side)
      const everything = (o.what === 'all' || o.what === 'no-borders') && !op;
      const same = everything && !!from?.input && input === from.input;
      // (and a picture placed in the cell, as a plain paste keeps it: with All, and with Values as it is the cell's value,
      // within the workbook that holds the picture; not a formula's, whose value is pasted in its place)
      const asIs = !op && !block.foreign && input === from?.input && (everything || (valuesOnly && !input?.startsWith('=')));
      const raised = !op && (valuesOnly || o.what === 'formulas' || o.what === 'formulas-numfmt') && !block.origin && !block.moved && input === from?.input ? raisedOnly(from?.runs) : undefined;
      const kept = {
        ...(asIs && from?.rich && block.from === s.wb ? { rich: { ...from.rich } } : {}),
        ...(same && from?.runs ? { runs: from.runs } : {}),
        // (what is raised or lowered in text from a text box or another program is part of its value: 10⁵ is not 105)
        ...(raised ? { runs: raised } : {}),
        ...(same && from?.compound ? { compound: from.compound } : {}),
        ...(everything && !o.transpose && from?.array && input?.startsWith('=') ? { array: { ...from.array } } : {}),
        ...(everything && !o.transpose && from?.dynamic && input?.startsWith('=') ? { dynamic: from.dynamic } : {}),
      };
      s.setCell(r, c, { input: keepStructure ? undefined : input || undefined, structure: keepStructure, style, link, ...kept });
      if (!op && !valuesOnly && s.pastesColumn(r, c, from, input)) again.push(keyOf(r, c));
      const n = block.notes?.[si]?.[sj];
      // (a cell copied without a note takes the note there away, as Paste does; not text from another program, or with an operation, which keeps the cell)
      if ((o.what === 'all' || o.what === 'no-borders') && (n || (!op && !block.foreign && (block.origin || block.moved)))) s.setNote(r, c, n && copyNote(n));
    }
  }
  s.takeColumns(again);
  // (with an operation or Skip Blanks the cells there are changed, not replaced: they keep their own)
  if (looks && !op && !o.skipBlanks && block.extras && !pasteExtras(s, block.extras, block, { ...at, transpose: o.transpose, covers }, { merges: true, conditional: true, validation: o.what !== 'formats' })) leftOut?.();
  return target;
}

/** Does a copied block hold something to see at a place: typing, a structure, a picture, or a value shown with no cell of its own (a spilled one, a property's)? */
export function blockHolds(b: CellBlock, i: number, j: number): boolean {
  const x = b.cells[i]?.[j];
  return !!x?.input || !!x?.structure || !!x?.rich || (b.shown?.[i]?.[j] ?? '') !== '';
}

/** The merged cells of a block that several cells pasted over it would leave something unseen under (`holds`: is there something at a row and column of the block). */
export function coveredMerges(s: Sheet, target: Range, holds: (i: number, j: number) => boolean): Range[] {
  return s.merges.filter((m) => {
    for (let r = Math.max(m.r1, target.r1); r <= Math.min(m.r2, target.r2); r++) for (let c = Math.max(m.c1, target.c1); c <= Math.min(m.c2, target.c2); c++) {
      if ((r !== m.r1 || c !== m.c1) && holds(r - target.r1, c - target.c1)) return true;
    }
    return false;
  });
}

/** A merged block that would hide a cell of an Advanced Filter's copy of the list's header and these rows, `pass`. */
export function copyUnderMerge(s: Sheet, f: AdvancedFilter & { copyTo: { row: number; col: number } }, pass: number[]): Range | null {
  const rows = [f.list.r1, ...pass], { row, col } = f.copyTo;
  const holds = (r: number, c: number): boolean => cellHoldsContent(s.cell(r, c)) || calculatedAt(s, keyOf(r, c));
  return coveredMerges(s, { r1: row, c1: col, r2: row + pass.length, c2: col + f.list.c2 - f.list.c1 }, (i, j) => holds(rows[i], f.list.c1 + j))[0] ?? null;
}

/** What a paste that leaves a merged cell as it is says. */
export const underMergeText = (m: Range): string => `${rangeName(m)} is merged, so values pasted there would be hidden. Unmerge it first (Home ▸ Merge), or use Paste.`;

/** What a cell holds after an operation with a pasted input: a number, or a formula joining the two. */
function combineInputs(s: Sheet, r: number, c: number, pasted: string | undefined, op: Exclude<PasteOp, 'none'>): string | null {
  const mine = s.effectiveInput(r, c);
  const mineFormula = mine?.startsWith('='), pastedFormula = pasted?.startsWith('=');
  if (mineFormula || pastedFormula) {
    const left = mineFormula ? `(${mine!.slice(1)})` : mine ? numberOrNull(mine) : '0';
    const right = pastedFormula ? `(${pasted!.slice(1)})` : pasted ? numberOrNull(pasted) : '0';
    if (left === null || right === null) return null;
    return `=${left}${OPS[op]}${right}`;
  }
  const a = mine ? readTyped(mine).value : null, b = pasted ? readTyped(pasted).value : null;
  const v = combine(a, b, op);
  if (v === null) return mine === undefined && b !== null ? pasted ?? null : null;
  return valueInput(v);
}

const numberOrNull = (t: string): string | null => {
  const v = readTyped(t).value;
  return typeof v === 'number' ? String(v) : null;
};

/** A block with another cut out of it, as up to four blocks. */
function cut(a: Range, b: Range): Range[] {
  if (a.r2 < b.r1 || b.r2 < a.r1 || a.c2 < b.c1 || b.c2 < a.c1) return [a];
  const out: Range[] = [];
  if (a.r1 < b.r1) out.push({ ...a, r2: b.r1 - 1 });
  if (a.r2 > b.r2) out.push({ ...a, r1: b.r2 + 1 });
  const r1 = Math.max(a.r1, b.r1), r2 = Math.min(a.r2, b.r2);
  if (a.c1 < b.c1) out.push({ r1, r2, c1: a.c1, c2: b.c1 - 1 });
  if (a.c2 > b.c2) out.push({ r1, r2, c1: b.c2 + 1, c2: a.c2 });
  return out;
}

// ---------------------------------------------------------------- Text to Columns

export interface SplitOptions {
  mode: 'delimited' | 'fixed';
  /** The characters that separate the pieces (delimited). */
  delimiters?: string;
  /** Several separators in a row count as one. */
  consecutive?: boolean;
  /** Text inside these quotes is kept whole, separators and all ('' for none). */
  qualifier?: string;
  /** Fixed width: where the text is cut (characters from the start). */
  breaks?: number[];
  /** Each column's data format: General (read as typed), Text (kept as text) or Skip (left out). */
  formats?: ('general' | 'text' | 'skip')[];
}

/** One text cut into pieces. */
export function splitText(text: string, o: SplitOptions): string[] {
  if (o.mode === 'fixed') {
    const cuts = [...new Set((o.breaks ?? []).filter((b) => b > 0))].sort((a, b) => a - b);
    const out: string[] = [];
    let from = 0;
    for (const b of cuts) { if (b >= text.length) break; out.push(text.slice(from, b).trim()); from = b; }
    out.push(text.slice(from).trim());
    return out;
  }
  const seps = o.delimiters ?? '\t';
  const q = o.qualifier ?? '';
  const out: string[] = [];
  let cur = '', inQuote = false, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q && ch === q) {
      if (inQuote) {
        if (text[i + 1] === q) { cur += q; i++; continue; }
        inQuote = false;
        continue;
      }
      // as Excel: the qualifier opens a quoted piece only at the start of a field; elsewhere
      // (5" pipe) it is an ordinary character
      if (cur === '' && !quoted) { inQuote = true; quoted = true; continue; }
    }
    if (!inQuote && seps.includes(ch)) {
      if (o.consecutive && cur === '' && !quoted && out.length && i > 0 && seps.includes(text[i - 1])) continue;
      out.push(cur);
      cur = '';
      quoted = false;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  // a separator at the very start counts once even with Treat Consecutive as One
  return o.consecutive && out.length > 1 && out[0] === '' && seps.includes(text[0]) ? out.slice(1) : out;
}

/**
 * Text to Columns: each cell of one column cut into pieces, put in the cells to its right (or
 * from `dest`). Returns how many columns the pieces took.
 */
export function textToColumns(s: Sheet, R: Range, o: SplitOptions, dest: { row: number; col: number } = { row: R.r1, col: R.c1 }): number {
  let widest = 0;
  for (const { r, parts } of splitLines(s, R, o)) {
    let col = dest.col;
    parts.forEach((p, i) => {
      const f = o.formats?.[i] ?? 'general';
      if (f === 'skip') return;
      const row = dest.row + (r - R.r1);
      if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return;
      const old = s.cell(row, col);
      const input = f === 'text' ? (p ? `'${p}` : '') : p;
      // a General piece is read as typing is: 5% or 10/22/2026 gets the format typing gives
      if (input && f !== 'text') s.setInput(row, col, input);
      else if (input) s.setCell(row, col, { input, style: { ...old?.style, numFmt: '@' }, link: old?.link });
      else s.setCell(row, col, { style: old?.style });
      col++;
    });
    widest = Math.max(widest, col - dest.col);
  }
  return widest;
}

/** The block of cells Text to Columns would write to (null when nothing is split). */
export function textToColumnsRange(s: Sheet, R: Range, o: SplitOptions, dest: { row: number; col: number } = { row: R.r1, col: R.c1 }, lines: SplitLine[] = splitLines(s, R, o)): Range | null {
  if (!lines.length) return null;
  let maxRow = dest.row, widest = 0;
  for (const { r, parts } of lines) {
    maxRow = Math.max(maxRow, dest.row + (r - R.r1));
    let cols = 0;
    parts.forEach((_, i) => { if ((o.formats?.[i] ?? 'general') !== 'skip') cols++; });
    widest = Math.max(widest, cols);
  }
  if (!widest) return null;
  return { r1: dest.row, c1: dest.col, r2: maxRow, c2: dest.col + widest - 1 };
}

/** A cell split by Text to Columns: its row and its pieces. */
export interface SplitLine { r: number; parts: string[] }
/** The cells of a Text to Columns that are split, and their pieces (formulas and structures stay as they are). */
export function splitLines(s: Sheet, R: Range, o: SplitOptions): SplitLine[] {
  const end = Math.min(R.r2, Math.max(s.lastRow, s.lastDataRow));
  // (one hidden under a merged cell is no cell to split)
  const lines: SplitLine[] = [], under = s.underMerge(R);
  for (let r = R.r1; r <= end; r++) {
    const cell = s.cell(r, R.c1);
    if (cell?.structure || cell?.input?.startsWith('=') || under(r, R.c1)) continue;
    const v = s.values.get(keyOf(r, R.c1));
    if (v === undefined || v === null || v === '') continue;
    const text = typeof v === 'string' ? v : s.shownText(r, R.c1);
    lines.push({ r, parts: splitText(text, o) });
  }
  return lines;
}

/**
 * How many cells a Text to Columns would write over that hold something (a value, a formula, a
 * structure, a property column's or a spilled array's result), other than what is typed in the cells
 * being split: Excel asks before replacing them.
 */
export function textToColumnsOverwrites(s: Sheet, R: Range, o: SplitOptions, dest: { row: number; col: number } = { row: R.r1, col: R.c1 }, lines: SplitLine[] = splitLines(s, R, o)): number {
  let n = 0;
  for (const { r, parts } of lines) {
    const row = dest.row + (r - R.r1);
    let col = dest.col;
    parts.forEach((_, i) => {
      if ((o.formats?.[i] ?? 'general') === 'skip') return;
      if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return;
      const k = keyOf(row, col);
      if (calculatedAt(s, k) || (!(row === r && col === R.c1) && cellHoldsContent(s.cells.get(k)))) n++;
      col++;
    });
  }
  return n;
}

/** A merged block that would hide a piece of a Text to Columns: only its top-left cell shows, so one written elsewhere in it couldn't be seen. */
export function textToColumnsMerge(s: Sheet, R: Range, o: SplitOptions, dest: { row: number; col: number }, lines: SplitLine[] = splitLines(s, R, o)): Range | null {
  const out = textToColumnsRange(s, R, o, dest, lines);
  if (!out) return null;
  const kept = lines.map(({ r, parts }) => ({ row: dest.row + r - R.r1, parts: parts.filter((_, i) => (o.formats?.[i] ?? 'general') !== 'skip') }));
  // (by the lines there are, not the rows between: a merged block may reach down the whole sheet)
  return s.merges.find((m) => {
    if (!rangesOverlap(m, out)) return false;
    let lo = 0, hi = kept.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kept[mid].row < m.r1) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < kept.length && kept[i].row <= m.r2; i++) {
      const { row, parts } = kept[i], from = Math.max(m.c1 + (row === m.r1 ? 1 : 0), dest.col);
      if (parts.slice(from - dest.col, Math.max(from, m.c2 + 1) - dest.col).some(Boolean)) return true;
    }
    return false;
  }) ?? null;
}

// ---------------------------------------------------------------- Remove Duplicates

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
 * (aliphatic and aromatic), bonds, branches, ring closures, the dot.
 */
const SMILES_PIECE = /\[[^\][]+\]|Cl|Br|[BCNOPSFI]|[bcnops]|[-=#$:/\\.()]|%\d\d|\d/g;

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

/**
 * How rows are told apart in these columns: by what the cells show, ignoring capitals as Excel
 * does, except where there is strong evidence that capitals mean something (c is aromatic
 * carbon, C aliphatic; Co is cobalt, CO carbon monoxide). A drawn structure always matches only
 * itself exactly. Typed text does so only in a column of molecules (its heading names SMILES,
 * structures or formulas, or most of its entries read as SMILES or formulas and at least one
 * carries a sign only SMILES has) and only when the entry itself reads as a molecule; single
 * letters, words and IDs never do.
 */
function rowKey(s: Sheet, cols: number[], head: number | null, first: number, last: number): (r: number) => string {
  const chemical = new Map<number, boolean>();
  const explicit = new Set<number>();
  for (const c of cols) {
    if (head !== null && CHEMICAL_HEADING.test(s.shownText(head, c))) { chemical.set(c, true); explicit.add(c); continue; }
    let n = 0, like = 0, signal = false;
    for (let r = first; r <= last; r++) {
      if (s.cell(r, c)?.structure) { n++; like++; signal = true; continue; }
      const t = s.shownText(r, c).trim();
      if (!t || PLACEHOLDERS.has(t.toLowerCase())) continue;
      n++;
      if (moleculeLike(t)) { like++; if (!signal && smilesSignal(t)) signal = true; }
    }
    chemical.set(c, signal && like * 2 > n);
  }
  const exact = (r: number, c: number): boolean => {
    if (s.cell(r, c)?.structure) return true;
    if (!chemical.get(c)) return false;
    const t = s.shownText(r, c).trim();
    if (explicit.has(c) && /^[A-Z]{2}$/.test(t) && WORDS.has(t.toLowerCase())) {
      return formulaPart(t, false) && formulaPart(t[0] + t[1].toLowerCase(), false);
    }
    return moleculeLike(t);
  };
  // a drawing with no molecule worked out (still calculating, which shows as …, an error, or no
  // SMILES: a diagram, or no chemistry engine) is matched by the drawing itself, never by what it
  // shows: two different drawings both showing … are not duplicates (review: Remove Duplicates
  // deleted them while they calculated)
  const one = (r: number, c: number): string => {
    const v = s.value(r, c);
    // anything still being worked out (a drawing, =MW(…), a property column) matches nothing yet
    if (isError(v) && v.code === '#BUSY!') return `\u0002${r}:${c}`;
    const st = s.cell(r, c)?.structure;
    if (st && (typeof v !== 'string' || v === '')) return '#' + structurePrint(st.contents);
    return exact(r, c) ? '=' + s.shownText(r, c) : '~' + s.shownText(r, c).toLowerCase();
  };
  return (r) => cols.map((c) => one(r, c)).join('\u0001');
}

/**
 * Remove Duplicates: rows of a block that repeat an earlier row in the chosen columns (by what
 * the cells show, ignoring capitals, as in Excel; but a molecule matches only itself exactly, so
 * drawn benzene is not cyclohexane and c1ccccc1 is not C1CCCCC1) are taken out, and the rows
 * below move up within the block. Returns how many went and how many stay; `merged`: a merged cell in the way, and nothing done.
 */
export function removeDuplicates(s: Sheet, R: Range, cols: number[], header: boolean): { removed: number; kept: number; busy?: number; merged?: Range } {
  const first = header ? R.r1 + 1 : R.r1;
  const last = Math.min(R.r2, Math.max(s.lastRow, s.lastDataRow));
  const seen = new Set<string>();
  const keep: number[] = [];
  const key = rowKey(s, cols, header ? R.r1 : null, first, last);
  let busy = 0;
  for (let r = first; r <= last; r++) {
    const id = key(r);
    if (cols.some((c) => { const v = s.value(r, c); return isError(v) && v.code === '#BUSY!'; })) busy++;
    if (seen.has(id)) continue;
    seen.add(id);
    keep.push(r);
  }
  const total = Math.max(0, last - first + 1);
  if (keep.length === total) return { removed: 0, kept: total, ...(busy ? { busy } : {}) };
  // (rows moved up past a merged cell that stays would lie hidden under it: nothing is moved, unless every row that moves is merged alike, inside what moves)
  const from = keep.findIndex((r, i) => r !== first + i), moving: Range = { ...R, r1: from < 0 ? first + keep.length : first + from, r2: last };
  const inWay = s.merges.filter((m) => rangesOverlap(m, moving)), alike = new Map<string, number>();
  for (const m of inWay) if (m.r1 === m.r2) alike.set(`${m.c1}:${m.c2}`, (alike.get(`${m.c1}:${m.c2}`) ?? 0) + 1);
  const merged = inWay.find((m) => m.r1 !== m.r2 || m.c1 < R.c1 || m.c2 > R.c2 || alike.get(`${m.c1}:${m.c2}`) !== moving.r2 - moving.r1 + 1);
  if (merged) return { removed: 0, kept: total, merged };
  moveRowsUp(s, { ...R, r1: first, r2: last }, keep);
  return { removed: total - keep.length, kept: keep.length, ...(busy ? { busy } : {}) };
}

/** The given rows of a block, in order, moved to its top (formulas and notes with them); the rest of the block emptied. */
function moveRowsUp(s: Sheet, R: Range, keep: number[]): void {
  const width = R.c2 - R.c1 + 1;
  const lines = keep.map((row) => ({
    row,
    cells: Array.from({ length: width }, (_, j) => s.cell(row, R.c1 + j)),
    looks: Array.from({ length: width }, (_, j) => s.emptyStyle(row, R.c1 + j)),
    notes: Array.from({ length: width }, (_, j) => s.noteAt(row, R.c1 + j)),
  }));
  for (let r = R.r1; r <= R.r2; r++) {
    const i = r - R.r1;
    const line = lines[i];
    for (let j = 0; j < width; j++) {
      const col = R.c1 + j;
      if (!line) {
        // a property column's cells stay worked out; everything else empties
        const look = s.lookLeft(r, col);
        s.setCell(r, col, look && { style: look });
        s.setNote(r, col, undefined);
        continue;
      }
      const c = line.cells[j];
      const input = c?.input?.startsWith('=') ? shiftFormula(c.input, r - line.row, 0) : c?.input;
      // (with the look it had from its row or column filled whole, and none of that of the row it comes to)
      const style = c?.style ?? s.lookMoved(line.looks[j], r, col);
      s.setCell(r, col, c ? { ...c, input, style } : style ? { style } : undefined);
      s.setNote(r, col, line.notes[j]);
    }
  }
}

// ---------------------------------------------------------------- Advanced Filter

/** One test from a criteria cell: ">5", "<>done", "=", "Pd*", or plain text (begins with). */
export function criterionTest(crit: string | number | boolean): (v: Value, shown: string) => boolean {
  if (typeof crit === 'number' || typeof crit === 'boolean') return (v) => v !== null && !isError(v) && compareValues(v, crit) === 0;
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(crit)!;
  const op = m[1] ?? '';
  const rest = m[2];
  // (a date, a percentage or a number with thousands commas too, as COUNTIF reads them)
  const num = criteriaNumber(rest);
  if (!op) {
    // plain text: cells beginning with it (with wildcards); a number: equal to it
    if (num !== null) return (v) => typeof v === 'number' && sigFigs15(v) === sigFigs15(num);
    // (a ~ at the end is itself, as in COUNTIF, and doesn't take the * added after it)
    let ends = 0;
    while (rest[rest.length - 1 - ends] === '~') ends++;
    const re = findPattern({ text: `${rest}${ends % 2 ? '~' : ''}*`, whole: true });
    return (_v, shown) => re.test(shown);
  }
  if (op === '=' && rest === '') return (v, shown) => v === null || shown === '';
  if (op === '<>' && rest === '') return (v, shown) => v !== null && shown !== '';
  const want: Value = num ?? rest;
  const textEq = typeof want === 'string' && (op === '=' || op === '<>') ? findPattern({ text: rest, whole: true }) : null;
  return (v, shown) => {
    if (textEq) { const eq = textEq.test(shown); return op === '=' ? eq : !eq; }
    if (v === null || isError(v)) return op === '<>';
    if (typeof want === 'number' && typeof v !== 'number') return op === '<>';
    if (typeof want === 'string' && typeof v !== 'string') return op === '<>';
    const c = compareValues(v, want);
    switch (op) {
      case '<': return c < 0;
      case '<=': return c <= 0;
      case '>': return c > 0;
      case '>=': return c >= 0;
      case '=': return c === 0;
      default: return c !== 0;
    }
  };
}

export interface AdvancedFilter {
  /** The list, its first row the headers. */
  list: Range;
  /** The criteria: a row of headers naming columns of the list, and rows of tests under them (each row is one way to pass). */
  criteria: Range | null;
  unique?: boolean;
  /** Copy the rows that pass to here (null: filter the list in place, hiding the rest). */
  copyTo?: { row: number; col: number } | null;
}

/**
 * The first test of the criteria under a heading that is no column of the list (a misspelled one, or none), or null.
 * It would test nothing, and every row would pass; only a formula may stand under a heading of its own, with the cells
 * it spills into (a block that spills its headings too is read as if it were typed).
 */
export function unmatchedCriterion(s: Sheet, f: Pick<AdvancedFilter, 'list' | 'criteria'>): { row: number; col: number; heading: string } | null {
  const L = f.list, C = f.criteria;
  if (!C) return null;
  const heads = new Set<string>();
  for (let c = L.c1; c <= L.c2; c++) heads.add(s.shownText(L.r1, c).trim().toLowerCase());
  for (let cc = C.c1; cc <= C.c2; cc++) {
    const heading = s.shownText(C.r1, cc).trim();
    if (heads.has(heading.toLowerCase())) continue;
    for (let cr = C.r1 + 1; cr <= Math.min(C.r2, Math.max(s.lastRow, s.lastDataRow)); cr++) {
      const input = s.effectiveInput(cr, cc);
      const owner = input === undefined ? s.spillOwner.get(keyOf(cr, cc)) : undefined;
      if (input ? !input.startsWith('=') : owner !== undefined && rowOf(owner) <= C.r1) return { row: C.r1, col: cc, heading };
    }
  }
  return null;
}

/** Which rows of the list pass the criteria (and, with Unique, aren't a repeat). */
export function advancedRows(s: Sheet, f: AdvancedFilter): number[] {
  const L = f.list;
  const heads = new Map<string, number>();
  for (let c = L.c1; c <= L.c2; c++) heads.set(s.shownText(L.r1, c).trim().toLowerCase(), c);
  type Test = (r: number) => boolean;
  const ways: Test[][] = [];
  const C = f.criteria;
  if (C) {
    for (let cr = C.r1 + 1; cr <= C.r2; cr++) {
      const tests: Test[] = [];
      let blank = true;
      for (let cc = C.c1; cc <= C.c2; cc++) {
        const input = s.effectiveInput(cr, cc);
        const spilled = input === undefined && s.spillOwner.has(keyOf(cr, cc));
        if (!input && !spilled) continue;
        blank = false;
        const head = s.shownText(C.r1, cc).trim().toLowerCase();
        const col = heads.get(head);
        if (input?.startsWith('=') && col === undefined) {
          // a computed criterion: a formula about the list's first row of data, TRUE for rows to show
          const home = { row: L.r1 + 1, col: L.c1 };
          tests.push((r) => s.wb.formulaAt(s, input, home, r, L.c1) === true);
          continue;
        }
        if (col === undefined) continue;
        const v = s.values.get(keyOf(cr, cc));
        // (a criterion that is an error finds the cells with that error, as COUNTIF does, never every row)
        if (isError(v)) { tests.push((r) => { const at = s.value(r, col); return isError(at) && at.code === v.code; }); continue; }
        const crit = input?.startsWith('=') || spilled ? (v === null || v === undefined ? '' : typeof v === 'string' ? v : v) : input!.startsWith("'") ? input!.slice(1) : readTyped(input!).value ?? '';
        const t = criterionTest(crit as string | number | boolean);
        tests.push((r) => t(s.value(r, col), s.shownText(r, col)));
      }
      // a blank criteria row matches every record, as in Excel (an empty list of tests is always met)
      if (tests.length || blank) ways.push(tests);
    }
  }
  const out: number[] = [];
  const seen = new Set<string>();
  const last = Math.min(L.r2, Math.max(s.lastRow, s.lastDataRow));
  // (repeats as Remove Duplicates finds them: capitals count in a column of molecules)
  const key = f.unique ? rowKey(s, Array.from({ length: L.c2 - L.c1 + 1 }, (_, j) => L.c1 + j), L.r1, L.r1 + 1, last) : null;
  for (let r = L.r1 + 1; r <= last; r++) {
    if (ways.length && !ways.some((w) => w.every((t) => t(r)))) continue;
    if (key) {
      const id = key(r);
      if (seen.has(id)) continue;
      seen.add(id);
    }
    out.push(r);
  }
  return out;
}

/** Where Advanced Filter's copy of `count` records goes. */
const extractBlock = (f: AdvancedFilter, to: { row: number; col: number }, count: number): Range =>
  ({ r1: to.row, c1: to.col, r2: to.row + count, c2: to.col + f.list.c2 - f.list.c1 });

/** The other earlier copies that a copy of `count` records would cover part of: they go whole, since what is left of one would read as more records. */
export const extractsReplaced = (s: Sheet, f: AdvancedFilter, count: number): Range[] => {
  if (!f.copyTo) return [];
  const block = extractBlock(f, f.copyTo, count);
  return s.extracts.filter((x) => (x.r1 !== block.r1 || x.c1 !== block.c1) && rangesOverlap(x, block));
};

/**
 * Would copying `count` records to the filter's destination write over cells in use, or clear them with
 * another copy it covers part of? What the last copy to the same place put there is not counted: it is replaced.
 */
export function extractCovers(s: Sheet, f: AdvancedFilter, count: number): boolean {
  if (!f.copyTo) return false;
  const block = extractBlock(f, f.copyTo, count);
  const earlier = s.extracts.find((x) => x.r1 === block.r1 && x.c1 === block.c1);
  for (const k of s.keysIn(block)) if (cellHoldsContent(s.cells.get(k)) && !(earlier && inRange(earlier, rowOf(k), colOf(k)))) return true;
  if (extractsReplaced(s, f, count).some((x) => s.keysIn(x).some((k) => cellHoldsContent(s.cells.get(k))))) return true;
  // (the earlier copy's own cells in a property column's column are cells of the copy)
  return !(earlier && earlier.r2 >= block.r2 && earlier.c2 >= block.c2) && calculatedIn(s, block);
}

/** Advanced Filter: hide the rows that fail (in place) or copy the header and the rows that pass. Returns how many passed of how many. */
export function applyAdvancedFilter(s: Sheet, f: AdvancedFilter): { shown: number; total: number } {
  const L = f.list;
  const pass = advancedRows(s, f);
  const last = Math.min(L.r2, Math.max(s.lastRow, s.lastDataRow));
  const total = Math.max(0, last - L.r1);
  if (!f.copyTo) {
    const ok = new Set(pass);
    for (let r = L.r1 + 1; r <= last; r++) s.setRowHidden(r, !ok.has(r), 'filter');
    openShownGroups(s, 'row');
    return { shown: pass.length, total };
  }
  const to = f.copyTo;
  const width = L.c2 - L.c1 + 1;
  // the header and the rows that pass are read first, as they show (formulas are worked out once,
  // as Excel's copy does), with their formats, before writing over the destination
  const readRow = (from: number): Partial<Cell>[] => {
    const line: Partial<Cell>[] = [];
    for (let j = 0; j < width; j++) {
      const col = L.c1 + j;
      const c: Cell | undefined = s.cell(from, col);
      const input = s.effectiveInput(from, col);
      const value = input?.startsWith('=') || (input === undefined && s.spillOwner.has(keyOf(from, col))) ? valueInput(s.value(from, col)) : input;
      line.push({ input: value || undefined, structure: c?.structure, style: s.styleAt(from, col), link: c?.link, ...(c?.rich && input === c.input ? { rich: { ...c.rich } } : {}) });
    }
    return line;
  };
  const lines = [readRow(L.r1), ...pass.map(readRow)];
  // what an earlier copy to the same place put there goes (the block it wrote, remembered), so a
  // shorter result leaves none of a longer one below it; nothing else is cleared (cells under or
  // beside the copy are someone's own, however close)
  // (but never the list or the criteria: they may since have been typed into cells the earlier copy covered)
  const earlier = s.extracts.find((x) => x.r1 === to.row && x.c1 === to.col);
  const kept = (r: number, c: number) => inRange(L, r, c) || (!!f.criteria && inRange(f.criteria, r, c));
  if (earlier) for (const k of s.keysIn(earlier)) if (!kept(rowOf(k), colOf(k))) s.setCell(rowOf(k), colOf(k), undefined);
  const block = extractBlock(f, to, pass.length);
  // what is left of another copy that this one covers part of would read as more of its records, and
  // nothing would remember it: it goes too (the question asked names it, extractCovers)
  for (const x of extractsReplaced(s, f, pass.length)) {
    for (const k of s.keysIn(x)) if (!kept(rowOf(k), colOf(k))) s.setCell(rowOf(k), colOf(k), undefined);
  }
  lines.forEach((line, i) => line.forEach((cell, j) => s.setCell(to.row + i, to.col + j, cell)));
  s.setExtracts([...s.extracts.filter((x) => x !== earlier && !rangesOverlap(x, block)), block]);
  return { shown: pass.length, total };
}

/** Show the rows of a block again (Data > Clear after an Advanced Filter in place). */
export function showAllRows(s: Sheet, R: Range): number {
  let n = 0;
  for (const r of [...s.hiddenRows.keys()]) if (r >= R.r1 && r <= R.r2) { s.setRowHidden(r, false); n++; }
  openShownGroups(s, 'row');
  return n;
}

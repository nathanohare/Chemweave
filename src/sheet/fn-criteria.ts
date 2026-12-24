// SUMIF(S), COUNTIF(S), AVERAGEIF(S), MAXIFS and MINIFS: totals of the cells that meet a
// condition, written as Excel writes it (">5", "<>done", "Pd*", 7, TRUE). Also the wildcard
// matching (* ? and ~) shared with the lookups and SEARCH.

import { Arg, Block, FnDef, asBlock, at, isBlock, omitted, pastHeld, scalar } from './args';
import { CellError, ERR, EXCEL_ERRORS, Value, compareValues, isError, maxOf, readTyped, sigFigs15 } from './values';
import { MAX_COLS, MAX_ROWS } from './refs';
import { cellsHolding, type IndexKey } from './block-index';
import { readWithUnit } from './units';

/** The most runs of * a wildcard pattern may have (more than Excel's 255-character criteria can hold). */
export const MAX_WILDCARD_STARS = 255;

/** A wildcard pattern with too many runs of * to match. */
export class WildcardTooLong extends RangeError {
  constructor() {
    super(`The pattern has too many * wildcards (at most ${MAX_WILDCARD_STARS})`);
    this.name = 'WildcardTooLong';
  }
}

/** The regular-expression sources of the pieces between runs of *, each a fixed-length run of characters and ?. */
function wildcardPieces(pattern: string): string[] {
  const pieces: string[] = [''];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '~' && i + 1 < pattern.length && '*?~'.includes(pattern[i + 1])) {
      // ~~ is a tilde, which needs no escape (and with the u flag must not have one)
      const lit = pattern[++i];
      pieces[pieces.length - 1] += lit === '~' ? '~' : '\\' + lit;
      continue;
    }
    if (ch === '*') { if (pieces[pieces.length - 1] !== '' || pieces.length === 1) pieces.push(''); }
    else if (ch === '?') pieces[pieces.length - 1] += '[\\s\\S]';
    else pieces[pieces.length - 1] += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  if (pieces.length - 1 > MAX_WILDCARD_STARS) throw new WildcardTooLong();
  return pieces;
}

/**
 * The regular-expression source for a pattern with Excel's wildcards: * any run of characters, ?
 * any one, ~ before either (or ~) takes it as itself. `anchored` matches the whole text; `greedy`
 * lets each * take as much as it can (Replace), otherwise as little.
 *
 * One [\s\S]* per * would let the regex engine try every way of sharing the text between the
 * stars, which for "***...x" or "*a*a*a...b" takes longer than the age of the universe on a
 * cell of a few dozen characters. So runs of * count as one, and each piece between two stars
 * is matched where it first occurs, without going back (a lookahead and a backreference make
 * it atomic). The first occurrence always leaves the most room for the rest, so this matches
 * exactly the texts the plain pattern does, and the match covers the same characters. Matching a
 * whole text (`anchored`) takes time about the length of the text times the length of the
 * pattern; a regular expression looking for the pattern anywhere in a text tries each starting
 * place in turn, so that can take time about the square of the text's length (wildcardFinder
 * looks without that).
 *
 * Each piece between stars is one group in the regular expression, and the regex engine runs out
 * of stack at a few thousand, so a pattern with more than MAX_WILDCARD_STARS runs of * is refused
 * with a WildcardTooLong error (Excel takes at most 255 characters in a criterion or in Find
 * What, so it never has more than 128).
 */
export function wildcardSource(pattern: string, anchored: boolean, greedy: boolean): string {
  const pieces = wildcardPieces(pattern);
  // "a**" leaves ['a', ''] and "**" leaves ['', ''], as one star would
  let src = pieces[0];
  if (pieces.length > 1) {
    for (let k = 1; k < pieces.length - 1; k++) src += `(?=([\\s\\S]*?${pieces[k]}))\\${k}`;
    const last = pieces[pieces.length - 1];
    src += (anchored || greedy ? '[\\s\\S]*' : '[\\s\\S]*?') + last;
  }
  return anchored ? `^${src}$` : src;
}

/** A wildcard pattern looked for anywhere in a text (SEARCH, and Find and Replace without Match Entire Cell Contents). */
export interface WildcardFinder {
  /** The pattern has a *. */
  stars: boolean;
  /** The first match at or after `from`: where it starts and ends, or null when there is none. */
  find(text: string, from?: number): { index: number; end: number } | null;
}

/**
 * A wildcard pattern to look for anywhere in a text, as wildcardSource reads it (`greedy` lets each
 * * take as much as it can, for Replace), ignoring case unless `matchCase`, and reading a pair of
 * UTF-16 surrogates as one character with `unicode`.
 *
 * A regular expression looked for anywhere tries each starting place in turn, and with a * each
 * try can run to the end of the text, so a pattern with a * that is not in a long cell took time
 * about the square of its length (about half a second for "a*b" in a cell of 32,767 a's). But a
 * match can only start where the piece before the first * occurs, and if the rest of the pattern
 * (which starts with a *) is not found after the first such place, it is not found after any later
 * one either. So only that first place is tried, and looking takes time about the length of the
 * text times the length of the pattern, as matching a whole text does.
 */
export function wildcardFinder(pattern: string, o: { matchCase?: boolean; unicode?: boolean; greedy?: boolean } = {}): WildcardFinder {
  const pieces = wildcardPieces(pattern);
  const flags = `${o.matchCase ? '' : 'i'}${o.unicode ? 'u' : ''}`;
  const head = wildcardCompiled(pieces[0], flags + 'g');
  if (pieces.length === 1) {
    return {
      stars: false,
      find(text, from = 0) {
        head.lastIndex = from;
        const m = head.exec(text);
        return m ? { index: m.index, end: m.index + m[0].length } : null;
      },
    };
  }
  let rest = '';
  for (let k = 1; k < pieces.length - 1; k++) rest += `(?=([\\s\\S]*?${pieces[k]}))\\${k}`;
  rest += (o.greedy ? '[\\s\\S]*' : '[\\s\\S]*?') + pieces[pieces.length - 1];
  const tail = wildcardCompiled(rest, flags + 'y');
  return {
    stars: true,
    find(text, from = 0) {
      head.lastIndex = from;
      const m = head.exec(text);
      if (!m) return null;
      tail.lastIndex = m.index + m[0].length;
      return tail.exec(text) ? { index: m.index, end: tail.lastIndex } : null;
    },
  };
}

/** A pattern with Excel's wildcards: * any run of characters, ? any one, ~ before either (or ~) takes it as itself. */
export function wildcardRegex(pattern: string, anchored = true): RegExp {
  return wildcardCompiled(wildcardSource(pattern, anchored, false), 'i');
}

/** The one place a regular expression is built from a wildcard pattern: from wildcardPieces' escaped pieces only. */
function wildcardCompiled(src: string, flags: string): RegExp {
  return new RegExp(src, flags);
}

export const hasWildcards = (s: string): boolean => /[*?~]/.test(s);

/** A number written in criteria text ("5", "1.5E3", "25%", "1,000", "10/1/2026"), or null. */
export function criteriaNumber(s: string): number | null {
  const trimmed = s.trim();
  if (trimmed === '') return null;
  const t = readTyped(trimmed);
  return typeof t.value === 'number' && !t.formula && !readWithUnit(trimmed) ? t.value : null;
}

/** A cell value as a number for an equality test: numbers, and text that reads as one ("1" matches 1, as in Excel). */
function asNumber(v: Value): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return criteriaNumber(v);
  return null;
}

/** Two numbers compared at 15 significant figures (as compareValues does), rounding them only when they are close enough for that to matter. */
const compareNumbers = (a: number, b: number): number => (Math.abs(a - b) > 1e-13 * (Math.abs(a) + Math.abs(b)) ? a - b : sigFigs15(a) - sigFigs15(b));
const sameNumber = (a: number, b: number): boolean => compareNumbers(a, b) === 0;

/** A condition as Excel's *IF functions read it. */
export function criterion(c: Value): (v: Value) => boolean {
  // a reference to an empty cell means 0
  if (c === null) c = 0;
  if (typeof c === 'number') { const x = c; return (v) => { const n = asNumber(v); return n !== null && sameNumber(n, x); }; }
  if (typeof c === 'boolean') { const x = c; return (v) => v === x; }
  if (isError(c)) { const code = c.code; return (v) => isError(v) && v.code === code; }
  const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(c)!;
  const op = m[1] ?? '', operand = m[2];
  const negate = (f: (v: Value) => boolean) => (op === '<>' ? (v: Value) => !f(v) : f);
  if (operand === '') {
    if (op === '') return (v) => v === null || v === '';
    if (op === '=') return (v) => v === null;
    if (op === '<>') return (v) => v !== null;
    return () => false;
  }
  const n = criteriaNumber(operand);
  if (n !== null) {
    if (op === '' || op === '=' || op === '<>') return negate((v) => { const x = asNumber(v); return x !== null && sameNumber(x, n); });
    return (v) => typeof v === 'number' && compares(op, compareNumbers(v, n));
  }
  const up = operand.toUpperCase();
  if (up === 'TRUE' || up === 'FALSE') {
    const b = up === 'TRUE';
    if (op === '' || op === '=' || op === '<>') return negate((v) => v === b);
    return (v) => typeof v === 'boolean' && compares(op, compareValues(v, b));
  }
  // only an error's own code ("#N/A") asks for errors; other text starting with # ("#101") is ordinary text
  if (EXCEL_ERRORS.includes(up) || up === '#CIRC!' || up === '#BUSY!') {
    if (op === '' || op === '=' || op === '<>') return negate((v) => isError(v) && v.code === up);
  }
  if (op === '' || op === '=' || op === '<>') {
    const re = wildcardRegex(operand);
    return negate((v) => typeof v === 'string' && re.test(v));
  }
  return (v) => typeof v === 'string' && compares(op, compareValues(v, operand));
}

/**
 * Text as a regular expression ignoring capitals compares it, one UTF-16 unit at a time: two
 * texts match (criterion's /^…$/i) when these are the same.
 */
function foldCase(s: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(s)) return s.toUpperCase();
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const up = s[i].toUpperCase();
    out += up.length !== 1 || (s.charCodeAt(i) >= 128 && up.charCodeAt(0) < 128) ? s[i] : up;
  }
  return out;
}

/** What a cell can be found by in an index of a block: its number (text that reads as one too), its text, TRUE or FALSE. */
function cellKeys(v: Value): IndexKey[] {
  if (typeof v === 'boolean') return [v];
  const n = asNumber(v);
  const keys: IndexKey[] = n === null ? [] : [sigFigs15(n)];
  if (typeof v === 'string') keys.push(foldCase(v));
  return keys;
}

/** The one value a condition asks for ("Pd", "=7", TRUE), as cellKeys gives it; undefined for any other condition (">5", "<>x", "P*", blanks, errors). */
function oneValueKey(c: Value): IndexKey | undefined {
  if (c === null) return 0;
  if (typeof c === 'number') return sigFigs15(c);
  if (typeof c === 'boolean') return c;
  if (isError(c) || /^[<>]/.test(c)) return undefined;
  const operand = c.startsWith('=') ? c.slice(1) : c;
  if (operand === '') return undefined;
  const n = criteriaNumber(operand);
  if (n !== null) return sigFigs15(n);
  const up = operand.toUpperCase();
  if (up === 'TRUE' || up === 'FALSE') return up === 'TRUE';
  return up.startsWith('#') || hasWildcards(operand) ? undefined : foldCase(operand);
}

function compares(op: string, c: number): boolean {
  switch (op) {
    case '<': return c < 0;
    case '>': return c > 0;
    case '<=': return c <= 0;
    default: return c >= 0;
  }
}

/** The longest row of each block read: kept, as thousands of formulas count in one (its rows are never changed). */
const widths = new WeakMap<Value[][], number>();
function widthOf(rows: Value[][]): number {
  let w = widths.get(rows);
  if (w === undefined) widths.set(rows, (w = maxOf(rows.map((row) => row.length), 0)));
  return w;
}

/**
 * The cells (row, column within the blocks) where every condition holds, for ranges the same
 * size. `blankRest` counts the cells past what any block holds (all empty) when the conditions
 * hold for empty cells, as COUNTIFS counts them; `rest`: where they hold past what the blocks hold
 * when one is an array worked out from whole columns or rows, one cell for each stretch, with how many it stands for.
 */
function matching(ranges: Block[], conditions: Value[], target: Block | null = null): { cells: [number, number][]; rest: { i: number; j: number; n: number }[]; blankRest: number } {
  const h = ranges[0].h, w = ranges[0].w;
  const tests = conditions.map(criterion);
  // the part held by any range or by the cells to total (a condition on empty cells picks numbers
  // there past the end of an empty condition column, #382)
  const all = target ? [...ranges, target] : ranges;
  const hr = Math.min(h, Math.max(...all.map((r) => r.block.length))), wr = Math.min(w, Math.max(...all.map((r) => widthOf(r.block))));
  const cells: [number, number][] = [];
  // a condition that asks for one value ("Pd", 7): only the cells holding it are gone through, by the shortest such list
  let few: readonly number[] | undefined;
  conditions.forEach((c, k) => {
    const key = oneValueKey(c);
    const list = key === undefined || ranges[k].beyond ? undefined : cellsHolding(ranges[k].block, key, cellKeys);
    if (list && (!few || list.length < few.length)) few = list;
  });
  if (few) {
    for (const p of few) {
      const i = Math.floor(p / MAX_COLS), j = p % MAX_COLS;
      if (i < hr && j < wr && tests.every((t, k) => t(at(ranges[k], i, j)))) cells.push([i, j]);
    }
  } else for (let i = 0; i < hr; i++) for (let j = 0; j < wr; j++) {
    if (tests.every((t, k) => t(at(ranges[k], i, j)))) cells.push([i, j]);
  }
  // (past them an array of whole columns or rows holds one value down each column and along each row, and a range nothing)
  if (all.some((r) => r.beyond)) {
    const rest = pastHeld({ ...ranges[0], beyond: () => null }, hr, wr).filter(({ i, j }) => tests.every((t, k) => t(at(ranges[k], i, j))));
    return { cells, rest, blankRest: rest.reduce((n, x) => n + x.n, 0) };
  }
  return { cells, rest: [], blankRest: tests.every((t) => t(null)) ? h * w - hr * wr : 0 };
}

/** The (range, condition) pairs of a *IFS function from its arguments, checking every range is the size of the first. */
function conditionPairs(args: Arg[], from: number, size: Block | null): { ranges: Block[]; conditions: Value[] } | CellError {
  if ((args.length - from) % 2 !== 0 || args.length - from < 2) return ERR.value('Give each range with its condition: range, condition, range, condition…');
  const ranges: Block[] = [], conditions: Value[] = [];
  for (let i = from; i < args.length; i += 2) {
    const a = args[i];
    if (isError(a)) return a;
    const r = asBlock(a);
    const c = scalar(args[i + 1]);
    const ref = size ?? ranges[0];
    if (ref && (r.h !== ref.h || r.w !== ref.w)) return ERR.value('The ranges must all be the same size');
    ranges.push(r);
    conditions.push(c);
  }
  return { ranges, conditions };
}

type Total = 'sum' | 'average' | 'max' | 'min';

/** The total of the target cells matched (only numbers count; an error among them is the result). */
function total(kind: Total, target: Block, { cells, rest }: ReturnType<typeof matching>): Value {
  let sum = 0, n = 0, best = kind === 'max' ? -Infinity : Infinity;
  for (const [i, j] of cells) {
    const v = at(target, i, j);
    if (isError(v)) return v;
    if (typeof v !== 'number') continue;
    sum += v; n++;
    if (kind === 'max' ? v > best : v < best) best = v;
  }
  for (const { i, j, n: times } of rest) {
    const v = at(target, i, j);
    if (isError(v)) return v;
    if (typeof v !== 'number') continue;
    sum += v * times; n += times;
    if (kind === 'max' ? v > best : v < best) best = v;
  }
  if (kind === 'sum') return sum;
  if (kind === 'average') return n ? sum / n : ERR.div0('No cells meet the condition');
  return n ? best : 0;
}

/** SUMIF(range, condition, [sum range]) and AVERAGEIF: the target is lined up with the range from its top-left cell. */
const oneCondition = (kind: Total): FnDef => ({
  min: 2, max: 3,
  fn: (args, host) => {
    if (!isBlock(args[0])) return isError(args[0]) ? args[0] : ERR.value('The first argument must be a range of cells');
    const range = args[0];
    const c = scalar(args[1]);
    // an empty slot, SUMIF(A1:A9,">0",), is left out. A written "" is not: it is read the same way
    // as a "" from a cell, a sum range of one cell holding no number (SUMIF 0, AVERAGEIF #DIV/0!)
    if (isError(args[2])) return args[2];
    let target = omitted(args, 2) ? range : asBlock(args[2]);
    // Excel reads the sum range from its top-left cell, as large as the range tested
    // (SUMIF(A1:A10,">0",B1) adds B1:B10), however either was given (a reference, a LET name)
    if (target.at && (target.h !== range.h || target.w !== range.w)) {
      const r1 = target.at.r, c1 = target.at.c;
      const R = { r1, c1, r2: Math.min(MAX_ROWS - 1, r1 + range.h - 1), c2: Math.min(MAX_COLS - 1, c1 + range.w - 1) };
      host.sizedRef?.(target.sheet, R);
      target = { block: host.block(target.sheet, R), h: R.r2 - r1 + 1, w: R.c2 - c1 + 1, at: { r: r1, c: c1 }, ...(target.sheet !== undefined ? { sheet: target.sheet } : {}) };
    }
    return total(kind, target, matching([range], [c], target));
  },
});

/** SUMIFS(sum range, range1, condition1, …), and the like. */
const manyConditions = (kind: Total): FnDef => ({
  min: 3, max: 255,
  fn: (args) => {
    if (isError(args[0])) return args[0];
    const target = asBlock(args[0]);
    const p = conditionPairs(args, 1, target);
    if (isError(p)) return p;
    return total(kind, target, matching(p.ranges, p.conditions, target));
  },
});

export const CRITERIA_FUNCTIONS: Record<string, FnDef> = {
  COUNTIF: {
    min: 2, max: 2,
    fn: (args) => {
      if (!isBlock(args[0])) return isError(args[0]) ? args[0] : ERR.value('The first argument must be a range of cells');
      const m = matching([args[0]], [scalar(args[1])]);
      return m.cells.length + m.blankRest;
    },
  },
  COUNTIFS: {
    min: 2, max: 254,
    fn: (args) => {
      const p = conditionPairs(args, 0, null);
      if (isError(p)) return p;
      const m = matching(p.ranges, p.conditions);
      return m.cells.length + m.blankRest;
    },
  },
  SUMIF: oneCondition('sum'),
  AVERAGEIF: oneCondition('average'),
  SUMIFS: manyConditions('sum'),
  AVERAGEIFS: manyConditions('average'),
  MAXIFS: manyConditions('max'),
  MINIFS: manyConditions('min'),
};

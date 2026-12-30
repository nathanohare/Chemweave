// Conditional formatting, as in Excel: cells change their look by their values. Colour scales
// shade from one colour to another across the values, data bars draw a bar as long as the value,
// icon sets put an arrow or light by each value, and highlight rules fill or colour the cells
// that pass a test (greater than, contains, top 10, above average, duplicates, blank, or any
// formula). Rules apply in list order: where two rules set the same thing, the first one wins,
// and a rule marked "stop" keeps the rules below it off the cells it matches.

import type { Range } from './refs';
import { colOf, keyOf, inRange, rowOf, MAX_ROWS, MAX_COLS } from './refs';
import { Value, isError, compareValues, sigFigs15 } from './values';

/** How one end (or the middle) of a scale or bar is set. */
export interface CfValue {
  type: 'min' | 'max' | 'num' | 'percent' | 'percentile' | 'auto';
  value?: number;
}

/** The look a highlight rule gives. */
export interface CfLook {
  fill?: string;
  color?: string;
  /** Bold, italic and underlined: on, off (over a cell that has it on), or left as the cell has it when unset. */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /**
   * From an Excel file: what else its look sets (a number format, borders, strikethrough), as the XML of its
   * dxf's elements by name, not shown here and written back as it was.
   */
  fileLook?: Partial<Record<'font' | 'numFmt' | 'alignment' | 'border' | 'protection', string>>;
  /** From an Excel file: a fill that isn't one plain color (a pattern, a gradient), as its XML, written back while `fill` is the color it came in as (unset: none). */
  fileFill?: { xml: string; fill?: string };
}

export type CfOp = 'gt' | 'ge' | 'lt' | 'le' | 'eq' | 'ne' | 'between' | 'notBetween';
export type IconSetName = 'arrows' | 'lights' | 'marks' | 'flags' | 'stars';

export type CfRule =
  /** Two or three colours spread over the values. */
  | { kind: 'scale'; stops: { at: CfValue; color: string }[] }
  /** A bar as long as the value. */
  | { kind: 'bar'; color: string; gradient?: boolean; min?: CfValue; max?: CfValue; barOnly?: boolean }
  /** Three icons: the top third, middle and bottom (or by the limits given). */
  | { kind: 'icons'; set: IconSetName; reverse?: boolean; limits?: [CfValue, CfValue]; iconOnly?: boolean }
  /** Cells whose value passes a comparison. */
  | { kind: 'cells'; op: CfOp; value: number | string; value2?: number | string; look: CfLook }
  /** Cells whose text contains, starts or ends with some text (ignoring capitals). */
  | { kind: 'text'; op: 'contains' | 'notContains' | 'begins' | 'ends'; text: string; look: CfLook }
  /** The highest or lowest values (a number of them, or a percentage). */
  | { kind: 'top'; n: number; percent?: boolean; bottom?: boolean; look: CfLook }
  /** Values above (or below) the average, `equal` to it too, or further from it than `stdDev` standard deviations. */
  | { kind: 'average'; below?: boolean; equal?: boolean; stdDev?: number; look: CfLook }
  /** Values that appear more than once (or only once). */
  | { kind: 'duplicates'; unique?: boolean; look: CfLook }
  /** Empty cells (or cells with something in them). */
  | { kind: 'blank'; not?: boolean; look: CfLook }
  /** Cells where a formula, written for the range's top-left cell, is true. */
  | { kind: 'formula'; formula: string; look: CfLook };

export interface CondFormat {
  id: number;
  /** The cells it applies to. */
  ranges: Range[];
  rule: CfRule;
  /** Rules below this one don't apply to the cells it matches. */
  stop?: boolean;
}

/** What conditional formatting does to one cell. */
export interface CellLook extends CfLook {
  /** A data bar: where it starts and ends across the cell (0 to 1), and its colour. */
  bar?: { from: number; to: number; color: string; gradient: boolean; negative: boolean };
  /** An icon: the set and its level (0 the lowest, 2 the highest). */
  icon?: { set: IconSetName; level: number };
  /** Show only the bar or icon, not the value. */
  hideValue?: boolean;
}

/** What the rules need from the sheet. */
export interface CfHost {
  value(row: number, col: number): Value;
  /** What tells these cells of text apart: molecules exactly (cell-match.ts), other text ignoring capitals. */
  keyIn?(cells: readonly (readonly [number, number])[], /** The blocks they are of. */ over: readonly Range[]): (row: number, col: number) => string;
  /** The value of a formula for a cell (formula rules), or null when it can't be worked out. */
  formulaAt(formula: string, home: { row: number; col: number }, row: number, col: number): Value;
  /** The cells of a range that hold something, by key, in order; null when they are too much of it for a list to be quicker. */
  usedIn?(r: Range): number[] | null;
}

/** The cell a rule's formula is written for: the top-left corner of all its ranges, whichever is listed first. */
export function ruleHome(ranges: Range[]): { row: number; col: number } {
  return ranges.reduce((h, r) => ({ row: Math.min(h.row, r.r1), col: Math.min(h.col, r.c1) }), { row: Infinity, col: Infinity });
}

/**
 * A rule that a cell (`x`) is between two others, or isn't, as a formula: either of them the lower one. Plain
 * comparisons, which take text and count an empty cell as 0: MIN and MAX leave both out.
 */
export const betweenFormula = (op: 'between' | 'notBetween', x: string, a: string, b: string): string =>
  (op === 'between' ? `=OR(AND(${x}>=${a},${x}<=${b}),AND(${x}>=${b},${x}<=${a}))` : `=AND(OR(${x}<${a},${x}>${b}),OR(${x}<${b},${x}>${a}))`);

let nextId = 1;
export function newCondFormat(ranges: Range[], rule: CfRule, stop?: boolean): CondFormat {
  return { id: nextId++, ranges: ranges.map((r) => ({ ...r })), rule, ...(stop ? { stop } : {}) };
}

/** Keep new ids clear of ones read from a file. */
export function seenCondFormatId(id: number): void {
  // (a damaged file's 1e308 would leave every new rule with the same id)
  if (id >= nextId && Number.isSafeInteger(id + 1)) nextId = id + 1;
}

/** A new id for a rule (one read from a file whose id another rule has). */
export function newCondFormatId(): number {
  return nextId++;
}

// ---------------------------------------------------------------- colours

const hex = (c: string): [number, number, number] => {
  const h = c.replace('#', '');
  const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
};
const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** A colour part-way between two (t from 0 to 1). */
export function mixColour(a: string, b: string, t: number): string {
  const x = hex(a), y = hex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

// ---------------------------------------------------------------- numbers

const numOf = (v: Value): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The p-th percentile (0 to 100) of sorted numbers, as Excel's PERCENTILE.INC works it out. */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const pos = (Math.max(0, Math.min(100, p)) / 100) * (sorted.length - 1);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** The number a scale end stands for, among the range's numbers. */
export function cfPoint(v: CfValue, sorted: number[], fallback: 'min' | 'max'): number {
  const min = sorted[0] ?? 0, max = sorted[sorted.length - 1] ?? 0;
  switch (v.type) {
    case 'min': return min;
    case 'max': return max;
    case 'num': return v.value ?? 0;
    case 'percent': return min + ((v.value ?? 0) / 100) * (max - min);
    case 'percentile': return percentile(sorted, v.value ?? 0);
    default:
      // automatic: bars start at zero where the numbers are all positive (or all negative)
      if (fallback === 'min') return Math.min(0, min);
      return Math.max(0, max);
  }
}

/** The colour of a value on a scale of stops (already worked out as numbers). */
export function scaleColour(x: number, stops: { at: number; color: string }[]): string {
  if (x <= stops[0].at) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (x <= b.at) return b.at === a.at ? b.color : mixColour(a.color, b.color, (x - a.at) / (b.at - a.at));
  }
  return stops[stops.length - 1].color;
}

/** Is a rule's limit TRUE or FALSE (typed so in any case)? */
export const isTrueFalse = (x: string): boolean => /^\s*(?:true|false)\s*$/i.test(x);

/**
 * Does a value pass a comparison? Text compares as text, ignoring capitals. An empty cell counts
 * as 0, as Excel does in conditional formatting, so "not equal to 50" and "less than 20" mark it.
 */
export function passesOp(value: Value, op: CfOp, a: number | string, b?: number | string): boolean {
  // a formula's empty string compares as text, which sorts after every number (Excel's order of
  // text and numbers; still to be confirmed in real Excel for conditional formatting)
  if (isError(value)) return false;
  const v: Value = value === null ? 0 : value;
  // (TRUE or FALSE typed as a limit is that value, as in Excel: the text "TRUE" isn't equal to it, and sorts before it)
  const limit = (x: number | string): number | string | boolean => (typeof x === 'string' && isTrueFalse(x) ? /^true$/i.test(x.trim()) : x);
  const cmp = (typed: number | string) => {
    const x = limit(typed);
    if (typeof x === 'number' && typeof v === 'number') return sigFigs15(v) - sigFigs15(x);
    if (typeof x === 'number' || typeof v === 'number') return typeof v === 'number' ? -1 : 1; // numbers sort before text
    return compareValues(v, x);
  };
  switch (op) {
    case 'gt': return cmp(a) > 0;
    case 'ge': return cmp(a) >= 0;
    case 'lt': return cmp(a) < 0;
    case 'le': return cmp(a) <= 0;
    case 'eq': return cmp(a) === 0;
    case 'ne': return cmp(a) !== 0;
    case 'between': case 'notBetween': {
      // (either of the two can be the lower one, text too)
      const turned = b !== undefined && compareValues(limit(a), limit(b)) > 0, lo = turned ? b! : a, hi = turned ? a : b ?? a;
      const inside = cmp(lo) >= 0 && cmp(hi) <= 0;
      return op === 'between' ? inside : !inside;
    }
  }
}

const textOf = (v: Value): string => (v === null || isError(v) ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
const truthy = (v: Value): boolean => v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && /^true$/i.test(v));

// ---------------------------------------------------------------- working it out

/**
 * The largest range given cell by cell whose empty cells past the ones in use a rule that can
 * mark an empty cell looks at: Blanks, "does not contain" and Cell Value rules only read each
 * cell's value, so they take large ranges (a Cell Value rule only when an empty cell passes it);
 * a formula rule works its formula out for every cell (on every edit), so it takes small ones
 * only, and a larger one stops at the cells in use as before.
 */
const EMPTY_CELLS_CHEAP = 200000;
const EMPTY_CELLS_FORMULA = 10000;

/** Whether workOutLooks cuts a range to the cells in use (see cellsOf). */
const cutToUse = (r: Range, empties: number): boolean => !empties || r.r2 >= MAX_ROWS - 1 || r.c2 >= MAX_COLS - 1 || (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) > empties;

/** The most cells of one range that are each looked at. */
const MANY_CELLS = 2_000_000;

/** Is a range larger than that, once it is cut to the cells in use? */
const tooMany = (r: Range, lastRow: number, lastCol: number, empties: number): boolean =>
  cutToUse(r, empties) && Math.max(0, Math.min(r.r2, lastRow) - r.r1 + 1) * Math.max(0, Math.min(r.c2, lastCol) - r.c1 + 1) > MANY_CELLS;

/** Whether workOutLooks leaves out the empty cells among those in use of some rule that can mark them. */
export const looksUpEmpties = (rules: CondFormat[], lastRow: number, lastCol: number): boolean =>
  rules.some(({ rule, ranges }) => (rule.kind === 'formula' || emptyCellLookOf(rule)) && ranges.some((r) => tooMany(r, lastRow, lastCol, rule.kind === 'formula' ? EMPTY_CELLS_FORMULA : EMPTY_CELLS_CHEAP)));

/**
 * The cells of a list of ranges, cut to the cells in use. With `empties` (the most cells, for a
 * rule that can mark an empty cell), a range given cell by cell (A1:E10, not whole rows or
 * columns) no larger than that is taken whole, so its empty cells past the last one in use count
 * too. (The empty cells past the cut, on whole rows and columns, are emptyCellLook's.)
 * A range still larger than MANY_CELLS then, as a cell far from the others makes it, gives only the cells
 * that hold something; its empty ones are emptyCellLook's too (looksUpEmpties).
 */
function* cellsOf(ranges: Range[], host: CfHost, lastRow: number, lastCol: number, empties = 0): Generator<[number, number]> {
  const seen = new Set<number>();
  for (const r of ranges) {
    const whole = cutToUse(r, empties);
    const r2 = whole ? Math.min(r.r2, lastRow) : r.r2, c2 = whole ? Math.min(r.c2, lastCol) : r.c2;
    const used = host.usedIn && tooMany(r, lastRow, lastCol, empties) ? host.usedIn({ r1: r.r1, c1: r.c1, r2, c2 }) : null;
    if (used) {
      for (const k of used) if (!seen.has(k)) { seen.add(k); yield [rowOf(k), colOf(k)]; }
      continue;
    }
    for (let row = r.r1; row <= r2; row++) {
      for (let col = r.c1; col <= c2; col++) {
        const k = keyOf(row, col);
        if (seen.has(k)) continue;
        seen.add(k);
        yield [row, col];
      }
    }
  }
}

/**
 * The look a rule gives every empty cell alike, or null when it gives an empty cell none (or, for
 * a formula rule, when that depends on the cell): Empty Cells, "does not contain" and a Cell Value
 * rule an empty cell passes (an empty cell counts as 0).
 */
export function emptyCellLookOf(rule: CfRule): CfLook | null {
  switch (rule.kind) {
    case 'blank': return rule.not ? null : rule.look;
    case 'text': return rule.op === 'notContains' && rule.text !== '' ? rule.look : null;
    case 'cells': return passesOp(null, rule.op, rule.value, rule.value2) ? rule.look : null;
    default: return null;
  }
}

/**
 * Whether some rule can mark empty cells on a range workOutLooks cuts to the cells in use (whole
 * rows and columns, and very large ranges): then the empty cells past them are emptyCellLook's.
 */
export function marksEmptyCellsPastUse(rules: CondFormat[]): boolean {
  return rules.some((cf) => (cf.rule.kind === 'formula' ? cf.ranges.some((r) => cutToUse(r, EMPTY_CELLS_FORMULA)) : emptyCellLookOf(cf.rule) && cf.ranges.some((r) => cutToUse(r, EMPTY_CELLS_CHEAP))));
}

/**
 * What the rules do to an empty cell past the cells in use (its row past `lastRow` or its column
 * past `lastCol`), as workOutLooks would if it went on to the end of the sheet: so a rule on whole
 * columns shades the empty cells all the way down, as in Excel, while only the cells drawn are
 * worked out (a formula rule's formula too, for each cell drawn).
 */
export function emptyCellLook(rules: CondFormat[], host: CfHost, row: number, col: number): CellLook | undefined {
  let out: CellLook | undefined;
  for (const cf of rules) {
    if (!cf.ranges.some((r) => inRange(r, row, col))) continue;
    const rule = cf.rule;
    let look: CellLook | null;
    if (rule.kind === 'formula') {
      const home = ruleHome(cf.ranges);
      look = truthy(host.formulaAt(rule.formula, home, row, col)) ? rule.look : null;
    } else look = emptyCellLookOf(rule);
    if (!look) continue;
    // earlier rules win where both set the same thing, as in workOutLooks
    const merged: CellLook = { ...look };
    if (out) for (const [name, v] of Object.entries(out)) if (v !== undefined) (merged as Record<string, unknown>)[name] = v;
    out = merged;
    if (cf.stop) break;
  }
  return out;
}

/**
 * What every rule does to every cell, worked out once for the sheet's values. Keyed by cell.
 * `lastRow` and `lastCol` bound the cells in use (rules on whole columns stop there; the empty
 * cells past them are emptyCellLook's).
 */
export function workOutLooks(rules: CondFormat[], host: CfHost, lastRow: number, lastCol: number): Map<number, CellLook> {
  const out = new Map<number, CellLook>();
  const stopped = new Set<number>();
  for (const cf of rules) {
    const rule0 = cf.rule;
    const empties = emptyCellLookOf(rule0) ? EMPTY_CELLS_CHEAP : rule0.kind === 'formula' ? EMPTY_CELLS_FORMULA : 0;
    const cells = [...cellsOf(cf.ranges, host, lastRow, lastCol, empties)];
    if (!cells.length) continue;
    const values = cells.map(([r, c]) => host.value(r, c));
    const nums = values.map(numOf);
    const sorted = nums.filter((x): x is number => x !== null).sort((a, b) => a - b);
    const home = ruleHome(cf.ranges);
    const rule = cf.rule;

    // what the rule gives each cell (null: nothing)
    let lookFor: (i: number) => CellLook | null;
    switch (rule.kind) {
      case 'scale': {
        const stops = rule.stops.map((s, i) => ({ at: cfPoint(s.at, sorted, i === 0 ? 'min' : 'max'), color: s.color }));
        lookFor = (i) => (nums[i] === null ? null : { fill: scaleColour(nums[i]!, stops) });
        break;
      }
      case 'bar': {
        const lo = cfPoint(rule.min ?? { type: 'auto' }, sorted, 'min');
        const hi = cfPoint(rule.max ?? { type: 'auto' }, sorted, 'max');
        const span = hi - lo || 1;
        // the axis: where zero falls when the bars reach both sides of it
        const zero = lo < 0 && hi > 0 ? -lo / span : lo >= 0 ? 0 : 1;
        lookFor = (i) => {
          const x = nums[i];
          if (x === null) return null;
          const at = Math.max(0, Math.min(1, (x - lo) / span));
          // (at least a sliver, inside the cell, on its own side of the axis)
          let from = Math.min(zero, at), to = Math.max(zero, at);
          if (to - from < 0.02) {
            if (x < 0) { to = Math.max(to, 0.02); from = to - 0.02; }
            else { from = Math.min(from, 0.98); to = from + 0.02; }
          }
          return { bar: { from, to, color: rule.color, gradient: rule.gradient !== false, negative: x < 0 }, hideValue: rule.barOnly };
        };
        break;
      }
      case 'icons': {
        const [a, b] = rule.limits ?? [{ type: 'percent', value: 33 }, { type: 'percent', value: 67 }];
        const t1 = cfPoint(a, sorted, 'min'), t2 = cfPoint(b, sorted, 'max');
        lookFor = (i) => {
          const x = nums[i];
          if (x === null) return null;
          let level = x >= t2 ? 2 : x >= t1 ? 1 : 0;
          if (rule.reverse) level = 2 - level;
          return { icon: { set: rule.set, level }, hideValue: rule.iconOnly };
        };
        break;
      }
      case 'cells':
        lookFor = (i) => (passesOp(values[i], rule.op, rule.value, rule.value2) ? rule.look : null);
        break;
      case 'text': {
        const t = rule.text.toLowerCase();
        lookFor = (i) => {
          const s = textOf(values[i]).toLowerCase();
          const hit = rule.op === 'contains' ? s.includes(t) : rule.op === 'notContains' ? !s.includes(t) : rule.op === 'begins' ? s.startsWith(t) : s.endsWith(t);
          return hit ? rule.look : null;
        };
        break;
      }
      case 'top': {
        const count = rule.percent ? Math.max(1, Math.floor((sorted.length * rule.n) / 100)) : Math.max(1, Math.floor(rule.n));
        const cut = rule.bottom ? sorted[Math.min(count, sorted.length) - 1] : sorted[Math.max(0, sorted.length - count)];
        lookFor = (i) => (nums[i] !== null && cut !== undefined && (rule.bottom ? nums[i]! <= cut : nums[i]! >= cut) ? rule.look : null);
        break;
      }
      case 'average': {
        const mean = sorted.reduce((s, x) => s + x, 0) / (sorted.length || 1);
        // (of all the cells, so the population's: the standard, ECMA-376 Part 1, 18.3.1.10 stdDev, doesn't say which)
        const sd = rule.stdDev ? Math.sqrt(sorted.reduce((s, x) => s + (x - mean) ** 2, 0) / (sorted.length || 1)) * rule.stdDev : 0;
        const cut = rule.below ? mean - sd : mean + sd;
        lookFor = (i) => (nums[i] !== null && ((rule.below ? nums[i]! < cut : nums[i]! > cut) || (!!rule.equal && !rule.stdDev && nums[i] === cut)) ? rule.look : null);
        break;
      }
      case 'duplicates': {
        const counts = new Map<string, number>();
        const keyOfValue = (v: Value) => (v === null || v === '' || isError(v) ? null : typeof v === 'string' ? 's' + v.toLowerCase() : typeof v + String(typeof v === 'number' ? sigFigs15(v) : v));
        // (text and drawings by the rule Remove Duplicates has: c1ccccc1 is not C1CCCCC1, nor cisplatin transplatin)
        const textCells = cells.filter((_, i) => typeof values[i] === 'string' && values[i] !== '');
        const own = textCells.length && host.keyIn ? host.keyIn(textCells, cf.ranges) : null;
        const keys = values.map((v, i) => { const k = keyOfValue(v); return own && k !== null && typeof v === 'string' ? `s${own(cells[i][0], cells[i][1])}` : k; });
        for (const k of keys) if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1);
        lookFor = (i) => {
          const k = keys[i];
          if (k === null) return null;
          const dup = counts.get(k)! > 1;
          return (rule.unique ? !dup : dup) ? rule.look : null;
        };
        break;
      }
      case 'blank':
        lookFor = (i) => {
          const empty = values[i] === null || (typeof values[i] === 'string' && !(values[i] as string).trim());
          return (rule.not ? !empty : empty) ? rule.look : null;
        };
        break;
      case 'formula':
        lookFor = (i) => (truthy(host.formulaAt(rule.formula, home, cells[i][0], cells[i][1])) ? rule.look : null);
        break;
    }

    cells.forEach(([r, c], i) => {
      const k = keyOf(r, c);
      if (stopped.has(k)) return;
      const look = lookFor(i);
      if (!look) return;
      const had = out.get(k);
      // earlier rules win where both set the same thing (a thing an earlier rule left unset,
      // such as a data bar's hideValue with Show Bar Only off, doesn't take a later rule's)
      const merged: CellLook = { ...look };
      if (had) for (const [name, v] of Object.entries(had)) if (v !== undefined) (merged as Record<string, unknown>)[name] = v;
      out.set(k, merged);
      if (cf.stop) stopped.add(k);
    });
  }
  return out;
}

/** The rules that apply to a cell. */
export function rulesAt(rules: CondFormat[], row: number, col: number): CondFormat[] {
  return rules.filter((cf) => cf.ranges.some((r) => inRange(r, row, col)));
}

// ---------------------------------------------------------------- ready-made rules, as Excel offers them

/** Excel's ready-made highlight formats, by Excel's names (a red border isn't one of the things a rule can set here). */
export const PRESET_LOOKS: { name: string; look: CfLook }[] = [
  { name: 'Light Red Fill with Dark Red Text', look: { fill: '#ffc7ce', color: '#9c0006' } },
  { name: 'Yellow Fill with Dark Yellow Text', look: { fill: '#ffeb9c', color: '#9c5700' } },
  { name: 'Green Fill with Dark Green Text', look: { fill: '#c6efce', color: '#006100' } },
  { name: 'Light Red Fill', look: { fill: '#ffc7ce' } },
  { name: 'Red Text', look: { color: '#9c0006' } },
];

/** Excel's ready-made colour scales (low, middle, high). */
export const PRESET_SCALES: { name: string; colors: string[] }[] = [
  { name: 'Green – yellow – red', colors: ['#63be7b', '#ffeb84', '#f8696b'] },
  { name: 'Red – yellow – green', colors: ['#f8696b', '#ffeb84', '#63be7b'] },
  { name: 'Green – white – red', colors: ['#63be7b', '#fcfcff', '#f8696b'] },
  { name: 'Red – white – green', colors: ['#f8696b', '#fcfcff', '#63be7b'] },
  { name: 'Blue – white – red', colors: ['#5a8ac6', '#fcfcff', '#f8696b'] },
  { name: 'Red – white – blue', colors: ['#f8696b', '#fcfcff', '#5a8ac6'] },
  { name: 'White – red', colors: ['#fcfcff', '#f8696b'] },
  { name: 'White – green', colors: ['#fcfcff', '#63be7b'] },
  { name: 'White – blue', colors: ['#fcfcff', '#5a8ac6'] },
  { name: 'Yellow – green', colors: ['#ffef9c', '#63be7b'] },
];

/** Excel's ready-made data bar colours. */
export const PRESET_BARS: { name: string; color: string }[] = [
  { name: 'Blue', color: '#638ec6' },
  { name: 'Green', color: '#63c384' },
  { name: 'Red', color: '#ff555a' },
  { name: 'Orange', color: '#ffb628' },
  { name: 'Light blue', color: '#008aef' },
  { name: 'Purple', color: '#d6007b' },
];

/** A colour scale rule from a list of two or three colours. */
export function scaleRule(colors: string[]): CfRule {
  const stops = colors.length >= 3
    ? [{ at: { type: 'min' as const }, color: colors[0] }, { at: { type: 'percentile' as const, value: 50 }, color: colors[1] }, { at: { type: 'max' as const }, color: colors[2] }]
    : [{ at: { type: 'min' as const }, color: colors[0] }, { at: { type: 'max' as const }, color: colors[1] }];
  return { kind: 'scale', stops };
}

/** A short description of a rule, for the rules list. */
export function describeRule(rule: CfRule): string {
  const OPS: Record<CfOp, string> = { gt: 'greater than', ge: 'at least', lt: 'less than', le: 'at most', eq: 'equal to', ne: 'not equal to', between: 'between', notBetween: 'not between' };
  switch (rule.kind) {
    case 'scale': return `Color scale (${rule.stops.length} colors)`;
    case 'bar': return 'Data bar';
    case 'icons': return `Icons: ${ICON_SETS[rule.set]}`;
    case 'cells': return `Value ${OPS[rule.op]} ${rule.value}${rule.value2 !== undefined && (rule.op === 'between' || rule.op === 'notBetween') ? ` and ${rule.value2}` : ''}`;
    case 'text': return `Text ${rule.op === 'contains' ? 'contains' : rule.op === 'notContains' ? 'does not contain' : rule.op === 'begins' ? 'begins with' : 'ends with'} "${rule.text}"`;
    case 'top': return `${rule.bottom ? 'Bottom' : 'Top'} ${rule.n}${rule.percent ? '%' : ''}`;
    case 'average': return rule.stdDev ? `${rule.stdDev} standard deviation${rule.stdDev === 1 ? '' : 's'} ${rule.below ? 'below' : 'above'} average`
      : rule.equal ? `Equal to or ${rule.below ? 'below' : 'above'} average` : `${rule.below ? 'Below' : 'Above'} average`;
    case 'duplicates': return rule.unique ? 'Unique values' : 'Duplicate values';
    case 'blank': return rule.not ? 'Non-blank cells' : 'Empty cells';
    case 'formula': return `Formula: ${rule.formula}`;
  }
}

/** Is this cell's value a number the rule is about? (For hiding values that aren't shown.) */
export const lookHidesValue = (l: CellLook | undefined): boolean => !!l?.hideValue;

// re-exported for the view's icon drawing
export const ICON_SETS: Record<IconSetName, string> = {
  arrows: '3 arrows', lights: '3 traffic lights', marks: '3 symbols (✓ ! ✗)', flags: '3 flags', stars: '3 stars',
};

// Formulas written once for many cells: a property column's (written for its first row), a
// conditional formatting rule's and a data validation rule's (written for the first cell of what
// they are on). Each cell reads the formula moved to it, so when the cells it points at move
// (Cut and Paste) or some of its own rows go, the formula can't be changed as a cell's own
// is: only the cells whose reading of it is touched change, and the rest keep reading what they did.

import { pushAll } from '../io/min-max';
import { adjustRef, formulaRefs, mapRefs, nameRefAt, qualifyRefs, nameFormulaAt, shiftFormula, shiftRef, type RefToken, type SheetChange } from './formula';
import { MAX_COLS, MAX_ROWS, rangeMinus, rangesOverlap, type CellRef, type Range } from './refs';
import { qualifyNames } from './names';
import { newCondFormatId, type CondFormat } from './conditional';
import { newValidationId, type Validation } from './validation';

/** A block of a sheet moved by Cut and Paste, `dr` rows down and `dc` columns across (`to`: onto the sheet of that name, where the names `names` says yes to mean something else). */
export interface BlockMove { sheet: string; from: Range; dr: number; dc: number; to?: string; names?: (name: string) => boolean }

type Place = { row: number; col: number };

/** Rows or columns, from the first to the last. */
type Span = [from: number, to: number];

/** The rows (columns) of `spans` whose cell `by` further on lies from `from` to `to`; `round`: with the sheet's last one before its first. */
function spansReading(spans: Span[], from: number, to: number, by: number, max: number, round: boolean): Span[] {
  const at = round ? [-max, 0, max] : [0];
  return spans.flatMap(([a, b]) => at.map((k): Span => [Math.max(a, from - by + k), Math.min(b, to - by + k)])).filter(([a, b]) => a <= b);
}

/** The cells reading the formula (written for `home`) for which this reference lies in the moved block. `round`: a rule's, whose references go round the sheet's edges. */
function followsFor(r: RefToken, on: string, home: Place, mv: BlockMove, round: boolean): Range[] {
  if (r.broken || (r.sheet ?? on).toLowerCase() !== mv.sheet.toLowerCase()) return [];
  const B = mv.from;
  let rows: Span[] = [[0, MAX_ROWS - 1]], cols: Span[] = [[0, MAX_COLS - 1]];
  if (r.kind === 'cols' && !(B.r1 === 0 && B.r2 >= MAX_ROWS - 1)) return [];
  for (const c of r.b ? [r.a, r.b] : [r.a]) {
    if (r.kind !== 'cols') {
      if (c.absRow) { if (c.row < B.r1 || c.row > B.r2) return []; }
      else rows = spansReading(rows, B.r1, B.r2, c.row - home.row, MAX_ROWS, round);
    }
    if (c.absCol) { if (c.col < B.c1 || c.col > B.c2) return []; }
    else cols = spansReading(cols, B.c1, B.c2, c.col - home.col, MAX_COLS, round);
  }
  return rows.flatMap(([r1, r2]) => cols.map(([c1, c2]): Range => ({ r1, c1, r2, c2 })));
}

/** Cells reading a formula alike: the same of its references (by their order in it) follow the moved block. */
export interface FollowPart { ranges: Range[]; follows: Set<number> }

// duplicate-ok: accessibility.ts's boxOf puts one shape's corners in order; this is what two ranges share
const overlap = (a: Range, b: Range): Range => ({ r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1), r2: Math.min(a.r2, b.r2), c2: Math.min(a.c2, b.c2) });

/** The cells of `ranges` parted by which references of the formula (written for `home`) follow the block; the cells none of whose do come first. `round` as followIn's. */
export function followParts(refs: RefToken[], on: string, home: Place, ranges: Range[], mv: BlockMove, round = false): FollowPart[] {
  let parts: FollowPart[] = ranges.length ? [{ ranges, follows: new Set() }] : [];
  refs.forEach((r, i) => {
    const areas = followsFor(r, on, home, mv, round);
    if (!areas.length) return;
    parts = parts.flatMap((p) => {
      const inside = areas.flatMap((area) => p.ranges.filter((x) => rangesOverlap(x, area)).map((x) => overlap(x, area)));
      if (!inside.length) return [p];
      const rest = areas.reduce((left, area) => left.flatMap((x) => rangeMinus(x, area)), p.ranges);
      return [...(rest.length ? [{ ranges: rest, follows: p.follows }] : []), { ranges: inside, follows: new Set([...p.follows, i]) }];
    });
  });
  return parts.sort((a, b) => a.follows.size - b.follows.size);
}

/** A formula with the references numbered in `follows` (the first is `from`) moved with the block, once it is copied `down` rows and `across` columns (`round`: a rule's, whose references go round the sheet's edges). */
export function followIn(text: string, follows: Set<number>, mv: BlockMove, from = 0, down = 0, across = 0, round = false): string {
  if (!follows.size) return (round ? nameFormulaAt : shiftFormula)(text, down, across);
  let i = from;
  const move = (c: CellRef): CellRef => ({ ...c, row: c.row + mv.dr, col: c.col + mv.dc });
  return mapRefs(text, (r0) => {
    const r = (round ? nameRefAt : shiftRef)(r0, down, across);
    return follows.has(i++) && !r.broken ? { ...r, ...(mv.to !== undefined ? { sheet: mv.to } : {}), a: move(r.a), ...(r.b ? { b: move(r.b) } : {}) } : r;
  });
}

// ---------------------------------------------------------------- rules on ranges

/** What the two kinds of rules differ in: where their formulas are written for, and which they have. */
export interface Kind<T extends { ranges: Range[] }> {
  home(ranges: Range[]): Place;
  /** The rule with each of its formulas (each starting with =) passed through `fn`. */
  map(rule: T, fn: (f: string) => string): T;
  fresh(rule: T): T;
  /** Pasted on more cells of its sheet it goes on being one rule. */
  spreads?: true;
}

/** `fn` for a formula stored with or without its =. */
const through = (t: string, fn: (f: string) => string): string => {
  const s = t.trim();
  if (s.startsWith('=')) return s.length > 1 ? fn(s) : t;
  const out = fn('=' + s);
  return out === '=' + s ? t : out.slice(1);
};

export const CONDITIONAL: Kind<CondFormat> = {
  // (written for the top-left corner of everything the rule is on, as it is worked out)
  home: (rs) => rs.reduce((h, r) => ({ row: Math.min(h.row, r.r1), col: Math.min(h.col, r.c1) }), { row: Infinity, col: Infinity }),
  map: (cf, fn) => {
    if (cf.rule.kind !== 'formula') return cf;
    const formula = through(cf.rule.formula, fn);
    return formula === cf.rule.formula ? cf : { ...cf, rule: { ...cf.rule, formula } };
  },
  fresh: (cf) => ({ ...cf, id: newCondFormatId() }),
  spreads: true,
};

export const VALIDATION: Kind<Validation> = {
  home: (rs) => ({ row: rs[0].r1, col: rs[0].c1 }),
  map: (v, fn) => {
    const f = (t: string | undefined) => (t && (t.trim().startsWith('=') || v.kind === 'custom') ? through(t, fn) : t);
    const value1 = f(v.value1), value2 = f(v.value2);
    return value1 === v.value1 && value2 === v.value2 ? v : { ...v, value1, value2 };
  },
  fresh: (v) => ({ ...v, id: newValidationId() }),
};

const textsOf = <T extends { ranges: Range[] }>(kind: Kind<T>, rule: T): string[] => {
  const out: string[] = [];
  kind.map(rule, (f) => { out.push(f); return f; });
  return out;
};

/** A rule on other cells, its formulas written again for the first of them, so each cell still reads what it did. */
export function onRanges<T extends { ranges: Range[] }>(kind: Kind<T>, rule: T, ranges: Range[]): T {
  const a = kind.home(rule.ranges), b = kind.home(ranges);
  return { ...kind.map(rule, (f) => nameFormulaAt(f, b.row - a.row, b.col - a.col)), ranges };
}

/** Do two rules say the same, their formulas read on the second one's cells? */
export const readsAlike = <T extends { ranges: Range[] }>(kind: Kind<T>, a: T, b: T): boolean => JSON.stringify({ ...onRanges(kind, a, b.ranges), ranges: 0 }) === JSON.stringify({ ...b, ranges: 0 });

/** A rule taken off a block of cells (null when it was on no others). */
export function ruleOutside<T extends { ranges: Range[] }>(kind: Kind<T>, rule: T, block: Range): T | null {
  if (!rule.ranges.some((r) => rangesOverlap(r, block))) return rule;
  const ranges = rule.ranges.flatMap((r) => rangeMinus(r, block));
  return ranges.length ? onRanges(kind, rule, ranges) : null;
}

/**
 * A sheet's rules after a block was moved. Rules' formulas follow the cells they read; with
 * `carry`, the rules on the block's own cells go with it: `gone` holds those for another sheet
 * (they stay in `rules`, on their new cells, when the block moved on this one), and rules on the
 * cells moved over (`onto`) come off them, as in Excel.
 */
export function moveRules<T extends { ranges: Range[] }>(kind: Kind<T>, list: T[], on: string, mv: BlockMove, carry: { leaves: boolean; onto?: Range } | null): { rules: T[]; gone: T[] } {
  const rules: T[] = [], gone: T[] = [];
  for (const rule of list) {
    const home = kind.home(rule.ranges);
    const texts = textsOf(kind, rule), counts = texts.map((t) => formulaRefs(t).length);
    const refs = texts.flatMap((t) => formulaRefs(t));
    /** The rule for some of its cells, the references that follow the block moved with it. */
    const part = (p: FollowPart): T => {
      let n = 0, from = 0;
      const b = kind.home(p.ranges);
      // (written for its own cells and moved in one go: a reference that runs off the sheet for them is
      // #REF! once written, which would no longer be counted among the references)
      const next = kind.map(rule, (f) => { const out = followIn(f, p.follows, mv, from, b.row - home.row, b.col - home.col, true); from += counts[n++]; return out; });
      return { ...next, ranges: p.ranges };
    };
    const leaving = carry?.leaves ? rule.ranges.filter((r) => rangesOverlap(r, mv.from)).map((r) => overlap(r, mv.from)) : [];
    const staying = leaving.length ? rule.ranges.flatMap((r) => rangeMinus(r, mv.from)) : rule.ranges;
    const parts = followParts(refs, on, home, staying, mv, true);
    let stay = parts.length === 1 && !parts[0].follows.size && !leaving.length ? [rule] : parts.map(part);
    if (carry?.onto) stay = stay.flatMap((x) => ruleOutside(kind, x, carry.onto!) ?? []);
    for (const p of followParts(refs, on, home, leaving, mv, true)) {
      let moved = part(p);
      if (mv.to !== undefined) moved = kind.map(moved, (f) => qualifyNames(qualifyRefs(f, mv.sheet), mv.sheet, mv.names ?? (() => false)));
      moved = { ...moved, ranges: moved.ranges.map((r) => ({ r1: r.r1 + mv.dr, c1: r.c1 + mv.dc, r2: r.r2 + mv.dr, c2: r.c2 + mv.dc })) };
      if (mv.to !== undefined) { gone.push(kind.fresh(moved)); continue; }
      // (one rule still, when its cells in their new place read it as the others do)
      const main = stay[0];
      if (main) {
        const both = onRanges(kind, main, [...main.ranges, ...moved.ranges]);
        const off = (x: T) => textsOf(kind, x).flatMap((t) => formulaRefs(t)).some((r) => r.broken);
        if ((!off(both) || off(main)) && textsOf(kind, onRanges(kind, both, moved.ranges)).join('\n') === textsOf(kind, moved).join('\n')) { stay = [both, ...stay.slice(1)]; continue; }
      }
      stay.push(moved);
    }
    pushAll(rules, stay.map((x, i) => (i ? kind.fresh(x) : x)));
  }
  return { rules, gone };
}

// ---------------------------------------------------------------- rows and columns put in or taken out

/**
 * A formula written for the first of many cells (`first` to `last` along the change, both still
 * there after it, on the changed sheet) after rows or columns go in or out. A
 * relative reference whose cell went only for the first of them is kept as the last of them reads
 * it, so one row deleted doesn't make the formula #REF! for every row. `round`: a rule's, whose references go round the
 * sheet's edges (=A1048576 in row 1 is the cell above).
 */
export function adjustTemplate(text: string, on: string, ch: SheetChange, first: number, last: number, round = false): string {
  const key = ch.axis === 'row' ? 'row' : 'col', abs = ch.axis === 'row' ? 'absRow' : 'absCol';
  const limit = (ch.axis === 'row' ? MAX_ROWS : MAX_COLS) - 1;
  const by = (r: RefToken, d: number): RefToken => ({ ...r, a: { ...r.a, [key]: r.a[key] + d }, ...(r.b ? { b: { ...r.b, [key]: r.b[key] + d } } : {}) });
  /** Past the first row (column), from the sheet's last one back. */
  const wrapped = (r: RefToken): RefToken => { const back = (c: CellRef): CellRef => ({ ...c, [key]: c[key] < 0 ? c[key] + limit + 1 : c[key] }); return { ...r, a: back(r.a), ...(r.b ? { b: back(r.b) } : {}) }; };
  /** Where one of the formula's own cells is afterwards (null: taken out). */
  const now = (p: number) => (p < ch.at ? p : p < ch.at - ch.count ? null : p + ch.count);
  return mapRefs(text, (r) => {
    const a = adjustRef(r, on, ch);
    const corners = r.b ? [r.a, r.b] : [r.a];
    // (round the edge for the first of them, the cell above for all the others: as far from its own cell as before)
    const round1 = (c: CellRef): boolean => c[key] - first > limit / 2 && c[key] + last - first > limit;
    if (round && !r.broken && last > first && (r.sheet ?? on).toLowerCase() === ch.sheet.toLowerCase() && r.kind !== (ch.axis === 'row' ? 'cols' : 'rows') && corners.every((c) => !c[abs]) && corners.some(round1)) {
      const here = now(first);
      if (here === null) return a;
      const moved = (c: CellRef): CellRef => ({ ...c, [key]: c[key] - (round1(c) ? limit + 1 : 0) + here - first });
      return wrapped({ ...r, a: moved(r.a), ...(r.b ? { b: moved(r.b) } : {}) });
    }
    // (a rule's rolling range that has lost an end for the first of them has it still for the others: =SUM(A1:A2) of A2 with row 1 deleted)
    const short = round && !!r.b && corners.some((c) => now(c[key]) === null);
    if (ch.count > 0 || !(a.broken || short) || r.broken || corners.some((c) => c[abs])) return a;
    const far = Math.min(last - first, limit - Math.max(...corners.map((c) => c[key])));
    const there = now(first + far), here = now(first);
    if (far <= 0 || there === null || here === null) return a;
    const seen = adjustRef(by(r, far), on, ch);
    if (seen.broken) return a;
    const out = by(seen, here - there);
    return out.a[key] < 0 || (out.b && out.b[key] < 0) ? (round ? wrapped(out) : a) : out;
  });
}

/** Rows or columns of a sheet moved, in one or many places at once: from which ones on they move another way, and where a reference (of a formula on sheet `on`) goes. */
export interface LineMoves { sheet: string; axis: 'row' | 'col'; cuts: number[]; ref: (r: RefToken, on: string) => RefToken }

/** Rows or columns put in or taken out at one place, as LineMoves. */
export const changeOf = (ch: SheetChange): LineMoves => ({ sheet: ch.sheet, axis: ch.axis, cuts: ch.count < 0 ? [ch.at, ch.at - ch.count] : [ch.at], ref: (r, on) => adjustRef(r, on, ch) });

/**
 * A rule on another sheet than the changed one, after rows or columns go in or out there: its own
 * cells stay, so the ones that read past the change read further on, the ones that read what was
 * taken out read #REF!, and the others stay as they were. The rule is parted where that changes.
 */
export function adjustRuleElsewhere<T extends { ranges: Range[] }>(kind: Kind<T>, rule: T, on: string, ch: LineMoves): T[] {
  const row = ch.axis === 'row', key = row ? 'row' : 'col', abs = row ? 'absRow' : 'absCol';
  const home = kind.home(rule.ranges), max = row ? MAX_ROWS : MAX_COLS;
  // the first of the rule's own rows (or columns) from which on a corner of a reference is at the change, or past what was taken out
  const cuts = new Set<number>();
  let reads = false;
  for (const r of textsOf(kind, rule).flatMap((t) => formulaRefs(t))) {
    if (r.broken || (r.sheet ?? on).toLowerCase() !== ch.sheet.toLowerCase()) continue;
    reads = true;
    if (r.kind === (row ? 'cols' : 'rows')) continue;
    for (const c of r.b ? [r.a, r.b] : [r.a]) {
      if (c[abs]) continue;
      for (const at of ch.cuts) cuts.add(home[key] + at - c[key]);
      // (round the edge for its first cells: from the one that reads the first row on, the rows after it are read)
      if (c[key] - home[key] > max / 2) for (const at of [0, ...ch.cuts]) cuts.add(home[key] + max + at - c[key]);
    }
  }
  if (!reads) return [rule];
  const edges = [-Infinity, ...[...cuts].sort((a, b) => a - b), Infinity];
  const parts: T[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const band: Range = row
      ? { r1: Math.max(0, edges[i]), c1: 0, r2: Math.min(MAX_ROWS, edges[i + 1]) - 1, c2: MAX_COLS - 1 }
      : { r1: 0, c1: Math.max(0, edges[i]), r2: MAX_ROWS - 1, c2: Math.min(MAX_COLS, edges[i + 1]) - 1 };
    if (band.r1 > band.r2 || band.c1 > band.c2) continue;
    const ranges = rule.ranges.filter((r) => rangesOverlap(r, band)).map((r) => overlap(r, band));
    if (!ranges.length) continue;
    const at = onRanges(kind, rule, ranges), from = kind.home(ranges)[key];
    // (a cell read round the edge, the sheet's last rows, stays the one so far above when it is pushed off)
    const part = kind.map(at, (f) => mapRefs(f, (r) => { const x = ch.ref(r, on); return x.broken && !r.broken && !r.b && !r.a[abs] && r.a[key] - from > max / 2 ? r : x; }));
    // (joined with the part before where both read alike)
    const last = parts[parts.length - 1];
    if (last && textsOf(kind, onRanges(kind, last, ranges)).join('\n') === textsOf(kind, part).join('\n')) {
      parts[parts.length - 1] = onRanges(kind, last, joined([...last.ranges, ...ranges]));
    } else parts.push(part);
  }
  if (parts.length === 1) return [onRanges(kind, parts[0], rule.ranges)];
  return parts.map((x, i) => (i ? kind.fresh(x) : x));
}

/** Ranges with those that meet edge to edge, as wide or as tall as each other, made one. */
function joined(list: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of list) {
    const i = out.findIndex((x) => (x.c1 === r.c1 && x.c2 === r.c2 && x.r2 + 1 === r.r1) || (x.r1 === r.r1 && x.r2 === r.r2 && x.c2 + 1 === r.c1));
    if (i < 0) out.push(r); else out[i] = { ...out[i], r2: r.r2, c2: r.c2 };
  }
  return out;
}

/** Where a rule is after the change: its formulas written for its first cell left, then kept right for all of them (null: none left). */
export function adjustRule<T extends { ranges: Range[] }>(kind: Kind<T>, rule: T, on: string, ch: SheetChange, moveRange: (r: Range) => Range | null): T | null {
  const row = ch.axis === 'row';
  const end = ch.at - ch.count - 1;
  const kept = rule.ranges.flatMap((r) => { const m = moveRange(r); return m ? [{ r, m }] : []; });
  if (!kept.length) return null;
  const ranges = kept.map((x) => x.m);
  // (the cells still there, where they were: a range starting in the part taken out starts after it)
  const left = kept.map(({ r }) => (ch.count > 0 ? r : row
    ? { ...r, r1: r.r1 >= ch.at && r.r1 <= end ? end + 1 : r.r1, r2: r.r2 >= ch.at && r.r2 <= end ? ch.at - 1 : r.r2 }
    : { ...r, c1: r.c1 >= ch.at && r.c1 <= end ? end + 1 : r.c1, c2: r.c2 >= ch.at && r.c2 <= end ? ch.at - 1 : r.c2 }));
  const home = kind.home(left);
  const first = row ? home.row : home.col;
  const last = left.reduce((m, r) => Math.max(m, row ? r.r2 : r.c2), first);
  return { ...kind.map(onRanges(kind, rule, left), (f) => adjustTemplate(f, on, ch, first, last, true)), ranges };
}

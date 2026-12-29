// Putting a figure preflight's findings right (see preflight.ts): text that would print too small
// is made just big enough, lines too thin just thick enough, and text in fonts the journal does
// not take is changed to Arial. Findings are places on the drawing (with the size of the text or
// line found there), so each fix works out which captions, atom labels, arrows and shapes those
// places belong to. Each is one undo step. (Make It Fit scales the drawing in the editor.)

import type { Doc, Shape, TableData, TextRun } from './model';
import { layoutTable, NOTE_SCALE, tableSize, type PlacedText, type TableLayout } from './table';
import type { Rect } from './geom';
import { plainMeasure } from './chem/reaction';
import { setLabelFont } from './editor/label-font';
import { repeatLabelPlace } from './chem/polymer';
import { arialWidth } from './text-metrics';
import type { PreflightFix, PreflightIssue, PreflightResult } from './preflight';
import { pushAll } from './io/min-max';

export interface FixContext {
  /** Where a caption's text is drawn. */
  captionBox(id: number): Rect;
  /** Where a shape is drawn. */
  shapeBox(id: number): Rect;
  /** Where an atom's label is drawn, piece by piece (its subscripts too). Worked out from Arial's widths when left out. */
  atomBoxes?(id: number): Rect[];
  /** How a table is laid out. Worked out from Arial's widths when left out. */
  tableLayout?(t: TableData): TableLayout;
}

const overlaps = (a: Rect, b: Rect) => a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
const grow = (r: Rect, d: number): Rect => ({ x1: r.x1 - d, y1: r.y1 - d, x2: r.x2 + d, y2: r.y2 + d });
const round2 = (v: number) => Math.ceil(v * 100) / 100;

/** The biggest factor the places inside `box` need (want ÷ the size there), or 1. */
function needIn(box: Rect, where: Rect[], sizes: number[], want: number): number {
  let f = 1;
  where.forEach((r, i) => { if (sizes[i] > 0 && overlaps(r, box)) f = Math.max(f, want / sizes[i]); });
  return f;
}

/** The biggest factor the places not `used` yet over any of `labels` need (of about `size`, when given), marking them used; or 1. */
function labelNeed(where: Rect[], sizes: number[], want: number, labels: Rect[], used: Set<number>, size?: number): number {
  let f = 1;
  where.forEach((r, i) => {
    if (used.has(i) || !(sizes[i] > 0) || (size !== undefined && Math.abs(sizes[i] - size) > 0.02)) return;
    const near = grow(r, 1);
    if (!labels.some((b) => overlaps(near, b))) return;
    used.add(i);
    f = Math.max(f, want / sizes[i]);
  });
  return f;
}

/** Runs made bigger by `f` (runs with no size take `base`, the size they are drawn at, first). */
const bigger = (runs: TextRun[], f: number, base: number): TextRun[] => runs.map((r) => ({ ...r, size: round2((r.size ?? base) * f) }));

/** The middle of each place found, by how far down it is, so a table's cell looks only at those beside it. */
type Middles = { i: number; x: number; y: number }[];
const middlesOf = (where: Rect[]): Middles => where.map((r, i) => ({ i, x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 })).filter((m) => !Number.isNaN(m.y)).sort((a, b) => a.y - b.y);
/** The places (by number) whose middle is in a box. */
function middlesIn(middles: Middles, box: Rect): number[] {
  let lo = 0, hi = middles.length;
  // bounded: halved each time
  while (lo < hi) { const mid = (lo + hi) >> 1; if (middles[mid].y < box.y1) lo = mid + 1; else hi = mid; }
  const out: number[] = [];
  for (let k = lo; k < middles.length && middles[k].y <= box.y2; k++) if (middles[k].x >= box.x1 && middles[k].x <= box.x2) out.push(middles[k].i);
  return out;
}

/** A table whose text in the places found (`middles`) is made just big enough, cell by cell, with the box it then takes; null when none of them is in it. */
function enlargeTable(s: Shape, t: TableData, base: number, sizes: number[], want: number, layout: (t: TableData) => TableLayout, used: Set<number>, middles: Middles): Partial<Shape> | null {
  const lay = layout(t), size = tableSize(t, base);
  let changed = false;
  const made = (runs: TextRun[], at: Rect, own: number): TextRun[] => {
    const box = { x1: s.x1 + at.x1, y1: s.y1 + at.y1, x2: s.x1 + at.x2, y2: s.y1 + at.y2 };
    // (a place is in one text: not one only touching its edge, nor one of a caption over the table. A structure
    // in a cell is above the cell's text: its small labels are the atom labels', below)
    const inside = middlesIn(middles, box).filter((i) => !used.has(i));
    let f = 1;
    for (const i of inside) if (sizes[i] > 0) f = Math.max(f, want / sizes[i]);
    if (f <= 1.0001) return runs;
    for (const i of inside) used.add(i);
    changed = true;
    return bigger(runs, f, own);
  };
  const placed = (p: PlacedText): Rect => grow({ x1: p.x + p.lay.box.x1, y1: p.y + p.lay.box.y1, x2: p.x + p.lay.box.x2, y2: p.y + p.lay.box.y2 }, 1);
  const rows = t.rows.map((row, r) => row.map((cell, c) => {
    const at = lay.cells[r]?.[c];
    if (!at || !cell.runs.length) return cell;
    const runs = made(cell.runs, placed(at), size);
    return runs === cell.runs ? cell : { ...cell, runs };
  }));
  const title = t.title && lay.title ? made(t.title, placed(lay.title), size) : t.title, notes = t.notes && lay.notes ? made(t.notes, placed(lay.notes), size * NOTE_SCALE) : t.notes;
  if (!changed) return null;
  const table = { ...t, rows, ...(title ? { title } : {}), ...(notes ? { notes } : {}) }, now = layout(table);
  return { table, x2: s.x1 + now.width, y2: s.y1 + now.height };
}

/** Enlarge the text a finding found too small. True when anything changed. */
export function enlargeText(doc: Doc, issue: PreflightIssue, ctx: FixContext): boolean {
  const where = issue.where ?? [], sizes = issue.sizes ?? [], want = issue.want ?? 0;
  if (!where.length || !(want > 0)) return false;
  let changed = false;
  const used = new Set<number>();
  let middles: Middles | null = null;
  doc.edit('Enlarge Small Text', () => {
    for (const c of [...doc.captions.values()]) {
      if (c.hidden) continue;
      const box = ctx.captionBox(c.id);
      const f = needIn(box, where, sizes, want);
      if (f <= 1.0001) continue;
      where.forEach((r, i) => { if (overlaps(r, box)) used.add(i); });
      doc.updateCaption(c.id, { runs: bigger(c.runs, f, (c.ph ? doc.textStyles?.[c.ph]?.size : undefined) ?? doc.style.captionSize) });
      changed = true;
    }
    for (const s of [...doc.shapes.values()]) {
      if (s.hidden || s.locked) continue;
      if (s.kind === 'bracket' && s.repeat) {
        // a repeat group's label (n) by its bracket: three quarters of the atom labels' size unless set
        const size = s.repeatLook?.size || 0.75 * doc.style.labelSize, w = arialWidth(s.repeat, size), p = repeatLabelPlace(s, size, w);
        const f = labelNeed(where, sizes, want, [{ x1: p.x, y1: p.y - 0.8 * size, x2: p.x + w, y2: p.y + 0.25 * size }], used, size);
        if (f > 1.0001) { doc.updateShape(s.id, { repeatLook: { ...s.repeatLook, size: round2(size * f) } }); changed = true; }
      }
      if (s.table) {
        const base = doc.style.captionSize;
        const patch = enlargeTable(s, s.table, base, sizes, want, ctx.tableLayout ?? ((t) => layoutTable(t, base, (x, sz, _f, st) => arialWidth(x, sz, st.includes('bold')))), used, (middles ??= middlesOf(where)));
        if (patch) { doc.updateShape(s.id, patch); changed = true; }
        continue;
      }
      if (!s.text?.runs.length) continue;
      const box = ctx.shapeBox(s.id);
      const f = needIn(box, where, sizes, want);
      if (f <= 1.0001) continue;
      where.forEach((r, i) => { if (overlaps(r, box)) used.add(i); });
      doc.updateShape(s.id, { text: { ...s.text, runs: bigger(s.text.runs, f, doc.textStyles?.body?.size ?? doc.style.captionSize) } });
      changed = true;
    }
    // what is left over the structures is their atom labels: the drawing's label size grows
    // (a subscript or a charge is a piece of text of its own beside the atom, so the places are looked
    // for in the whole label, not only at the atom; by its own size, as it is smaller than the label)
    const labels: Rect[] = [];
    if (used.size < where.length) {
      const boxes = ctx.atomBoxes ?? ((id: number) => plain.atomBoxes(doc.atoms.get(id)!));
      const plain = plainMeasure(doc);
      for (const a of doc.atoms.values()) {
        labels.push({ x1: a.x, y1: a.y, x2: a.x, y2: a.y });
        pushAll(labels, boxes(a.id));
        // a charge drawn beside a carbon with no label
        if (a.charge && a.z === 6) labels.push(grow({ x1: a.x, y1: a.y, x2: a.x, y2: a.y }, doc.style.labelSize * (a.s ?? 1)));
      }
    }
    const f = labelNeed(where, sizes, want, labels, used);
    if (f > 1.0001) {
      doc.setStyle({ ...doc.style, labelSize: round2(doc.style.labelSize * f) });
      changed = true;
    }
  });
  return changed;
}

/**
 * Whether an arrow's or shape's own line (width `w`, in `box`) is among the thin places, marking
 * each as its own in `used`: every one of its width that it covers, not only the first (any left
 * unmarked would be taken for bonds and thicken the drawing's line width), and none of another
 * width (bonds under a shape drawn round a structure). Where none is of its width, the first it
 * covers. An object at the drawing's own line width claims none.
 */
function claimThin(where: Rect[], sizes: number[], want: number, box: Rect, w: number, styleW: number, used: Set<number>): boolean {
  const thin = where.map((_, i) => i).filter((i) => overlaps(where[i], box) && sizes[i] < want);
  if (!thin.length) return false;
  // (one with no width of its own draws at the drawing's line width, which is the bonds' too: its places can't be told from the
  // bonds' by width, so none is claimed and the bonds' pass below takes them, as it did before)
  if (Math.abs(w - styleW) <= 0.02) return true;
  const own = thin.filter((i) => Math.abs(sizes[i] - w) <= 0.02);
  for (const i of own.length ? own : thin.slice(0, 1)) used.add(i);
  return true;
}

/** Thicken the lines a finding found too thin. True when anything changed. */
export function thickenLines(doc: Doc, issue: PreflightIssue, ctx: FixContext): boolean {
  const where = issue.where ?? [], sizes = issue.sizes ?? [], want = issue.want ?? 0;
  if (!where.length || !(want > 0)) return false;
  let changed = false;
  doc.edit('Thicken Thin Lines', () => {
    const used = new Set<number>();
    for (const a of [...doc.arrows.values()]) {
      if (a.hidden) continue;
      const pts = [a.tail, a.head];
      const box = grow({ x1: Math.min(...pts.map((p) => p.x)), y1: Math.min(...pts.map((p) => p.y)), x2: Math.max(...pts.map((p) => p.x)), y2: Math.max(...pts.map((p) => p.y)) }, a.headWidth + 2);
      const w = a.lineWidth ?? doc.style.lineWidth;
      // (an arrow already thick enough owns none of the thin places: they are bonds under it)
      if (w >= want) continue;
      if (claimThin(where, sizes, want, box, w, doc.style.lineWidth, used)) { doc.updateArrow(a.id, { lineWidth: round2(want) }); changed = true; }
    }
    for (const s of [...doc.shapes.values()]) {
      if (s.hidden || s.locked || s.lineWidth === 0) continue;
      const box = grow(ctx.shapeBox(s.id), 1);
      const w = s.lineWidth ?? doc.style.lineWidth;
      if (w >= want) continue;
      if (claimThin(where, sizes, want, box, w, doc.style.lineWidth, used)) { doc.updateShape(s.id, { lineWidth: round2(want) }); changed = true; }
    }
    // the rest are the structures' bonds: the drawing's line width grows
    let f = 1;
    where.forEach((r, i) => {
      if (!(sizes[i] > 0)) return;
      if (!used.has(i) && doc.atomsIn(grow(r, 1)).length) f = Math.max(f, want / sizes[i]);
    });
    if (f > 1.0001 && [...doc.bonds.keys()].length) {
      doc.setStyle({ ...doc.style, lineWidth: round2(doc.style.lineWidth * f) });
      changed = true;
    }
  });
  return changed;
}

/** Change text in the fonts named to Arial (captions, shapes' and tables' text, atom labels with a font of their own, and the drawing's label and caption fonts). */
export function useArial(doc: Doc, fonts: string[], ctx?: Pick<FixContext, 'tableLayout'>): boolean {
  const off = new Set(fonts.map((f) => f.trim().toLowerCase()));
  const bad = (f: string | undefined) => !!f && off.has(f.trim().toLowerCase());
  let changed = false;
  doc.edit('Change Fonts to Arial', () => {
    // (`base`: the font a slide's title or text takes from the master where its runs have none)
    const fixRuns = (runs: TextRun[], base?: string) => runs.some((r) => bad(r.font ?? base)) ? runs.map((r) => (bad(r.font ?? base) ? { ...r, font: 'Arial' } : r)) : null;
    for (const c of [...doc.captions.values()]) {
      const runs = fixRuns(c.runs, c.ph ? doc.textStyles?.[c.ph]?.font : undefined);
      if (runs) { doc.updateCaption(c.id, { runs }); changed = true; }
    }
    for (const s of [...doc.shapes.values()]) {
      const runs = s.text ? fixRuns(s.text.runs) : null;
      if (runs) { doc.updateShape(s.id, { text: { ...s.text!, runs } }); changed = true; }
      if (!s.table) continue;
      const was = s.table;
      const rows = was.rows.map((row) => row.map((cell) => { const now = fixRuns(cell.runs); return now ? { ...cell, runs: now } : cell; }));
      const title = was.title && fixRuns(was.title), notes = was.notes && fixRuns(was.notes);
      if (!title && !notes && rows.every((row, r) => row.every((cell, c) => cell === was.rows[r][c]))) continue;
      const table = { ...was, rows, ...(title ? { title } : {}), ...(notes ? { notes } : {}) };
      // (lines can break elsewhere in the new font)
      const lay = ctx?.tableLayout?.(table);
      doc.updateShape(s.id, { table, ...(lay ? { x2: s.x1 + lay.width, y2: s.y1 + lay.height } : {}) });
      changed = true;
    }
    const st = doc.style;
    if (bad(st.labelFont) || bad(st.captionFont)) {
      doc.setStyle({ ...st, labelFont: bad(st.labelFont) ? 'Arial' : st.labelFont, captionFont: bad(st.captionFont) ? 'Arial' : st.captionFont });
      changed = true;
    }
    // (after the drawing's own label font, which a label in Arial then follows)
    const own = [...doc.atoms.values()].filter((a) => bad(a.font));
    if (own.length) { setLabelFont(doc, own, 'Arial'); changed = true; }
  });
  return changed;
}

/**
 * The finding of a new check that `was` is now: the same rule's, about at least one of the same
 * places (another caption that is too small is another problem, shown by a new check). Undefined
 * when there is none: put right already, or what it was about has moved. Null when the figure
 * couldn't be checked (`r` null), which says nothing about the finding.
 */
export function findingNow(was: PreflightIssue, r: PreflightResult | null): PreflightIssue | undefined | null {
  if (!r) return null;
  const places = was.where ?? [];
  return r.issues.find((i) => i.rule === was.rule && i.fix === was.fix && (!places.length || !!i.where?.some((b) => places.some((a) => overlaps(a, b)))));
}

/**
 * Put a finding right, then check again and go on while the same kind of finding is still there
 * (at most `passes` times): one fix can undo another's work by a hair (a caption made bigger
 * widens the figure, which the journal then shrinks, lines and all), and a figure whose captions
 * keep their size needs more than one scaling to fit. True when anything changed.
 */
export function fixUntilDone(first: PreflightIssue, apply: (issue: PreflightIssue) => boolean, check: () => PreflightResult | null, passes = 4): boolean {
  const kind: PreflightFix | undefined = first.fix;
  let issue: PreflightIssue | undefined = first;
  let any = false;
  for (let n = 0; n < passes && issue; n++) {
    if (!apply(issue)) break;
    any = true;
    issue = check()?.issues.find((i) => i.fix === kind && (i.level === 'error' || i.level === 'warning'));
  }
  return any;
}

/**
 * Put a finding right as the figure is now: `was` may be from before the last edit, with other sizes
 * and places. 'gone' when the finding is no longer there (see findingNow), 'unchecked' when the
 * figure can't be checked now (nothing is changed in either case), 'stuck' when it is there and
 * nothing could be changed.
 */
export function fixAsItIsNow(was: PreflightIssue, apply: (issue: PreflightIssue) => boolean, check: () => PreflightResult | null): 'done' | 'gone' | 'unchecked' | 'stuck' {
  const now = findingNow(was, check());
  if (!now) return now === null ? 'unchecked' : 'gone';
  return fixUntilDone(now, apply, check) ? 'done' : 'stuck';
}

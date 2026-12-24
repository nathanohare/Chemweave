// A scheme page's reaction scheme (SI Assistant's scheme editor, SPEC §13n.4) drawn as one
// Chemweave drawing for the compiled SI, so it stays editable in the document: the starting
// materials, then for each step an arrow with its conditions above and below and the step's
// products, "+" between structures of one side. Laid out by the scheme's Layout (its own
// settings over the project's, Project Settings ▸ Schemes, over the built-in ones):
//
//  - structures are centred on the arrow's line, each ID (bold, the conditions' size + 1 pt)
//    centred under its structure and its yield under the ID; with "line up IDs" every ID of a
//    row starts under the row's lowest structure;
//  - an arrow is as long as its wider conditions text, plus room before and after it, and never
//    shorter than the shortest arrow; the conditions sit 0.3 em above and under it;
//  - too wide for the page: a new row starts at an arrow (a step is kept together), or the
//    whole scheme shrinks to one line; the scheme's size (%) applies to everything.
//
// The drawing is built at full size; how much it is shrunk or grown is returned as its scale.

import { CHIRAL_FLAGS, Doc, copyCrossing, enhancedGroupsFrom, usedStereoGroups, type Contents, type Justify, type Shape, type TextRun } from '../model';
import type { Rect } from '../geom';
import { atomsBox } from '../editor/arrange';
import { freshGroups } from '../editor/groups';
import { remapRefs } from '../io/remap-refs';
import { scaleCaption, scaleShape, scaleTable } from '../deck/scale-drawing';
import { paintedBox, unionRect } from '../objects';
import { flagPin } from '../chem/chiral-flag';
import { mapPin } from '../chem/pins';
import { repeatLabelPlace } from '../chem/polymer';
import { turnMorphFor } from '../morph/turn-pairing';
import { plainMeasure } from '../chem/reaction';
import { arialWidth } from '../text-metrics';
import { newArrowSizes, ACS_1996, scaleOwnLabels, type DocStyle } from '../style';
import type { Json } from './project';
import { maxOf, minOf, pushAll } from '../io/min-max';

const MM = 72 / 25.4;

/** A scheme's layout settings, with SI Assistant's names (scheme.json "layout", project.json "schemes"). */
export interface SchemeLayout {
  cond_size_pt: number;
  cond_structure_pct: number;
  top_align: 'left' | 'center' | 'right';
  bottom_align: 'left' | 'center' | 'right';
  arrow_before_mm: number;
  arrow_after_mm: number;
  arrow_min_mm: number;
  fit: 'wrap' | 'shrink';
  scale_pct: number;
  yields: 'product' | 'conditions' | 'none';
  gap_mm: number;
  align_ids: boolean;
  show_label: boolean;
}

export const SCHEME_DEFAULTS: SchemeLayout = {
  cond_size_pt: 9, cond_structure_pct: 70, top_align: 'center', bottom_align: 'center',
  arrow_before_mm: 2, arrow_after_mm: 3, arrow_min_mm: 12, fit: 'wrap', scale_pct: 100,
  yields: 'product', gap_mm: 2, align_ids: true, show_label: false,
};

const LIMITS: Partial<Record<keyof SchemeLayout, [number, number]>> = {
  cond_size_pt: [5, 20], cond_structure_pct: [10, 300], arrow_before_mm: [0, 50], arrow_after_mm: [0, 50],
  arrow_min_mm: [2, 150], scale_pct: [20, 300], gap_mm: [0, 20],
};
const CHOICES: Partial<Record<keyof SchemeLayout, readonly string[]>> = {
  top_align: ['left', 'center', 'right'], bottom_align: ['left', 'center', 'right'], fit: ['wrap', 'shrink'], yields: ['product', 'conditions', 'none'],
};

/** `value` for setting `key` when it is a sensible one, else undefined. */
function cleanValue(key: keyof SchemeLayout, value: unknown): unknown {
  if (key === 'align_ids' || key === 'show_label') return typeof value === 'boolean' ? value : undefined;
  if (CHOICES[key]) return typeof value === 'string' && CHOICES[key]!.includes(value) ? value : undefined;
  const lim = LIMITS[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || !lim) return undefined;
  return Math.min(lim[1], Math.max(lim[0], value));
}

/** A scheme's layout: its own settings over the project's over the built-in ones. */
export function schemeLayout(project: Json | null | undefined, own: Json | null | undefined): SchemeLayout {
  const out = { ...SCHEME_DEFAULTS } as Record<string, unknown>;
  for (const src of [project, own]) {
    if (!src || typeof src !== 'object') continue;
    for (const key of Object.keys(SCHEME_DEFAULTS) as (keyof SchemeLayout)[]) {
      const v = cleanValue(key, (src as Record<string, unknown>)[key]);
      if (v !== undefined) out[key] = v;
    }
  }
  return out as unknown as SchemeLayout;
}

/** A structure in the scheme: its drawing, its ID label (runs) and its yield ('' for none). */
export interface DrawBox { contents: Contents; label: TextRun[]; yieldText: string; dx?: number; dy?: number }
export interface DrawStep {
  top: TextRun[]; bottom: TextRun[]; topAlign?: 'left' | 'center' | 'right'; bottomAlign?: 'left' | 'center' | 'right'; products: DrawBox[];
  /** Structures in the conditions above the arrow (drawn over its text) and under it (under its text), at the Layout's size for them. */
  topStructures?: Contents[]; bottomStructures?: Contents[];
}

export interface DrawnScheme {
  contents: Contents;
  /** How much to shrink or grow the drawing in the document (the scheme's size × any shrinking to fit). */
  scale: number;
  /** Rows it was set out in. */
  rows: number;
  /** The size its conditions print at, in points (warned about below 6 pt). */
  textPt: number;
}

type Part =
  | { kind: 'box'; at: Placed; box: Rect; label: number | null; yieldCap: number | null; dx: number; dy: number }
  | { kind: 'plus'; cap: number; box: Rect }
  | { kind: 'arrow'; w: number; top: number | null; bottom: number | null; topAlign: Justify; bottomAlign: Justify; arrow: number; above: Placed[]; below: Placed[] };

/**
 * A structure added to the drawing: its atoms, captions and shapes (repeat brackets, chiral flags), and
 * the box round them all (left edge at 0, the atoms and captions centred on y = 0). `mid`: the middle of the atoms and captions across.
 */
interface Placed { atoms: number[]; captions: number[]; shapes: number[]; box: Rect; mid: number }

/** The drawing of a scheme `maxW` points wide at most (the text width), or null when it has no structures. */
export function drawScheme(starting: DrawBox[], steps: DrawStep[], lay: SchemeLayout, maxW: number, style: DocStyle = ACS_1996): DrawnScheme | null {
  if (!starting.length && !steps.some((s) => s.products.length)) return null;
  const doc = new Doc();
  doc.style = { ...style };
  const m = plainMeasure(doc);
  const textPt = lay.cond_size_pt, idPt = textPt + 1;
  const gap = lay.gap_mm * MM;
  const lw = doc.style.lineWidth;
  const capBox = (id: number): Rect => m.captionBox(doc.captions.get(id)!);
  const sized = (runs: TextRun[], size: number, bold = false): TextRun[] => runs.map((r) => ({ ...r, size, ...(bold ? { bold: true } : {}) }));
  const text = (runs: TextRun[], justify: Justify = 'center'): number | null =>
    runs.some((r) => r.text.trim()) ? doc.addCaption({ x: 0, y: 0, runs, justify, chem: false }).id : null;
  const moveCap = (id: number | null, dx: number, dy: number): void => {
    if (id === null) return;
    const c = doc.captions.get(id)!;
    doc.updateCaption(id, { x: c.x + dx, y: c.y + dy });
  };

  const moveShape = (id: number, dx: number, dy: number): void => {
    const sh = doc.shapes.get(id)!;
    const at = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
    doc.updateShape(id, { x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy, ...(sh.pin ? { pin: mapPin(sh.pin, at) } : {}), ...(sh.poly ? { poly: sh.poly.map(at) } : {}) });
  };
  const movePlaced = (p: Placed, dx: number, dy: number): void => {
    doc.moveAtoms(p.atoms, dx, dy);
    for (const c of p.captions) moveCap(c, dx, dy);
    for (const id of p.shapes) moveShape(id, dx, dy);
  };
  const repeatSize = (sh: Shape): number => sh.repeatLook?.size || 0.75 * doc.style.labelSize;
  const isFlag = (sh: Shape): boolean => sh.kind === 'symbol' && !!sh.symbol && sh.symbol in CHIRAL_FLAGS;
  // a chiral flag `f` times its size: its box is 2 pt clear of the word all round (model.ts flagTextSize), whatever the word's
  // size, so it shrinks less than its structure, whose `atoms` are where they are drawn: its side by them stays in place, and it grows away.
  // One put by hand inside the structure's own box, clear of them all on neither side, goes by its nearest atom, `by`, instead
  const flagBox = (sh: Shape, f: number, atoms: readonly { x: number; y: number }[], by?: { x: number; y: number }): Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'> => {
    const side = (a: number, b: number, at: readonly number[]): [number, number, boolean] => {
      const lo = Math.min(a, b), hi = Math.max(a, b), size = Math.max(0, hi - lo - 4) * f + 4;
      if (at.length && lo * f >= maxOf(at)) return [lo * f, lo * f + size, true];
      if (at.length && hi * f <= minOf(at)) return [hi * f - size, hi * f, true];
      return [((lo + hi) / 2) * f - size / 2, ((lo + hi) / 2) * f + size / 2, false];
    };
    const boxBy = (at: readonly { x: number; y: number }[]) => ({ y: side(sh.y1, sh.y2, at.map((a) => a.y)), x: side(sh.x1, sh.x2, at.map((a) => a.x)) });
    let got = boxBy(atoms);
    if (by && !got.x[2] && !got.y[2]) got = boxBy([by]);
    return { x1: got.x[0], y1: got.y[0], x2: got.x[1], y2: got.y[1] };
  };
  // (by the molecule it is stuck to, not another piece beside it, else by all `ids`; its pin then holds it where it is now)
  const scaledFlag = (sh: Shape, f: number, ids: readonly number[]): Partial<Shape> => {
    const home = sh.pin?.on === 'atom' && doc.atoms.has(sh.pin.ref[0]) ? sh.pin.ref[0] : undefined;
    const own = [...(home === undefined ? ids : doc.fragmentOf(home))].map((id) => doc.atoms.get(id)!);
    // (how far an atom is from the flag's box, not its middle: a flag is wide)
    const off = (v: number, a: number, b: number): number => Math.max(0, Math.min(a, b) * f - v, v - Math.max(a, b) * f);
    const far = (a: { x: number; y: number }): number => Math.hypot(off(a.x, sh.x1, sh.x2), off(a.y, sh.y1, sh.y2));
    const box = flagBox(sh, f, own, own.length ? own.reduce((a, b) => (far(b) < far(a) ? b : a)) : undefined);
    return { ...box, ...(home === undefined ? {} : { pin: flagPin(doc, box, home) }) };
  };
  // the width a shape's line is drawn at (renderer.ts drawFlatShape), for one scaled: undefined for a kind whose line isn't its own
  const lineOf = (sh: Shape): number | undefined =>
    sh.kind === 'table' || sh.kind === 'ring' || sh.kind === 'picture' ? undefined : sh.lineWidth ?? (sh.bold ? lw * 2.5 : lw);
  // (a repeat bracket's n or number, by its lower end, is part of what it takes up)
  const shapeRoom = (sh: Shape): Rect => {
    const b = paintedBox(sh, doc.style.lineWidth);
    if (sh.kind !== 'bracket' || !sh.repeat) return b;
    const size = repeatSize(sh), w = arialWidth(sh.repeat, size), p = repeatLabelPlace(sh, size, w);
    return unionRect(b, { x1: p.x, y1: p.y - 0.72 * size, x2: p.x + w, y2: p.y + 0.21 * size });
  };

  const between = 0.4 * textPt;
  const rowWidth = (ps: Placed[]): number => ps.reduce((w, x, i) => w + x.box.x2 + (i ? between : 0), 0);
  const segments: Part[][] = [];
  // (each structure's AND and OR groups are its own: two racemates both drawn &1 are two mixtures, not one)
  const usedGroups = usedStereoGroups([]);
  doc.edit('Scheme', () => {
    // a structure, `f` times its size (its labels and lines too), with its left edge at 0, centred on y = 0
    const structure = (contents: Contents, f = 1): Placed => {
      const ids = new Map<number, number>();
      const atoms: number[] = [];
      const groups = enhancedGroupsFrom(usedGroups, contents.atoms.map((a) => a.enhStereo));
      for (const a of [...contents.atoms.filter((x) => !x.multi), ...contents.atoms.filter((x) => x.multi)]) {
        const { id, ...rest } = structuredClone(a);
        if (rest.multi) {
          rest.multi = rest.multi.map((k) => ids.get(k)).filter((k): k is number => k !== undefined);
          if (rest.multi.length < 2) continue;
        }
        // (a variable attachment's ring, as its atoms are here: kept as the stored numbers it would be tied to other atoms)
        delete rest.turnMorph;
        remapRefs('a', rest as unknown as Record<string, unknown>, (_kind, id) => ids.get(id));
        if (rest.ringOf && rest.ringOf.length < 3) delete rest.ringOf;
        if (rest.enhStereo && rest.enhStereo.type !== 'abs') rest.enhStereo = { ...rest.enhStereo, group: groups(rest.enhStereo.type, rest.enhStereo.group ?? 1) };
        if (f !== 1) { rest.s = (rest.s ?? 1) * f; rest.x = a.x * f; rest.y = a.y * f; Object.assign(rest, scaleOwnLabels(rest, f)); }
        const n = doc.addAtom(rest.x, rest.y, a.z, rest);
        ids.set(id, n.id);
        atoms.push(n.id);
      }
      // (a turn step's hand pairing names the copies of its atoms, once they are all here)
      for (const a of contents.atoms) {
        const to = ids.get(a.id), pairs = a.turnMorph && turnMorphFor(a.turnMorph, (x) => ids.get(x));
        if (to !== undefined && pairs) doc.updateAtom(to, { turnMorph: pairs });
      }
      const bondIds = new Map<number, number>();
      for (const bd of contents.bonds) {
        const a1 = ids.get(bd.a1), a2 = ids.get(bd.a2);
        if (a1 === undefined || a2 === undefined) continue;
        const { id: _id, crossing: _over, ...rest } = structuredClone(bd);
        if (f !== 1) { rest.s = (rest.s ?? 1) * f; Object.assign(rest, scaleOwnLabels(rest, f)); }
        bondIds.set(bd.id, doc.addBond(a1, a2, bd.order, bd.display, { ...rest, a1, a2 }).id);
      }
      copyCrossing(doc, contents.bonds, bondIds);
      const captions = contents.captions.map((t) => { const { id: _id, attach: _at, ...rest } = structuredClone(t); return doc.addCaption(f !== 1 ? { ...rest, ...scaleCaption(t, f, doc.style.captionSize), x: rest.x * f, y: rest.y * f } : rest).id; });
      // what is drawn as shapes round the structure says what it is: a repeat unit's brackets and
      // number, an Abs or Rac flag (without them another compound is printed)
      const shapes: number[] = [];
      for (const sh of contents.shapes) {
        const { id: _id, ...rest } = structuredClone(sh);
        remapRefs('s', rest as unknown as Record<string, unknown>, (kind, id) => (kind === 'a' ? ids.get(id) : undefined));
        // (a ring's fill whose ring is not here fills nothing)
        if (rest.kind === 'ring' && !rest.ring) continue;
        const at = (p: { x: number; y: number }) => ({ x: p.x * f, y: p.y * f });
        const line = lineOf(rest as Shape);
        shapes.push(doc.addShape(f === 1 ? rest : {
          ...rest, ...scaleShape(rest as Shape, f, doc.style.captionSize), ...(rest.table ? { table: scaleTable(rest.table, f, doc.style.captionSize) } : {}), x1: sh.x1 * f, y1: sh.y1 * f, x2: sh.x2 * f, y2: sh.y2 * f,
          ...(rest.pin ? { pin: mapPin(rest.pin, at) } : {}), ...(rest.poly ? { poly: rest.poly.map(at) } : {}),
          ...(rest.repeat ? { repeatLook: { ...rest.repeatLook, size: repeatSize(rest as Shape) * f } } : {}),
          ...(isFlag(rest as Shape) ? scaledFlag(rest as Shape, f, atoms) : {}),
          ...(line !== undefined ? { lineWidth: line * f } : {}),
        }).id);
      }
      // (the copies' group numbers are their own: the same structure drawn twice is two groups)
      const grouped = [...atoms.map((x) => doc.atoms.get(x)!), ...captions.map((x) => doc.captions.get(x)!), ...shapes.map((x) => doc.shapes.get(x)!)];
      if (grouped.some((e) => e.grp !== undefined || ('bracketPair' in e && e.bracketPair !== undefined) || ('orb' in e && !!e.orb))) {
        freshGroups(doc, { atoms: new Set(atoms), bonds: new Set(), captions: new Set(captions), arrows: new Set(), shapes: new Set(shapes) });
      }
      let own = atoms.length ? atomsBox(doc, atoms, m) : null;
      for (const c of captions) own = unionRect(own, capBox(c));
      let box = own;
      for (const id of shapes) box = unionRect(box, shapeRoom(doc.shapes.get(id)!));
      box ??= { x1: 0, y1: 0, x2: 0, y2: 0 };
      own ??= box;
      // (the arrow's line runs through the middle of the structure itself, not of the structure with the flag under it)
      const dx = -box.x1, dy = -(own.y1 + own.y2) / 2;
      const at: Placed = { atoms, captions, shapes, box: { x1: 0, y1: box.y1 + dy, x2: box.x2 - box.x1, y2: box.y2 + dy }, mid: (own.x1 + own.x2) / 2 + dx };
      movePlaced(at, dx, dy);
      return at;
    };
    const boxPart = (b: DrawBox): Part => {
      const at = structure(b.contents);
      const label = text(sized(b.label, idPt, true));
      const yieldCap = lay.yields === 'product' && b.yieldText ? text([{ text: b.yieldText, size: textPt }]) : null;
      return { kind: 'box', at, box: at.box, label, yieldCap, dx: b.dx ?? 0, dy: b.dy ?? 0 };
    };
    const plus = (): Part => {
      const cap = doc.addCaption({ x: 0, y: 0, runs: [{ text: '+', size: idPt + 2 }], justify: 'left', chem: false }).id;
      const r = capBox(cap);
      moveCap(cap, -r.x1, -(r.y1 + r.y2) / 2);
      return { kind: 'plus', cap, box: capBox(cap) };
    };
    const side = (boxes: DrawBox[]): Part[] => boxes.flatMap((b, i) => (i ? [plus(), boxPart(b)] : [boxPart(b)]));
    segments.push(side(starting));
    for (const st of steps) {
      const yields = lay.yields === 'conditions' ? st.products.map((p) => p.yieldText).filter(Boolean) : [];
      const bottomRuns = [...st.bottom, ...(yields.length ? [{ text: (st.bottom.some((r) => r.text.trim()) ? '\n' : '') + yields.join(', ') }] : [])];
      const topAlign = st.topAlign ?? lay.top_align, bottomAlign = st.bottomAlign ?? lay.bottom_align;
      const top = text(sized(st.top, textPt), topAlign);
      const bottom = text(sized(bottomRuns, textPt), bottomAlign);
      const f = lay.cond_structure_pct / 100;
      const above = (st.topStructures ?? []).filter((c) => c.atoms.length).map((c) => structure(c, f));
      const below = (st.bottomStructures ?? []).filter((c) => c.atoms.length).map((c) => structure(c, f));
      const textW = Math.max(top !== null ? capBox(top).x2 - capBox(top).x1 : 0, bottom !== null ? capBox(bottom).x2 - capBox(bottom).x1 : 0, rowWidth(above), rowWidth(below));
      const w = Math.max(lay.arrow_min_mm * MM, textW + (lay.arrow_before_mm + lay.arrow_after_mm) * MM);
      const arrow = doc.addArrow({
        tail: { x: 0, y: 0 }, head: { x: w, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, ...newArrowSizes(doc.style),
      }).id;
      segments.push([{ kind: 'arrow', w, top, bottom, topAlign, bottomAlign, arrow, above, below }, ...side(st.products)]);
    }
  });

  const width = (p: Part): number => (p.kind === 'arrow' ? p.w : p.box.x2 - p.box.x1);
  const segW = (seg: Part[]): number => seg.reduce((s, p, i) => s + width(p) + (i ? gap : 0), 0);
  // rows: a step (arrow and products) is kept together; a new row starts at an arrow
  const room = maxW / (lay.scale_pct / 100);
  const rows: Part[][] = [];
  for (const seg of segments.filter((s) => s.length)) {
    const row = rows[rows.length - 1];
    if (row && (lay.fit === 'shrink' || segW(row) + gap + segW(seg) <= room)) pushAll(row, seg);
    else rows.push([...seg]);
  }
  const widest = Math.max(...rows.map(segW));
  const shrink = widest > room ? room / widest : 1;

  doc.edit('Lay Out Scheme', () => {
    let y = 0;
    for (const row of rows) {
      // across: each part's left edge, then the IDs' line
      let x = 0;
      const lowest = Math.max(0, ...row.map((p) => (p.kind === 'box' ? p.box.y2 : 0)));
      let top = 0, bottom = 0;
      const placed: { p: Part; x: number }[] = [];
      for (const p of row) {
        if (placed.length) x += gap;
        placed.push({ p, x });
        x += width(p);
      }
      // where each thing goes, relative to the row's arrow line (y = 0)
      const moves: ((dy: number) => void)[] = [];
      for (const { p, x: px } of placed) {
        if (p.kind === 'box') {
          top = Math.min(top, p.box.y1);
          bottom = Math.max(bottom, p.box.y2);
          const cx = px + p.at.mid;
          let under = (lay.align_ids ? lowest : p.box.y2) + 0.25 * idPt;
          const lab = p.label !== null ? capBox(p.label) : null;
          if (lab) {
            const ldx = cx - (lab.x1 + lab.x2) / 2 + p.dx, ldy = under - lab.y1 + p.dy;
            under += lab.y2 - lab.y1 + 0.1 * textPt;
            bottom = Math.max(bottom, lab.y2 + ldy);
            moves.push((dy) => moveCap(p.label, ldx, ldy + dy));
          }
          const yc = p.yieldCap !== null ? capBox(p.yieldCap) : null;
          if (yc) {
            const ydx = cx - (yc.x1 + yc.x2) / 2 + (lab ? p.dx : 0), ydy = under - yc.y1 + (lab ? p.dy : 0);
            bottom = Math.max(bottom, yc.y2 + ydy);
            moves.push((dy) => moveCap(p.yieldCap, ydx, ydy + dy));
          }
          moves.push((dy) => movePlaced(p.at, px, dy));
        } else if (p.kind === 'plus') {
          top = Math.min(top, p.box.y1);
          bottom = Math.max(bottom, p.box.y2);
          moves.push((dy) => moveCap(p.cap, px, dy));
        } else {
          const from = px + lay.arrow_before_mm * MM, to = px + p.w - lay.arrow_after_mm * MM;
          const across = (b: Rect, align: Justify): number => (align === 'left' ? from - b.x1 : align === 'right' ? to - b.x2 : (from + to) / 2 - (b.x1 + b.x2) / 2);
          const em = 0.3 * textPt;
          let over = -em, under = em;
          if (p.top !== null) {
            const b = capBox(p.top), dx = across(b, p.topAlign), ty = -em - b.y2;
            top = Math.min(top, b.y1 + ty);
            over = b.y1 + ty;
            moves.push((dy) => moveCap(p.top, dx, ty + dy));
          }
          if (p.bottom !== null) {
            const b = capBox(p.bottom), dx = across(b, p.bottomAlign), by = em - b.y1;
            bottom = Math.max(bottom, b.y2 + by);
            under = b.y2 + by;
            moves.push((dy) => moveCap(p.bottom, dx, by + dy));
          }
          // structures in the conditions: in a row over the text above the arrow, or under the text below it
          const row = (ps: Placed[], align: Justify, edge: number, up: boolean): void => {
            if (!ps.length) return;
            const tall = Math.max(...ps.map((x) => x.box.y2 - x.box.y1));
            const mid = up ? edge - 0.2 * textPt - tall / 2 : edge + 0.2 * textPt + tall / 2;
            let x0 = across({ x1: 0, y1: 0, x2: rowWidth(ps), y2: 0 }, align);
            for (const s of ps) {
              const sx = x0, sy = mid - (s.box.y1 + s.box.y2) / 2;
              moves.push((dy) => movePlaced(s, sx, sy + dy));
              x0 += s.box.x2 + between;
            }
            if (up) top = Math.min(top, mid - tall / 2); else bottom = Math.max(bottom, mid + tall / 2);
          };
          row(p.above, p.topAlign, over, true);
          row(p.below, p.bottomAlign, under, false);
          const id = p.arrow;
          moves.push((dy) => doc.updateArrow(id, { tail: { x: px, y: dy }, head: { x: px + p.w, y: dy } }));
        }
      }
      const line = y - top;
      for (const mv of moves) mv(line);
      y = line + bottom + 3 * gap + 0.5 * idPt;
    }
  });
  return { contents: doc.contents(), scale: (lay.scale_pct / 100) * shrink, rows: rows.length, textPt: textPt * (lay.scale_pct / 100) * shrink };
}

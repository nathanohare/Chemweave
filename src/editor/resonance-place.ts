// Putting resonance structures on the canvas: the set Draw makes, and the copy practice mode gives
// a student to change. Each is one undo step.

import type { Arrow, Doc, Pin, Shape } from '../model';
import type { Rect } from '../geom';
import type { Measure, Selection } from './arrange';

import { freeSpace } from './free-space';
import { addFlows, extent, layOutResonance, occupied, pour, shiftAll, type LayoutOptions } from '../chem/resonance-draw';
import { chargesByAtoms } from '../chem/charge-signs';
import { canOpen, openGroups } from '../chem/resonance-groups';
import { structureCopy, type Contributor, type Flow, type Resonance } from '../chem/resonance';

type MeasureOf = (doc: Doc) => Measure;

/** The drawn structure's circled rings written with alternating bonds, as the curved arrows need them. */
function writeKekule(doc: Doc, r: Resonance): void {
  for (const b of r.base.bonds.values()) { const now = doc.bonds.get(b.id); if (now && now.order !== b.order) doc.updateBond(b.id, { order: b.order, circle: undefined, plain: undefined }); }
}

/**
 * Draw these structures beside the drawn one, joined by double-headed arrows, in brackets. Where
 * something is in the way, the whole set (the drawn structure again, first) goes in the nearest
 * free space. Gives what was added, to select.
 */
export function drawResonance(doc: Doc, r: Resonance, picks: readonly Contributor[], o: LayoutOptions, measure: MeasureOf): Selection {
  const sel: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const own = new Set(r.base.atoms.keys()), was = ownAtoms(r), room = openedRoom(doc, r);
  let set = layOutResonance(r, picks, o, measure);
  // (a drawn hybrid is no resonance structure: the set beside it has the structure itself first)
  const apart = [...own].some((id) => doc.atoms.get(id)?.hybrid || doc.adj.get(id)?.some((b) => doc.bonds.get(b)?.hybrid)) || !canOpen(doc, r) || (room && occupied(doc, room, was)) || set.needs.some((b) => occupied(doc, b, was));
  if (apart) {
    set = layOutResonance(r, picks, { ...o, first: true }, measure);
    const w = set.box.x2 - set.box.x1, h = set.box.y2 - set.box.y1, x = (set.box.x1 + set.box.x2) / 2, y = (set.box.y1 + set.box.y2) / 2;
    const at = freeSpace(doc, w, h, { x, y }, 0.5 * doc.style.bondLength);
    set.add.bulk(() => shiftAll(set.add, at.x - x, at.y - y));
  }
  doc.edit('Draw Resonance Structures', () => {
    if (!apart) {
      openGroups(doc, r);
      writeKekule(doc, r);
      for (const id of addFlows(doc, set.onDrawn, measure)) sel.arrows.add(id);
      for (const id of own) sel.atoms.add(id);
      for (const id of chargesByAtoms(doc, measure(doc), own)) sel.shapes.add(id);
    }
    const made = pour(doc, set.add);
    for (const id of made.atoms.values()) sel.atoms.add(id);
    for (const k of ['bonds', 'captions', 'arrows', 'shapes'] as const) for (const id of made[k]) sel[k].add(id);
  });
  return sel;
}

/** The structure's atoms as they are in the drawing: those there now, with the labels of the groups still to be drawn out. */
const ownAtoms = (r: Resonance): Set<number> => new Set([...r.base.atoms.keys(), ...r.opened?.list.map((x) => x.id) ?? []]);

/** The box round the atoms that are new, or in a new place, once groups are drawn out in the structure, or null where none are. */
function openedRoom(doc: Doc, r: Resonance): Rect | null {
  if (!r.opened) return null;
  const pad = 0.3 * doc.style.bondLength, news = [...r.base.atoms.values()].filter((a) => { const was = doc.atoms.get(a.id); return !was || Math.hypot(was.x - a.x, was.y - a.y) > 0.01; });
  if (!news.length) return null;
  const xs = news.map((a) => a.x), ys = news.map((a) => a.y);
  return { x1: Math.min(...xs) - pad, y1: Math.min(...ys) - pad, x2: Math.max(...xs) + pad, y2: Math.max(...ys) + pad };
}

/** A copy of the drawn structure for a student to change, after a double-headed arrow. */
export interface PracticeCopy { map: Map<number, number>; arrow: number }

/** Place a copy beside the structure (or the copies already there), in the first place of its rows of four that is free. */
export function placePracticeCopy(doc: Doc, r: Resonance, measure: MeasureOf): PracticeCopy {
  const L = doc.style.bondLength;
  const own = new Set(r.base.atoms.keys()), was = ownAtoms(r);
  const d = structureCopy(r.base, own);
  const cell = extent(d, measure(d));
  const gap = 0.7 * L, len = 1.6 * L;
  const w = cell.x2 - cell.x1 + 2 * gap + len, h = cell.y2 - cell.y1 + 1.5 * L, mid = (cell.y1 + cell.y2) / 2;
  let dx = w, dy = 0;
  for (let k = 1; k < 200; k++) {
    dx = (k % 4) * w; dy = Math.floor(k / 4) * h;
    const spot: Rect = { x1: cell.x1 + dx - (k % 4 ? 2 * gap + len : 0) + 0.2 * L, y1: cell.y1 + dy, x2: cell.x2 + dx, y2: cell.y2 + dy };
    if (!occupied(doc, spot, was)) break;
  }
  let out: PracticeCopy = { map: new Map(), arrow: 0 };
  doc.edit('Practice Resonance Structures', () => {
    openGroups(doc, r);
    writeKekule(doc, r);
    d.bulk(() => shiftAll(d, dx, dy));
    const made = pour(doc, d);
    const lw = doc.style.arrowWidth ?? doc.style.lineWidth, x = cell.x1 + dx - gap, y = mid + dy;
    // (a copy at the start of a row has its arrow to its left, as the rest have)
    const arrow = doc.addArrow({ tail: { x: x - len, y }, head: { x, y }, headStyle: 'full', tailStyle: 'full', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: doc.style.arrowHeadLength ?? lw * 10, headWidth: doc.style.arrowHeadWidth ?? lw * 2.5 });
    out = { map: made.atoms, arrow: arrow.id };
  });
  return out;
}

/** The parts of an arrow that Scale makes larger or smaller with its structure. */
const SCALED = ['headLength', 'headWidth', 'lineWidth', 'boldWidth', 'hashSpacing', 'shaftSpacing'] as const;
const lengthOf = (a: Arrow): number => Math.hypot(a.head.x - a.tail.x, a.head.y - a.tail.y) || 1;

/** Is an arrow as it was made, in its look, its curve and what it is stuck to? Yes once it has moved or turned with its structure, or was made larger or smaller with it. */
function arrowAsMade(now: Arrow, made: Arrow): boolean {
  // (a curve's points are parts of its length)
  const look = ({ tail: _tail, head: _head, pin, bez, ...rest }: Arrow) => JSON.stringify([{ ...rest, ...Object.fromEntries(SCALED.map((k) => [k, undefined])) }, bez?.map((p) => [Math.round(100 * p.x), Math.round(100 * p.y)]), pin?.tail?.ref, pin?.head?.ref]);
  const by = lengthOf(now) / lengthOf(made);
  // (its atoms alone may have been resized, and the arrow between them kept its own head)
  const sized = (k: number) => SCALED.every((x) => Math.abs((now[x] ?? 0) - (made[x] ?? 0) * k) <= 0.02 * (made[x] ?? 0) * k);
  return look(now) === look(made) && (sized(1) || sized(by));
}

/** A lone pair's look and the atom it is on: the same wherever its structure has gone. */
function pairAsMade(x: Shape | undefined): string {
  if (!x) return '';
  const { x1, y1, x2, y2, pin, ...rest } = x;
  return JSON.stringify([rest, pin?.ref]);
}

/** Is a lone pair, or an arrow's end, where it was put on its atoms, wherever they have gone or turned? Not once it was dragged, or turned by hand. */
function inPlace(p: Pin | undefined, q: Pin | undefined, length: number, /** How much larger its structure was made. */ by = 1): boolean {
  if (!p || !q) return !p === !q;
  // (on a bond, a part of its length)
  const u = p.len ?? length, v = q.len ?? length;
  const near = (k: number) => Math.hypot(p.at.x * u - q.at.x * v * k, p.at.y * u - q.at.y * v * k) < 0.05 * k;
  return (near(1) || near(by)) && (!p.dir || !q.dir || Math.abs(p.dir.x * q.dir.y - p.dir.y * q.dir.x) < 0.1);
}

/** What a hint drew: its curved arrows, and the lone pairs they start at where none was drawn. */
export interface Hint { arrows: Arrow[]; pairs: Shape[] }

/** Draw a hint's curved arrows on the starting structure, in place of the hints before's (`old`), but for any changed by hand since. */
export function drawHint(doc: Doc, flows: readonly Flow[], measure: MeasureOf, old: readonly Hint[] = []): Hint {
  let made: number[] = [], pairs: number[] = [];
  const L = doc.style.bondLength;
  doc.edit('Show Hint', () => {
    for (const h of old) {
      let by = 1;
      for (const a of h.arrows) {
        const now = doc.arrows.get(a.id);
        if (!now) continue;
        by = lengthOf(now) / lengthOf(a);
        if (arrowAsMade(now, a) && (['tail', 'head'] as const).every((k) => inPlace(now.pin?.[k], a.pin?.[k], L, by))) doc.removeArrow(a.id);
      }
      // (an arrow kept keeps the pair it starts at)
      if (!h.arrows.some((a) => doc.arrows.has(a.id))) for (const x of h.pairs) if (pairAsMade(doc.shapes.get(x.id)) === pairAsMade(x) && inPlace(doc.shapes.get(x.id)?.pin, x.pin, L, by)) doc.removeShape(x.id);
    }
    const before = new Set(doc.shapes.keys());
    made = addFlows(doc, flows, measure);
    pairs = [...doc.shapes.keys()].filter((id) => !before.has(id));
    // (a charge an arrow now runs over moves to a clear corner)
    const on = new Set(flows.flatMap((f) => [f.from, f.to]).flatMap((e) => e.kind === 'atom' ? [e.id] : e.kind === 'bond' ? [doc.bonds.get(e.id)!.a1, doc.bonds.get(e.id)!.a2] : []));
    chargesByAtoms(doc, measure(doc), on);
  });
  return { arrows: made.map((id) => structuredClone(doc.arrows.get(id)!)), pairs: pairs.map((id) => structuredClone(doc.shapes.get(id)!)) };
}

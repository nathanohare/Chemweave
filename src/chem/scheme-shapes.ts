// The brackets and boxes drawn round one structure of a scheme (a polymer's or a complex ion's
// brackets, a box or an oval round a compound). They are no item of the scheme of their own, so
// Clean Up Reaction, Arrange Scheme and an arrow fitted to its text carry them with the structure.

import { DATA_FRAME_KINDS, isDataFrame, type Doc, type Shape } from '../model';
import type { Vec } from '../geom';
import { turnAbout } from '../geom';
import { arrowMid, shapeMid, shapeTurn } from '../objects';
import { bracketRegions, inRegion } from './polymer';
import { moveItemShape, type Item } from './reaction';

/** A closed shape drawn round things: a box, an oval or a design shape, not a picture, a table, a line, a ring's fill, an orbital or a frame. */
const outlines = (s: Shape): boolean => (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo') && !s.frame && !s.holder && !s.pin && !s.orb && !isDataFrame(s);

/** The corners of a shape's own box, turned as it is. */
function cornersOf(s: Shape): Vec[] {
  const c = shapeMid(s), deg = shapeTurn(s);
  return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y1 }, { x: s.x2, y: s.y2 }, { x: s.x1, y: s.y2 }].map((p) => turnAbout(p, c, deg));
}

/**
 * The shapes drawn round each structure of `items`, by the structure's ref: those with atoms of that
 * structure inside and of no other, and with no + sign, picture or arrow inside (a box
 * round a whole step stays; a repeat group's labeled brackets always go with its atoms, which they
 * count). A locked shape stays where it is.
 */
export function shapesRound(doc: Doc, items: readonly Item[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const regions: { shapes: Shape[]; poly: Vec[] }[] = bracketRegions(doc);
  // (what a chart, a diagram or a Newman projection drew is drawn again from its own settings)
  const drawn = new Set<number>();
  for (const s of doc.shapes.values()) if (s.frame && !s.smart && DATA_FRAME_KINDS.some((k) => s[k] !== undefined)) for (const id of s.frame.shapes) drawn.add(id);
  const own = new Set(items.map((it) => it.shape));
  for (const s of doc.shapes.values()) if (outlines(s) && !own.has(s.id)) regions.push({ shapes: [s], poly: cornersOf(s) });
  if (!regions.length) return out;
  const ownerOf = new Map<number, string>();
  for (const it of items) for (const id of it.atoms) ownerOf.set(id, it.ref);
  const others: Vec[] = [];
  // (an arrow by its middle: one whose end only reaches into the box, set close to the structure, is not what the box is round)
  for (const r of doc.arrows.values()) if (!r.pin?.tail && !r.pin?.head) others.push(arrowMid(r));
  for (const it of items) if (it.plus || it.shape !== undefined) others.push({ x: (it.box.x1 + it.box.x2) / 2, y: (it.box.y1 + it.box.y2) / 2 });
  for (const g of regions) {
    if (g.shapes.some((s) => drawn.has(s.id))) continue;
    let owner: string | undefined, alone = true;
    for (const a of doc.atoms.values()) {
      if (!inRegion(a, g.poly)) continue;
      const ref = ownerOf.get(a.id);
      if (ref === undefined || (owner !== undefined && owner !== ref)) { alone = false; break; }
      owner = ref;
    }
    if (!alone || owner === undefined || (!g.shapes.some((s) => s.repeat) && others.some((p) => inRegion(p, g.poly)))) continue;
    const list = out.get(owner) ?? [];
    for (const s of g.shapes) if (!s.locked) list.push(s.id);
    out.set(owner, list);
  }
  return out;
}

/** Move the shapes drawn round structure `it` (shapesRound, worked out before anything moved) by `d` with it. Call inside an edit. */
export function moveShapesRound(doc: Doc, round: ReadonlyMap<string, readonly number[]>, it: Item, d: Vec): void {
  const ids = round.get(it.ref);
  if (!it.atoms.length || !ids) return;
  const mine = new Set(it.atoms);
  for (const id of ids) moveItemShape(doc, id, d, mine);
}

// Both chairs of a cyclohexane as ordinary structures, to put on the drawing: the structure itself,
// redrawn as one chair and as the other (ring-views.ts keeps every group on its face), with an
// equilibrium arrow between them.

import { copyCrossing, Doc, type TextRun } from '../model';
import type { Measure } from '../editor/arrange';
import { newArrowSizes } from '../style';
import { isAxial, readChair, type ChairRing } from './chair-energy';
import { facesOf, stepRing, viewNow, viewRingOf, type ViewRing } from './ring-views';

/** Do these ring atoms run clockwise on the page? */
const clockwise = (doc: Doc, ring: readonly number[]): boolean => ring.reduce((s, id, i) => { const p = doc.atoms.get(id)!, q = doc.atoms.get(ring[(i + 1) % 6])!; return s + p.x * q.y - q.x * p.y; }, 0) >= 0;
const ringIn = (doc: Doc, atoms: Iterable<number>): ViewRing | null => { const got = viewRingOf(doc, atoms); return 'ring' in got ? got.ring : null; };

/** Is the ring drawn as this chair, with every group on its side? */
function isDrawnAs(doc: Doc, r: ChairRing, chair: number): boolean {
  const got = readChair(doc, r.atoms);
  if (!('chair' in got) || got.chair.drawn === null || got.chair.groups.length !== r.groups.length) return false;
  const now = got.chair;
  // (with no groups, the ring itself: which way its first carbon points)
  if (!r.groups.length) { const p = now.atoms.indexOf(r.atoms[0]), over = now.atoms[(p + 1) % 6] !== r.atoms[1]; return isAxial(now.drawn!, p, !over) === isAxial(chair, 0, true); }
  const of = new Map(now.groups.map((g) => [g.id, g]));
  // (up here may be down there, where the ring is seen from its other face)
  const turned = r.groups.map((g) => of.get(g.id)?.up !== g.up);
  return r.groups.every((g, i) => { const n = of.get(g.id); return !!n && turned[i] === turned[0] && isAxial(now.drawn!, n.pos, n.up) === isAxial(chair, g.pos, g.up); });
}

/** The whole structure with this ring drawn as chair 0 or 1 (isAxial), its atoms' ids as they were. Null when it can't be. */
export function structureAsChair(doc: Doc, r: ChairRing, chair: number): Doc | null {
  const ids = doc.fragmentOf(r.atoms[0]);
  const out = new Doc();
  out.style = { ...doc.style };
  out.bulk(() => {
    for (const id of ids) { const a = structuredClone(doc.atoms.get(id)!); delete a.grp; delete a.grpPath; out.addAtom(a.x, a.y, a.z, a); }
    for (const b of doc.bonds.values()) if (ids.has(b.a1) && ids.has(b.a2)) out.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
  });
  const vr = ringIn(out, r.atoms);
  if (!vr) return null;
  let ok = false;
  out.edit('Chair', () => {
    // from the flat ring, with every group's face as it was read: a chair drawn by hand, or one of two like
    // groups on a carbon, need not say it, and cis or trans may be what the reader said
    if (viewNow(out, vr).view !== 'flat') stepRing(out, vr, 'flat');
    const flat = ringIn(out, r.atoms) ?? vr, faces = facesOf(out, flat), sense = clockwise(out, r.atoms) ? 1 : -1, way = clockwise(out, flat.ring) ? 1 : -1;
    if (r.groups.length > 1) for (const g of r.groups) {
      const s = flat.subs.find((x) => x.first === g.id), face = (g.up ? 1 : -1) * sense;
      if (!s || (faces.get(g.id) ?? 0) * way === face) continue;
      const b = out.bonds.get(s.bond)!;
      // (a wedge from the group's own end says something of the group)
      if (b.a1 === g.id && /wedge/i.test(b.display)) continue;
      out.updateBond(s.bond, { a1: g.at, a2: g.id, display: face > 0 ? 'wedge' : 'hashWedge' });
    }
    stepRing(out, flat, 'chair');
    ok = isDrawnAs(out, r, chair);
    if (!ok) { stepRing(out, ringIn(out, r.atoms) ?? flat, 'flip'); ok = isDrawnAs(out, r, chair); }
  });
  return ok ? out : null;
}

/** Add everything drawn in `from` to `to`, moved by dx, dy. */
function addAll(to: Doc, from: Doc, dx: number, dy: number): Map<number, number> {
  const ids = new Map<number, number>(), bonds = new Map<number, number>();
  const there = (list: readonly number[]) => list.map((x) => ids.get(x)).filter((x): x is number => x !== undefined);
  // (multicenter points after the atoms they stand for, so they can point at the new ones)
  for (const a of [...from.atoms.values()].sort((p, q) => Number(!!p.multi) - Number(!!q.multi))) {
    const { id, turnMorph: _, ...rest } = structuredClone(a);
    if (rest.multi) rest.multi = there(rest.multi);
    if (rest.ringOf) rest.ringOf = there(rest.ringOf);
    ids.set(id, to.addAtom(a.x + dx, a.y + dy, a.z, { ...rest, x: a.x + dx, y: a.y + dy }).id);
  }
  for (const b of from.bonds.values()) { const { id, ...rest } = structuredClone(b), a1 = ids.get(b.a1)!, a2 = ids.get(b.a2)!; bonds.set(id, to.addBond(a1, a2, b.order, b.display, { ...rest, a1, a2 }).id); }
  copyCrossing(to, from.bonds.values(), bonds);
  return ids;
}

/** Text with its middle at `x`, on the line `y`. */
export function addCentered(doc: Doc, m: Measure, runs: TextRun[], x: number, y: number): { x1: number; x2: number } {
  const cap = doc.addCaption({ x, y, runs, justify: 'center' }), b = m.captionBox(cap), dx = x - (b.x1 + b.x2) / 2;
  doc.updateCaption(cap.id, { x: cap.x + dx });
  return { x1: b.x1 + dx, x2: b.x2 + dx };
}

export interface ChairText { under: [TextRun[], TextRun[]]; over: TextRun[] }

/**
 * The chairs in `order` side by side (one, or two with an equilibrium arrow), as a drawing of their own,
 * with the text under each and over the arrow when it is given, their middles at least `apart` from each other. Null when the ring can't be drawn as them.
 */
export function chairsDrawing(doc: Doc, r: ChairRing, order: readonly number[], m: Measure, text?: ChairText, apart = 0): { doc: Doc; /** Each chair's atoms, by their ids in the drawing. */ ids: Map<number, number>[]; /** The bottom of the chairs. */ base: number } | null {
  const parts = order.map((c) => structureAsChair(doc, r, c));
  if (parts.some((p) => !p)) return null;
  const out = new Doc(), L = doc.style.bondLength, ids: Map<number, number>[] = [];
  let base = 0;
  out.style = { ...doc.style };
  out.bulk(() => {
    let x = 0;
    const mids: number[] = [];
    parts.forEach((p, i) => {
      const b = p!.bounds()!, ring = r.atoms.map((id) => p!.atoms.get(id)!), cy = ring.reduce((s, a) => s + a.y, 0) / 6;
      if (i) {
        // (an arrow as long as what is written over it)
        let long = 3 * L;
        if (text?.over.length) { const t = addCentered(out, m, text.over, 0, 0), cap = [...out.captions.keys()].pop()!; long = Math.max(long, t.x2 - t.x1 + L); addCentered(out, m, text.over, x + L + long / 2, -0.6 * L); out.removeCaption(cap); }
        const w = parts[i - 1]!.bounds()!;
        long = Math.max(long, apart - 2 * L - (w.x2 - w.x1 + b.x2 - b.x1) / 2);
        const tail = { x: x + L, y: 0 }, head = { x: x + L + long, y: 0 };
        out.addArrow({ tail, head, headStyle: 'halfLeft', tailStyle: 'halfLeft', headType: 'solid', line: 'solid', noGo: false, equilibrium: true, sweep: 0, ...newArrowSizes(doc.style) });
        x += long + 2 * L;
      }
      ids.push(addAll(out, p!, x - b.x1, -cy));
      mids.push(x + (b.x2 - b.x1) / 2);
      x += b.x2 - b.x1;
      base = Math.max(base, b.y2 - cy);
    });
    if (text) mids.forEach((mx, i) => { if (text.under[i]?.length) addCentered(out, m, text.under[i], mx, base + 1.2 * L); });
  });
  return { doc: out, ids, base };
}

// Both chairs of a cyclohexane as ordinary structures, to put on the drawing: the structure itself,
// redrawn as one chair and as the other (ring-views.ts keeps every group on its face), with an
// equilibrium arrow between them.

import { Doc, type TextRun } from '../model';
import type { Measure } from '../editor/arrange';
import { newArrowSizes } from '../style';
import { isAxial, type ChairRing } from './chair-energy';
import { drawnChair, stepRing, viewRingOf, type ViewRing } from './ring-views';

const ringIn = (doc: Doc, atoms: Iterable<number>): ViewRing | null => { const got = viewRingOf(doc, atoms); return 'ring' in got ? got.ring : null; };

/** The groups' first atoms that stand on axial (upright) bonds in a ring drawn as a chair. */
function uprightIn(doc: Doc, r: ChairRing): string {
  return r.groups.filter((g) => { const a = doc.atoms.get(g.at)!, b = doc.atoms.get(g.id)!; return Math.abs(b.x - a.x) < 0.25 * Math.abs(b.y - a.y); }).map((g) => g.id).sort((p, q) => p - q).join();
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
  const want = r.groups.filter((g) => isAxial(chair, g.pos, g.up)).map((g) => g.id).sort((p, q) => p - q).join();
  let ok = true;
  out.edit('Chair', () => {
    // (faces the drawing didn't give, as the reader said they are: the bonds as wedges, for the ring step to keep)
    if (r.unknown) for (const g of r.groups) { const s = vr.subs.find((x) => x.first === g.id); if (s) out.updateBond(s.bond, { a1: g.at, a2: g.id, display: g.up ? 'wedge' : 'hashWedge' }); }
    if (drawnChair(out, vr) === null) stepRing(out, vr, 'chair');
    if (uprightIn(out, r) !== want) stepRing(out, ringIn(out, r.atoms) ?? vr, 'flip');
    ok = uprightIn(out, r) === want;
  });
  return ok ? out : null;
}

/** Add everything drawn in `from` to `to`, moved by dx, dy. */
function addAll(to: Doc, from: Doc, dx: number, dy: number): Map<number, number> {
  const ids = new Map<number, number>();
  for (const a of from.atoms.values()) { const { id, ...rest } = structuredClone(a); ids.set(id, to.addAtom(a.x + dx, a.y + dy, a.z, { ...rest, x: a.x + dx, y: a.y + dy }).id); }
  for (const b of from.bonds.values()) { const { id: _, ...rest } = structuredClone(b), a1 = ids.get(b.a1)!, a2 = ids.get(b.a2)!; to.addBond(a1, a2, b.order, b.display, { ...rest, a1, a2 }); }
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
 * with the text under each and over the arrow when it is given. Null when the ring can't be drawn as them.
 */
export function chairsDrawing(doc: Doc, r: ChairRing, order: readonly number[], m: Measure, text?: ChairText): { doc: Doc; /** Each chair's atoms, by their ids in the drawing. */ ids: Map<number, number>[]; /** The bottom of the chairs. */ base: number } | null {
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

// Ring fills (Chemistry > Highlight and Fill > Fill Rings): a ring coloured in, shaded, hatched or stippled behind its
// bonds. The fill is a shape tied to the ring's atoms: it follows them when they move, and goes
// when one of them is deleted.

import type { Doc, Entity, Shape } from '../model';
import { ringsAmong, ringBonds } from './aromatic';
import { RING_FILL_COLOUR } from '../render/fills';

/** A soft blue that shows the ring without hiding the bonds. Change it in the Style panel. */
export { RING_FILL_COLOUR };

const sameRing = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The ring fill shapes already on this ring, if any. */
export function ringFillOf(doc: Doc, ring: number[]): Shape | undefined {
  for (const s of doc.shapes.values()) if (s.kind === 'ring' && s.ring && sameRing(s.ring, ring)) return s;
  return undefined;
}

/** Where a ring's corners are, and the box round them. */
export function ringGeometry(doc: Doc, ring: number[]): Pick<Shape, 'poly' | 'x1' | 'y1' | 'x2' | 'y2'> {
  const poly = ring.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; });
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  return { poly, x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

/** The rings wholly among these bonds (every ring in the drawing when none are given), up to `maxSize` atoms. */
export function ringsIn(doc: Doc, bonds: Iterable<number>, maxSize = 8): number[][] {
  const set = new Set(bonds);
  // (only the chosen bonds are walked, so an unchosen bond that shortcuts a ring, a diagonal, doesn't hide it)
  return ringsAmong(doc, set, maxSize, set.size ? (b) => set.has(b.id) : undefined).filter((r) => !set.size || ringBonds(doc, r).every((b) => set.has(b)));
}

/** The largest ring Fill Rings looks for: macrocycles too (a crown ether, a porphyrin's inner ring). */
export const FILL_MAX_RING = 30;

/** Is each atom of the ring bonded to the next, round to the first? */
const closed = (doc: Doc, ring: number[]) => ring.length >= 3 && ring.every((id, i) => !!doc.bondBetween(id, ring[(i + 1) % ring.length]));

/** Is `p` inside the closed outline `poly`? */
function inside(poly: { x: number; y: number }[], p: { x: number; y: number }): boolean {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) odd = !odd;
  }
  return odd;
}

const middle = (poly: { x: number; y: number }[]) => ({ x: poly.reduce((t, p) => t + p.x, 0) / poly.length, y: poly.reduce((t, p) => t + p.y, 0) / poly.length });

/** The ring round what two rings sharing a run of bonds don't both have, in order; null when that isn't one ring. */
function ringBetween(doc: Doc, a: number[], b: number[]): number[] | null {
  const inA = new Set(ringBonds(doc, a)), inB = new Set(ringBonds(doc, b));
  const left = [...inA].filter((x) => !inB.has(x)).concat([...inB].filter((x) => !inA.has(x)));
  if (left.length < 3 || inA.size + inB.size - left.length < 4) return null;
  const at = new Map<number, number[]>();
  for (const id of left) { const { a1, a2 } = doc.bonds.get(id)!; at.set(a1, [...(at.get(a1) ?? []), a2]); at.set(a2, [...(at.get(a2) ?? []), a1]); }
  if ([...at.values()].some((n) => n.length !== 2)) return null;
  const ring = [doc.bonds.get(left[0])!.a1];
  for (let from = -1, now = ring[0]; ring.length < left.length;) {
    const next = at.get(now)!.find((n) => n !== from)!;
    if (next === ring[0]) return null;
    from = now;
    ring.push((now = next));
  }
  return ring;
}

/**
 * Of a cage's rings (three bridges between two atoms, bicyclo[1.1.1]pentane), the ones side by side as drawn: a ring
 * drawn round another gives way to the ring between the two, unless that one is larger.
 */
function sideBySide(doc: Doc, rings: number[][]): number[][] {
  const out = [...rings];
  // (only a ring that shares an atom with it can lie so in another: found by the atoms, not by comparing every two rings)
  const at = new Map<number, Set<number[]>>();
  const list = (r: number[]) => { for (const id of r) { const had = at.get(id); if (had) had.add(r); else at.set(id, new Set([r])); } };
  const unlist = (r: number[]) => { for (const id of r) at.get(id)!.delete(r); };
  out.forEach(list);
  const near = (r: number[]) => [...new Set(r.flatMap((id) => [...at.get(id)!]))];
  for (let i = 0, budget = 4 * out.length; i < out.length && budget > 0; i++) {
    const poly = ringGeometry(doc, out[i]).poly!, has = new Set(out[i]);
    for (const other of near(out[i])) {
      if (other === out[i]) continue;
      const extra = other.filter((id) => !has.has(id));
      if (extra.length > other.length - 3 || !extra.every((id) => inside(poly, doc.atoms.get(id)!))) continue;
      // (one with every atom on the outline: inside it by its middle, a hexagon at the edge of a large ring round several)
      if (!extra.length && !inside(poly, middle(ringGeometry(doc, other).poly!))) continue;
      const between = ringBetween(doc, out[i], other);
      if (!between || between.length > out[i].length) continue;
      budget--;
      // (looked at again as it is now, or gone where it is there already)
      unlist(out[i]);
      if ([...(at.get(between[0]) ?? [])].some((r) => sameRing(r, between))) out.splice(i, 1); else list((out[i] = between));
      i--;
      break;
    }
  }
  return out;
}

/**
 * Fill the rings wholly among these bonds (inside an edit). Rings that are filled already keep
 * their fill. Returns the ids of the fill shapes, new and old.
 */
export function fillRings(doc: Doc, bonds: Iterable<number>, look: Partial<Shape> = {}): number[] {
  const out: number[] = [];
  const key = (ring: number[]) => [...ring].sort((a, b) => a - b).join(), had = new Map<string, number>();
  for (const s of doc.shapes.values()) if (s.kind === 'ring' && s.ring && !had.has(key(s.ring))) had.set(key(s.ring), s.id);
  for (const ring of sideBySide(doc, ringsIn(doc, bonds, FILL_MAX_RING))) {
    const filled = had.get(key(ring));
    if (filled !== undefined) { out.push(filled); continue; }
    const s = doc.addShape({ kind: 'ring', ring, ...ringGeometry(doc, ring), filled: true, fillColor: RING_FILL_COLOUR, z: -1000, ...look });
    out.push(s.id);
  }
  return out;
}

/**
 * At the end of a change (`before` holds how the changed things were): ring fills whose atoms
 * moved take their new places, and fills that lost an atom, or a bond round the ring, go.
 */
export function refitRingFills(doc: Doc, before: ReadonlyMap<string, Entity | null>): void {
  for (const s of [...doc.shapes.values()]) {
    if (s.kind !== 'ring' || !s.ring) continue;
    if (!s.ring.every((id) => doc.atoms.has(id)) || !closed(doc, s.ring)) { doc.removeShape(s.id); continue; }
    if (!before.has('s' + s.id) && !s.ring.some((id) => before.has('a' + id))) continue;
    const g = ringGeometry(doc, s.ring);
    const moved = !s.poly || s.poly.length !== g.poly!.length || s.poly.some((p, i) => Math.abs(p.x - g.poly![i].x) + Math.abs(p.y - g.poly![i].y) > 1e-6);
    if (moved || s.x1 !== g.x1 || s.y1 !== g.y1 || s.x2 !== g.x2 || s.y2 !== g.y2) doc.updateShape(s.id, g);
  }
}

/** Ring fills that sit on any of these atoms (they move with their structure). */
export function ringFillsOn(doc: Doc, atoms: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const s of doc.shapes.values()) if (s.kind === 'ring' && s.ring?.some((id) => atoms.has(id))) out.push(s.id);
  return out;
}

/**
 * Find the ring under each saved ring fill (a file keeps only the corner points): the ring in
 * the drawing whose atoms sit on those corners, each bonded to the next. Fills with no ring
 * there (atoms on the corners that aren't bonded round) stay as saved.
 */
export function attachRingFills(doc: Doc, tol = 0.5): void {
  for (const s of [...doc.shapes.values()]) {
    if (s.kind !== 'ring' || s.ring?.length || !s.poly || s.poly.length < 3) continue;
    // Coincident atoms can belong to different structures. Choose a bonded path round
    // the corners, trying the nearest candidates first and checking the closing edge.
    const choices = s.poly.map((p) => {
      const near = doc.atomsIn({ x1: p.x - tol, y1: p.y - tol, x2: p.x + tol, y2: p.y + tol });
      return [...near].filter((a) => doc.degree(a.id) >= 2)
        .map((a) => ({ id: a.id, d: Math.hypot(a.x - p.x, a.y - p.y) }))
        .filter((a) => a.d <= tol).sort((a, b) => a.d - b.d).map((a) => a.id);
    });
    if (choices.some((c) => !c.length)) continue;
    const ids: number[] = [];
    const used = new Set<number>(), next = choices.map(() => 0);
    // Bound the search for a damaged file with many overlapping copies of a drawing.
    let budget = 64 * choices.reduce((n, c) => n + c.length, 0);
    while (ids.length < choices.length && budget-- > 0) {
      const k = ids.length, id = choices[k][next[k]++];
      if (id === undefined) {
        if (!k) break;
        next[k] = 0;
        used.delete(ids.pop()!);
        continue;
      }
      if (used.has(id) || (k && !doc.bondBetween(ids[k - 1], id))) continue;
      if (k === choices.length - 1 && !doc.bondBetween(id, ids[0])) continue;
      ids.push(id);
      used.add(id);
    }
    if (ids.length === choices.length && closed(doc, ids)) doc.updateShape(s.id, { ring: ids });
  }
}

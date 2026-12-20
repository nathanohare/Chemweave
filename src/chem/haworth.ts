// Haworth rings: a sugar ring seen nearly edge-on, its front edge drawn bold. The bold edge is
// perspective, not stereo: Flip Horizontal or Vertical, Preserve Stereochemistry keeps it bold (the maintainer's choice) and
// keeps each stereocenter by turning the ring round instead, as a Haworth projection is turned
// (Haworth, The Constitution of Sugars, 1929; IUPAC Nomenclature of Carbohydrates, 2-Carb-7.2,
// Pure Appl. Chem. 1996, 68, 1919: the ring at right angles to the page, its front edge thick,
// groups above or below it).

import type { Doc } from '../model';
import { ringsAmong, ringBonds } from './aromatic';

/** A Haworth ring: its atoms in order round it, its bonds, those drawn bold, and the groups hanging off each ring atom. */
export interface HaworthRing {
  ring: number[];
  bonds: number[];
  bold: Set<number>;
  /** For each ring atom with groups off the ring: the atoms and bonds of those groups. */
  groups: { at: number; atoms: number[]; bonds: number[] }[];
}

/**
 * The Haworth rings among `atoms`: rings of five to seven atoms drawn flat (no depth or 3-D place
 * on any ring atom), every ring bond a plain single bond or a bold one, two or more of them bold in
 * one unbroken run (the front edge). A ring whose groups reach another ring (a fused ring, or a
 * glycosidic link to the next sugar) is left out: turning its groups round would move the other
 * ring too, so it is flipped as any ring is (mirrorRule, its bold edge turned hashed).
 */
export function haworthRings(doc: Doc, atoms: ReadonlySet<number>): HaworthRing[] {
  const inside = [...doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id);
  if (!inside.some((id) => doc.bonds.get(id)!.display === 'bold')) return [];
  const cands: { ring: number[]; bonds: number[]; bold: Set<number> }[] = [];
  for (const ring of ringsAmong(doc, inside, 7)) {
    if (ring.length < 5 || !ring.every((id) => atoms.has(id))) continue;
    if (ring.some((id) => { const a = doc.atoms.get(id)!; return a.depth !== undefined || a.xyz !== undefined || a.hDot !== undefined; })) continue;
    const bonds = ringBonds(doc, ring);
    if (bonds.length !== ring.length) continue;
    if (!bonds.every((id) => { const b = doc.bonds.get(id)!; return b.order === 1 && (b.display === 'solid' || b.display === 'bold'); })) continue;
    const bold = new Set(bonds.filter((id) => doc.bonds.get(id)!.display === 'bold'));
    if (bold.size < 2 || bold.size === bonds.length) continue;
    // one unbroken run of bold bonds round the ring
    const starts = bonds.filter((id, k) => bold.has(id) && !bold.has(bonds[(k + bonds.length - 1) % bonds.length]));
    if (starts.length !== 1) continue;
    cands.push({ ring, bonds, bold });
  }
  const inHaworth = new Map<number, number>();
  for (const [k, c] of cands.entries()) for (const id of c.ring) inHaworth.set(id, inHaworth.has(id) ? -1 : k);
  const out: HaworthRing[] = [];
  for (const [k, { ring, bonds, bold }] of cands.entries()) {
    // (two Haworth rings sharing an atom are a ring system, not two sugars: left as any ring)
    if (ring.some((id) => inHaworth.get(id) !== k)) continue;
    const own = new Set(ring);
    const groups: HaworthRing['groups'] = [];
    let reaches = false;
    for (const at of ring) {
      const seen = new Set<number>([at]);
      const gAtoms: number[] = [], gBonds = new Set<number>();
      const stack = [...(doc.adj.get(at) ?? [])].map((bid) => ({ bid, from: at }));
      while (stack.length) {
        const { bid, from } = stack.pop()!;
        const b = doc.bonds.get(bid)!;
        const to = b.a1 === from ? b.a2 : b.a1;
        if (own.has(to) && from === at) continue;
        gBonds.add(bid);
        if (seen.has(to)) continue;
        // (a group reaching back to the ring, into another Haworth ring, or out of what is
        // flipped; a ring of its own, a nucleoside's base, turns with it)
        if (own.has(to) || inHaworth.has(to) || !atoms.has(to)) { reaches = true; break; }
        seen.add(to);
        gAtoms.push(to);
        for (const nb of doc.adj.get(to) ?? []) if (nb !== bid) stack.push({ bid: nb, from: to });
      }
      if (reaches) break;
      if (gAtoms.length) groups.push({ at, atoms: gAtoms, bonds: [...gBonds] });
    }
    if (reaches) continue;
    out.push({ ring, bonds, bold, groups });
  }
  return out;
}

/** The bonds a Haworth ring's turn draws itself, so the mirror rule leaves them alone: its ring bonds and its groups' bonds. */
export function haworthOwnBonds(rings: readonly HaworthRing[]): Set<number> {
  const out = new Set<number>();
  for (const h of rings) {
    for (const id of h.bonds) out.add(id);
    for (const g of h.groups) for (const id of g.bonds) out.add(id);
  }
  return out;
}

/**
 * After a flip mirrored the drawing, turn each Haworth ring round so it is the same molecule with
 * its front edge still bold: each group off the ring is mirrored once more, top to bottom about its
 * ring atom, so a group above the ring goes below it and one below goes above (left to right, the
 * ring turned half round the line from the reader to its middle; top to bottom, the ring as seen
 * from below, its bold edge now the upper one). The two mirrors make a turn, so the bonds of the
 * groups are drawn as they were (wedges kept). Call inside an edit, straight after the mirror.
 */
export function turnHaworthRings(doc: Doc, rings: readonly HaworthRing[]): void {
  for (const h of rings) {
    for (const g of h.groups) {
      const y0 = doc.atoms.get(g.at)!.y;
      for (const id of g.atoms) {
        const a = doc.atoms.get(id)!;
        doc.updateAtom(id, { y: 2 * y0 - a.y });
      }
      straighten(doc, h, g);
      // (mirrored once more, a double bond's second line goes back to its side)
      for (const id of g.bonds) {
        const b = doc.bonds.get(id)!;
        if (b.dpos === 'left' || b.dpos === 'right') doc.updateBond(id, { dpos: b.dpos === 'left' ? 'right' : 'left' });
      }
    }
  }
}

/**
 * A group's bond turned so it runs on straight from a ring bond (a fructofuranose's C3 OH drawn
 * up into the ring comes out in line with C2–C3): read so, the drawing shows no configuration at
 * that atom, so the group is turned about its ring atom to point straight up or down, on the side
 * it is on (IUPAC 2-Carb-7.2: a Haworth projection's groups are drawn up or down).
 */
function straighten(doc: Doc, h: HaworthRing, g: HaworthRing['groups'][number]): void {
  const at = doc.atoms.get(g.at)!;
  const first = g.atoms.filter((id) => g.bonds.some((bid) => { const b = doc.bonds.get(bid)!; return (b.a1 === g.at && b.a2 === id) || (b.a2 === g.at && b.a1 === id); }));
  if (first.length !== 1) return;
  const f = doc.atoms.get(first[0])!;
  const v = { x: f.x - at.x, y: f.y - at.y };
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9 || Math.abs(v.y) < 1e-9) return;
  const k = h.ring.indexOf(g.at), n = h.ring.length;
  const inLine = [h.ring[(k + 1) % n], h.ring[(k + n - 1) % n]].some((id) => {
    const r = doc.atoms.get(id)!;
    const u = { x: r.x - at.x, y: r.y - at.y };
    const cos = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * len);
    return cos < -Math.cos((25 * Math.PI) / 180);
  });
  if (!inLine) return;
  // turned about the ring atom to straight up or down
  const want = Math.atan2(Math.sign(v.y) * len, 0), now = Math.atan2(v.y, v.x);
  const c = Math.cos(want - now), sn = Math.sin(want - now);
  for (const id of g.atoms) {
    const a = doc.atoms.get(id)!;
    const dx = a.x - at.x, dy = a.y - at.y;
    doc.updateAtom(id, { x: at.x + c * dx - sn * dy, y: at.y + sn * dx + c * dy });
  }
}

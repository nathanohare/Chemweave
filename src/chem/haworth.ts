// Haworth rings: a sugar ring seen nearly edge-on, its front edge drawn bold. The bold edge is
// perspective, not stereo: Flip Horizontal or Vertical, Preserve Stereochemistry keeps it bold (the maintainer's choice) and
// keeps each stereocenter by turning the ring round instead, as a Haworth projection is turned
// (Haworth, The Constitution of Sugars, 1929; IUPAC Nomenclature of Carbohydrates, 2-Carb-7.2,
// Pure Appl. Chem. 1996, 68, 1919: the ring at right angles to the page, its front edge thick,
// groups above or below it).

import type { Doc } from '../model';
import { ringsAmong, ringBonds } from './aromatic';

/** A Haworth ring: its atoms in order round it, its bonds, those of its front edge (bold, or the wedges that taper it), and the groups hanging off each ring atom. */
export interface HaworthRing {
  ring: number[];
  bonds: number[];
  bold: Set<number>;
  /** For each ring atom with groups off the ring: the atoms and bonds of those groups. */
  groups: { at: number; atoms: number[]; bonds: number[] }[];
  /** The two ends of the bold front edge: the ring's own left-to-right line, whatever way it is turned on the page. */
  edge: [number, number];
}

/**
 * How far a group's bond may lean from straight up or down off the ring's front edge and still be
 * read as a Haworth projection's group (the templates lean up to 60°: a furanose's C4 CH₂OH at
 * 45°, a fructofuranose's two groups at C2 splayed 30° and 60°).
 */
const GROUP_LEAN = 65;
/**
 * How deep a Haworth ring may be across its front edge, as a share of its width along it: a
 * Haworth ring is drawn flattened, seen nearly edge-on (the pyranose templates 0.43, the furanose
 * ones 0.65), where a ring drawn flat on the page is about as deep as it is wide (a regular
 * pentagon 0.95, a hexagon 0.87 or more).
 */
const FLAT = 0.8;

/** The unit vector along a Haworth ring's front edge, from its first end to its last, as the ring is now drawn. */
function edgeLine(doc: Doc, edge: readonly [number, number]): { x: number; y: number } | null {
  const s = doc.atoms.get(edge[0]), e = doc.atoms.get(edge[1]);
  if (!s || !e) return null;
  const l = Math.hypot(e.x - s.x, e.y - s.y);
  return l < 1e-9 ? null : { x: (e.x - s.x) / l, y: (e.y - s.y) / l };
}

/** The first atoms of a group: those bonded to its ring atom. */
function firstAtoms(doc: Doc, g: HaworthRing['groups'][number]): number[] {
  return g.atoms.filter((id) => g.bonds.some((bid) => { const b = doc.bonds.get(bid)!; return (b.a1 === g.at && b.a2 === id) || (b.a2 === g.at && b.a1 === id); }));
}

/**
 * The Haworth rings among `atoms`: rings of five to seven atoms drawn flat (no depth or 3-D place
 * on any ring atom), every ring bond a plain single bond or a bold one, two or more of them bold in
 * one unbroken run (the front edge; tapered, a wedge at either end of the bold run with its wide end
 * on it, counts as bold), drawn flattened (FLAT) as a ring seen edge-on, each group
 * joined to it by a plain or wavy bond (no wedge or hash: a ring drawn flat with its stereo shown by wedges
 * and two ring bonds set bold is not a Haworth ring) and leaning no more than GROUP_LEAN from
 * straight up or down off the front edge. A group joined to a ring carbon by a double bond is no
 * group of the turn: the mirror flips it as any group. A ring whose groups reach another ring (a
 * fused ring, or a glycosidic link to the next sugar) is left out: turning its groups round would
 * move the other ring too, so it is flipped as any ring is (mirrorRule, its bold edge turned hashed).
 */
export function haworthRings(doc: Doc, atoms: ReadonlySet<number>): HaworthRing[] {
  const inside = [...doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id);
  if (!inside.some((id) => doc.bonds.get(id)!.display === 'bold')) return [];
  const cands: { ring: number[]; bonds: number[]; bold: Set<number>; edge: [number, number] }[] = [];
  for (const ring of ringsAmong(doc, inside, 7)) {
    if (ring.length < 5 || !ring.every((id) => atoms.has(id))) continue;
    if (ring.some((id) => { const a = doc.atoms.get(id)!; return a.depth !== undefined || a.xyz !== undefined || a.hDot !== undefined; })) continue;
    const bonds = ringBonds(doc, ring);
    if (bonds.length !== ring.length) continue;
    if (!bonds.every((id) => { const b = doc.bonds.get(id)!; return b.order === 1 && (b.display === 'solid' || b.display === 'bold' || b.display === 'wedge'); })) continue;
    const bold = new Set(bonds.filter((id) => doc.bonds.get(id)!.display === 'bold'));
    // (and the wedge at each end of a tapered front edge, its wide end on the bold bond)
    const tapers = bonds.map((_, k) => k).filter((k) => doc.bonds.get(bonds[k])!.display === 'wedge');
    if (tapers.length) {
      const n = bonds.length;
      // (bonds[k] joins ring[k] and ring[k + 1]; a wedge runs from its narrow end a1 to its wide end a2)
      const ends = (k: number) => {
        const before = bold.has(bonds[(k + n - 1) % n]), after = bold.has(bonds[(k + 1) % n]);
        return doc.bonds.get(bonds[k])!.a2 === ring[k] ? before && !after : after && !before;
      };
      // (one bold bond needs a wedge at both ends: with only one, the ring's wedge is as likely a stereocenter's)
      if (tapers.length > 2 || (bold.size < 2 && tapers.length < 2) || !tapers.every(ends)) continue;
      for (const id of tapers.map((k) => bonds[k])) bold.add(id);
    }
    if (bold.size < 2 || bold.size === bonds.length) continue;
    // one unbroken run of bold bonds round the ring
    const n = bonds.length;
    const starts = bonds.map((_, k) => k).filter((k) => bold.has(bonds[k]) && !bold.has(bonds[(k + n - 1) % n]));
    if (starts.length !== 1) continue;
    // (bonds[k] joins ring[k] and ring[k + 1]: the edge runs from the first bold bond's start to the last one's end)
    let last = starts[0];
    while (bold.has(bonds[(last + 1) % n])) last = (last + 1) % n;
    const edge: [number, number] = [ring[starts[0]], ring[(last + 1) % n]];
    const u = edgeLine(doc, edge);
    if (!u) continue;
    // (seen edge-on: flattened across its front edge)
    const along = ring.map((id) => { const a = doc.atoms.get(id)!; return a.x * u.x + a.y * u.y; });
    const across = ring.map((id) => { const a = doc.atoms.get(id)!; return a.y * u.x - a.x * u.y; });
    const width = Math.max(...along) - Math.min(...along);
    if (width < 1e-9 || (Math.max(...across) - Math.min(...across)) / width > FLAT) continue;
    cands.push({ ring, bonds, bold, edge });
  }
  const inHaworth = new Map<number, number>();
  for (const [k, c] of cands.entries()) for (const id of c.ring) inHaworth.set(id, inHaworth.has(id) ? -1 : k);
  const out: HaworthRing[] = [];
  for (const [k, { ring, bonds, bold, edge }] of cands.entries()) {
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
      // (a group joined to a ring carbon by a double or triple bond, C5=C6 off the ring, not a partial one (order 0.5), is left to the mirror
      // as any group: that carbon has no configuration to keep, and turned round the group could
      // change the double bond's E or Z, which a mirror keeps; its bonds are mirrored as any are. A
      // ring sulfur's or phosphorus's S=O or P=O is turned with the rest: that atom is a stereocenter)
      const joins = [...gBonds].filter((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === at || b.a2 === at; });
      if (doc.atoms.get(at)!.z === 6 && joins.some((bid) => doc.bonds.get(bid)!.order > 1)) continue;
      if (gAtoms.length) groups.push({ at, atoms: gAtoms, bonds: [...gBonds] });
    }
    if (reaches) continue;
    // (each group joined by a plain bond, standing up or down off the front edge)
    const u = edgeLine(doc, edge)!;
    const upright = groups.every((g) => {
      const at = doc.atoms.get(g.at)!;
      return firstAtoms(doc, g).every((id) => {
        const bid = (doc.adj.get(g.at) ?? []).find((x) => { const b = doc.bonds.get(x)!; return b.a1 === id || b.a2 === id; });
        // (a wavy bond, an anomer not said, shows no face to keep, so it may be turned as a plain one is)
        if (bid === undefined || (doc.bonds.get(bid)!.display !== 'solid' && doc.bonds.get(bid)!.display !== 'wavy')) return false;
        const f = doc.atoms.get(id)!;
        const vx = f.x - at.x, vy = f.y - at.y;
        const lean = Math.atan2(Math.abs(vx * u.x + vy * u.y), Math.abs(vy * u.x - vx * u.y)) * 180 / Math.PI;
        return lean <= GROUP_LEAN;
      });
    });
    if (!upright) continue;
    out.push({ ring, bonds, bold, groups, edge });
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
 * its front edge still bold: each group off the ring is mirrored once more, across the line through
 * its ring atom along the ring's front edge (as the ring is now drawn, whatever way it is turned on
 * the page), so a group above the ring goes below it and one below goes above (left to right, the
 * ring turned half round the line from the reader to its middle; top to bottom, the ring as seen
 * from below, its bold edge now the upper one). The two mirrors make a turn, so the bonds of the
 * groups are drawn as they were (wedges kept) and their atoms' depths stay as they are. Call inside
 * an edit, straight after the mirror.
 */
export function turnHaworthRings(doc: Doc, rings: readonly HaworthRing[]): void {
  for (const h of rings) {
    const u = edgeLine(doc, h.edge);
    if (!u) continue;
    for (const g of h.groups) {
      const o = doc.atoms.get(g.at)!;
      for (const id of g.atoms) {
        const a = doc.atoms.get(id)!;
        const turn = (x: number, y: number) => { const dx = x - o.x, dy = y - o.y, t = dx * u.x + dy * u.y; return { x: o.x + 2 * t * u.x - dx, y: o.y + 2 * t * u.y - dy }; };
        doc.updateAtom(id, { ...turn(a.x, a.y), ...withXyz(a, turn) });
      }
      straighten(doc, h, g, u);
      // (mirrored once more, a double bond's second line goes back to its side)
      for (const id of g.bonds) {
        const b = doc.bonds.get(id)!;
        if (b.dpos === 'left' || b.dpos === 'right') doc.updateBond(id, { dpos: b.dpos === 'left' ? 'right' : 'left' });
      }
    }
  }
}

/** The atoms of the Haworth rings' groups, which the turn moves as a whole (their depths and H-Dots stay as they are). */
export function haworthGroupAtoms(rings: readonly HaworthRing[]): Set<number> {
  const out = new Set<number>();
  for (const h of rings) for (const g of h.groups) for (const id of g.atoms) out.add(id);
  return out;
}

/**
 * A group's bond turned so it runs on straight from a ring bond (a fructofuranose's C3 OH drawn
 * up into the ring comes out in line with C2–C3): read so, the drawing shows no configuration at
 * that atom, so the group is turned about its ring atom to point straight up or down off the front
 * edge `u`, on the side it is on (IUPAC 2-Carb-7.2: a Haworth projection's groups are drawn up or down).
 */
function straighten(doc: Doc, h: HaworthRing, g: HaworthRing['groups'][number], u: { x: number; y: number }): void {
  const at = doc.atoms.get(g.at)!;
  const first = firstAtoms(doc, g);
  if (first.length !== 1) return;
  const f = doc.atoms.get(first[0])!;
  const v = { x: f.x - at.x, y: f.y - at.y };
  const len = Math.hypot(v.x, v.y);
  // (across the front edge: n, a quarter turn from u)
  const n = { x: -u.y, y: u.x };
  const side = v.x * n.x + v.y * n.y;
  if (len < 1e-9 || Math.abs(side) < 1e-9) return;
  const k = h.ring.indexOf(g.at), m = h.ring.length;
  const inLine = [h.ring[(k + 1) % m], h.ring[(k + m - 1) % m]].some((id) => {
    const r = doc.atoms.get(id)!;
    const w = { x: r.x - at.x, y: r.y - at.y };
    const cos = (w.x * v.x + w.y * v.y) / (Math.hypot(w.x, w.y) * len);
    return cos < -Math.cos((25 * Math.PI) / 180);
  });
  if (!inLine) return;
  // turned about the ring atom to straight across the front edge, on its side
  const want = Math.atan2(Math.sign(side) * n.y, Math.sign(side) * n.x), now = Math.atan2(v.y, v.x);
  const c = Math.cos(want - now), sn = Math.sin(want - now);
  for (const id of g.atoms) {
    const a = doc.atoms.get(id)!;
    const turn = (x: number, y: number) => { const dx = x - at.x, dy = y - at.y; return { x: at.x + c * dx - sn * dy, y: at.y + sn * dx + c * dy }; };
    doc.updateAtom(id, { ...turn(a.x, a.y), ...withXyz(a, turn) });
  }
}

/**
 * A stored 3-D place moved in the page's plane as the atom is, its depth kept, as transform
 * (arrange.ts) moves it with a flip: so it stays where the atom is drawn.
 */
function withXyz(a: { xyz?: [number, number, number] }, f: (x: number, y: number) => { x: number; y: number }): { xyz?: [number, number, number] } {
  if (!a.xyz) return {};
  const q = f(a.xyz[0], a.xyz[1]);
  return { xyz: [q.x, q.y, a.xyz[2]] };
}

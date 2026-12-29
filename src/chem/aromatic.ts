// Aromatic rings drawn with a circle. A circled ring's bonds are aromatic (order 1.5) and marked
// `circle`, so they draw as single lines round a circle; turning the circle off puts alternating
// single and double bonds back (a Kekulé structure).

import { isMetalAtom, outsideValence, ringCarbonCharge, type Atom, type Bond, type Doc } from '../model';
import { atomLabelGraph, labelOverValent } from './labels';
import { AROMATIC_CHALCOGENS, aromaticCarbonIon, implicitHydrogens, lowestValence, maxValence, SYMBOLS } from './elements';
import { chargeBeside } from '../label-charge';
import { laterFits, laterJoinValence, laterKept } from './later-joins';
import type { Vec } from '../geom';
import { ringKey as key, ringsThroughBond } from './rings-through-bond';

export { ringsThroughBond };

/**
 * Whether an atom can have this many bonds (its own, counted with each one's order, and the one
 * being made): by its element and charge, or, for a labeled atom, by its label ("O", NH and NMe
 * are what they say, not an atom open to any number of bonds; a metal's label takes any number). An
 * atom whose element has no top valence listed takes any number. With the drawing, a bond that meets
 * a later atom of the label (the CH2 of CCH2) takes that atom's room, not the first one's. `takesOf`: the
 * valence a drawn bond takes, when it is about to be another.
 */
export function takesBonds(a: Atom, bonds: number, doc?: Doc, takesOf?: (b: Bond) => number): boolean {
  if (a.label) {
    if (a.group || isMetalAtom(a)) return true;
    const at = new Map<number, number>(), now = new Map<number, number>(), later = doc ? laterJoinValence(doc, a.id, a.label, bonds, undefined, at, takesOf) : 0;
    if (labelOverValent(a.label, bonds - later, chargeBeside(a)).length) return false;
    if (!doc || !takesOf) return true;
    laterJoinValence(doc, a.id, a.label, bonds, undefined, now);
    return laterKept(doc, a.id, a.label, bonds, takesOf) && laterFits(a.label, bonds - later, at, now);
  }
  const max = maxValence(a.z, a.charge);
  return max === undefined || bonds <= max;
}

/** The bond between two atoms, if there is one. */
function bondBetween(doc: Doc, a: number, c: number): number | undefined {
  for (const bid of doc.adj.get(a) ?? []) { const b = doc.bonds.get(bid)!; if (b.a1 === c || b.a2 === c) return bid; }
  return undefined;
}

/** The bonds round a ring, in order. */
export function ringBonds(doc: Doc, ring: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < ring.length; i++) { const b = bondBetween(doc, ring[i], ring[(i + 1) % ring.length]); if (b !== undefined) out.push(b); }
  return out;
}

/** Is this ring drawn with a circle (every bond round it a circled 1½ bond)? */
export function isCircleRing(doc: Doc, ring: number[]): boolean {
  const bs = ringBonds(doc, ring);
  return bs.length === ring.length && bs.every((id) => circledBond(doc.bonds.get(id)!));
}

/**
 * A 1½ bond drawn with a circle. A circle is kept round any ring drawn with one, a metallabenzene's
 * or a ring with a dative 1½ bond too: unlike the odd-ring rule (ringAromatic), it doesn't ask
 * whether the ring is counted as aromatic.
 */
function circledBond(b: Bond): boolean {
  return !!b.circle && b.order === 1.5;
}

/**
 * The rings drawn with a circle through a bond, found along circled 1½ bonds only, so a bond drawn
 * across the ring doesn't hide the ring. Rings of up to 8 atoms, as Circle Rings and kekulize look
 * for (the odd-ring rule, Doc.oddAromaticRings, looks for up to 9).
 */
export function circledRingsThroughBond(doc: Doc, bondId: number): number[][] {
  return ringsThroughBond(doc, bondId, 8, circledBond);
}

/**
 * Centre of a ring and the radius its circle is drawn at (well inside the bonds). A ring drawn
 * at an angle (a regular ring in perspective, as on a metallocene) has its circle seen at the
 * same angle: an ellipse, given as `ellipse`.
 */
export function ringCircle(doc: Doc, ring: number[]): RingCircle {
  return circleIn(ring.map((id) => doc.atoms.get(id)!));
}

export interface RingCircle {
  center: Vec;
  radius: number;
  /** The circle seen at an angle: the points center + m·(r cos φ, r sin φ), φ round the ring as its atoms go. */
  ellipse?: { m: [number, number, number, number]; r: number };
}

/** The circle (or, for a regular ring seen at an angle, the ellipse) inside a ring of points in order. */
export function circleIn(pts: Vec[]): RingCircle {
  const n = pts.length;
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  const center = { x: x / n, y: y / n };
  // distance from the centre to the nearest bond middle
  let apothem = Infinity;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    apothem = Math.min(apothem, Math.hypot((p.x + q.x) / 2 - center.x, (p.y + q.y) / 2 - center.y));
  }
  const plain = { center, radius: 0.62 * apothem };
  if (n < 3) return plain;
  // the regular polygon that, stretched and turned (m), best gives these points
  let a = 0, b = 0, c = 0, d = 0;
  pts.forEach((p, k) => {
    const u = Math.cos((2 * Math.PI * k) / n), v = Math.sin((2 * Math.PI * k) / n);
    a += (p.x - center.x) * u; b += (p.x - center.x) * v; c += (p.y - center.y) * u; d += (p.y - center.y) * v;
  });
  const m: [number, number, number, number] = [(2 * a) / n, (2 * b) / n, (2 * c) / n, (2 * d) / n];
  let miss = 0, size = 0;
  pts.forEach((p, k) => {
    const u = Math.cos((2 * Math.PI * k) / n), v = Math.sin((2 * Math.PI * k) / n);
    miss = Math.max(miss, Math.hypot(center.x + m[0] * u + m[1] * v - p.x, center.y + m[2] * u + m[3] * v - p.y));
    size += Math.hypot(p.x - center.x, p.y - center.y) / n;
  });
  // not a regular ring in perspective: the plain circle
  if (miss > 0.12 * size) return plain;
  const [s1, s2] = singularValues(m);
  // seen face on (or nearly): the plain circle
  if (s2 > 0.96 * s1) return plain;
  return { center, radius: plain.radius, ellipse: { m, r: 0.62 * Math.cos(Math.PI / n) } };
}

/** The two singular values of a 2×2 matrix, larger first. */
export function singularValues([a, b, c, d]: [number, number, number, number]): [number, number] {
  const s = a * a + b * b + c * c + d * d, det = a * d - b * c;
  const root = Math.sqrt(Math.max(0, s * s - 4 * det * det));
  return [Math.sqrt((s + root) / 2), Math.sqrt(Math.max(0, (s - root) / 2))];
}

/** The ends of an ellipse's long and short axes, from its middle. */
export function ellipseAxes(e: { m: [number, number, number, number]; r: number }): { major: Vec; minor: Vec } {
  const [a, b, c, d] = e.m;
  // the direction φ where |m·(cos φ, sin φ)| is largest
  const phi = 0.5 * Math.atan2(2 * (a * b + c * d), a * a + c * c - b * b - d * d);
  const at = (f: number) => ({ x: (a * Math.cos(f) + b * Math.sin(f)) * e.r, y: (c * Math.cos(f) + d * Math.sin(f)) * e.r });
  const p = at(phi), q = at(phi + Math.PI / 2);
  return Math.hypot(p.x, p.y) >= Math.hypot(q.x, q.y) ? { major: p, minor: q } : { major: q, minor: p };
}

/** Points along an ellipse's arc from the one towards `p` to the one towards `q` (the short way round). */
export function ellipseArc(center: Vec, e: { m: [number, number, number, number]; r: number }, p: Vec, q: Vec, steps = 14): Vec[] {
  const [a, b, c, d] = e.m;
  const det = a * d - b * c || 1e-12;
  const phiOf = (v: Vec) => { const dx = v.x - center.x, dy = v.y - center.y; return Math.atan2((-c * dx + a * dy) / det, (d * dx - b * dy) / det); };
  const f1 = phiOf(p);
  let df = phiOf(q) - f1;
  while (df > Math.PI) df -= 2 * Math.PI;
  while (df < -Math.PI) df += 2 * Math.PI;
  const out: Vec[] = [];
  for (let k = 0; k <= steps; k++) {
    const f = f1 + (df * k) / steps;
    out.push({ x: center.x + (a * Math.cos(f) + b * Math.sin(f)) * e.r, y: center.y + (c * Math.cos(f) + d * Math.sin(f)) * e.r });
  }
  return out;
}

/**
 * Is this ring aromatic as drawn? Every atom round it has a double bond within a ring (its own,
 * or a ring fused to it, as in naphthalene), except that a five-membered ring may have one N, O,
 * S or negatively charged atom without (pyrrole, furan, cyclopentadienide) and a seven-membered
 * ring one positive carbon (tropylium). A double bond out of the ring (a quinone's C=O) doesn't count,
 * nor a 1½ bond that can only be single (`single`: drawnAsSingle), as every file is written with it.
 * Null when it isn't. `fused`: for each atom with its double bond only in a fused ring, those bonds.
 */
function kekuleAromatic(doc: Doc, ring: number[], single: ReadonlySet<number>): { fused: number[][] } | null {
  const n = ring.length;
  if (n < 5 || n > 7) return null;
  const bs = ringBonds(doc, ring).map((id) => doc.bonds.get(id)!);
  // (a ring closed by a hydrogen, dative or ionic bond, salicylaldehyde's O–H···O=C, is no ring of bonds)
  if (bs.length !== n || bs.some((b) => outsideValence(b) || (b.order !== 1 && b.order !== 2 && b.order !== 1.5))) return null;
  const doubles = (id: number) => [...(doc.adj.get(id) ?? [])].filter((bid) => {
    const b = doc.bonds.get(bid)!;
    return (b.order === 2 || (b.order === 1.5 && !single.has(bid))) && !outsideValence(b) && doc.ringThroughBond(bid, undefined, (e) => !outsideValence(e)) !== null;
  });
  const own2 = new Set(bs.map((b) => b.id)), free: number[] = [], fused: number[][] = [];
  for (const id of ring) {
    const found = doubles(id);
    // (two double bonds on one atom, a cumulene's, or one in each of two fused rings: no alternating ring)
    if (found.filter((bid) => doc.bonds.get(bid)!.order === 2).length > 1) return null;
    if (!found.length) free.push(id);
    else if (!found.some((bid) => own2.has(bid) || doc.bonds.get(bid)!.order === 1.5)) fused.push(found);
  }
  if (n === 6) return free.length === 0 ? { fused } : null;
  if (free.length !== 1) return null;
  const a = doc.atoms.get(free[0])!;
  // (a label's first atom with its own charge, bonds and hydrogens is the ring atom, whatever element the
  // file or the typing gave the atom: the N of NMe, the S of SO2, the C of CH−)
  const g = a.label ? atomLabelGraph(a, 2) : null, head = g?.atoms[0], z = head && !head.dummy ? head.z : a.z;
  const heads = g ? g.bonds.filter((b) => b.a === 0 || b.b === 0) : [];
  // (the atom gives the ring a lone pair: an N⁺R₂ or an SO₂ has none to give)
  const donor = z === 7 || z === 15 || AROMATIC_CHALCOGENS.has(z);
  // (an anion's lone pair is in a p orbital only when the atom has three σ bonds at most, its H
  // counted: a four-coordinate B⁻ or Al⁻, as in 1,1-dimethylborol-1-uide, is sp³ and breaks the
  // ring of p orbitals Hückel's rule needs; IUPAC Gold Book, "Hückel (4n + 2) rule")
  // (a label's charge is the ring atom's where the writer puts it there, typed or not, CH−)
  const q = z === 6 ? ringCarbonCharge(a) : a.label ? (head?.charge ?? 0) + chargeBeside(a) : a.charge;
  const own = a.label ? heads.length + (head?.hCount ?? 0) : implicitHydrogens(a.z, doc.valenceSum(free[0]), a.charge);
  const sigma = (doc.adj.get(free[0]) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)!)).length + own;
  // (the label's own bonds take the atom's room too: a sulfone's or a phosphine oxide's =O)
  const used = doc.valenceSum(free[0]) + (a.label ? heads.reduce((t, b) => t + b.order, head?.hCount ?? 0) : 0);
  if (n === 5) return (q < 0 && sigma <= 3) || (donor && q === 0 && used <= (lowestValence(z) ?? 0)) ? { fused } : null;
  // (a carbocation, tropylium: its empty p orbital makes six π electrons; a quaternary N⁺ has no
  // p orbital free, so its ring has no closed π system; Hückel's 4n + 2 rule, IUPAC Gold Book)
  return z === 6 && q === 1 && (a.label ? sigma : doc.valenceSum(free[0])) <= 3 ? { fused } : null;
}

/**
 * The aromatic ones of these rings. A double bond out of a ring counts only where a ring it is in is aromatic
 * too, as in naphthalene: in 2H-indene the six-membered ring's two fused C=C are in a ring with a CH₂, and
 * a circle would leave them double with four π electrons round it.
 */
function aromaticAmong(doc: Doc, rings: number[][], single: ReadonlySet<number>): number[][] {
  const found = new Map<string, { ring: number[]; needs: string[][] }>(), seen = new Set<string>(), todo = [...rings];
  for (let k = 0; k < todo.length; k++) {
    const id = key(todo[k]);
    if (seen.has(id)) continue;
    seen.add(id);
    const got = kekuleAromatic(doc, todo[k], single);
    if (!got) continue;
    const needs = got.fused.map((bonds) => bonds.flatMap((b) => ringsThroughBond(doc, b, 7, (e) => !outsideValence(e))).map((r) => { todo.push(r); return key(r); }));
    found.set(id, { ring: todo[k], needs });
  }
  for (let again = true; again;) {
    again = false;
    for (const [id, { needs }] of found) if (needs.some((some) => !some.some((r) => found.has(r)))) { found.delete(id); again = true; }
  }
  return rings.filter((r) => found.has(key(r)));
}

/** Rings that use these bonds (every ring in the drawing when `bonds` is empty), up to `maxSize` atoms. */
export function ringsAmong(doc: Doc, bonds: Iterable<number>, maxSize = 8, accept?: (b: Bond) => boolean): number[][] {
  const seen = new Map<string, number[]>();
  const ids = [...bonds];
  for (const id of ids.length ? ids : doc.bonds.keys()) for (const r of ringsThroughBond(doc, id, maxSize, accept)) seen.set(key(r), r);
  return [...seen.values()];
}

/** Draw the aromatic rings among these bonds (all, when empty) with circles. Returns how many. */
export function circleRings(doc: Doc, bonds: Iterable<number>): number {
  const near = ringsAmong(doc, bonds, 8, (b) => !outsideValence(b)).filter((r) => !isCircleRing(doc, r));
  // (a 1½ bond in no aromatic ring is a single bond to every reader of the drawing, so a ring an old
  // file draws with every other bond 1½ is cyclohexane: a circle would make it benzene)
  const drawn15 = new Set(near.flat().flatMap((id) => (doc.adj.get(id) ?? []).filter((bid) => doc.bonds.get(bid)!.order === 1.5)));
  const single = drawn15.size ? drawnAsSingle(doc, drawn15) : drawn15;
  const rings = aromaticAmong(doc, near, single);
  // an NH (pyrrole, indole) keeps its H as a written label, which aromatic bonds alone can't show
  const nh = new Set<number>();
  for (const r of rings) {
    for (const id of r) {
      const a = doc.atoms.get(id)!;
      if (a.label || a.charge || !(a.z === 7 || a.z === 15)) continue;
      if (implicitHydrogens(a.z, doc.valenceSum(id), 0) > 0 && ![...(doc.adj.get(id) ?? [])].some((b) => doc.bonds.get(b)!.order === 2)) nh.add(id);
    }
  }
  for (const r of rings) for (const id of ringBonds(doc, r)) doc.updateBond(id, { order: 1.5, circle: true });
  for (const id of nh) doc.updateAtom(id, { label: SYMBOLS[doc.atoms.get(id)!.z] + 'H', ringH: 'circle' });
  return rings.length;
}

/** Make one ring's bonds circled aromatic bonds (a ring just drawn with Ctrl held). */
export function circleRing(doc: Doc, ring: number[]): void {
  for (const id of ringBonds(doc, ring)) doc.updateBond(id, { order: 1.5, circle: true });
}

/**
 * Put alternating single and double bonds back in circled rings among these bonds (all, when
 * empty). A carbon with room for a double bond gets one; N, O, S and charged atoms may go
 * without (pyrrole NH, furan O). Each ring system is done on its own: one with no pattern keeps
 * its circles (counted in `failed.rings`). Returns how many rings changed, or −1 when no ring
 * system has such a pattern.
 */
export function kekulize(doc: Doc, bonds: Iterable<number>, failed?: { rings: number }): number {
  const rings = ringsAmong(doc, bonds, 8, circledBond);
  if (!rings.length) return 0;
  // all aromatic bonds joined to these rings (a fused system has to be done as one, a ring of it drawn
  // with dashed bonds too)
  const todo = new Set<number>();
  const stack = rings.flatMap((r) => ringBonds(doc, r));
  while (stack.length) {
    const id = stack.pop()!;
    if (todo.has(id)) continue;
    todo.add(id);
    const b = doc.bonds.get(id)!;
    for (const a of [b.a1, b.a2]) for (const n of doc.adj.get(a) ?? []) { if (!todo.has(n) && aromaticBondInRing(doc, n)) stack.push(n); }
  }
  // (strict: an atom takes a double bond only when it has room for one, so a neutral ring O is
  // never left trivalent)
  // Each ring system on its own, as the structure reader does: a system with no pattern keeps its
  // circles, and the others still get their double bonds.
  const sysOf = new Map<number, number>();
  const systems: Set<number>[] = [];
  for (const start of todo) {
    if (sysOf.has(start)) continue;
    const sys = new Set<number>([start]);
    sysOf.set(start, systems.length);
    const queue = [start];
    while (queue.length) {
      const b = doc.bonds.get(queue.pop()!)!;
      for (const a of [b.a1, b.a2]) for (const n of doc.adj.get(a) ?? []) {
        if (todo.has(n) && !sysOf.has(n)) { sysOf.set(n, systems.length); sys.add(n); queue.push(n); }
      }
    }
    systems.push(sys);
  }
  const chosen = new Set<number>();
  const done = new Set<number>();
  for (const sys of systems) {
    const d = kekuleDoubles(doc, sys, true);
    if (!d) continue;
    for (const id of sys) done.add(id);
    for (const id of d) chosen.add(id);
  }
  // (every ring of the systems tried, not only those among the bonds picked: one ring of a
  // circled naphthalene picked gives both their double bonds, and says two; one that can't be
  // changed is counted the same way)
  const tried = ringsAmong(doc, todo, 8, circledBond).filter((r) => ringBonds(doc, r).every((id) => todo.has(id)));
  const all = tried.filter((r) => ringBonds(doc, r).every((id) => done.has(id))).length;
  if (failed) failed.rings = tried.length - all;
  if (!done.size) return -1;
  for (const id of [...todo]) if (!done.has(id)) todo.delete(id);
  const paired = new Set([...chosen].flatMap((id) => { const b = doc.bonds.get(id)!; return [b.a1, b.a2]; }));
  const atoms = [...new Set([...todo].flatMap((id) => { const b = doc.bonds.get(id)!; return [b.a1, b.a2]; }))];
  for (const id of todo) doc.updateBond(id, { order: chosen.has(id) ? 2 : 1, circle: undefined });
  // The labels added by Circle Rings can go back to automatic hydrogens.
  for (const id of atoms) {
    const a = doc.atoms.get(id)!;
    if (a.ringH === 'circle' && a.label === SYMBOLS[a.z] + 'H' && !paired.has(id) && implicitHydrogens(a.z, doc.valenceSum(id), a.charge) === 1) doc.updateAtom(id, { label: null });
  }
  return all;
}

/**
 * Which of these bonds (a set of 1½ bonds) to make double so every neutral carbon has one
 * double bond; N, O, S and charged atoms (tropylium's C⁺, cyclopentadienide's C⁻) may go
 * without. Null when no such pattern exists. The drawing is not changed.
 */
export function kekuleDoubles(doc: Doc, todo: Set<number>, strict = false, written?: Pick<ReadonlyMap<number, number>, 'get'>): Set<number> | null {
  // (a bond outside these already written with another order, as a molfile writes the bond an η⁵
  // ring shares with a fused ring, counts with that order, not as the 1½ the drawing has)
  const ord = (b: Bond) => written?.get(b.id) ?? b.order;
  const atoms = [...new Set([...todo].flatMap((id) => { const b = doc.bonds.get(id)!; return [b.a1, b.a2]; }))];
  // an atom already double-bonded outside the rings (a quinone's C=O) needs none inside
  const optional = (id: number) => {
    const a = doc.atoms.get(id)!;
    if (a.z !== 6 || a.charge !== 0 || a.radical === 'singlet' || (strict && a.label)) return true;
    return [...(doc.adj.get(id) ?? [])].some((bid) => !todo.has(bid) && ord(doc.bonds.get(bid)!) === 2);
  };
  // (strict: only an atom with room for one more bond takes a double bond, so the neutral O of
  // a ring ether isn't made an oxonium. A dative or partial bond, and a bond to a metal, take
  // none of that room, as in Doc.valenceSum: a pyridine N on Pd or giving its pair to BF3 keeps
  // its double bond. A labelled atom is checked against its label: "O" is still a divalent O.)
  const room = (id: number) => {
    const a = doc.atoms.get(id)!;
    if (a.z === 6 && a.radical === 'singlet') return false; // (a ring carbene has none for a third bond)
    if (!strict) return true;
    if (isMetalAtom(a)) return true;
    let used = 0;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (todo.has(bid)) { used += 1; continue; }
      if (outsideValence(b) || isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1))) continue;
      const o = ord(b);
      used += o === 1.5 ? 1 : o;
    }
    return takesBonds(a, used + 1, doc);
  };
  const toMetal = (bid: number, id: number) => { const b = doc.bonds.get(bid)!; return isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1)); };
  // (a neutral ring S, Se or Te between two of these bonds gives the ring its lone pair, as thiophene's does, though it
  // has room for a double bond and a hydrogen, and on a metal by a plain line too: it takes one only in a system with no other pattern)
  const chalcogen = (id: number) => {
    const a = doc.atoms.get(id)!;
    return (a.z === 16 || a.z === 34 || a.z === 52) && !a.charge && !a.radical && (!a.label || a.label === SYMBOLS[a.z])
      && (doc.adj.get(id) ?? []).every((bid) => todo.has(bid) || outsideValence(doc.bonds.get(bid)!) || toMetal(bid, id)) && (doc.adj.get(id) ?? []).filter((bid) => todo.has(bid)).length === 2;
  };
  let resting = new Set<number>();
  const paired = new Map<number, number>();
  const chosen = new Set<number>();
  // Each ring system on its own: a system with no pattern fails at once, without trying every
  // pattern of the systems before it again. A system whose atoms all need a double bond and are
  // odd in number has none (each double bond pairs two of them).
  const comp = new Map<number, number>();
  const comps: number[][] = [];
  for (const start of atoms) {
    if (comp.has(start)) continue;
    const list = [start];
    comp.set(start, comps.length);
    for (let k = 0; k < list.length; k++) for (const bid of doc.adj.get(list[k]) ?? []) {
      if (!todo.has(bid)) continue;
      const b = doc.bonds.get(bid)!;
      const o = b.a1 === list[k] ? b.a2 : b.a1;
      if (!comp.has(o)) { comp.set(o, comps.length); list.push(o); }
    }
    comps.push(list);
  }
  if (comps.some((c) => c.length % 2 === 1 && !c.some(optional))) return null;
  let part: number[] = [];
  // The search below tries the atoms in the order they come and keeps the first pattern, as
  // before; it is given a number of steps. A system it can't settle in them (a large one with no
  // pattern that isn't simply odd: two carbons too many, or an odd one with an N in it) is
  // settled by a matching instead, which takes time in proportion to a power of the atoms, not
  // to the patterns (review F380).
  let steps = 0;
  const STEPS = 20000;
  const SEARCH_MAX_ATOMS = 2000;
  const solve = (i: number): boolean | null => {
    if (++steps > STEPS) return null;
    // (atoms already paired are stepped over here, not by recursing once for each)
    while (i < part.length && paired.has(part[i])) i++;
    if (i === part.length) return true;
    const a = part[i];
    for (const bid of doc.adj.get(a) ?? []) {
      if (!todo.has(bid)) continue;
      const b = doc.bonds.get(bid)!;
      const o = b.a1 === a ? b.a2 : b.a1;
      if (paired.has(o) || resting.has(a) || resting.has(o) || !room(a) || !room(o)) continue;
      paired.set(a, o); paired.set(o, a); chosen.add(bid);
      const r = solve(i + 1);
      if (r !== false) return r;
      paired.delete(a); paired.delete(o); chosen.delete(bid);
    }
    return optional(a) ? solve(i + 1) : false;
  };
  for (let k = 0; k < comps.length; k++) {
    // (in the order the atoms come, as before: the same pattern is found)
    part = atoms.filter((a) => comp.get(a) === k);
    // Match the drawing's hydrogen placement for ring N, P and singly charged carbons.
    // The search below also handles systems with no pattern under these rules.
    const sys = systemKekule(doc, todo, part, written);
    if (sys) {
      for (const bid of sys.doubles) { const b = doc.bonds.get(bid)!; chosen.add(bid); paired.set(b.a1, b.a2); paired.set(b.a2, b.a1); }
      continue;
    }
    steps = 0;
    resting = new Set(part.filter(chalcogen));
    // (a very large system goes straight to the matching: the search recurses once per atom it pairs)
    let r = part.length > SEARCH_MAX_ATOMS ? null : solve(0);
    if (r === false && resting.size) { resting = new Set(); steps = 0; r = solve(0); }
    if (r === false) return null;
    if (r === true) continue;
    // too many steps: this system's part of the search is undone and a matching is used
    for (const a of part) paired.delete(a);
    for (const bid of [...chosen]) { const b = doc.bonds.get(bid)!; if (comp.get(b.a1) === k) chosen.delete(bid); }
    const found = (resting.size ? matchedBonds(doc, todo, part, optional, (id) => !resting.has(id) && room(id)) : null) ?? matchedBonds(doc, todo, part, optional, room);
    if (!found) return null;
    for (const bid of found) { const b = doc.bonds.get(bid)!; chosen.add(bid); paired.set(b.a1, b.a2); paired.set(b.a2, b.a1); }
  }
  return chosen;
}

/**
 * Bonds among `todo` to make double so each atom of `part` that isn't optional has one: a
 * matching that covers those atoms, found with Edmonds' blossom method (J. Edmonds, "Paths,
 * trees, and flowers", Can. J. Math. 1965, 17, 449–467) on the ring system doubled, each optional
 * atom joined to its own copy, where such a matching is a perfect matching. Null when there is none.
 */
function matchedBonds(doc: Doc, todo: Set<number>, part: number[], optional: (id: number) => boolean, room: (id: number) => boolean): number[] | null {
  const n = part.length;
  const index = new Map(part.map((a, i) => [a, i]));
  const adj: number[][] = Array.from({ length: 2 * n }, () => []);
  const bondOf = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const a = part[i];
    if (!room(a) && !optional(a)) return null;
    if (optional(a)) { adj[i].push(i + n); adj[i + n].push(i); }
    if (!room(a)) continue;
    for (const bid of doc.adj.get(a) ?? []) {
      if (!todo.has(bid)) continue;
      const b = doc.bonds.get(bid)!;
      const j = index.get(b.a1 === a ? b.a2 : b.a1);
      if (j === undefined || j <= i || !room(part[j])) continue;
      adj[i].push(j); adj[j].push(i); adj[i + n].push(j + n); adj[j + n].push(i + n);
      bondOf.set(i * n + j, bid);
    }
  }
  const match = maximumMatching(adj);
  if (match.some((m) => m < 0)) return null;
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (match[i] >= 0 && match[i] < n && match[i] > i) out.push(bondOf.get(i * n + match[i])!);
  return out;
}

/** A largest matching of a graph (any graph, odd rings too): each vertex's partner, or −1. Edmonds' blossom method. */
export function maximumMatching(adj: number[][]): number[] {
  const n = adj.length;
  const match = new Array<number>(n).fill(-1), p = new Array<number>(n).fill(-1), base = new Array<number>(n).fill(0);
  const used = new Array<boolean>(n).fill(false), blossom = new Array<boolean>(n).fill(false);
  const lca = (a: number, b: number) => {
    const seen = new Array<boolean>(n).fill(false);
    for (;;) { a = base[a]; seen[a] = true; if (match[a] < 0) break; a = p[match[a]]; }
    for (;;) { b = base[b]; if (seen[b]) return b; b = p[match[b]]; }
  };
  const markPath = (v: number, b: number, child: number) => {
    while (base[v] !== b) {
      blossom[base[v]] = blossom[base[match[v]]] = true;
      p[v] = child; child = match[v]; v = p[match[v]];
    }
  };
  const findPath = (root: number): number => {
    used.fill(false); p.fill(-1);
    for (let i = 0; i < n; i++) base[i] = i;
    used[root] = true;
    const q = [root];
    for (let h = 0; h < q.length; h++) {
      const v = q[h];
      for (const to of adj[v]) {
        if (base[v] === base[to] || match[v] === to) continue;
        if (to === root || (match[to] >= 0 && p[match[to]] >= 0)) {
          const cur = lca(v, to);
          blossom.fill(false);
          markPath(v, cur, to); markPath(to, cur, v);
          for (let i = 0; i < n; i++) if (blossom[base[i]]) { base[i] = cur; if (!used[i]) { used[i] = true; q.push(i); } }
        } else if (p[to] < 0) {
          p[to] = v;
          if (match[to] < 0) return to;
          used[match[to]] = true; q.push(match[to]);
        }
      }
    }
    return -1;
  };
  // a quick start: each vertex with a free neighbour paired with it
  for (let v = 0; v < n; v++) if (match[v] < 0) for (const to of adj[v]) if (match[to] < 0) { match[v] = to; match[to] = v; break; }
  for (let v = 0; v < n; v++) {
    if (match[v] >= 0) continue;
    let u = findPath(v);
    while (u >= 0) { const pv = p[u], ppv = match[pv]; match[u] = pv; match[pv] = u; u = ppv; }
  }
  return match;
}

/**
 * What an atom of an aromatic ring system does in a Kekulé structure of it: 'must' take one double
 * bond (a neutral carbon, N⁺ or O⁺ with room for one); 'none' (a saturated carbon, an N with a
 * third bond, as in N-methylpyrrole, a ring O or S between two aromatic bonds, a donating ion, B, an
 * "NH" written by hand); 'nh' (an unlabeled neutral ring N or P with just its two ring bonds: a
 * double bond, as in pyridine, or an H, as in pyrrole); 'pair' (such an N whose lone pair goes to a
 * metal or a dative bond, or one labeled "N": a double bond where it can); 'free' (anything else,
 * a ring S with three aromatic bonds among them: either).
 */
type KekuleRole = 'must' | 'none' | 'nh' | 'pair' | 'free';

function kekuleRoles(doc: Doc, todo: Set<number>, atoms: number[], written?: Pick<ReadonlyMap<number, number>, 'get'>): { roles: Map<number, KekuleRole>; hasCarbonIon: boolean; hasCation: boolean } {
  const roles = new Map<number, KekuleRole>();
  let hasCarbonIon = false, hasCation = false;
  for (const id of atoms) {
    const a = doc.atoms.get(id)!;
    let k = 0, other = 0, extra = false, double = false;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (todo.has(bid)) k++;
      else if (b.display === 'dative') extra = true;
      else if (outsideValence(b)) continue;
      else if (isMetalAtom(doc.atoms.get(b.a1 === id ? b.a2 : b.a1))) extra = true;
      else { const o = written?.get(bid) ?? b.order; other += o === 1.5 ? 1 : o; if (o >= 2) double = true; }
    }
    // (a bond at a later atom of a label is that atom's, not the ring atom's)
    const later = a.label && !a.group ? laterJoinValence(doc, id, a.label, other + k) : 0;
    if (later) { other -= later; double = other >= 2; }
    // (the label's own first atom, its element, charge, bonds and hydrogens: a file or a label typed with its group
    // first, PhP, may keep the atom a carbon)
    const g = a.label && a.label !== SYMBOLS[a.z] ? atomLabelGraph(a, other + k) : null, head = g?.atoms[0];
    const z = head && !head.dummy ? head.z : a.z;
    let role: KekuleRole = 'free';
    // (an atom with a double bond already, a quinone's C=O or a ring bond drawn double, needs none)
    if (double && z === 6) role = 'none';
    else if (z === 6 && !a.group) {
      const used = other + k;
      // (a singlet carbene, an imidazol-2-ylidene's C, keeps its pair and an empty orbital: no double bond)
      if (a.radical === 'singlet' && used >= 2) { roles.set(id, 'none'); continue; }
      if (aromaticCarbonIon(a.z, ringCarbonCharge(a), k)) {
        hasCarbonIon = true;
        // The drawing uses this same donor test to place the charged carbon's H.
        const room = a.label ? !labelOverValent(a.label, used + 1, chargeBeside(a)).length : used + 1 <= (maxValence(a.z, a.charge) ?? 4);
        role = room && !doc.inOddAromaticRing(id) ? 'must' : 'none';
      } else {
        const room = used < 4 && (!a.label || !labelOverValent(a.label, used + 1, chargeBeside(a)).length);
        role = !a.charge && room ? 'must' : 'none';
      }
    } else if (a.label && a.label !== SYMBOLS[a.z]) {
      // (an N⁺, P⁺, O⁺ or S⁺ labeled NH, NMe or O, as in pyridinium and pyrylium, still takes a double bond when
      // its label has room, whether the charge is the atom's or typed in the label, "NH+")
      const most = z === 7 || z === 15 ? 4 : z === 8 || z === 16 || z === 34 || z === 52 ? 3 : 0;
      const own = g ? g.bonds.reduce((t, x) => t + (x.a === 0 || x.b === 0 ? x.order : 0), head?.hCount ?? 0) : 0;
      const cation = most > 0 && (head?.charge ?? 0) + chargeBeside(a) > 0;
      role = cation && other + k + own < most && !labelOverValent(a.label, other + k + 1, chargeBeside(a)).length ? 'must' : 'none';
    }
    else if (a.radical) role = 'free';
    else if (a.z === 7 || a.z === 15) {
      if (a.charge > 0) role = 4 - other - k >= 1 ? 'must' : 'none';
      else if (a.charge < 0) role = 'none';
      else if (k === 2 && other === 0) role = extra || a.label ? 'pair' : 'nh';
      else role = 3 - other - k >= 1 ? 'free' : 'none';
    } else if (a.z === 8 || a.z === 16 || a.z === 34 || a.z === 52) {
      if (a.charge > 0) role = 3 - other - k >= 1 ? 'must' : 'none';
      // (a neutral one between two aromatic bonds gives the ring its lone pair, as furan's O; one
      // with more, as some files have, may take a double bond as before)
      else role = !a.charge && k === 2 && other === 0 ? 'none' : 'free';
    } else if (a.z === 5) role = 'none';
    if (role === 'must' && z !== 6) hasCation = true;
    roles.set(id, role);
  }
  return { roles, hasCarbonIon, hasCation };
}

/**
 * The shortest path of up to four atoms between two atoms along these bonds, not through `avoid`: its atoms,
 * `from` first (null if none so short). With `avoid` they make a ring of up to five; a longer way
 * round is not followed, as from each N of a macrocycle in turn that would be the whole ring again.
 */
function shortRingPath(doc: Doc, todo: Set<number>, from: number, to: number, avoid: number): number[] | null {
  const prev = new Map<number, number>([[from, -1]]), steps = new Map<number, number>([[from, 0]]);
  const q = [from];
  for (let h = 0; h < q.length; h++) {
    const x = q[h];
    if (x === to) {
      const path: number[] = [];
      for (let c = x; c !== -1; c = prev.get(c)!) path.push(c);
      return path.reverse();
    }
    const d = steps.get(x)! + 1;
    if (d > 3) continue;
    for (const bid of doc.adj.get(x) ?? []) {
      if (!todo.has(bid)) continue;
      const b = doc.bonds.get(bid)!;
      const o = b.a1 === x ? b.a2 : b.a1;
      if (o === avoid || prev.has(o)) continue;
      prev.set(o, x); steps.set(o, d);
      q.push(o);
    }
  }
  return null;
}

/**
 * Perfect matchings of a graph, kept as edges are taken away one at a time (Edmonds' blossom
 * method: J. Edmonds, "Paths, trees, and flowers", Can. J. Math. 1965, 17, 449–467). `cut(a, b)`
 * takes an edge out for good, `drop(a, b)` two vertices with all their edges; each tries to mend the
 * matching with one augmenting path and says whether it could (if not, nothing is changed).
 */
function blossomMatcher(adj: number[][]) {
  const n = adj.length;
  const match = maximumMatching(adj);
  const gone = new Set<string>(), dropped = new Array<boolean>(n).fill(false);
  const edge = (a: number, b: number) => (a < b ? a + ',' + b : b + ',' + a);
  const ok = (a: number, b: number) => !dropped[a] && !dropped[b] && !gone.has(edge(a, b));
  const p = new Array<number>(n).fill(-1), base = new Array<number>(n).fill(0);
  const used = new Array<boolean>(n).fill(false), blossom = new Array<boolean>(n).fill(false);
  const lca = (a: number, b: number) => {
    const seen = new Array<boolean>(n).fill(false);
    for (;;) { a = base[a]; seen[a] = true; if (match[a] < 0) break; a = p[match[a]]; }
    for (;;) { b = base[b]; if (seen[b]) return b; b = p[match[b]]; }
  };
  const markPath = (v: number, b: number, child: number) => {
    while (base[v] !== b) {
      blossom[base[v]] = blossom[base[match[v]]] = true;
      p[v] = child; child = match[v]; v = p[match[v]];
    }
  };
  // an augmenting path from `root` (unmatched) to another unmatched vertex, applied; false if none
  const augment = (root: number): boolean => {
    used.fill(false); p.fill(-1);
    for (let i = 0; i < n; i++) base[i] = i;
    used[root] = true;
    const q = [root];
    for (let h = 0; h < q.length; h++) {
      const v = q[h];
      for (const to of adj[v]) {
        if (!ok(v, to) || base[v] === base[to] || match[v] === to) continue;
        if (to === root || (match[to] >= 0 && p[match[to]] >= 0)) {
          const cur = lca(v, to);
          blossom.fill(false);
          markPath(v, cur, to); markPath(to, cur, v);
          for (let i = 0; i < n; i++) if (blossom[base[i]]) { base[i] = cur; if (!used[i]) { used[i] = true; q.push(i); } }
        } else if (p[to] < 0) {
          p[to] = v;
          if (match[to] < 0) {
            for (let u = to; u >= 0;) { const pv = p[u], ppv = match[pv]; match[u] = pv; match[pv] = u; u = ppv; }
            return true;
          }
          used[match[to]] = true; q.push(match[to]);
        }
      }
    }
    return false;
  };
  const saved = () => match.slice();
  const restore = (m: number[]) => { for (let i = 0; i < n; i++) match[i] = m[i]; };
  return {
    match,
    perfect: () => match.every((m, i) => m >= 0 || dropped[i]),
    cut(a: number, b: number): boolean {
      gone.add(edge(a, b));
      if (match[a] !== b) return true;
      const before = saved();
      match[a] = match[b] = -1;
      if (augment(a)) return true;
      gone.delete(edge(a, b)); restore(before); return false;
    },
    drop(a: number, b: number): boolean {
      const before = saved();
      dropped[a] = dropped[b] = true;
      const loose = [match[a], match[b]].filter((w) => w >= 0 && w !== a && w !== b);
      match[a] = match[b] = -1;
      for (const w of loose) match[w] = -1;
      if (!loose.length || (augment(loose[0]) && match[loose[1]] >= 0)) return true;
      dropped[a] = dropped[b] = false; restore(before); return false;
    },
  };
}

/**
 * A Kekulé structure for one aromatic ring system (`atoms`, joined by the 1½ bonds `todo`) with
 * a ring N or P that may carry an H, a singly charged ring carbon, or a cation (pyridinium's N⁺) that needs a double bond. Returns the bonds to make
 * double and which N or P atoms carry an H. Undefined when neither rule applies, and null when
 * there is no Kekulé structure under these rules.
 *
 * Every 'must' atom (kekuleRoles) gets a double bond. Then, one at a time, while a structure is
 * still left: an N next to a ring carbon with a C=O out of the ring keeps its H (the lactam NH of
 * 2-pyridone, guanine, xanthine, benzimidazolone), and so does an N in a five-membered ring of
 * carbons fused only to small rings (pyrrole, indole, carbazole, pyrrolopyrroles), or joined
 * through one-atom bridges to others that did not keep theirs (porphine's two NH, on opposite rings). The other N take a
 * double bond where they can, as many as can, so the rest have as few NH as the system allows
 * (imidazole one, pyridine none). Which N those are is decided one N at a time, the N least
 * suited to an H first; the sets of atoms a matching can cover form a matroid, so this gives the
 * best order. Suited first: an N in a five-membered ring (purine's 9H, not 1H or 3H); then one
 * bonded to an atom shared by two rings (1H-indazole, 1H-benzotriazole); then one bonded to both
 * an N and a C (1H-1,2,4-triazole, 1H-1,2,3-triazole, 1H-tetrazole); then one with more N two
 * bonds away (purine's N9, not N7); then the N drawn first (lowest id). A 'pair' N takes a
 * double bond before any 'nh' one. Each step is one augmenting-path search of a blossom
 * matching, without recursion. The drawing (Doc.valenceSum) and the files written from it
 * (toMolfile, through kekuleDoubles) use the same rules for placing those hydrogens.
 */
export function systemKekule(doc: Doc, todo: Set<number>, atoms: number[], written?: Pick<ReadonlyMap<number, number>, 'get'>): { doubles: Set<number>; nh: Set<number> } | null | undefined {
  const { roles, hasCarbonIon, hasCation } = kekuleRoles(doc, todo, atoms, written);
  const near = (id: number) => (doc.adj.get(id) ?? []).filter((bid) => todo.has(bid)).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; });
  // an N between two 1½ bonds that are in a ring through it (not O≈N≈O, an open chain), with the
  // other atoms of its ring when that has five or fewer (null for a larger one)
  const ring = new Map<number, number[] | null>();
  const inRing = new Map<number, boolean>();
  const ringBond = (id: number) => {
    const bid = (doc.adj.get(id) ?? []).find((x) => todo.has(x))!;
    if (!inRing.has(bid)) for (const [x, is] of systemRingBonds(doc, id, (b) => todo.has(b.id))) inRing.set(x, is);
    return !!inRing.get(bid);
  };
  for (const id of atoms) {
    if (roles.get(id) !== 'nh') continue;
    const ends = near(id);
    const path = ends.length === 2 ? shortRingPath(doc, todo, ends[0], ends[1], id) : null;
    if (!path && !(ends.length === 2 && ringBond(id))) roles.set(id, 'free');
    else ring.set(id, path);
  }
  if (!ring.size && !hasCarbonIon && !hasCation) return undefined;
  const verts = atoms.filter((id) => roles.get(id) !== 'none');
  const n = verts.length;
  const index = new Map(verts.map((a, i) => [a, i]));
  // the system doubled: each atom and its copy (n + i), each atom that may go without a double
  // bond joined to its own copy, so a perfect matching is a Kekulé structure
  const adj: number[][] = Array.from({ length: 2 * n }, () => []);
  const bondOf = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    for (const bid of doc.adj.get(verts[i]) ?? []) {
      if (!todo.has(bid)) continue;
      const b = doc.bonds.get(bid)!;
      const j = index.get(b.a1 === verts[i] ? b.a2 : b.a1);
      if (j === undefined || j <= i) continue;
      adj[i].push(j); adj[j].push(i); adj[i + n].push(j + n); adj[j + n].push(i + n);
      bondOf.set(i + ',' + j, bid);
    }
    if (roles.get(verts[i]) !== 'must') { adj[i].push(i + n); adj[i + n].push(i); }
  }
  const m = blossomMatcher(adj);
  if (!m.perfect()) return null;
  // the order the N are suited to an H, best first
  const fusion = (id: number) => near(id).length >= 3;
  const key = (id: number): number[] => {
    const ns = near(id);
    const z = ns.map((x) => doc.atoms.get(x)!.z);
    const n2 = new Set(ns.flatMap((x) => near(x)).filter((y) => y !== id && !ns.includes(y) && doc.atoms.get(y)!.z === 7)).size;
    return [ring.get(id) ? 0 : 1, ns.some(fusion) ? 0 : 1, z.includes(7) && z.includes(6) ? 0 : 1, -n2, id];
  };
  const keys = new Map([...ring.keys()].map((id) => [id, key(id)]));
  const suited = [...ring.keys()].sort((x, y) => { const p = keys.get(x)!, q = keys.get(y)!; for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; });
  const nh = new Set<number>();
  // 1. a lactam N, or an N in a five-membered ring of carbons, keeps its H while a structure is left
  // (and so do both N beside a singlet carbene: imidazol-2-ylidene is C3H4N2)
  const oxo = (id: number) => doc.atoms.get(id)!.z === 6 && (doc.atoms.get(id)!.radical === 'singlet' || (doc.adj.get(id) ?? []).some((bid) => {
    const b = doc.bonds.get(bid)!;
    const o = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
    return !todo.has(bid) && (written?.get(bid) ?? b.order) === 2 && (o.z === 8 || o.z === 16) && (!o.label || o.label === SYMBOLS[o.z]);
  }));
  // (a five-membered ring of carbons whose other aromatic bonds all lead into rings fused to it, as
  // in indole, carbazole and pyrrolopyrroles)
  const fusedOnly = (members: number[]) => members.every((r) => near(r).every((x) => {
    if (members.includes(x)) return true;
    let front = [x];
    const seen = new Set([r, x]);
    for (let d = 0; d < 3; d++) {
      const next: number[] = [];
      for (const y of front) for (const w of near(y)) {
        if (members.includes(w) && w !== r) return true;
        if (!seen.has(w) && !members.includes(w)) { seen.add(w); next.push(w); }
      }
      front = next;
    }
    return front.some((y) => near(y).some((w) => members.includes(w) && w !== r));
  }));
  // (pyrroles joined only through one-atom bridges, as in porphine, dipyrrins and corroles,
  // alternate: one next to a pyrrole that kept its H, two bonds from it, is left to the
  // fewest-NH rule, so porphine has its two NH on opposite rings)
  const kept: number[][] = [];
  /** How many of the kept rings each atom is in. */
  const keptAt = new Map<number, number>();
  const count = (members: number[], by: 1 | -1) => { for (const a of members) keptAt.set(a, (keptAt.get(a) ?? 0) + by); };
  const nextToKept = (members: number[]) => members.some((a) => near(a).some((b) => keptAt.get(b) || near(b).some((c) => c !== a && keptAt.get(c))));
  const keeps = (id: number) => {
    if (near(id).some(oxo)) return true;
    const members = [id, ...(ring.get(id) ?? [])];
    if (members.length !== 5 || !members.slice(1).every((x) => doc.atoms.get(x)!.z === 6)) return false;
    if (fusedOnly(members)) return true;
    if (nextToKept(members)) return false;
    kept.push(members);
    count(members, 1);
    return true;
  };
  for (const id of suited) {
    if (!keeps(id)) continue;
    if (m.drop(index.get(id)!, index.get(id)! + n)) nh.add(id);
    else if (kept.length && kept[kept.length - 1][0] === id) count(kept.pop()!, -1);
  }
  // 2. the rest take a double bond while one is left, least suited to an H first
  const order = [
    ...verts.filter((id) => roles.get(id) === 'pair'),
    ...[...suited].reverse().filter((id) => !nh.has(id)),
    ...verts.filter((id) => roles.get(id) === 'free'),
  ];
  for (const id of order) { const i = index.get(id)!; m.cut(i, i + n); }
  const doubles = new Set<number>();
  for (let i = 0; i < n; i++) {
    const j = m.match[i];
    if (j > i && j < n) doubles.add(bondOf.get(i + ',' + j)!);
    if (roles.get(verts[i]) === 'nh' && (nh.has(verts[i]) || j === i + n)) nh.add(verts[i]);
  }
  return { doubles, nh };
}

/** A 1½ bond counted in an aromatic ring: not to a metal, and not drawn outside valence. */
export function ringAromatic(doc: Doc, o: Bond): boolean {
  return o.order === 1.5 && !outsideValence(o) && !isMetalAtom(doc.atoms.get(o.a1)) && !isMetalAtom(doc.atoms.get(o.a2));
}

const aromaticRings = new WeakMap<Doc, { version: number; inRing: Map<number, boolean>; /** ringDoubles of each bond asked about, one set for its whole ring system. */ doubles: Map<number, ReadonlySet<number> | null> }>();

/** Forget what aromaticBondInRing worked out for this drawing (Doc.restoreVersion). */
export function forgetAromaticRings(doc: Doc): void {
  aromaticRings.delete(doc);
}

/**
 * Is this 1½ bond in a ring of counted 1½ bonds between non-metals? Worked out for the bond's own
 * ring system the first time one of its bonds is asked about in each version of the drawing, so
 * asking after each change to a large drawing looks only at that system.
 */
export function aromaticBondInRing(doc: Doc, bondId: number): boolean {
  const b = doc.bonds.get(bondId);
  if (!b || !ringAromatic(doc, b)) return false;
  let memo = aromaticRings.get(doc);
  if (memo?.version !== doc.version) {
    memo = { version: doc.version, inRing: new Map(), doubles: new Map() };
    aromaticRings.set(doc, memo);
  }
  if (!memo.inRing.has(bondId)) for (const [id, ring] of systemRingBonds(doc, b.a1)) memo.inRing.set(id, ring);
  return memo.inRing.get(bondId) ?? false;
}

/**
 * The bonds of this 1½ ring bond's whole ring system that are double where its double bonds are written out, or null when
 * it is in no aromatic ring, or its system has no such pattern but one that gives a ring S, Se or Te a double bond in
 * place of its lone pair (kekuleDoubles). Worked out once for a system in each version of the drawing.
 */
export function ringDoubles(doc: Doc, bondId: number): ReadonlySet<number> | null {
  if (!aromaticBondInRing(doc, bondId)) return null;
  const memo = aromaticRings.get(doc)!, known = memo.doubles.get(bondId);
  if (known !== undefined) return known;
  const system = new Set([bondId]);
  for (const id of system) {
    const b = doc.bonds.get(id)!;
    for (const a of [b.a1, b.a2]) for (const n of doc.adj.get(a) ?? []) if (!system.has(n) && aromaticBondInRing(doc, n)) system.add(n);
  }
  let doubles = kekuleDoubles(doc, system, true);
  if (doubles && [...doubles].some((id) => { const b = doc.bonds.get(id)!; return [b.a1, b.a2].some((a) => { const { z, charge } = doc.atoms.get(a)!; return !charge && (z === 16 || z === 34 || z === 52); }); })) doubles = null;
  for (const id of system) memo.doubles.set(id, doubles);
  return doubles;
}

/**
 * Each counted 1½ bond joined to atom `root` through such bonds, and whether it is in a ring of
 * them: all but the bridges (Tarjan's bridge finding, as ringBondIds, over this system alone).
 * `counts` says which bonds those are, when not every counted 1½ bond.
 */
function systemRingBonds(doc: Doc, root: number, counts = (b: Bond) => ringAromatic(doc, b)): Map<number, boolean> {
  const out = new Map<number, boolean>();
  const order = new Map<number, number>([[root, 0]]), low = new Map<number, number>([[root, 0]]);
  let t = 1;
  // (depth first, without recursion: each atom with the bond it came by and its bonds still to look at)
  const stack: { atom: number; via: number; bonds: number[]; k: number }[] = [{ atom: root, via: -1, bonds: doc.adj.get(root) ?? [], k: 0 }];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top.k < top.bonds.length) {
      const bid = top.bonds[top.k++];
      if (bid === top.via) continue;
      const o = doc.bonds.get(bid);
      if (!o || !counts(o)) continue;
      if (!out.has(bid)) out.set(bid, true);
      const w = o.a1 === top.atom ? o.a2 : o.a1;
      if (order.has(w)) { low.set(top.atom, Math.min(low.get(top.atom)!, order.get(w)!)); continue; }
      order.set(w, t); low.set(w, t); t++;
      stack.push({ atom: w, via: bid, bonds: doc.adj.get(w) ?? [], k: 0 });
      continue;
    }
    stack.pop();
    const up = stack[stack.length - 1];
    if (!up) continue;
    low.set(up.atom, Math.min(low.get(up.atom)!, low.get(top.atom)!));
    if (low.get(top.atom)! > order.get(up.atom)!) out.set(top.via, false);
  }
  return out;
}

/**
 * The 1½ bonds among these that can only be single. ChemDraw draws a 1½ bond with no ring circle
 * as a plain line, and some files have them where no aromatic ring can be (the maintainer's 2026-11-16
 * pyranose: the ring and its OH, OMe and anomeric bonds, all Order="1.5"). A 1½ bond is read as
 * single when it is in no ring of 1½ bonds, or when its ring system has no Kekulé structure
 * (its carbons can't each get a double bond). The drawing is not changed, so it saves as it came.
 * Bonds in `written` already have their order (the value) and are not part of any ring system
 * here; atoms next to them count them with that order. `keep`: a ring system it holds for is left
 * aromatic whether or not it has a Kekulé structure.
 */
export function aromaticAsSingle(doc: Doc, bonds: Iterable<number>, written: ReadonlyMap<number, number> = new Map(), keep?: (system: ReadonlySet<number>) => boolean): Set<number> {
  const out = new Set<number>();
  const ring = new Set<number>();
  for (const id of bonds) {
    if (doc.bonds.get(id)?.order !== 1.5 || out.has(id) || ring.has(id)) continue;
    if (!aromaticBondInRing(doc, id)) { out.add(id); continue; }
    // the ring system this bond is in: 1½ bonds joined to it that are in rings themselves
    const part = new Set<number>();
    const stack = [id];
    while (stack.length) {
      const bid = stack.pop()!;
      if (part.has(bid)) continue;
      part.add(bid);
      const b = doc.bonds.get(bid)!;
      for (const a of [b.a1, b.a2]) {
        for (const n of doc.adj.get(a) ?? []) {
          if (part.has(n) || out.has(n) || written.has(n) || doc.bonds.get(n)!.order !== 1.5) continue;
          if (aromaticBondInRing(doc, n)) stack.push(n);
          else out.add(n);
        }
      }
    }
    if (keep?.(part) || kekuleDoubles(doc, part, true, written)) for (const bid of part) ring.add(bid);
    else for (const bid of part) out.add(bid);
  }
  return out;
}

/**
 * The 1½ bonds among these that are single bonds in the drawing itself: aromaticAsSingle, but not
 * those of a ring system drawn with a circle or η-bonded to a metal. A neutral five-membered ring
 * of ferrocene has no Kekulé structure of its own (the molfile writer gives it a charge or a valence
 * first), and is a π-ligand, not a cyclopentane.
 */
export function drawnAsSingle(doc: Doc, bonds: Iterable<number>): Set<number> {
  return aromaticAsSingle(doc, bonds, undefined, (system) => {
    // (how many of the system's atoms each metal has a line to: three or more, a π-ligand drawn line by line)
    const lines = new Map<number, number>();
    const atoms = new Set<number>();
    for (const id of system) {
      const b = doc.bonds.get(id)!;
      if (b.circle) return true;
      atoms.add(b.a1); atoms.add(b.a2);
      for (const c of doc.centresOf.get(b.a1) ?? []) {
        const centre = doc.atoms.get(c);
        if (centre?.multi && !centre.variable && centre.multi.includes(b.a2)) return true;
      }
    }
    for (const id of atoms) for (const n of doc.neighbors(id)) if (isMetalAtom(n)) lines.set(n.id, (lines.get(n.id) ?? 0) + 1);
    return [...lines.values()].some((k) => k >= 3);
  });
}

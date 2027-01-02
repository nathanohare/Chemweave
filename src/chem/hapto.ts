// Hapto (η) bonds: a metal bonded to a ring or a π-bond as a whole (η⁵-cyclopentadienyl,
// η⁶-arene, η³-allyl, η²-alkene, an agostic C–H). The bond runs from the metal to a
// multicentre point in the middle of the atoms it holds (Atom.multi, saved for ChemDraw as a
// MultiAttachment node), and n in ηⁿ is how many atoms that is (IUPAC Red Book IR-10.2.5.1).

import type { Atom, Bond, BondDisplay, Doc } from '../model';
import { PARTIAL, isCentre, isMetalAtom, outsideValence } from '../model';
import { Vec, dist, distToSegment, inPolygon } from '../geom';
import { ringsThroughBond } from './aromatic';
import { ETA_LIGAND_VALENCE, implicitHydrogens } from './elements';
import { labelHydrogens, labelWithoutCharge } from './hydrogen-count';
import { labelCharge } from '../label-charge';
import { atomLabelGraph } from './labels';

/**
 * Whether these atoms, bonded to a metal through their middle, are an allene drawn as such, C=C=C, or
 * its like, C=C=O or N=C=N (the middle atom has both double bonds): a neutral ligand, not an allyl
 * anion, as the molfile writer leaves it.
 */
export function hapticAllene(doc: Doc, ids: readonly number[]): boolean {
  if (ids.length !== 3) return false;
  return ids.some((mid) => ids.every((id) => id === mid || doc.bondBetween(mid, id)?.order === 2));
}

/**
 * The two ends of each chain of three bonded to a metal through its middle whose middle carbon has a
 * double bond out of the chain (an η³ carbonate O–C(=O)–O, oxyallyl, trimethylenemethane): the molfile
 * writer reads an end drawn plain as an anion, with a hydrogen less than its bonds would give, so an end
 * that keeps them all, the OH of a hydrogencarbonate, is a label. Not a chain with a charge drawn on it, or
 * with a double bond out of an end (a quinone's), read as drawn. Each end with the other one.
 */
export function plainAnionEnds(doc: Doc): Map<number, number> {
  const out = new Map<number, number>();
  for (const c of doc.atoms.values()) {
    if (c.multi?.length !== 3 || c.variable) continue;
    const bondsOf = (id: number) => (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
    const far = (b: Bond, id: number) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
    if (!bondsOf(c.id).some((b) => isMetalAtom(far(b, c.id)))) continue;
    const chain = c.multi.map((id) => doc.atoms.get(id));
    if (chain.some((a) => !a || a.charge || a.radical)) continue;
    const mid = c.multi.find((m) => c.multi!.every((k) => k === m || doc.bondBetween(m, k)));
    if (mid === undefined || doc.atoms.get(mid)!.z !== 6) continue;
    const ends = c.multi.filter((m) => m !== mid);
    const away = bondsOf(mid).filter((b) => !ends.includes(far(b, mid).id));
    if (away.length !== 1 || away[0].order !== 2 || ends.some((m) => bondsOf(m).some((b) => b.order !== 1))) continue;
    ends.forEach((m, i) => { if ([6, 8, 16, 34, 52].includes(doc.atoms.get(m)!.z)) out.set(m, ends[1 - i]); });
  }
  return out;
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** ηⁿ, as written before a ligand's name or formula. */
export function haptoText(n: number): string {
  return 'η' + String(n).split('').map((d) => SUP[Number(d)]).join('');
}

/** How many atoms a multicentre point stands for (its n in ηⁿ). */
export const hapticity = (c: Atom): number => c.multi?.length ?? 1;

/** Twice the signed area of a polygon (positive when its points run clockwise on screen). */
function area2(pts: Vec[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s;
}

/**
 * The largest ring picked by pointing inside it: nine atoms, the largest
 * ring a metal is drawn bonded to the middle of (η⁹-cyclononatetraenyl).
 */
export const PICK_MAX_RING = 9;

/** The smallest ring drawn round a point (its atoms in order), or null: one with an atom within `reach` of it. */
export function ringAround(doc: Doc, p: Vec, ok?: (atomId: number) => boolean, reach = 2.2 * (doc.style.bondLength || 14.4), /** Which bonds a ring may be made of. */ okBond: (b: Bond) => boolean = () => true): number[] | null {
  let best: number[] | null = null, bestArea = Infinity;
  const seen = new Set<number>();
  for (const a of doc.atomsNear(p, reach)) {
    if (a.multi) continue;
    for (const bid of doc.adj.get(a.id) ?? []) {
      if (seen.has(bid)) continue;
      seen.add(bid);
      if (!okBond(doc.bonds.get(bid)!)) continue;
      // (a ring of bonds: not one closed by a hydrogen, dative or ionic bond, nor through an atom that can't be picked: a hidden
      // shortcut atom inside a ring would otherwise make every shortest ring pass through it)
      for (const ring of ringsThroughBond(doc, bid, PICK_MAX_RING, (e) => !outsideValence(e) && okBond(e) && (!ok || (ok(e.a1) && ok(e.a2))))) {
        if (ring.some((id) => doc.atoms.get(id)?.multi)) continue;
        // (a ring with an atom that can't be picked is no ring to pick: the next one out may be)
        if (ok && !ring.every(ok)) continue;
        const pts = ring.map((id) => doc.atoms.get(id)!);
        if (!inPolygon(p, pts)) continue;
        const ar = Math.abs(area2(pts));
        if (ar < bestArea) { bestArea = ar; best = ring; }
      }
    }
  }
  return best;
}

/**
 * The π-system a hapto bond drawn to `p` would hold: the multicentre point already there, the
 * ring round the point, or the bond the point is on (η²). Atoms in `skip` (the metal itself)
 * are never part of it.
 */
export function haptoTarget(doc: Doc, p: Vec, skip?: number, ok?: (atomId: number) => boolean): { centre?: Atom; atoms: number[]; at: Vec } | null {
  const L = doc.style.bondLength || 14.4;
  // (a Markush variable attachment point is no π-system: a substituent's bond to one of the ring's atoms)
  for (const a of doc.atomsNear(p, 0.35 * L)) if (a.multi && !a.variable && a.id !== skip && (!ok || (ok(a.id) && a.multi.every(ok)))) return { centre: a, atoms: a.multi, at: a };
  // a bond under the pointer: η² (an alkene, an alkyne, an agostic C–H)
  let bb: Bond | null = null, bd = 0.22 * L;
  for (const b of doc.bondsNear(p, bd)) {
    if (b.a1 === skip || b.a2 === skip || (ok && !(ok(b.a1) && ok(b.a2)))) continue;
    const q = doc.atoms.get(b.a1), r = doc.atoms.get(b.a2);
    if (!q || !r || q.multi || r.multi || isMetalAtom(q) || isMetalAtom(r)) continue;
    const d = distToSegment(p, q, r);
    if (d < bd) { bd = d; bb = b; }
  }
  if (bb) {
    const q = doc.atoms.get(bb.a1)!, r = doc.atoms.get(bb.a2)!;
    return { atoms: [bb.a1, bb.a2], at: { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 } };
  }
  const ring = ringAround(doc, p, ok);
  if (ring && !ring.includes(skip ?? -1)) {
    const c = doc.centreOf({ multi: ring })!;
    // well inside the ring, not just near its edge
    const rim = Math.min(...ring.map((id) => dist(doc.atoms.get(id)!, c)));
    if (dist(p, c) <= rim * 0.8) return { atoms: ring, at: c };
  }
  return null;
}

/** η³ and larger ligands bonded to a metal are drawn delocalized (Settings > Drawing). */
export const haptoLook = { delocalized: true };

/** How a π-system bonded as one is drawn delocalized: a ring (a circle inside it) or an allyl (an arc). */
export type PiLook = { kind: 'ring'; ring: number[] } | { kind: 'arc'; chain: number[] };

/**
 * The delocalized look of a multicentre point's π-system, when it is drawn that way: bonded to
 * a metal, η³ over three atoms in a row (an allyl) or η⁵ and up over a whole ring (Cp, an arene,
 * a cycloheptatrienyl), unless switched to its Kekulé form. Null otherwise.
 */
export function piLook(doc: Doc, c: Atom): PiLook | null {
  const m = c.multi;
  if (!haptoLook.delocalized || c.variable || c.kekule || !m || m.length < 3 || !(doc.adj.get(c.id)?.length)) return null;
  const set = new Set(m);
  const nbrs = (id: number) => (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; }).filter((o) => set.has(o));
  // a chain (an allyl, an η⁴-diene, a pentadienyl): an arc along it
  const chain = chainOrder(m, nbrs);
  if (chain) return { kind: 'arc', chain };
  // a ring: each atom bonded to two others of it, all in one loop (not a 4-ring: cyclobutadiene stays Kekulé)
  if (m.length === 4 || !m.every((id) => nbrs(id).length === 2)) return null;
  const ring = [m[0]];
  let prev = -1, at = m[0];
  for (;;) {
    const next = nbrs(at).find((o) => o !== prev)!;
    if (next === m[0]) break;
    if (ring.includes(next)) return null;
    ring.push(next);
    prev = at;
    at = next;
  }
  return ring.length === m.length ? { kind: 'ring', ring } : null;
}

/** The delocalized π-systems a bond is drawn in (none for most bonds). */
export function piLooksOf(doc: Doc, b: Bond): PiLook[] {
  const out: PiLook[] = [];
  const c1 = doc.centresOf.get(b.a1);
  if (!c1?.length) return out;
  for (const cid of c1) {
    const c = doc.atoms.get(cid);
    if (!c?.multi?.includes(b.a2)) continue;
    const look = piLook(doc, c);
    if (!look) continue;
    const list = look.kind === 'ring' ? look.ring : look.chain;
    const i = list.indexOf(b.a1), j = list.indexOf(b.a2);
    const next = (x: number, y: number) => Math.abs(x - y) === 1 || (look.kind === 'ring' && Math.abs(x - y) === list.length - 1);
    if (i >= 0 && j >= 0 && next(i, j)) out.push(look);
  }
  return out;
}

/**
 * The arc drawn over an allyl a–b–c: a curve inside the angle at b, a double bond's spacing in
 * from the bonds and running along them at its ends, which stop short of a and c as a double
 * bond's inner line does. A quadratic curve: its start, its control point (where the two inner
 * lines meet) and its end; null when the three atoms are in a straight line.
 */
export function allylArc(a: Vec, b: Vec, c: Vec, gap: number): { from: Vec; ctrl: Vec; to: Vec } | null {
  const u1 = { x: a.x - b.x, y: a.y - b.y }, u2 = { x: c.x - b.x, y: c.y - b.y };
  const l1 = Math.hypot(u1.x, u1.y), l2 = Math.hypot(u2.x, u2.y);
  if (l1 < 1e-9 || l2 < 1e-9) return null;
  const d1 = { x: u1.x / l1, y: u1.y / l1 }, d2 = { x: u2.x / l2, y: u2.y / l2 };
  const bis = { x: d1.x + d2.x, y: d1.y + d2.y }, bl = Math.hypot(bis.x, bis.y);
  if (bl < 1e-6) return null;
  const inward = { x: bis.x / bl, y: bis.y / bl };
  // half the angle at b: the inner lines meet gap / sin(half) from b along the bisector
  const half = Math.acos(Math.max(-1, Math.min(1, d1.x * d2.x + d1.y * d2.y))) / 2;
  const ctrl = { x: b.x + inward.x * gap / Math.sin(half), y: b.y + inward.y * gap / Math.sin(half) };
  // each bond's inner side, toward the bisector
  const side = (d: Vec) => { const n = { x: -d.y, y: d.x }; return n.x * inward.x + n.y * inward.y >= 0 ? n : { x: d.y, y: -d.x }; };
  const n1 = side(d1), n2 = side(d2);
  const from = { x: a.x - d1.x * l1 * 0.2 + n1.x * gap, y: a.y - d1.y * l1 * 0.2 + n1.y * gap };
  const to = { x: c.x - d2.x * l2 * 0.2 + n2.x * gap, y: c.y - d2.y * l2 * 0.2 + n2.y * gap };
  return { from, ctrl, to };
}

/** The atoms of `m` in order along an open chain (each bonded to the next), or null if they aren't one. */
export function chainOrder<T>(m: T[], nbrs: (id: T) => T[]): T[] | null {
  const ends = m.filter((id) => nbrs(id).length === 1);
  if (ends.length !== 2 || m.some((id) => nbrs(id).length > 2)) return null;
  const out = [ends[0]];
  let prev: T | null = null, at = ends[0];
  while (out.length < m.length) {
    const next = nbrs(at).find((o) => o !== prev);
    if (next === undefined || out.includes(next)) return null;
    out.push(next);
    prev = at;
    at = next;
  }
  return out;
}

type Quad = { from: Vec; ctrl: Vec; to: Vec };
const half = (q: Quad, first: boolean): Quad => {
  const mid = { x: (q.from.x + 2 * q.ctrl.x + q.to.x) / 4, y: (q.from.y + 2 * q.ctrl.y + q.to.y) / 4 };
  return first
    ? { from: q.from, ctrl: { x: (q.from.x + q.ctrl.x) / 2, y: (q.from.y + q.ctrl.y) / 2 }, to: mid }
    : { from: mid, ctrl: { x: (q.ctrl.x + q.to.x) / 2, y: (q.ctrl.y + q.to.y) / 2 }, to: q.to };
};

/**
 * The arc drawn along a π chain bonded to a metal (an allyl, an η⁴-butadiene), split into the
 * pieces each bond draws: `pieces[k]` lies along the bond from pts[k] to pts[k + 1]. For three
 * atoms it is allylArc's curve; for more, one curve through the inner corner of each middle
 * atom, smooth where they meet. Null when an angle is straight.
 */
export function chainArc(pts: Vec[], gap: number): Quad[][] | null {
  const n = pts.length;
  if (n < 3) return null;
  // each middle atom's curve, as allyl's, ending halfway to the next corner
  const curves: Quad[] = [];
  for (let i = 1; i < n - 1; i++) {
    const q = allylArc(pts[i - 1], pts[i], pts[i + 1], gap);
    if (!q) return null;
    curves.push(q);
  }
  for (let i = 0; i + 1 < curves.length; i++) {
    const m = { x: (curves[i].ctrl.x + curves[i + 1].ctrl.x) / 2, y: (curves[i].ctrl.y + curves[i + 1].ctrl.y) / 2 };
    curves[i].to = m;
    curves[i + 1].from = m;
  }
  const pieces: Quad[][] = pts.slice(1).map(() => []);
  curves.forEach((q, i) => {
    // curve i turns at atom i + 1: its first half along bond i, its second along bond i + 1
    pieces[i].push(half(q, true));
    pieces[i + 1].push(half(q, false));
  });
  return pieces;
}

/** The multicentre point standing for these atoms, made if there isn't one. Call inside an edit. */
export function centreFor(doc: Doc, atoms: number[], scale?: number): Atom {
  const want = [...new Set(atoms)].sort((a, b) => a - b);
  const key = want.join(' ');
  for (const id of doc.centresOf.get(want[0]) ?? []) {
    const c = doc.atoms.get(id);
    // (not a variable attachment point over the same atoms, which is a substituent's, not a metal's)
    if (c?.multi && !c.variable && [...c.multi].sort((a, b) => a - b).join(' ') === key) return c;
  }
  const at = doc.centreOf({ multi: want })!;
  return doc.addAtom(at.x, at.y, 0, { multi: atoms.slice(), ...(scale && scale !== 1 ? { s: scale } : {}) });
}

/**
 * Bond an atom (the metal) to the middle of these atoms (a ring, a π-bond, an allyl), as one
 * hapto bond. With two or more atoms; one atom gets an ordinary bond. Call inside an edit.
 */
export function bondHapto(doc: Doc, metal: number, atoms: number[], display: BondDisplay = 'solid'): Bond | null {
  const list = [...new Set(atoms)].filter((id) => id !== metal && doc.atoms.has(id) && !doc.atoms.get(id)!.multi);
  if (!list.length) return null;
  const m = doc.atoms.get(metal)!;
  if (list.length === 1) return doc.bondBetween(metal, list[0]) ?? doc.addBond(metal, list[0], 1, display, m.s && m.s !== 1 ? { s: m.s } : {});
  const c = centreFor(doc, list, m.s);
  return doc.bondBetween(metal, c.id) ?? doc.addBond(metal, c.id, 1, display, m.s && m.s !== 1 ? { s: m.s } : {});
}

/** The hapto bonds of a metal: each with its multicentre point. */
export function haptoBonds(doc: Doc, metal: number): { bond: Bond; centre: Atom }[] {
  const out: { bond: Bond; centre: Atom }[] = [];
  for (const bid of doc.adj.get(metal) ?? []) {
    const b = doc.bonds.get(bid)!;
    const c = doc.atoms.get(b.a1 === metal ? b.a2 : b.a1);
    if (c && isCentre(c) && !c.variable) out.push({ bond: b, centre: c });
  }
  return out;
}

/** The bond's multicentre end, if it is a hapto bond. */
export function centreEnd(doc: Doc, b: Bond): Atom | null {
  const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
  return p?.multi ? p : q?.multi ? q : null;
}

/** The bond's multicentre end when it is a metal's hapto bond: not a variable attachment's bond. */
export function haptoEnd(doc: Doc, b: Bond): Atom | null {
  const c = centreEnd(doc, b);
  return c && !c.variable ? c : null;
}

const CARBON_FAMILY = new Set([6, 14, 32]);

/** How each atom beside a metal counts its bonds (Doc.valenceSum), the ligands' own atoms among `ids` too. */
const counts = (doc: Doc, ids: readonly number[]): string => ids.map((id) => implicitHydrogens(doc.atoms.get(id)!.z, doc.valenceSum(id), doc.atoms.get(id)!.charge)).join();

/**
 * Turn a hapto bond into one bond to each of its atoms (some draw ferrocene that way). The
 * ligand keeps its formula. Call inside an edit.
 */
export function splitHapto(doc: Doc, bondId: number): number[] {
  const b = doc.bonds.get(bondId);
  if (!b) return [];
  // (a variable attachment's bond goes to one of its atoms, not to all of them)
  const c = haptoEnd(doc, b);
  if (!c) return [];
  const metal = c.id === b.a1 ? b.a2 : b.a1;
  const display = b.display === 'dative' ? 'solid' : b.display;
  const atoms = c.multi!, free = atoms.filter((id) => !doc.bondBetween(metal, id));
  // (the atoms whose hydrogens are to stay: the ligand's, and those joined to it)
  const near = [...new Set(atoms.flatMap((id) => [id, ...(doc.adj.get(id) ?? []).map((x) => { const y = doc.bonds.get(x)!; return y.a1 === id ? y.a2 : y.a1; })]))].filter((id) => { const a = doc.atoms.get(id)!; return !a.multi && !isMetalAtom(a); });
  const was = counts(doc, near);
  // The two atoms of an alkene or alkyne each get a bond of their own, so their double or triple bond is
  // drawn with one bond less, a metallacyclopropane or -propene: the ligand keeps its hydrogens.
  const pi = atoms.length === 2 && free.length === 2 && !outsideValence({ order: 1, display }) ? doc.bondBetween(atoms[0], atoms[1]) : undefined;
  const order = pi?.order;
  doc.removeBond(bondId);
  if (pi && (order === 2 || order === 3)) doc.updateBond(pi.id, { order: order === 3 ? 2 : 1 });
  // (a wedge narrow at the middle of the ligand is narrow at each of its atoms)
  const out = free.map((id) => (b.a1 === c.id ? doc.addBond(id, metal, 1, display, b.s ? { s: b.s } : {}) : doc.addBond(metal, id, 1, display, b.s ? { s: b.s } : {})).id);
  // The lines to a ring, an allyl or a diene take none of its atoms' valence (lineLigands). Where they would
  // take a hydrogen's place (an agostic C–H, two atoms of a benzene ring, an alkyne beside a carbon with a bond
  // of its own to the metal) they are partial bonds, which don't. So are those to two atoms on a single bond (an H₂, an
  // Si–H, a C–H of a full carbon): they share its one pair, where two bonds would give the metal two.
  if (order === 1 || counts(doc, near) !== was) {
    if (pi && order !== undefined) doc.updateBond(pi.id, { order });
    for (const id of out) doc.updateBond(id, { order: PARTIAL });
  }
  return out;
}

/**
 * The metal bonded to the middle of these atoms by one hapto bond, in place of any bonds it had to each
 * of them. A metallacyclopropane's two atoms, whose bonds to the metal go, are the alkene it was split
 * from again (splitHapto), and a metallacyclopropene's the alkyne, with the hydrogens kept. Call inside an edit.
 */
export function joinHapto(doc: Doc, metal: number, atoms: readonly number[]): void {
  const own = atoms.map((id) => doc.bondBetween(metal, id));
  const pi = atoms.length === 2 && own.every((b) => b?.order === 1 && !outsideValence(b) && !doc.haptoWritten(b.a1 === metal ? b.a2 : b.a1)?.spokes.has(b.id)) ? doc.bondBetween(atoms[0], atoms[1]) : undefined;
  // (only where both atoms have room for one bond more: not between the nitrogens of a hydrazine or a
  // pyrazolate, nor two carbons labeled CH2 that have their double bond already)
  const room = (id: number) => {
    const a = doc.atoms.get(id)!;
    const used = (doc.adj.get(id) ?? []).map((x) => doc.bonds.get(x)!).filter((y) => !outsideValence(y) && !own.includes(y)).reduce((t, y) => t + y.order, 0);
    const h = a.label ? labelHydrogens(labelWithoutCharge(a.label, a.z), a.z) : 0;
    // (a group's label, CHPh, keeps its own hydrogens whatever the bonds are)
    if (h === null && pi?.order === 2) return false;
    // (an N⁺ or O⁺ makes a bond more than the neutral atom, a B⁺ one less; a carbon makes one less with either charge)
    const q = a.charge || labelCharge(a.label ?? '');
    const most = (ETA_LIGAND_VALENCE[a.z] ?? 0) + (CARBON_FAMILY.has(a.z) ? -Math.abs(q) : a.z === 5 ? -q : q);
    return used + (h ?? 0) + 1 <= most;
  };
  const raise = (pi?.order === 1 || pi?.order === 2) && atoms.every(room);
  for (const b of own) if (b) doc.removeBond(b.id);
  if (raise) doc.updateBond(pi.id, { order: pi.order === 2 ? 3 : 2 });
  bondHapto(doc, metal, [...atoms]);
}

/**
 * The carbon of a carbonyl or isocyanide ligand drawn with plain atoms, M–C≡O or M–C≡N–R, given the atom
 * at its far end: both go to the chemistry engine as M←C⁻≡O⁺ and M←C⁻≡N⁺–R, which is how they are
 * written (as drawn, the oxygen of the first is refused by every reader, and the nitrogen of the second
 * has four bonds, which no neutral nitrogen has). Null for anything else: a cyanide M–C≡N, whose nitrogen
 * carries nothing, is read as it is drawn, and so is one whose nitrogen holds a hydrogen bond or is given
 * a pair by what is beside it.
 * `carries`: how many more bonds the far atom has, none for a carbonyl and one, to a carbon, for an
 * isocyanide.
 */
function metalTriple(doc: Doc, a: Atom, end: number, carries: number, inSet?: ReadonlySet<number>): Atom | null {
  // (a label holds what the atom carries: the "NMe" of M–C≡NMe is drawn with the triple bond alone)
  const byLabel = !!a.label;
  if (a.charge || (byLabel ? !carries || firstElement(a, 3) !== end : a.z !== end)) return null;
  // (what is written: a ligand is read from the atoms that go with it, so a selection that leaves the
  // R of M–C≡N–R out is a cyanide as it is drawn, not an isocyanide with its R missing)
  if (inSet && !inSet.has(a.id)) return null;
  const all = (doc.adj.get(a.id) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !inSet || inSet.has(b.a1 === a.id ? b.a2 : b.a1));
  const plain = all.filter((b) => b.display !== 'hydrogen' && b.display !== 'dative' && !outsideValence(b));
  if (all.length !== plain.length || plain.length !== (byLabel ? 1 : 1 + carries)) return null;
  const triple = plain.find((b) => b.order === 3);
  if (!triple || plain.some((b) => b !== triple && b.order !== 1)) return null;
  const far = plain.filter((b) => b !== triple).map((b) => doc.atoms.get(b.a1 === a.id ? b.a2 : b.a1));
  if (far.some((x) => !x || x.z !== 6 || isMetalAtom(x))) return null;
  const c = doc.atoms.get(triple.a1 === a.id ? triple.a2 : triple.a1);
  if (!c || c.z !== 6 || c.label || c.charge || (inSet && !inSet.has(c.id))) return null;
  return (doc.adj.get(c.id) ?? []).some((id) => {
    const b = doc.bonds.get(id)!, m = doc.atoms.get(b.a1 === c.id ? b.a2 : b.a1);
    return isMetalAtom(m) && (!inSet || (m !== undefined && inSet.has(m.id)));
  }) ? c : null;
}

/** The carbon of a carbonyl ligand drawn M–C≡O, given its oxygen (metalTriple). `inSet`: the atoms written, where only some are. */
export function metalCarbonyl(doc: Doc, a: Atom, inSet?: ReadonlySet<number>): Atom | null {
  return metalTriple(doc, a, 8, 0, inSet);
}

/** The carbon of an isocyanide ligand drawn M–C≡N–R, given its nitrogen, its R in a label or drawn (metalTriple). `inSet`: the atoms written, where only some are. */
export function metalIsocyanide(doc: Doc, a: Atom, inSet?: ReadonlySet<number>): Atom | null {
  return metalTriple(doc, a, 7, 1, inSet);
}

/** The element an atom joins its bonds (`ext` of them) by, its label's first atom where it has one: an atom read from a file is a carbon by its number whatever its label is. */
export const firstElement = (a: Atom, ext: number): number | undefined => (a.label ? atomLabelGraph(a, ext)?.atoms[0]?.z : a.z);

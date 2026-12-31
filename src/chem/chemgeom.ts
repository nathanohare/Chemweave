// Where new atoms go: the direction of a sprouted bond, ring placement (free, fused to a
// bond, or on an atom), chains, and merging new atoms into existing ones that land on
// the same spot. All positions are in points with y running down.

import { nudgeOver } from './atom-place';
import { Doc, Atom, Bond, BondDisplay, isMetalAtom, isWedge, outsideValence, radicalElectrons } from '../model';
import { ringsThroughBond, takesBonds } from './aromatic';
import { groupNumber, SYMBOLS, tablePosition } from './elements';
import { keepChairs } from './ring-views';
import { bracketedCopy, followBrackets } from './bracket-refit';
import { atomDrawn, atomPickable } from '../editor/frames';
import { Vec, add, sub, mul, norm, perp, dot, angleOf, fromAngle, dist, normAngle, DEG } from '../geom';

/** New atoms closer than this fraction of a bond length to an existing atom join it. */
export const MERGE_FRACTION = 0.25;

/**
 * Whether what is added to a structure takes that structure's own look (its bond length, line
 * widths, label size and colour) rather than the drawing style's: so a structure pasted from
 * elsewhere, drawn with other settings, stays consistent as it is added to (Settings ▸ General).
 */
export const matchStructure = { on: true };

/**
 * The shortest bond length, in points, a new bond matches its structure to (half a point, under
 * a fifth of a millimeter: no structure drawn to be read has bonds that short). A structure drawn
 * small on purpose, at a fifth of the style's size say, is matched as it is.
 */
const MIN_MATCH = 0.5;

/**
 * The most bonds one chain drawn by dragging has: far more than any chain drawn by hand, so it
 * only stops a drag from a structure with bonds just over MIN_MATCH long running to thousands.
 */
const MAX_CHAIN = 1000;

/** How many bonds near an atom are measured for its structure's bond length. */
const NEAR_BONDS = 24;

/** The length of a new bond from `near`: its structure's own bond length (see matchStructure), else the style's. */
export function bondLength(doc: Doc, near?: Atom): number {
  const own = doc.style.bondLength * (near?.s ?? 1);
  // (a structure imported with bonds a hundredth of a point long is not matched: its bonds are
  // no guide, and chains drawn from it would run to thousands of bonds; the style's length is used)
  const matched = near && matchStructure.on ? structureBondLength(doc, near) : null;
  return matched === null || matched < MIN_MATCH ? own : matched;
}

/**
 * The bond length of the structure round an atom: the median of the bonds nearest it (a bond
 * stretched by hand counts for little). Null when there are none to go by, or the structure is
 * drawn in perspective (a conformer, whose bonds are foreshortened).
 */
export function structureBondLength(doc: Doc, near: Atom): number | null {
  const lens: number[] = [];
  const seen = new Set<number>([near.id]);
  let ring = [near.id];
  while (ring.length && lens.length < NEAR_BONDS) {
    const next: number[] = [];
    for (const id of ring) {
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        const o = b.a1 === id ? b.a2 : b.a1;
        if (seen.has(o)) continue;
        seen.add(o);
        next.push(o);
        const x = doc.atoms.get(id)!, y = doc.atoms.get(o)!;
        if (x.xyz || y.xyz || x.depth !== undefined || y.depth !== undefined) return null;
        if (x.multi || y.multi) continue;
        const d = dist(x, y);
        if (d > 0) lens.push(d);
      }
    }
    ring = next;
  }
  if (!lens.length) return null;
  lens.sort((a, b) => a - b);
  const m = lens.length >> 1;
  return lens.length % 2 ? lens[m] : (lens[m - 1] + lens[m]) / 2;
}

/**
 * What a new atom and bond joined to `from` (an atom, or a bond a ring is fused to) take from
 * it: its scale and, matching the structure, its colours and its bonds' line width.
 */
export function lookFrom(doc: Doc, from: Atom | Bond | undefined): { atom: Partial<Atom>; bond: Partial<Bond> } {
  if (!from) return { atom: {}, bond: {} };
  const sc = (v: number | undefined) => (v && v !== 1 ? { s: v } : {});
  if (!matchStructure.on) return { atom: sc(from.s), bond: sc(from.s) };
  const isBond = 'a1' in from;
  // (a hapto bond, to a ring's middle, is no guide to the structure's lines)
  const bond = isBond ? from : (doc.adj.get(from.id) ?? []).map((id) => doc.bonds.get(id)!).find((b) => !doc.atoms.get(b.a1 === from.id ? b.a2 : b.a1)?.multi);
  const atom = isBond ? doc.atoms.get(from.a1) : from;
  return {
    atom: { ...sc(atom?.s ?? from.s), ...(atom?.color ? { color: atom.color } : {}) },
    bond: { ...sc(bond ? bond.s : from.s), ...(bond?.color ? { color: bond.color } : {}) },
  };
}

/** An existing atom at p (within the merge distance), ignoring `except`, and any atom `ok` refuses (the editor passes what Lock Structures holds). */
export function atomAt(doc: Doc, p: Vec, tol: number, except?: Set<number>, ok?: (atomId: number) => boolean): Atom | undefined {
  let best: Atom | undefined;
  let bd = tol;
  for (const a of doc.atomsNear(p, tol)) {
    // (a ring's middle, where a metal's hapto bond ends, is not an atom to join; nor is an atom of a
    // ChemDraw object hidden in the Selection Pane, which isn't shown and can't be picked; nor one of a
    // hidden or locked figure's structures: atomPickable)
    if (except?.has(a.id) || a.multi || !atomPickable(doc, a.id) || (ok && !ok(a.id))) continue;
    const d = dist(a, p);
    if (d <= bd) { bd = d; best = a; }
  }
  return best;
}

/** How crowded a spot is: larger when existing atoms sit close to it. */
function crowding(doc: Doc, p: Vec, L: number, ignore: Set<number>): number {
  let c = 0;
  for (const a of doc.atomsNear(p, L * 0.9)) {
    // (an atom that isn't drawn, a hidden figure's, takes no room)
    if (ignore.has(a.id) || !atomDrawn(doc, a.id)) continue;
    c += 1 - dist(a, p) / (L * 0.9);
  }
  return c;
}

/**
 * Whether an atom of element `z` whose two bonds have these orders is linear (sp) and so drawn
 * with its bonds at 180°, as the IUPAC graphical representation recommendations (2008) ask: a
 * triple bond and one other (an alkyne or nitrile carbon, a diazonium N), or two double bonds on
 * a main-group atom with no electrons left over (an allene, ketene, CO2, isocyanate or azide centre,
 * Si or P⁺; not S or Se, as SO2 is bent, nor P or S⁺, which has room for a third bond: lonePairBent).
 */
export function linearOrders(z: number, orders: number[], charge = 0): boolean {
  if (orders.length !== 2) return false;
  if (orders.includes(3)) return true;
  // (a C or N with a lone pair left, C2− or N−, is bent too: the same rule Clean Up uses; #797 review.
  // Any other main-group atom with no electrons left over, Si or P⁺, is straight too, as Clean Up
  // draws it; coordinators #1151. A transition metal gets no answer here, so it is left as drawn)
  return orders[0] === 2 && orders[1] === 2 && mainGroup(z) && !lonePairBent(z, charge);
}

/** Whether element `z` is a main-group element (groups 1, 2 and 13 to 18; not helium's 1s shell alone). */
function mainGroup(z: number): boolean {
  const at = tablePosition(z);
  return !!at && at.row <= 7 && z !== 2 && (at.col <= 2 || at.col >= 13);
}

const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const digitOf = (c: string): number => (c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : SUP_DIGITS.indexOf(c));
const PLUS = '+⁺', MINUS = '-−⁻';

/**
 * The element and charge an atom's label shows when it is the atom's own element, with a mass
 * number typed before it or a charge after it (³⁴S, S+, S2+, S⁻): the bent rule and straightening
 * read these, not the label's text (coordinators #1174). Null for a group label (SO, Ph, CO2Me).
 * A charge set on the atom counts over one typed into the label. A charge's digits are all of one
 * kind: S2²⁻ is a count and a charge, a group label.
 */
export function labelElement(a: { z: number; label?: string | null; charge?: number }): { z: number; charge: number } | null {
  const own = a.charge ?? 0;
  const t = a.label?.trim();
  const sym = SYMBOLS[a.z];
  if (!t || t === sym) return { z: a.z, charge: own };
  let i = 0, j = t.length;
  while (i < j && digitOf(t[i]) >= 0) i++;
  // (bounded: j only goes down, to i)
  while (j > i && (digitOf(t[j - 1]) >= 0 || PLUS.includes(t[j - 1]) || MINUS.includes(t[j - 1]))) j--;
  if (t.slice(i, j) !== sym) return null;
  const tail = t.slice(j);
  if (!tail) return { z: a.z, charge: own };
  // (a charge is digits then one sign, 2+ or ²⁺, or a sign alone: digits with no sign are a count,
  // S2 or O3, a group of atoms, not this atom; two signs, S+-, are not a charge either)
  const last = tail[tail.length - 1];
  const sign = PLUS.includes(last) ? 1 : MINUS.includes(last) ? -1 : 0;
  if (!sign) return null;
  const digits = tail.slice(0, -1);
  if (/[0-9]/.test(digits) && [...digits].some((c) => SUP_DIGITS.includes(c))) return null;
  let n = 0;
  for (const c of digits) {
    const d = digitOf(c);
    if (d < 0) return null;
    n = n * 10 + d;
  }
  return { z: a.z, charge: own || sign * (n || 1) };
}

/**
 * Whether a main-group atom with two double bonds is bent for what else it holds, counting its valence
 * electrons from its group less its charge: a lone pair (VSEPR: AX2E, as the S of SO2), or, on an atom
 * other than C or N, one electron, for an implied H or a third bond still to be drawn (AX3, trigonal, as
 * a neutral P, As or Sb, or S⁺; coordinators #1473). C and N hold no more than four bonds, so one
 * electron over there leaves them straight (an azide's middle N drawn before its charge). Transition
 * metals, the f-block and helium give no answer here (false).
 */
export function lonePairBent(z: number, charge = 0): boolean {
  const at = tablePosition(z);
  if (!at || at.row > 7 || z === 2) return false;
  const shell = at.col <= 2 ? at.col : at.col >= 13 ? at.col - 10 : 0;
  return shell > 0 && shell - charge - 4 >= (z === 6 || z === 7 ? 2 : 1);
}

/**
 * The straight-on direction for a new bond of `order` from an atom with one bond, when the two
 * together make the atom linear (see linearOrders); null otherwise.
 */
export function linearDir(doc: Doc, atomId: number, order = 1): Vec | null {
  const a = doc.atoms.get(atomId);
  const bids = doc.adj.get(atomId) ?? [];
  if (!a || bids.length !== 1) return null;
  const b = doc.bonds.get(bids[0])!;
  const n = doc.atoms.get(b.a1 === atomId ? b.a2 : b.a1)!;
  const el = labelElement(a);
  if (n.multi || !el || !linearOrders(el.z, [b.order, order], el.charge)) return null;
  return norm(sub(a, n));
}

/**
 * Direction for a new bond of `order` from an atom, the way ChemDraw picks it: up-right for a
 * lone atom, straight on where the atom becomes linear (a triple bond, or a second double bond
 * on an allene carbon), a zig-zag continuation for a chain end, and the middle of the widest gap
 * otherwise.
 */
export function sproutDir(doc: Doc, atomId: number, order = 1): Vec {
  const a = doc.atoms.get(atomId)!;
  const nb = doc.neighbors(atomId);
  const L = bondLength(doc, a);
  const ignore = new Set([atomId, ...nb.map((n) => n.id)]);
  if (nb.length === 0) return fromAngle(-30 * DEG);
  if (nb.length === 1) {
    const n = nb[0];
    const back = angleOf(sub(n, a));
    // an alkyne, nitrile or allene carbon is linear (sp): the new bond carries straight on
    const straight = linearDir(doc, atomId, order);
    if (straight) return straight;
    const cands = [fromAngle(back + 120 * DEG), fromAngle(back - 120 * DEG)];
    // Zig-zag: the new bond runs parallel to the bond before the neighbour (trans). A C=O or
    // =CH2 on the neighbour, or a wedged methyl, is not part of the chain, so it doesn't steer
    // (acetyl, then 1, carries on; so does the chain past an alanine's methyl)
    const all = doc.neighbors(n.id).filter((x) => x.id !== a.id);
    const chainLike = all.filter((pp) => {
      if (doc.degree(pp.id) > 1) return true;
      const b = doc.bondBetween(n.id, pp.id);
      return !b || b.order < 2 && !isWedge(b.display);
    });
    const prev = chainLike.length ? chainLike : all;
    const score = (d: Vec) => {
      let s = -3 * crowding(doc, add(a, mul(d, L)), L, ignore);
      for (const pp of prev) s += dot(d, norm(sub(n, pp)));
      if (prev.length === 0) s += 0.01 * d.x - 0.001 * d.y; // keep growing to the right, then upward
      return s;
    };
    return score(cands[0]) >= score(cands[1]) ? cands[0] : cands[1];
  }
  // Widest angular gap between existing bonds, never one inside a ring the atom is in (the
  // angular methyl of a decalin or steroid goes outside, though all three gaps are equal)
  const byAngle = nb.map((n) => ({ id: n.id, ang: normAngle(angleOf(sub(n, a))) })).sort((x, y) => x.ang - y.ang);
  const inRing = ringGaps(doc, atomId);
  let best = -1, bestGap = -1, bestMid = 0;
  for (const skipRings of [true, false]) {
    for (let i = 0; i < byAngle.length; i++) {
      const next = byAngle[(i + 1) % byAngle.length];
      if (skipRings && inRing.has(gapKey(byAngle[i].id, next.id))) continue;
      const a0 = byAngle[i].ang;
      const a1 = i + 1 < byAngle.length ? next.ang : byAngle[0].ang + 2 * Math.PI;
      const gap = a1 - a0;
      const mid = a0 + gap / 2;
      // Prefer the emptier side when two gaps are nearly equal (e.g. a straight chain).
      const tieBreak = -0.05 * crowding(doc, add(a, fromAngle(mid, L)), L, ignore);
      if (gap + tieBreak > bestGap + 1e-6) { bestGap = gap + tieBreak; best = i; bestMid = mid; }
    }
    if (best >= 0) break;
  }
  return best >= 0 ? fromAngle(bestMid) : fromAngle(-30 * DEG);
}

const gapKey = (p: number, q: number) => (p < q ? `${p},${q}` : `${q},${p}`);

/** The pairs of an atom's neighbours that sit either side of it in one of its rings (the gaps inside rings). */
function ringGaps(doc: Doc, atomId: number): Set<string> {
  const out = new Set<string>();
  for (const bid of doc.adj.get(atomId) ?? []) {
    for (const ring of ringsThroughBond(doc, bid)) {
      const i = ring.indexOf(atomId);
      if (i < 0) continue;
      out.add(gapKey(ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]));
    }
  }
  return out;
}

/**
 * Which way a ring grows from an atom it is drawn on. On a chain end the ring carries straight
 * on from the bond, so both ring bonds sit at 120° to it; otherwise it fills the widest gap
 * (a spiro ring on an atom with two bonds).
 */
export function ringDir(doc: Doc, atomId: number): Vec {
  const nb = doc.neighbors(atomId);
  if (nb.length === 1) return norm(sub(doc.atoms.get(atomId)!, nb[0]));
  return sproutDir(doc, atomId);
}

/** Two directions splitting the widest gap at an atom into thirds (gem-dimethyl, =O pairs). */
export function sproutPair(doc: Doc, atomId: number): [Vec, Vec] {
  const a = doc.atoms.get(atomId)!;
  const nb = doc.neighbors(atomId);
  if (nb.length === 0) return [fromAngle(-30 * DEG), fromAngle(30 * DEG)];
  if (nb.length === 1) {
    const back = angleOf(sub(nb[0], a));
    return [fromAngle(back + 120 * DEG), fromAngle(back - 120 * DEG)];
  }
  const mid = angleOf(sproutDir(doc, atomId));
  // width of the gap the bisector sits in
  let minDiff = Math.PI;
  for (const n of nb) {
    let d = Math.abs(normAngle(angleOf(sub(n, a)) - mid));
    if (d > Math.PI) d = 2 * Math.PI - d;
    minDiff = Math.min(minDiff, d);
  }
  const half = (2 * minDiff) / 3 / 2;
  return [fromAngle(mid - half), fromAngle(mid + half)];
}

/** Radius of a regular ring with side L. */
export function ringRadius(n: number, L: number): number {
  return L / (2 * Math.sin(Math.PI / n));
}

/** Vertices of a free-standing ring centred at c, oriented as ChemDraw draws them. */
export function freeRing(c: Vec, n: number, L: number, towards?: Vec): Vec[] {
  const R = ringRadius(n, L);
  // Hexagons and odd rings have a vertex at the top; 4- and 8-rings have flat tops.
  let start = n === 4 || n === 8 ? -90 * DEG + Math.PI / n : -90 * DEG;
  if (towards && dist(towards, c) > L * 0.3) start = Math.round(angleOf(sub(towards, c)) / (15 * DEG)) * 15 * DEG;
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) out.push(add(c, fromAngle(start + (i * 2 * Math.PI) / n, R)));
  return out;
}

/** Ring vertices sharing the edge p→q, on side ±1 (perp side of p→q). First two are p, q. */
export function fusedRing(p: Vec, q: Vec, n: number, side: number): Vec[] {
  const L = dist(p, q);
  const R = ringRadius(n, L);
  const mid = mul(add(p, q), 0.5);
  const apothem = Math.sqrt(Math.max(0, R * R - (L / 2) * (L / 2)));
  const c = add(mid, mul(norm(perp(sub(q, p))), side * apothem));
  // Walk round the centre from p through q.
  const a0 = angleOf(sub(p, c));
  const a1 = angleOf(sub(q, c));
  let step = normAngle(a1 - a0);
  if (step > Math.PI) step = step - 2 * Math.PI;
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) out.push(add(c, fromAngle(a0 + i * step, R)));
  out[0] = { x: p.x, y: p.y };
  out[1] = { x: q.x, y: q.y };
  return out;
}

/** Which side of a bond to fuse a new ring on: the emptier side, or the cursor's side on a tie. */
export function fuseSide(doc: Doc, b: Bond, n: number, cursor?: Vec): number {
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  const L = dist(p, q);
  const ignore = new Set([p.id, q.id]);
  const score = (side: number) => {
    const pts = fusedRing(p, q, n, side);
    let c = 0;
    for (let i = 2; i < pts.length; i++) c += crowding(doc, pts[i], L, ignore);
    // ring centre occupied by other atoms is a strong signal (the existing ring)
    const cen = pts.reduce((s, v) => add(s, v), { x: 0, y: 0 });
    c += 2 * crowding(doc, mul(cen, 1 / n), L, ignore);
    return c;
  };
  const s1 = score(1), s2 = score(-1);
  if (Math.abs(s1 - s2) < 0.05 && cursor) {
    return dot(sub(cursor, p), perp(sub(q, p))) >= 0 ? 1 : -1;
  }
  return s1 <= s2 ? 1 : -1;
}

/** Ring that has `a` as one vertex, centred along `dir` (spiro or ring-on-a-chain-end). */
export function ringOnAtom(a: Vec, dir: Vec, n: number, L: number): Vec[] {
  const R = ringRadius(n, L);
  const c = add(a, mul(dir, R));
  const a0 = angleOf(sub(a, c));
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) out.push(add(c, fromAngle(a0 + (i * 2 * Math.PI) / n, R)));
  out[0] = { x: a.x, y: a.y };
  return out;
}

export interface PlaceOptions {
  /** Alternate double bonds (benzene, cyclopentadiene). */
  aromatic?: boolean;
  /** Start the alternation with a single bond instead of a double. */
  shiftPhase?: boolean;
  /** Atom ids already standing at some of the positions (same index as the points). */
  existing?: (number | undefined)[];
  scale?: number;
  /** The atom or bond the ring is drawn on, whose look its new atoms and bonds take (see lookFrom). */
  like?: Atom | Bond;
  /** An atom the ring may join: the editor passes what Lock Structures holds (a locked atom is never joined). */
  ok?: (atomId: number) => boolean;
}

/**
 * Which edges of a ring get double bonds (edge i runs from atom i to atom i + 1): none unless
 * aromatic, else alternating, avoiding atoms that already carry one. `ids` may leave out atoms
 * still to be made (the preview of a ring not yet drawn); nothing is changed.
 */
export function ringDoubles(doc: Doc, ids: (number | undefined)[], opts: Pick<PlaceOptions, 'aromatic' | 'shiftPhase'> = {}): boolean[] {
  const n = ids.length;
  const dbl = new Array<boolean>(n).fill(false);
  if (!opts.aromatic) return dbl;
  const between = (a1: number | undefined, a2: number | undefined) => (a1 === undefined || a2 === undefined ? undefined : doc.bondBetween(a1, a2));
  // An existing atom can't take a ring double bond when it already has a double or aromatic (1½)
  // bond, or when its bonds, with the ring's still to be made counted as single, leave no room for
  // one more (a saturated ring carbon a benzene is drawn on, spiro: 2 + 2 bonds already).
  // (a labeled atom is checked by its label: a typed NMe or NH is as full as the atom is, aromatic.ts takesBonds)
  const full = (id: number) => {
    const a = doc.atoms.get(id);
    if (!a) return false;
    // (nor counts its bond to a metal, Pd–N, which its lone pair makes, as in kekuleDoubles and Doc.valenceSum)
    // (a boron's or a silicon's is a bond of its own, a boryl or a silyl ligand, and is counted as a carbon's is: they have no lone pair to give)
    const metal = isMetalAtom(a) || a.z === 6 || [13, 14].includes(groupNumber(a.z) ?? 0);
    let used = 0;
    for (const bid of doc.adj.get(id) ?? []) { const bb = doc.bonds.get(bid)!; if (!outsideValence(bb) && (metal || !isMetalAtom(doc.atoms.get(bb.a1 === id ? bb.a2 : bb.a1)))) used += bb.order; }
    const k = ids.indexOf(id);
    for (const j of [k - 1 + n, k + 1]) if (!between(id, ids[j % n])) used++;
    return !takesBonds(a, Math.ceil(used - 1e-6) + radicalElectrons(a) + 1, doc);
  };
  const hasDouble = (id: number | undefined, skip: Bond | undefined) =>
    id !== undefined && ((doc.adj.get(id) ?? []).some((bid) => { const bb = doc.bonds.get(bid)!; return bb !== skip && bb.order >= 1.5; }) || full(id));
  const tryDoubles = (wanted: (edge: number) => boolean) => {
    let bad = 0;
    const d = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) {
      const want = wanted(i);
      d[i] = want;
      if (!want) continue;
      const a1 = ids[i], a2 = ids[(i + 1) % n];
      const ex = between(a1, a2);
      if (ex && ex.order >= 2) continue;
      if (hasDouble(a1, ex) || hasDouble(a2, ex)) bad++;
    }
    return { bad, d };
  };
  const tryPhase = (ph: number) => tryDoubles((i) => i % 2 === ph && !(n % 2 === 1 && i === n - 1));
  const first = opts.shiftPhase ? 1 : 0;
  const p0 = tryPhase(first), p1 = tryPhase(1 - first);
  let pick = p1.bad < p0.bad ? p1 : p0;
  // An odd ring has a place for the atom with no double bond at each of its atoms, not only the two
  // tried: a C=O already on another atom takes that place (cyclopentadienone from Cyclopentadiene
  // drawn on it), so neither double bond is dropped.
  for (let lone = 0; n % 2 === 1 && pick.bad && lone < n; lone++) {
    const at = tryDoubles((i) => (i - lone + n) % n % 2 === 1);
    if (at.bad < pick.bad) pick = at;
  }
  // Drop doubles that would still give an atom two double bonds.
  for (let i = 0; i < n; i++) {
    if (!pick.d[i]) continue;
    const a1 = ids[i], a2 = ids[(i + 1) % n];
    const ex = between(a1, a2);
    if (ex && ex.order >= 2) continue;
    if (hasDouble(a1, ex) || hasDouble(a2, ex)) pick.d[i] = false;
  }
  for (let i = 0; i < n; i++) dbl[i] = pick.d[i];
  return dbl;
}

/**
 * The atoms a ring at these points would reuse (as placeRing finds them), without changing anything:
 * the existing atom at each point, or undefined where a new one would be made.
 */
export function ringAtomsAt(doc: Doc, pts: Vec[], existing?: (number | undefined)[], ok?: (atomId: number) => boolean): (number | undefined)[] {
  const tol = dist(pts[0], pts[1]) * MERGE_FRACTION;
  const used = new Set<number>();
  return pts.map((p, i) => {
    const id = existing?.[i] ?? atomAt(doc, p, tol, used, ok)?.id;
    if (id !== undefined) used.add(id);
    return id;
  });
}

/**
 * Add a ring at the given points, reusing atoms already there, and return its atom ids.
 * For benzene-type rings, double bonds alternate and avoid atoms that already carry one.
 */
export function placeRing(doc: Doc, pts: Vec[], opts: PlaceOptions = {}): number[] {
  const n = pts.length;
  const L = dist(pts[0], pts[1]);
  const tol = L * MERGE_FRACTION;
  const ids: number[] = [];
  const used = new Set<number>();
  const scaled = opts.scale && opts.scale !== 1 ? { s: opts.scale } : {};
  const look = opts.like ? lookFrom(doc, opts.like) : { atom: scaled, bond: scaled };
  for (let i = 0; i < n; i++) {
    let id = opts.existing?.[i];
    if (id === undefined) {
      const hit = atomAt(doc, pts[i], tol, used, opts.ok);
      id = hit ? hit.id : doc.addAtom(pts[i].x, pts[i].y, 6, look.atom).id;
    }
    used.add(id);
    ids.push(id);
  }
  // Which edges get double bonds.
  const dbl = ringDoubles(doc, ids, opts);
  for (let i = 0; i < n; i++) {
    const a1 = ids[i], a2 = ids[(i + 1) % n];
    const ex = doc.bondBetween(a1, a2);
    if (ex) {
      // (a bond the ring gives a double bond becomes a plain double bond, whatever it was drawn as
      // (bold, hashed, a wedge, wavy, dative, partial), as the preview draws it and ringDoubles counts it)
      if (dbl[i] && ex.order < 2) doc.updateBond(ex.id, { order: 2, display: 'solid', dpos: 'auto', circle: undefined, plain: undefined });
      continue;
    }
    doc.addBond(a1, a2, dbl[i] ? 2 : 1, 'solid', look.bond);
  }
  return ids;
}

/**
 * Add a bond from an atom to a point, joining an existing atom there if one is close.
 * Returns the new or joined atom. A bond already there takes the new order and look, a wedge or an arrow from this atom on, unless
 * `keep` (a chain drawn along it, which leaves a double bond double).
 */
export function bondTo(doc: Doc, from: Atom, p: Vec, order = 1, display: BondDisplay = 'solid', z = 6, keep = false, ok?: (atomId: number) => boolean): Atom {
  const L = bondLength(doc, from);
  const hit = atomAt(doc, p, L * MERGE_FRACTION, new Set([from.id]), ok);
  const look = lookFrom(doc, from);
  const to = hit ?? doc.addAtom(p.x, p.y, z, look.atom);
  const ex = doc.bondBetween(from.id, to.id);
  // (a dashed, bold or hashed second line is a double bond's: a bond made another order loses it,
  // so it doesn't come back when the bond is made double again)
  if (ex) { if (!keep) { doc.updateBond(ex.id, { order, display, ...(ex.a1 !== from.id && (isWedge(display) || display === 'dative') ? { a1: from.id, a2: to.id } : {}), ...(ex.line2 && order !== 2 ? { line2: undefined } : {}), ...(ex.fileOrder ? { fileOrder: undefined } : {}) }); straightenAt(doc, ex.id); } }
  else doc.addBond(from.id, to.id, order, display, look.bond);
  return to;
}

/**
 * Whether an atom left bent when a bond to it becomes triple (or makes a second, cumulated
 * double bond) is straightened (Settings ▸ General).
 */
export const straightenLinear = { on: true };

/**
 * Straighten the ends of a bond whose new order has made them linear (an alkyne or allene
 * carbon drawn bent, see linearOrders): the lighter side swings round the atom until its two
 * bonds lie at 180°, the rest of the structure staying put. A side that closes a ring back to
 * the atom, or an atom drawn in perspective, is left alone. Call inside an edit, after the
 * bond's order has changed.
 */
export function straightenAt(doc: Doc, bondId: number): void {
  if (!straightenLinear.on) return;
  const b = doc.bonds.get(bondId);
  if (!b) return;
  // (read before either end swings: a swing can give a chair on it, and all it is joined to, depths: keepChairs)
  const flat = [b.a1, b.a2].map((id) => doc.atoms.get(id)?.depth === undefined);
  if (flat[0]) straightenAtom(doc, b.a1, b.a2);
  if (flat[1]) straightenAtom(doc, b.a2, b.a1);
}

function straightenAtom(doc: Doc, id: number, via: number): void {
  const x = doc.atoms.get(id);
  if (!x || x.xyz) return;
  const bonds = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!);
  // (a label that is its element with a charge typed in, P+, read as the charge it shows; a group label is left as drawn)
  const el = labelElement(x);
  if (!el || !linearOrders(el.z, bonds.map((b) => b.order), el.charge)) return;
  const [p, q] = bonds.map((b) => doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!);
  if (p.multi || q.multi || p.xyz || q.xyz) return;
  // the turn that puts q opposite p
  let turn = normAngle(angleOf(sub(p, x)) + Math.PI - angleOf(sub(q, x)));
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (Math.abs(turn) < 0.5 * DEG) return;
  const sp = sideOf(doc, p.id, id), sq = sideOf(doc, q.id, id);
  if (!sp && !sq) return;
  // the smaller side swings; on a tie, the side across the bond that changed
  const swingQ = !sp || !!sq && (sq.size < sp.size || sq.size === sp.size && q.id === via);
  const side = swingQ ? sq! : sp!;
  const t = swingQ ? turn : -turn;
  const c = Math.cos(t), s = Math.sin(t);
  const bracketed = bracketedCopy(doc, doc.fragmentOf(id));
  // (the atom it swings about turns where it is: a chair joined to it turns whole)
  keepChairs(doc, new Set(side).add(id), () => {
    for (const aid of side) {
      const a = doc.atoms.get(aid)!;
      if (a.multi) continue; // a ring's middle follows its atoms
      const dx = a.x - x.x, dy = a.y - x.y;
      doc.updateAtom(aid, { x: x.x + dx * c - dy * s, y: x.y + dx * s + dy * c, ...nudgeOver(a, (p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c })) });
    }
  });
  followBrackets(doc, bracketed);
}

/**
 * The atoms reached from `start` without passing through `pivot`, or null if a ring leads back to
 * it. A ring's middle (a hapto bond's end) is reached from its atoms as well as they from it, so
 * the metal on a Cp ring is on the ring's side.
 */
export function sideOf(doc: Doc, start: number, pivot: number): Set<number> | null {
  const seen = new Set<number>([start]);
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    const a = doc.atoms.get(id);
    for (const n of [...doc.neighbors(id).map((m) => m.id), ...(a?.multi ?? []), ...(doc.centresOf.get(id) ?? [])]) {
      if (n === pivot) { if (id !== start) return null; continue; }
      if (!seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  return seen;
}

/** Sprout a bond from an atom in the automatic direction. */
export function sprout(doc: Doc, atomId: number, order = 1, display: BondDisplay = 'solid', z = 6, dir?: Vec, ok?: (atomId: number) => boolean): Atom {
  const a = doc.atoms.get(atomId)!;
  const d = dir ?? sproutDir(doc, atomId, order);
  return bondTo(doc, a, add(a, mul(d, bondLength(doc, a))), order, display, z, false, ok);
}

/**
 * A chain angle as used: between 90° and 180°, the range the drawing style's Chain angle takes (a file's
 * ChainAngle of 0 would make each zig-zag step no length, and a chain of endless atoms).
 */
function chainAngleIn(a: number): number {
  return Number.isFinite(a) ? Math.min(180, Math.max(90, a)) : 120;
}

/**
 * A zig-zag chain of `n` bonds from an atom (or from a point, when `atomId` is null), for the
 * chain tool's "how many atoms" click. The first bond goes where a new bond normally would, and
 * the chain turns to whichever side carries on the zig-zag and stays clear of other atoms.
 */
export function chainFrom(doc: Doc, atomId: number | null, at: Vec, n: number, chainAngle = 120): Vec[] {
  const a = atomId === null ? null : doc.atoms.get(atomId)!;
  const start = a ?? at;
  const L = a ? bondLength(doc, a) : doc.style.bondLength;
  const d0 = a ? sproutDir(doc, a.id) : fromAngle(-30 * DEG);
  const turn = (180 - chainAngleIn(chainAngle)) * DEG;
  const build = (s: number) => {
    const pts: Vec[] = [start];
    let cur = start;
    for (let i = 0; i < n; i++) {
      cur = add(cur, fromAngle(angleOf(d0) + (i % 2 ? s * turn : 0), L));
      pts.push(cur);
    }
    return pts;
  };
  const prev = a ? doc.neighbors(a.id) : [];
  const ignore = new Set(a ? [a.id, ...prev.map((x) => x.id)] : []);
  const score = (pts: Vec[]) => {
    let sc = 0;
    for (const p of pts.slice(1)) sc -= crowding(doc, p, L, ignore);
    // the second bond runs parallel to the bond before the chain (a zig-zag carries on)
    if (prev.length === 1 && pts.length > 2) sc += 0.5 * dot(norm(sub(pts[2], pts[1])), norm(sub(a!, prev[0])));
    // otherwise lean right, then up, like a chain drawn by hand
    if (pts.length > 2) sc += 0.01 * (pts[2].x - pts[1].x) - 0.001 * (pts[2].y - pts[1].y);
    return sc;
  };
  const up = build(1), down = build(-1);
  return score(up) >= score(down) ? up : down;
}

/**
 * Zig-zag chain points from `start` towards `end` (ChemDraw's acyclic chain tool).
 * `firstUp` picks which side the first bond leans to, `step` the angle increment (degrees) the
 * chain's direction snaps to.
 */
export function chainPoints(start: Vec, end: Vec, L: number, chainAngle = 120, firstUp?: boolean, step = 15): Vec[] {
  const axis = sub(end, start);
  const l = Math.hypot(axis.x, axis.y);
  if (l < L * 0.3) return [start];
  const ang = Math.round(angleOf(axis) / (step * DEG)) * step * DEG;
  const half = (180 - chainAngleIn(chainAngle)) / 2 * DEG;
  const stepLen = L * Math.cos(half);
  const n = Math.min(MAX_CHAIN, Math.max(1, Math.round(l / stepLen)));
  const up = firstUp ?? true;
  const pts: Vec[] = [start];
  let cur = start;
  for (let i = 0; i < n; i++) {
    const s = (i % 2 === 0) === up ? -1 : 1;
    cur = add(cur, fromAngle(ang + s * half, L));
    pts.push(cur);
  }
  return pts;
}

// One six-membered ring drawn four ways: flat, as a chair, as the other (flipped) chair, and as
// a boat. Tab goes from one to the next; on a chair with things on it, Tab walks the ring round
// (each atom one place on, clockwise), [ walks it back, and Shift+Tab flips the chair. \ goes
// straight between the flat drawing and the chair. Every
// substituent keeps its face of the ring (up or down), so the molecule and its stereochemistry
// never change: a wedge on the flat ring becomes an axial or equatorial bond on that face.
//
// The chair and boat shapes are the conformer templates' own (conformers.json, made by
// scripts/make-conformers.py): their 2-D drawing for where atoms go, their 3-D shape (xyz) for
// which face each axial and equatorial bond is on. Nothing here makes up a shape.
//
// Faces are told apart without saving anything: up or down is measured against the ring's
// normal taken in the ring's own atom order (lowest id first, then its lower-id neighbour), so a
// drawing and its mirror image differ, as they should. The flat drawing is read from its
// wedges; a chair or boat is read back by fitting the template to it.

import { haworthRings } from './haworth';
import { Doc, isWedge, outsideValence, type Atom, type Bond, type BondDisplay } from '../model';
import type { Vec } from '../geom';
import { bracketedCopy, followBrackets } from './bracket-refit';
import { templateById } from './templates';
import { ringBonds, ringsThroughBond } from './aromatic';
import { haworthDepths, haworthEdges, haworthFaces, type HaworthFaces } from './haworth';
import { hasImplicitH, implicitHydrogens } from './elements';
import { atomLabelGraph } from './labels';
import { centreRank, mayHaveStereo, mirrorRule, stereoAnchor, stereoSense, MOST_GROUP_ATOMS, possibleStereocentres, turnedHDot } from './stereo';
import { apply, centroid, cisTrans3d, cross3 as cross, faceTold, facingNormal, fitTurn, mostlyPlane, offPlane, sheetWidth, type M3 } from './perspective';
import { spaceOf } from './atom-place';
import { doubleBondSenses } from './cleanup';

export type RingView = 'flat' | 'chair' | 'chair-flip' | 'boat';
export const RING_VIEWS: RingView[] = ['flat', 'chair', 'chair-flip', 'boat'];
export const RING_VIEW_NAMES: Record<RingView, string> = { flat: 'Flat', chair: 'Chair', 'chair-flip': 'Flipped chair', boat: 'Boat' };

type V3 = [number, number, number];

/** A shape for six ring atoms: where each goes, its two free bonds, and the 3-D shape behind it. */
interface Shape {
  /** Ring atoms on the page (bond length 1, middle at 0, y down). */
  at: Vec[];
  /** Depth of each ring atom towards the reader (bond length 1). */
  z: number[];
  /** Each ring atom's two free bonds: page direction, depth change, and 3-D direction. */
  stubs: { d: Vec; z: number; xyz: V3 }[][];
  /** Ring atoms in 3-D. */
  xyz: V3[];
  /** +1 when the 3-D shape is turned (not mirrored) into the page view, −1 when mirrored. */
  hand: number;
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const det3 = (a: V3, b: V3, c: V3): number => dot3(a, cross(b, c));

/** The ring's normal for atoms taken in this order (Newell's method). */
function normalOf(pts: V3[]): V3 {
  const n: V3 = [0, 0, 0];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    n[0] += (p[1] - q[1]) * (p[2] + q[2]);
    n[1] += (p[2] - q[2]) * (p[0] + q[0]);
    n[2] += (p[0] - q[0]) * (p[1] + q[1]);
  });
  return n;
}

/** A conformer template with its axial and equatorial bonds (atoms 0–5 the ring, then two per ring atom). */
function shapeFrom(id: string, mirror: boolean, behind = false): Shape | null {
  const t = templateById(id);
  if (!t || !t.z || !t.xyz || t.atoms.length < 18) return null;
  // (mirror: the drawing's mirror image, left to right. behind: the shape seen from behind, turned
  // half round about the page's up and down: the drawing mirrored and its depths the other way,
  // the shape itself the same)
  const m = mirror || behind ? -1 : 1;
  const P = (i: number): Vec => ({ x: m * t.atoms[i][0], y: t.atoms[i][1] });
  const X = (i: number): V3 => [(behind ? 1 : m) * t.xyz![i][0], t.xyz![i][1], t.xyz![i][2]];
  const Z = (i: number): number => (behind ? -1 : 1) * t.z![i];
  const at = [0, 1, 2, 3, 4, 5].map(P);
  const stubs = at.map((p, i) => {
    const ends = t.bonds.filter(([a, b]) => (a === i && b >= 6) || (b === i && a >= 6)).map(([a, b]) => (a === i ? b : a));
    return ends.map((e) => ({ d: { x: P(e).x - p.x, y: P(e).y - p.y }, z: Z(e) - Z(i), xyz: sub3(X(e), X(i)) }));
  });
  if (stubs.some((s) => s.length !== 2)) return null;
  // whether the page view (x, y down, depth towards the reader) is the 3-D shape turned or mirrored:
  // the sign of the fitted linear map's determinant, from Σ xyz·viewᵀ over the centred atoms
  const n = t.atoms.length;
  const mean = (f: (i: number) => V3): V3 => { const s: V3 = [0, 0, 0]; for (let i = 0; i < n; i++) { const v = f(i); s[0] += v[0] / n; s[1] += v[1] / n; s[2] += v[2] / n; } return s; };
  const V = (i: number): V3 => [P(i).x, P(i).y, Z(i)];
  const mx = mean(X), mv = mean(V);
  const C: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) {
    const x = sub3(X(i), mx), v = sub3(V(i), mv);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r][c] += x[r] * v[c];
  }
  const hand = Math.sign(det3(C[0] as V3, C[1] as V3, C[2] as V3)) || 1;
  return { at, z: [0, 1, 2, 3, 4, 5].map(Z), stubs, xyz: [0, 1, 2, 3, 4, 5].map(X), hand };
}

/**
 * The shapes a ring is read as: each view's, and the boat seen from behind (a boat turned over,
 * as Flip Keeping Configuration or a half turn in 3-D leaves one: a chair seen from behind is the
 * other chair, but the boat has no other view).
 */
export type ShapeKey = Exclude<RingView, 'flat'> | 'boat-flip';
let shapes: Partial<Record<ShapeKey, Shape | null>> | null = null;
function shapeOf(v: ShapeKey): Shape | null {
  shapes ??= { chair: shapeFrom('chair-ae', false), 'chair-flip': shapeFrom('chair-ae', true), boat: shapeFrom('boat-ae', false), 'boat-flip': shapeFrom('boat-ae', false, true) };
  return shapes[v] ?? null;
}
/** The view a shape is shown as. */
const viewOfShape = (k: ShapeKey | 'flat'): RingView => (k === 'boat-flip' ? 'boat' : k);

/** A regular hexagon with a corner at the top (bond length 1). */
const HEXAGON: Vec[] = [0, 1, 2, 3, 4, 5].map((k) => ({ x: Math.cos((-90 + 60 * k) * Math.PI / 180), y: Math.sin((-90 + 60 * k) * Math.PI / 180) }));

// ------------------------------------------------------------------ finding the ring

export interface ViewRing {
  /** The ring's atoms in their own order (lowest id first, then its lower-id neighbour). */
  ring: number[];
  /** Each ring atom's substituents: the first atom out, and every atom behind it. */
  subs: { at: number; first: number; bond: number; branch: number[] }[];
}

/**
 * The one six-membered ring of single bonds the selection is about: all its atoms selected, or
 * else the only such ring in the selected structure. Null (with why) when there is none, or
 * when the ring is fused or bridged (its substituents join up again), which can't change shape.
 * A stand-in can read the faces of a ring that has a variable attachment.
 */
export function viewRingOf(doc: Doc, atoms: Iterable<number>, { allowVariableAttachment = false } = {}): { ring: ViewRing } | { why: string } {
  const sel = new Set(atoms);
  if (!sel.size) return { why: 'Select a six-membered ring first.' };
  const sixRings = (bonds: Iterable<number>, into: Map<string, number[]>) => {
    for (const bid of bonds) for (const r of ringsThroughBond(doc, bid)) if (r.length === 6) into.set([...r].sort((a, b) => a - b).join(','), r);
  };
  // A ring with all its atoms selected has all its bonds between selected atoms, so those rings
  // are found from the selection's own bonds. Only when there is none is the rest of the
  // structure looked at (for its one ring). Walking whole structures for every ring made each
  // molfile of a big structure (which asks once per six-membered ring) take time in its size
  // squared: a third of a second for 600 atoms, on every edit.
  const inner = new Set<number>();
  for (const id of sel) for (const bid of doc.adj.get(id) ?? []) { const b = doc.bonds.get(bid); if (b && sel.has(b.a1) && sel.has(b.a2)) inner.add(bid); }
  const own = new Map<string, number[]>();
  sixRings(inner, own);
  const whole = [...own.values()].filter((r) => r.every((id) => sel.has(id)));
  let all = whole;
  let frags = 1;
  if (!whole.length) {
    const rings = new Map<string, number[]>();
    const seenBonds = new Set<number>();
    // only the structures the selection touches: walking the whole drawing here froze big drawings for minutes
    const fs: Set<number>[] = [];
    for (const id of sel) if (doc.atoms.has(id) && !fs.some((f) => f.has(id))) fs.push(doc.fragmentOf(id));
    for (const f of fs) for (const id of f) for (const bid of doc.adj.get(id) ?? []) if (!seenBonds.has(bid)) { seenBonds.add(bid); sixRings([bid], rings); }
    all = [...rings.values()];
    frags = fs.length;
  }
  const picked = whole.length === 1 ? whole[0] : whole.length === 0 && all.length === 1 && frags === 1 ? all[0] : null;
  if (!picked) return { why: all.length ? 'Select the atoms of just one six-membered ring.' : 'There is no six-membered ring here to draw as a chair.' };
  const ringBondsOk = picked.every((id, i) => {
    const next = picked[(i + 1) % 6];
    const b = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).find((x) => x.a1 === next || x.a2 === next);
    return !!b && b.order === 1;
  });
  if (!ringBondsOk) return { why: 'Only a ring of single bonds can be drawn as a chair or a boat.' };
  // (a hapto bond's middle or a variable attachment over the ring is a point of its own, listed
  // by the ring atoms it sits over; the ring atoms themselves carry nothing to say so)
  // (only a point over this ring: one over a ring it shares an atom or a bond with is that ring's)
  const inPicked = new Set(picked);
  const over = picked.flatMap((id) => (doc.centresOf.get(id) ?? []).map((c) => doc.atoms.get(c)).filter((c) => !!c?.multi && c.multi.every((x) => inPicked.has(x))));
  if (over.some((c) => !c!.variable)) return { why: 'This ring is bonded to a metal through its middle.' };
  if (!allowVariableAttachment && over.length) return { why: 'A ring with a variable attachment keeps its shape and can\'t be redrawn as a chair or a boat.' };
  // the ring's own order: lowest id first, then towards its lower-id neighbour
  const start = picked.indexOf(Math.min(...picked));
  let ring = [...picked.slice(start), ...picked.slice(0, start)];
  if (ring[5] < ring[1]) ring = [ring[0], ...ring.slice(1).reverse()];
  const inRing = new Set(ring);
  const subs: ViewRing['subs'] = [];
  for (const at of ring) {
    for (const bid of doc.adj.get(at) ?? []) {
      const b = doc.bonds.get(bid)!;
      const first = b.a1 === at ? b.a2 : b.a1;
      if (inRing.has(first)) continue;
      // everything behind the first atom; reaching the ring again means a fused or bridged ring
      const branch = [first];
      const seen = new Set([at, first]);
      for (let i = 0; i < branch.length; i++) {
        for (const nb of doc.adj.get(branch[i]) ?? []) {
          const o = doc.bonds.get(nb)!;
          const n = o.a1 === branch[i] ? o.a2 : o.a1;
          // back at the ring (other than through the bond it came by): fused or bridged
          if (inRing.has(n) && !(n === at && branch[i] === first)) return { why: 'A fused or bridged ring keeps its shape and can\'t be redrawn as a chair or a boat.' };
          if (seen.has(n)) continue;
          seen.add(n);
          branch.push(n);
        }
      }
      subs.push({ at, first, bond: bid, branch });
    }
    if (subs.filter((s) => s.at === at).length > 2) return { why: 'A ring atom with more than two substituents can\'t be drawn as a chair or a boat.' };
  }
  return { ring: { ring, subs } };
}

// ------------------------------------------------------------------ reading the drawing

export interface ViewFit {
  view: RingView;
  /** Ring atom i (in ViewRing order) sits at shape position pos[i]. */
  pos: number[];
  /** How far the drawing is from the shape, per bond length. */
  misfit: number;
  /** The page turn (radians) and size that take the shape onto the drawing. */
  turn: number;
  scale: number;
  centre: Vec;
  /** The shape it fits, when not the view's own (a boat's mirror image). */
  shape?: ShapeKey;
  /** Rotation from a turned drawing back into the template's page-and-depth coordinates. */
  toShape?: M3;
}

/** The best fit of shape points to drawn points, turned and scaled but never mirrored. */
function fitPoints(model: Vec[], drawn: Vec[]): { misfit: number; turn: number; scale: number; centre: Vec } {
  const n = drawn.length;
  const cm = { x: model.reduce((s, p) => s + p.x, 0) / n, y: model.reduce((s, p) => s + p.y, 0) / n };
  const cd = { x: drawn.reduce((s, p) => s + p.x, 0) / n, y: drawn.reduce((s, p) => s + p.y, 0) / n };
  let re = 0, im = 0, mm = 0;
  for (let i = 0; i < n; i++) {
    const a = { x: model[i].x - cm.x, y: model[i].y - cm.y }, b = { x: drawn[i].x - cd.x, y: drawn[i].y - cd.y };
    re += a.x * b.x + a.y * b.y;
    im += a.x * b.y - a.y * b.x;
    mm += a.x * a.x + a.y * a.y;
  }
  const scale = Math.hypot(re, im) / (mm || 1);
  const turn = Math.atan2(im, re);
  const c = Math.cos(turn), s = Math.sin(turn);
  let err = 0;
  for (let i = 0; i < n; i++) {
    const a = { x: model[i].x - cm.x, y: model[i].y - cm.y };
    const p = { x: cd.x + scale * (a.x * c - a.y * s), y: cd.y + scale * (a.x * s + a.y * c) };
    err += (p.x - drawn[i].x) ** 2 + (p.y - drawn[i].y) ** 2;
  }
  return { misfit: Math.sqrt(err / n) / (scale || 1), turn, scale, centre: { x: cd.x - scale * (cm.x * c - cm.y * s), y: cd.y - scale * (cm.x * s + cm.y * c) } };
}

/** Every way round the six places: ring atom i at (k ± i) mod 6. */
const ORDERS: number[][] = [];
for (const dir of [1, -1]) for (let k = 0; k < 6; k++) ORDERS.push([0, 1, 2, 3, 4, 5].map((i) => (((k + dir * i) % 6) + 6) % 6));

/**
 * How far a reading turns its shape. Near a quarter turn the negative way counts for 14.7° more: a chair
 * turned a quarter turn is as far from upright as its mirror image turned the other way, so the
 * rounding of a file's coordinates or of a scaled drawing, a thousandth of a degree, must not choose
 * between the two (#321 on #1550). The reading changes at 97.35° instead: between two tenths of a degree, so no angle turned by
 * steps or typed in tenths, halves or quarters is as near to one reading as to the other.
 */
const NEAR_QUARTER = (7.35 * Math.PI) / 180;
const turnCost = (turn: number) => Math.abs(turn) + (turn < 0 && Math.abs(-turn - Math.PI / 2) < NEAR_QUARTER ? 2 * NEAR_QUARTER : 0);
const score = (f: { misfit: number; turn: number }) => f.misfit + 0.05 * turnCost(f.turn) / Math.PI;
/**
 * Whether fit f reads the drawing better than fit b: by score, and where the two score the same (a
 * chair turned exactly a quarter turn, which its mirror image turned a quarter turn the other way
 * fits as well) the one turned the positive way, so the reading doesn't hang on which ring atom
 * the fits were tried from (the ring's atom numbering).
 */
const better = (f: { misfit: number; turn: number }, b: { misfit: number; turn: number } | null) => {
  if (!b) return true;
  const d = score(f) - score(b);
  return d < -1e-9 || (d <= 1e-9 && f.turn > b.turn + 1e-6);
};

/** Which way the ring is drawn now, and how well. */
export function fitView(doc: Doc, vr: ViewRing): ViewFit {
  const ats = vr.ring.map((id) => doc.atoms.get(id)!);
  const drawn = ats.map((a) => ({ x: a.x, y: a.y }));
  // the ring atoms' depths, when the drawing has them (a ring drawn here as a chair or boat keeps
  // them, turned or moved): they tell a chair from its mirror image (an atom without one is at
  // depth 0, as the first atom of a branch moved with a ring drawn flat)
  const depths = ats.some((a) => a.depth !== undefined) ? ats.map((a) => a.depth ?? 0) : null;
  const meanDepth = depths ? depths.reduce((t, d) => t + d, 0) / 6 : 0;
  const deep = depths && depths.some((d) => Math.abs(d - meanDepth) > 1e-6) ? depths : null;
  // A turn preserves the template's page-and-depth coordinates up to a proper rotation.
  if (depths && ats.every((a) => a.xyz && a.depth !== undefined)) {
    const points = ats.map((a): V3 => [a.x, a.y, a.depth!]);
    const L = doc.style.bondLength * (ats[0].s ?? 1);
    for (const key of ['chair', 'chair-flip', 'boat'] as const) {
      const sh = shapeOf(key);
      if (!sh || !(L > 0)) continue;
      for (const pos of ORDERS) {
        const model = pos.map((p): V3 => [sh.at[p].x * L, sh.at[p].y * L, sh.z[p] * L]);
        const { R, pc, rms } = fitTurn(points, model);
        if (rms < 0.001 * L) return { view: key, pos, misfit: rms / L, turn: 0, scale: L, centre: { x: pc[0], y: pc[1] }, toShape: R };
      }
    }
  }
  const agrees = (key: ShapeKey | 'flat', pos: number[]) => {
    const sh = key === 'flat' ? null : shapeOf(key);
    if (!deep || !sh) return true;
    return pos.reduce((t, p, i) => t + sh.z[p] * (deep[i] - meanDepth), 0) > 0;
  };
  let best: ViewFit | null = null;
  let bestAgreeing: ViewFit | null = null;
  const keyOf = (f: ViewFit): ShapeKey | 'flat' => f.shape ?? f.view;
  for (const key of [...RING_VIEWS, 'boat-flip'] as (ShapeKey | 'flat')[]) {
    const model = key === 'flat' ? HEXAGON : shapeOf(key)?.at;
    if (!model) continue;
    const view = viewOfShape(key);
    for (const pos of ORDERS) {
      const f = fitPoints(pos.map((p) => model[p]), drawn);
      const fit: ViewFit = { view, pos, ...f, ...(key === 'boat-flip' ? { shape: key } : {}) };
      // A chair turned half round looks the same on the page as its mirror image (each atom
      // where the opposite one was, its depth the other way), so which it is can't be seen from
      // the page alone. Shapes are drawn upright, so the reading that needs the least turning
      // wins, unless the atoms' depths say which it is. (A boat's mirror image is read only when
      // the depths ask for it: drawn without them, a boat is the boat.)
      if (key !== 'boat-flip' && better(f, best)) best = fit;
      if (agrees(key, pos) && (key !== 'boat-flip' || deep) && better(f, bestAgreeing)) bestAgreeing = fit;
    }
  }
  if (best && best.view !== 'flat' && !agrees(keyOf(best), best.pos) && bestAgreeing && bestAgreeing.misfit < FITS) return bestAgreeing;
  return best!;
}

/** How near a drawing must be to a shape to be read as it (per bond length). */
const FITS = 0.15;

/** +1 for a substituent on the ring's top face (by the ring's own order), −1 underneath, 0 not shown. */
export type Face = 1 | -1 | 0;

/**
 * Which of a shape's two bonds out of ring atom `at` (its axial and equatorial, `stubs`) each group there
 * (its first atom) is on: the one it lies nearest, two groups one on each. Empty for three or more.
 */
function stubsOn(doc: Doc, at: number, firsts: number[], stubs: Shape['stubs'][number], fit: ViewFit): number[] {
  const a = doc.atoms.get(at)!, c = Math.cos(-fit.turn), s = Math.sin(-fit.turn);
  const near = firsts.map((first) => {
    const b = doc.atoms.get(first)!;
    if (fit.toShape && a.depth !== undefined && b.depth !== undefined) {
      const v = apply(fit.toShape, [b.x - a.x, b.y - a.y, b.depth - a.depth]);
      return stubs.map((st) => dot3(v, [st.d.x, st.d.y, st.z]) / (Math.hypot(st.d.x, st.d.y, st.z) || 1));
    }
    const d = { x: (b.x - a.x) * c - (b.y - a.y) * s, y: (b.x - a.x) * s + (b.y - a.y) * c };
    const l = Math.hypot(d.x, d.y) || 1;
    return stubs.map((st) => (d.x * st.d.x + d.y * st.d.y) / (l * (Math.hypot(st.d.x, st.d.y) || 1)));
  });
  if (near.length === 1) return [near[0][0] >= near[0][1] ? 0 : 1];
  if (near.length !== 2) return [];
  // the pair that fits best: one on each bond
  const k = near[0][0] + near[1][1] >= near[0][1] + near[1][0] ? 0 : 1;
  return [k, 1 - k];
}

/** Whether a ring atom's group is drawn into the ring, between the atom's two ring bonds. */
function drawnInto(doc: Doc, vr: ViewRing, at: number, first: number): boolean {
  const i = vr.ring.indexOf(at), n = vr.ring.length, o = doc.atoms.get(at)!;
  const [p, q, g] = [vr.ring[(i + 1) % n], vr.ring[(i + n - 1) % n], first].map((id) => pageWay(o, doc.atoms.get(id)!));
  const turn = (u: readonly number[], v: readonly number[]) => u[0] * v[1] - u[1] * v[0], way = turn(p, q);
  return turn(p, g) * way > 0 && turn(g, q) * way > 0;
}

/**
 * The side of the page (+1 toward the reader) the first of a ring atom's two groups is on, for the configuration the atom's
 * four bonds show as drawn, wherever on the page the two are: 0 where the drawing can't say.
 */
function faceShown(doc: Doc, vr: ViewRing, at: number, firsts: readonly number[]): number {
  const i = vr.ring.indexOf(at), n = vr.ring.length, o = doc.atoms.get(at)!;
  const way = (id: number) => pageWay(o, doc.atoms.get(id)!), up = (id: number) => wedgeFrom(doc, doc.bondBetween(at, id)!, at);
  const next = vr.ring[(i + 1) % n], last = vr.ring[(i + n - 1) % n], p = way(next), q = way(last);
  const ids = [next, last, ...firsts], drawn = handOfWays(ids.map((id): V3 => [...way(id), up(id)]));
  // (both groups outside the ring, one toward the reader)
  return drawn * handOfWays([[...p, 0], [...q, 0], [-p[0] - q[0], -p[1] - q[1], 1], [-p[0] - q[0], -p[1] - q[1], -1]]);
}

/** Which face of the ring each substituent is on, by its first atom. */
export function facesOf(doc: Doc, vr: ViewRing, fit: ViewFit = fitView(doc, vr)): Map<number, Face> {
  const out = new Map<number, Face>();
  // (a Haworth projection: each group's side of the ring)
  const sugar = haworthFaces(doc, new Set([...vr.ring, ...vr.subs.map((x) => x.first)])).find((h) => h.ring.includes(vr.ring[0]));
  if (sugar) {
    const nz = Math.sign(normalOf(vr.ring.map((id): V3 => { const a = doc.atoms.get(id)!; return [a.x, a.y, 0]; }))[2]) || 1;
    for (const x of vr.subs) out.set(x.first, ((sugar.toward.get(x.bond) ?? 0) * nz) as Face);
    return out;
  }
  const shape = fit.view !== 'flat' && fit.misfit < FITS ? shapeOf(fit.shape ?? fit.view) : null;
  if (shape) {
    // read each bond as the axial or equatorial bond it lies nearest, and take that bond's face
    const n = normalOf(fit.pos.map((p) => shape.xyz[p]));
    const pageFace = Math.sign(normalOf(vr.ring.map((id): V3 => { const a = doc.atoms.get(id)!; return [a.x, a.y, 0]; }))[2]) || 1;
    for (const i of [0, 1, 2, 3, 4, 5]) {
      const here = vr.subs.filter((x) => x.at === vr.ring[i]);
      const stubs = shape.stubs[fit.pos[i]];
      const on = stubsOn(doc, vr.ring[i], here.map((x) => x.first), stubs, fit);
      here.forEach((x, j) => { if (on[j] !== undefined) out.set(x.first, (Math.sign(dot3(stubs[on[j]].xyz, n)) * shape.hand) as Face); });
      // (a group the shape was given with no face for: a wedge drawn on a ring bond since says it, and it says
      // it of every group there, so where it gives the other hand than their places both groups turn over)
      const said = here.some((x) => { const b = doc.bonds.get(x.bond)!; return unsaid(doc, b, vr.ring[i]) || wavyFromShape(b); })
        ? saidSince(doc, vr.ring[i], here, () => shapeHand(doc, vr, i, here, shape, fit, on)) : 0;
      if (said) { if (said < 0) for (const x of here) out.set(x.first, -(out.get(x.first) ?? 0) as Face); continue; }
      // (a wedge on the other of two groups, a marked hydrogen drawn since, gives the face a vinyl's place doesn't)
      if (here.length === 2 && here.some((x) => unsaid(doc, doc.bonds.get(x.bond)!, vr.ring[i])) && here.some((x) => !nextToDouble(doc, x.first) && wedgeFrom(doc, doc.bonds.get(x.bond)!, vr.ring[i]))) {
        // (by the way the ring turns at this atom: on the page a chair's outline turns inward at some)
        const o = doc.atoms.get(vr.ring[i])!, [p, q] = [vr.ring[(i + 1) % 6], vr.ring[(i + 5) % 6]].map((id) => pageWay(o, doc.atoms.get(id)!));
        const f = faceShown(doc, vr, vr.ring[i], here.map((x) => x.first)) * Math.sign(p[0] * q[1] - p[1] * q[0]);
        if (f) { out.set(here[0].first, f as Face); out.set(here[1].first, -f as Face); continue; }
      }
      // (one of two groups with no face given: nor is the other's, a hydrogen drawn there since)
      if (here.length === 2 && here.some((x, j) => { const b = doc.bonds.get(x.bond)!; return unknownFrom(doc, b, vr.ring[i]) || (unsaid(doc, b, vr.ring[i]) && plainH(doc, here[1 - j].first)); })
        && !here.some((x) => wedgeFrom(doc, doc.bonds.get(x.bond)!, vr.ring[i]))) { for (const x of here) out.set(x.first, 0); continue; }
      // a wavy bond from the ring atom: either face (the configuration is not given)
      for (const x of here) {
        const b = doc.bonds.get(x.bond)!;
        if (unknownFrom(doc, b, vr.ring[i])) { out.set(x.first, 0); continue; }
        // (nor that of a ring S=O, or of a vinyl or acyl group, the shape was given with none)
        if (unsaid(doc, b, vr.ring[i])) { out.set(x.first, 0); continue; }
        // a group starting with a double bond (vinyl, acyl, carboxyl), whose place the chair took
        // with no face given, given its face by a wedge drawn on its bond since: the wedge says the
        // face, as on the flat ring (toward the reader is the face the ring is seen from), not the
        // place the chair happened to put it in
        const sense = b.order === 1 && (b.faceGuessed || nextToDouble(doc, x.first)) ? wedgeFrom(doc, b, vr.ring[i]) : 0;
        if (!sense) continue;
        // (a ring turned in 3-D is not seen from one of its faces: the wedge is read against the
        // atom's bonds as they lie on the page, and turns the group over only where it says the
        // other hand than the depths do, as a wedge the turn itself drew never does)
        if (fit.toShape) {
          const drawnAs = drawnHand(doc, vr.ring[i], b.id, sense > 0), deep = depthHand(doc, vr.ring[i]);
          if (drawnAs && deep && drawnAs !== deep) for (const y of here) out.set(y.first, -(out.get(y.first) ?? 0) as Face);
        } else out.set(x.first, (sense * pageFace) as Face);
      }
    }
    return out;
  }
  // flat (or drawn some other way): wedges from the ring atom say the face
  let centres: Set<number> | null = null, unread: Set<number> | undefined;
  const pts: V3[] = vr.ring.map((id) => { const a = doc.atoms.get(id)!; return [a.x, a.y, 0]; });
  const nz = Math.sign(normalOf(pts)[2]) || 1;
  const tilted = tiltedNormal(doc, vr.ring);
  for (const at of vr.ring) {
    const here = vr.subs.filter((x) => x.at === at);
    const agrees = tilted ? wedgeAgrees(doc, at) : 0;
    let placed = false;
    const seen = here.map((x): Face => {
      const b = doc.bonds.get(x.bond)!;
      const lies = tilted && agrees && !unknownFrom(doc, b, at) && !unsaid(doc, b, at) ? (agrees * sideOfPlane(doc, tilted, at, x.first)) as Face : 0;
      if (lies) { placed = true; return lies; }
      const sense = wedgeFrom(doc, b, at);
      return sense === 0 ? 0 : ((sense * nz) as Face);
    });
    // none on its groups: a stereo bond read for the ring atom on one of its ring bonds (a plain
    // bold or hashed ring bond, or a wedge drawn along the ring) shows its configuration, and so
    // the face its group is on (where the engine reads a configuration for the atom)
    if (here.length && !seen.some((f) => f !== 0)) {
      const s = ringBondSense(doc, at, here[0].bond);
      if (s) { centres ??= possibleStereocentres(doc, doc.fragmentOf(at)); if (centres.has(at)) seen[0] = (s * nz) as Face; }
    }
    // (with four bonds and a group of the two drawn into the ring, as a hydrogen in the widest gap can be, a wedge says the
    // other face than on a group outside it: the one that gives the configuration the four bonds show. Nor do the
    // groups of a tilted sheet that lie in it say more than that)
    if (here.length === 2 && !placed && seen.some((f) => f !== 0) && here.some((x) => drawnInto(doc, vr, at, x.first))) {
      const f = faceShown(doc, vr, at, here.map((x) => x.first));
      if (f) { seen[0] = (f * nz) as Face; seen[1] = (-f * nz) as Face; }
    }
    // (or its hydrogen's mark: an H-Dot is a hydrogen toward the reader, so its one group is away)
    // (not where another bond says something of the atom, or a sheet seen from its edge can't be read; the other way round for
    // a group drawn into the ring, between the atom's two ring bonds)
    const mark = doc.atoms.get(at)!.hDot;
    if (mark && here.length === 1 && seen[0] === 0 && doc.degree(at) === 3 && !doc.adj.get(at)!.some((bid) => stereoAnchor(doc, doc.bonds.get(bid)!) === at)
      && !(unread ??= openSheet(doc, [...doc.fragmentOf(at)])?.unread ?? new Set()).has(at)) {
      const i = vr.ring.indexOf(at), n = vr.ring.length, o = doc.atoms.get(at)!;
      const to = (id: number): Vec => { const a = doc.atoms.get(id)!; return { x: a.x - o.x, y: a.y - o.y }; };
      const inward = turnOf(to(vr.ring[(i + 1) % n]), to(vr.ring[(i + n - 1) % n]), to(here[0].first)) * nz < 0;
      seen[0] = ((mark === 'dot' ? -1 : 1) * nz * (inward ? -1 : 1)) as Face;
    }
    here.forEach((x, k) => {
      let f = seen[k];
      if (f === 0 && here.length === 2 && seen[1 - k] !== 0) f = (-seen[1 - k]) as Face;
      out.set(x.first, f);
    });
  }
  return out;
}

/**
 * Whether a wedge drawn along the ring from a ring atom whose groups' places (`here`) say nothing by themselves, a chair's S=O,
 * gives the hand those places show (1) or the other one (−1); 0 with no such wedge, or one that can't be read.
 * `byShape` is the hand of the shape the ring is read as, for a drawing with no depths.
 */
function saidSince(doc: Doc, at: number, here: ViewRing['subs'], byShape: () => number): 1 | -1 | 0 {
  // (nor where a group's own bond says it, or says it is not known: a wavy bond someone drew, not the shape's own)
  const own = here.map((x) => doc.bonds.get(x.bond)!);
  if (own.some((b) => (unknownFrom(doc, b, at) && !wavyFromShape(b)) || wedgeFrom(doc, b, at) !== 0)) return 0;
  const along = (doc.adj.get(at) ?? []).map((id) => doc.bonds.get(id)!).filter((x) => !own.includes(x) && wedgeFrom(doc, x, at) !== 0);
  // (one on each ring bond may say two things)
  if (along.length !== 1) return 0;
  const b = along[0];
  const drawnAs = drawnHand(doc, at, b.id, wedgeFrom(doc, b, at) > 0), deep = depthHand(doc, at) || byShape();
  return !drawnAs || !deep ? 0 : drawnAs === deep ? 1 : -1;
}

/**
 * The handedness ring atom `i` has in the shape the ring is read as, its groups `here` on the shape's bonds `on`: what
 * depthHand gives a chair with its depths, for one whose depths were forgotten. 0 when it can't say.
 */
function shapeHand(doc: Doc, vr: ViewRing, i: number, here: ViewRing['subs'], shape: Shape, fit: ViewFit, on: number[]): number {
  const p = fit.pos[i], ways = new Map<number, V3>();
  for (const j of [(i + 1) % 6, (i + 5) % 6]) { const q = fit.pos[j]; ways.set(vr.ring[j], [shape.at[q].x - shape.at[p].x, shape.at[q].y - shape.at[p].y, shape.z[q] - shape.z[p]]); }
  here.forEach((x, j) => { const st = shape.stubs[p][on[j]]; if (st) ways.set(x.first, [st.d.x, st.d.y, st.z]); });
  const c = vr.ring[i], nbrs = (doc.adj.get(c) ?? []).map((id) => doc.bonds.get(id)!).filter((b) => !outsideValence(b)).map((b) => (b.a1 === c ? b.a2 : b.a1)).sort((u, w) => u - w);
  if (nbrs.length < 3 || nbrs.length > 4 || nbrs.some((id) => !ways.has(id))) return 0;
  return handOfWays(nbrs.map((id) => ways.get(id)!));
}

/**
 * The normal (by the ring's own order) of a flat ring turned in 3-D, out of the page's plane; null for one in the page,
 * or with no depths. Its groups' wedges are drawn for the bonds as they lie on the page then, not for the ring's faces.
 */
function tiltedNormal(doc: Doc, ring: readonly number[]): V3 | null {
  const at = ring.map((id) => doc.atoms.get(id)!);
  if (at.some((a) => a.depth === undefined)) return null;
  const deep = at.map((a) => a.depth!);
  if (Math.max(...deep) - Math.min(...deep) < 0.1 * (doc.style.bondLength || 14.4)) return null;
  const n = normalOf(at.map((a): V3 => [a.x, a.y, a.depth!])), l = Math.hypot(...n);
  return l < 1e-9 ? null : [n[0] / l, n[1] / l, n[2] / l];
}

/**
 * Whether the wedge an atom of a turned ring is drawn with says the hand its depths do (1) or, drawn over since the turn, the
 * other (−1); 0 with no wedge, whose configuration the drawing doesn't give.
 */
function wedgeAgrees(doc: Doc, at: number): 1 | -1 | 0 {
  const b = (doc.adj.get(at) ?? []).map((bid) => doc.bonds.get(bid)!).find((x) => wedgeFrom(doc, x, at) !== 0);
  if (!b) return 0;
  const up = wedgeFrom(doc, b, at), drawnAs = drawnHand(doc, at, b.id, up > 0), deep = depthHand(doc, at);
  if (drawnAs && deep) return drawnAs === deep ? 1 : -1;
  // (its other two bonds in line on the page: the turn drew it the way its far end lies)
  const lies = doc.atoms.get(b.a1 === at ? b.a2 : b.a1)!.depth! - doc.atoms.get(at)!.depth!;
  return lies * up < 0 ? -1 : 1;
}

/**
 * The handedness (as `drawnHand` gives it, for four bonds) a centre of three bonds must keep when a hydrogen, its newest
 * neighbor, is drawn on it: by its depths and its wedge where it was turned in 3-D, else as it is drawn. 0: not known.
 */
export function handWithHydrogen(doc: Doc, c: number): number {
  const wedges = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => wedgeFrom(doc, x, c) !== 0);
  if (wedges.length !== 1 || doc.neighbors(c).length !== 3) return 0;
  const deep = depthHand(doc, c);
  // (the fourth bond points away from the other three: the sign turns over)
  return -(deep ? deep * wedgeAgrees(doc, c) : drawnHand(doc, c, wedges[0].id, wedgeFrom(doc, wedges[0], c) > 0)) || 0;
}

/** The side of a ring's plane a group's atom stands on; 0 where it lies in the plane (a flat drawing turned: its wedges say) or has no depth. */
function sideOfPlane(doc: Doc, n: V3, at: number, first: number): Face {
  const o = doc.atoms.get(at)!, a = doc.atoms.get(first)!;
  if (o.depth === undefined || a.depth === undefined) return 0;
  const d: V3 = [a.x - o.x, a.y - o.y, a.depth - o.depth], s = dot3(d, n) / (Math.hypot(...d) || 1);
  return Math.abs(s) < 0.15 ? 0 : (Math.sign(s) as Face);
}

/** The way from one atom to another on the page, as a unit vector. */
function pageWay(from: Vec, to: Vec): [number, number] {
  const dx = to.x - from.x, dy = to.y - from.y, l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/**
 * The atom's configuration as a stereo bond on one of its other bonds shows it (a ring's plain
 * bold edge read for it, say), told as the way the bond `sub` would point to show the same: +1
 * toward the reader, −1 away; 0 when no other bond shows it, or the drawing can't say.
 */
function ringBondSense(doc: Doc, at: number, sub: number): number {
  const p = doc.atoms.get(at)!;
  const bonds = (doc.adj.get(at) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
  if (bonds.length < 3 || bonds.length > 4) return 0;
  const lifted = bonds.filter((b) => b.id !== sub && wedgeFrom(doc, b, at) !== 0);
  if (!lifted.length) return 0;
  const other = (b: Bond) => (b.a1 === at ? b.a2 : b.a1);
  bonds.sort((u, w) => other(u) - other(w));
  const det = (u: number[], w: number[], e: number[]) => u[0] * (w[1] * e[2] - w[2] * e[1]) - u[1] * (w[0] * e[2] - w[2] * e[0]) + u[2] * (w[0] * e[1] - w[1] * e[0]);
  const minus = (u: number[], w: number[]) => u.map((t, k) => t - w[k]);
  const hand = (z: (b: Bond) => number) => {
    const v = bonds.map((b) => [...pageWay(p, doc.atoms.get(other(b))!), z(b)]);
    const d = v.length === 3 ? det(v[0], v[1], v[2]) : det(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
    return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
  };
  const want = hand((b) => (b.id === sub ? 0 : wedgeFrom(doc, b, at)));
  if (!want) return 0;
  for (const s of [1, -1]) if (hand((b) => (b.id === sub ? s : 0)) === want) return s;
  return 0;
}

/** True for a wavy bond read for this atom: its configuration is not known. */
function unknownFrom(doc: Doc, b: Bond, at: number): boolean {
  return stereoAnchor(doc, b) === at && stereoSense(b) === 'either';
}

/**
 * +1 for a stereo bond that shows this atom's bond towards the reader (a wedge from it, or a plain
 * bold bond read for it), −1 away (a hashed wedge, or a plain hashed or dashed bond), 0 otherwise:
 * as the chemistry engine is shown it (see stereoSense and stereoAnchor).
 */
function wedgeFrom(doc: Doc, b: Bond, at: number): number {
  if (stereoAnchor(doc, b) !== at) return 0;
  const s = stereoSense(b);
  return s === 'up' ? 1 : s === 'down' ? -1 : 0;
}

/** True when the ring is drawn as a chair or boat now (read from its shape). */
export function shownAs(doc: Doc, vr: ViewRing): RingView | null {
  const f = fitView(doc, vr);
  return f.misfit < FITS ? f.view : null;
}

// ------------------------------------------------------------------ redrawing

/** How much of its face a branch with a stereocenter shows the reader at least (the cosine of its tilt). */
const SEEN = 0.6;

export interface RingLayout {
  /** New page position (and depth) of every atom that moves; `ring`: an atom of the ring drawn, whose depth is the shape's. */
  moves: Map<number, { x: number; y: number; depth?: number; ring?: boolean }>;
  /** Bonds whose look changes (wedges on a flat ring, plain on a chair), with their ends. */
  bonds: Map<number, { display: BondDisplay; a1: number; a2: number; wavyFromShape?: boolean }>;
  /**
   * Bonds to a group that the chair or boat placed with no face given (a ring S=O's =O, or a
   * single bond to a vinyl, acyl or carboxyl group, which can't be drawn wavy): noted faceGuessed.
   */
  guessed?: Set<number>;
  /**
   * Single bonds whose faceGuessed note goes: the group's face is given now (read from a wedge on
   * the flat ring, its own or one on a ring bond at its centre), or the ring is drawn flat, where
   * the note says nothing (the flat ring is read by its wedges; the next chair notes it again
   * when its face is still not given). A stale note would throw a face given later away.
   */
  given?: Set<number>;
  /** Ring atoms whose H-Dot or H-Dash gave their group's face, which the chair or boat shows now: the mark goes. */
  marked?: number[];
  /** Ring atoms given an H-Dot or H-Dash, on the flat ring: their group's bond has the group's own wedge, which no other bond of it can take. */
  dots?: Map<number, 'dot' | 'dash'>;
  /** Atoms whose H-Dot or H-Dash, like their wedges, can't be read (openSheet). */
  unread?: Set<number>;
  /** Atoms of whole sheets, or of a redrawn ring's groups (groupOpened), opened out. */
  opened?: Set<number>;
}

const rot = (v: Vec, a: number): Vec => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });

/** Is a group's place on a chair or boat noted as no face given (Bond.faceGuessed)? Not once a wedge drawn at the ring's atom says it. */
const unsaid = (doc: Doc, b: Bond, at: number): boolean => !!b.faceGuessed && !(b.order === 1 && isWedge(b.display) && wedgeFrom(doc, b, at));

/** Which way three directions from an atom run round it in the order given: +1 or −1, 0 when two lie together. */
function turnOf(a: Vec, b: Vec, c: Vec): number {
  const from = Math.atan2(a.y, a.x);
  const round = (v: Vec) => (Math.atan2(v.y, v.x) - from + 4 * Math.PI) % (2 * Math.PI);
  return Math.sign(round(c) - round(b));
}

/** Is this atom, bonded to atom `from` outside it, in a ring drawn as a chair or boat that gives no face for its groups there? */
function facelessThere(doc: Doc, id: number, from: number): boolean {
  const on = (doc.adj.get(id) ?? []).filter((bid) => { const b = doc.bonds.get(bid)!; return b.a1 !== from && b.a2 !== from; });
  if (on.length < 2) return false;
  for (const bid of on) for (const ring of ringsThroughBond(doc, bid)) {
    if (ring.length !== 6 || ring.includes(from)) continue;
    const got = viewRingOf(doc, ring);
    if (!('ring' in got) || !got.ring.subs.some((x) => x.at === id && x.first === from) || (shownAs(doc, got.ring) ?? 'flat') === 'flat') continue;
    const faces = facesOf(doc, got.ring);
    return got.ring.subs.every((x) => x.at !== id || (faces.get(x.first) ?? 0) === 0);
  }
  return false;
}

/** An atom where it is in space: a ring's groups are laid out from there, as applyLayout forgets how far one was drawn from it. */
const inSpace = (a: Atom): Atom => { if (!a.nudge) return a; const [x, y] = spaceOf(a); return { ...a, x, y, nudge: undefined }; };

/**
 * The way to look at a ring's group that shows the double bond it begins with as its depths have it, in full view: null where the page shows that
 * already, or there is no such bond, or the depths don't tell its E or Z. Square to the double bond, and to the side its two groups are on.
 */
function doubleSeen(doc: Doc, x: ViewRing['subs'][number], placeOf: (id: number) => V3): V3 | null {
  const db = (doc.adj.get(x.first) ?? []).map((bid) => doc.bonds.get(bid)!).find((b) => b.id !== x.bond && b.order === 2);
  if (!db) return null;
  const far = db.a1 === x.first ? db.a2 : db.a1, end = doc.neighbors(far).map((n) => n.id).filter((id) => id !== x.first).sort((a, b) => a - b)[0];
  if (end === undefined || !x.branch.includes(far) || !x.branch.includes(end)) return null;
  const [p, q, r, t] = [x.first, far, x.at, end].map(placeOf), way = cisTrans3d(p, q, r, t);
  if (!way) return null;
  const u = sub3(q, p), ll = dot3(u, u), a = sub3(r, p), c = sub3(t, q), s = way === 'c' ? 1 : -1;
  const off = (v: V3): number => (u[0] * v[1] - u[1] * v[0]) / ((Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])) || 1);
  if (off(a) * off(c) * s > 0 && Math.min(Math.abs(off(a)), Math.abs(off(c))) >= 0.05) return null;
  const square = (v: V3): V3 => { const k = dot3(v, u) / ll, w: V3 = [v[0] - k * u[0], v[1] - k * u[1], v[2] - k * u[2]], l = Math.hypot(...w) || 1; return [w[0] / l, w[1] / l, w[2] / l]; };
  const ra = square(a), rc = square(c), m = cross(u, [rc[0] + s * ra[0], rc[1] + s * ra[1], rc[2] + s * ra[2]]), l = Math.hypot(...m) * (m[2] < 0 ? -1 : 1);
  return l ? [m[0] / l, m[1] / l, m[2] / l] : null;
}

/**
 * A flat group of a ring, seen tilted after a turn in 3-D, as it is seen from straight above the face it shows: where its atoms are, and the
 * ring's atom. Null for one seen straight on, and one with no E or Z and no wedge to keep. A group that isn't flat (another chair in it), or whose wedge is seen
 * so nearly from the edge that the drawing doesn't say which face it shows, keeps its view and its depths, unless the page shows its double bond the
 * other way round than they do: it is turned as it is until that shows (doubleSeen).
 */
function groupOpened(doc: Doc, x: ViewRing['subs'][number], L: number): Map<number, Vec & { depth: number }> | null {
  const own = new Set(x.branch), bonds = [...new Set(x.branch.flatMap((id) => doc.adj.get(id)!))].map((bid) => doc.bonds.get(bid)!).filter((b) => own.has(b.a1) && own.has(b.a2));
  const said = bonds.some((b) => stereoSense(b)) || x.branch.some((id) => doc.atoms.get(id)!.hDot);
  if (!said && !bonds.some((b) => b.order === 2)) return null;
  const ids = [x.at, ...x.branch];
  if (!x.branch.some((id) => doc.atoms.get(id)!.depth !== undefined)) return null;
  // (an atom without a depth is level with the page, as another ring of it drawn flat is)
  const at = ids.map((id): V3 => spaceOf(doc.atoms.get(id)!)), [ring, ...group] = at, n = facingNormal(group);
  // (a group of two atoms, or all in one line, lies in the plane it makes with the ring's atom)
  const face = n ?? facingNormal([ring, ...group]), flat = !!face && offPlane(group, face) <= 0.1 * L && !(said && face[2] < faceTold(sheetWidth(group)));
  const m = flat ? face : doubleSeen(doc, x, (id) => at[ids.indexOf(id)]);
  if (!m || m[2] > 0.999) return null;
  const c = centroid(group), r = Math.hypot(m[0], m[1]), u: V3 = [m[1] / r, -m[0] / r, 0], v = cross(m, u);
  return new Map(ids.map((id, i) => { const d = sub3(at[i], c); return [id, { x: dot3(d, u), y: dot3(d, v), depth: flat ? 0 : dot3(d, m) }]; }));
}

/**
 * Where everything goes to draw the ring as `view`, with ring atom i at shape place pos[i],
 * keeping each substituent on its face. The ring keeps its middle; substituents move as a piece. `open`: one that a turn in 3-D
 * tilted is laid flat again (groupOpened), as its tilt belongs to the ring as it was: beside the new ring it could show its E as Z, or a wedge from its edge.
 */
export function layoutRing(doc: Doc, vr: ViewRing, view: RingView, pos: number[], faces: Map<number, Face>, L: number, centre: Vec, shapeKey?: ShapeKey, open = false): RingLayout | null {
  const moves: RingLayout['moves'] = new Map();
  const bonds: RingLayout['bonds'] = new Map();
  let guessed: Set<number> | undefined;
  let given: Set<number> | undefined;
  // (an H-Dot or H-Dash that can't be read, on a ring seen from its edge, would say something on the new ring)
  const unread = vr.ring.some((id) => doc.atoms.get(id)!.hDot) ? openSheet(doc, [...doc.fragmentOf(vr.ring[0])])?.unread : undefined;
  const marked = vr.ring.filter((id) => doc.atoms.get(id)!.hDot && unread?.has(id));
  const ringAt: Vec[] = [];
  // where each substituent's first atom goes: direction from its ring atom, length (bond lengths), depth
  const subTo = new Map<number, { dir: Vec; len: number; depth?: number }>();
  // flat view: substituents whose first atom is a stereocentre wedged on the bond to the ring
  const ownWedges: { x: ViewRing['subs'][number]; ring: number; display: BondDisplay }[] = [];
  // the atoms the engine reads a configuration for: only these are given a face by a wedge (a
  // methylcyclohexane's C1 is not)
  const real = possibleStereocentres(doc, doc.fragmentOf(vr.ring[0]));
  // a stereo bond along the ring that showed a ring atom's configuration (read into its group's
  // face by facesOf): plain now, its group's bond or the shape shows it. Only where a group's
  // plain single bond can show that face as a wedge (the flat drawing, and what the engine is
  // shown for a chair): a thiane S-oxide's =O can't, so its ring bond keeps showing it.
  // A ring drawn as a chair or boat redrawn flat (as the engine is shown it) reads such an atom by
  // its =O's face too, which the shape shows (and a turn in 3-D keeps): the ring bond's stereo
  // bond, drawn for the flat ring and kept on the shape, can read the other way there (a boat's
  // bow atom has its three bonds in a fan), so it is drawn again for the flat ring from the face
  // (coordinators #795, from #393).
  const fromShape = view === 'flat' && shownAs(doc, vr) !== null;
  const redrawn = new Set<number>();
  // (a Haworth projection's heavy edge is perspective, which the new shape no longer has)
  const heavy = haworthEdges(doc, new Set(vr.ring));
  for (const bid of ringBonds(doc, vr.ring)) {
    const b = doc.bonds.get(bid)!;
    if (heavy.has(bid)) { bonds.set(bid, { display: 'solid', a1: b.a1, a2: b.a2 }); redrawn.add(bid); continue; }
    const at = stereoAnchor(doc, b);
    if (at === null || !vr.ring.includes(at) || !wedgeFrom(doc, b, at) || !real.has(at)) continue;
    const shown = vr.subs.some((x) => {
      if (x.at !== at || (faces.get(x.first) ?? 0) === 0) return false;
      const sb = doc.bonds.get(x.bond)!;
      // (on a chair or boat the shape shows the =O's face, which the depths keep, and a file saved
      // flat wedges a single bond of the atom for it as for any centre, drawnDepthWedges: the ring bond's
      // stereo bond, drawn for the flat ring, can read the other way at the shape's places, a boat's
      // bow S-oxide; coordinators #1172)
      return (sb.order === 1 || fromShape || view !== 'flat') && !outsideValence(sb);
    });
    if (shown) { bonds.set(bid, { display: 'solid', a1: b.a1, a2: b.a2 }); redrawn.add(bid); }
  }
  if (view === 'flat') {
    vr.ring.forEach((_, i) => ringAt.push({ x: centre.x + L * HEXAGON[pos[i]].x, y: centre.y + L * HEXAGON[pos[i]].y }));
    const nz = Math.sign(normalOf(ringAt.map((p): V3 => [p.x, p.y, 0]))[2]) || 1;
    vr.ring.forEach((id, i) => {
      const here = vr.subs.filter((x) => x.at === id);
      const out = { x: ringAt[i].x - centre.x, y: ringAt[i].y - centre.y };
      const len = Math.hypot(out.x, out.y) || 1;
      const radial = { x: out.x / len, y: out.y / len };
      // two on one atom: spread either side of straight out, the up one (wedge) clockwise of it
      const spread = here.length === 2 ? 30 * Math.PI / 180 : 0;
      const ordered = here.length === 2 && (faces.get(here[0].first) ?? 0) < (faces.get(here[1].first) ?? 0) ? [here[1], here[0]] : here;
      ordered.forEach((x, k) => {
        const first = doc.atoms.get(x.first)!, ring = doc.atoms.get(id)!;
        // (as long as it was, but never shorter than nine tenths of a bond)
        subTo.set(x.first, { dir: rot(radial, here.length === 2 ? (k === 0 ? -spread : spread) : 0), len: Math.max(0.9, Math.hypot(first.x - ring.x, first.y - ring.y) / L) });
        const b = doc.bonds.get(x.bond)!;
        if (b.faceGuessed) (given ??= new Set()).add(x.bond);
        // (only a plain single bond can show a face as a wedge: a C=O, a dative or an ionic bond
        // keeps its look)
        const f = b.order === 1 && !outsideValence(b) && real.has(id) ? faces.get(x.first) ?? 0 : 0;
        // (a wavy bond the chair or boat put on a group of no given face is a plain bond again on
        // the flat ring, which says the same; one drawn wavy by hand stays wavy)
        const shapeWavy = wavyFromShape(b);
        const display: BondDisplay = f === 0 ? (wedgeFrom(doc, b, id) || shapeWavy ? 'solid' : b.display) : f * nz > 0 ? 'wedge' : 'hashWedge';
        // a wedge that starts at the substituent shows the substituent's own stereocentre: it is
        // moved to another of that centre's bonds (below, once the atoms are placed) so this bond
        // can show the ring's face, or kept where it is when it can't be
        if (wedgeFrom(doc, b, x.first)) { if (f !== 0) ownWedges.push({ x, ring: id, display }); return; }
        if (display !== b.display || (f !== 0 && b.a1 !== id)) bonds.set(x.bond, { display, a1: f !== 0 ? id : b.a1, a2: f !== 0 ? x.first : b.a2 });
      });
      // a face only a group on a double bond carries (a thiane S-oxide's =O drawn axial or
      // equatorial on the chair): that bond can't be a wedge, so one of the ring atom's ring bonds
      // is, the way that gives the same configuration, unless a ring bond shows it already
      // (not when the shape put the =O there with no face given, or a group beside it is wavy: the
      // configuration is not known)
      if (!real.has(id)) return;
      const oxo = here.find((x) => { const b = doc.bonds.get(x.bond)!; return b.order !== 1 && !outsideValence(b) && (faces.get(x.first) ?? 0) !== 0; });
      if (!oxo || here.some((x) => { const b = doc.bonds.get(x.bond)!; return b.order === 1 && !outsideValence(b) && ((faces.get(x.first) ?? 0) !== 0 || unknownFrom(doc, b, id)); })) return;
      const n = vr.ring.length;
      const ringBondTo = (j: number) => [...(doc.adj.get(id) ?? [])].map((bid) => doc.bonds.get(bid)!).find((b) => (b.a1 === vr.ring[j] || b.a2 === vr.ring[j]) && (b.a1 === id || b.a2 === id));
      const shows = (b: Bond | undefined) => !!b && (bonds.get(b.id)?.display ?? b.display) !== 'solid' && (bonds.get(b.id)?.a1 ?? b.a1) === id;
      if (shows(ringBondTo((i + 1) % n)) || shows(ringBondTo((i + n - 1) % n))) return;
      const t = subTo.get(oxo.first)!;
      const rel = (p: Vec) => ({ x: p.x - ringAt[i].x, y: p.y - ringAt[i].y });
      const o = { x: t.dir.x * t.len * L, y: t.dir.y * t.len * L };
      const cross2 = (p: Vec, q: Vec) => p.x * q.y - p.y * q.x;
      // (a second group on the atom, a sulfoximine's =N beside its =O: which of the two is nearer B on the page)
      const other = here.length === 2 ? subTo.get(here.find((x) => x !== oxo)!.first)! : null;
      const choices = [[(i + 1) % n, (i + n - 1) % n], [(i + n - 1) % n, (i + 1) % n]];
      choices.sort(([a], [b]) => Number(real.has(vr.ring[a])) - Number(real.has(vr.ring[b])));
      for (const [j, k] of choices) {
        const rb = ringBondTo(j);
        // (a single bond whose far end shows no centre of its own with it)
        if (!rb || rb.order !== 1 || outsideValence(rb) || (bonds.has(rb.id) && !redrawn.has(rb.id)) || wedgeFrom(doc, rb, vr.ring[j])) continue;
        // the O toward the viewer (w = 1) or away, with the ring in the page, has the handedness
        // of ring atom j toward the viewer (v = 1) or away with the O in the page when
        // v · (B × O) = w · (A × B), A and B the two ring neighbours (all from the ring atom)
        const w = (faces.get(oxo.first) ?? 0) * nz > 0 ? 1 : -1;
        const A = rel(ringAt[j]), B = rel(ringAt[k]);
        const ab = cross2(A, B);
        // (with the second group, B, O and it run round the atom one way or the other, seen with A toward the viewer)
        const bo = other ? turnOf(B, o, other.dir) : cross2(B, o);
        if (!ab || !bo) continue;
        const v = w * Math.sign(ab) * Math.sign(bo);
        bonds.set(rb.id, { display: v > 0 ? 'wedge' : 'hashWedge', a1: id, a2: vr.ring[j] });
        redrawn.delete(rb.id);
        break;
      }
    });
  } else {
    const shape = shapeOf(shapeKey ?? view);
    if (!shape) return null;
    // the ring carbons that can be stereocenters: a group drawn without a face is shown wavy
    // (either face) on one of these when there are two or more (cis or trans), or on any atom
    // the engine reads a configuration for (real)
    const centres = new Set(vr.ring.filter((id) => ringStereocentre(doc, vr, id)));
    vr.ring.forEach((_, i) => ringAt.push({ x: centre.x + L * shape.at[pos[i]].x, y: centre.y + L * shape.at[pos[i]].y }));
    const n = normalOf(pos.map((p) => shape.xyz[p]));
    vr.ring.forEach((id, i) => {
      const here = vr.subs.filter((x) => x.at === id);
      const stubs = shape.stubs[pos[i]];
      const faceOf = (k: number) => Math.sign(dot3(stubs[k].xyz, n)) * shape.hand;
      // the equatorial bond: the one lying flatter to the ring
      const eq = Math.abs(dot3(stubs[0].xyz, n)) < Math.abs(dot3(stubs[1].xyz, n)) ? 0 : 1;
      const want = here.map((x) => faces.get(x.first) ?? 0);
      // (its H-Dot or H-Dash, read as its group's face, which the shape shows now)
      if (want[0] && doc.atoms.get(id)!.hDot) marked.push(id);
      let pick: number[];
      if (here.length === 1) pick = [want[0] === 0 ? eq : faceOf(0) === want[0] ? 0 : 1];
      else if (here.length === 2) {
        const k = want[0] !== 0 ? (faceOf(0) === want[0] ? 0 : 1) : want[1] !== 0 ? (faceOf(0) === want[1] ? 1 : 0) : eq;
        pick = [k, 1 - k];
      } else pick = [];
      here.forEach((x, k) => {
        const st = stubs[pick[k]];
        const l = Math.hypot(st.d.x, st.d.y) || 1;
        subTo.set(x.first, { dir: { x: st.d.x / l, y: st.d.y / l }, len: l, depth: (shape.z[pos[i]] + st.z) * L });
        const b = doc.bonds.get(x.bond)!;
        // (a face given to a group the last chair noted as not given: the note goes, so the shape
        // now shows that face and is read so)
        if (b.faceGuessed && want[k] !== 0) (given ??= new Set()).add(x.bond);
        // the shape shows the face now: a wedge from the ring atom becomes a plain bond
        if (wedgeFrom(doc, b, id)) bonds.set(x.bond, { display: 'solid', a1: b.a1, a2: b.a2 });
        // a group whose face was not given, on a ring stereocenter with another one in the ring
        // (where its face would make cis or trans), or on one the engine reads a configuration
        // for on its own (2-methylcyclohexanone's C2, a chiral ring with one centre), is drawn
        // wavy, as either face: the chair's shape would otherwise give it one
        else if (want[k] === 0 && ((centres.size > 1 && centres.has(id)) || real.has(id)) && b.order === 1 && (b.display === 'solid' || wedgeFrom(doc, b, x.first) || unknownFrom(doc, b, x.first))) {
          if (!nextToDouble(doc, x.first) && b.display === 'solid') { bonds.set(x.bond, { display: 'wavy', a1: id, a2: x.first, wavyFromShape: true }); if (b.faceGuessed) (given ??= new Set()).add(x.bond); }
          // a group starting with a double bond (a vinyl, acyl or carboxyl group) can't be wavy (it
          // would also say its E or Z is not known): its place is noted as no face given instead,
          // so the chair, and the ring drawn flat again, show no configuration the drawing never gave
          // (and one whose bond holds a wedge for the group's own first atom, which a wavy bond would take off)
          else (guessed ??= new Set()).add(x.bond);
        }
        // (a ring S=O with no face given can't be wavy: it is noted, so its place isn't read as one)
        else if (want[k] === 0 && real.has(id) && b.order !== 1 && !outsideValence(b)) (guessed ??= new Set()).add(x.bond);
      });
      moves.set(id, { ...ringAt[i], depth: shape.z[pos[i]] * L, ring: true });
    });
  }
  if (view === 'flat') vr.ring.forEach((id, i) => moves.set(id, { ...ringAt[i], depth: undefined, ring: true }));
  const dots: NonNullable<RingLayout['dots']> = new Map(), laidFlat = new Set<number>();
  let turned: ReturnType<typeof mirrorRule> | null = null;
  // each substituent moves as a piece: its first atom onto the new bond, the rest turned with it
  for (const x of vr.subs) {
    const ring = inSpace(doc.atoms.get(x.at)!), first = inSpace(doc.atoms.get(x.first)!);
    const i = vr.ring.indexOf(x.at);
    // An exocyclic alkene (or oxime, or imine) lies in the plane of its two ring bonds. Carry the whole branch
    // in a frame whose second axis points toward the same ring neighbour in both views.
    if (ring.z === 6 && doc.bonds.get(x.bond)!.order === 2 && x.branch.length > 1) {
      // (a branch drawn on a ring already a chair or boat has no depths: it lies in the page, and so does the ring as it is read beside it,
      // whose next atom is on the side of the line from the one before, though a chair can show both on one side of the double bond)
      const point = (a: Vec & { depth?: number; nudge?: { dx: number; dy: number } }): V3 => spaceOf(a), deep = x.branch.some((id) => doc.atoms.get(id)!.depth !== undefined);
      const was = (a: Vec & { depth?: number; nudge?: { dx: number; dy: number } }): V3 => (deep ? point(a) : [a.x, a.y, 0]);
      const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const frame = (u: V3, toward: V3): V3[] | null => {
        const w = cross(u, toward);
        return Math.hypot(...w) > 1e-8 ? [u, cross(unit(w), u), unit(w)] : null;
      };
      const next = vr.ring[(i + 1) % 6];
      const prev = vr.ring[(i + 5) % 6];
      const p = point(moves.get(x.at)!);
      const a = unit(sub3(point(moves.get(next)!), p));
      const b = unit(sub3(point(moves.get(prev)!), p));
      // (a branch moved out along the page to be clear of the ring, below, has its double bond drawn longer than it is: its depth says how it lies)
      const drawn = sub3(was(first), was(ring)), flatLong = Math.hypot(drawn[0], drawn[1]), flatTrue = Math.sqrt(Math.max(0, L * L - drawn[2] * drawn[2]));
      const axis: V3 = drawn[2] && flatLong > flatTrue && flatTrue > 0 ? [(drawn[0] / flatLong) * flatTrue, (drawn[1] / flatLong) * flatTrue, drawn[2]] : drawn;
      const from = frame(unit(axis), sub3(was(doc.atoms.get(next)!), was(deep ? ring : doc.atoms.get(prev)!)));
      const to = frame(unit([-a[0] - b[0], -a[1] - b[1], -a[2] - b[2]]), a);
      // (seen edge-on, a stereocenter in the branch would have its bonds in one line on the page, and its wedge would say nothing: such a branch is
      // turned about the double bond until it is seen, on the side it was, and back again where it can be seen as it lies)
      // (by a wedge, a plain bold, hashed or dashed bond, or an H-Dot)
      const own = new Set(x.branch), said = [...new Set(x.branch.flatMap((id) => doc.adj.get(id)!))].map((bid) => doc.bonds.get(bid)!).filter((b) => own.has(b.a1) && own.has(b.a2) && stereoSense(b)), marks = x.branch.filter((id) => doc.atoms.get(id)!.hDot);
      if (from && to && (said.length || marks.length)) {
        const about = ([u, v, w]: V3[], t: number): V3[] => [u, v.map((c, j) => c * Math.cos(t) - w[j] * Math.sin(t)) as V3, w.map((c, j) => c * Math.cos(t) + v[j] * Math.sin(t)) as V3];
        // (by the group on the double bond, or, where that is in line with it, an allene's, by the atom of the branch farthest from the line)
        const off = (a: Vec & { depth?: number; nudge?: { dx: number; dy: number } }) => { const d = sub3(was(a), was(first)); return Math.hypot(dot3(d, from[1]), dot3(d, from[2])); };
        const placed = x.branch.map((id) => doc.atoms.get(id)!).filter((a) => !deep || a.depth !== undefined);
        const near = doc.neighbors(x.first).find((n) => n.id !== x.at && placed.includes(n) && off(n) > 0.2 * L);
        const beside = near ?? placed.reduce<(typeof placed)[number] | null>((m, a) => (off(a) > (m ? off(m) : 0.2 * L) ? a : m), null);
        if (beside) {
          const d = sub3(was(beside), was(first)), dv = dot3(d, from[1]), dw = dot3(d, from[2]);
          if (Math.abs(dv) > 1e-6) [from[0], from[1], from[2]] = about(from, -Math.atan(dw / dv));
        }
        const side = to[2][2] < 0 ? -1 : 1;
        // (a double bond that points at the reader is first leaned into the page as far as that needs)
        const flat = Math.hypot(to[0][0], to[0][1]), lean = Math.sqrt(1 - SEEN * SEEN);
        if (Math.abs(to[0][2]) > lean && flat > 1e-6) {
          const u: V3 = [(to[0][0] / flat) * SEEN, (to[0][1] / flat) * SEEN, Math.sign(to[0][2]) * lean], leaned = frame(u, to[1]);
          if (leaned) [to[0], to[1], to[2]] = leaned;
        }
        const most = Math.hypot(to[1][2], to[2][2]), want = Math.min(most, SEEN);
        if (side * to[2][2] < want) {
          const at = Math.atan2(side * to[1][2], side * to[2][2]), off = Math.acos(want / (most || 1));
          [to[0], to[1], to[2]] = about(to, at > 0 ? at - off : at + off);
        }
      }
      if (from && to) {
        const put = x.branch.map((id): V3 => {
          const a = doc.atoms.get(id)!, d = sub3(was(a), was(first));
          // (an atom drawn since on a branch that lies in depth: in its plane)
          if (deep && a.depth === undefined && Math.abs(from[2][2]) > 0.1) d[2] = -(d[0] * from[2][0] + d[1] * from[2][1]) / from[2][2];
          return p.map((c, j) => c + L * to[0][j] + to.reduce((s, v, k) => s + v[j] * dot3(d, from[k]), 0)) as V3;
        });
        // (seen nearly end-on, the double bond is short on the page and its groups fall on the
        // ring's: moved out along the bond's line in the page until they are clear, its sides kept)
        const others = [...vr.ring.map((k) => point(moves.get(k)!)), ...vr.subs.filter((s) => s !== x).map((s): V3 => {
          const at = subTo.get(s.first), k = ringAt[vr.ring.indexOf(s.at)];
          return at ? [k.x + at.dir.x * at.len * L, k.y + at.dir.y * at.len * L, 0] : point(moves.get(s.at)!);
        })];
        const ax = to[0][0], ay = to[0][1], al = Math.hypot(ax, ay) || 1;
        const clear = (by: number) => Math.min(...put.flatMap((q) => others.map((o) => Math.hypot(q[0] + (by * ax) / al - o[0], q[1] + (by * ay) / al - o[1]))));
        let by = 0;
        if (view !== 'flat') for (let k = 1; k <= 10 && clear(by) < 0.4 * L; k++) by = 0.1 * k * L;
        x.branch.forEach((id, k) => {
          const q = put[k];
          moves.set(id, { x: q[0] + (by * ax) / al, y: q[1] + (by * ay) / al, depth: view === 'flat' && Math.abs(q[2]) < 1e-9 ? undefined : q[2] });
        });
        // (seen from its other face, a part of the branch is its own mirror image on the page: what is toward the reader there is now away; read from the bonds as
        // they are drawn, before and after; outside review of #2107)
        // (the sum over pairs of neighbors of their cross products before and after, as one determinant; where all of them lie on one line, the Cl of an allene drawn
        // straight along it, by the atoms next to those, whose side of that line the wedge is read with, the ring's too where the whole branch is straight; outside review of #2149)
        const piece = new Set([x.at, next, prev, ...x.branch]), seen = new Map<number, boolean>();
        const mirrored = (id: number): boolean => {
          const known = seen.get(id);
          if (known !== undefined) return known;
          const c = inSpace(doc.atoms.get(id)!), m = moves.get(id)!, met = new Set([id]);
          let xx = 0, xy = 0, yy = 0, a = 0, b = 0, e = 0, f = 0;
          for (let edge = [id]; edge.length && xx * yy - xy * xy <= 1e-4 * (xx + yy) ** 2;) { // bounded: each round takes atoms of the branch not met before
            edge = edge.flatMap((k) => doc.neighbors(k).flatMap((n) => (piece.has(n.id) && !met.has(n.id) ? (met.add(n.id), [n.id]) : [])));
            for (const k of edge) {
              const n = inSpace(doc.atoms.get(k)!), to = moves.get(k)!, [u, v, mu, mv] = [n.x - c.x, n.y - c.y, to.x - m.x, to.y - m.y];
              xx += u * u; xy += u * v; yy += v * v;
              a += u * mu; b += u * mv; e += v * mu; f += v * mv;
            }
          }
          const says = a * f - b * e < 0;
          seen.set(id, says);
          return says;
        };
        for (const b of said) {
          if (!mirrored(stereoAnchor(doc, b)!)) continue;
          const display = (turned ??= mirrorRule(doc))(b);
          if (display !== b.display) bonds.set(b.id, { display, a1: b.a1, a2: b.a2 });
        }
        for (const id of marks) if (mirrored(id)) dots.set(id, turnedHDot(doc.atoms.get(id)!.hDot!));
        continue;
      }
    }
    const t = subTo.get(x.first)!;
    const opened = open ? groupOpened(doc, x, L) : null;
    if (opened) for (const id of x.branch) laidFlat.add(id);
    const was = (a: Atom): Vec & { depth?: number } => opened?.get(a.id) ?? a;
    const old = { x: was(first).x - was(ring).x, y: was(first).y - was(ring).y };
    const to = { x: ringAt[i].x + t.dir.x * t.len * L, y: ringAt[i].y + t.dir.y * t.len * L };
    const turn = Math.atan2(t.dir.y, t.dir.x) - Math.atan2(old.y, old.x);
    for (const id of x.branch) {
      const a = inSpace(doc.atoms.get(id)!);
      const r = rot({ x: was(a).x - was(first).x, y: was(a).y - was(first).y }, turn);
      // the whole branch moves in depth with its first atom (in the flat view the first atom has
      // none, and the rest keep their depths relative to it: another ring drawn as a chair
      // further along stays a chair)
      const shifted = (was(a).depth ?? 0) - (was(first).depth ?? 0) + (t.depth ?? 0);
      const depth = id === x.first ? t.depth : t.depth === undefined && Math.abs(shifted) < 1e-9 ? undefined : shifted;
      moves.set(id, { x: to.x + r.x, y: to.y + r.y, depth });
    }
    // (on the flat ring, a group with depths of its own and a double bond has them on all its atoms: beside one without, the bond couldn't be read by them)
    if (open && t.depth === undefined && x.branch.some((id) => moves.get(id)!.depth !== undefined) && x.branch.some((id) => doc.adj.get(id)!.some((bid) => bid !== x.bond && doc.bonds.get(bid)!.order === 2))) for (const id of x.branch) { const to = moves.get(id)!; moves.set(id, { ...to, depth: to.depth ?? 0 }); }
  }
  // (a bond to another ring drawn as a chair or boat, a bicyclohexyl's: where that ring's end was put with no face given, it still says so,
  // or its place there would be read as one)
  for (const x of vr.subs) {
    const b = doc.bonds.get(x.bond)!;
    if (b.order !== 1 || outsideValence(b) || !real.has(x.first) || !facelessThere(doc, x.first, x.at)) continue;
    const f = real.has(x.at) ? faces.get(x.first) ?? 0 : 0, now = bonds.get(x.bond)?.display ?? b.display;
    const wavy = !nextToDouble(doc, x.first) && (now === 'solid' || (view !== 'flat' && f !== 0));
    if (wavy && (view !== 'flat' || f === 0)) { bonds.set(x.bond, { display: 'wavy', a1: x.first, a2: x.at, wavyFromShape: true }); if (b.faceGuessed) (given ??= new Set()).add(x.bond); continue; }
    // (its face on this ring is said by a wedge from this end, and the note is of the other)
    if (view !== 'flat' && f !== 0) {
      const page = Math.sign(normalOf(ringAt.map((p): V3 => [p.x, p.y, 0]))[2]) || 1;
      bonds.set(x.bond, { display: f * page > 0 ? 'wedge' : 'hashWedge', a1: x.at, a2: x.first });
    }
    (guessed ??= new Set()).add(x.bond);
  }
  for (const w of ownWedges) {
    if (moveOwnWedge(doc, w.x.first, w.x.bond, w.ring, w.display, moves, bonds)) continue;
    // (the group stays where it is, and the ring atom's hydrogen says its face: toward the reader for a group away)
    const a = doc.atoms.get(w.ring)!;
    if (a.z === 6 && !a.label && !a.charge && !a.radical && doc.degree(w.ring) === 3) dots.set(w.ring, w.display === 'wedge' ? 'dash' : 'dot');
  }
  // (an H-Dot or H-Dash that stays is read by the way the atom's three bonds run round it on the page: turned over where a ring
  // drawn in perspective, its outline turned inward there, has them run the other way)
  vr.ring.forEach((id, i) => {
    const a = doc.atoms.get(id)!, here = vr.subs.filter((x) => x.at === id), n = vr.ring.length;
    if (!a.hDot || dots.has(id) || marked.includes(id) || here.length !== 1 || doc.degree(id) !== 3) return;
    const c = inSpace(a), [j, k] = [(i + 1) % n, (i + n - 1) % n], to = subTo.get(here[0].first);
    const [p, q, s] = [vr.ring[j], vr.ring[k], here[0].first].map((o): Vec => { const at = inSpace(doc.atoms.get(o)!); return { x: at.x - c.x, y: at.y - c.y }; });
    const from = (at: Vec): Vec => ({ x: at.x - ringAt[i].x, y: at.y - ringAt[i].y });
    if (to && turnOf(p, q, s) * turnOf(from(ringAt[j]), from(ringAt[k]), to.dir) < 0) dots.set(id, turnedHDot(a.hDot));
  });
  return { moves, bonds, ...(dots.size ? { dots } : {}), ...(guessed ? { guessed } : {}), ...(given ? { given } : {}), ...(marked.length ? { marked } : {}), ...(laidFlat.size ? { opened: laidFlat } : {}) };
}

/**
 * Is this atom at the end of a double bond? A wavy bond to it would also say its double bond's
 * E or Z is not known (as the chemistry engine reads a wavy bond beside a double bond), so a
 * group's face not given is shown on it as a plain bond instead.
 */
function nextToDouble(doc: Doc, id: number): boolean {
  return (doc.adj.get(id) ?? []).some((bid) => doc.bonds.get(bid)!.order === 2);
}

/** The most atoms two groups on one ring atom are compared over; larger ones are taken as different. */
const GROUP_ATOMS = 5000;

/** An explicit hydrogen with nothing to tell it from the atom's own (drawn H or typed as the label H, no isotope). */
function plainH(doc: Doc, id: number): boolean {
  const a = doc.atoms.get(id)!;
  return a.z === 1 && (!a.label || a.label === 'H') && !a.isotope && !a.charge && !a.radical;
}

/** Whether an atom is a hydrogen (deuterium or tritium too, and as a file written here gives a typed one, a doublet) bonded to nothing, or only touching others by hydrogen bonds: one that lies in a structure's repeat brackets is no part of what they repeat. */
export function looseH(doc: Doc, id: number): boolean {
  // (an atom deleted while the engine worked is none)
  const a = doc.atoms.get(id);
  return a?.z === 1 && (!a.label || /^[HDT]$/.test(a.label)) && !a.charge && (!a.radical || a.radical === 'doublet') && (doc.adj.get(id) ?? []).every((b) => doc.bonds.get(b)?.display === 'hydrogen');
}

/** Whether what an atom is bonded to is all among `atoms`: a hydrogen bond only touches another structure, and doesn't count beside a bond of its own. */
function onAtomsOf(doc: Doc, id: number, atoms: ReadonlySet<number>): boolean {
  const all = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!), own = all.filter((b) => b.display !== 'hydrogen');
  return (own.length ? own : all).every((b) => atoms.has(b.a1 === id ? b.a2 : b.a1));
}

/**
 * The plain hydrogens left out of repeat groups (`inner`: the atoms inside the brackets) that are otherwise whole among
 * `atoms`: the group is there all the same, and a hydrogen not taken is on its atom either way. One bonded to nothing
 * is on no atom of theirs, and is left (looseH); so is one that only touches an atom not among them by a hydrogen bond.
 */
export function hydrogensOfGroups(doc: Doc, atoms: ReadonlySet<number>, groups: readonly { inner: readonly number[] }[]): number[] {
  const out = new Set<number>();
  for (const g of groups) {
    const left = g.inner.filter((id) => !atoms.has(id) && !(looseH(doc, id) && !(plainH(doc, id) && doc.adj.get(id)?.length && onAtomsOf(doc, id, atoms))));
    if (left.length && left.length < g.inner.length && left.every((id) => plainH(doc, id) && onAtomsOf(doc, id, atoms))) for (const id of left) out.add(id);
  }
  return [...out];
}

/**
 * Two substituents on one ring atom are the same group: their bonds to the ring, and the whole of
 * each group, so an ethyl and a vinyl, an H and a D, or an n-nonyl and an n-decyl are different. Asked
 * of possibleStereocentres, with copies of the two on a carbon that has an H and an atom like none of
 * theirs besides: that carbon is no stereocenter when they are alike. So an Et label and a drawn ethyl
 * are, and an NO2 label and a drawn N(=O)=O. Groups too large to compare are different.
 */
function sameGroup(doc: Doc, x: ViewRing['subs'][number], y: ViewRing['subs'][number]): boolean {
  if (doc.bonds.get(x.bond)!.order !== doc.bonds.get(y.bond)!.order) return false;
  if (x.branch.length + y.branch.length > GROUP_ATOMS) return false;
  // (how many atoms each may stand for, its plain hydrogens left out: a label is those it is read as, or up to
  // MOST_GROUP_ATOMS where it isn't read)
  const size = (ids: readonly number[]) => {
    let least = 0, most = 0;
    for (const id of ids) if (!plainH(doc, id)) { least++; const a = doc.atoms.get(id)!; most += a.label ? atomLabelGraph(a, Math.max(1, doc.degree(id)))?.atoms.length ?? MOST_GROUP_ATOMS : 1; }
    return { least, most };
  };
  const p = size(x.branch), q = size(y.branch);
  if (p.least > q.most || q.least > p.most || Math.min(p.most, q.most) > 2 * GROUP_ATOMS) return false;
  const copy = new Doc();
  let centre = 0;
  copy.edit('Compare Groups', () => {
    centre = copy.addAtom(0, 0, 6).id;
    // (an astatine of a mass number that no atom of the two has or names: a third group that is neither of them)
    let mass = 210;
    // bounded: each step leaves out a mass number that one of the atoms (GROUP_ATOMS at most) has
    while ([...x.branch, ...y.branch].some((id) => { const a = doc.atoms.get(id)!; return a.isotope === mass || !!a.label?.includes(String(mass)); })) mass++;
    copy.addBond(centre, copy.addAtom(0, 0, 85, { isotope: mass }).id, 1);
    const at = new Map<number, number>();
    for (const id of [...x.branch, ...y.branch]) {
      const { id: _, multi: _m, ...a } = doc.atoms.get(id)!;
      at.set(id, copy.addAtom(a.x, a.y, a.z, a).id);
    }
    const done = new Set<number>();
    for (const id of at.keys()) for (const bid of doc.adj.get(id) ?? []) {
      const { id: _, a1, a2, ...b } = doc.bonds.get(bid)!;
      if (done.has(bid)) continue;
      done.add(bid);
      if (at.has(a1) && at.has(a2)) copy.updateBond(copy.addBond(at.get(a1)!, at.get(a2)!, b.order)!.id, b);
    }
    for (const g of [x, y]) {
      const b = doc.bonds.get(g.bond)!, own = copy.addBond(centre, at.get(g.first)!, 1)!;
      // (the atom of its label that the bond meets)
      const meets = b.a1 === g.first ? b.beginAttach : b.endAttach;
      if (meets) copy.updateBond(own.id, { [own.a1 === centre ? 'endAttach' : 'beginAttach']: meets });
    }
  });
  return !possibleStereocentres(copy, copy.atoms.keys()).has(centre);
}

/**
 * Can this ring atom be a stereocenter? A ring carbon with single bonds only, and one group on it
 * (and a hydrogen) or two different ones: not a nitrogen or other heteroatom (which inverts, or
 * has no group), not a carbon with an exocyclic double bond (C=O), not two of the same group.
 */
export function ringStereocentre(doc: Doc, vr: ViewRing, id: number): boolean {
  const a = doc.atoms.get(id);
  if (!a || a.z !== 6) return false;
  const here = vr.subs.filter((x) => x.at === id);
  if (!here.length || here.length > 2) return false;
  if (here.some((x) => doc.bonds.get(x.bond)!.order !== 1)) return false;
  // (a lone explicit H, drawn or typed as the label H, is no group: the atom is a CH2 then, with an
  // implicit H as well)
  if (here.length === 1) return !plainH(doc, here[0].first);
  return !sameGroup(doc, here[0], here[1]);
}

/**
 * A substituent's first atom `c` is a stereocentre shown by a wedge on its bond to the ring atom
 * `ring` (narrow end at c), and that bond is wanted for the ring's face (`face`, a wedge or
 * hashed wedge from the ring atom). The centre's wedge goes onto another of its single bonds,
 * wedged or hashed whichever keeps its handedness where the atoms now are; when none can, the
 * bond keeps the centre's wedge (and the ring atom's face is not shown).
 */
function moveOwnWedge(doc: Doc, c: number, bond: number, ring: number, face: BondDisplay, moves: RingLayout['moves'], bonds: RingLayout['bonds']): boolean {
  const at = (id: number): Vec => moves.get(id) ?? doc.atoms.get(id)!;
  const b = doc.bonds.get(bond)!;
  const nbrs = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => !outsideValence(x));
  // (no centre at all, a CH₂OH with its bond to the ring drawn from its end: that wedge says nothing)
  if (nbrs.length < 3) { bonds.set(bond, { display: face, a1: ring, a2: c }); return true; }
  if (nbrs.length > 4) return false;
  const other = (x: Bond) => (x.a1 === c ? x.a2 : x.a1);
  // handedness from each neighbour's direction and how far it is lifted (+1 wedge, −1 hashed)
  const hand = (z: (x: Bond) => number): number => {
    const p = at(c);
    const v = [...nbrs].sort((u, w) => other(u) - other(w)).map((x) => {
      const q = at(other(x)), dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
      return [dx / l, dy / l, z(x)];
    });
    const det = (u: number[], w: number[], e: number[]) => u[0] * (w[1] * e[2] - w[2] * e[1]) - u[1] * (w[0] * e[2] - w[2] * e[0]) + u[2] * (w[0] * e[1] - w[1] * e[0]);
    const minus = (u: number[], w: number[]) => u.map((t, k) => t - w[k]);
    const d = v.length === 3 ? det(v[0], v[1], v[2]) : det(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
    return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
  };
  const want = hand((x) => (x.id === bond ? wedgeFrom(doc, b, c) : wedgeFrom(doc, x, c)));
  if (!want) return false;
  for (const x of nbrs) {
    if (x.id === bond || x.order !== 1 || x.display !== 'solid' || other(x) === ring) continue;
    for (const sign of [1, -1]) {
      if (hand((y) => (y.id === x.id ? sign : y.id === bond ? 0 : wedgeFrom(doc, y, c))) !== want) continue;
      bonds.set(x.id, { display: sign > 0 ? 'wedge' : 'hashWedge', a1: c, a2: other(x) });
      bonds.set(bond, { display: face, a1: ring, a2: c });
      return true;
    }
  }
  return false;
}

/** Put a layout into the drawing. Call inside an edit. */
export function applyLayout(doc: Doc, lay: RingLayout): void {
  const first = lay.moves.keys().next().value, bracketed = first === undefined ? null : bracketedCopy(doc, doc.fragmentOf(first));
  for (const [id, m] of lay.moves) {
    // (a structure turned in 3-D before: a ring drawn afresh is no longer that turn's shape, so its
    // atoms forget their 3-D places; its groups, still as turned, take theirs along, the reader at −z)
    const turned = doc.atoms.get(id)?.xyz !== undefined;
    const xyz: [number, number, number] | undefined = m.ring || m.depth === undefined ? undefined : [m.x, m.y, -m.depth];
    doc.updateAtom(id, { x: m.x, y: m.y, depth: m.depth, nudge: undefined, ...(turned ? { xyz } : {}) });
  }
  followBrackets(doc, bracketed);
  // (a wavy bond the shape drew is marked on the bond, so undo, copy and a save keep it: drawn flat
  // again after any of them it is a plain bond again; coordinators #795, from #393)
  for (const [id, { wavyFromShape: fromShape, ...b }] of lay.bonds) doc.updateBond(id, fromShape ? { ...b, shapeWavy: true } : b);
  // (kept on the bond, so a recolor, undo, copy or save keeps it; review of PR #1083)
  for (const id of lay.guessed ?? []) if (doc.bonds.get(id) && !doc.bonds.get(id)!.faceGuessed) doc.updateBond(id, { faceGuessed: true });
  for (const id of lay.marked ?? []) doc.updateAtom(id, { hDot: undefined });
  for (const [id, hDot] of lay.dots ?? []) doc.updateAtom(id, { hDot });
  for (const id of lay.given ?? []) if (doc.bonds.get(id)?.faceGuessed && !lay.guessed?.has(id)) doc.updateBond(id, { faceGuessed: undefined });
}

// ------------------------------------------------------------------ the steps

/** The next shape place for each ring atom when the ring walks one place round on the page (clockwise when `step` is 1). */
export function walked(view: RingView, pos: number[], step: 1 | -1, shapeKey?: ShapeKey): number[] {
  const model = view === 'flat' ? HEXAGON : shapeOf(shapeKey ?? view)!.at;
  // the places in ring order, the way that goes clockwise on the page (y down: a positive area).
  // Round the ring, not by angle round its middle: a boat's places sorted by angle aren't in ring
  // order, and walking by them would put two bonded atoms across the ring from each other.
  let area = 0;
  for (let k = 0; k < 6; k++) { const p = model[k], q = model[(k + 1) % 6]; area += p.x * q.y - q.x * p.y; }
  const order = area >= 0 ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0];
  return pos.map((p) => order[(order.indexOf(p) + step + 6) % 6]);
}

/** Which face of the ring (by the ring's own order) ring atom i's axial bond is on, its atoms at places ps of a shape: the conformer. */
function axialFace(sh: Shape, ps: number[], i: number): number {
  const n = normalOf(ps.map((p) => sh.xyz[p]));
  const st = sh.stubs[ps[i]];
  const ax = Math.abs(dot3(st[0].xyz, n)) > Math.abs(dot3(st[1].xyz, n)) ? st[0] : st[1];
  return Math.sign(dot3(ax.xyz, n)) * sh.hand;
}

/**
 * The conformer a ring is drawn as: which face (by the ring's own order) its first atom's axial bond is on,
 * each next atom's being the other way. Null for a ring not drawn as a chair.
 */
export function drawnChair(doc: Doc, vr: ViewRing): 1 | -1 | null {
  const { view, fit } = viewNow(doc, vr);
  const sh = view === 'chair' || view === 'chair-flip' ? shapeOf(view) : null;
  return sh && fit.misfit < FITS ? (axialFace(sh, fit.pos, 0) > 0 ? 1 : -1) : null;
}

/**
 * A chair walked one place round: every ring atom moves on to about where its neighbour was, in
 * the same chair. Its axial bonds stay axial and its equatorial ones equatorial, so the picture
 * turns but the conformer stays; that takes the mirror-image drawing of the chair (one place on,
 * each atom's axial bond points the other way up the page).
 */
function walkChair(now: 'chair' | 'chair-flip', pos: number[], step: 1 | -1): { view: RingView; pos: number[] } {
  const here = shapeOf(now)!;
  const want = axialFace(here, pos, 0);
  // where each atom should go: its angle round the middle, one sixth of a turn on (y down: clockwise is +)
  const ang = (p: Vec) => Math.atan2(p.y, p.x);
  const goal = pos.map((p) => ang(here.at[p]) + (step * Math.PI) / 3);
  let best: { view: RingView; pos: number[] } = { view: now, pos };
  let bestErr = Infinity;
  for (const view of ['chair', 'chair-flip'] as const) {
    const sh = shapeOf(view)!;
    for (const ps of ORDERS) {
      if (axialFace(sh, ps, 0) !== want) continue;
      let err = 0;
      ps.forEach((p, i) => { const d = Math.abs(((ang(sh.at[p]) - goal[i] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); err += d * d; });
      if (err < bestErr - 1e-9) { bestErr = err; best = { view, pos: ps }; }
    }
  }
  return best;
}

/**
 * For a new view, the places that keep every ring atom nearest where it is now (only places
 * `allowed` passes, when given).
 */
export function nearestPlaces(doc: Doc, vr: ViewRing, view: RingView, allowed?: (pos: number[]) => boolean): number[] {
  const model = view === 'flat' ? HEXAGON : shapeOf(view)?.at;
  if (!model) return [0, 1, 2, 3, 4, 5];
  const drawn = vr.ring.map((id) => doc.atoms.get(id)!);
  const cx = drawn.reduce((s, a) => s + a.x, 0) / 6, cy = drawn.reduce((s, a) => s + a.y, 0) / 6;
  let best = ORDERS[0], bestErr = Infinity;
  for (const pos of ORDERS) {
    if (allowed && !allowed(pos)) continue;
    // compare directions from the middle, so a flat ring and a chair of another size still match up
    let err = 0;
    pos.forEach((p, i) => {
      const a = Math.atan2(drawn[i].y - cy, drawn[i].x - cx), b = Math.atan2(model[p].y, model[p].x);
      const d = Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      err += d * d;
    });
    if (err < bestErr - 1e-9) { bestErr = err; best = pos; }
  }
  return best;
}

/**
 * Is a ring (atoms in order round it) drawn as a regular hexagon, give or take? Then it is flat:
 * no chair or boat comes near. (The two ways round are all that need trying: a hexagon's other
 * starting places are the same fit turned.)
 */
function nearlyHexagon(doc: Doc, ring: number[]): boolean {
  if (ring.every((id) => doc.atoms.get(id)?.xyz && doc.atoms.get(id)?.depth !== undefined)) return false;
  const drawn = ring.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; });
  return [ORDERS[0], ORDERS[6]].some((pos) => fitPoints(pos.map((p) => HEXAGON[p]), drawn).misfit < 0.05);
}

/** How far an atom of a turned sheet may be off its plane and still count as in it (bond lengths). */
const OFF_SHEET = 0.25;

/** A flat drawing turned in 3-D. */
export interface Sheet {
  /** Where its atoms are, one with no depth given that of the sheet, or its neighbour's. */
  at: V3[];
  /** Its plane: the unit normal toward the reader, and a point in it. */
  n: V3;
  c: V3;
  /** Its atoms in the plane, give or take a nudge: the rest were dragged off it or added since. */
  near: boolean[];
}

/**
 * The flat sheet these atoms (one structure, some or all with depths) were turned as, or null. All
 * lie in one plane, or most do and a stereocentre is drawn flat in it, as no 3-D shape's
 * is: an atom nudged, dragged off or drawn since doesn't change what the rest of the sheet says.
 */
export function sheetOf(doc: Doc, ids: number[], xy?: Vec[]): Sheet | null {
  const L = doc.style.bondLength || 14.4, tol = 1.5e-3 * L;
  const at: (V3 | null)[] = ids.map((id, i) => {
    const a = doc.atoms.get(id);
    if (!a || a.depth === undefined) return null;
    // (an atom moved along the page to show a bond lies in the sheet where it is in space)
    const p = xy?.[i] ?? a, [x, y] = spaceOf({ x: p.x, y: p.y, depth: a.depth, nudge: a.nudge });
    return [x, y, a.depth];
  });
  const deep = at.filter((p): p is V3 => !!p);
  if (deep.length < 3) return null;
  if (deep.length === ids.length) {
    const n = facingNormal(deep);
    if (!n) return null;
    if (offPlane(deep, n) <= tol) return { at: deep, n, c: centroid(deep), near: ids.map(() => true) };
  }
  const plane = mostlyPlane(deep, tol);
  if (!plane) return null;
  const { n, c } = plane;
  const index = new Map(ids.map((id, i) => [id, i]));
  const nbrs = ids.map((id) => doc.neighbors(id).map((a) => index.get(a.id)).filter((k): k is number => k !== undefined));
  const todo = ids.map((_, i) => i).filter((i) => at[i]);
  for (let t = 0; t < todo.length; t++) for (const k of nbrs[todo[t]]) {
    if (at[k]) continue;
    const p = xy?.[k] ?? doc.atoms.get(ids[k])!, z = at[todo[t]]![2];
    // (nearly edge-on the plane can be any distance away behind that place)
    const flat = c[2] - (n[0] * (p.x - c[0]) + n[1] * (p.y - c[1])) / n[2];
    at[k] = [p.x, p.y, Math.abs(flat - z) <= 1.5 * L ? flat : z];
    todo.push(k);
  }
  if (at.some((p) => !p)) return null;
  const all = at as V3[];
  const near = all.map((p) => Math.abs(dot3(sub3(p, c), n)) <= OFF_SHEET * L);
  if (near.filter(Boolean).length * 2 <= ids.length) return null;
  // (a ring with two atoms or more out of the plane, and not flat itself, is a chair, a boat or a cage)
  const out = (id: number) => { const i = index.get(id); return i !== undefined && !near[i] && doc.atoms.get(id)!.depth !== undefined; };
  for (const id of ids) if (out(id)) for (const bid of doc.adj.get(id) ?? []) for (const r of ringsThroughBond(doc, bid, 8)) {
    if (r.filter(out).length < 2 || !r.every((k) => index.has(k))) continue;
    const ps = r.map((k) => all[index.get(k)!]), m = facingNormal(ps);
    if (!m || offPlane(ps, m) > 0.1 * L) return null;
  }
  const possible = possibleStereocentres(doc, ids);
  // (all its bonds, or, one of them pulled off the sheet, the rest at a drawing's 120°: a 3-D shape's
  // sp³ angles are near 109.5°)
  const drawnFlat = (i: number) => {
    const got = nbrs[i].filter((k) => near[k]);
    if (got.length === nbrs[i].length) return got.length >= 3;
    if (got.length < 2 || got.length < nbrs[i].length - 1) return false;
    const [p, q] = got.map((k) => sub3(all[k], all[i]));
    return dot3(p, q) < -0.44 * Math.hypot(...p) * Math.hypot(...q);
  };
  // (not a wavy bond that a chair or boat put on it, which says no face)
  const inPlane = ids.some((id, i) => possible.has(id) && near[i] && drawnFlat(i)
    && (doc.atoms.get(id)!.hDot || (doc.adj.get(id) ?? []).some((bid) => { const b = doc.bonds.get(bid)!; return stereoAnchor(doc, b) === id && !wavyFromShape(b); })));
  return inPlane ? { at: all, n, c, near } : null;
}

/** A foreshortened sheet opened out on its showing face, which its wedges describe. */
interface OpenSheet {
  at: Vec[];
  /** Atoms whose wedges can't be read: seen from its edge the sheet shows no face, or a bond of theirs leaves it. */
  unread: Set<number>;
  /** Double bonds whose sides can't be told. */
  either: Set<number>;
}

function openSheet(doc: Doc, ids: number[], xy?: Vec[]): OpenSheet | null {
  const s = sheetOf(doc, ids, xy);
  if (!s || s.n[2] >= 0.35) return null;
  const { n, c, near } = s;
  const r = Math.hypot(n[0], n[1]);
  const u: V3 = [n[1] / r, -n[0] / r, 0];
  const v = cross(n, u);
  const at = s.at.map((p) => { const d = sub3(p, c); return { x: c[0] + dot3(d, u), y: c[1] + dot3(d, v) }; });
  const flat = s.at.filter((_, i) => near[i]);
  // (turned edge-on by an older version, or by another program: the drawing doesn't say which face it is)
  const unread = new Set<number>(n[2] < faceTold(sheetWidth(flat)) ? ids : []);
  const either = new Set<number>();
  if (near.includes(false)) {
    const L = doc.style.bondLength || 14.4;
    const index = new Map(ids.map((id, i) => [id, i]));
    const nbrs = (i: number) => doc.neighbors(ids[i]).map((a) => index.get(a.id)).filter((k): k is number => k !== undefined);
    const done = new Set<number>();
    ids.forEach((id, i) => {
      if (!near[i]) { unread.add(id); return; }
      for (const k of nbrs(i)) {
        if (near[k]) continue;
        unread.add(id);
        if (done.has(k)) continue;
        // a group off the sheet is drawn away from the sheet atom's other bonds, clear of them
        const part = [k];
        done.add(k);
        for (const p of part) for (const q of nbrs(p)) if (!near[q] && !done.has(q)) { done.add(q); part.push(q); }
        let dx = 0, dy = 0;
        for (const q of nbrs(i)) if (near[q]) { const l = Math.hypot(at[q].x - at[i].x, at[q].y - at[i].y) || 1; dx -= (at[q].x - at[i].x) / l; dy -= (at[q].y - at[i].y) / l; }
        const l = Math.hypot(dx, dy);
        [dx, dy] = l > 0.05 ? [dx / l, dy / l] : [1, 0];
        const mx = at[i].x + L * dx - at[k].x, my = at[i].y + L * dy - at[k].y;
        for (const p of part) at[p] = { x: at[p].x + mx, y: at[p].y + my };
      }
    });
    for (const id of unread) for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (b.order !== 2 || !index.has(b.a1) || !index.has(b.a2)) continue;
      // (told by a neighbour in the sheet on each end)
      const told = (e: number, o: number) => near[index.get(e)!] && nbrs(index.get(e)!).some((k) => ids[k] !== o && near[k]);
      if (near.includes(false) && !(told(b.a1, b.a2) && told(b.a2, b.a1))) either.add(bid);
    }
  }
  return { at, unread, either };
}

/** Where a foreshortened flat sheet's atoms are, opened out on its showing face, whose wedges
 * still describe it. A puckered structure or a genuinely collinear drawing has no such view. */
export function sheetView(doc: Doc, ids: number[], xy?: Vec[]): Vec[] | null {
  return openSheet(doc, ids, xy)?.at ?? null;
}

/**
 * The unit normal (toward the reader) of a stereocentre drawn flat, its bonds in or near one plane, in
 * a drawing with depths; null for one with a 3-D shape's angles, or whose bonds' depths aren't all
 * known, and for a carbon with a double bond, which is flat in space (its wedge shows a biaryl's or allene's axis). `hand`: the handedness its depths alone would give (drawnHand's sign), 0 when truly flat: a
 * group carried as a flat piece on a chair has its first bond a little off its plane, which says
 * nothing about its configuration. `without`: a neighbor left out, a hydrogen to be hidden.
 */
export function flatCentre(doc: Doc, id: number, without?: number): { n: V3; hand: number } | null {
  const o = doc.atoms.get(id)!, nbrs = doc.neighbors(id).filter((a) => a.id !== without).sort((a, b) => a.id - b.id);
  if (nbrs.length < 3 || nbrs.length > 4 || o.depth === undefined || nbrs.some((a) => a.depth === undefined)) return null;
  if (o.z === 6 && (doc.adj.get(id) ?? []).some((bid) => [1.5, 2].includes(doc.bonds.get(bid)!.order))) return null;
  const v = nbrs.map((a): V3 => { const d: V3 = [a.x - o.x, a.y - o.y, a.depth! - o.depth!], l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; });
  let n: V3 | null = null, area = 0.1, off = 0;
  for (let i = 0; i < v.length; i++) {
    const [p, q, r] = v.filter((_, k) => k !== i || v.length === 3);
    const w = cross(sub3(q, p), sub3(r, p)), l = Math.hypot(...w);
    // (how far the centre is from the plane through the ends of three bonds: a third of a bond in a tetrahedron)
    if (l > 0.1) off = Math.max(off, Math.abs(dot3(p, w)) / l);
    if (l > area) { area = l; const s = w[2] < 0 ? -1 : 1; n = [(s * w[0]) / l, (s * w[1]) / l, (s * w[2]) / l]; }
  }
  if (!n || off > 0.22) return null;
  return { n, hand: off < 0.05 ? 0 : Math.sign(v.length === 3 ? det3(v[0], v[1], v[2]) : det3(sub3(v[1], v[0]), sub3(v[2], v[0]), sub3(v[3], v[0]))) };
}

/**
 * What the chemistry engine is shown for rings drawn as chairs or boats, which show their
 * stereo by their shape, not by wedges: each such ring as it would be drawn flat, with wedges on
 * the faces its shape shows (positions and bonds to use in place of the drawing's; the drawing
 * itself is not touched). Null when there are none. A substituent that is itself a shaped ring
 * keeps its drawing.
 */
export function flatStandIn(doc: Doc, atoms: Set<number>): RingLayout | null {
  const rings = haworthFaces(doc, atoms), sugars = rings.length ? haworthWedges(doc, atoms, rings) : null;
  // (with a Haworth ring, the rest is read from a copy that has its wedges)
  let out = sugars ? joined(sugars, standInPass(laidOut(doc, atoms, sugars), atoms, new Map(), rings.map((h) => h.ring))) : standInPass(doc, atoms, new Map());
  // a centre drawn flat on a chair's or a cage's side chain and seen nearly from its edge: its wedge
  // can't be read there, so it is not known (openSheet does this for whole sheets)
  for (const id of atoms) {
    if (doc.atoms.get(id)?.depth === undefined || out?.opened?.has(id)) continue;
    const wedges = (doc.adj.get(id) ?? []).filter((bid) => { const b = doc.bonds.get(bid)!, s = stereoSense(b); return (s === 'up' || s === 'down') && stereoAnchor(doc, b) === id; });
    if (!wedges.length) continue;
    const flat = flatCentre(doc, id);
    if (!flat || flat.n[2] >= 0.2) continue;
    out ??= { moves: new Map(), bonds: new Map() };
    (out.unread ??= new Set()).add(id);
    for (const bid of wedges) { const b = doc.bonds.get(bid)!; out.bonds.set(bid, { display: 'solid', a1: b.a1, a2: b.a2 }); }
  }
  return out;
}

/**
 * Whether a stereocentre of a drawing turned in 3-D is read only by its drawn hydrogen `h`: without it, its other bonds lie
 * in one plane seen nearly from its edge, where its wedge says nothing (flatStandIn).
 */
export function readByHydrogen(doc: Doc, c: number, h: number): boolean {
  if (doc.atoms.get(c)?.depth === undefined || !(doc.adj.get(c) ?? []).some((bid) => wedgeFrom(doc, doc.bonds.get(bid)!, c) !== 0)) return false;
  const edgeOn = (without?: number) => { const f = flatCentre(doc, c, without); return !!f && f.n[2] < 0.2; };
  return edgeOn(h) && !edgeOn();
}

/**
 * Whether a stereocentre with a wedge or hashed wedge would say something else, or nothing, without its drawn hydrogen `h`:
 * the hydrogen's bond has the only wedge, the centre is seen nearly edge-on without it (readByHydrogen), or the wedges
 * mean the mirror image with four bonds drawn (IUPAC 2006 recommendations, Graphical representation of stereochemical
 * configuration, Pure Appl. Chem. 78, 1897).
 */
export function needsHydrogen(doc: Doc, c: number, h: number): boolean {
  const at = doc.atoms.get(c)!, bonds = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
  const other = (b: Bond) => (b.a1 === c ? b.a2 : b.a1), rest = bonds.filter((b) => other(b) !== h), own = bonds.find((b) => other(b) === h);
  if (!own || !bonds.some((b) => wedgeFrom(doc, b, c) !== 0) || centreRank(doc, c) < 2) return false;
  // (a P-H phosphine, the end of an allene: the hydrogen is one of the three groups)
  if (rest.length < 3 || !rest.some((b) => wedgeFrom(doc, b, c) !== 0) || readByHydrogen(doc, c, h)) return true;
  if (rest.length > 3) return false;
  const [p, q, r, s] = [...rest, own].map((b): V3 => {
    const o = doc.atoms.get(other(b))!, dx = o.x - at.x, dy = o.y - at.y, l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l, wedgeFrom(doc, b, c)];
  });
  // (one group up and another down among the three, or opposite the hydrogen, is read one way or the other, or not at all,
  // by the bonds there are)
  const ways = [p, q, r].map((v) => v[2]), round = [p, q, r, s].sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
  if (ways.includes(1) && ways.includes(-1) || round[(round.indexOf(s) + 2) % 4][2] * s[2] < 0) return true;
  // (the three say it alone only where each three of the four bonds say the same, or nothing, seen from the centre)
  const said = [det3(p, q, r), -det3(p, q, s), det3(p, r, s), -det3(q, r, s)];
  return Math.abs(said[0]) < 0.05 || said.some((d) => d * Math.sign(said[0]) < -0.05);
}

/** Whether a drawn hydrogen is a D, a T or one with a mass number. */
const heavyH = (doc: Doc, id: number): boolean => { const a = doc.atoms.get(id)!; return !!a.isotope || a.label === 'D' || a.label === 'T'; };
/** Whether an atom has a hydrogen of no said mass, drawn or left out of the drawing. */
const hasPlainH = (doc: Doc, c: number): boolean => { const a = doc.atoms.get(c)!; return doc.neighbors(c).some((n) => plainH(doc, n.id)) || (!a.label && hasImplicitH(a.z) && implicitHydrogens(a.z, doc.valenceSum(c), a.charge) > 0); };

/**
 * The hydrogens drawn on stereocentres among `atoms`, and not among them, that those centres are read by (needsHydrogen):
 * taken out alone, the atoms would lose the configuration, or show the mirror image, without a word. None where another
 * of the centre's groups isn't among them, or its bond is in `leftOut`.
 */
export function hydrogensReadBy(doc: Doc, atoms: ReadonlySet<number>, leftOut?: ReadonlySet<number>): number[] {
  const out = new Set<number>();
  for (const c of atoms) {
    const adj = doc.adj.get(c) ?? [];
    let hs: number[] | null = [];
    for (const bid of adj) {
      const b = doc.bonds.get(bid)!, o = b.a1 === c ? b.a2 : b.a1;
      if (outsideValence(b)) continue;
      if (atoms.has(o)) { if (leftOut?.has(bid)) { hs = null; break; } continue; }
      const a = doc.atoms.get(o)!;
      if (a.multi || !(a.z === 1 && !a.label || ['H', 'D', 'T'].includes(a.label ?? ''))) { hs = null; break; }
      hs.push(o);
    }
    if (!hs?.length) continue;
    // (an H and a D are two of its groups: with neither copied, both say what it is)
    // (and so are a D and the H beside it, drawn or not, with only the D left out: it would be read as a second H)
    const needed = hs.length === 1 && !(heavyH(doc, hs[0]) && hasPlainH(doc, c)) ? needsHydrogen(doc, c, hs[0]) : centreRank(doc, c) === 2 && adj.some((bid) => wedgeFrom(doc, doc.bonds.get(bid)!, c) !== 0);
    // (one between two centers that both read it, a bridging hydride, once)
    if (needed) for (const h of hs) out.add(h);
  }
  return [...out];
}

/** A copy of the structures these atoms are in, their ids kept. */
export function structuresCopy(doc: Doc, atoms: Iterable<number>): Doc {
  const copy = new Doc();
  copy.style = { ...doc.style };
  const keep = new Set<number>();
  for (const id of atoms) if (doc.atoms.has(id) && !keep.has(id)) for (const x of doc.fragmentOf(id)) keep.add(x);
  copy.bulk(() => {
    for (const id of keep) { const a = doc.atoms.get(id)!; copy.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of doc.bonds.values()) if (keep.has(b.a1) && keep.has(b.a2)) copy.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
  });
  return copy;
}

/** A copy of the structures these atoms are in, with a layout applied. */
function laidOut(doc: Doc, atoms: Set<number>, lay: RingLayout): Doc {
  const copy = structuresCopy(doc, atoms);
  copy.bulk(() => applyLayout(copy, lay));
  return copy;
}

/** A layout with what a later pass found put on it. */
function joined(out: RingLayout, more: RingLayout | null): RingLayout {
  if (!more) return out;
  for (const [k, v] of more.moves) out.moves.set(k, v);
  for (const [k, v] of more.bonds) out.bonds.set(k, v);
  if (more.dots) out.dots = new Map([...(out.dots ?? []), ...more.dots]);
  if (more.unread) out.unread = new Set([...(out.unread ?? []), ...more.unread]);
  if (more.opened) out.opened = new Set([...(out.opened ?? []), ...more.opened]);
  return out;
}

/**
 * Haworth projections as the engine is shown them (haworthFaces): every atom where it is drawn, the
 * heavy edge plain, and each stereocentre given a wedge or hash that says there what its group's
 * side of the ring says. `whole`: read beside every neighbor drawn; otherwise beside those among
 * `atoms` only, as a copy without the drawn hydrogens is.
 */
function haworthWedges(doc: Doc, atoms: Set<number>, rings: readonly HaworthFaces[], whole = false): RingLayout {
  const out: RingLayout = { moves: new Map(), bonds: new Map() };
  for (const h of rings) for (const id of h.edge) { const b = doc.bonds.get(id)!; out.bonds.set(id, { display: 'solid', a1: b.a1, a2: b.a2 }); }
  const real = new Set<number>(), looked = new Set<number>();
  for (const h of rings) {
    if (looked.has(h.ring[0])) continue;
    const all = doc.fragmentOf(h.ring[0]);
    for (const x of all) looked.add(x);
    for (const x of possibleStereocentres(doc, all)) real.add(x);
  }
  const edge = new Set(rings.flatMap((h) => [...h.edge]));
  const choices: { c: number; opts: { bond: Bond; to: number; sign: number }[] }[] = [];
  for (const h of rings) for (const [c, ways] of h.centres) {
    if (!real.has(c)) continue;
    // (a wedge of a group's own that starts at its first atom describes that atom, not this one)
    const other = (x: Bond) => (x.a1 === c ? x.a2 : x.a1);
    const nbrs = [...ways.keys()].map((bid) => doc.bonds.get(bid)!).filter((x) => whole || atoms.has(other(x)));
    if (!centreBonds(nbrs)) continue;
    const want = Math.sign(handed(nbrs.map((x) => ways.get(x.id)!)));
    if (!want) continue;
    const here = doc.atoms.get(c)!;
    const flat = nbrs.map((x) => pageWay(here, doc.atoms.get(other(x))!));
    const opts: { bond: Bond; to: number; sign: number; size: number; between: boolean }[] = [];
    nbrs.forEach((x, k) => {
      if (x.order !== 1 || (x.display !== 'solid' && !edge.has(x.id)) || !atoms.has(other(x))) return;
      const seen = handed(flat.map((v, j) => [v[0], v[1], j === k ? 1 : 0]));
      if (Math.abs(seen) >= 0.05) opts.push({ bond: x, to: other(x), sign: Math.sign(seen) === want ? 1 : -1, size: Math.abs(seen), between: flat.length === 3 && inBetween(flat, k) });
    });
    // (the middle one of three bonds on one side of the atom last: programs differ on what a wedge there says, IUPAC 2006 ST-1.1.10)
    opts.sort((p, q) => Number(p.between) - Number(q.between) || clearest(p, q));
    if (opts.length) choices.push({ c, opts });
  }
  for (const [bid, w] of placeWedges(choices)) out.bonds.set(bid, w);
  return out;
}

/**
 * A copy of a structure with Haworth rings to turn in 3-D: the heavy edges plain, each stereocentre with a wedge, and
 * (`solid`) every atom as near the reader as the projection puts it. `hs`: where the ring's undrawn hydrogens are, across from
 * the groups. Null where it has no Haworth ring.
 */
export function haworthToTurn(doc: Doc, ids: readonly number[], solid: boolean): { doc: Doc; edge: Set<number>; hs: Map<number, V3> } | null {
  const atoms = new Set(ids), rings = haworthFaces(doc, atoms);
  if (!rings.length) return null;
  const copy = laidOut(doc, atoms, haworthWedges(doc, atoms, rings, true));
  if (solid) copy.bulk(() => {
    for (const [id, depth] of haworthDepths(doc, rings, atoms)) copy.updateAtom(id, { depth });
    for (const h of rings) for (const c of h.centres.keys()) standOff(copy, h.ring, c);
    depthsAsRead(doc, copy, atoms, new Set(rings.flatMap((h) => h.ring)));
  });
  const hs = new Map<number, V3>(), L = doc.style.bondLength || 14.4;
  for (const h of rings) for (const c of h.centres.keys()) {
    const a = copy.atoms.get(c)!, way = h.free.get(c)![0];
    if (way) hs.set(c, [a.x + way.x * L, a.y + way.y * L, a.depth ?? 0]);
  }
  return { doc: copy, edge: new Set(rings.flatMap((h) => [...h.edge])), hs };
}

/**
 * Beside a Haworth ring, a chair or cage with depths, a group of it drawn without one (a hydrogen added since): in `copy`,
 * each such group is put toward or away from the reader, as its centre is read in `doc`.
 */
function depthsAsRead(doc: Doc, copy: Doc, atoms: Set<number>, sugar: ReadonlySet<number>): void {
  const loose = [...atoms].filter((c) => !sugar.has(c) && doc.atoms.get(c)?.depth !== undefined && doc.neighbors(c).some((n) => n.depth === undefined && atoms.has(n.id) && !sugar.has(n.id)));
  const stand = loose.length ? flatStandIn(doc, atoms) : null;
  if (!stand) return;
  const flat = laidOut(doc, atoms, stand), L = doc.style.bondLength || 14.4;
  for (const c of loose) {
    const b = (flat.adj.get(c) ?? []).map((bid) => flat.bonds.get(bid)!).find((x) => wedgeFrom(flat, x, c) !== 0);
    const want = b ? drawnHand(flat, c, b.id, wedgeFrom(flat, b, c) > 0) : 0, own = copy.atoms.get(c)!.depth ?? 0;
    const free = doc.neighbors(c).filter((n) => n.depth === undefined && doc.degree(n.id) === 1);
    if (!want || free.length !== 1) continue;
    // (one atom, in the copy a turn starts from: no bracket is around it alone)
    const fits = (at: { x?: number; y?: number; depth: number }) => { copy.updateAtom(free[0].id, at); return depthHand(copy, c) === want && !flatCentre(copy, c); };
    if ([0.3, -0.3, 0.6, -0.6, 0.9, -0.9].some((by) => fits({ depth: own + by * L }))) continue;
    // (drawn on the wrong side of its three others: opposite them, where a tetrahedron's fourth bond is)
    const o = copy.atoms.get(c)!, sum = doc.neighbors(c).filter((n) => n.id !== free[0].id).map((n) => copy.atoms.get(n.id)!).reduce<V3>((v, n) => {
      const d = sub3([n.x, n.y, n.depth ?? 0], [o.x, o.y, own]), l = Math.hypot(...d) || 1;
      return [v[0] - d[0] / l, v[1] - d[1] / l, v[2] - d[2] / l];
    }, [0, 0, 0]), len = Math.hypot(...sum) || 1;
    const across = { x: o.x + (sum[0] / len) * L, y: o.y + (sum[1] / len) * L, depth: own + (sum[2] / len) * L };
    if (!fits(across)) fits({ x: free[0].x, y: free[0].y, depth: own });
  }
}

/**
 * A Haworth ring atom whose one group leans so far out that its bonds lie nearly in a plane (a furanose's C4 CH₂OH):
 * the group is moved toward or away from the reader until they stand apart as a stereocentre's do, its side of the ring kept.
 */
function standOff(doc: Doc, ring: readonly number[], c: number): void {
  const first = doc.neighbors(c).filter((a) => !ring.includes(a.id)), hand = depthHand(doc, c), L = doc.style.bondLength || 14.4;
  if (first.length !== 1 || !hand || !flatCentre(doc, c)) return;
  const group = [first[0].id];
  for (const id of group) for (const a of doc.neighbors(id)) if (a.id !== c && !group.includes(a.id)) group.push(a.id);
  // (a group that comes back to the ring, an acetal's: its first atom only)
  if (group.some((id) => ring.includes(id))) group.length = 1;
  const was = group.map((id) => doc.atoms.get(id)!.depth ?? 0);
  for (const by of [0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
    group.forEach((id, k) => doc.updateAtom(id, { depth: was[k] + by * L }));
    if (depthHand(doc, c) === hand && !flatCentre(doc, c)) return;
  }
  group.forEach((id, k) => doc.updateAtom(id, { depth: was[k] }));
}

/** Handedness and clearness of three or four neighbors' directions, by the measure drawnHand takes. */
function handed(v: number[][]): number {
  const [p, q, r, s] = v as V3[];
  return v.length === 3 ? det3(p, q, r) : v.length === 4 ? det3(sub3(q, p), sub3(r, p), sub3(s, p)) : 0;
}

/** Whether three bonds are all on one side of their atom, the `k`th between the other two. */
function inBetween(v: number[][], k: number): boolean {
  const [p, q] = v.filter((_, j) => j !== k), m = v[k], x = (a: number[], b: number[]) => a[0] * b[1] - a[1] * b[0];
  return x(p, m) * x(m, q) > 0 && x(p, m) * x(p, q) > 0;
}

/**
 * One pass of `flatStandIn`. `asDrawn` holds, by ring (its atoms sorted), the faces of a ring that an
 * earlier pass's redrawing moves, read where it is drawn and kept by the page's faces; null where
 * it wasn't read as a chair or boat there. `read`: rings read already (Haworth projections). `own`: set for a pass on a copy made for
 * it, with the rings round each bond, which stay as they are; the later passes redraw the same copy.
 */
function standInPass(doc: Doc, atoms: Set<number>, asDrawn: Map<string, Map<number, Face> | null>, read: readonly number[][] = [], own?: Map<number, number[][]>): RingLayout | null {
  const round = own ?? new Map<number, number[][]>();
  // (which way round the ring's atoms go on the page: a face read for one order of the ring is
  // the other face for the other order)
  const pageTurn = (vr: ViewRing) => Math.sign(normalOf(vr.ring.map((id): V3 => { const a = doc.atoms.get(id)!; return [a.x, a.y, 0]; }))[2]) || 1;
  // a ring drawn as a chair or boat, read where it is drawn: its view ring and its groups' faces
  // (null where it isn't one; 'kept' where it is fused or bridged)
  // (`faces` false where they are known already: only the view ring is wanted)
  const readRing = (r: number[], faces = true): { vr: ViewRing; faces: Map<number, Face> } | 'kept' | null => {
    // (quick looks first, at the ring's own atoms and bonds: almost every ring is drawn flat,
    // and finding a ring's substituents walks the rest of its structure)
    if (!ringBonds(doc, r).every((x) => doc.bonds.get(x)!.order === 1) || nearlyHexagon(doc, r)) return null;
    const rough = fitView(doc, { ring: r, subs: [] });
    if (rough.view === 'flat' || rough.misfit >= FITS) return null;
    const got = viewRingOf(doc, r, { allowVariableAttachment: true });
    if (!('ring' in got)) return 'kept';
    const fit = fitView(doc, got.ring);
    if (fit.view === 'flat' || fit.misfit >= FITS) return null;
    return { vr: got.ring, faces: faces ? facesOf(doc, got.ring, fit) : new Map() };
  };
  let out: RingLayout | null = null;
  // (atoms of the rings redrawn flat)
  const flat = new Set<number>();
  // Read each sheet together, including any centres on opposite sides of a double bond
  // and rings whose branches cannot be turned independently.
  const visited = new Set<number>();
  for (const id of atoms) {
    if (visited.has(id) || doc.atoms.get(id)?.depth === undefined) continue;
    const ids = [...doc.fragmentOf(id)].filter((k) => atoms.has(k));
    for (const k of ids) visited.add(k);
    if (!mayHaveStereo(doc, ids) && !ids.some((k) => doc.atoms.get(k)?.hDot)) continue;
    const open = openSheet(doc, ids);
    if (!open) continue;
    out ??= { moves: new Map(), bonds: new Map() };
    out.opened ??= new Set();
    for (const [i, k] of ids.entries()) { flat.add(k); out.opened.add(k); out.moves.set(k, open.at[i]); }
    // a wedge that can't be read is shown plain: not known, rather than perhaps the wrong way round
    for (const k of open.unread) {
      (out.unread ??= new Set()).add(k);
      for (const bid of doc.adj.get(k) ?? []) {
        const b = doc.bonds.get(bid)!, sense = stereoSense(b);
        if ((sense === 'up' || sense === 'down') && stereoAnchor(doc, b) === k) out.bonds.set(bid, { display: 'solid', a1: b.a1, a2: b.a2 });
      }
    }
    for (const bid of open.either) { const b = doc.bonds.get(bid)!; out.bonds.set(bid, { display: 'wavy', a1: b.a1, a2: b.a2 }); }
  }
  // (most structures have no ring drawn other than as a regular hexagon: found at once, without
  // looking for rings, which takes long in a large lattice)
  if (flat.size === atoms.size || onHexGrid(doc, atoms)) return out;
  // a second shaped ring that the first one's redrawing moves (two chairs in one structure)
  let later = false;
  // shaped rings that can't be redrawn flat (fused or bridged, as a decalin drawn as two chairs)
  const kept: number[][] = [];
  const done = new Set(read.map((r) => [...r].sort((x, y) => x - y).join(',')));
  const looked = new Set<number>();
  for (const id of atoms) {
    if (flat.has(id)) continue;
    const a = doc.atoms.get(id);
    // (a ring atom with a stereocentre on it has three or four bonds)
    if (!a || a.multi || doc.degree(id) < 3) continue;
    for (const bid of doc.adj.get(id) ?? []) {
      // (a chair or boat is a ring of single bonds; each bond is looked round once)
      if (looked.has(bid) || doc.bonds.get(bid)!.order !== 1 || outsideValence(doc.bonds.get(bid)!)) continue;
      looked.add(bid);
      // (not a ring closed by a hydrogen, dative or ionic bond)
      let rings = round.get(bid);
      if (!rings) round.set(bid, rings = ringsThroughBond(doc, bid, 6, (e) => !outsideValence(e)).filter((r) => r.length === 6));
      for (const r of rings) {
        const key = [...r].sort((x, y) => x - y).join(',');
        if (done.has(key)) continue;
        done.add(key);
        if (out && r.some((x) => out!.moves.has(x))) {
          later = true;
          // (a ring the first rings' redrawing moves, as a sugar further along a chain of chairs, is
          // read below from a copy with those rings flat, where it is turned with its branch; a chair
          // turned on the page can read as its mirror image (fitView), so its faces are read here,
          // where it is drawn, and kept by the page's faces: otherwise which configuration it showed
          // would hang on the ring the reading started from)
          if (!asDrawn.has(key)) {
            const g = readRing(r);
            const t = g && g !== 'kept' ? pageTurn(g.vr) : 0;
            asDrawn.set(key, g && g !== 'kept' ? new Map([...g.faces].map(([k, f]) => [k, (f * t) as Face])) : null);
          }
          continue;
        }
        const drawnFaces = asDrawn.get(key);
        const g = readRing(r, !drawnFaces);
        if (!g) continue;
        if (g === 'kept') { kept.push(r); continue; }
        const vr = g.vr;
        const faces = drawnFaces ? new Map([...drawnFaces].map(([k, f]) => [k, (f * pageTurn(vr)) as Face])) : g.faces;
        if (![...faces.values()].some((f) => f !== 0)) continue;
        const ats = vr.ring.map((x) => doc.atoms.get(x)!);
        const centre = { x: ats.reduce((t, p) => t + p.x, 0) / 6, y: ats.reduce((t, p) => t + p.y, 0) / 6 };
        const lay = layoutRing(doc, vr, 'flat', nearestPlaces(doc, vr, 'flat'), faces, doc.style.bondLength * (ats[0].s ?? 1), centre);
        if (!lay) continue;
        out ??= { moves: new Map(), bonds: new Map() };
        for (const x of vr.ring) flat.add(x);
        for (const [k, v] of lay.moves) if (!out.moves.has(k)) out.moves.set(k, v);
        for (const [k, v] of lay.bonds) out.bonds.set(k, v);
        if (lay.dots) out.dots = new Map([...(out.dots ?? []), ...lay.dots]);
      }
    }
  }
  // rings of any size drawn in perspective, puckered in their atoms' depths (a cage or fused rings
  // from a template: camphor, cis-bicyclo[3.3.0]octane, cis-perhydroazulene), show their atoms'
  // configuration by depth too, as a fused chair does (coordinators #795, from #393)
  kept.push(...puckeredRings(doc, atoms, out, flat));
  if (kept.length) {
    const wedges = depthWedges(doc, kept, out, flat);
    if (wedges.size) {
      out ??= { moves: new Map(), bonds: new Map() };
      for (const [k, v] of wedges) if (!out.bonds.has(k)) out.bonds.set(k, v);
    }
  }
  if (out && later) {
    // the rings left: read from a copy with the first rings flat already (each pass flattens at
    // least one ring, so this ends)
    const first = out;
    if (own) doc.bulk(() => applyLayout(doc, first));
    out = joined(first, standInPass(own ? doc : laidOut(doc, atoms, first), atoms, asDrawn, read, round));
  }
  return out;
}

/**
 * Rings (up to eight atoms, single bonds) among these atoms whose atoms all have a depth and
 * don't lie in one plane: drawn in perspective from a 3-D shape (a template's). A flat ring turned
 * as a sheet has depths too, but in one plane, and shows no configuration by them; a structure
 * turned in 3-D (its atoms carry an xyz as well) has the depths of a conformer built for the turn,
 * whose configuration is the builder's guess wherever the drawing gave none, so it is left out (the
 * turn wedges the centres the drawing did show). Rings the stand-in `lay` redraws flat are left out.
 * Fused or bridged rings only, sharing a bond or more with another ring: a single ring is drawn as
 * a chair or boat for its stereo, read by the caller.
 */
function puckeredRings(doc: Doc, atoms: Set<number>, lay: RingLayout | null, flat: Set<number>): number[][] {
  const out: number[][] = [];
  // every ring met (puckered or not), by atom, to tell fused and bridged rings
  const byAtom = new Map<number, number[][]>();
  const done = new Set<string>();
  const looked = new Set<number>();
  // (an atom of a ring the stand-in redraws flat is left out; one it only moves, as a branch on
  // that ring, is read where it moves to, its depth kept relative to the branch's first atom, so a
  // fused bicyclic bonded to a flattened chair keeps its ring-fusion centres; #1136 outside review)
  const at = (id: number) => { const p = lay?.moves.get(id); return p ? { ...p, depth: p.depth ?? 0 } : doc.atoms.get(id)!; };
  const usable = (id: number) => { const a = doc.atoms.get(id)!; return a.depth !== undefined && !a.xyz && !flat.has(id); };
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (!a || a.multi || !usable(id) || doc.degree(id) < 3) continue;
    const L = doc.style.bondLength * (a.s ?? 1);
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (looked.has(bid) || b.order !== 1 || outsideValence(b)) continue;
      looked.add(bid);
      for (const r of ringsThroughBond(doc, bid, 8, (e) => !outsideValence(e))) {
        const key = [...r].sort((x, y) => x - y).join(',');
        if (done.has(key)) continue;
        done.add(key);
        for (const x of r) { const l = byAtom.get(x); if (l) l.push(r); else byAtom.set(x, [r]); }
        if (!r.every(usable)) continue;
        const pts = r.map(at);
        if ( !ringBonds(doc, r).every((x) => doc.bonds.get(x)!.order === 1)) continue;
        // (the plane that fits the ring best, by Newell's method, and how far its atoms stand off it)
        const n = [0, 0, 0];
        const c = [0, 0, 0];
        pts.forEach((p, k) => {
          const q = pts[(k + 1) % pts.length];
          n[0] += (p.y - q.y) * (p.depth! + q.depth!);
          n[1] += (p.depth! - q.depth!) * (p.x + q.x);
          n[2] += (p.x - q.x) * (p.y + q.y);
          c[0] += p.x / pts.length; c[1] += p.y / pts.length; c[2] += p.depth! / pts.length;
        });
        const nl = Math.hypot(n[0], n[1], n[2]);
        if (!nl) continue;
        const off = Math.max(...pts.map((p) => Math.abs(((p.x - c[0]) * n[0] + (p.y - c[1]) * n[1] + (p.depth! - c[2]) * n[2]) / nl)));
        // (0.12: a bicyclo[3.2.0]heptane's rings stand 0.14 to 0.15 off, by the bond length its style or
        // its drawn bonds give; Chem4Word files know only the second, and lost its configuration)
        if (off > 0.12 * L) out.push(r);
      }
    }
  }
  // (another ring met at two or more of its atoms)
  return out.filter((r) => {
    const seen = new Map<number[], number>();
    for (const x of r) for (const o of byAtom.get(x) ?? []) if (o !== r) { const k = (seen.get(o) ?? 0) + 1; if (k >= 2) return true; seen.set(o, k); }
    return false;
  });
}

/**
 * Whether these atoms could hold a ring in perspective (shapedRingIn) once they are read from a file: they have a ring
 * and aren't on the grid of flat hexagons. In a cage, which of its rings shapedRingIn meets goes by the order of the bonds, which a file read again
 * has otherwise than the drawing saved: this doesn't.
 */
export function mayHaveShapedRing(doc: Doc, atoms: Set<number>): boolean {
  if (atoms.size < 6) return false;
  return hasValenceRing(doc, atoms) && !onHexGrid(doc, atoms);
}

/** A ring among these atoms, part by part as joined by ordinary bonds: a water held by a hydrogen bond, or a counter-ion, doesn't hide it. */
function hasValenceRing(doc: Doc, atoms: Set<number>): boolean {
  const seen = new Set<number>();
  for (const start of atoms) {
    if (seen.has(start)) continue;
    const stack = [start];
    let n = 0, ends = 0;
    seen.add(start);
    while (stack.length) {
      const id = stack.pop()!;
      n++;
      for (const bid of doc.adj.get(id) ?? []) {
        const bond = doc.bonds.get(bid)!;
        if (outsideValence(bond)) continue;
        ends++;
        const to = bond.a1 === id ? bond.a2 : bond.a1;
        if (!seen.has(to)) { seen.add(to); stack.push(to); }
      }
    }
    if (ends / 2 >= n) return true;
  }
  return false;
}

/**
 * Is a six-membered ring of these atoms drawn as a chair or boat (not a regular hexagon)? Clean
 * Up, which draws every ring flat, then leaves no depths behind.
 */
export function shapedRingIn(doc: Doc, atoms: Set<number>): boolean {
  if (onHexGrid(doc, atoms)) return false;
  const done = new Set<string>();
  for (const id of atoms) for (const bid of doc.adj.get(id) ?? []) {
    if (doc.bonds.get(bid)!.order !== 1 || outsideValence(doc.bonds.get(bid)!)) continue;
    for (const r of ringsThroughBond(doc, bid, 6, (e) => !outsideValence(e))) {
      const key = [...r].sort((x, y) => x - y).join(',');
      if (r.length !== 6 || done.has(key)) continue;
      done.add(key);
      if (!ringBonds(doc, r).every((x) => doc.bonds.get(x)!.order === 1) || nearlyHexagon(doc, r)) continue;
      const f = fitView(doc, { ring: r, subs: [] });
      if (f.view !== 'flat' && f.misfit < FITS) return true;
    }
  }
  return false;
}

/**
 * The atoms whose configuration a drawing in perspective shows by its shape and depth, as the
 * chemistry engine is shown them (flatStandIn's wedges): what Turn in 3-D keeps wedged as it
 * turns and what a plain Flip calls a mirror image. A drawing with depth that shows none (a
 * plain cyclohexane chair, or a flat drawing turned as a sheet) has none; camphor's or a fused
 * bicyclic's cage from a template shows its centres by its depths.
 */
export function depthCentres(doc: Doc, atoms: Set<number>): Set<number> {
  const out = new Set<number>();
  const st = flatStandIn(doc, atoms);
  if (st) for (const b of st.bonds.values()) if (b.display === 'wedge' || b.display === 'hashWedge') out.add(b.a1);
  return out;
}

/**
 * Whether these atoms have a fused or bridged ring drawn in perspective with a stereocentre nothing in
 * the drawing shows: no depths (another program left them out) and no wedge at it. A single ring is
 * read from its shape on the page; fused ones can't be, so a file with them is noted when it opens
 * (#321 on #1550).
 */
export function unreadShapedRing(doc: Doc, atoms: Set<number>): boolean {
  if (onHexGrid(doc, atoms)) return false;
  // The atoms that could be such a centre by their bonds alone: possibleStereocentres' centres have three
  // or four neighbours, or two and a label (CHD). Only the rings through one are looked for, as going
  // through every ring made a large file open a quarter slower (npm run bench, open CDXML).
  const bondsOf = (id: number) => (doc.adj.get(id) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)!));
  const other = (bid: number, id: number) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; };
  const maybe = [...atoms].filter((id) => {
    const a = doc.atoms.get(id)!;
    const n = a.multi ? 0 : bondsOf(id).filter((bid) => { const o = other(bid, id); return atoms.has(o) && !doc.atoms.get(o)!.multi; }).length;
    return (n === 3 || n === 4 || (n === 2 && !!a.label)) && !a.hDot && !(doc.adj.get(id) ?? []).some((bid) => stereoAnchor(doc, doc.bonds.get(bid)!) === id);
  });
  if (!maybe.length) return false;
  // (an atom of a six-membered ring is at most three bonds from any other)
  const near = new Set(maybe);
  let edge = maybe;
  for (let k = 0; k < 3; k++) {
    const next: number[] = [];
    for (const id of edge) for (const bid of bondsOf(id)) {
      const o = other(bid, id);
      if (atoms.has(o) && !near.has(o)) { near.add(o); next.push(o); }
    }
    edge = next;
  }
  const could = new Set(maybe);
  let centres: Set<number> | null = null;
  for (const r of perspectiveRings(doc, near)) {
    if (!r.some((id) => could.has(id)) || r.some((id) => doc.atoms.get(id)!.depth !== undefined)) continue;
    // (fused or bridged: a bond leaving the ring is in a small ring too)
    const own = new Set(ringBonds(doc, r));
    if (!r.some((id) => (doc.adj.get(id) ?? []).some((bid) => !own.has(bid) && !outsideValence(doc.bonds.get(bid)!) && ringsThroughBond(doc, bid, 8, (e) => !outsideValence(e)).length > 0))) continue;
    centres ??= possibleStereocentres(doc, atoms);
    if (r.some((id) => could.has(id) && centres!.has(id))) return true;
  }
  return false;
}

/** The six-membered rings of single bonds among these atoms drawn as a chair or boat. */
function perspectiveRings(doc: Doc, atoms: Set<number>): number[][] {
  const rings: number[][] = [];
  const done = new Set<string>(), looked = new Set<number>();
  for (const id of atoms) for (const bid of doc.adj.get(id) ?? []) {
    // (each bond once, not again from its other end)
    if (looked.has(bid)) continue;
    looked.add(bid);
    if (doc.bonds.get(bid)!.order !== 1 || outsideValence(doc.bonds.get(bid)!)) continue;
    for (const r of ringsThroughBond(doc, bid, 6, (e) => !outsideValence(e))) {
      const key = [...r].sort((x, y) => x - y).join(',');
      if (r.length !== 6 || done.has(key)) continue;
      done.add(key);
      if (!ringBonds(doc, r).every((x) => doc.bonds.get(x)!.order === 1) || nearlyHexagon(doc, r)) continue;
      const f = fitView(doc, { ring: r, subs: [] });
      if (f.view !== 'flat' && f.misfit < FITS) rings.push(r);
    }
  }
  return rings;
}

/**
 * Where the bonds to hydrogens not drawn yet go on the atoms of rings drawn as chairs or boats: each atom's free axial and
 * equatorial bonds (the equatorial first), as far as one reaches over the page and toward the reader. Put in the widest gap
 * instead, one could stand in the other group's place, and the ring would be read as the other configuration.
 */
export function freeShapeBonds(doc: Doc, atoms: Set<number>): Map<number, { way: Vec; z: number }[]> {
  const out = new Map<number, { way: Vec; z: number }[]>();
  for (const r of perspectiveRings(doc, atoms)) {
    const got = viewRingOf(doc, r, { allowVariableAttachment: true });
    if (!('ring' in got)) continue;
    const vr = got.ring, fit = fitView(doc, vr), shape = fit.view === 'flat' ? null : shapeOf(fit.shape ?? fit.view);
    if (!shape) continue;
    const n = normalOf(fit.pos.map((p) => shape.xyz[p])), c = Math.cos(fit.turn), s = Math.sin(fit.turn), back = fit.toShape;
    vr.ring.forEach((id, i) => {
      const stubs = shape.stubs[fit.pos[i]], here = vr.subs.filter((x) => x.at === id).map((x) => x.first);
      if (here.length > 1) return;
      const taken = stubsOn(doc, id, here, stubs, fit);
      out.set(id, stubs.filter((_, k) => !taken.includes(k)).sort((p, q) => Math.abs(dot3(p.xyz, n)) - Math.abs(dot3(q.xyz, n))).map(({ d, z }) => {
        // (a ring turned in 3-D: the shape's bond turned the way the ring is)
        const v: V3 = back ? [0, 1, 2].map((k) => back[k] * d.x + back[k + 3] * d.y + back[k + 6] * z) as V3 : [d.x * c - d.y * s, d.x * s + d.y * c, z];
        return { way: { x: v[0] * fit.scale, y: v[1] * fit.scale }, z: v[2] * fit.scale };
      }));
    });
  }
  return out;
}

/**
 * The handedness a wedge (`up`) or hash on bond `bid` gives atom `c` as drawn: +1 or −1 (its
 * neighbours' page directions in id order, the bond's end out of or into the page), 0 when the
 * drawing can't say.
 */
export function drawnHand(doc: Doc, c: number, bid: number, up: boolean): number {
  const here = doc.atoms.get(c);
  const nbrs = (doc.adj.get(c) ?? []).map((x) => doc.bonds.get(x)!).filter((x) => !outsideValence(x));
  if (!here || nbrs.length < 3 || nbrs.length > 4) return 0;
  const other = (x: Bond) => (x.a1 === c ? x.a2 : x.a1);
  nbrs.sort((u, w) => other(u) - other(w));
  const v = nbrs.map((x) => {
    const q = doc.atoms.get(other(x))!, dx = q.x - here.x, dy = q.y - here.y, l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l, x.id === bid ? (up ? 1 : -1) : 0];
  });
  const det = (u: number[], w: number[], e: number[]) => u[0] * (w[1] * e[2] - w[2] * e[1]) - u[1] * (w[0] * e[2] - w[2] * e[0]) + u[2] * (w[0] * e[1] - w[1] * e[0]);
  const minus = (u: number[], w: number[]) => u.map((t, k) => t - w[k]);
  const d = v.length === 3 ? det(v[0], v[1], v[2]) : det(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
  return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
}

/** The handedness an atom's own depth and its neighbours' give it, by the same measure as `drawnHand`; 0 when they can't say. */
export function depthHand(doc: Doc, c: number): number {
  const here = doc.atoms.get(c);
  const nbrs = (doc.adj.get(c) ?? []).map((x) => doc.bonds.get(x)!).filter((x) => !outsideValence(x)).map((x) => doc.atoms.get(x.a1 === c ? x.a2 : x.a1)!).sort((u, w) => u.id - w.id);
  if (here?.depth === undefined || nbrs.length < 3 || nbrs.length > 4 || nbrs.some((q) => q.depth === undefined)) return 0;
  return handOfWays(nbrs.map((q) => sub3([q.x, q.y, q.depth!], [here.x, here.y, here.depth!])));
}

/**
 * Where the bonds to hydrogens not drawn yet go on a ring atom shown by its depths, in a fused or bridged ring drawn in
 * perspective: away from its two or three other bonds, in 3-D (unit ways). Without its own depth a hydrogen makes a fourth
 * bond nothing is known of, and the atom's configuration is no longer read. Null for an atom its depths say nothing of.
 */
export function freeDeepBonds(doc: Doc, id: number): V3[] | null {
  const here = doc.atoms.get(id)!, nbrs = doc.neighbors(id);
  if (here.depth === undefined || nbrs.length < 2 || nbrs.length > 3 || nbrs.some((q) => q.depth === undefined || q.multi)) return null;
  const adj = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!);
  // (a wedge drawn at the atom since says otherwise, or a double bond leaves it flat)
  if (adj.some((b) => b.order !== 1 || outsideValence(b) || unknownFrom(doc, b, id) || (wedgeFrom(doc, b, id) !== 0 && wedgeAgrees(doc, id) < 0))) return null;
  // (nor is one whose bonds all lie in the page shown by its depths)
  const deep = [here, ...nbrs].map((a) => a.depth!);
  if (Math.max(...deep) - Math.min(...deep) < 0.1 * (doc.style.bondLength || 14.4) || adj.filter((b) => ringsThroughBond(doc, b.id, 8, (e) => !outsideValence(e)).length).length < 2) return null;
  const p = spaceOf(here), unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const ways = nbrs.map((q) => unit(sub3(spaceOf(q), p)));
  const away = unit(ways.reduce((t, w): V3 => sub3(t, w), [0, 0, 0] as V3));
  if (ways.length === 3) return depthHand(doc, id) ? [away] : null;
  const side = unit(cross(ways[0], ways[1]));
  // (half the angle between an atom's two hydrogens, 109.5°)
  const mix = (k: number): V3 => [0, 1, 2].map((i) => 0.577 * away[i] + 0.816 * k * side[i]) as V3;
  return [mix(1), mix(-1)];
}

/** The handedness of three or four bonds by the ways they point (page and depth), in the order given. */
function handOfWays(ways: V3[]): number {
  const v = ways.map((d): V3 => { const l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; });
  const d = v.length === 3 ? det3(v[0], v[1], v[2]) : det3(sub3(v[1], v[0]), sub3(v[2], v[0]), sub3(v[3], v[0]));
  return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
}

/**
 * A file's structure whose depths were dropped (changed in another program) and whose chair,
 * read from the page alone, shows the mirror image of what the file's wedges show (a chair turned
 * half round looks the same as its mirror image, fitView): each such ring is given the depths of
 * the reading its wedges show, kept only where that makes more of the wedges agree. `want` holds
 * the file's wedges as drawnDepthWedges gives them (#321 on #1148).
 */
export function depthsFromWedges(doc: Doc, atoms: Set<number>, want: Map<number, { display: BondDisplay; a1: number }>): void {
  if (onHexGrid(doc, atoms)) return;
  // (by the handedness each wedge gives its centre as drawn: the reading may wedge another bond
  // of the same centre for the same configuration)
  const agreeing = () => {
    const got = drawnDepthWedges(doc, atoms);
    const byCentre = new Map([...got].map(([id, g]) => [g.a1, { id, g }]));
    let n = 0;
    for (const [id, w] of want) {
      const h = byCentre.get(w.a1);
      if (h && drawnHand(doc, w.a1, h.id, h.g.display === 'wedge') === drawnHand(doc, w.a1, id, w.display === 'wedge')) n++;
    }
    return n;
  };
  let best = agreeing();
  for (const r of perspectiveRings(doc, atoms)) {
    if (best === want.size) return;
    const ats = r.map((id) => doc.atoms.get(id)!);
    // (a ring with depths of its own already says which reading it is)
    if (ats.some((a) => a.depth !== undefined)) continue;
    const fit = fitView(doc, { ring: r, subs: [] });
    const sh = fit.view === 'flat' ? null : shapeOf(fit.shape ?? fit.view);
    if (!sh) continue;
    ats.forEach((a, i) => { a.depth = -sh.z[fit.pos[i]] * fit.scale; });
    const n = agreeing();
    if (n > best) best = n;
    else for (const a of ats) delete a.depth;
  }
}

/**
 * A file's wedges that stand for plain bonds of rings drawn in perspective (`want`, by bond id, from
 * their narrow end `a1`; written for other programs by earlier versions, or noted in Chem4Word's CML), put on a drawing read with
 * those bonds plain: they stay plain where the drawing, as read, still shows that configuration (its
 * depths back, or its chair's shape), and where a chair whose depths were dropped reads as its mirror
 * image it gets the depths the wedges show; where neither can be done (the structure changed in
 * another program, or fused rings whose depths the file doesn't have), the file's wedge is drawn, so
 * the configuration is not lost (#321 on #1148). A damaged structure the reading fails on keeps every wedge.
 */
export function keepShapeWedges(doc: Doc, want: ReadonlyMap<number, { display: BondDisplay; a1: number }>): void {
  // (each structure once, by any of its atoms)
  const byFrag = new Map<number, { atoms: Set<number>; want: Map<number, { display: BondDisplay; a1: number }> }>();
  const home = new Map<number, number>();
  for (const [id, w] of want) {
    const bd = doc.bonds.get(id);
    if (!bd) continue;
    let key = home.get(bd.a1);
    if (key === undefined) {
      const f = doc.fragmentOf(bd.a1);
      key = bd.a1;
      for (const x of f) home.set(x, key);
      byFrag.set(key, { atoms: f, want: new Map() });
    }
    byFrag.get(key)!.want.set(id, w);
  }
  for (const { atoms, want: here } of byFrag.values()) {
    // (shown by its shape: a wedge from the shape at the same centre with the same handedness, on
    // whichever of its bonds)
    let shown = new Set<number>();
    const read = () => {
      const byCentre = new Map([...drawnDepthWedges(doc, atoms)].map(([id, g]) => [g.a1, { id, g }]));
      return new Set([...here].filter(([id, w]) => {
        const h = byCentre.get(w.a1);
        return h && drawnHand(doc, w.a1, h.id, h.g.display === 'wedge') === drawnHand(doc, w.a1, id, w.display === 'wedge');
      }).map(([id]) => id));
    };
    try {
      shown = read();
      if (shown.size < here.size) { depthsFromWedges(doc, atoms, here); shown = read(); }
    } catch { shown = new Set(); }
    for (const [id, w] of here) {
      const bd = doc.bonds.get(id)!;
      if (shown.has(id)) continue;
      doc.updateBond(id, { display: w.display, ...(w.a1 === bd.a1 ? {} : { a1: bd.a2, a2: bd.a1 }) });
    }
  }
}

/**
 * Wedges, at the atoms' drawn places, that show the configuration a chair, boat or other ring
 * drawn in perspective shows by its shape (its atoms' depths). They tell whether a file read here
 * still shows the configuration it was saved with: CDXML saved before coordinators #1629 has them as
 * wedges, and a Chem4Word structure has them noted (cml.ts, shapeMark).
 * Empty for structures with no ring drawn in perspective.
 */
export function drawnDepthWedges(doc: Doc, atoms: Set<number>): Map<number, { display: BondDisplay; a1: number; a2: number }> {
  if (onHexGrid(doc, atoms)) return new Map();
  // (and fused or bridged rings puckered in 3-D with no chair among them, a cis-bicyclo[3.3.0]octane's
  // or a perhydroazulene's, whose ring-fusion configuration the engine reads from their depths,
  // flatStandIn: #321 on #1148)
  const rings = perspectiveRings(doc, atoms);
  const seenRing = new Set(rings.map((r) => [...r].sort((x, y) => x - y).join(',')));
  for (const r of puckeredRings(doc, atoms, null, new Set())) {
    const key = [...r].sort((x, y) => x - y).join(',');
    if (!seenRing.has(key)) { seenRing.add(key); rings.push(r); }
  }
  const out = rings.length ? depthWedges(doc, rings, null, new Set()) : new Map<number, { display: BondDisplay; a1: number; a2: number }>();
  if (!rings.length) return out;
  // a configuration the engine reads from the shape alone (a chair with no depths, as a file or a
  // hand drawing gives it: flatStandIn's wedges on the ring redrawn flat), moved to the drawn
  // places: for each centre not wedged above, the plain bond that, wedged or hashed where it is
  // drawn, gives the handedness the stand-in's wedge gives (#321 on #1148)
  const st = flatStandIn(doc, atoms);
  if (!st) return out;
  const wedged = new Set([...out.values()].map((w) => w.a1)), used = new Set(out.keys());
  const det = (u: number[], w: number[], e: number[]) => u[0] * (w[1] * e[2] - w[2] * e[1]) - u[1] * (w[0] * e[2] - w[2] * e[0]) + u[2] * (w[0] * e[1] - w[1] * e[0]);
  const minus = (u: number[], w: number[]) => u.map((t, k) => t - w[k]);
  const hand = (v: number[][]) => {
    const d = v.length === 3 ? det(v[0], v[1], v[2]) : det(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
    return { sign: Math.abs(d) < 0.05 ? 0 : Math.sign(d), size: Math.abs(d) };
  };
  const unit = (p: { x: number; y: number }, q: { x: number; y: number }) => { const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  const wedges = [...st.bonds.entries()].filter(([, w]) => w.display === 'wedge' || w.display === 'hashWedge').sort(([x], [y]) => x - y);
  const choices: { c: number; opts: { bond: Bond; to: number; sign: number }[] }[] = [];
  for (const [bid, w] of wedges) {
    const c = w.a1;
    if (wedged.has(c)) continue;
    const nbrs = (doc.adj.get(c) ?? []).map((x) => doc.bonds.get(x)!).filter((x) => !outsideValence(x));
    // (a centre with a double bond, a thiane S-oxide's S=O, as the engine reads one: wedged on one
    // of its single bonds; coordinators #1172)
    if (nbrs.length < 3 || nbrs.length > 4 || !centreBonds(nbrs)) continue;
    // (a centre the drawing already shows by a stereo bond of its own keeps only that one)
    if (nbrs.some((x) => stereoAnchor(doc, x) === c)) continue;
    const other = (x: Bond) => (x.a1 === c ? x.a2 : x.a1);
    nbrs.sort((u, v) => other(u) - other(v));
    // the handedness the stand-in shows: its wedge's neighbour out of the page, the rest in it
    const laid = (id: number) => st.moves.get(id) ?? doc.atoms.get(id)!;
    const want = hand(nbrs.map((x) => [...unit(laid(c), laid(other(x))), x.id === bid ? (w.display === 'wedge' ? 1 : -1) : 0])).sign;
    if (!want) continue;
    const here = doc.atoms.get(c)!;
    const flat = nbrs.map((x) => unit(here, doc.atoms.get(other(x))!));
    const opts: { bond: Bond; to: number; sign: number; size: number }[] = [];
    nbrs.forEach((x, k) => {
      if (x.display !== 'solid' || x.order !== 1 || used.has(x.id)) return;
      for (const sign of [1, -1]) {
        const h = hand(flat.map((v, j) => [v[0], v[1], j === k ? sign : 0]));
        if (h.sign === want) opts.push({ bond: x, to: other(x), sign, size: h.size });
      }
    });
    if (!opts.length) continue;
    wedged.add(c);
    opts.sort(clearest);
    choices.push({ c, opts });
  }
  // (one wedge to a bond, tried as depthWedges tries them: a centre whose clearest bond an earlier
  // one took gets another; coordinators #1172)
  for (const [bid, w] of placeWedges(choices, used)) out.set(bid, w);
  return out;
}

/**
 * The clearest bond to wedge first; two as clear as each other, but for the rounding of a saved
 * file's coordinates, stay in their order, so a drawing saved again wedges the same bonds.
 */
const clearest = (u: { size: number }, w: { size: number }): number => (Math.abs(w.size - u.size) < 1e-3 ? 0 : w.size - u.size);

/**
 * One wedge to a bond for each centre (`choices`: its bonds, wedged or hashed, clearest first), no
 * bond in `used`: the centres with fewest choices first, and where two would want one bond, the
 * other ways tried (a cage's centres share their bonds: twistane); when none fits them all, as
 * many as one at a time can.
 */
function placeWedges(choices: { c: number; opts: { bond: Bond; to: number; sign: number }[] }[], taken: ReadonlySet<number> = new Set()): Map<number, { display: BondDisplay; a1: number; a2: number }> {
  const out = new Map<number, { display: BondDisplay; a1: number; a2: number }>();
  const order = [...choices].sort((u, w) => u.opts.length - w.opts.length);
  const used = new Set(taken);
  const pick: ({ bond: Bond; to: number; sign: number } | null)[] = [];
  let budget = 2000;
  const place = (k: number): boolean => {
    if (k === order.length) return true;
    if (--budget < 0) return false;
    for (const o of order[k].opts) {
      if (used.has(o.bond.id)) continue;
      used.add(o.bond.id);
      pick[k] = o;
      if (place(k + 1)) return true;
      used.delete(o.bond.id);
    }
    return false;
  };
  if (!place(0)) {
    used.clear();
    for (const id of taken) used.add(id);
    order.forEach((ch, k) => { pick[k] = ch.opts.find((o) => !used.has(o.bond.id)) ?? null; if (pick[k]) used.add(pick[k]!.bond.id); });
  }
  order.forEach((ch, k) => { const o = pick[k]; if (o) out.set(o.bond.id, { display: o.sign > 0 ? 'wedge' : 'hashWedge', a1: ch.c, a2: o.to }); });
  return out;
}

/**
 * Bonds a centre wedged for its ring's shape may have: single bonds, and at most one double bond
 * (the S=O of a sulfoxide, the P=O of a phosphine oxide), the wedge going on a single one.
 */
const centreBonds = (nbrs: readonly Bond[]): boolean =>
  nbrs.every((x) => x.order === 1 || x.order === 2) && nbrs.filter((x) => x.order === 2).length <= 1 && nbrs.some((x) => x.order === 1);

/** Was this bond drawn wavy by a chair or boat (and is it still as it drew it)? */
export const wavyFromShape = (b: Bond): boolean => b.display === 'wavy' && !!b.shapeWavy;

/**
 * Wedges that show the engine the configuration of each atom of structures with shaped rings that stay as drawn
 * (fused or bridged: a trans- or cis-decalin drawn as two chairs, from a template or Fuse Ring):
 * read from the atoms' depths, which a ring drawn in perspective has (the template's 3-D shape),
 * the atoms staying where they are drawn. An atom whose own bonds already show its configuration
 * (a wedge, or a plain bold or hashed bond read for it), or that it or a neighbour has no depth
 * for, is left to the drawing. Each wedge starts at its atom, on one of its plain single bonds
 * not wedged for another atom, wedged or hashed whichever gives the handedness its depths give.
 */
function depthWedges(doc: Doc, rings: number[][], lay: RingLayout | null, flatRing: Set<number>): Map<number, { display: BondDisplay; a1: number; a2: number }> {
  const out = new Map<number, { display: BondDisplay; a1: number; a2: number }>();
  // (an atom the stand-in redraws flat has no depth: it is in the page's plane, which is depth 0
  // for the branch moved with it, its depths kept relative to its first atom; so a ring-fusion
  // atom next to a flattened chair keeps its wedge)
  const at = (id: number) => { const p = lay?.moves.get(id); return p ? { ...p, depth: p.depth ?? 0 } : doc.atoms.get(id)!; };
  // (only atoms the engine can read a configuration for: a wedge on an adamantane bridgehead or
  // quinuclidine's would be saved as a wedge that means nothing)
  const real = new Set<number>(), seen = new Set<number>();
  for (const r of rings) {
    if (seen.has(r[0])) continue;
    const f = doc.fragmentOf(r[0]);
    for (const id of f) seen.add(id);
    for (const id of possibleStereocentres(doc, f)) real.add(id);
  }
  // (every such atom of the structure: one off the shaped rings, as a cage's atom in a twisted
  // ring, is drawn in perspective with them)
  const centres = [...real].sort((a, b) => a - b);
  const det = (u: number[], w: number[], e: number[]) => u[0] * (w[1] * e[2] - w[2] * e[1]) - u[1] * (w[0] * e[2] - w[2] * e[0]) + u[2] * (w[0] * e[1] - w[1] * e[0]);
  const minus = (u: number[], w: number[]) => u.map((t, k) => t - w[k]);
  // handedness of the neighbours' directions (in id order), as moveOwnWedge reads it
  const hand = (v: number[][]) => {
    const d = v.length === 3 ? det(v[0], v[1], v[2]) : det(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
    return { sign: Math.abs(d) < 0.05 ? 0 : Math.sign(d), size: Math.abs(d) };
  };
  // each centre's choices: a bond and wedged or hashed, best (clearest to read) first
  const choices: { c: number; opts: { bond: Bond; to: number; sign: number }[] }[] = [];
  for (const c of centres) {
    // (not an atom placed by Turn in 3-D, whose depth is the conformer's guess for a centre the
    // drawing left open, nor one with a ring-fusion H-Dot or H-Dash, which says its configuration
    // itself; #1136 outside review)
    const ca = doc.atoms.get(c)!;
    if (ca.xyz || ca.hDot) continue;
    const nbrs = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => !outsideValence(x));
    if (nbrs.length < 3 || nbrs.length > 4 || !centreBonds(nbrs)) continue;
    if (nbrs.some((x) => stereoAnchor(doc, x) === c) || nbrs.some((x) => lay?.bonds.has(x.id))) continue;
    // (nor one whose group the chair or boat placed with no face given, an S=O whose sulfur was never
    // drawn with a configuration: its place says nothing, Bond.faceGuessed)
    if (nbrs.some((x) => x.faceGuessed)) continue;
    const other = (x: Bond) => (x.a1 === c ? x.a2 : x.a1);
    nbrs.sort((u, w) => other(u) - other(w));
    const p = at(c);
    if (p.depth === undefined || nbrs.some((x) => at(other(x)).depth === undefined)) continue;
    // (only an atom placed in 3-D, two or more of its neighbours in front of or behind it: a
    // branch moved with a ring atom shares its first atom's depth, so a side chain's centre (a
    // sec-butyl's, a cyclohexyl's on a chair) sees depth only towards the ring, and would read a
    // handedness its drawing never gave it, #321 on #1148)
    const tiny = 0.05 * doc.style.bondLength * (doc.atoms.get(c)!.s ?? 1);
    if (nbrs.filter((x) => Math.abs(at(other(x)).depth! - p.depth!) > tiny).length < 2) continue;
    // (nor one bonded to an atom of a chair the stand-in redraws flat: that atom's depth is the
    // page's plane, not drawn, so it shows no face; a cage atom with a ring drawn on as a chair)
    if (nbrs.some((x) => flatRing.has(other(x)))) continue;
    const want = hand(nbrs.map((x) => {
      const q = at(other(x));
      const d = [q.x - p.x, q.y - p.y, q.depth! - p.depth!];
      const l = Math.hypot(d[0], d[1], d[2]) || 1;
      return d.map((t) => t / l);
    })).sign;
    if (!want) continue;
    const flat = nbrs.map((x) => { const q = at(other(x)), dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; });
    const opts: { bond: Bond; to: number; sign: number; size: number }[] = [];
    nbrs.forEach((x, k) => {
      if (x.display !== 'solid' || x.order !== 1) return;
      for (const sign of [1, -1]) {
        const h = hand(flat.map((v, j) => [v[0], v[1], j === k ? sign : 0]));
        if (h.sign === want) opts.push({ bond: x, to: other(x), sign, size: h.size });
      }
    });
    opts.sort(clearest);
    if (opts.length) choices.push({ c, opts });
  }
  // one wedge to a bond (placeWedges)
  for (const [bid, w] of placeWedges(choices)) out.set(bid, w);
  return out;
}

/**
 * Is every single bond of these atoms the same length (within 3%), and every two single bonds at
 * an atom 120° apart (within 3°)? Then every ring of six single bonds among them is a regular
 * hexagon, give or take: each of its corners is 120° (a corner of 240° would need another under
 * 120° to make the 720° of a hexagon) and its sides are equal. Such a ring is drawn flat, so
 * flatStandIn has no ring to look at.
 */
function onHexGrid(doc: Doc, atoms: Set<number>): boolean {
  let len = 0;
  const TOL = Math.cos((117 * Math.PI) / 180) - Math.cos((120 * Math.PI) / 180);
  for (const id of atoms) {
    const a = doc.atoms.get(id);
    if (!a || a.multi) continue;
    const dirs: Vec[] = [];
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (b.order !== 1) continue;
      const o = doc.atoms.get(b.a1 === id ? b.a2 : b.a1);
      if (!o || o.multi) continue;
      const d = Math.hypot(o.x - a.x, o.y - a.y);
      if (!len) len = d;
      if (!d || Math.abs(d - len) > 0.03 * len) return false;
      dirs.push({ x: (o.x - a.x) / d, y: (o.y - a.y) / d });
    }
    for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
      // cos 120° = −0.5, the same for 240°
      if (Math.abs(dirs[i].x * dirs[j].x + dirs[i].y * dirs[j].y + 0.5) > TOL) return false;
    }
  }
  return true;
}

// ------------------------------------------------------------------ one step, as the keys and menus take it

/** What a key or a menu asks of the ring: a shape, the next or the other chair, or a walk round. */
export type RingStep = RingView | 'next' | 'flip' | 'cw' | 'ccw';

const NEXT: Record<RingView, RingView> = { flat: 'chair', chair: 'chair-flip', 'chair-flip': 'boat', boat: 'flat' };

/** The shape the ring is drawn in now (anything that fits none is taken as flat). */
export function viewNow(doc: Doc, vr: ViewRing): { view: RingView; fit: ViewFit } {
  const fit = fitView(doc, vr);
  return { view: fit.misfit < FITS ? fit.view : 'flat', fit };
}

/**
 * Give a double bond a redrawn ring's group begins with the tilt at which its depths read it as `was` (1 cis, −1 trans): the new ring and another chair
 * at its far end each put their bond to it in front or behind, and level between them it can read the other way round. Everything from its far end on
 * moves in depth as a piece, by as little as does it: the page, and how each ring holds its group, stay. Where no tilt does it, nothing is changed.
 */
function tiltDouble(doc: Doc, near: number, ends: readonly number[], was: number, L: number): void {
  const at = ends.map((id) => { const a = doc.atoms.get(id)!; return a.depth === undefined ? null : spaceOf(a); });
  if (at.some((p) => !p)) return;
  const k = ends[0] === near ? 1 : 0, far = ends[k];
  const piece = new Set([far]), todo = [far];
  // bounded: each atom is gone to once
  while (todo.length) for (const n of doc.neighbors(todo.pop()!)) if (n.id !== near && !piece.has(n.id)) { piece.add(n.id); todo.push(n.id); }
  // (one that comes round to the ring another way is no piece of its own)
  if (ends.some((id, i) => i !== k && i !== k + 2 && piece.has(id))) return;
  for (let i = 1; i <= 80; i++) for (const dz of [i * L / 20, -i * L / 20]) {
    const [p, q, r, t] = at.map((v, e): V3 => (e === k || e === k + 2 ? [v![0], v![1], v![2] + dz] : v!));
    if (cisTrans3d(p, q, r, t) !== (was > 0 ? 'c' : 't')) continue;
    for (const id of piece) { const a = doc.atoms.get(id)!; if (a.depth !== undefined) doc.updateAtom(id, { depth: a.depth + dz }); }
    return;
  }
}

/**
 * Redraw the ring for one step, keeping every substituent on its face. Call inside an edit.
 * Returns the shape it is drawn in now.
 */
export function stepRing(doc: Doc, vr: ViewRing, step: RingStep): RingView {
  const { view: now, fit } = viewNow(doc, vr);
  const faces = facesOf(doc, vr, fit);
  let view: RingView = now;
  let pos: number[];
  let key: ShapeKey | undefined;
  if ((step === 'cw' || step === 'ccw') && (now === 'chair' || now === 'chair-flip')) {
    ({ view, pos } = walkChair(now, fit.pos, step === 'cw' ? 1 : -1));
  } else if (step === 'cw' || step === 'ccw') {
    // (a boat's mirror image walks round as itself)
    if (fit.misfit < FITS) { pos = walked(now, fit.pos, step === 'cw' ? 1 : -1, fit.shape); key = fit.shape; }
    else pos = walked('flat', nearestPlaces(doc, vr, 'flat'), step === 'cw' ? 1 : -1);
  } else {
    view = step === 'next' ? NEXT[now] : step === 'flip' ? (now === 'chair' ? 'chair-flip' : 'chair') : step;
    const isChair = (v: RingView) => v === 'chair' || v === 'chair-flip';
    if (isChair(now) && isChair(view)) {
      // from one chair to the other (Ring Flip, Flipped Chair, Tab), every axial bond the other
      // way up; to the same chair, every one as it is. The nearest places alone can be the wrong
      // conformer when the chair is drawn turned on the page (by 60° to 105°, say), so only
      // places that give the right one are looked at.
      const want = (view === now ? 1 : -1) * axialFace(shapeOf(now)!, fit.pos, 0);
      const there = shapeOf(view)!;
      pos = nearestPlaces(doc, vr, view, (ps) => axialFace(there, ps, 0) === want);
    } else pos = nearestPlaces(doc, vr, view);
  }
  const atoms = vr.ring.map((id) => doc.atoms.get(id)!);
  const centre = { x: atoms.reduce((s, a) => s + a.x, 0) / 6, y: atoms.reduce((s, a) => s + a.y, 0) / 6 };
  const L = doc.style.bondLength * (atoms[0].s ?? 1);
  const lay = layoutRing(doc, vr, view, pos, faces, L, centre, key, true);
  if (!lay) return view;
  // (a group seen nearly from its edge, its bond to the ring a little out of its plane, can be read on the face that laying it flat puts behind:
  // each of its stereocenters is drawn to read as it did)
  const hand = (id: number): number => {
    const b = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).find((x) => stereoAnchor(doc, x) === id), sense = b && stereoSense(b);
    if (sense === 'up' || sense === 'down') return drawnHand(doc, id, b!.id, sense === 'up');
    const c = doc.atoms.get(id)!, way = doc.neighbors(id).map((n) => ({ id: n.id, x: n.x - c.x, y: n.y - c.y })).sort((p, q) => p.id - q.id);
    return c.hDot && way.length === 3 ? turnOf(way[0], way[1], way[2]) * (c.hDot === 'dot' ? 1 : -1) : 0;
  };
  const begun = vr.subs.flatMap((x) => (doc.adj.get(x.first) ?? []).filter((bid) => bid !== x.bond && doc.bonds.get(bid)!.order === 2).map((bid) => ({ bid, near: x.first })));
  const senses = () => (begun.length ? doubleBondSenses(doc, [...doc.fragmentOf(vr.ring[0])]) : null), drawn = senses();
  const before = new Map([...(lay.opened ?? [])].map((id) => [id, hand(id)] as const).filter(([, h]) => h));
  applyLayout(doc, lay);
  let over: ReturnType<typeof mirrorRule> | null = null;
  for (const [id, h] of before) {
    if (hand(id) !== -h) continue;
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if (stereoAnchor(doc, b) !== id) continue;
      const display = (over ??= mirrorRule(doc))(b);
      if (display !== b.display) doc.updateBond(bid, { display });
    }
    const dot = doc.atoms.get(id)!.hDot;
    if (dot) doc.updateAtom(id, { hDot: turnedHDot(dot) });
  }
  const after = senses();
  for (const { bid, near } of begun) {
    const was = drawn!.get(bid), is = after!.get(bid);
    if (was?.was && is && is.was !== was.was) tiltDouble(doc, near, is.ends, was.was, L);
  }
  return view;
}

/**
 * Is this atom in a six-membered ring of single bonds that is puckered in 3-D, as a chair or boat
 * is (a flat ring stays flat however it is turned)? Read from the atoms' depths; false where any
 * ring atom has none. `cache` keeps the answers by atom for one drawing as it is.
 */
export function puckeredSixRing(doc: Doc, id: number, cache?: Map<number, boolean>): boolean {
  let got = cache?.get(id);
  if (got !== undefined) return got;
  got = false;
  const at3 = (k: number): V3 | null => { const a = doc.atoms.get(k); return a && a.depth !== undefined ? [a.x, a.y, a.depth] : null; };
  for (const bid of doc.adj.get(id) ?? []) {
    if (got) break;
    for (const r of ringsThroughBond(doc, bid, 6, (e) => e.order === 1 && !outsideValence(e))) {
      const p = r.map(at3);
      if (r.length !== 6 || p.some((v) => !v)) continue;
      const pts = p as V3[];
      const c = [0, 1, 2].map((k) => pts.reduce((t, v) => t + v[k], 0) / 6);
      // the ring's mean plane (Newell's normal), and how far its atoms stand off it against its bonds
      const nrm = [0, 0, 0];
      let bond = 0;
      pts.forEach((v, i) => {
        const w = pts[(i + 1) % 6];
        nrm[0] += (v[1] - w[1]) * (v[2] + w[2]); nrm[1] += (v[2] - w[2]) * (v[0] + w[0]); nrm[2] += (v[0] - w[0]) * (v[1] + w[1]);
        bond += Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) / 6;
      });
      const ln = Math.hypot(...nrm);
      if (!ln || !bond) continue;
      if (pts.some((v) => Math.abs((v[0] - c[0]) * nrm[0] + (v[1] - c[1]) * nrm[1] + (v[2] - c[2]) * nrm[2]) / ln > 0.1 * bond)) { got = true; break; }
    }
  }
  cache?.set(id, got);
  return got;
}

/** The chairs of one structure read from their shape on the page alone. */
export interface ShapedChairs {
  /** The ones turned. */
  rings: { ring: number[]; depth: number[] }[];
  /** The depth each atom of the structure has as they are read. */
  depths: Map<number, number>;
}

/** The shape a ring is read as now, and its fit (null: not a chair or boat). */
function shapeRead(doc: Doc, ring: number[]): { sh: Shape; fit: ViewFit; depth: number[] } | null {
  const fit = fitView(doc, { ring, subs: [] });
  const sh = fit.view === 'flat' || fit.misfit >= FITS ? null : shapeOf(fit.shape ?? fit.view);
  return sh && { sh, fit, depth: fit.pos.map((p) => sh.z[p] * fit.scale) };
}

/**
 * The chairs among these atoms that show a configuration by their shape alone, by structure: a single ring
 * with no depths (made with Flatten, or from a file without them) and a stereocentre in it, all of it and the
 * first atom of each of its groups among them. The structure's other rings with no depths are read too, as they
 * are given depths with it: with one depth for all its atoms, a chair left where it is would lose its shape at its
 * own next turn. For keepChairs.
 */
export function shapedChairs(doc: Doc, atoms: ReadonlySet<number>): ShapedChairs[] {
  const out: ShapedChairs[] = [];
  const seen = new Set<number>();
  for (const id of atoms) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const x of frag) seen.add(x);
    if (frag.size < 7 || onHexGrid(doc, frag)) continue;
    let centres: Set<number> | null = null;
    const found: { vr: ViewRing; got: NonNullable<ReturnType<typeof shapeRead>>; turned: boolean }[] = [];
    for (const r of perspectiveRings(doc, frag)) {
      if (r.some((x) => doc.atoms.get(x)!.depth !== undefined)) continue;
      // (a fused or bridged ring isn't read from its shape alone)
      const vr = viewRingOf(doc, r, { allowVariableAttachment: true });
      if (!('ring' in vr)) continue;
      const got = shapeRead(doc, vr.ring.ring);
      if (!got) continue;
      let turned = r.every((x) => atoms.has(x)) && vr.ring.subs.every((s) => atoms.has(s.first));
      if (turned) {
        centres ??= new Set(possibleStereocentres(doc, frag));
        // (with every group on a wavy bond it shows no configuration)
        const faces = r.some((x) => centres!.has(x)) ? facesOf(doc, vr.ring) : null;
        turned = !!faces && [...faces.values()].some((f) => f !== 0);
      }
      found.push({ vr: vr.ring, got, turned });
    }
    if (!found.some((x) => x.turned)) continue;
    const all = found.map(({ vr, got }) => ({ ring: vr.ring, depth: got.depth }));
    const rings = all.filter((_, k) => found[k].turned);
    const depths = new Map<number, number>();
    if ([...frag].some((x) => doc.atoms.get(x)!.depth !== undefined)) {
      // (a structure with depths elsewhere keeps those)
      for (const { ring, depth } of rings) ring.forEach((x, i) => depths.set(x, depth[i]));
    } else {
      // each group in front of or behind its ring atom as the shape has it, and what is on it as deep as its first
      // atom: a turn in 3-D takes the structure as one shape (as layoutRing gives them)
      const step = new Map<string, number>();
      const ringOf = new Map<number, (typeof all)[number]>();
      found.forEach(({ vr, got: { sh, fit } }, k) => vr.ring.forEach((at, i) => {
        ringOf.set(at, all[k]);
        const firsts = vr.subs.filter((x) => x.at === at).map((x) => x.first), stubs = sh.stubs[fit.pos[i]];
        stubsOn(doc, at, firsts, stubs, fit).forEach((s, j) => step.set(`${at},${firsts[j]}`, stubs[s].z * fit.scale));
      }));
      const reach = (id: number, depth: number) => {
        const r = ringOf.get(id), i = r ? r.ring.indexOf(id) : 0;
        const ats = r ? r.ring.map((x, k): [number, number] => [x, depth + r.depth[k] - r.depth[i]]) : [[id, depth] as [number, number]];
        for (const [x, d] of ats) if (!depths.has(x)) { depths.set(x, d); queue.push(x); }
      };
      const queue: number[] = [];
      reach(rings[0].ring[0], rings[0].depth[0]);
      for (let i = 0; i < queue.length; i++) { // bounded: each atom of the structure once
        const x = queue[i];
        for (const bid of doc.adj.get(x) ?? []) {
          const b = doc.bonds.get(bid)!, y = b.a1 === x ? b.a2 : b.a1;
          if (!depths.has(y)) reach(y, depths.get(x)! + (step.get(`${x},${y}`) ?? -(step.get(`${y},${x}`) ?? 0)));
        }
      }
      // (a Haworth ring is one with no depths (haworthRings): it stays the depth of the page, the rest in front of it or behind)
      const haworths = haworthRings(doc, frag);
      if (haworths.length) {
        const page = depths.get(haworths[0].ring[0])!;
        for (const [x, d] of depths) depths.set(x, d - page);
        for (const { ring } of haworths) for (const x of ring) depths.delete(x);
      }
    }
    out.push({ rings, depths });
  }
  return out;
}

/** Those chairs given the depths they are read with, before they are turned or turned over. Call inside an edit. */
export function giveChairDepths(doc: Doc, chairs: readonly ShapedChairs[]): void {
  for (const { depths } of chairs) for (const [id, depth] of depths) if (doc.atoms.has(id)) doc.updateAtom(id, { depth });
}

/**
 * Those chairs after a turn on the page: a structure whose chairs read the same by their shape alone is without
 * depths again; one that would read as its mirror image (a chair turned half round looks as its mirror image
 * does, fitView) keeps them. Call inside the same edit.
 */
export function dropChairDepths(doc: Doc, chairs: readonly ShapedChairs[]): void {
  for (const { rings, depths } of chairs) {
    const ids = [...depths.keys()].filter((id) => doc.atoms.has(id));
    for (const id of ids) doc.updateAtom(id, { depth: undefined });
    const same = rings.every(({ ring, depth }) => !ring.every((x) => doc.atoms.has(x)) || shapeRead(doc, ring)?.depth.every((d, i) => d * depth[i] >= 0));
    if (!same) for (const id of ids) doc.updateAtom(id, { depth: depths.get(id)! });
  }
}

/** Turn atoms on the page (`turn`), their chairs staying the molecules they are read as (coordinators #1763). Call inside an edit. */
export function keepChairs(doc: Doc, atoms: ReadonlySet<number>, turn: () => void): void {
  const chairs = shapedChairs(doc, atoms);
  giveChairDepths(doc, chairs);
  turn();
  dropChairDepths(doc, chairs);
}

/** Do these atoms' depths show a configuration (depthCentres: as the engine is shown the drawing)? */
export function depthShowsStereo(doc: Doc, ids: number[]): boolean {
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const f = doc.fragmentOf(id);
    for (const x of f) seen.add(x);
    if (depthCentres(doc, f).size) return true;
  }
  return false;
}

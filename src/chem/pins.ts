// Things stuck to a structure: the ends of electron-pushing arrows, and the lone pairs, radical
// dots, circled charges and orbitals drawn on atoms. Each holds its place in the frame of a few
// atoms (see Pin in model.ts), so when the structure is moved, turned, flipped or cleaned up they
// go with it. Those that point a way (a lone pair's two dots, an orbital's lobe) turn with it too.
// They are put back in place as each change finishes, inside the same undo step (and during a
// drag, so they move with the pointer). Moving one by hand keeps the new place if it is still on
// what it was stuck to, and frees it if it was taken away.

import { CHIRAL_FLAGS, type Arrow, type Atom, type Doc, type Entity, type Pin, type Shape } from '../model';
import type { Vec } from '../geom';
import { add, dist, dot, len, mul, normDegrees, perp, sub } from '../geom';
import { atomPickable } from '../editor/frames';
import { intoFrame } from './atom-frame';
import { followOrbitals } from './orbital-follow';
import { isOrbitalPart } from './orbitals';
import type { V3 } from './perspective';
import { movedByHand, putThere } from './pi-labels';

/** How far (in bond lengths) from what it is stuck to a pinned point may be moved by hand and stay stuck. */
const REACH = 0.9;
/** A charge sign may sit further off its atom (in the middle of its ring, as on tropylium). */
const CHARGE_REACH = 1.6;
/** Symbols that show a charge of one: circled, or a + or − moved off a label. */
export const CHARGE_SIGNS = ['CirclePlus', 'CircleMinus', 'Plus', 'Minus'];
/** The radical cation and anion symbols (a dot and a sign). */
export const RADICAL_IONS = ['RadicalCation', 'RadicalAnion'];
const CHARGES = new Set([...CHARGE_SIGNS, ...RADICAL_IONS]);
/** A chiral flag sits a bond length or so below its structure, and may be moved further by hand and stay its flag. */
const FLAG_REACH = 3;
const EPS = 1e-3;
/** How far (in points) the places in a file, to two decimals, can put a symbol from where its pin holds it: a frame of rounded atoms turns it a little too. */
const FILE_EPS = 0.05;

interface Frame { o: Vec; u: Vec; v: Vec; s: number; hand: number }

const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;

/** Which side of the line from `o` along `u` a point is on: 1, −1, or 0 when it is on the line (a nitrile's, an alkyne's or CO₂'s atoms), where the sign is only rounding. */
const sideOfLine = (o: Vec, u: Vec, p: Vec): number => {
  const d = sub(p, o), c = cross(u, d);
  return Math.abs(c) <= 0.02 * len(d) ? 0 : Math.sign(c);
};

/** The frame a pin's atoms make now (three in a line have no side of their own, so it keeps the side `hand` they had); null if one of them is gone. */
function frameOf(doc: Doc, ref: number[], hand0 = 1): Frame | null {
  const [a0, a1, a2] = ref.map((id) => doc.atoms.get(id));
  if (!a0 || ref.slice(1).some((id) => !doc.atoms.has(id))) return null;
  let u = { x: 1, y: 0 }, s = 1;
  if (a1) {
    const d = sub(a1, a0);
    s = len(d);
    if (s < 1e-6) return null;
    u = mul(d, 1 / s);
  }
  const hand = a2 ? sideOfLine(a0, u, a2) || (hand0 < 0 ? -1 : 1) : 1;
  return { o: a0, u, v: mul(perp(u), hand), s, hand };
}

/**
 * How many atoms are gone through for the one that tells a mirror image apart: more than any straight run people draw,
 * and few enough that a straight chain of thousands of atoms isn't walked for each symbol on it.
 */
const FRAME_ATOMS = 300;

/**
 * The atom that tells a mirror image apart for a frame from atom `a` toward `b`: the nearest one by
 * bonds (a's own neighbours first, then b's, then theirs) that isn't in line with them. None where
 * the structure is one straight line for FRAME_ATOMS atoms, which looks the same in a mirror.
 */
function offLine(doc: Doc, a: number, b: number): number | undefined {
  const o = doc.atoms.get(a)!, d = sub(doc.atoms.get(b)!, o), l = len(d);
  const seen = new Set([a, b]);
  let ring = [a, b];
  while (ring.length && seen.size < FRAME_ATOMS) {
    const next: number[] = [];
    for (const id of ring) for (const n of doc.neighbors(id).map((x) => x.id).sort((x, y) => x - y)) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (l > 1e-6 && sideOfLine(o, mul(d, 1 / l), doc.atoms.get(n)!)) return n;
      next.push(n);
    }
    ring = next;
  }
  return undefined;
}

/** Whether atom `c` is among the FRAME_ATOMS atoms nearest `a` and `b`, by the bonds there are now. */
function joined(doc: Doc, a: number, b: number, c: number): boolean {
  const seen = new Set([a, b]);
  let ring = [a, b];
  while (ring.length && seen.size < FRAME_ATOMS) {
    const next: number[] = [];
    for (const id of ring) for (const { id: n } of doc.neighbors(id)) {
      if (n === c) return true;
      if (!seen.has(n)) { seen.add(n); next.push(n); }
    }
    ring = next;
  }
  return false;
}

/**
 * Whether the atoms that only frame a pin are still part of its structure: the one its atom is bonded to, and the one
 * that tells the mirror image apart. One whose bond was cut may be moved by itself, and says nothing of how the
 * structure lies any more.
 */
function framed(doc: Doc, pin: Pin): boolean {
  const [a, b, c] = pin.ref;
  if (pin.on === 'atom' && b !== undefined && !doc.bondBetween(a, b)) return false;
  return c === undefined || joined(doc, a, b, c);
}

/** The atoms that frame a point on an atom, a bond or a gap: its own, then one for direction and one for handedness. */
function refsFor(doc: Doc, on: Pin['on'], atoms: number[]): number[] {
  const nbrs = (id: number, not: number[]) => doc.neighbors(id).map((n) => n.id).filter((x) => !not.includes(x)).sort((a, b) => a - b);
  if (on === 'atom') {
    const [id] = atoms;
    const ns = nbrs(id, []);
    if (!ns.length) return [id];
    // (an end atom, the O of C=O: its neighbour's other neighbour tells a mirror image apart)
    const third = offLine(doc, id, ns[0]);
    return third === undefined ? [id, ns[0]] : [id, ns[0], third];
  }
  const [a1, a2] = atoms;
  const third = offLine(doc, a1, a2);
  return third === undefined ? [a1, a2] : [a1, a2, third];
}

/**
 * A pin holding point `p` to an atom, a bond's two atoms or the two atoms a new bond will join.
 * `axis` is the way the thing there points (see shapeAxis), so it turns with the atoms.
 */
export function makePin(doc: Doc, on: Pin['on'], atoms: number[], p: Vec, axis?: Vec | null): Pin | null {
  if (!atoms.every((id) => doc.atoms.has(id))) return null;
  const ref = refsFor(doc, on, atoms);
  const f = frameOf(doc, ref);
  if (!f) return null;
  const d = sub(p, f.o);
  return { on, ref, at: { x: dot(d, f.u) / f.s, y: dot(d, f.v) / f.s }, hand: f.hand, was: { x: p.x, y: p.y }, ...(on === 'atom' && ref.length > 1 ? { len: f.s } : {}), ...(axis ? { dir: inFrame(f, axis), turn: { x: f.u.x, y: f.u.y } } : {}) };
}

/**
 * Where a pin's point is in its atoms' frame now. A point on an atom keeps its distance from the
 * atom when the bond that turns the frame is stretched (one end of it dragged); on a bond or gap
 * it stays the same part of the way along.
 */
function placed(f: Frame, pin: Pin): Vec {
  const s = pin.on === 'atom' && pin.len ? pin.len : f.s;
  return add(f.o, add(mul(f.u, pin.at.x * s), mul(f.v, pin.at.y * s)));
}

/** A direction on the page in a frame's terms (along its first atom's bond, and across it). */
const inFrame = (f: Frame, axis: Vec): Vec => ({ x: dot(axis, f.u), y: dot(axis, f.v) });

/** Symbols drawn between their two points: a lone pair's two dots, its bar, a radical ion's dot and sign. */
export const TWO_POINT = new Set(['LonePair', 'LonePairBar', 'RadicalCation', 'RadicalAnion']);

/**
 * Which way a shape points, as a unit vector on the page: from the first to the second point of
 * a lone pair (or bar, or radical ion), or where a turned shape's top faces (an orbital's lobe,
 * pointing away from its atom). Null for shapes that point no way (a dot, a circled charge).
 */
export function shapeAxis(s: Pick<Shape, 'kind' | 'symbol' | 'x1' | 'y1' | 'x2' | 'y2' | 'rot' | 'orb'>): Vec | null {
  // (an orbital's coefficient stays upright beside its atom)
  if (s.orb?.pi?.mark) return null;
  if (s.kind === 'symbol') {
    if (!TWO_POINT.has(s.symbol ?? '')) return null;
    const d = { x: s.x2 - s.x1, y: s.y2 - s.y1 }, l = len(d);
    return l > 1e-9 ? mul(d, 1 / l) : null;
  }
  if (s.kind !== 'geo' && s.kind !== 'oval' && s.kind !== 'rect') return null;
  const r = ((s.rot ?? 0) * Math.PI) / 180;
  return { x: Math.sin(r), y: -Math.cos(r) };
}

/** A shape turned about its middle to point along `axis` (see shapeAxis). */
export function pointShape(s: Pick<Shape, 'kind' | 'x1' | 'y1' | 'x2' | 'y2'>, axis: Vec): Partial<Shape> {
  if (s.kind === 'symbol') {
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, h = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / 2;
    return { x1: c.x - axis.x * h, y1: c.y - axis.y * h, x2: c.x + axis.x * h, y2: c.y + axis.y * h };
  }
  // (rounded, so turning a drawing round and back leaves no crumbs of a degree)
  const rot = Math.round(normDegrees((Math.atan2(axis.x, -axis.y) * 180) / Math.PI) * 1e6) / 1e6;
  return { rot: rot ? rot : undefined };
}

/** Where a pin holds its point now (null when its atoms are gone). */
export function pinPoint(doc: Doc, pin: Pin): Vec | null {
  const f = frameOf(doc, pin.ref, pin.hand);
  return f && placed(f, pin);
}

/**
 * A shape moved (and turned, when it points a way) to where its pin holds it in the atoms as they
 * are now, for a copy of a structure whose atoms are placed differently from the source's (a
 * Markush variant with a group moved to another ring atom). The pin is brought up to date too.
 */
export function repinned(doc: Doc, s: Shape): Partial<Shape> {
  const pin = s.pin;
  const f = pin && frameOf(doc, pin.ref, pin.hand);
  if (!pin || !f) return {};
  const at = placed(f, pin);
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  const patch: Partial<Shape> = { x1: s.x1 + at.x - c.x, y1: s.y1 + at.y - c.y, x2: s.x2 + at.x - c.x, y2: s.y2 + at.y - c.y, pin: { ...pin, was: { x: at.x, y: at.y }, ...(pin.dir ? { turn: { x: f.u.x, y: f.u.y } } : {}) } };
  if (pin.dir && shapeAxis(s)) Object.assign(patch, pointShape({ ...s, ...patch }, add(mul(f.u, pin.dir.x), mul(f.v, pin.dir.y))));
  return patch;
}

/** The same pin with what it holds put at `c`, pointing along `axis`, in the frame it has; null when its atoms are gone. */
export function pinHeld(doc: Doc, pin: Pin, c: Vec, axis: Vec): Pin | null {
  const f = frameOf(doc, pin.ref, pin.hand);
  return f && { ...putAt(doc, pin, c), hand: f.hand, dir: inFrame(f, axis), turn: { x: f.u.x, y: f.u.y } };
}

/** The middle of what a pin is on: its atom, or the middle of its bond or gap. */
function pinCentre(doc: Doc, pin: Pin): Vec | null {
  const a = doc.atoms.get(pin.ref[0]);
  if (!a) return null;
  if (pin.on === 'atom') return a;
  const b = doc.atoms.get(pin.ref[1]);
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
}

/** The atoms a pin is on (one, or a bond's or gap's two). */
const pinAtoms = (pin: Pin) => (pin.on === 'atom' ? pin.ref.slice(0, 1) : pin.ref.slice(0, 2));

type Outcome = { pin: Pin | undefined; at?: Vec; flipped?: boolean; axis?: Vec };

/**
 * What becomes of a pin whose point is now at `now` (pointing along `axis`, for a thing that points
 * a way): kept, moved and turned with its atoms, held anew, or dropped. `before`: what the change replaced.
 */
function settle(doc: Doc, pin: Pin, now: Vec, reach = REACH, axis: Vec | null = null, before?: ReadonlyMap<string, Entity | null>): Outcome {
  const L = doc.style.bondLength;
  const centre = pinCentre(doc, pin);
  if (!centre) return { pin: undefined };
  // moved by hand: still on what it was stuck to, it holds there; taken away, it comes loose
  if (dist(now, pin.was) > EPS) return { pin: dist(now, centre) <= reach * L ? makePin(doc, pin.on, pinAtoms(pin), now, axis) ?? undefined : undefined };
  const f = frameOf(doc, pin.ref, pin.hand);
  // an atom that framed it is gone (but not the ones it is on): framed afresh where it is
  if (!f) return { pin: makePin(doc, pin.on, pinAtoms(pin), now, axis) ?? undefined };
  // an atom that framed it was cut off its structure: framed afresh by atoms still in it, on the side it is on
  if (!framed(doc, pin)) return reframed(doc, pin, now, axis, before);
  const at = placed(f, pin);
  // the way it should point now, its atoms having turned
  const along = pin.dir && axis ? add(mul(f.u, pin.dir.x), mul(f.v, pin.dir.y)) : null;
  // (its atoms turned about it, as a dz² ring's neighbours turn about its middle, though it is
  // where it was: the frame's own way round tells that from a turn of the thing itself by hand)
  const turn = { x: f.u.x, y: f.u.y };
  const frameTurned = !!pin.dir && !!pin.turn && dist(pin.turn, turn) > 1e-6;
  if (dist(at, now) <= EPS && f.hand === pin.hand && !frameTurned) {
    // turned by hand where it is (its atoms still): it keeps pointing the new way
    if (along && axis && dist(along, axis) > 1e-6) return { pin: { ...pin, dir: inFrame(f, axis), ...(pin.dir ? { turn } : {}) } };
    return { pin };
  }
  return { pin: { ...pin, was: at, hand: f.hand, ...(pin.dir ? { turn } : {}) }, at, flipped: f.hand !== pin.hand, ...(along ? { axis: along } : {}) };
}

/** A pin framed afresh (settle), one of its framing atoms having been cut off: where the atoms it is on put it now. */
function reframed(doc: Doc, pin: Pin, now: Vec, axis: Vec | null, before?: ReadonlyMap<string, Entity | null>): Outcome {
  const own = pin.ref[1] !== undefined && (pin.on !== 'atom' || doc.bondBetween(pin.ref[0], pin.ref[1])) ? frameOf(doc, pin.ref.slice(0, 2)) : null;
  // (the bond that turned it is gone: it goes as far as its atom moved in the same change)
  if (!own) {
    const a = doc.atoms.get(pin.ref[0])!, was = (before?.get('a' + a.id) as Atom | null | undefined) ?? a, at = add(now, sub(a, was));
    return { pin: makePin(doc, pin.on, pinAtoms(pin), at, axis) ?? undefined, ...(dist(at, now) > EPS ? { at } : {}) };
  }
  // (which side of its line it is on is as it was: the atom that told is no longer asked)
  const f: Frame = { ...own, v: mul(perp(own.u), pin.hand), hand: pin.hand };
  const at = placed(f, pin), along = pin.dir && axis ? add(mul(f.u, pin.dir.x), mul(f.v, pin.dir.y)) : null;
  const made = makePin(doc, pin.on, pinAtoms(pin), at, along ?? axis) ?? undefined;
  return dist(at, now) <= EPS && (!along || dist(along, axis!) <= 1e-6) ? { pin: made } : { pin: made, at, ...(along ? { axis: along } : {}) };
}

const swapHalf = (h: Arrow['headStyle']): Arrow['headStyle'] => (h === 'halfLeft' ? 'halfRight' : h === 'halfRight' ? 'halfLeft' : h);

/** An arrow's curve and its ellipse with each point moved by `f`, in the frame of the arrow's ends. */
export function mapCurve(r: Pick<Arrow, 'bez' | 'ellipse'>, f: (q: Vec) => Vec): Pick<Arrow, 'bez' | 'ellipse'> {
  const e = r.ellipse;
  return { ...(r.bez ? { bez: r.bez.map(f) } : {}), ...(e?.center && e.major && e.minor ? { ellipse: { center: f(e.center), major: f(e.major), minor: f(e.minor), angular: e.angular } } : {}) };
}

/** An arrow's line seen in a mirror (the same ends): its bend and half heads on the other side. */
export function mirrorBend(r: Arrow): Partial<Arrow> {
  return {
    sweep: -r.sweep || 0,
    ...mapCurve(r, (p) => ({ x: p.x, y: -p.y })),
    ...(r.equilibrium ? {} : { headStyle: swapHalf(r.headStyle), tailStyle: swapHalf(r.tailStyle) }),
  };
}

/** The charge a symbol shows: 1, −1, or 0 for one that shows none. */
const signOf = (x: Pick<Shape, 'kind' | 'symbol'>): number => (x.kind !== 'symbol' || !CHARGES.has(x.symbol ?? '') ? 0 : /Plus|Cation/.test(x.symbol ?? '') ? 1 : -1);

/** Whether signs stuck to an atom, other than `but`, show the whole of its charge already: a sign beside it that is stuck to nothing is then no sign of it. */
export function chargeShown(doc: Doc, a: Pick<Atom, 'id' | 'charge'>, but?: Shape, /** The shapes stuck to each atom, where many are asked about. */ signs?: ReadonlyMap<number, readonly Shape[]>): boolean {
  let shown = 0;
  for (const x of signs ? signs.get(a.id) ?? [] : doc.shapes.values()) if (x !== but && x.pin?.on === 'atom' && x.pin.ref[0] === a.id && signOf(x) === Math.sign(a.charge)) shown++;
  return shown > 0 && shown >= Math.abs(a.charge);
}

/** The atom whose charge this sign, stuck to it, is needed to show (it has no more signs than its charge): let go of it, the charge would be on the atom with nothing to show it. */
function chargeShownBy(doc: Doc, s: Shape): number | undefined {
  const sign = signOf(s), a = s.pin?.on === 'atom' ? doc.atoms.get(s.pin.ref[0]) : undefined;
  if (!sign || !a?.hideCharge || Math.sign(a.charge) !== sign) return undefined;
  const signs = [...doc.shapes.values()].filter((x) => x.pin?.on === 'atom' && x.pin.ref[0] === a.id && signOf(x) === sign);
  return signs.length <= Math.abs(a.charge) ? a.id : undefined;
}

/** The signs stuck to these atoms that show their hidden charges (a spare one too): they go with the atoms, however far off they were moved. */
export function signsOf(doc: Doc, atoms: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const s of doc.shapes.values()) {
    const sign = s.pin?.on === 'atom' && atoms.has(s.pin.ref[0]) ? signOf(s) : 0, a = sign ? doc.atoms.get(s.pin!.ref[0]) : undefined;
    if (a?.hideCharge && Math.sign(a.charge) === sign) out.push(s.id);
  }
  return out;
}

/** Symbols that sit on an atom and go with it. */
const ON_ATOM = new Set(['LonePair', 'LonePairBar', 'Electron', 'RadicalCation', 'RadicalAnion', 'CirclePlus', 'CircleMinus', 'Plus', 'Minus']);
/** Those that are the atom's own electrons, not a sign, which may be drawn beside an atom with no charge. */
const isElectrons = (s: Shape): boolean => s.kind === 'symbol' && ON_ATOM.has(s.symbol ?? '') && !/^(?:Circle)?(?:Plus|Minus)$/.test(s.symbol!);

/** The lone pairs and radical dots stuck to these atoms (or between two of them), and the signs of their hidden charges: what a copy of the atoms takes along. */
export function electronsWith(doc: Doc, atoms: ReadonlySet<number>): number[] {
  const out = new Set(signsOf(doc, atoms));
  for (const s of doc.shapes.values()) if (isElectrons(s) && s.pin && pinAtoms(s.pin).every((id) => atoms.has(id))) out.add(s.id);
  return [...out];
}

/**
 * The marks stuck to these atoms that go when the atoms are deleted: electronsWith, circled signs and orbitals. (A plain + beside an atom
 * with no charge may be a reaction's: it stays.) An orbital over several atoms goes only with the last of them: with fewer it is worked out again for
 * the atoms left (followOrbitals).
 */
export function marksOf(doc: Doc, atoms: ReadonlySet<number>): number[] {
  const out = new Set(electronsWith(doc, atoms)), whole = new Map<number, number[] | null>();
  for (const s of doc.shapes.values()) {
    if (s.orb?.pi && s.orb.id !== undefined) {
      const on = whole.get(s.orb.id);
      if (on !== null) whole.set(s.orb.id, s.pin && !pinAtoms(s.pin).every((id) => atoms.has(id)) ? null : [...(on ?? []), s.id]);
    } else if (s.pin && !s.orb?.pi && pinAtoms(s.pin).every((id) => atoms.has(id)) && (isOrbitalPart(s) || (s.kind === 'symbol' && /^Circle(?:Plus|Minus)$/.test(s.symbol ?? '')))) out.add(s.id);
  }
  for (const ids of whole.values()) if (ids?.some((id) => doc.shapes.get(id)!.pin)) for (const id of ids) out.add(id);
  return [...out];
}

/**
 * The atom a symbol not stuck to any sits on: the nearest within most of a bond length (not a
 * multicentre point or a point of attachment, nor an atom of a hidden or locked figure), except that a radical ion's dot and sign belong to
 * the radical atom whose charge it shows, though a neighbour is nearer. The one rule for which
 * atom's a symbol is, for pinning it and for the editor's charge and radical commands.
 */
export function symbolOwner(doc: Doc, s: Shape): number | null {
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  const reach = 0.8 * doc.style.bondLength;
  const sign = s.symbol === 'RadicalCation' ? 1 : s.symbol === 'RadicalAnion' ? -1 : 0;
  const shows = (a: { hideCharge?: boolean; radical?: unknown; charge: number }) => !!sign && !!a.hideCharge && !!a.radical && Math.sign(a.charge) === sign;
  for (const own of sign ? [true, false] : [false]) {
    let best: number | null = null, bestD = reach;
    for (const a of doc.atomsNear(c, reach)) { const d = dist(a, c); if (d < bestD && !a.multi && !a.attach && atomPickable(doc, a.id) && (!own || shows(a))) { bestD = d; best = a.id; } }
    if (best !== null) return best;
  }
  return null;
}

/** A lone pair, radical dot or circled charge, pinned to the atom it sits on (see symbolOwner). */
export function pinSymbol(doc: Doc, s: Shape, signs?: ReadonlyMap<number, readonly Shape[]>): Pin | undefined {
  if (s.kind !== 'symbol' || !ON_ATOM.has(s.symbol ?? '')) return undefined;
  const best = symbolOwner(doc, s);
  // (a spare sign, beside an atom whose own signs show its charge, is none of that atom's)
  if (best === null || (signOf(s) && doc.atoms.get(best)!.hideCharge && chargeShown(doc, doc.atoms.get(best)!, s, signs))) return undefined;
  return makePin(doc, 'atom', [best], { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, shapeAxis(s)) ?? undefined;
}

/** The same pin with its point where it is on the page, `c`, in the frame it has. */
function putAt(doc: Doc, pin: Pin, c: Vec): Pin {
  const f = frameOf(doc, pin.ref, pin.hand)!, d = sub(c, f.o), s = pin.on === 'atom' && pin.len ? pin.len : f.s;
  return { ...pin, at: { x: dot(d, f.u) / s, y: dot(d, f.v) / s }, was: { x: c.x, y: c.y } };
}

/** An orbital's sphere or ring (saved as a plain oval) stuck again to the atom at its middle. */
function pinOrbitalOval(doc: Doc, s: Shape): Pin | undefined {
  if (s.kind !== 'oval' || !s.orb) return undefined;
  const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  const a = doc.atomsNear(c, 0.05 * doc.style.bondLength).find((x) => dist(x, c) < 0.05 * doc.style.bondLength && !x.multi);
  return a ? makePin(doc, 'atom', [a.id], c, shapeAxis(s)) ?? undefined : undefined;
}

/**
 * Pin every lone pair, radical dot and circled charge to its atom (a drawing just read from a
 * file); an orbital's sphere or ring to the atom it is on. A shape saved stuck to its atoms (an orbital's lobe) is checked: one whose atoms aren't
 * where it is any more (they were numbered afresh) comes loose, and one saved before shapes
 * turned with their atoms learns which way it points.
 */
export function pinSymbols(doc: Doc): void {
  // (the shapes stuck to each atom as they are now; one that comes loose below no longer counts, as chargeShown looks at its pin)
  const signs = new Map<number, Shape[]>();
  const stuck = (s: Shape) => {
    if (s.pin?.on !== 'atom') return;
    const at = signs.get(s.pin.ref[0]);
    if (at) at.push(s); else signs.set(s.pin.ref[0], [s]);
  };
  for (const s of doc.shapes.values()) stuck(s);
  for (const s of doc.shapes.values()) {
    if (!s.pin) { const p = pinSymbol(doc, s, signs) ?? pinOrbitalOval(doc, s); if (p) { s.pin = p; stuck(s); } continue; }
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    const at = pinPoint(doc, s.pin);
    if (!at || dist(at, c) > FILE_EPS) { s.pin = undefined; continue; }
    // (the file's rounding is no move by hand: it is where it was put)
    if (dist(at, c) > EPS || dist(s.pin.was, c) > EPS) s.pin = putAt(doc, s.pin, c);
    const axis = shapeAxis(s);
    if (axis && !s.pin.dir) s.pin = makePin(doc, s.pin.on, pinAtoms(s.pin), c, axis) ?? undefined;
    // (one saved before the frame's way round was kept learns it, so its atoms' turns turn it)
    else if (s.pin.dir && !s.pin.turn) { const f = frameOf(doc, s.pin.ref); if (f) s.pin = { ...s.pin, turn: { x: f.u.x, y: f.u.y } }; }
  }
}

/**
 * Put everything stuck to a structure back in place after its atoms moved (part of the change
 * going on). With the change's list of what it touched, lone pairs and charges it added are
 * stuck to their atoms first.
 */
export function followPins(doc: Doc, before?: ReadonlyMap<string, Entity | null>): void {
  if (before) for (const [key, was] of before) {
    if (key[0] !== 's') continue;
    const s = doc.shapes.get(Number(key.slice(1)));
    if (!s || s.pin) continue;
    // a chiral flag stuck to nothing, put down or moved by hand beside a structure without one: it is that structure's (review F1c-R07)
    if (isFlag(s) && (!was || dist(centreOf(s), centreOf(was as Shape)) > EPS)) {
      const home = flagHome(doc, s, centreOf(s));
      if (home !== undefined) doc.updateShape(s.id, { pin: atomPin(doc, home, centreOf(s)) });
      continue;
    }
    const p = !was ? pinSymbol(doc, s) : undefined;
    if (p) doc.updateShape(s.id, { pin: p });
  }
  // (an orbital on no atom can still be turned or taken apart by hand)
  if (!hasPins(doc)) { if (before) followOrbitals(doc, before); return; }
  for (const r of doc.arrows.values()) {
    if (!r.pin) continue;
    const patch: Partial<Arrow> = {};
    const pin: Arrow['pin'] = {};
    let flips = 0, pinned = 0, changed = false;
    for (const end of ['tail', 'head'] as const) {
      const p = r.pin[end];
      if (!p) continue;
      const o = settle(doc, p, r[end], REACH, null, before);
      if (o.pin) pin[end] = o.pin;
      if (o.pin !== p) changed = true;
      if (o.at) patch[end] = o.at;
      if (o.pin) pinned++;
      if (o.flipped) flips++;
    }
    if (!changed) continue;
    patch.pin = pin.tail || pin.head ? pin : undefined;
    // the structure was flipped under the arrow: its curve flips too
    if (flips && flips === pinned) Object.assign(patch, mirrorBend(r));
    doc.updateArrow(r.id, patch);
  }
  const gone: number[] = [];
  for (const s of doc.shapes.values()) {
    if (!s.pin) continue;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    const flag = s.kind === 'symbol' && !!CHIRAL_FLAGS[s.symbol ?? ''];
    if (flag && s.pin.on === 'atom') {
      // a chiral flag (review F1c-R07): its atom deleted, it goes to what is left of its structure,
      // or with the structure when all of it is gone; moved by hand, it is the structure's it is put
      // beside (one without a flag of its own), or stuck to nothing
      if (!doc.atoms.has(s.pin.ref[0])) {
        const rest = before ? survivors(doc, s.pin.ref[0], before) : [];
        if (before && !rest.length) { gone.push(s.id); continue; }
        const home = rest.sort((p, q) => dist(doc.atoms.get(p)!, c) - dist(doc.atoms.get(q)!, c))[0];
        doc.updateShape(s.id, { pin: home === undefined ? undefined : atomPin(doc, home, c) });
        continue;
      }
      if (dist(c, s.pin.was) > EPS) {
        const home = flagHome(doc, s, c);
        doc.updateShape(s.id, { pin: home === undefined ? undefined : atomPin(doc, home, c) });
        continue;
      }
    }
    const o = settle(doc, s.pin, c, flag ? FLAG_REACH : s.orb?.pi?.mark ? Infinity : CHARGES.has(s.symbol ?? '') ? CHARGE_REACH : REACH, flag ? null : shapeAxis(s), before);
    // a charge sign moved by hand further off than that stays its atom's, beside it without turning round it
    if (!o.pin) { const home = chargeShownBy(doc, s); if (home !== undefined) o.pin = atomPin(doc, home, o.at ?? c); }
    // (a chiral flag moved by hand is stuck again to its one atom, so it never turns round it)
    if (flag && o.pin && o.pin !== s.pin && o.pin.ref.length > 1) {
      const a = doc.atoms.get(o.pin.ref[0])!;
      const p = o.at ?? c;
      o.pin = { on: 'atom', ref: [a.id], at: { x: p.x - a.x, y: p.y - a.y }, hand: 1, was: { x: p.x, y: p.y } };
    }
    // (an orbital framed afresh keeps the way it points in space)
    if (o.pin && s.pin.dir3 && !o.pin.dir3 && s.orb?.up?.length === 3) {
      const dir3 = intoFrame(doc, o.pin, s.orb.up as V3), right3 = s.orb.right?.length === 3 ? intoFrame(doc, o.pin, s.orb.right as V3) : null;
      if (dir3) o.pin = { ...o.pin, dir3, ...(right3 ? { right3 } : {}) };
    }
    if (o.pin === s.pin) continue;
    // (a coefficient whose pin was framed afresh, not moved by hand, is still where it was put)
    const patch: Partial<Shape> = { pin: o.pin, ...(s.orb?.pi?.mark && o.pin && o.pin.at !== s.pin.at && dist(c, s.pin.was) <= EPS && !movedByHand(s) ? { orb: putThere(s.orb, o.pin) } : {}) };
    if (o.at) {
      const dx = o.at.x - c.x, dy = o.at.y - c.y;
      Object.assign(patch, { x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.poly ? { poly: s.poly.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : {}) });
    }
    // turned with its atoms: a lone pair's dots stay across its bond, a lobe keeps pointing along it
    if (o.axis) Object.assign(patch, pointShape({ ...s, ...patch }, o.axis));
    doc.updateShape(s.id, patch);
  }
  for (const id of gone) doc.removeShape(id);
  // orbitals on a structure turned in perspective are drawn for the angle they are seen at now
  followOrbitals(doc, before);
}

const isFlag = (s: Shape) => s.kind === 'symbol' && !!CHIRAL_FLAGS[s.symbol ?? ''];
const centreOf = (s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
/** A pin holding a chiral flag at `c` to one atom, without turning round it (as chiral-flag.ts flagPin). */
const atomPin = (doc: Doc, id: number, c: Vec): Pin => { const a = doc.atoms.get(id)!; return { on: 'atom', ref: [id], at: { x: c.x - a.x, y: c.y - a.y }, hand: 1, was: { x: c.x, y: c.y } }; };

/** The atom a chiral flag at `c` is stuck to: the nearest within reach whose structure has no other flag. */
function flagHome(doc: Doc, s: Shape, c: Vec): number | undefined {
  const reach = FLAG_REACH * doc.style.bondLength;
  const owned = new Set<number>();
  for (const o of doc.shapes.values()) if (o !== s && !o.hidden && !o.ole?.hidden && isFlag(o) && o.pin?.on === 'atom' && doc.atoms.has(o.pin.ref[0])) for (const k of doc.fragmentOf(o.pin.ref[0])) owned.add(k);
  let best: number | undefined, bestD = Infinity;
  for (const a of doc.atomsNear(c, reach)) { const d = dist(a, c); if (!a.multi && atomPickable(doc, a.id) && !owned.has(a.id) && d <= reach && d < bestD) { bestD = d; best = a.id; } }
  return best;
}

/** What is left of the structure deleted atom `id` was in (its atoms still in the drawing), from the bonds the change took away. */
function survivors(doc: Doc, id: number, before: ReadonlyMap<string, Entity | null>): number[] {
  const out = new Set<number>(), seen = new Set<number>([id]), todo = [id];
  const bondsWas = [...before].filter(([k, v]) => k[0] === 'b' && v).map(([, v]) => v as { a1: number; a2: number });
  while (todo.length) {
    const a = todo.pop()!;
    const next = [...bondsWas.flatMap((b) => (b.a1 === a ? [b.a2] : b.a2 === a ? [b.a1] : [])),
      ...(doc.atoms.has(a) ? (doc.adj.get(a) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === a ? b.a2 : b.a1; }) : [])];
    for (const n of next) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (doc.atoms.has(n)) out.add(n); else todo.push(n);
    }
  }
  return [...out];
}

/** Whether anything in the drawing is stuck to a structure (nothing to do otherwise). */
export function hasPins(doc: Doc): boolean {
  for (const r of doc.arrows.values()) if (r.pin) return true;
  for (const s of doc.shapes.values()) if (s.pin) return true;
  return false;
}

/**
 * A pin moved by `d` with what it holds, when every atom it is stuck to moved by `d` too (all of
 * them, given null): where it was put moves with it, so it isn't taken as moved by hand (and,
 * being further off its atoms than a hand may move it, let go).
 */
export function shiftPin<P extends Pin | undefined>(pin: P, d: Vec, moved: ReadonlySet<number> | null = null): P {
  if (!pin || (moved && !pin.ref.every((id) => moved.has(id)))) return pin;
  return { ...pin, was: { x: pin.was.x + d.x, y: pin.was.y + d.y } };
}

/** An arrow's pins moved by `d` with it (see shiftPin). */
export function shiftArrowPins(pin: Arrow['pin'], d: Vec, moved: ReadonlySet<number> | null = null): Arrow['pin'] {
  if (!pin) return pin;
  return { ...(pin.tail ? { tail: shiftPin(pin.tail, d, moved) } : {}), ...(pin.head ? { head: shiftPin(pin.head, d, moved) } : {}) };
}

/**
 * A pin carried by `f` (a turn, mirror image or uniform resize of the page, as Rotate, Flip and
 * Scale make) with what it holds, when every atom it is stuck to was carried by `f` too (all of
 * them, given null): where it was put goes with it, and the lengths it is measured in grow or
 * shrink with it, so it isn't taken as moved by hand (and let go, being further off its atoms
 * than a hand may move it), nor its atoms as turned over under it a second time.
 */
export function mapPin<P extends Pin | undefined>(pin: P, f: (p: Vec) => Vec, moved: ReadonlySet<number> | null = null): P {
  if (!pin || (moved && !pin.ref.every((id) => moved.has(id)))) return pin;
  const o = f({ x: 0, y: 0 });
  const lin = (v: Vec): Vec => sub(f(v), o);
  const ex = lin({ x: 1, y: 0 }), k = len(ex);
  if (!(k > 1e-12)) return pin;
  const mirror = cross(ex, lin({ x: 0, y: 1 })) < 0;
  const unit = (v: Vec): Vec => mul(lin(v), 1 / k);
  const out: Pin = { ...pin, was: f(pin.was), ...(pin.len !== undefined ? { len: pin.len * k } : {}) };
  if (pin.on === 'atom' && pin.ref.length < 2) {
    // (a point on an atom with nothing to measure by is held in points, along the page's own axes)
    out.at = lin(pin.at);
    if (pin.dir) out.dir = unit(pin.dir);
    // (and its directions in space along the page's axes and out of it)
    const flat = (v: number[]) => { const d = unit({ x: v[0], y: v[1] }); return [d.x, d.y, v[2]]; };
    if (pin.dir3) out.dir3 = flat(pin.dir3);
    if (pin.right3) out.right3 = flat(pin.right3);
  } else {
    if (pin.turn) out.turn = unit(pin.turn);
    if (mirror) {
      // a third atom turned over with it tells the mirror image by itself; without one the frame
      // keeps its way round, and the point and its direction go to the other side of the line
      if (pin.ref.length > 2) out.hand = -pin.hand;
      else { out.at = { x: pin.at.x, y: -pin.at.y }; if (pin.dir) out.dir = { x: pin.dir.x, y: -pin.dir.y }; }
      // (and out of the page: the axis found from the other two is the one a mirror turns round)
      const k = pin.ref.length > 2 ? 2 : 1, turned = (v: number[]) => v.map((q, i) => (i === k ? -q || 0 : q));
      if (pin.dir3) out.dir3 = turned(pin.dir3);
      if (pin.right3) out.right3 = turned(pin.right3);
    }
  }
  return out as P;
}

/** An arrow's pins carried by `f` with it (see mapPin). */
export function mapArrowPins(pin: Arrow['pin'], f: (p: Vec) => Vec, moved: ReadonlySet<number> | null = null): Arrow['pin'] {
  if (!pin) return pin;
  return { ...(pin.tail ? { tail: mapPin(pin.tail, f, moved) } : {}), ...(pin.head ? { head: mapPin(pin.head, f, moved) } : {}) };
}

/** Ids of atoms in pins, renamed (for a copy pasted with new ids); a pin naming an atom not copied is dropped. */
export function renamePin(pin: Pin | undefined, ids: Map<number, number>): Pin | undefined {
  if (!pin) return undefined;
  const ref = pin.ref.map((id) => ids.get(id));
  return ref.every((x) => x !== undefined) ? { ...pin, ref: ref as number[] } : undefined;
}

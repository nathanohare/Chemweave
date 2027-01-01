// The orbitals of a π system as one object (Chemistry ▸ Orbitals ▸ π Molecular Orbitals): a pair of
// lobes on every atom of the system, sized and shaded by the coefficients of one of its Hückel orbitals
// (huckel.ts). All its lobes are one group with one orbital number, like the orbitals of orbitals.ts, and
// each part's tag says what the object was asked for, so the energy level, the electrons, the values
// and the look can be changed later, and the lobes follow the structure as it is turned or changed.
//
// The orbital is drawn as lobes, plain or shaded as solids, or as one blended surface (pi-surface.ts), whose parts
// come after the lobes', which are then there with nothing to see.
//
// Lobes 2i and 2i + 1 are the two on the system's atom i, stuck to it (chem/pins.ts); an atom at a node has
// its two too, with nothing to see, and so has one whose lobes were deleted by hand, so the object always
// knows its atoms, in any file and any copy.

import { shapeOrder } from '../objects';
import { outsideValence, type Doc, type OrbitalTag, type PiTag, type Shape } from '../model';
import type { Vec } from '../geom';
import { compoundPathId, ORBITAL_LOBE, stepsBox, type GeoStep } from '../design/geo';
import { mix } from '../render/fills';
import { tint } from '../colours';
import { newGroupNumber } from '../group-numbers';
import { atomNormal, facingBond, inPerspective, outOfFrame } from './atom-frame';
import type { ParameterSet } from './huckel';
import { lobeAlong, lobeLength, lobeStart } from './lobe-3d';
import { angleOfDir, coversLabel, facingViewer, isUpper, labelGap, LOBE_PAINT, lobeByHand, lobeLine, lobeStyle, NEARER, newOrbitalId, offLabels, PHASE_COLOURS, phase, phaseInks, pinIn3d, shapeCentre, VEIL, sharedLook, type OrbitalLook, type OrbitalStyle } from './orbitals';
import type { V3 } from './perspective';
import { coefBox, coefShape, coefText, markText, movedByHand, placeCoefs, putThere, sheetOutlines, type CoefLabel } from './pi-labels';
import { MOST_SHEETS, piSurface, surfaceCovers, type SurfaceAtom, SHEET_EDGES } from './pi-surface';
import { bondKey, piSystems, solvePi, type PiSettings, type PiSolution, type PiSystem } from './pi-system';
import { makePin, shapeAxis } from './pins';

/** The `kind` of a π system's parts (OrbitalTag.kind). */
export const PI_KIND = 'pi';
export const isPiPart = (s: Pick<Shape, 'orb'>): boolean => s.orb?.kind === PI_KIND && !!s.orb.pi;

/** Whether a part is one of the blended surface's, not a lobe. */
export const isSheet = (s: Pick<Shape, 'orb'>): boolean => s.orb!.style === 'mo' && s.orb!.pi!.sheet !== undefined;

/** Whether a part is a coefficient written beside its atom, not a lobe. */
export const isMark = (s: Pick<Shape, 'orb'>): boolean => !!s.orb!.pi!.mark;
const isLobe = (s: Pick<Shape, 'orb'>): boolean => !isSheet(s) && !isMark(s);

/** The place in the system of the atom a lobe is on. */
const half = (s: Pick<Shape, 'orb'>): number => Math.floor(s.orb!.part / 2);

/** How the orbitals of a π system are shown. */
export interface PiLook {
  look: OrbitalLook;
  /** Lobes as in a line drawing (not set), in flat tones or with a light on them, or one blended surface. */
  style?: OrbitalStyle | 'mo';
  /** Perspective: nearer lobes are larger, and farther ones smaller. */
  near?: boolean;
  /** The sizes of the farthest and the nearest lobes, where not the usual ones (NEAR_SCALE). */
  scale?: [number, number];
  /** With no perspective, the size of every lobe as a share of `size`, where not 1. */
  all?: number;
  /** The π bonds under it are drawn as single bonds (Bond.sigma). */
  sigma?: boolean;
  colours?: [string, string];
  flip?: boolean;
  /** A blended surface's see-through amount, 0 to 1, when not the usual one. */
  clear?: number;
  /** The length of the largest lobe, in points. */
  size: number;
  /** Which orbital, from 0 for the lowest; −1 for the p orbitals before they mix. */
  level: number;
  /** The lobes face the viewer at their full length (PiTag.side); else they are drawn for the angle they are seen at. */
  side?: boolean;
  equal?: boolean;
  /** The gradient that shows each lobe's coefficient by its color; not set for lobes that all have the full one. */
  tone?: PiTone;
  /** The lobes start at the middle of the atoms, over their labels (PiTag.center). */
  center?: boolean;
  /** Lobes sized by coefficient: those shorter than this share of the largest are left out (PiTag.cut). */
  cut?: number;
  /** Which atoms have their coefficient written beside them (PiTag.coef). */
  coef?: PiTag['coef'];
  behind?: boolean;
  /** The line they are drawn with, in points (lobeLine). */
  line?: number;
}

/** A gradient over the lobes' coefficients: gray and see-through at its low end, the phases' full color at its high end. */
export interface PiTone {
  /** From the orbital's smallest coefficient to its largest; else from 0 to `at`. */
  relative?: boolean;
  /** The coefficient at the high end of one that is the same for every orbital. */
  at: number;
  /** How saturated and how see-through (0 to 1) the lobes are at each end. */
  lowSaturation: number;
  lowClear: number;
  highSaturation: number;
  highClear: number;
}
/** The gradient as it starts: the full color at a coefficient of 0.74 (maintainer, 2026-12-31), since few π orbitals have one near 1. */
export const PI_TONE: PiTone = { at: 0.74, lowSaturation: 0, lowClear: 0.7, highSaturation: 1, highClear: 0 };
/** The most see-through a lobe of the gradient can be, and the smallest coefficient its high end can be at. */
export const MOST_CLEAR = 0.95, LEAST_TOP = 0.05;
const soundTone = (t: PiTone): PiTone => {
  const at = (v: number, usual: number, lo: number, hi: number) => round(Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : usual, 1e4);
  return { ...(t.relative ? { relative: true } : {}), at: at(t.at, PI_TONE.at, LEAST_TOP, 1), lowSaturation: at(t.lowSaturation, PI_TONE.lowSaturation, 0, 1), highSaturation: at(t.highSaturation, PI_TONE.highSaturation, 0, 1), lowClear: at(t.lowClear, PI_TONE.lowClear, 0, MOST_CLEAR), highClear: at(t.highClear, PI_TONE.highClear, 0, MOST_CLEAR) };
};

/**
 * How the first π system's orbitals of a session are drawn (the size in bond lengths). Its lobes are of one size and show
 * their coefficients by how saturated they are. Sized by
 * coefficient, those under 30% of the largest are left out, and their coefficients written instead: about where a blended
 * surface ends too, and the end carbons of the linear polyenes up to octatetraene (35% in their lowest orbital) keep their lobes.
 */
export const PI_START: Omit<PiLook, 'level'> = { look: 'colour', style: 'matte', tone: PI_TONE, size: 0.8, equal: true, side: true, cut: 0.3, coef: 'left' };
/** The largest cutoff. */
export const MOST_CUT = 0.9;

/** How the next π system's orbitals start, after one was changed to `look`: the same way (one from before there was a cutoff says nothing of it). */
export function nextStart(was: Omit<PiLook, 'level'>, look: PiLook, bondLength: number): Omit<PiLook, 'level'> {
  const { level: _, ...rest } = look;
  return { ...rest, cut: look.cut ?? was.cut, coef: look.coef ?? was.coef, size: look.size / bondLength };
}

/** Changes to how one is shown: lobes or one blended surface, and one limit of the perspective without the other. */
export type PiPatch = Omit<Partial<PiLook>, 'tone'> & { /** What changes of the gradient (undefined: none any more). */ tone?: Partial<PiTone>; blended?: boolean; far?: number; nearest?: number };

/** A π system's object read back from its parts. */
export interface PiObject {
  parts: Shape[];
  look: PiLook;
  /** Its atoms, in order; one no longer in the drawing (or that its lobes were taken off) is undefined. */
  atoms: (number | undefined)[];
  c: number[];
  settings: PiSettings;
  part: boolean;
}

/** The lobes too small to be told from a node. */
const NODE = 0.02;
/** A lobe's length as a share of the largest: by its coefficient, or the same for all. */
const share = (c: number, top: number, equal: boolean | undefined): number => (Math.abs(c) < 1e-6 ? 0 : equal ? 1 : Math.abs(c) / top);

export function readPi(parts: Shape[]): PiObject | null {
  const own = parts.filter(isPiPart), lobes = own.filter(isLobe);
  if (!lobes.length) return null;
  const n = Math.max(...lobes.map((s) => half(s))) + 1;
  // (a damaged tag's huge part number is no list of that many atoms)
  if (n > own.length * 2 + 8) return null;
  const atoms: (number | undefined)[] = Array(n).fill(undefined), c: number[] = Array(n).fill(0);
  const set = new Map<number, { e?: number; h?: number }>(), t = lobes[0].orb!, p0 = t.pi!;
  for (const s of lobes) {
    const i = half(s), p = s.orb!.pi!;
    c[i] = p.c;
    if (s.pin?.on !== 'atom') continue;
    atoms[i] = s.pin.ref[0];
    if (p.e !== undefined || p.h !== undefined) set.set(s.pin.ref[0], { ...(p.e !== undefined ? { e: p.e } : {}), ...(p.h !== undefined ? { h: p.h } : {}) });
  }
  const top = Math.max(...c.map(Math.abs)) || 1;
  // (the length most of them have: one lobe resized by hand doesn't say it for the others)
  // (a surface was drawn for a length: scaled with its structure, it is another)
  const sizes = own.flatMap((s) => { const p = s.orb!.pi!, k = share(p.c, top, p0.equal) * scaleOf(p0, p.d); return !shows(s) ? [] : isSheet(s) ? (p.size && p.w ? [p.size * (Math.abs(1 - (s.x2 - s.x1) / p.w) < 1e-3 ? 1 : (s.x2 - s.x1) / p.w)] : []) : k > NODE ? [lobeLength(s) / k] : []; }).filter((v) => v > 0.1 && v < 2000).sort((a, b) => a - b), size = sizes[sizes.length >> 1];
  const bonds = new Map<string, number>();
  for (const [i, j, k] of p0.k ?? []) { const a = atoms[i], b = atoms[j]; if (a !== undefined && b !== undefined) bonds.set(bondKey(a, b), k); }
  return {
    parts: own, atoms, c, part: !!p0.part,
    look: { look: (['shaded', 'solid', 'colour', 'outline'].includes(t.look) ? t.look : 'shaded') as OrbitalLook, ...(t.style ? { style: t.style } : {}), ...(p0.near ? { near: true } : {}), ...(p0.scale ? { scale: p0.scale } : {}), ...(p0.all !== undefined ? { all: p0.all } : {}), ...(p0.sigma ? { sigma: true } : {}), ...(p0.clear !== undefined ? { clear: p0.clear } : {}), ...(t.colours ? { colours: t.colours } : {}), ...(t.flip ? { flip: true } : {}), size: size || 20, level: p0.level, ...(p0.side ? { side: true } : {}), ...(p0.equal ? { equal: true } : {}), ...(p0.tone !== undefined ? { tone: toneRead(p0) } : {}), ...(p0.center ? { center: true } : {}), ...(p0.cut !== undefined ? { cut: p0.cut } : {}), ...(p0.coef ? { coef: p0.coef } : {}), ...(t.behind ? { behind: true } : {}) },
    settings: { ...(set.size ? { atoms: set } : {}), ...(bonds.size ? { bonds } : {}), ...(p0.electrons !== undefined ? { electrons: p0.electrons } : {}), ...(p0.set ? { set: p0.set as ParameterSet } : {}) },
  };
}

/** Whether a lobe is left out for its coefficient: at a node, or below the cutoff of lobes sized by coefficient. */
const tooSmall = (c: number, top: number, look: Pick<PiLook, 'equal' | 'cut'>): boolean => { const k = share(c, top, look.equal); return k <= NODE || (!look.equal && k < (look.cut ?? 0) - 1e-6); };

/** Whether a part has a lobe to see (one at a node has none, and nor has a coefficient written in its place). */
export const shows = (s: Pick<Shape, 'lineWidth' | 'filled'>): boolean => s.lineWidth !== 0 || !!s.filled;

/** The selected parts of orbital objects that get no selection tint of their own, so the object can still be seen under it: the light on a blended surface whose silhouette is selected too, and parts with nothing to see (an atom at a node). */
export function untinted(doc: Doc, ids: ReadonlySet<number>): Set<number> {
  const out = new Set<number>(), seen = new Set<string>(), parts: Shape[] = [];
  const key = (s: Shape, sheet?: number) => `${s.orb!.id}|${sheet ?? ''}`;
  for (const id of ids) {
    const s = doc.shapes.get(id);
    if (!s || !isPiPart(s)) continue;
    parts.push(s);
    if (shows(s)) { seen.add(key(s)); if (isSheet(s)) seen.add(key(s, s.orb!.pi!.sheet)); }
  }
  for (const s of parts) {
    const sheet = isSheet(s) ? s.orb!.pi!.sheet! : 0, edge = sheet % SHEET_EDGES;
    if (shows(s) ? edge > 0 && seen.has(key(s, sheet - edge)) : seen.has(key(s))) out.add(s.id);
  }
  return out;
}

/** Take off the line or fill that a command gave to the parts with nothing to see (every part of a selected object outlined): an atom at a node shows none, nor does a coefficient. */
export function clearNodes(doc: Doc, parts: Shape[]): void {
  const top = Math.max(...parts.map((s) => Math.abs(s.orb?.pi?.c ?? 0))) || 1;
  const blended = parts.some((s) => isSheet(s));
  for (const s of parts) if (isPiPart(s) && shows(s) && (s.orb!.pi!.off || isMark(s) || (!isSheet(s) && (blended || tooSmall(s.orb!.pi!.c, top, s.orb!.pi!))))) doc.updateShape(s.id, { filled: false, lineWidth: 0, pattern: undefined, shadow: undefined });
}

/** The orbitals of the object's own atoms as the structure is now; null when they are no π system any more. */
export function solutionOf(doc: Doc, o: PiObject): PiSolution | null {
  const ids = o.atoms.filter((a): a is number => a !== undefined && doc.atoms.has(a));
  if (ids.length !== o.atoms.length) return null;
  const got = piSystems(doc, ids, true);
  const s = typeof got === 'string' ? undefined : got.find((x) => x.atoms.length === ids.length && x.atoms.every((a) => ids.includes(a.id)));
  return s ? solvePi(inOrder(s, ids), o.settings) : null;
}

/** A system with its atoms in this order. */
function inOrder(s: PiSystem, ids: number[]): PiSystem {
  const from = ids.map((id) => s.atoms.findIndex((a) => a.id === id)), to = new Map(from.map((k, i) => [k, i]));
  return { ...s, atoms: from.map((k) => s.atoms[k]), bonds: s.bonds.map((b) => ({ ...b, a: to.get(b.a)!, b: to.get(b.b)! })) };
}

/** The coefficients shown for a level: an orbital's, or one p orbital on each atom. */
export const coefficients = (s: PiSolution, level: number): number[] => (level < 0 ? s.system.atoms.map(() => 1) : s.result.orbitals[Math.min(level, s.result.orbitals.length - 1)].c);

/** Which way the p orbital of each atom points, all on the same side of the system; toward the reader for a flat drawing. */
function normalsOf(doc: Doc, atoms: number[], held?: (id: number) => V3 | null): V3[] {
  if (!atoms.some((id) => inPerspective(doc, id))) return atoms.map(() => [0, 0, 1]);
  // (where nothing tells the plane, as at ethylene, the way they were held as the structure was turned)
  const own = atoms.map((id) => atomNormal(doc, id)), alone = !own.some((n) => n), ns = alone ? atoms.map((id) => held?.(id) ?? facingBond(doc, id)) : own, at = new Map(atoms.map((id, i) => [id, i]));
  const done = new Set<number>(), out: V3[] = [];
  // (from one whose own bonds say it, before those that take it from their neighbors)
  for (const from of [...atoms.keys()].sort((a, b) => Number(!ns[a]) - Number(!ns[b]) || a - b)) {
    if (done.has(from)) continue;
    done.add(from);
    out[from] = ns[from] ?? out.find((n) => n) ?? [0, 0, 1];
    for (const todo = [from]; todo.length;) {
      const i = todo.pop()!;
      for (const n of doc.neighbors(atoms[i])) {
        const j = at.get(n.id);
        if (j === undefined || done.has(j)) continue;
        done.add(j);
        const v = ns[j] ?? out[i];
        out[j] = dot(v, out[i]) < 0 ? neg(v) : v;
        todo.push(j);
      }
    }
  }
  return out;
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const neg = (a: V3): V3 => [-a[0] || 0, -a[1] || 0, -a[2] || 0];

/** The least angle, in degrees, between a system's lobes and its bonds on a flat drawing: nearer than this they would be read as σ orbitals. */
const CLEAR = 30;

/**
 * Up the page, or slanted from it by as little as keeps `CLEAR` from all of these lines (of a system that runs up the page).
 * Never level: lobes drawn sideways would be read as lying in the plane of the molecule.
 */
function slanted(lines: readonly Vec[]): V3 {
  const from = lines.map((d) => (Math.atan2(d.x, -d.y) * 180) / Math.PI);
  let best = 0, most = -1;
  for (const deg of [0, 15, -15, 30, -30, 45, -45, 60, -60]) {
    // (the angle between two lines, 0 to 90)
    const gap = Math.min(...from.map((f) => { const t = ((((deg - f) % 180) + 180) % 180); return Math.min(t, 180 - t); }));
    if (gap > most + 0.5) { most = gap; best = deg; }
    if (gap > CLEAR - 0.5) break;
  }
  const r = (best * Math.PI) / 180;
  return best ? [round(Math.sin(r), 1e6), round(-Math.cos(r), 1e6), 0] : [0, -1, 0];
}

/**
 * The way lobes that face the viewer start on a flat drawing: up the page, as textbooks draw them. Atoms on one line
 * with nothing drawn beside them (ethylene) have theirs at right angles to it, and a chain or a double bond (a ketone's, an enone's) that
 * runs up the page has them slanted off it (`slanted`). `bare`: as for atoms on one line, whatever is bonded to them.
 */
function upright(doc: Doc, atoms: readonly number[], bare = false): V3 {
  const at = atoms.flatMap((id) => doc.atoms.get(id) ?? []), mx = at.reduce((t, a) => t + a.x, 0) / at.length, my = at.reduce((t, a) => t + a.y, 0) / at.length;
  let xx = 0, yy = 0, xy = 0;
  for (const a of at) { const x = a.x - mx, y = a.y - my; xx += x * x; yy += y * y; xy += x * y; }
  // (how far the atoms reach along their longest way and across it, squared)
  const spread = Math.hypot(xx - yy, 2 * xy), long = (xx + yy + spread) / 2, across = (xx + yy - spread) / 2;
  if (across < 1e-4 * long) {
    const way = Math.atan2(2 * xy, xx - yy) / 2, c = Math.cos(way), s = Math.sin(way);
    // (a ketone's other bonds show the plane it is in: across its C=O the lobes would seem to lie in that plane, not to stand on it)
    const bent = !bare && at.some((a) => doc.neighbors(a.id).some((n) => Math.abs((n.x - a.x) * s - (n.y - a.y) * c) > 0.1 * Math.hypot(n.x - a.x, n.y - a.y)));
    if (bent) return slanted([{ x: c, y: s }]);
    const x = round(Math.sin(way), 1e6), y = round(-Math.cos(way), 1e6);
    return y > 0.01 || (y > -0.01 && x < 0) ? [-x || 0, -y || 0, 0] : [x, y, 0];
  }
  const own = new Set(atoms), ring = atoms.reduce((t, id) => t + doc.neighbors(id).filter((n) => own.has(n.id)).length, 0) / 2 >= atoms.length;
  const lines: Vec[] = [];
  let along = false;
  for (const id of atoms) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
    if (b.a1 !== id || !own.has(b.a2)) continue;
    const d = { x: q.x - p.x, y: q.y - p.y };
    lines.push(d);
    // (an enone's or an aldehyde's upright C=O: a ring's own bonds are seen for what they are with its lobes up the page, as textbooks draw benzene)
    along ||= b.order > 1 && Math.abs(d.x) < Math.sin(((CLEAR - 0.5) * Math.PI) / 180) * Math.hypot(d.x, d.y) && !doc.ringThroughBond(bid);
  }
  // (squared, an s-cis diene is 0.3 as wide as it is long; one that runs up the page is slanted off the line it runs along too: up
  // that, each lobe would lie over the next atom's)
  const upPage = !ring && across < 0.4 * long && yy > xx, way = Math.atan2(2 * xy, xx - yy) / 2;
  if (upPage) lines.push({ x: Math.cos(way), y: Math.sin(way) });
  return upPage || along ? slanted(lines) : [0, -1, 0];
}

/** Whether this direction is at right angles to the line that all of these atoms are on. */
function squareTo(doc: Doc, atoms: readonly number[], u: V3): boolean {
  const [a, ...rest] = atoms.map((id) => doc.atoms.get(id)!);
  return rest.every((b) => Math.abs((b.x - a.x) * u[0] + (b.y - a.y) * u[1]) < 0.01 * Math.hypot(b.x - a.x, b.y - a.y));
}

/** An atom and those it is joined to by a run of double, triple and aromatic bonds. */
function joinedByPi(doc: Doc, atom: number): number[] {
  const out = new Set(doc.atoms.has(atom) ? [atom] : []);
  // bounded: each atom is put in the set once
  for (const id of out) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.order > 1 && !outsideValence(b)) { out.add(b.a1); out.add(b.a2); }
  }
  return [...out];
}

/**
 * Which way a p orbital starts on a flat drawing, in degrees clockwise from up: the way all of its π system's do, so that they
 * are drawn parallel. Up the page, as textbooks draw them, unless the system runs up the page: along its bonds they would be read as σ orbitals.
 */
export function pageAngle(doc: Doc, atom: number): number {
  const got = doc.atoms.has(atom) ? piSystems(doc, [atom]) : 'none';
  // (an allene's or a ketene's, which the reader takes no π system from: the atoms joined to this one by double and triple bonds.
  // Any other it refuses, a ring on a metal, starts up the page: its Kekulé bonds would each give a way of their own)
  if (typeof got === 'string' && got !== 'cumulated') return 0;
  const atoms = typeof got === 'string' ? joinedByPi(doc, atom) : got[0].atoms.map((a) => a.id);
  // (nor a phenyl ring beside the cumulene, PhNCO's, for the same reason: only the run with the cumulated atom in it)
  const doubles = (id: number) => (doc.adj.get(id) ?? []).filter((bid) => { const b = doc.bonds.get(bid)!; return b.order >= 2 && !outsideValence(b); }).length;
  if (typeof got === 'string' && !atoms.some((id) => doubles(id) > 1)) return 0;
  if (atoms.length < 2) return 0;
  // (a ketene's two π bonds are in planes at right angles to each other: neither is the one its other bonds show)
  const u = upright(doc, atoms, typeof got === 'string');
  // (at right angles to a double bond on its own only where that is nearer to level: else a p orbital stands up the page)
  return Math.abs(u[0]) > Math.abs(u[1]) || !squareTo(doc, atoms, u) ? angleOfDir({ x: u[0], y: u[1] }) : 0;
}

/** In perspective, the sizes of the farthest and the nearest lobes, as shares of the size in the middle: enough to show the depth without distorting the orbital. */
export const NEAR_SCALE: [number, number] = [0.8, 1.1];
/** The least and the most a lobe can be scaled to. */
export const LOBE_SCALES: [number, number] = [0.5, 1.5];
/** How large a lobe is drawn: in perspective for how near the reader it is (depths), its usual size in the middle, or as near that as leaves a slope on both sides; else as all are. */
const scaleOf = (o: Pick<PiLook, 'near' | 'scale' | 'all'>, d = 0): number => {
  if (!o.near) return o.all ?? 1;
  const [far, near] = o.scale ?? NEAR_SCALE, quarter = (near - far) / 4, mid = Math.max(far + quarter, Math.min(near - quarter, 1));
  return mid + (d < 0 ? mid - far : near - mid) * d;
};

/**
 * How near the reader each atom is, from −1 to 1: all of the way in a molecule two or more bonds deep. On a flat
 * drawing whose lobes face the viewer (`side`: which way they point) the page is taken for the molecule seen from a little above, so the atoms lower on it are the nearer.
 */
function depths(doc: Doc, atoms: number[], side: V3 | false): { z: number[]; d: number[]; deepness: number } {
  const at = atoms.map((id) => doc.atoms.get(id)!), z = at.map((a) => (side ? -(a.x * side[0] + a.y * side[1]) : a.depth ?? 0)), lo = Math.min(...z), hi = Math.max(...z), mid = (lo + hi) / 2;
  const deep = Math.max((hi - lo) / 2, doc.style.bondLength);
  return { deepness: deep, z: z.map((v) => v - mid), d: z.map((v) => round((v - mid) / deep, 100)) };
}

type Outline = { geo: string; box: ReturnType<typeof stepsBox>; paths: Vec[][] } | null;
interface SheetShapes { end: 0 | 1; phase: 0 | 1; edges: Outline[] }
/** The last surfaces worked out: the same one is asked for at every step of a drag, wherever the molecule is on the page. */
const surfaces = new Map<string, SheetShapes[]>();
/** A surface's outlines as freeforms, each with its box (none for an edge that isn't there). */
function surfaceOf(atoms: SurfaceAtom[], size: number, ends: readonly (0 | 1)[]): SheetShapes[] {
  const key = JSON.stringify([atoms.map((a) => [...a.at, ...a.up, a.c]), size, ends.length]);
  let got = surfaces.get(key);
  if (got) { surfaces.delete(key); surfaces.set(key, got); return got; }
  got = piSurface(atoms, size, ends).map(({ end, phase, edges }) => ({ end, phase, edges: edges.map((paths): Outline => {
    if (!paths.length) return null;
    const box = stepsBox(paths.flatMap((l) => l.map((p) => ['L', p.x, p.y] as GeoStep)));
    return { geo: compoundPathId(paths, box), box, paths };
  }) }));
  surfaces.set(key, got);
  if (surfaces.size > 24) surfaces.delete(surfaces.keys().next().value!);
  return got;
}

/** What a π system's object is made of. */
interface Made { /** The coefficients written until now, by atom, and those of them typed over by hand. */ marks?: ReadonlyMap<number, Shape>; typed?: ReadonlySet<number>; /** Parts deleted by hand, as `atom|end`, `s|sheet` or `m|atom`. */ off?: ReadonlySet<string>; atoms: number[]; c: number[]; look: PiLook; up: V3[]; settings: PiSettings; part: boolean; id: number }

/** A part to draw: its atom, and how near the reader it is. */
interface Part { atom: number; shape: Omit<Shape, 'id'>; depth: number }

/** The parts, from the back to the front, each with its atom. */
function partsOf(doc: Doc, made: Made): Part[] {
  // (drawn, cut off and written from the values the tags keep, or a later look at those could come out the other way)
  const m: Made = { ...made, c: made.c.map((v) => round(v, 1e4)) };
  const top = Math.max(...m.c.map(Math.abs)) || 1, look = { ...m.look, line: lobeLine(doc) }, place = new Map(m.atoms.map((a, i) => [a, i]));
  const k = [...(m.settings.bonds ?? [])].flatMap(([key, v]) => { const [a, b] = key.split('-').map(Number); const i = place.get(a), j = place.get(b); return i === undefined || j === undefined ? [] : [[i, j, v]]; });
  // (seen from straight above on a flat drawing they stay behind it, so its labels can be read)
  const deep = m.atoms.some((id) => inPerspective(doc, id)), level = !!look.side && !deep, { z, d, deepness } = depths(doc, m.atoms, level && m.up[0]), solid = look.style === '3d', o = doc.atoms.get(m.atoms[0])!, ends = look.side || deep ? [0, 1] as const : [0] as const;
  // (lobes facing the viewer are laid in the page: the way they start on a flat drawing where they point straight at the reader)
  const start = look.side && deep && look.style !== 'mo' ? upright(doc, m.atoms) : null, laid = (v: V3): V3 => (!start ? v : Math.hypot(v[0], v[1]) > 0.02 ? facingViewer(v) : v[2] < 0 ? neg(start) : start);
  // (worked out about the first atom, so the same surface is the same wherever on the page it is)
  const sites = look.style === 'mo' ? m.atoms.map((id, i): SurfaceAtom => { const a = doc.atoms.get(id)!; return { at: [round(a.x - o.x, 1e3), round(a.y - o.y, 1e3), round(z[i] - z[0], 1e3)], up: laid(m.up[i]).map((v) => round(v, 1e6)) as V3, c: round(m.c[i], 1e4) }; }) : [], sheets = sites.length ? surfaceOf(sites, round(look.size, 1e3), ends) : [];
  // (lobes in its place where it is too small or large to be worked out)
  const blended = sheets.length > 0;
  const toned = look.tone && toneTags(look.tone, m.c);
  const tag = (extra: Partial<PiTag>, c: number, mine?: { e?: number; h?: number }): PiTag => ({
    level: look.level, c: round(c, 1e4), ...(look.side ? { side: true } : {}), ...(look.equal ? { equal: true } : {}), ...(look.tone ? toned : {}), ...(look.center ? { center: true } : {}), ...(look.cut !== undefined ? { cut: round(look.cut, 1e4) } : {}), ...(look.coef ? { coef: look.coef } : {}), ...(look.near ? { near: true } : {}), ...(look.scale ? { scale: look.scale } : {}), ...(look.all !== undefined && look.all !== 1 ? { all: look.all } : {}), ...(look.sigma ? { sigma: true } : {}), ...(look.clear !== undefined ? { clear: round(look.clear, 100) } : {}), ...(m.part ? { part: true } : {}), ...extra,
    ...(mine?.e !== undefined ? { e: mine.e } : {}), ...(mine?.h !== undefined ? { h: mine.h } : {}), ...(k.length ? { k } : {}), ...(m.settings.electrons !== undefined ? { electrons: m.settings.electrons } : {}), ...(m.settings.set ? { set: m.settings.set } : {}),
  });
  const orbOf = (part: number, up: V3, front: boolean, pi: PiTag): OrbitalTag => ({ kind: PI_KIND, look: look.look, ...(look.style ? { style: look.style } : {}), ...(look.flip ? { flip: true } : {}), ...(look.colours ? { colours: look.colours } : {}), part, id: m.id, up: up.map((v) => round(v, 1e6)), ...(look.behind ? { behind: true } : front ? { front: true } : {}), pi });
  const out: Part[] = [], outlines: Vec[][] = [];
  m.atoms.forEach((atom, i) => {
    const a = doc.atoms.get(atom)!, up = m.up[i], full = look.size * share(m.c[i], top, look.equal), gap = look.center ? () => doc.style.lineWidth : labelGap(doc, atom);
    for (const end of [0, 1] as const) {
      // (drawn from the back by their atoms, on each side of the molecule: a long lobe is no nearer than a short one beside it)
      // (in perspective by its own distance: of the two on an atom, the one toward the reader is the nearer)
      const way = end ? neg(up) : up, dir = laid(way), near = deep ? Math.max(-1, Math.min(1, round(d[i] + (way[2] * full) / 2 / deepness, 100))) : d[i], len = full * scaleOf(look, near), off = !!m.off?.has(`${atom}|${end}`), seen = !blended && !off && !tooSmall(m.c[i], top, look);
      const orb = orbOf(2 * i + end, up, deep ? way[2] > NEARER : level && isUpper(up[1], !end), tag({ ...(off ? { off: true } : {}), ...(solid || look.near ? { d: near } : {}) }, m.c[i], m.settings.atoms?.get(atom)));
      if (seen) orb.gap = round(lobeStart(dir, gap), 1e6);
      const at = seen && lobeAlong(a, dir, len, gap);
      if (at && !look.center && !look.behind && deep && orb.front && coversLabel(doc, atom, at)) orb.veil = true;
      const shape = at ? { ...at, ...paint(look, orb) } : { ...nothing(a), ...(blended && look.side ? { rot: lobeAlong(a, way, 1).rot } : {}) };
      out.push({ atom, shape: { ...shape, orb: seen && !look.center && !deep ? offLabels(doc, atom, { ...shape, orb }).orb! : orb }, depth: lobeDepth(z[i], way, look.size) });
    }
  });
  if (blended) {
    const up = m.up[0];
    // (the side toward the reader last; facing the viewer on a flat drawing, seen from a little above, that is the upper one)
    const toward = level ? m.atoms.length : m.up.reduce((t, u) => t + u[2], 0);
    for (const { end, phase, edges } of sheets) edges.forEach((found, edge) => {
      const sheet = (2 * end + phase) * SHEET_EDGES + edge, dir = end ? -toward : toward, off = !!m.off?.has(`s|${sheet}`);
      if (!found && !off) return;
      const box = off || !found ? null : found.box;
      if (box && !edge) for (const l of found!.paths) outlines.push(l.map((p) => ({ x: o.x + p.x, y: o.y + p.y })));
      const orb = orbOf(2 * m.atoms.length + sheet, up, (deep || level) && dir / m.atoms.length > NEARER, tag({ ...(off ? { off: true } : {}), sheet, ...(box ? { size: round(look.size, 1e3), w: round(box.x2 - box.x1, 1e3) } : {}) }, m.c[0]));
      const shape: Omit<Shape, 'id'> = box ? { kind: 'geo', geo: found!.geo, x1: o.x + box.x1, y1: o.y + box.y1, x2: o.x + box.x2, y2: o.y + box.y2, ...paint(look, orb) } : nothing(o);
      out.push({ atom: m.atoms[0], shape: { ...shape, orb }, depth: (dir > 0 ? 1e6 : -1e6) + sheet });
    });
  }
  // (the numbers over everything, so that they can be read)
  for (const { atom, i, shape, at } of coefParts(doc, m, blended ? surfaceCovers(sites, round(look.size, 1e3)) : null, out, outlines)) {
    const { behind: _, ...orb } = orbOf(2 * m.atoms.length + MOST_SHEETS + i, m.up[i], true, tag({ mark: true, ...(at ? { at } : {}), ...(shape.text ? {} : { off: true }) }, m.c[i]));
    out.push({ atom, depth: 2e6 + i, shape: { ...shape, orb: { ...orb, front: true } } });
  }
  out.sort((p, q) => p.depth - q.depth || p.shape.orb!.part - q.shape.orb!.part);
  if (deep && !blended) out.filter(({ shape }) => isLobe(shape) && shows(shape)).forEach(({ shape }, i) => { shape.orb!.pi!.rank = i; });
  return out;
}

/** The lobes to see, each with its atom. */
const seenLobes = (parts: { atom?: number; shape: Omit<Shape, 'id'> }[]) => parts.filter(({ shape }) => shows(shape)).map(({ atom, shape }) => ({ ...shape, on: atom }));

/** The coefficients to write beside the atoms: of those with nothing drawn for theirs, or all. `covered`: whether a blended surface is over each. One deleted by hand keeps its place, with nothing to see. */
function coefParts(doc: Doc, m: Made, covered: boolean[] | null, drawn: Part[], outlines: Vec[][]): { atom: number; i: number; shape: Omit<Shape, 'id'>; at?: PiTag['at'] }[] {
  // (a number there wasn't before is written as the others are, where they are all alike)
  const format = (s: Shape) => JSON.stringify({ ...s.text!.runs[0], text: '' }), others = [...m.marks?.values() ?? []], like = others.length && others.every((s) => format(s) === format(others[0])) ? others[0] : undefined;
  const top = Math.max(...m.c.map(Math.abs)) || 1, { look } = m, labels: (CoefLabel & { i: number; shape: Omit<Shape, 'id'>; tag?: PiTag['at'] })[] = [], none: { atom: number; i: number; shape: Omit<Shape, 'id'> }[] = [];
  m.atoms.forEach((atom, i) => {
    const a = doc.atoms.get(atom)!;
    if (m.off?.has(`m|${atom}`)) { none.push({ atom, i, shape: { ...nothing(a), geo: 'rect' } }); return; }
    // (the p orbitals before they mix have none; an atom whose lobes were deleted by hand is left out for that, not for its coefficient)
    if (look.level < 0 || (look.coef !== 'all' && !covered && m.off?.has(`${atom}|0`) && m.off.has(`${atom}|1`))) return;
    if (look.coef !== 'all' && !(look.coef === 'left' && (covered ? !covered[i] : (!look.equal || !!look.tone) && tooSmall(m.c[i], top, look)))) return;
    const was = m.marks?.get(atom), c = was && shapeCentre(was);
    const text = coefText(look.flip ? -m.c[i] : m.c[i]), fixed = !!was && movedByHand(was);
    // (what was typed over it by hand stays, and so does the format of a number that is still the same)
    const shape = was?.text && (m.typed?.has(atom) || markText(was) === text) ? coefBox(doc, was.text) : coefShape(doc, text, was ?? like);
    labels.push({ atom, i, shape, fixed, ...(c ? { was: { x: c.x - a.x, y: c.y - a.y } } : {}), ...(fixed ? { tag: was.orb!.pi!.at } : {}) });
  });
  const place = placeCoefs(doc, labels, m.atoms, covered ? [] : seenLobes(drawn), outlines, m.id);
  return [...labels.map(({ atom, i, shape: s, tag }, k) => ({ atom, i, at: tag, shape: { ...s, x1: place[k].x + s.x1, y1: place[k].y + s.y1, x2: place[k].x + s.x2, y2: place[k].y + s.y2 } })), ...none];
}
const round = (v: number, k: number): number => Math.round(v * k) / k || 0;

/** The part of an atom at a node: a speck with no line and no fill. */
const nothing = (a: Vec): Omit<Shape, 'id'> => ({ kind: 'geo', geo: ORBITAL_LOBE, x1: a.x - 0.05, y1: a.y - 0.05, x2: a.x + 0.05, y2: a.y + 0.05, filled: false, lineWidth: 0 });

/** The paint of a part, by its place in the object and the sign of its coefficient. */
function paint(look: Pick<PiLook, 'look' | 'colours' | 'flip' | 'style' | 'clear' | 'line'>, orb: OrbitalTag): Partial<Shape> {
  const pi = orb.pi!;
  if (orb.style === 'mo' && pi.sheet !== undefined) return sheetPaint(look, pi.sheet, !!orb.front);
  const p = phase({ ...look, style: lobeStyle(look.style) }, (pi.c > 0) === (orb.part % 2 === 0) ? 0 : 1);
  // (the farther a solid lobe, the paler)
  const far = orb.style === '3d' && pi.d !== undefined && pi.d < 0 && p.fillColor ? { ...p, fillColor: tint(p.fillColor, -0.3 * pi.d), color: tint(p.color!, -0.3 * pi.d) } : p, gray = 1 - toneOf(pi).saturation, clear = seeThrough(orb);
  return { ...far, ...(gray && look.look === 'colour' ? { fillColor: mix(far.fillColor!, grayOf(far.fillColor!), gray), color: mix(far.color!, grayOf(far.color!), gray) } : {}), ...(clear ? { transparency: clear, lineTransparency: Math.max(far.lineTransparency ?? 0, clear) } : {}) };
}

/** The gradient as the tag keeps it, and back. */
const toneRead = (p: PiTag): PiTone => { const [lowSaturation, lowClear, highSaturation, highClear] = p.ends ?? []; return { ...PI_TONE, ...(p.rel ? { relative: true, ...(p.top !== undefined ? { at: p.top } : {}) } : { at: p.tone![1] }), ...(p.ends ? { lowSaturation, lowClear, highSaturation, highClear } : {}) }; };
function toneTags(t: PiTone, c: number[]): Pick<PiTag, 'tone' | 'rel' | 'top' | 'ends'> {
  const all = c.map(Math.abs), ends = [t.lowSaturation, t.lowClear, t.highSaturation, t.highClear], usual = [PI_TONE.lowSaturation, PI_TONE.lowClear, PI_TONE.highSaturation, PI_TONE.highClear];
  return { tone: t.relative ? [round(Math.min(...all), 1e4), round(Math.max(...all), 1e4)] : [0, t.at], ...(t.relative ? { rel: true, ...(t.at !== PI_TONE.at ? { top: t.at } : {}) } : {}), ...(ends.some((v, i) => v !== usual[i]) ? { ends } : {}) };
}
/** How saturated and how see-through a lobe is, by where its coefficient is on the gradient (all of one size are at its high end). */
function toneOf(pi: PiTag): { saturation: number; clear: number } {
  if (!pi.tone) return { saturation: 1, clear: 0 };
  const [low, high] = pi.tone, k = high - low < 1e-4 ? 1 : Math.max(0, Math.min(1, (Math.abs(pi.c) - low) / (high - low))), t = toneRead(pi), at = (a: number, b: number) => a + (b - a) * k;
  return { saturation: at(t.lowSaturation, t.highSaturation), clear: at(t.lowClear, t.highClear) };
}
/** The gray that is as light as a color. */
const grayOf = (c: string): string => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), v = Math.round(0.299 * r + 0.587 * g + 0.114 * b).toString(16).padStart(2, '0'); return `#${v}${v}${v}`; };
/** How see-through a lobe is: the more so the smaller a coefficient its color shows, and where it is over the atoms' labels (on both sides where the color says how large the coefficient is, so that the two look alike). */
export function seeThrough(orb: OrbitalTag): number | undefined {
  if (!orb.pi) return orb.veil ? VEIL : undefined;
  // (from the atom center all of them are, so there the gradient goes on from it; over a label only some, no more so than they need to be)
  const { clear } = toneOf(orb.pi), over = orb.pi.center && (orb.front || orb.pi.tone);
  return round(over ? 1 - (1 - clear) * (1 - VEIL) : Math.max(clear, orb.veil ? VEIL : 0), 1e3) || undefined;
}

/** What changes in how see-through a lobe is as its tag becomes `now`; nothing where that was set by hand. */
export function seeThroughNow(was: Shape, now: OrbitalTag): Partial<Shape> {
  const from = seeThrough(was.orb!) ?? 0, to = seeThrough(now);
  if (from === (to ?? 0)) return {};
  return Object.fromEntries((['transparency', 'lineTransparency'] as const).filter((k) => Math.abs((was[k] ?? 0) - from) < 1e-6).map((k) => [k, to]));
}

/** A blended surface's silhouette in its phase's color, darkest at the rim, and over it the light, each edge a little brighter. */
function sheetPaint(look: Pick<PiLook, 'look' | 'colours' | 'flip' | 'clear' | 'line'>, sheet: number, over: boolean): Partial<Shape> {
  const phase = Math.floor(sheet / SHEET_EDGES) % 2, edge = sheet % SHEET_EDGES, c = phaseInks(look)[look.flip ? 1 - phase : phase];
  if (!edge) return { filled: true, fillColor: mix(c, '#000000', 0.16), color: mix(c, '#000000', 0.45), lineWidth: look.line, lineTransparency: 0.5, transparency: look.clear === undefined ? (over ? 0.5 : 0.3) : round(look.clear, 100) };
  // (first back to the phase's own color, then up to the light)
  // (a transparency chosen for the surface is the light's too, as far as it goes)
  const light = look.clear === undefined ? 1 : Math.min(1.5, (1 - look.clear) / 0.6), see = (t: number) => round(1 - (1 - t) * light, 1e3);
  return edge < 4 ? { filled: true, fillColor: c, color: c, lineWidth: 0, transparency: see(0.82) } : { filled: true, fillColor: tint(c, 0.9), color: c, lineWidth: 0, transparency: see(0.9) };
}

const linkOf = (link: string | undefined): { link?: string } => (link ? { link } : {});

/** The place in the stack of the structure an atom is in, if it has one: as editor/stacking.ts (placeOf) reads it. */
export const stackOf = (doc: Doc, atom: number): number | undefined => [...doc.fragmentOf(atom)].reduce<number | undefined>((top, id) => { const v = doc.atoms.get(id)?.stack; return v !== undefined && (top === undefined || v > top) ? v : top; }, undefined);

/** Put the parts in the drawing (inside an edit), in the place of `was` where given: the same shapes, group and layer as far as they go. */
function put(doc: Doc, m: Made, was: Shape[] = [], repaint: { paint?: boolean; clear?: boolean } = {}): number[] {
  const slots = [...was].sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.id - b.id), first = slots[0];
  const newGrp = first ? undefined : newGroupNumber(doc);
  // what was changed by hand stays on its lobe; a lobe that wasn't there to see gets what all the others have
  const old = was.length ? readPi(was) : null, drawnAs = old && { ...old.look, line: lobeLine(doc) }, hand = new Map<string, Partial<Shape>>(), there = new Map<string, Shape>(), off = new Set<string>(), marks = new Map<number, Shape>(), typed = new Set<number>();
  // (lobes and a surface have nothing alike to keep; lobes shaded another way are the same lobes)
  const restyle = !!old && old.look.style !== m.look.style && (old.look.style === 'mo' || m.look.style === 'mo');
  const lobe = (s: Pick<Shape, 'orb'>, atom: number) => (isMark(s) ? `m|${atom}` : isSheet(s) ? `s|${s.orb!.pi!.sheet}` : `${atom}|${s.orb!.part % 2}`);
  if (old) for (const s of old.parts) {
    const atom = s.pin?.on === 'atom' ? s.pin.ref[0] : isMark(s) ? undefined : isSheet(s) ? m.atoms[0] : old.atoms[half(s)];
    if (atom === undefined) continue;
    there.set(lobe(s, atom), s);
    // (another orbital's surface has other pieces)
    // (and other coefficients are written for it, or once they are asked for another way)
    if (s.orb!.pi!.off && !(!isLobe(s) && old.look.level !== m.look.level) && !(isMark(s) && old.look.coef !== m.look.coef)) off.add(lobe(s, atom));
    if (isMark(s) && !s.orb!.pi!.off) {
      // (one emptied by hand is deleted; one typed over is kept for this orbital, not for another)
      if (markText(s)) { marks.set(atom, s); if (old.look.level === m.look.level && markText(s) !== coefText(old.look.flip ? -s.orb!.pi!.c : s.orb!.pi!.c)) typed.add(atom); }
      else if (old.look.level === m.look.level && old.look.coef === m.look.coef) off.add(lobe(s, atom));
    }
    // (in another style the lobes are other things, or there are none)
    if (!shows(s) || restyle) continue;
    const h = lobeByHand(s, paint(drawnAs!, s.orb!));
    // (new phases, or their colors, chosen for the whole object: painted in them)
    if (repaint.paint) for (const k of LOBE_PAINT) delete h[k];
    if ((repaint.paint || repaint.clear) && isSheet(s)) delete h.transparency;
    hand.set(lobe(s, atom), h);
  }
  // (what every lobe has, and what every edge of a surface's light)
  const common = sharedLook([...hand].flatMap(([k, h]) => (k[0] === 's' || k[0] === 'm' ? [] : [h])));
  // (a lobe deleted by hand stays deleted; one missing beside its other half was taken off in another program)
  for (const k of there.keys()) if (k[0] !== 's' && k[0] !== 'm') { const other = `${k.slice(0, -1)}${1 - Number(k.slice(-1))}`; if (!there.has(other)) off.add(other); }
  const parts = partsOf(doc, { ...m, off, marks, typed });
  // (a link goes with its lobe, or with the whole object where every part had it)
  const links = new Set(was.map((s) => s.link)), linkAll = links.size === 1 ? was[0].link : undefined;
  // the place in the stack each was given (a file gives every object one) says which side of the structure it is on: the parts
  // behind it take the places behind it, each side in order of depth. Once one changes sides, all of them leave their places
  const side = (o: OrbitalTag | undefined) => `${!!o?.front}${!!o?.behind}`, mine = (p: Part) => there.get(lobe(p.shape, p.atom)), given = slots.some((s) => s.stack !== undefined);
  const base = given ? stackOf(doc, m.atoms[0]) : undefined, over = (stack: number | undefined, p: Part) => (stack === undefined || base === undefined ? !!p.shape.orb!.front : stack > base), above = (p: Part) => { const s = mine(p); return over(s && (shows(s) || !shows(p.shape)) ? s.stack : undefined, p); };
  const wanted = given ? [...parts.filter((p) => !above(p)), ...parts.filter(above)] : parts;
  const restack = given && wanted.some((p, i) => shows(p.shape) && ((!!mine(p) && shows(mine(p)!) && side(mine(p)!.orb) !== side(p.shape.orb)) || (i < slots.length && over(slots[i].stack, p) !== above(p))));
  const ids: number[] = [], topmost = slots[slots.length - 1]?.stack;
  wanted.forEach(({ atom, shape }, i) => {
    const flat = makePin(doc, 'atom', [atom], shapeCentre(shape), shapeAxis(shape)) ?? undefined;
    const pin = isMark(shape) ? flat : flat && pinIn3d(doc, flat, { up: shape.orb!.up as V3 }), home = there.get(lobe(shape, atom)) ?? first, grp = home ? home.grp : newGrp;
    const whole: Omit<Shape, 'id'> = { ...shape, ...(shows(shape) ? hand.get(lobe(shape, atom)) ?? (isSheet(shape) ? {} : common) : {}), ...(grp !== undefined ? { grp } : {}), ...(home?.grpName ? { grpName: home.grpName } : {}), ...(home?.grpPath ? { grpPath: [...home.grpPath] } : {}), ...linkOf(linkAll ?? there.get(lobe(shape, atom))?.link), ...(pin ? { pin, ...(isMark(shape) && shape.text && !shape.orb!.pi!.at ? { orb: putThere(shape.orb!, pin) } : {}) } : {}), ...(restack ? { stack: undefined } : {}) };
    const s = slots[i];
    if (!s) { ids.push(doc.addShape({ ...whole, ...(first?.z !== undefined ? { z: slots[slots.length - 1].z } : {}), ...(topmost !== undefined && !restack && over(topmost, wanted[i]) === above(wanted[i]) ? { stack: topmost } : {}) }).id); return; }
    // (what the part before had and this one hasn't is taken off it)
    const gone = Object.fromEntries(Object.keys(s).filter((key) => !(key in whole) && !['id', 'z', 'stack', 'name', 'alt', 'locked', 'hidden', 'piece'].includes(key)).map((key) => [key, undefined]));
    doc.updateShape(s.id, { ...gone, ...whole });
    ids.push(s.id);
  });
  for (const s of slots.slice(ids.length)) doc.removeShape(s.id);
  return ids;
}

/** Put a π system's orbital in the drawing (inside an edit). Returns its parts' ids; none when its values can't be worked with. */
export function putPi(doc: Doc, system: PiSystem, look: PiLook, part = false): number[] {
  const s = solvePi(system);
  if (!s) return [];
  const atoms = system.atoms.map((a) => a.id), side = look.side && noPlaneOwn(doc, atoms) && upright(doc, atoms);
  return put(doc, { atoms, c: coefficients(s, look.level), look, up: side ? atoms.map(() => side) : facing(normalsOf(doc, atoms)), settings: {}, part, id: newOrbitalId(doc) });
}

/**
 * Whether the drawing says nothing about which way the π system's own plane faces, so a side view
 * stands the lobes up the page: no atom of it is drawn in perspective, or none has a plane of its
 * own whatever its depth, as at an ethylene or a C≡O, whose two atoms are a line and no plane.
 */
function noPlaneOwn(doc: Doc, atoms: readonly number[]): boolean {
  return !atoms.some((id) => inPerspective(doc, id)) || !atoms.some((id) => atomNormal(doc, id));
}

/** The side toward the reader, or up the page for a system seen edge-on. */
function facing(up: V3[]): V3[] {
  const z = up.reduce((t, n) => t + n[2], 0), y = up.reduce((t, n) => t + n[1], 0);
  return (Math.abs(z) > 0.02 * up.length ? z < 0 : y > 0) ? up.map(neg) : up;
}

/** Which way the lobes point now, on the side the structure's turning took them to. */
function upNow(doc: Doc, o: PiObject, atoms: number[]): V3[] {
  if (o.look.side && noPlaneOwn(doc, atoms)) {
    // (never turned: as they start on the atoms the system has now)
    const side = sideOf(doc, o), grown = atoms.length !== o.atoms.length || atoms.some((id) => !o.atoms.includes(id));
    // (nor left within 15° of level, as a C=O drawn before its other bonds has them, or a file from before they were slanted: they would
    // be read as in the plane of the molecule. A double bond on its own that runs up the page has them so, and keeps them)
    const start = upright(doc, atoms), sideways = Math.abs(side[1]) < 0.26 && Math.abs(dot(side, start)) < 1 - 1e-4;
    const now = sideways || (grown && dot(side, upright(doc, o.atoms.filter((a) => a !== undefined))) > 1 - 1e-4) ? start : side;
    return atoms.map(() => now);
  }
  const at = new Map(atoms.map((id, i) => [id, i])), pins = new Map(o.parts.flatMap((s) => (isLobe(s) && s.pin?.on === 'atom' ? [[s.pin.ref[0], s.pin]] : [])));
  const up = normalsOf(doc, atoms, (id) => { const p = pins.get(id); return p?.dir3 ? outOfFrame(doc, p, p.dir3) : null; });
  let vote = 0;
  for (const s of o.parts) {
    if (!isLobe(s)) continue;
    const i = s.pin?.on === 'atom' ? at.get(s.pin.ref[0]) : undefined;
    const was = i === undefined || !s.pin!.dir3 ? null : outOfFrame(doc, s.pin!, s.pin!.dir3);
    if (was) vote += dot(was, up[i!]);
  }
  // (lobes that stood up the page on a flat drawing were square to these: no say in the side)
  return Math.abs(vote) < 0.02 * atoms.length ? facing(up) : vote < 0 ? up.map(neg) : up;
}

/** The way lobes that face the viewer point on a flat drawing. */
function sideOf(doc: Doc, o: PiObject): V3 {
  const u = o.parts[0].orb!.up;
  return u?.length === 3 && Math.abs(u[2]) < 1e-3 && Math.hypot(u[0], u[1]) > 0.5 ? [u[0], u[1], 0] : upright(doc, o.atoms.filter((a) => a !== undefined));
}

/** How much longer the lobes a surface is blended from are than ones drawn as lobes: they run together, and lobes that size would hide each other. */
const SURFACE_SIZE = 1.25;

/** What else changes as lobes are blended into a surface, or a surface is drawn as lobes: those start matte, in the surface's own tones. */
const restyled = (look: PiLook, blended: boolean): Partial<PiLook> => (blended
  // (a surface's two phases are told apart best by color)
  ? { style: 'mo', size: look.size * SURFACE_SIZE, ...(look.look === 'shaded' || look.look === 'solid' ? { look: 'colour' } : {}) }
  : { style: 'matte', size: look.size / SURFACE_SIZE });

/**
 * Draw a π system's orbital again (inside an edit) with some of its look or settings changed, or after
 * its structure was. Returns its parts' ids; null, with nothing changed, when its atoms are no π system.
 */
export function redrawPi(doc: Doc, parts: Shape[], asked: PiPatch = {}, settings?: PiSettings): number[] | null {
  const o = readPi(parts);
  if (!o) return null;
  // (one end of the gradient changed for several objects: those with no gradient get none)
  const unasked = !!asked.tone && !o.look.tone && Object.keys(asked.tone).length > 0;
  // (one limit of the perspective changed: each object keeps its other one)
  const { blended, far, nearest, tone, ...others } = asked, rest: Partial<PiLook> = 'tone' in asked && !unasked ? { ...others, tone: tone && soundTone({ ...PI_TONE, ...o.look.tone, ...tone }) } : others, limits = o.look.scale ?? NEAR_SCALE, given: Partial<PiLook> = far === undefined && nearest === undefined ? { ...rest } : { ...rest, scale: [far ?? Math.min(limits[0], nearest!), nearest ?? Math.max(limits[1], far!)] }, look: Partial<PiLook> = blended === undefined || blended === (o.look.style === 'mo') ? given : { ...given, ...restyled(o.look, blended) };
  const sol = solutionOf(doc, settings ? { ...o, settings } : o);
  // (its atoms are no π system any more: the lobes stay, but the bonds under them can still be drawn as they are, never as single bonds alone)
  if (!sol) { if ('sigma' in asked && !asked.sigma) for (const s of o.parts) { const { sigma: _, ...pi } = s.orb!.pi!; doc.updateShape(s.id, { orb: { ...s.orb!, pi } }); } return null; }
  const next = { ...o.look, ...look };
  // (no more than a file is read with, or it would be another size when it is opened again)
  const within = (v: number) => Math.max(LOBE_SCALES[0], Math.min(LOBE_SCALES[1], v || 1));
  // (lobes of one size, or a drawing made before there was a cutoff, sized by coefficient or blended from now on: as a new one is)
  if ((('equal' in asked && !asked.equal && o.look.equal) || (blended && o.look.style !== 'mo')) && o.look.cut === undefined) { next.cut ??= PI_START.cut; next.coef ??= PI_START.coef; }
  // (gray to full color: not for phases in black and white)
  if (look.tone && !o.look.tone && !asked.look) next.look = 'colour';
  if (next.cut !== undefined) next.cut = round(Math.max(0, Math.min(MOST_CUT, next.cut || 0)), 1e4);
  if (next.all !== undefined) next.all = within(next.all);
  if (next.scale) { const [a, b] = next.scale.map(within); next.scale = [Math.min(a, b), Math.max(a, b)]; }
  next.level = Math.max(-1, Math.min(sol.result.orbitals.length - 1, Math.round(next.level)));
  // (on a flat drawing, to face the viewer: upright; no longer to: off the atoms' own planes)
  // (a tilted molecule's lobes keep the side they are on, but a system with no plane of its own,
  // an ethylene turned in space, keeps nothing but an axis up the page, which says nothing about
  // where its p orbitals point: that one is worked out again)
  const kept = !noPlaneOwn(doc, o.atoms.filter((a): a is number => a !== undefined));
  const from = !('side' in look) || !!look.side === !!o.look.side || kept ? o : { ...o, look: next, parts: o.parts.map((s) => ({ ...s, orb: { ...s.orb!, up: undefined }, ...(s.pin ? { pin: { ...s.pin, dir3: undefined } } : {}) })) };
  const atoms = o.atoms as number[];
  return put(doc, { atoms, c: coefficients(sol, next.level), look: next, up: upNow(doc, from, atoms), settings: settings ?? o.settings, part: o.part, id: o.parts[0].orb!.id ?? newOrbitalId(doc) }, parts, { paint: next.look !== o.look.look || 'colours' in look || 'flip' in look, clear: 'clear' in look });
}

/**
 * A π system's orbital after its structure changed (inside the change). `changed`: its bonds or atoms
 * are others now, so its orbitals are worked out again, over whatever the system reaches now.
 */
export function refitPi(doc: Doc, parts: Shape[], changed: boolean): void {
  refitLobes(doc, parts, changed);
  if (parts.some((s) => isMark(s))) clearCoefs(doc, parts.flatMap((s) => doc.shapes.get(s.id) ?? []));
}

/** Move the coefficients that a bond, a label or a lobe came under as the atoms moved: they stay upright, so one below its atom would lie on it once the molecule is rotated. */
export function clearCoefs(doc: Doc, parts: Shape[]): void {
  const marks = parts.filter((s) => isPiPart(s) && isMark(s) && markText(s) && s.pin && doc.atoms.has(s.pin.ref[0])), lobes = parts.filter((s) => isPiPart(s) && isLobe(s));
  if (!marks.length) return;
  const atoms = [...new Set(lobes.flatMap((s) => (s.pin && doc.atoms.has(s.pin.ref[0]) ? [s.pin.ref[0]] : [])))];
  // (the orbital's own blended surface counts too, as it does when the numbers are first placed)
  const sheets = parts.filter((s) => isPiPart(s) && s.orb!.pi?.sheet !== undefined && !s.hidden && (s.filled || s.lineWidth !== 0)).flatMap(sheetOutlines);
  const at = placeCoefs(doc, marks.map((s) => { const a = doc.atoms.get(s.pin!.ref[0])!, c = shapeCentre(s); return { atom: a.id, shape: s, was: { x: c.x - a.x, y: c.y - a.y }, fixed: movedByHand(s) }; }), atoms, seenLobes(lobes.map((s) => ({ atom: s.pin?.ref[0], shape: s }))), sheets, parts[0].orb!.id);
  marks.forEach((s, i) => {
    const c = shapeCentre(s), x = at[i].x - c.x, y = at[i].y - c.y;
    if (Math.hypot(x, y) < 1e-3) return;
    const pin = makePin(doc, 'atom', [s.pin!.ref[0]], at[i]);
    doc.updateShape(s.id, { x1: s.x1 + x, y1: s.y1 + y, x2: s.x2 + x, y2: s.y2 + y, ...(pin ? { pin, orb: putThere(s.orb!, pin) } : {}) });
  });
}

/** The lobes or the surface, for refitPi. */
function refitLobes(doc: Doc, parts: Shape[], changed: boolean): void {
  const o = readPi(parts);
  const ids = o?.atoms.filter((a): a is number => a !== undefined && doc.atoms.has(a)) ?? [];
  // (taken off its structure: a drawing of an orbital, left as it is)
  if (!o || !ids.length) return;
  // (an atom with no part at all: lobes put together by hand or by a damaged file, never filled in)
  const holes = o.atoms.some((_, i) => !o.parts.some((s) => half(s) === i));
  if (holes) return;
  if (changed || ids.length < o.atoms.length) {
    const got = piSystems(doc, ids, o.part);
    if (typeof got === 'string') return;
    const kept = (s: PiSystem) => s.atoms.filter((a) => ids.includes(a.id)).length;
    const system = got.reduce((a, b) => (kept(b) > kept(a) ? b : a));
    const same = system.atoms.length === o.atoms.length && kept(system) === ids.length;
    // (electrons counted by hand are for the system they were counted in)
    const settings = same ? o.settings : { ...o.settings, electrons: undefined };
    if (settings.electrons === undefined) delete settings.electrons;
    const s = solvePi(system, settings);
    if (!s) return;
    const atoms = system.atoms.map((a) => a.id), level = Math.min(o.look.level, atoms.length - 1);
    let c = coefficients(s, level);
    // the same way round as it was, where enough of it is left to say
    const was = new Map(o.atoms.map((a, i) => [a, o.c[i]]));
    if (atoms.reduce((t, a, i) => t + c[i] * (was.get(a) ?? 0), 0) < -1e-6) c = c.map((v) => -v || 0);
    put(doc, { atoms, c, look: { ...o.look, level }, up: upNow(doc, o, atoms), settings, part: o.part, id: o.parts[0].orb!.id ?? newOrbitalId(doc) }, parts);
    return;
  }
  // (a system whose atoms are a line and no plane, an ethylene or a C=O tilted on the page, has no
  // plane of its own to be read from however deep its structure is drawn: it turns with the drawing)
  if (o.look.side && noPlaneOwn(doc, ids)) {
    // (its structure was in perspective until now: as they start on any flat drawing)
    if (o.parts.some((s) => Math.abs(s.orb!.up?.[2] ?? 0) > 1e-3)) { const side = upright(doc, ids); put(doc, { atoms: ids, c: o.c, look: o.look, up: ids.map(() => side), settings: o.settings, part: o.part, id: o.parts[0].orb!.id ?? newOrbitalId(doc) }, parts); return; }
    // turned on the page, they turn with the structure (chem/pins.ts), and are upright no more
    const blended = o.look.style === 'mo', s = o.parts.find((p) => isLobe(p) && (blended ? !p.orb!.pi!.off : shows(p))) ?? (blended ? o.parts.find(isLobe) : undefined), a = s && shapeAxis(s);
    if (!s || !a) return;
    const k = s.orb!.part % 2 ? -1 : 1, up: V3 = [a.x * k, a.y * k, 0];
    if (blended) {
      // (its lobes' parts, with nothing to see, point the way the lobes did and are turned and flipped with the structure)
      const next: Made = { atoms: ids, c: o.c, look: o.look, up: ids.map(() => up), settings: o.settings, part: o.part, id: s.orb!.id ?? newOrbitalId(doc) };
      if (dot(up, sideOf(doc, o)) < 1 - 1e-9 || !placedAs(doc, next, o.parts)) put(doc, next, parts);
      return;
    }
    const turned = dot(up, sideOf(doc, o)) < 1 - 1e-9;
    // (an atom moved up or down the page is farther or nearer than it was, and so are the others beside it)
    if (o.look.near) { const d = depths(doc, ids, turned ? up : sideOf(doc, o)).d; if (o.parts.some((x) => isLobe(x) && Math.abs((x.orb!.pi!.d ?? 0) - d[half(x)]) > 0.02)) { put(doc, { atoms: ids, c: o.c, look: o.look, up: ids.map(() => (turned ? up : sideOf(doc, o))), settings: o.settings, part: o.part, id: s.orb!.id ?? newOrbitalId(doc) }, parts); return; } }
    const now: Made = { atoms: ids, c: o.c, look: o.look, up: ids.map(() => (turned ? up : sideOf(doc, o))), settings: o.settings, part: o.part, id: s.orb!.id ?? newOrbitalId(doc) };
    if (!inOrderOfDepth(doc, now, o.parts)) { put(doc, now, parts); return; }
    if (turned) for (const x of o.parts) doc.updateShape(x.id, { orb: { ...x.orb!, up: up.map((v) => round(v, 1e6)) } });
    return;
  }
  const up = upNow(doc, o, ids);
  const still = o.parts.every((s) => { if (isMark(s)) return true; const u = s.orb!.up, i = isSheet(s) ? 0 : half(s); return !!u && Math.hypot(u[0] - up[i][0], u[1] - up[i][1], u[2] - up[i][2]) < 1e-4; });
  const next: Made = { atoms: ids, c: o.c, look: o.look, up, settings: o.settings, part: o.part, id: o.parts[0].orb!.id ?? newOrbitalId(doc) };
  // (lobes facing the viewer were turned with the structure by their pins: as they should be again, unless they are)
  // (a surface is of the whole molecule, and glossy lobes are by their depth: turned in its own plane, it is another)
  // (turned in its own plane, the lobes that were at the back can be in front now)
  if (still && !((o.look.side || o.look.style || o.look.near) && !placedAs(doc, next, o.parts)) && inOrderOfDepth(doc, next, o.parts)) return;
  put(doc, next, parts);
}

/** How near the reader a lobe is, for what is drawn over what: its atom's place, and the way it points from there (a long lobe is no nearer than a short one beside it). */
const lobeDepth = (z: number, way: V3, size: number): number => z + (way[2] * size) / 2;

/** Whether the order the lobes were put in, from the back to the front, is still right as they are in space now. One moved to the front or back by hand since then stays there. */
function inOrderOfDepth(doc: Doc, m: Made, parts: Shape[]): boolean {
  if (!m.atoms.some((id) => inPerspective(doc, id))) return true;
  const { z } = depths(doc, m.atoms, false), lobes = parts.filter((x) => isLobe(x) && shows(x));
  const inTurn = lobes.every((s) => s.orb!.pi!.rank !== undefined) ? lobes.sort((p, q) => p.orb!.pi!.rank! - q.orb!.pi!.rank!) : shapeOrder(lobes);
  let most = -Infinity;
  for (const s of inTurn) {
    const i = half(s), up = m.up[i], d = up ? lobeDepth(z[i], s.orb!.part % 2 ? neg(up) : up, m.look.size) : most;
    if (d < most - 0.05) return false;
    most = Math.max(most, d);
  }
  return true;
}

/** Whether the parts to see are where they would be drawn: all of a surface, or most of the lobes (one moved or resized by hand is not a reason to draw the rest again). */
function placedAs(doc: Doc, m: Made, parts: Shape[]): boolean {
  const want = new Map(partsOf(doc, m).map(({ shape }) => [shape.orb!.part, shape])), near = (a = 0, b = 0) => Math.abs(a - b) < 0.01;
  const right = (s: Shape) => { const w = want.get(s.orb!.part); return (!!w && near(s.x1, w.x1) && near(s.y1, w.y1) && near(s.x2, w.x2) && near(s.y2, w.y2) && near(s.rot, w.rot)); };
  const seen = parts.filter(shows), out = seen.filter((s) => !right(s));
  return !out.some(isSheet) && out.length * 2 <= seen.length;
}

/** The atoms an object is on, as one key. */
export const atomsKey = (parts: Shape[]): string => [...new Set(parts.flatMap((s) => (s.pin?.on === 'atom' ? [s.pin.ref[0]] : [])))].sort((a, b) => a - b).join();

/** Put a part with nothing to see where a lobe of the object `like` belongs to was, on its atom (inside an edit). */
export function keepPlace(doc: Doc, was: Shape, like: Shape): void {
  const a = doc.atoms.get(was.pin!.ref[0])!, { front: _, ...orb } = was.orb!, mark = !!orb.pi?.mark, pin = makePin(doc, 'atom', [a.id], a, mark ? null : { x: 0, y: -1 });
  const spec = { up: orb.up as V3 | undefined };
  doc.addShape({ ...nothing(a), ...(mark ? { geo: 'rect' } : {}), orb: { ...orb, pi: { ...orb.pi!, off: true } }, ...(like.grp !== undefined ? { grp: like.grp } : {}), ...(like.grpName ? { grpName: like.grpName } : {}), ...(like.grpPath ? { grpPath: [...like.grpPath] } : {}), ...(like.z !== undefined ? { z: like.z } : {}), ...(like.stack !== undefined ? { stack: like.stack } : {}), ...(pin ? { pin: mark ? pin : pinIn3d(doc, pin, spec) } : {}) });
}

/**
 * How far to turn a molecule on the page (degrees, clockwise, at most 30 either way) before it is tilted back, so
 * that the atoms of each of these structures, and the lobes of width `wide` on them, stand beside each other and not one behind another.
 * `per`: what a degree of turning counts against it (lower: turned as far as it takes to clear them).
 */
export function clearTurn(structures: readonly (readonly Vec[])[], wide: number, per = 0.01): number {
  let best = 0, least = Infinity;
  for (const deg of [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30]) {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    let hidden = 0;
    for (const at of structures) {
      const xs = at.map((p) => p.x * c - p.y * s).sort((a, b) => a - b);
      for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length && xs[j] - xs[i] < wide; j++) hidden += (1 - (xs[j] - xs[i]) / wide) ** 2;
    }
    // (a larger turn only for a clearly better view)
    const cost = hidden + per * Math.abs(deg);
    if (cost < least - 1e-6) { least = cost; best = deg; }
  }
  return best;
}

/** The two colors its phases are drawn in. */
export const piColours = (o: PiObject): [string, string] => o.look.colours ?? PHASE_COLOURS;

/** The largest angle between the p orbitals of two bonded atoms of the system, in degrees: how far from flat it is. */
export function twistOf(doc: Doc, s: PiSolution): number {
  const ns = s.system.atoms.map((a) => (inPerspective(doc, a.id) ? atomNormal(doc, a.id) : null));
  let most = 0;
  for (const b of s.system.bonds) { const p = ns[b.a], q = ns[b.b]; if (p && q) most = Math.max(most, Math.acos(Math.min(1, Math.abs(dot(p, q)))) * (180 / Math.PI)); }
  return most;
}

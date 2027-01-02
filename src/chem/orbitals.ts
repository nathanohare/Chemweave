// Atomic and hybrid orbitals drawn on atoms (Chemistry ▸ Orbitals): s, p, d (cloverleaf and dz²),
// sp/sp²/sp³ hybrids and single lobes, as balloon-shaped lobes (design/geo.ts ORBITAL_LOBE) and
// ovals. The two phases are told apart by shading, by colour, or not at all, as the user picks, and
// the lobes are drawn as in a line drawing, in flat matte tones or with a light on them. They start clear of their atom's label.
// Each orbital is one group of ordinary shapes, so it can be recoloured, resized or taken apart;
// on an atom, its lobes are stuck to the atom (chem/pins.ts) and go and turn where it goes. Each
// part remembers how its orbital was asked for (Shape.orb), so the orbital can be changed later.

import type { Atom, Doc, OrbitalTag, Pin, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import { isPathId, ORBITAL_LOBE } from '../design/geo';
import { lobeAlong, lobeLength, lobeStart, LOBE_WIDTH } from './lobe-3d';
import type { V3 } from './perspective';
import { makePin, shapeAxis } from './pins';
import { atomNormal, awayFromBonds, facingBond, inPerspective, intoFrame } from './atom-frame';
import { MAX_OBJECT_ID } from '../io/xml';
import { maxOf } from '../io/min-max';
import { newGroupNumber } from '../group-numbers';
import { mix } from '../render/fills';
import { arialWidth } from '../text-metrics';
import { labelBonds, labelSpec, layoutLabel } from './labels';
import type { LobeRoom } from './lobe-room';

export type OrbitalKind = 's' | 'p' | 'd' | 'dz2' | 'sp' | 'sp2' | 'sp3' | 'lobe';
export type OrbitalLook = 'shaded' | 'solid' | 'colour' | 'outline';
/** How lobes are shaded: as in a line drawing (not set), in a few flat tones, or with a light on them (Glossy). */
export type OrbitalStyle = 'matte' | '3d';

export const ORBITAL_KINDS: { value: OrbitalKind; label: string }[] = [
  { value: 'p', label: 'p (two lobes)' },
  { value: 's', label: 's (sphere)' },
  { value: 'sp3', label: 'sp³ hybrid (big and small lobe)' },
  { value: 'sp2', label: 'sp² hybrid' },
  { value: 'sp', label: 'sp hybrid' },
  { value: 'd', label: 'd (cloverleaf: dxy, dx²−y², dxz, dyz)' },
  { value: 'dz2', label: 'dz² (two lobes and a ring)' },
  { value: 'lobe', label: 'Single lobe' },
];

export const ORBITAL_LOOKS: { value: OrbitalLook; label: string }[] = [
  { value: 'shaded', label: 'One phase shaded' },
  { value: 'solid', label: 'One phase solid black' },
  { value: 'colour', label: 'Phases in two colors' },
  { value: 'outline', label: 'Outlines only (no phases)' },
];

export const ORBITAL_STYLES: { value: OrbitalStyle | 'line'; label: string }[] = [
  { value: 'line', label: 'Line Drawing' },
  { value: 'matte', label: 'Matte' },
  { value: '3d', label: 'Glossy' },
];
/** A shading as a file, a window or a script has it: one of lobes' own, or none for a line drawing. */
export const lobeStyle = (v: unknown): OrbitalStyle | undefined => (v === 'matte' || v === '3d' ? v : undefined);

export interface OrbitalSpec {
  kind: OrbitalKind;
  look: OrbitalLook;
  style?: OrbitalStyle;
  /** Which way the first (shaded) lobe points: degrees clockwise from straight up. */
  angle: number;
  /** A lobe's length, in points. */
  size: number;
  /** The two phases' colours, for the colour look. */
  colours?: [string, string];
  /** Swap the phases (the shaded lobe at the other end). */
  flip?: boolean;
  /**
   * On a structure turned in perspective: which way it points, as a unit vector (x right, y down the
   * page, z toward the reader), in place of `angle`; and a cloverleaf d's other axis.
   */
  up?: V3;
  right?: V3;
  /** Its direction was set by hand (see OrbitalTag.fixed). */
  fixed?: boolean;
  /** Its lobes nearer the reader aren't drawn over the structure (see OrbitalTag.behind). */
  behind?: boolean;
  /** A p orbital seen in perspective with its lobes at their full length (see OrbitalTag.face). */
  face?: boolean;
  /** The line its lobes are drawn with, in points (lobeLine). */
  line?: number;
}

/** The line of a lobe in a drawing: thinner than its bonds, so the structure is what stands out. */
export const lobeLine = (doc: Pick<Doc, 'style'>): number => Math.round(doc.style.lineWidth * 60) / 100;
/** The gray of the lobes' lines in a line drawing: lighter than the bonds'. */
const LOBE_INK = '#444444';
/** How many tones a matte lobe has: close enough together to run into each other, as on the blended surface. */
const MATTE_TONES = 16;

export const PHASE_COLOURS: [string, string] = ['#3b6fb6', '#d0453b'];

/** What of a lobe's outline can be changed by hand, and what of its paint, which its phase gives it otherwise. */
export const LOBE_OUTLINE = ['lineWidth', 'dashed', 'dotted', 'hashSpacing', 'bold', 'lineTransparency', 'shadow', 'shadowSize', 'shadowColor', 'shadowOpacity', 'shadowAngle', 'shadowBlur', 'transparency', 'color'] as const;
export const LOBE_PAINT = ['filled', 'fillColor', 'fill', 'fill2', 'gradAngle', 'gradRadial', 'shadeSteps', 'pattern', 'patternColor', 'patternSize', 'patternTransparency'] as const;

/** What was changed by hand on a lobe, against the look its orbital gave it. */
export function lobeByHand(s: Shape, look: Partial<Shape>): Partial<Shape> {
  const given = look as Record<string, unknown>, now = s as unknown as Record<string, unknown>, out: Record<string, unknown> = {};
  // (a color is the same in small letters and capitals; "off" is the same as not set, but an angle or a shadow's size of 0 is not)
  const plain = (k: string, v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v === 0 && /Angle$|^shadow/.test(k) ? 0 : v || undefined);
  for (const k of [...LOBE_OUTLINE, ...LOBE_PAINT]) if (plain(k, now[k]) !== plain(k, given[k])) out[k] = now[k];
  return out;
}
/** What all of these have alike. */
export function sharedLook(all: Partial<Shape>[]): Partial<Shape> {
  const [first, ...rest] = all as Record<string, unknown>[];
  return Object.fromEntries(Object.entries(first ?? {}).filter(([k, v]) => rest.every((o) => k in o && o[k] === v)));
}

/** The two colors chosen for the phases; the usual one for any that is no color (a damaged file). */
const chosen = (spec: Pick<OrbitalSpec, 'colours'>): [string, string] => PHASE_COLOURS.map((c, i) => (/^#[0-9a-f]{6}$/i.test(spec.colours?.[i] ?? '') ? spec.colours![i] : c)) as [string, string];

/** The two phases' colors as they are drawn, in any look. */
export function phaseInks(spec: Pick<OrbitalSpec, 'look' | 'colours'>): [string, string] {
  switch (spec.look) {
    case 'colour': return chosen(spec);
    case 'solid': return ['#3c3c3c', '#e4e4e4'];
    case 'outline': return ['#dcdcdc', '#dcdcdc'];
    default: return ['#7c7c7c', '#e4e4e4'];
  }
}

/** How one phase is filled and outlined in a look. */
export function phase(spec: Pick<OrbitalSpec, 'look' | 'colours' | 'flip' | 'style' | 'line'>, which: 0 | 1): Partial<Shape> {
  const k = (spec.flip ? 1 - which : which) as 0 | 1;
  const lineWidth = spec.line ?? 0.36;
  if (spec.style === 'matte') {
    const c = phaseInks(spec)[k];
    return { filled: true, fill: 'shaded', shadeSteps: MATTE_TONES, fillColor: c, color: mix(c, '#000000', 0.4), lineWidth };
  }
  if (spec.style === '3d') {
    const c = phaseInks(spec)[k];
    return { filled: true, fill: 'shaded', fillColor: c, color: mix(c, '#000000', 0.45), lineWidth, lineTransparency: 0.5 };
  }
  if (spec.look === 'colour') {
    const c = chosen(spec)[k];
    return { filled: true, fill: 'shaded', fill2: '#ffffff', fillColor: c, color: mix(c, '#000000', 0.25), lineWidth };
  }
  if (spec.look === 'outline' || k === 1) return { filled: true, fillColor: '#ffffff', color: LOBE_INK, lineWidth };
  if (spec.look === 'solid') return { filled: true, fillColor: '#1c1c1c', color: LOBE_INK, lineWidth };
  return { filled: true, fill: 'shaded', fill2: '#ffffff', fillColor: '#1c1c1c', color: LOBE_INK, lineWidth };
}

/**
 * How far from an atom, along a direction on the page, a lobe starts: clear of its label, if it has one (laid out
 * with Arial's widths, so a drawing is the same wherever it is made), or a hair off the bonds, so that a
 * lobe's point and a double bond's second line don't run into one.
 */
export function labelGap(doc: Doc, id: number): (dir: Vec) => number {
  const a = doc.atoms.get(id), spec = !a || a.attach || a.multi ? null : labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id), !a.hideCharge, !!a.showCarbon);
  if (!a) return () => 0;
  if (!spec) { const off = doc.degree(id) ? doc.style.lineWidth : 0; return () => off; }
  const size = doc.style.labelSize * (a.s ?? 1), room = 0.12 * size;
  // (its letters: a charge moves out of a lobe's way, see chem/lobe-room.ts)
  const lay = layoutLabel(spec, labelBonds(doc, a, false, { own: [], near: [] }), size, (t, s) => arialWidth(t, s), a.just), boxes = lay.boxes.filter((_, i) => i !== (lay.charge ?? lay.typedCharge));
  return ({ x, y }) => {
    let far = 0;
    // (the letters it comes to one after another: an H above an N, not one across the page)
    for (const b of [...boxes].sort((p, q) => Math.hypot(p.x1 + p.x2, p.y1 + p.y2) - Math.hypot(q.x1 + q.x2, q.y1 + q.y2))) {
      const on = (d: number, lo: number, hi: number): [number, number] => (Math.abs(d) < 1e-6 ? (lo < 0 && hi > 0 ? [-Infinity, Infinity] : [1, 0]) : d > 0 ? [lo / d, hi / d] : [hi / d, lo / d]);
      const [p0, p1] = on(x, b.x1 - room, b.x2 + room), [q0, q1] = on(y, b.y1 - room, b.y2 + room), from = Math.max(p0, q0), to = Math.min(p1, q1);
      if (from < to && from <= far + 2 * room && to > far) far = to;
    }
    return far;
  };
}

/** The boxes of an atom's label and charge on the page, the charge clear of these lobes on it (lobeRects). */
export function labelRects(doc: Doc, a: Atom, lobes: LobeRoom): Rect[] {
  const spec = a.attach || a.multi ? null : labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);
  return spec ? layoutLabel(spec, labelBonds(doc, a, true, lobes), doc.style.labelSize * (a.s ?? 1), (t, s) => arialWidth(t, s), a.just).boxes.map((b) => ({ x1: a.x + b.x1, y1: a.y + b.y1, x2: a.x + b.x2, y2: a.y + b.y2 })) : [];
}

/** Whether an atom has a label drawn. */
export const hasLabel = (doc: Doc, a: NonNullable<ReturnType<Doc['atoms']['get']>>): boolean => !a.attach && !a.multi && !!labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(a.id), doc.degree(a.id), !a.hideCharge, !!a.showCarbon);

/** Whether a lobe reaches over the label of another atom, or lies on its own atom's (seen end-on): it is then see-through, or on a flat drawing behind the structure, so the label can be read. */
export function coversLabel(doc: Doc, own: number, s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'rot' | 'kind'>): boolean {
  const c = shapeCentre(s), r = ((s.rot ?? 0) * Math.PI) / 180, half = Math.abs(s.y2 - s.y1) / 2, wide = Math.abs(s.x2 - s.x1) / 2, size = doc.style.labelSize;
  for (const a of doc.atomsNear(c, Math.max(half, wide) + size)) {
    if (!hasLabel(doc, a)) continue;
    const dx = a.x - c.x, dy = a.y - c.y, x = dx * Math.cos(r) + dy * Math.sin(r), y = -dx * Math.sin(r) + dy * Math.cos(r), room = a.id === own ? 0 : 0.4 * size;
    if ((x / (wide + room)) ** 2 + (y / (half + room)) ** 2 < 1) return true;
  }
  return false;
}
/** How see-through a lobe over a label is (OrbitalTag.veil). */
export const VEIL = 0.4;
/** A lobe that would cover a label: on a flat drawing not over the structure; in perspective see-through, since it is in front of it. */
export function offLabels(doc: Doc, own: number, s: Omit<Shape, 'id'>): Omit<Shape, 'id'> {
  if (!s.orb!.front || !coversLabel(doc, own, s)) return s;
  if (s.orb!.up && inPerspective(doc, own)) return { ...s, orb: { ...s.orb!, veil: true }, transparency: VEIL, lineTransparency: VEIL };
  const { front: _, ...orb } = s.orb!;
  return { ...s, orb };
}

/** How far out a lobe starts, by its direction (labelGap). */
type Gap = (dir: Vec) => number;
/** How far out this part starts, clear of the label of the atom it is on now (0 for a sphere or ring, which are round the atom). */
export function startNow(s: Pick<Shape, 'kind' | 'x1' | 'y1' | 'x2' | 'y2' | 'rot' | 'orb'>, gap: Gap): number {
  const o = s.orb!, axis = s.kind === 'geo' ? shapeAxis(s) : null, up = o.up?.length === 3 ? o.up as V3 : null;
  if (!axis) return 0;
  const dir = !up ? null : o.kind === 'pi' ? up : lobeDirs(o.kind as OrbitalKind, up, (o.right?.length === 3 ? o.right as V3 : null) ?? across(up))?.[o.part]?.dir, cos = dir ? Math.min(1, Math.hypot(dir[0], dir[1])) : 1;
  return lobeStart((o.face && o.kind === 'p') || o.pi?.side ? [axis.x, axis.y, 0] : [axis.x * cos, axis.y * cos, 0], gap);
}
const none: Gap = () => 0;

/** A lobe of length `len` with its point at `at`, pointing `angle` degrees clockwise from up. */
function lobe(at: Vec, angle: number, len: number, fill: Partial<Shape>, gap: Gap = none): Omit<Shape, 'id'> {
  const w = len * LOBE_WIDTH;
  const r = (angle * Math.PI) / 180;
  // the box's middle is half a lobe out from the point
  const d = { x: Math.sin(r), y: -Math.cos(r) }, out = len / 2 + gap(d), cx = at.x + d.x * out, cy = at.y + d.y * out;
  const rot = ((angle % 360) + 360) % 360;
  return { kind: 'geo', geo: ORBITAL_LOBE, x1: cx - w / 2, y1: cy - len / 2, x2: cx + w / 2, y2: cy + len / 2, ...(rot ? { rot } : {}), ...fill };
}

/** How much shorter a hybrid's small back lobe is than its front one (drawn, not to scale). */
const BACK: Record<string, number> = { sp3: 0.3, sp2: 0.36, sp: 0.42 };

/** What each part of an orbital remembers. */
function tagOf(spec: OrbitalSpec, part: number, id?: number): OrbitalTag {
  return { kind: spec.kind, look: spec.look, ...(spec.style ? { style: spec.style } : {}), ...(spec.flip ? { flip: true } : {}), ...(spec.colours ? { colours: spec.colours } : {}), part, ...(id !== undefined ? { id } : {}), ...(spec.up ? { up: spec.up.map(short) } : {}), ...(spec.right ? { right: spec.right.map(short) } : {}), ...(spec.fixed ? { fixed: true } : {}), ...(spec.face && spec.kind === 'p' ? { face: true } : {}), ...(spec.behind ? { behind: true } : isFront(spec, part) ? { front: true } : {}) };
}
/** Whether a part is over its structure: the lobe nearer the reader, and on a flat drawing a p orbital's upper one, as if the molecule were seen from a little above. */
const isFront = (spec: OrbitalSpec, part: number): boolean => (spec.up ? orbitalDepths(spec)[part] > NEARER : spec.kind === 'p' && isUpper(-Math.cos((spec.angle * Math.PI) / 180), part === 1));
/** Whether of an orbital's two lobes on the page this is the upper one, by how far down the page (`y`) its first one points; lying across the page, the first. */
export const isUpper = (y: number, first: boolean): boolean => (Math.abs(y) < 1e-6 ? first : (y < 0) === first);

/**
 * Whether a lobe on an atom belongs over the structure as it is now: on the near side and off the labels of other
 * atoms. Undefined where that isn't for this to say: a blended surface's parts (they are see-through), one laid behind
 * the molecule, and one drawn before lobes were put over the structure.
 */
export function belongsOver(doc: Doc, s: Shape, deep: boolean): boolean | undefined {
  const o = s.orb!, atom = s.pin!.ref[0], up = o.up?.length === 3 ? o.up as V3 : undefined;
  if (o.behind || (o.gap === undefined && !o.pi?.center) || o.pi?.sheet !== undefined) return undefined;
  let near: boolean;
  if (deep) {
    if (!up) return undefined;
    const l = o.kind === 'pi' ? { dir: up, k: o.part % 2 ? -1 : 1 } : lobeDirs(o.kind as OrbitalKind, up, (o.right?.length === 3 ? o.right as V3 : null) ?? across(up))?.[o.part];
    near = !!l && l.dir[2] * l.k > NEARER;
  } else {
    const first = o.kind === 'pi' ? o.part % 2 === 0 : o.part === 1, axis = shapeAxis(s);
    near = (o.kind === 'p' || !!o.pi?.side) && !!axis && isUpper(first ? axis.y : -axis.y, first);
  }
  // (in perspective it is where it is in space, see-through over a label: OrbitalTag.veil)
  return near && (deep || !!o.pi?.center || !coversLabel(doc, atom, s));
}
/** How far out of the page a lobe must point (the sine of the angle) to be drawn over its structure. */
export const NEARER = 0.03;
const short = (v: number): number => Math.round(v * 1e6) / 1e6 || 0;

/** The shapes of an orbital centred on `at` (in drawing order: the back lobe first), each tagged with how it was asked for. */
export function orbitalShapes(spec: OrbitalSpec, at: Vec, id?: number, gap?: Gap): Omit<Shape, 'id'>[] {
  return untaggedShapes(spec, at, gap ?? none).map((sh, part) => {
    const s = { ...sh, orb: tagOf(spec, part, id) };
    return gap ? { ...s, orb: { ...s.orb, gap: short(startNow(s, gap)) } } : s;
  });
}

function untaggedShapes(spec: OrbitalSpec, at: Vec, gap: Gap): Omit<Shape, 'id'>[] {
  if (spec.up && spec.kind !== 's') return lobes3d(spec, spec.up, at, gap);
  const a = spec.angle, L = spec.size;
  switch (spec.kind) {
    case 's': {
      const r = L * 0.42;
      return [{ kind: 'oval', x1: at.x - r, y1: at.y - r, x2: at.x + r, y2: at.y + r, ...phase(spec, 0) }];
    }
    case 'p':
      return [lobe(at, a + 180, L, phase(spec, 1), gap), lobe(at, a, L, phase(spec, 0), gap)];
    case 'lobe':
      return [lobe(at, a, L, phase(spec, 0), gap)];
    case 'sp': case 'sp2': case 'sp3': {
      // the small back lobe shrinks with more s character: sp³ ¼, sp² ⅓, sp ½ of the front's length (drawn, not to scale)
      const back = BACK[spec.kind];
      return [lobe(at, a + 180, L * back, phase(spec, 1), gap), lobe(at, a, L, phase(spec, 0), gap)];
    }
    case 'd':
      return [45, 135, 225, 315].map((t, i) => lobe(at, a + t, L * 0.85, phase(spec, (i % 2) as 0 | 1), gap));
    case 'dz2': {
      const rw = L * 0.62, rh = L * 0.2;
      const ring: Omit<Shape, 'id'> = { kind: 'oval', x1: at.x - rw, y1: at.y - rh, x2: at.x + rw, y2: at.y + rh, ...(a % 360 ? { rot: ((a % 360) + 360) % 360 } : {}), ...phase(spec, 1) };
      return [ring, lobe(at, a + 180, L, phase(spec, 0), gap), lobe(at, a, L, phase(spec, 0), gap)];
    }
  }
}

/** The direction of each lobe of an orbital in space, by part, with its length as a share of the lobe length; null for a dz²'s ring. */
function lobeDirs(kind: OrbitalKind, up: V3, right: V3): ({ dir: V3; k: number; phase: 0 | 1 } | null)[] {
  const down = up.map((v) => -v) as V3;
  switch (kind) {
    case 's': return [null];
    case 'lobe': return [{ dir: up, k: 1, phase: 0 }];
    case 'p': return [{ dir: down, k: 1, phase: 1 }, { dir: up, k: 1, phase: 0 }];
    case 'sp': case 'sp2': case 'sp3': return [{ dir: down, k: BACK[kind], phase: 1 }, { dir: up, k: 1, phase: 0 }];
    case 'd': return [45, 135, 225, 315].map((t, i) => { const c = Math.cos((t * Math.PI) / 180), s = Math.sin((t * Math.PI) / 180); return { dir: up.map((v, j) => v * c + right[j] * s) as V3, k: 0.85, phase: (i % 2) as 0 | 1 }; });
    case 'dz2': return [null, { dir: down, k: 1, phase: 0 }, { dir: up, k: 1, phase: 0 }];
  }
}

/** A direction turned on the page (radians, clockwise). */
export const turnedOnPage = (v: V3, r: number): V3 => { const c = Math.cos(r), s = Math.sin(r); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; };

/** A direction laid in the page, as one facing the viewer is drawn; up the page for one that points straight at them. */
export const facingViewer = (v: V3): V3 => { const l = Math.hypot(v[0], v[1]); return l > 0.02 ? [v[0] / l, v[1] / l, 0] : [0, v[2] < 0 ? 1 : -1, 0]; };

/** The way a lobe is drawn: its own, or laid in the page for a p orbital that faces the viewer. */
const drawnDir = (spec: Pick<OrbitalSpec, 'kind' | 'face'>, dir: V3): V3 => (spec.face && spec.kind === 'p' ? facingViewer(dir) : dir);

/** Any unit vector square to this one, as level on the page as can be. */
export function across(v: V3): V3 {
  const l = Math.hypot(v[0], v[1]);
  return l > 1e-6 ? [-v[1] / l, v[0] / l, 0] : [1, 0, 0];
}

/** An orbital's shapes seen in perspective, in their usual order (see orbitalDepths for which goes over which). */
function lobes3d(spec: OrbitalSpec, up: V3, at: Vec, gap: Gap): Omit<Shape, 'id'>[] {
  const L = spec.size;
  return lobeDirs(spec.kind, up, spec.right ?? across(up)).map((l) => {
    if (l) return { ...lobeAlong(at, drawnDir(spec, l.dir), L * l.k, gap), ...phase(spec, l.phase) };
    // a dz²'s ring lies square to its axis: a circle seen down it, and never thinner than the ring is thick
    const rw = L * 0.62, rh = Math.max(L * 0.2, rw * Math.abs(up[2])), rot = angleOfDir({ x: up[0], y: up[1] });
    return { kind: 'oval' as const, x1: at.x - rw, y1: at.y - rh, x2: at.x + rw, y2: at.y + rh, ...(rot ? { rot } : {}), ...phase(spec, 1) };
  });
}

/** How far toward the reader each part of an orbital reaches, by part: the order they are drawn in where that isn't their own. */
export function orbitalDepths(spec: OrbitalSpec): number[] {
  const up = spec.up ?? [0, -1, 0];
  return lobeDirs(spec.kind, up, spec.right ?? across(up)).map((l) => (l && spec.up ? l.dir[2] * l.k : 0));
}

/**
 * A part of an orbital (a lobe drawn here, the ring of a dz², or ChemDraw's orbital): it points a
 * way from its atom, so it turns when the drawing is turned, in a drawing as on a slide.
 */
export const isOrbitalPart = (s: Pick<Shape, 'kind' | 'geo' | 'orbital' | 'orb'>): boolean => (s.kind === 'geo' && (s.geo === ORBITAL_LOBE || (!!s.orb && isPathId(s.geo)))) || (s.kind === 'oval' && (!!s.orbital || !!s.orb));

/** The middle of a shape's box (where a lobe is stuck to its atom from). */
export const shapeCentre = (s: Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2'>): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });

const KINDS = new Set<string>(ORBITAL_KINDS.map((k) => k.value));
const LOOKS = new Set<string>(ORBITAL_LOOKS.map((k) => k.value));

/** A lobe's turn from its orbital's angle and its length as a share of the lobe length; null for the sphere of an s and the ring of a dz². */
function lobeOf(kind: OrbitalKind, part: number): { off: number; k: number } | null {
  switch (kind) {
    case 's': return null;
    case 'lobe': return { off: 0, k: 1 };
    case 'p': return part === 0 ? { off: 180, k: 1 } : { off: 0, k: 1 };
    case 'sp': case 'sp2': case 'sp3': return part === 0 ? { off: 180, k: BACK[kind] } : { off: 0, k: 1 };
    case 'd': return { off: [45, 135, 225, 315][part] ?? 45, k: 0.85 };
    case 'dz2': return part === 0 ? null : part === 1 ? { off: 180, k: 1 } : { off: 0, k: 1 };
  }
}

const degrees = (d: number) => { const r = Math.round((((d % 360) + 360) % 360) * 1e4) / 1e4; return r === 360 ? 0 : r; };

/**
 * An orbital read back from its parts: how it was asked for, with the angle, size and middle the
 * shapes have now (turned, resized or moved by hand since). Null when they aren't an orbital's.
 */
export function readOrbital(parts: Shape[]): { spec: OrbitalSpec; at: Vec } | null {
  const tagged = parts.filter((s) => s.orb && KINDS.has(s.orb.kind));
  if (!tagged.length) return null;
  const t = tagged[0].orb!;
  const kind = t.kind as OrbitalKind;
  const vec = (v: number[] | undefined): V3 | undefined => (v?.length === 3 ? [v[0], v[1], v[2]] : undefined);
  const up = vec(t.up), right = vec(t.right);
  // (a p orbital from before its upper lobe was put over the structure is behind it, and stays so)
  const old = kind === 'p' && !up && !tagged.some((s) => s.orb!.front || s.orb!.gap !== undefined);
  const base = { kind, ...(t.fixed ? { fixed: true } : {}), ...(t.behind || old ? { behind: true } : {}), ...(t.face ? { face: true } : {}), look: (LOOKS.has(t.look) ? t.look : 'shaded') as OrbitalLook, ...(lobeStyle(t.style) ? { style: lobeStyle(t.style) } : {}), ...(t.flip ? { flip: true } : {}), ...(t.colours ? { colours: t.colours } : {}) };
  // seen in perspective: a lobe's width tells the size, whichever way it is turned, and the angle is the way the orbital leans on the page
  if (up && kind !== 's') {
    const part = tagged.find((s) => s.kind === 'geo' && lobeDirs(kind, up, up)[s.orb!.part]) ?? tagged[0];
    const l = lobeDirs(kind, up, right ?? across(up))[part.orb!.part];
    const size = l ? lobeLength(part) / l.k : Math.abs(part.x2 - part.x1) / 2 / 0.62;
    // (where the lobe is drawn for an atom at the origin says how far its middle is from the atom)
    const off = l ? shapeCentre(lobeAlong({ x: 0, y: 0 }, drawnDir(base, l.dir), size * l.k)) : { x: 0, y: 0 }, mid = shapeCentre(part), out = l && part.orb!.gap ? shapeAxis(part) : null;
    if (out) { off.x += out.x * part.orb!.gap!; off.y += out.y * part.orb!.gap!; }
    return { spec: { ...base, up, ...(right ? { right } : {}), angle: angleOfDir({ x: up[0], y: up[1] }), size }, at: { x: mid.x - off.x, y: mid.y - off.y } };
  }
  // a lobe tells the angle, the size and the middle (its point)
  const lobe = tagged.find((s) => s.kind === 'geo' && lobeOf(kind, s.orb!.part));
  if (lobe) {
    const g = lobeOf(kind, lobe.orb!.part)!;
    const len = Math.abs(lobe.y2 - lobe.y1), r = ((lobe.rot ?? 0) * Math.PI) / 180, mid = shapeCentre(lobe), out = len / 2 + (lobe.orb!.gap ?? 0);
    return { spec: { ...base, angle: degrees((lobe.rot ?? 0) - g.off), size: len / g.k }, at: { x: mid.x - Math.sin(r) * out, y: mid.y + Math.cos(r) * out } };
  }
  // an s orbital's sphere (or a dz²'s ring on its own): its middle, and its size across
  const o = tagged[0];
  const half = Math.abs(o.x2 - o.x1) / 2;
  return { spec: { ...base, angle: kind === 'dz2' ? degrees(o.rot ?? 0) : 0, size: half / (kind === 's' ? 0.42 : 0.62) }, at: shapeCentre(o) };
}

/** The parts of the orbital the shape `id` is part of (the parts grouped with it), or none. */
export function orbitalParts(doc: Doc, id: number): Shape[] {
  const s = doc.shapes.get(id);
  if (!s?.orb) return [];
  if (s.orb.kind === 'pi' && s.orb.id !== undefined) return piObjects([...doc.shapes.values()].filter((x) => x.orb?.kind === 'pi' && x.orb.id === s.orb!.id)).find((l) => l.includes(s))!;
  if (s.grp === undefined) return [s];
  // Orbitals grouped together (Group on two p orbitals) share a group: each part says which orbital it
  // is one of (its orbital number), so parts copied from two orbitals, or left when others were taken
  // out, stay two orbitals (coordinators #1164, from #1145).
  const own = s.orb.id;
  if (own !== undefined) return [...doc.shapes.values()].filter((x) => x.grp === s.grp && x.orb?.id === own).sort(byPart);
  // A part with no orbital number (a file from before they were kept): see legacyRuns.
  const same = [...doc.shapes.values()].filter((x) => x.grp === s.grp && x.orb?.id === undefined && x.orb?.kind === s.orb!.kind);
  return legacyRuns(same).find((r) => r.includes(s)) ?? [s];
}

/**
 * The lobes of one π system's orbital are one object by their number, ungrouped or put in other groups
 * too: each lobe can then be picked and styled alone, and they still follow the structure together.
 * Two whole objects with one number (a file put together by hand) are told apart by their groups.
 */
function piObjects(same: Shape[]): Shape[][] {
  same.sort(byPart);
  if (!same.some((x, i) => i && x.orb!.part === same[i - 1].orb!.part)) return [same];
  const by = new Map<number | undefined, Shape[]>();
  for (const x of same) { const l = by.get(x.grp); if (l) l.push(x); else by.set(x.grp, [x]); }
  return [...by.values()];
}

const byPart = (a: Shape, b: Shape) => a.orb!.part - b.orb!.part || a.id - b.id;

/**
 * The orbitals among parts of one group and kind that have no orbital number: the parts of a kind were
 * added in a row, numbered from 0, so a part numbered no higher than the one before starts the next
 * orbital (coordinators #796, from #523).
 */
function legacyRuns(parts: Shape[]): Shape[][] {
  const runs: Shape[][] = [];
  for (const x of [...parts].sort((a, b) => a.id - b.id)) {
    const run = runs[runs.length - 1];
    // (a part with no number, from a damaged file, is an orbital of its own)
    const n = x.orb!.part, last = run?.[run.length - 1].orb!.part;
    if (run && Number.isFinite(n) && Number.isFinite(last) && n > last!) run.push(x);
    else runs.push([x]);
  }
  return runs;
}

/**
 * `orbitalParts` for many shapes of one drawing: the drawing's shapes are gone through once (parts
 * bucketed by group and orbital number, or by group and kind where they have none, each bucket sorted
 * once) and each call is a lookup. Not to be kept past a change to the drawing.
 */
export function orbitalPartsOf(doc: Doc): (id: number) => Shape[] {
  let by: Map<number, Shape[]> | null = null;
  const build = (): Map<number, Shape[]> => {
    const out = new Map<number, Shape[]>();
    const numbered = new Map<string, Shape[]>(), legacy = new Map<string, Shape[]>(), pi = new Map<string, Shape[]>();
    const put = (m: Map<string, Shape[]>, k: string, x: Shape) => { const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); };
    for (const x of doc.shapes.values()) {
      if (!x.orb) continue;
      if (x.orb.kind === 'pi' && x.orb.id !== undefined) put(pi, String(x.orb.id), x);
      else if (x.grp === undefined) out.set(x.id, [x]);
      else if (x.orb.id !== undefined) put(numbered, `${x.grp}|${x.orb.id}`, x);
      else put(legacy, `${x.grp}|${x.orb.kind}`, x);
    }
    for (const l of pi.values()) for (const o of piObjects(l)) for (const x of o) out.set(x.id, o);
    for (const l of numbered.values()) { l.sort(byPart); for (const x of l) out.set(x.id, l); }
    for (const l of legacy.values()) for (const r of legacyRuns(l)) for (const x of r) out.set(x.id, r);
    return out;
  };
  // (a shape that is no part of an orbital is answered without the index: selecting a box or an
  //  arrow in a drawing of many orbitals shouldn't walk them all, and the index holds no such shape)
  return (id) => { if (!doc.shapes.get(id)?.orb) return []; by ??= build(); return by.get(id) ?? []; };
}

/** The atom an orbital's parts are stuck to, if any. */
export function orbitalAtom(doc: Doc, parts: Shape[]): number | undefined {
  const id = parts.find((s) => s.pin?.on === 'atom')?.pin?.ref[0];
  return id !== undefined && doc.atoms.has(id) ? id : undefined;
}

/**
 * Orbital numbers no orbital has yet, one at a time (OrbitalTag.id): each one above the numbers `used`,
 * and once those reach the largest number a file keeps for an id (2^32 − 1), the lowest numbers
 * not used, so a number is never one a file would not keep.
 */
export function orbitalIdSource(used: Iterable<number>): () => number {
  const taken = new Set<number>(used);
  let top = Math.max(0, maxOf(taken)), low = 0;
  return () => {
    let n: number;
    if (top < MAX_OBJECT_ID) n = ++top;
    else { n = low + 1; while (taken.has(n)) n++; low = n; }
    taken.add(n);
    return n;
  };
}

/** An orbital number no orbital in the drawing has yet (OrbitalTag.id). */
export function newOrbitalId(doc: Doc): number {
  const used: number[] = [];
  for (const s of doc.shapes.values()) if (s.orb?.id !== undefined) used.push(s.orb.id);
  return orbitalIdSource(used)();
}

/** A pin that also holds an orbital's direction in space. */
export function pinIn3d(doc: Doc, pin: Pin, spec: Pick<OrbitalSpec, 'up' | 'right'>): Pin {
  const dir3 = spec.up && intoFrame(doc, pin, spec.up), right3 = spec.right && intoFrame(doc, pin, spec.right);
  const { dir3: _d, right3: _r, ...rest } = pin;
  return { ...rest, ...(dir3 ? { dir3 } : {}), ...(right3 ? { right3 } : {}) };
}

/** The hybrid orbitals, which point away from their atom's bonds. */
export const HYBRIDS: ReadonlySet<OrbitalKind> = new Set(['sp', 'sp2', 'sp3']);

/** Which way an orbital put on an atom seen in perspective points: a p square to the plane of the atom's bonds, a hybrid away from them, the rest (and one with a rotation typed in) along the page at its angle. */
function standing(doc: Doc, spec: OrbitalSpec, atom: number): Pick<OrbitalSpec, 'up' | 'right'> {
  const r = (spec.angle * Math.PI) / 180, page: V3 = [Math.sin(r), -Math.cos(r), 0];
  const hybrid = HYBRIDS.has(spec.kind);
  const up = (!spec.fixed && (spec.kind === 'p' ? atomNormal(doc, atom) ?? facingBond(doc, atom) : hybrid ? awayFromBonds(doc, atom) ?? atomNormal(doc, atom) : null)) || page;
  // (a p's shaded lobe toward the reader, or up the page where neither end is nearer)
  const s = spec.kind === 'p' && (Math.abs(up[2]) > 0.02 ? up[2] < 0 : up[1] > 0) ? -1 : 1;
  const way = up.map((v) => v * s || 0) as V3;
  return { up: way, ...(spec.kind === 'd' ? { right: across(way) } : {}) };
}

/**
 * Put an orbital in the drawing (inside an edit), centred on `at`: grouped when it has more than
 * one part, and stuck to `atom` when given. Returns the ids of its parts.
 */
export function putOrbital(doc: Doc, asked: OrbitalSpec, at: Vec, atom?: number, grp?: number): number[] {
  const given = { ...asked, line: lobeLine(doc) };
  const spec = atom !== undefined && !given.up && given.kind !== 's' && inPerspective(doc, atom) ? { ...given, ...standing(doc, given, atom) } : given;
  const depth = orbitalDepths(spec);
  // (put in from the back, so the part nearest the reader is drawn last)
  const shapes = orbitalShapes(spec, at, newOrbitalId(doc), atom !== undefined ? labelGap(doc, atom) : undefined).sort((a, b) => depth[a.orb!.part] - depth[b.orb!.part]);
  const g = grp ?? (shapes.length > 1 ? newGroupNumber(doc) : undefined);
  return shapes.map((sh) => {
    const flat = atom !== undefined ? makePin(doc, 'atom', [atom], shapeCentre(sh), shapeAxis(sh)) ?? undefined : undefined;
    const pin = flat && spec.up ? pinIn3d(doc, flat, spec) : flat;
    return doc.addShape({ ...(atom !== undefined ? offLabels(doc, atom, sh) : sh), ...(g !== undefined ? { grp: g } : {}), ...(pin ? { pin } : {}) }).id;
  });
}

/**
 * Draw an orbital again with other settings (inside an edit): its parts give way to new ones in
 * the same place, group and drawing layer, on the same atom. Returns the new parts' ids.
 */
export function redrawOrbital(doc: Doc, parts: Shape[], want: OrbitalSpec): number[] {
  const now = readOrbital(parts);
  if (!now) return [];
  const spec = { ...want };
  // seen in perspective, a new angle turns it on the page, still leaning out of it as it did (one seen end-on is laid along the page)
  const kept = !!now.spec.up && spec.up?.join() === now.spec.up.join();
  // (another kind of orbital, or one that follows the molecule again, takes its own direction on the atom)
  if (kept && !spec.fixed && (now.spec.fixed || spec.kind !== now.spec.kind) && Math.abs(spec.angle - now.spec.angle) < 1e-3) { delete spec.up; delete spec.right; } else if (now.spec.up && kept && Math.abs(spec.angle - now.spec.angle) > 1e-3) {
    const r = ((spec.angle - now.spec.angle) * Math.PI) / 180, a = (spec.angle * Math.PI) / 180;
    if (Math.hypot(now.spec.up[0], now.spec.up[1]) < 0.05) { spec.up = [Math.sin(a), -Math.cos(a), 0]; delete spec.right; } else {
      spec.up = turnedOnPage(now.spec.up, r);
      if (spec.right) spec.right = turnedOnPage(spec.right, r);
    }
  }
  if (spec.kind === 'd' && spec.up && !spec.right) spec.right = across(spec.up);
  const atom = orbitalAtom(doc, parts);
  const at = atom !== undefined ? doc.atoms.get(atom)! : now.at;
  // what was changed by hand on a lobe stays on it (new phases or phase colors paint its fill anew; another shading doesn't, as for a π system's); a lobe that wasn't there gets what all the others have
  const given = orbitalShapes({ ...now.spec, line: lobeLine(doc) }, now.at), hand = new Map(parts.map((s) => [s.orb!.part, s.lineWidth === undefined && !s.bold ? {} : lobeByHand(s, given[s.orb!.part] ? { ...given[s.orb!.part], ...(s.orb!.veil ? { transparency: VEIL, lineTransparency: VEIL } : {}) } : s)]));
  if (spec.look !== now.spec.look || !!spec.flip !== !!now.spec.flip || spec.colours?.join() !== now.spec.colours?.join()) for (const h of hand.values()) for (const k of LOBE_PAINT) delete h[k];
  // (its outline only: the fill tells the phases apart. An orbital with no line width of its own, and no Bold, which takes it away, is from before lobes had one, and was drawn in other colors.)
  const common = sharedLook([...hand.values()]);
  for (const k of LOBE_PAINT) delete common[k];
  const keep = parts[0];
  const grp = keep.grp;
  for (const s of parts) doc.removeShape(s.id);
  const ids = putOrbital(doc, spec, { x: at.x, y: at.y }, atom, grp);
  // (in its group's name too, and in the group inside that group it was in)
  if (grp !== undefined && (keep.grpName || keep.grpPath)) for (const id of ids) doc.updateShape(id, { ...(keep.grpName ? { grpName: keep.grpName } : {}), ...(keep.grpPath ? { grpPath: [...keep.grpPath] } : {}) });
  for (const id of ids) { const h = (spec.kind === now.spec.kind && hand.get(doc.shapes.get(id)!.orb!.part)) || common; if (Object.keys(h).length) doc.updateShape(id, h); }
  // in front of or behind other things as it was
  // (unless its lobes go to other sides of the structure now)
  const front = new Map(parts.map((s) => [s.orb!.part, !!s.orb!.front]));
  const same = ids.every((id) => { const o = doc.shapes.get(id)!.orb!; return (front.get(o.part) ?? !!o.front) === !!o.front; });
  // (each lobe in its own place in the stack: a file gives the near ones and the far ones different ones)
  const places = new Map(parts.map((s) => [s.orb!.part, s.stack]));
  if (parts.some((s) => s.stack !== undefined) || keep.z !== undefined) for (const id of ids) doc.updateShape(id, { ...(same ? { stack: places.get(doc.shapes.get(id)!.orb!.part) ?? keep.stack } : {}), ...(keep.z !== undefined ? { z: keep.z } : {}) });
  return ids;
}

/** The orbitals among these shapes, each as its parts (an orbital is listed once, however many of its parts are given). */
export function orbitalsAmong(doc: Doc, ids: Iterable<number>): Shape[][] {
  const out: Shape[][] = [];
  const seen = new Set<number>(), partsOf = orbitalPartsOf(doc);
  for (const id of ids) {
    if (seen.has(id)) continue;
    const parts = partsOf(id);
    if (!parts.length) continue;
    for (const s of parts) seen.add(s.id);
    out.push(parts);
  }
  return out;
}

/** The orbital types with short names, for the Style panel. */
export const ORBITAL_KIND_NAMES: { value: OrbitalKind; label: string }[] = [
  { value: 'p', label: 'p' }, { value: 's', label: 's' }, { value: 'sp3', label: 'sp³ hybrid' }, { value: 'sp2', label: 'sp² hybrid' }, { value: 'sp', label: 'sp hybrid' },
  { value: 'd', label: 'd (cloverleaf)' }, { value: 'dz2', label: 'dz²' }, { value: 'lobe', label: 'Single lobe' },
];

/** The phase looks with short names, for the Style panel. */
export const ORBITAL_LOOK_NAMES: { value: OrbitalLook; label: string }[] = [
  { value: 'shaded', label: 'One phase shaded' }, { value: 'solid', label: 'One phase solid' }, { value: 'colour', label: 'Two colors' }, { value: 'outline', label: 'Outlines only' },
];

/** An angle typed in a Rotation box: degrees clockwise from up, or 'auto' (blank or "Auto"). */
export function readAngle(text: string | undefined): number | 'auto' {
  const t = (text ?? '').trim().replace(/°$/, '').trim();
  if (!t || /^auto/i.test(t)) return 'auto';
  const v = Number(t);
  return Number.isFinite(v) ? degrees(v) : 'auto';
}

/** Degrees clockwise from up for a direction. */
export const angleOfDir = (d: Vec): number => degrees((Math.atan2(d.x, -d.y) * 180) / Math.PI);

/**
 * The middle of the widest gap between these directions out of an atom (its bonds and what
 * already sits round it): where a single lobe goes. Straight up with nothing round it.
 */
export function openDirection(dirs: Vec[]): Vec {
  const angles = dirs.filter((d) => Math.hypot(d.x, d.y) > 1e-9).map((d) => Math.atan2(d.y, d.x)).sort((a, b) => a - b);
  if (!angles.length) return { x: 0, y: -1 };
  let best = angles[0] + Math.PI, widest = -1;
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i], b = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    // ties go to the gap nearest straight up
    const gap = b - a, mid = (a + b) / 2;
    const up = Math.abs(Math.atan2(Math.sin(mid + Math.PI / 2), Math.cos(mid + Math.PI / 2)));
    const bestUp = Math.abs(Math.atan2(Math.sin(best + Math.PI / 2), Math.cos(best + Math.PI / 2)));
    if (gap > widest + 1e-6 || (Math.abs(gap - widest) <= 1e-6 && up < bestUp)) { widest = gap; best = mid; }
  }
  return { x: Math.cos(best), y: Math.sin(best) };
}

/** Which ways out of an atom are taken: its bonds, and lone pairs, charges and orbital lobes sitting round it. */
export function takenDirections(doc: Doc, atomId: number): Vec[] {
  const a = doc.atoms.get(atomId);
  if (!a) return [];
  const L = doc.style.bondLength;
  const out: Vec[] = [];
  for (const n of doc.neighbors(atomId)) out.push({ x: n.x - a.x, y: n.y - a.y });
  for (const s of doc.shapes.values()) {
    const mine = s.pin?.on === 'atom' && s.pin.ref[0] === atomId;
    if (!mine && s.kind !== 'symbol') continue;
    const c = shapeCentre(s);
    const d = Math.hypot(c.x - a.x, c.y - a.y);
    if (d < 0.05 * L || (!mine && d > 0.8 * L)) continue;
    out.push({ x: c.x - a.x, y: c.y - a.y });
  }
  return out;
}

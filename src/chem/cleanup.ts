// Clean Up Structure: redraw a structure with even bond lengths and angles while keeping its
// overall shape and which way round everything is.
//
// Rings become regular polygons, fused on the same sides as drawn. Chains zig-zag at 120°,
// turning the same way as drawn. Around every atom the neighbours keep their order, so wedged
// stereocentres and cis/trans double bonds mean the same after the clean-up. The result is
// turned to match the original as closely as possible, squared to the 30° grid, and put back
// where the structure was. Ring systems that can't be made of regular polygons (bridged
// rings such as norbornane) keep their drawn shape, resized.

import { Vec, add, sub, mul, dist, dot, cross, angleOf, fromAngle, normAngle, distToSegment, DEG, inPolygon } from '../geom';
import { Doc, isWedge, outsideValence, turnedOverWedge, type Bond, type BondDisplay, type StereoLabel } from '../model';
import { hasAttachDiamond } from '../render/atom-marks';
import { fullStyle } from '../render/highlight';
import { bondWidths, labelBold } from '../style';
import { ringsThroughBond } from './aromatic';
import { FILL_MAX_RING } from './ring-fill';
import { depthCentres, flatStandIn, puckeredSixRing, shapedRingIn, sheetView, wavyFromShape } from './ring-views';
import { IN_LINE_SINE, cisTrans3d, type V3 } from './perspective';
import { atomStereoText, bondStereoText, stereoAnchor, stereoSense, mirrorRule, notCovalent, turnedDisplay, turnedHDot } from './stereo';
import { axisInDepth, axisTurns, drawnAxes } from './axis-keep';
import { bondLength, labelElement, lonePairBent } from './chemgeom';
import { spaceOf } from './atom-place';
import { atomsOnBonds, countCrossings, CROSSING, segmentsCross, untangleSystem } from './untangle';

export interface CleanAtom {
  x: number;
  y: number;
  /** Keep the neighbours in their drawn order round this atom even when that looks odd (a stereocentre). */
  keepOrder?: boolean;
  /** Drawn with a label (N, OH, CO2Me…), so it needs more room. */
  labelled?: boolean;
  /** Bent though it has two double bonds: a lone pair takes the third place (VSEPR: the S of SO2). */
  bent?: boolean;
}
/** The two atoms (indexes into the atom list) and the bond order. */
export type CleanBond = [number, number, number];

/** New positions for the atoms (same order), with bonds `L` long. */
export function cleanUp(atoms: CleanAtom[], bonds: CleanBond[], L: number, seeds: Vec[][] = [], axes: [number, number][] = []): Vec[] {
  return cleanUpVariants(atoms, bonds, L, seeds, axes)[0] ?? [];
}

/**
 * Ways of cleaning up the atoms (same order each), best first. A tidy structure has one; a
 * tangled cage can have a few different layouts. `seeds` are other starting shapes for the
 * same atoms (the chemistry engine's own layouts) to try when a ring system needs untangling.
 * `axes` are the bonds of chiral axes (a biaryl's) a wedge shows: neither side is turned or
 * mirrored about one to make room, which would draw the other atropisomer.
 */
export function cleanUpVariants(atoms: CleanAtom[], bonds: CleanBond[], L: number, seeds: Vec[][] = [], axes: [number, number][] = []): Vec[][] {
  const n = atoms.length;
  if (n === 0) return [[]];
  const orig = atoms.map((a) => ({ x: a.x, y: a.y }));
  if (n === 1) return [orig];
  const g = new Graph(n, bonds);
  g.bent = atoms.map((a) => !!a.bent);
  g.axes = new Set(axes.map(([a, b]) => key(a, b)));
  const keep = atoms.map((a) => !!a.keepOrder);
  const labelled = atoms.map((a) => !!a.labelled);
  const per = g.components().map((comp) => ({ comp, ways: layoutComponent(g, orig, keep, labelled, comp, L, seeds.filter((s) => s.length === n)) }));
  const count = Math.max(...per.map((p) => p.ways.length));
  const out: Vec[][] = [];
  for (let v = 0; v < count; v++) {
    const pos: Vec[] = new Array(n);
    for (const { comp, ways } of per) {
      const w = ways[Math.min(v, ways.length - 1)];
      for (const i of comp) pos[i] = w.get(i)!;
    }
    out.push(pos);
  }
  return out;
}

/**
 * New places for the atoms of some structures in a drawing (only the atoms that move). The places
 * alone: a layout may also need wedges turned over (CleanUpWay's displays and hDots), so a command uses
 * cleanUpWays or cleanUpOptions; this is for tests of where atoms go.
 */
export function cleanUpMoves(doc: Doc, structures: Iterable<Set<number>>): [number, Vec][] {
  const moves: [number, Vec][] = [];
  for (const f of structures) moves.push(...(cleanUpWays(doc, f)[0]?.moves ?? []));
  return moves;
}

/** One way of cleaning up a structure: new places for its atoms, and wedges turned over to keep each stereocentre as it was. */
export interface CleanUpWay {
  moves: [number, Vec][];
  displays: [number, BondDisplay][];
  /** Ring-fusion H-Dots and H-Dashes turned over to keep their atoms' configuration (the layout mirrors them). */
  hDots?: [number, 'dot' | 'dash'][];
  /** Left as drawn because every tidy layout turned a double bond in a large ring the other way round. */
  held?: boolean;
}

/**
 * Ways of cleaning up one structure in a drawing, best first. Most structures have one; a tangled
 * cage can have a few. `seeds` are other starting places for its atoms (the chemistry engine's
 * own layouts), tried when a ring system needs untangling.
 */
export function cleanUpWays(doc: Doc, f: Set<number>, seeds: Map<number, Vec>[] = [], given?: ReadonlyMap<number, number>): CleanUpWay[] {
  if (f.size < 2) return [];
  const ids = [...f];
  const index = new Map(ids.map((id, i) => [id, i]));
  const bonds: CleanBond[] = [];
  const stereo = new Set<number>();
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 !== id || !index.has(b.a2)) continue;
    bonds.push([index.get(b.a1)!, index.get(b.a2)!, b.order]);
    // the stereocentre a stereo bond describes: a wedge's narrow end (wedged, hashed, hollow or
    // wavy), or the end a plain bold, hashed or dashed bond is read for (as the chemistry engine reads it)
    const at = stereoAnchor(doc, b);
    if (at !== null) stereo.add(at);
  }
  // (an H-Dot or H-Dash shows its atom's configuration too)
  for (const id of ids) if (doc.atoms.get(id)!.hDot) stereo.add(id);
  // (an atom with two double bonds and electrons left over is bent, as VSEPR has it: the S of SO2,
  // the Se of SeO2 and a neutral P, which has room for a third bond, while the C of CO2 and an
  // allene's middle carbon stay straight; #797, from #195)
  const bent = (id: number) => {
    const a = doc.atoms.get(id)!;
    // (a label that is just the element's symbol, a styled S or one read from a file, is still the
    // element, and so is one with a mass number or a charge typed in, ³⁴S or S+, read with that
    // charge; a group label, Ph or CO2Me, is not one atom; coordinators #1174)
    const el = labelElement(a);
    if (!el) return false;
    const orders = (doc.adj.get(id) ?? []).map((b) => doc.bonds.get(b)!.order);
    if (orders.length !== 2 || orders[0] !== 2 || orders[1] !== 2) return false;
    return lonePairBent(el.z, el.charge);
  };
  const atoms = ids.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y, keepOrder: stereo.has(id), labelled: a.z !== 6 || !!a.label, bent: bent(id) }; });
  // the bond length the structure is drawn at (structures drawn smaller or larger keep their size)
  const L = bondLength(doc, doc.atoms.get(ids[0]));
  const starts = seeds.filter((m) => ids.every((id) => m.has(id))).map((m) => ids.map((id) => m.get(id)!));
  const ways: CleanUpWay[] = [];
  let held = false;
  const hold = haptoHold(doc, ids, index, bonds, L);
  const axes = drawnAxes(doc, ids);
  const axisBonds = axes.map((x): [number, number] => [index.get(x.ends[0])!, index.get(x.ends[1])!]);
  for (const out of cleanUpVariants(atoms, bonds, L, starts, axisBonds)) {
    hold(out);
    const hDots: [number, 'dot' | 'dash'][] = [];
    const kept = keepStereo(doc, ids, atoms, out, hDots, given);
    // a layout that turns a double bond in a large ring (8 atoms or more, as in (E)-cyclooctene)
    // the other way round can't be put right by moving atoms: it is not offered
    if (!kept) { held = true; continue; }
    // (a chiral axis the layout still drew the other way round: its wedges are turned over)
    const looks = new Map(kept);
    const turns = axisTurns(doc, ids, axes, (id) => out[index.get(id)!], looks);
    if (!turns) { held = true; continue; }
    for (const [id, d] of turns) looks.set(id, d);
    const moves: [number, Vec][] = [];
    out.forEach((p, i) => { if (dist(p, atoms[i]) > 1e-3) moves.push([ids[i], p]); });
    ways.push({ moves, displays: [...looks], ...(hDots.length ? { hDots } : {}) });
  }
  // none keeps the molecule: the structure stays as drawn
  return ways.length ? ways : [{ moves: [], displays: [], ...(held ? { held } : {}) }];
}

/**
 * A hapto complex is one structure, but a ring's middle (the end of its hapto bond) is joined to
 * the ring by no bond, so the ring and the metal are laid out as separate pieces. Afterwards
 * (this function, on each layout) each ring's middle is put back at the middle of its ring: the
 * metal's piece is moved, as a whole, so its first ring's middle lands there, and any other ring
 * on that metal (ferrocene's second Cp) is moved to its middle. Rings tied into one piece (an
 * ansa-metallocene's, by their bridge) can't each be moved: the metal's piece goes where it fits
 * them best, and each ring's middle is put at its ring.
 * A variable attachment's group also needs room beyond its ring.
 */
function haptoHold(doc: Doc, ids: number[], index: Map<number, number>, bonds: CleanBond[], L: number): (out: Vec[]) => void {
  const centres: [number, number[]][] = [];
  const variableRims = new Map<number, number[]>();
  ids.forEach((id, i) => {
    const a = doc.atoms.get(id)!;
    // (a variable attachment sits at the middle of its whole ring, as the drawing puts it, not
    // of the atoms it may be on)
    // (or of its atoms, when the whole ring isn't being cleaned up)
    const ring = a.multi && a.ringOf?.filter((r) => doc.atoms.has(r));
    const m = ring && ring.length > 2 && ring.every((r) => index.has(r)) ? ring : a.multi;
    if (!m?.length || !m.every((r) => index.has(r))) return;
    centres.push([i, m.map((r) => index.get(r)!)]);
    if (!a.variable) return;
    // MOL and some CDXML files carry the attachment atoms without a separate ring.
    const rim = ring && ring.length > 2 ? ring : (doc.adj.get(m[0]) ?? [])
      .flatMap((id) => ringsThroughBond(doc, id, FILL_MAX_RING))
      .filter((r) => m.every((id) => r.includes(id))).sort((a, b) => a.length - b.length)[0] ?? m;
    variableRims.set(i, rim);
  });
  if (!centres.length) return () => {};
  // the pieces the layout works on: atoms joined by bonds
  const up = ids.map((_, i) => i);
  const find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (const [a, b] of bonds) up[find(a)] = find(b);
  const variableGroups = new Map<number, { centre: number; rim: number[] }[]>();
  for (const [centre, rim] of variableRims) {
    const piece = find(centre);
    if (rim.some((id) => index.has(id) && find(index.get(id)!) === piece)) continue;
    const anchors = variableGroups.get(piece) ?? [];
    anchors.push({ centre, rim });
    variableGroups.set(piece, anchors);
  }
  return (out) => {
    const placed = new Set<number>();
    const shift = (piece: number, dx: number, dy: number) => {
      for (let i = 0; i < out.length; i++) if (find(i) === piece) out[i] = { x: out[i].x + dx, y: out[i].y + dy };
    };
    const midOf = (ring: number[]) => ({ x: ring.reduce((s, i) => s + out[i].x, 0) / ring.length, y: ring.reduce((s, i) => s + out[i].y, 0) / ring.length });
    for (const [c, ring] of centres) {
      const mid = midOf(ring);
      const metal = find(c), own = find(ring[0]);
      if (metal === own) { out[c] = mid; continue; }
      if (!placed.has(metal)) {
        // (every ring of this metal in that same piece, as an ansa-metallocene's two Cp rings tied
        // by their bridge: the metal's piece goes where it fits them all best, on average)
        const same = centres.filter(([c2, r2]) => find(c2) === metal && find(r2[0]) === own);
        let dx = 0, dy = 0;
        for (const [c2, r2] of same) { const m = midOf(r2); dx += m.x - out[c2].x; dy += m.y - out[c2].y; }
        shift(metal, dx / same.length, dy / same.length);
        placed.add(metal);
        placed.add(own);
      } else if (!placed.has(own)) { shift(own, out[c].x - mid.x, out[c].y - mid.y); placed.add(own); continue; }
      // both pieces placed: the ring's middle goes to the ring, so the ring stays on its metal
      out[c] = midOf(ring);
    }
    // Move each independently laid-out variable group together, with its points still on their rings.
    const point = (id: number) => { const i = index.get(id); return i === undefined ? doc.atoms.get(id)! : out[i]; };
    for (const [piece, anchors] of variableGroups) {
      const members = ids.map((_, i) => i).filter((i) => find(i) === piece);
      if (members.some((i) => { const a = doc.atoms.get(ids[i])!; return a.multi && !a.variable; })) continue;
      const group = members.filter((i) => !doc.atoms.get(ids[i])!.multi);
      // (a group joined to two rings, as a CH2 between two such points, can't be pushed past
      // both: it stays where the layout put it)
      if (anchors.length !== 1) continue;
      const c = anchors[0].centre;
      const bond = bonds.find(([a, b]) => a === c || b === c);
      if (!bond || !group.length) continue;
      const origin = out[c];
      const first = out[bond[0] === c ? bond[1] : bond[0]];
      // A point on one edge of its ring (read from a file) sends the group out past that edge,
      // not across the ring; a point at the ring's middle keeps the direction of the layout.
      const rimMid = centroid(anchors[0].rim.map(point));
      const dir = dist(origin, rimMid) > 0.1 * L ? fromAngle(angleOf(sub(origin, rimMid))) : fromAngle(angleOf(sub(first, origin)));
      const near = group.reduce((min, i) => Math.min(min, dot(sub(out[i], origin), dir)), Infinity);
      const far = anchors.reduce((max, { rim }) => {
        const pts = rim.map(point), mid = centroid(pts);
        const radius = pts.reduce((r, p) => Math.max(r, dist(p, mid)), 0);
        return Math.max(max, dot(sub(mid, origin), dir) + radius);
      }, -Infinity);
      const extra = far + 0.8 * L - near;
      if (extra > 0 && Number.isFinite(extra)) for (const i of group) out[i] = add(out[i], mul(dir, extra));
    }
    if (variableGroups.size) for (const [c, ring] of centres) out[c] = midOf(ring);
  };
}

/**
 * A bond as a mirror image that means the same molecule draws it: a stereo bond turned over, any
 * other bond as it is (mirrorRule, stereo.ts). Flip Keeping Configuration, Orient Like, Clean
 * Up's flipped layouts, Turn in 3-D and templates placed mirrored all use it; for many bonds of
 * one drawing, make the rule once and ask it for each.
 */
export function turnedOver(doc: Doc, b: Bond, rule: (b: Bond) => BondDisplay = mirrorRule(doc)): BondDisplay {
  return rule(b);
}

/**
 * The bonds between atoms of a set, found from the atoms' own bonds (not by looking through every
 * bond in the drawing, which made Clean Up of a big drawing take time in its size squared).
 */
export function bondsWithin(doc: Doc, atoms: Set<number>): Bond[] {
  const out: Bond[] = [];
  for (const id of atoms) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid);
    if (b && b.a1 === id && atoms.has(b.a2)) out.push(b);
  }
  return out;
}

/** Does a structure look tangled: bonds crossing, or atoms on top of one another? */
export function looksTangled(doc: Doc, f: Set<number>): boolean {
  const ids = [...f];
  const L = bondLength(doc, doc.atoms.get(ids[0]));
  const pos = new Map(ids.map((id) => { const a = doc.atoms.get(id)!; return [id, { x: a.x / L, y: a.y / L }]; }));
  const edges: [number, number][] = bondsWithin(doc, f).map((b) => [b.a1, b.a2]);
  if (countCrossings(edges, pos)) return true;
  // (from left to right, so that each atom is measured only against those just beside it)
  const pts = [...pos.values()].sort((p, q) => p.x - q.x);
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length && pts[j].x - pts[i].x < 0.3; j++) if (dist(pts[i], pts[j]) < 0.3) return true;
  return false;
}

/** A whole cleaned-up structure: where every atom goes and how every bond is drawn. */
export interface CleanUpOption {
  pos: Map<number, Vec>;
  displays: Map<number, BondDisplay>;
  /** What it is, for the Clean Up Options window ("Best fit", "Layout 2", "Rotated 30° left"…). */
  label: string;
  /** The stereo bonds among them, turned over in a mirror image (see mirrorRule). */
  stereo?: Set<number>;
  /** Left as drawn: no tidy layout keeps a large ring's double bond the way it is drawn. */
  held?: boolean;
  /** Bonds drawn from the other end (a wedge put on to show a configuration a ring's shape showed). */
  ends?: Map<number, [number, number]>;
  /** Atoms' depths (undefined: none), where they change or are turned over with a mirror image. */
  depth?: Map<number, number | undefined>;
  /** Ring-fusion H-Dots and H-Dashes, turned over (dot for dash) in a mirror image so each keeps its configuration. */
  hDot?: Map<number, 'dot' | 'dash'>;
  /** Atoms whose H-Dot or H-Dash says nothing as drawn (a ring turned in 3-D, a group moved since): taken off, or the flat drawing would give a configuration the drawing had none of. */
  unmark?: number[];
}

const CLEAN_UP_TURNS = [
  { deg: 30, mirror: false, label: 'Rotated 30° left' },
  { deg: -30, mirror: false, label: 'Rotated 30° right' },
  { deg: 0, mirror: true, label: 'Flipped left to right' },
  { deg: 180, mirror: true, label: 'Flipped top to bottom' },
];

/**
 * The ways Clean Up can offer for one structure, best first: each different layout, then the
 * best one turned a little either way and flipped. Clean Up uses the first; pressed again on
 * the same structure it steps through the rest; Clean Up Options shows them all.
 */
export function cleanUpOptions(doc: Doc, f: Set<number>, seeds: Map<number, Vec>[] = [], shapes = true, given?: ReadonlyMap<number, number>): CleanUpOption[] {
  // Rings drawn as chairs or boats show their configuration by their shape and depth, which a
  // tidy flat layout loses: the structure is cleaned up as the chemistry engine is shown it (flat,
  // with wedges: flatStandIn), and the wedges and flat drawing (no depths) are what Clean Up puts.
  const stand = shapes ? flatStandIn(doc, f) : null;
  if (stand) {
    const copy = new Doc();
    copy.style = { ...doc.style };
    copy.bulk(() => {
      for (const id of f) {
        const a = doc.atoms.get(id)!, m = stand.moves.get(id);
        copy.addAtom(0, 0, a.z, { ...structuredClone(a), x: m?.x ?? a.x, y: m?.y ?? a.y, depth: undefined, ...(stand.unread?.has(id) ? { hDot: undefined } : {}), ...(stand.dots?.has(id) ? { hDot: stand.dots.get(id) } : {}) });
      }
      for (const b of bondsWithin(doc, f)) {
        const n = stand.bonds.get(b.id);
        copy.addBond(0, 0, b.order, b.display, { ...structuredClone(b), ...(n ?? {}) });
      }
    });
    const ends = new Map<number, [number, number]>();
    for (const [id, n] of stand.bonds) { const b = doc.bonds.get(id); if (b && b.a1 !== n.a1) ends.set(id, [n.a1, n.a2]); }
    const depth = new Map<number, number | undefined>();
    for (const id of f) if (doc.atoms.get(id)!.depth !== undefined) depth.set(id, undefined);
    const unmark = [...f].filter((id) => stand.unread?.has(id) && doc.atoms.get(id)!.hDot);
    // (the stand-in has no depths: a double bond whose E or Z the depths give, seen edge-on or
    // beside the chair or boat, is read here, from the drawing, and kept so; review of #795)
    const ids = [...f], index = new Map(ids.map((id, i) => [id, i]));
    const given = new Map(doubleBondReadings(doc, ids, index, covalentIndexes(doc, ids, index), ids.map((id) => doc.atoms.get(id)!))
      .filter((r) => r.deep).map((r) => [r.bid, r.was]));
    return cleanUpOptions(copy, f, seeds, false, given).map((o) => (o.held ? {
      // (left as drawn: the chair or boat itself, not the flat one it was tried from)
      ...o, pos: new Map([...f].map((id) => [id, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }])), displays: new Map([...o.displays.keys()].map((id) => [id, doc.bonds.get(id)!.display])),
    } : { ...o, ...(stand.dots ? { hDot: new Map([...stand.dots, ...(o.hDot ?? [])]) } : {}), ...(unmark.length ? { unmark } : {}), ...(ends.size ? { ends } : {}), ...(depth.size ? { depth } : {}) }));
  }
  const ways = cleanUpWays(doc, f, seeds, given);
  if (!ways.length) return [];
  const base = new Map([...f].map((id) => [id, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }]));
  const bonds = bondsWithin(doc, f);
  const rule = mirrorRule(doc);
  const stereo = new Set(bonds.filter((b) => rule(b) !== b.display).map((b) => b.id));
  // (atoms drawn in perspective keep their depths; a mirror image turns them over. A ring drawn
  // as a chair or boat that shows no configuration (its groups wavy, or none) is drawn flat, with
  // no depths left, and the wavy bonds its shape drew are plain again)
  const shaped = shapes && shapedRingIn(doc, f);
  const depth = new Map<number, number | undefined>();
  for (const id of f) { const z = doc.atoms.get(id)!.depth; if (z !== undefined) depth.set(id, shaped ? undefined : z); }
  const hDot0 = new Map<number, 'dot' | 'dash'>();
  for (const id of f) { const h = doc.atoms.get(id)!.hDot; if (h) hDot0.set(id, h); }
  // (the depths of a structure turned in 3-D go with where its atoms were: one with a chiral axis they no longer
  // read as drawn is flat, or the next turn, which reads the axis from them, draws the other atropisomer)
  const flat = depth.size && !shaped && drawnAxes(doc, f).some((x) => x.ranked) && !depthCentres(doc, new Set(f)).size;
  const opts: CleanUpOption[] = ways.map((w, i) => {
    const hDot = new Map([...hDot0, ...(w.hDots ?? [])]);
    const pos = new Map(base);
    for (const [id, p] of w.moves) pos.set(id, p);
    const displays = new Map(bonds.map((b) => [b.id, shaped && wavyFromShape(b) ? 'solid' as BondDisplay : b.display]));
    for (const [id, d] of w.displays) displays.set(id, d);
    return { pos, displays, stereo, label: i === 0 ? 'Best fit' : `Layout ${i + 1}`, ...(w.held ? { held: true } : {}), ...(depth.size ? { depth: flat && !axisInDepth(doc, f, pos, displays) ? new Map([...depth.keys()].map((id) => [id, undefined])) : depth } : {}), ...(hDot.size ? { hDot } : {}) };
  });
  const best = opts[0];
  for (const { deg, mirror, label } of CLEAN_UP_TURNS) opts.push(turnOption(best, deg, mirror, label));
  // keep only the ones that look different (a cyclohexane ring turned 60° is the same picture)
  const L = bondLength(doc, doc.atoms.get([...f][0]));
  const cache: LookCache = { atoms: new Map(), bonds: new Map() };
  const looks = opts.map((o) => optionLook(doc, o, cache));
  const out: CleanUpOption[] = [];
  const kept: number[] = [];
  opts.forEach((o, i) => {
    if (kept.some((k) => sameLook(looks[k], looks[i], L * 0.15))) return;
    kept.push(i);
    out.push(o);
  });
  return out;
}

/** Group options for several structures, with one row per choice. */
export function groupCleanUpOptions(lists: CleanUpOption[][]): CleanUpOption[][] {
  const byStructure = lists.filter((list) => list.length);
  if (!byStructure.length) return [];
  const byLabel = byStructure.map((list) => new Map(list.map((o) => [o.label, o] as const)));
  const rows: CleanUpOption[][] = [];

  // Every structure's other layouts, Layout 2 with Layout 2: a structure without that one (fewer
  // different layouts, or one dropped as the same picture) stays at its best fit in that row.
  const layouts: string[] = [];
  for (const list of byStructure) {
    for (const { label } of list) {
      if (!CLEAN_UP_TURNS.some((turn) => turn.label === label) && !layouts.includes(label)) layouts.push(label);
    }
  }
  const rank = (label: string) => Number(/^Layout (\d+)$/.exec(label)?.[1] ?? 1);
  layouts.sort((a, b) => rank(a) - rank(b));
  for (const label of layouts) {
    // (a stand-in is a copy, so moving one row's structures doesn't move another's)
    rows.push(byLabel.map((list, i) => list.get(label) ?? turnOption(byStructure[i][0], 0, false, label)));
  }
  // A transform skipped for symmetry can still be applied to the best layout.
  for (const { label, deg, mirror } of CLEAN_UP_TURNS) {
    if (!byLabel.some((list) => list.has(label))) continue;
    rows.push(byLabel.map((list, i) => list.get(label) ?? turnOption(byStructure[i][0], deg, mirror, label)));
  }
  return rows;
}

/**
 * An option turned `deg` degrees (anticlockwise on screen) about its centre, and mirrored left to
 * right first if asked (wedges turned over and depths reversed, to keep the same molecule).
 */
export function turnOption(o: CleanUpOption, deg: number, mirror: boolean, label = o.label): CleanUpOption {
  const pts = [...o.pos.values()];
  const c = centroid(pts);
  const t = (-deg * Math.PI) / 180; // the page's y axis points down
  const cs = Math.cos(t), sn = Math.sin(t);
  const pos = new Map<number, Vec>();
  for (const [id, p] of o.pos) {
    const d = sub(p, c);
    const m = mirror ? { x: -d.x, y: d.y } : d;
    pos.set(id, add(c, { x: m.x * cs - m.y * sn, y: m.x * sn + m.y * cs }));
  }
  const displays = new Map(o.displays);
  if (mirror) for (const [id, d] of displays) displays.set(id, o.stereo ? (o.stereo.has(id) ? turnedDisplay(d) : d) : turnedOverWedge(d));
  const depth = o.depth && mirror ? new Map([...o.depth].map(([id, z]) => [id, z === undefined ? undefined : -z])) : o.depth;
  const hDot = o.hDot && mirror ? new Map([...o.hDot].map(([id, h]) => [id, turnedHDot(h)])) : o.hDot;
  return { pos, displays, label, stereo: o.stereo, ...(o.ends ? { ends: o.ends } : {}), ...(depth ? { depth } : {}), ...(hDot ? { hDot } : {}), ...(o.unmark ? { unmark: o.unmark } : {}) };
}

function stereoLook(text: string | null, label: StereoLabel | undefined): string | [string, number, number, number, boolean] {
  if (!text) return '';
  return label ? [text, label.dx, label.dy, label.size, !!label.italic] : text;
}

/** Each atom's and bond's look, built once for all of a structure's options. */
type LookCache = { atoms: Map<string, string>; bonds: Map<string, string> };

/** What an option looks like: its atoms and bond middles about its centre, each with what it is. */
function optionLook(doc: Doc, o: CleanUpOption, cache: LookCache): { kind: string; p: Vec }[] {
  const st = doc.style;
  const c = centroid([...o.pos.values()]);
  // (everything drawn on an atom, not only its element: a flip that swaps two labels, charges,
  // mass numbers, radicals, shown carbons, H-Dots, colors or numbers is another picture, and so is
  // one that swaps two labels' direction, stacking, face, font, size or raised characters, an R/S
  // label as drawn or a charge left to a circled symbol)
  const out = [...o.pos].map(([id, p]) => {
    // (only an option's H-Dots differ between options: the rest of an atom's look is the same)
    const key = `${id}|${o.hDot?.get(id) ?? ''}`;
    const known = cache.atoms.get(key);
    if (known !== undefined) return { kind: known, p: sub(p, c) };
    const a = doc.atoms.get(id);
    // Match the atom labels drawn by the renderer, including isotopic carbons.
    const drawn = a && !a.attach && !a.multi && (!!a.label || a.z !== 6 || !!a.showCarbon || !!a.isotope);
    const kind = a ? 'a' + JSON.stringify([a.z, a.label ?? '', a.charge ?? 0, a.isotope ?? 0, a.radical ?? '', !!a.showCarbon, o.hDot?.get(id) ?? a.hDot ?? '',
      a.color ?? '', a.highlight ? [a.highlight, fullStyle(a.hl), a.s ?? 1] : null, a.attach ?? '', hasAttachDiamond(a) ? a.attachNum ?? '' : '',
      a.showNumber ? a.atomNumber ?? '' : '', a.mapNo ?? 0, a.enhStereo ?? null,
      drawn ? [a.just, a.stacked ?? '', !!a.centred, labelBold(st, a), (a.font?.trim() || st.labelFont.trim() || 'Arial').toLowerCase(),
        a.label ? a.labelMarks ?? '' : '', a.s ?? 1, a.supDigits ?? null, !!a.stackedLoose] : 0,
      !!a.charge && !!a.hideCharge, stereoLook(atomStereoText(a, doc.stereo), a.stereoLabel)]) : 'a0';
    cache.atoms.set(key, kind);
    return { kind, p: sub(p, c) };
  });
  // (and a bond's color, width, second line, highlight and shown E/Z label, besides its order and look)
  for (const [id, d] of o.displays) {
    const b = doc.bonds.get(id)!;
    const p = o.pos.get(b.a1)!, r = o.pos.get(b.a2)!;
    const key = `${id}|${d}`;
    const known = cache.bonds.get(key);
    if (known !== undefined) { out.push({ kind: known, p: sub(mul(add(p, r), 0.5), c) }); continue; }
    const line2 = b.hybrid ? `hybrid${b.hybrid}` : b.line2 ?? '';
    const wide = d === 'bold' || d === 'hash' || isWedge(d) || line2 === 'bold' || line2 === 'hash' ||
      doc.atoms.get(b.a1)?.attach === 'Wavy' || doc.atoms.get(b.a2)?.attach === 'Wavy';
    const style = JSON.stringify([b.color ?? '', b.s ?? 1, line2, b.order === 1.5 ? [!!b.circle, !!b.plain] : 0,
      wide ? bondWidths(st, b).boldWidth : null, b.highlight ? [b.highlight, fullStyle(b.hl)] : null,
      stereoLook(bondStereoText(b, doc.stereo), b.stereoLabel)]);
    const kind = `b${b.order}${d}${style}`;
    cache.bonds.set(key, kind);
    out.push({ kind, p: sub(mul(add(p, r), 0.5), c) });
  }
  return out;
}

/** Do two looks match, point for point, to within `tol` (whichever atom is where)? */
function sameLook(a: { kind: string; p: Vec }[], b: { kind: string; p: Vec }[], tol: number): boolean {
  if (a.length !== b.length) return false;
  const used = new Uint8Array(b.length);
  for (const x of a) {
    let hit = -1;
    for (let j = 0; j < b.length; j++) if (!used[j] && b[j].kind === x.kind && dist(b[j].p, x.p) < tol) { hit = j; break; }
    if (hit < 0) return false;
    used[hit] = 1;
  }
  return true;
}

/** Each atom's neighbours, by index in `ids` (every bond, a dative one too: a chelate ring closed by N→M or O→M is a ring). */
function neighbourIndexes(doc: Doc, ids: number[], index: Map<number, number>): number[][] {
  return ids.map((id) => (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return index.get(b.a1 === id ? b.a2 : b.a1); }).filter((j): j is number => j !== undefined));
}

/**
 * Each atom's neighbours by its bonds that hold the molecule together, by index in `ids`: no hydrogen,
 * ionic or partial bond, so none of them closes a ring across a double bond or counts as one of its
 * groups for E and Z. A dative bond does: it is a two-electron bond, and one to a metal closes a
 * chelate ring (acac on copper; IUPAC Red Book 2005, IR-9.2.3).
 */
function covalentIndexes(doc: Doc, ids: number[], index: Map<number, number>): number[][] {
  return ids.map((id) => (doc.adj.get(id) ?? []).flatMap((bid) => {
    const b = doc.bonds.get(bid)!;
    if (notCovalent(b)) return [];
    const j = index.get(b.a1 === id ? b.a2 : b.a1);
    return j === undefined ? [] : [j];
  }));
}

/**
 * Whether the neighbours ri (of i) and rj (of j) are on the same side of the bond i–j in the page:
 * 1 cis, −1 trans, 0 can't tell (either within a twentieth of the bond's length of its line). Worked
 * out along the bond's direction, not by the squared length, which runs out of range on a very
 * short or very long bond.
 */
function sideSense(i: number, j: number, ri: number, rj: number, pos: Vec[]): number {
  const axis = sub(pos[j], pos[i]);
  const l = Math.hypot(axis.x, axis.y);
  if (!(l > 0) || !Number.isFinite(l)) return 0;
  const u = { x: axis.x / l, y: axis.y / l };
  const a = cross(u, sub(pos[ri], pos[i])), c = cross(u, sub(pos[rj], pos[i]));
  return Math.abs(a) < 0.05 * l || Math.abs(c) < 0.05 * l ? 0 : Math.sign(a) * Math.sign(c);
}

/**
 * The double bonds among `ids` that can be cis or trans (one or two other neighbours at each end, in
 * `nbr`: covalentIndexes, so a hydrogen-bonded partner is not one of its groups),
 * each with which way round it is drawn (`was`: 1 cis, −1 trans, 0 not told, for the
 * lowest-numbered neighbour at each end), read as the molfile for the chemistry engine reads it
 * (keepDepthDoubles): from the atoms' depths (x, y and depth) where the picture can't tell (the
 * bond seen end-on, or a neighbour within IN_LINE_SINE of its line) or the bond is beside a ring
 * drawn as a chair or boat, whose tilt can show the picture the other way round; otherwise, or where
 * the depths can't tell, from the picture. `deep`: the depths told it.
 */
function doubleBondReadings(doc: Doc, ids: number[], index: Map<number, number>, nbr: number[][], before: Vec[]): { bid: number; i: number; j: number; ni: number[]; nj: number[]; was: number; deep: boolean; open: boolean }[] {
  const out: { bid: number; i: number; j: number; ni: number[]; nj: number[]; was: number; deep: boolean; open: boolean }[] = [];
  const sense3d = (i: number, j: number, ri: number, rj: number): number => {
    const p = [i, j, ri, rj].map((k) => { const a = doc.atoms.get(ids[k])!; return a.depth === undefined ? null : [before[k].x, before[k].y, a.depth] as V3; });
    if (p.some((v) => !v) || p.every((v) => Math.abs(v![2] - p[0]![2]) < 1e-6)) return 0;
    const ct = cisTrans3d(p[0]!, p[1]!, p[2]!, p[3]!);
    return ct === 'c' ? 1 : ct === 't' ? -1 : 0;
  };
  // (a neighbour within IN_LINE_SINE of the bond's line in the page, as keepDepthDoubles has it)
  const inLine = (i: number, j: number, e: number, x: number): boolean => {
    const d = sub(before[j], before[i]), r = sub(before[x], before[e]);
    const l = Math.hypot(d.x, d.y) * Math.hypot(r.x, r.y);
    return !(l > 0) || Math.abs(cross(d, r)) / l < IN_LINE_SINE;
  };
  const L = ids.length ? bondLength(doc, doc.atoms.get(ids[0])) : 0;
  const puckeredAt = new Map<number, boolean>();
  for (const id of ids) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    // (one drawn crossed says that its E or Z is not known, and stays crossed)
    if (b.a1 !== id || b.order !== 2 || b.display === 'wavy' || !index.has(b.a2)) continue;
    const i = index.get(b.a1)!, j = index.get(b.a2)!;
    const ni = nbr[i].filter((x) => x !== j), nj = nbr[j].filter((x) => x !== i);
    if (!ni.length || !nj.length || ni.length > 2 || nj.length > 2) continue;
    const ri = Math.min(...ni), rj = Math.min(...nj);
    // (an end whose first group is in line with the bond is read by its other one, across from it, as the engine reads it;
    // with none off the line, by the first, however little it is off)
    const straight = ni.some((x) => inLine(i, j, i, x)) || nj.some((x) => inLine(i, j, j, x));
    const si = ni.find((x) => x === ri && !inLine(i, j, i, x)) ?? ni.find((x) => !inLine(i, j, i, x)) ?? ri, sj = nj.find((x) => x === rj && !inLine(i, j, j, x)) ?? nj.find((x) => !inLine(i, j, j, x)) ?? rj;
    // (an end with both its groups on one side of the line has no sides: neither E nor Z, as the molfile has it)
    const oneSided = (ni.length === 2 && sideSense(i, j, ni[0], ni[1], before) > 0) || (nj.length === 2 && sideSense(j, i, nj[0], nj[1], before) > 0);
    const pic = oneSided ? 0 : sideSense(i, j, si, sj, before) * (si === ri ? 1 : -1) * (sj === rj ? 1 : -1);
    // (a drawing turned in 3-D so the bond is seen edge-on has its picture in line, but its E or Z
    // in its depths; beside a chair or boat the depths come first, since the ring's tilt can show
    // the picture the other way round; review of #795)
    const unclear = dist(before[i], before[j]) < 0.3 * L || straight || oneSided;
    const d3 = unclear || [i, j, ...ni, ...nj].some((k) => puckeredSixRing(doc, ids[k], puckeredAt)) ? sense3d(i, j, ri, rj) : 0;
    out.push({ bid, i, j, ni, nj, was: d3 || pic, deep: !!d3, open: oneSided && !d3 });
  }
  return out;
}

/**
 * Which way round each double bond of these atoms is drawn: `read` as the engine reads it, `seen` as the page shows it (1 cis, −1 trans, 0 not told),
 * for the lowest-numbered neighbor at each end (`ends`: the bond's two atoms, then those two).
 */
export function doubleBondSenses(doc: Doc, ids: number[]): Map<number, { read: number; seen: number; ends: [number, number, number, number] }> {
  const index = new Map(ids.map((id, i) => [id, i]));
  const at = ids.map((id) => { const [x, y] = spaceOf(doc.atoms.get(id)!); return { x, y }; });
  return new Map(doubleBondReadings(doc, ids, index, covalentIndexes(doc, ids, index), at).map(({ bid, i, j, ni, nj, was }) => {
    const ri = Math.min(...ni), rj = Math.min(...nj);
    return [bid, { read: was, seen: sideSense(i, j, ri, rj, at), ends: [ids[i], ids[j], ids[ri], ids[rj]] }];
  }));
}

/**
 * A new layout must mean the same molecule. Where it doesn't (a double bond's ends now on the
 * other sides, a wedge now pointing into a different gap), put it right: mirror the smaller
 * side of the double bond back (changing `after`), or turn the stereocentre's wedges over.
 * A double bond drawn straight on (its configuration not given) is kept straight on. Returns the
 * bonds whose wedges turn over, or null when a double bond in a ring of eight or more atoms (which
 * can be cis or trans) would turn the other way round.
 */
export function keepStereo(doc: Doc, ids: number[], before: Vec[], after: Vec[], hDots: [number, 'dot' | 'dash'][] = [], given?: ReadonlyMap<number, number>): [number, BondDisplay][] | null {
  const index = new Map(ids.map((id, i) => [id, i]));
  const nbr = neighbourIndexes(doc, ids, index);
  // the neighbours a centre's wedges are read against: all of them, unless a dative, hydrogen or
  // partial bond takes it past the four a stereocentre has (a pentacoordinate silicon with N→Si),
  // when those are left out (a coordinated amine's N→M is one of its four)
  const around = ids.map((id, i) => {
    if (nbr[i].length <= 4) return nbr[i];
    return (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return outsideValence(b) ? undefined : index.get(b.a1 === id ? b.a2 : b.a1); }).filter((j): j is number => j !== undefined);
  });
  // (the sides of a double bond, the rings through it and its groups, by the bonds that hold the
  // molecule together: a hydrogen, ionic or partial bond drawn across it closes no ring, so an alkene
  // with such a bond from one end's group to the other's is still put right by mirroring; a dative
  // bond closes one, a chelate ring)
  const cov = covalentIndexes(doc, ids, index);
  const sideOf = (from: number, to: number) => {
    const seen = new Set([from, to]);
    const out = [to];
    for (let k = 0; k < out.length; k++) for (const w of cov[out[k]]) if (!seen.has(w)) { seen.add(w); out.push(w); }
    return out;
  };
  // (what moves with a side: the side, and whatever hangs from it by a hydrogen, ionic or partial
  // bond only, a water or a counterion, so it isn't left behind where the other side lands; not an
  // atom of the side that stays, whose bond to the moving side is stretched instead)
  // (one hop only: a partner and the molecule it is part of, not what is hydrogen-bonded to that in
  // turn, so a cluster of molecules isn't mirrored whole)
  const carried = (move: number[], stay: number[]) => {
    const seen = new Set([...move, ...stay]);
    const out = [...move];
    for (const m of move) for (const w of nbr[m]) {
      if (seen.has(w)) continue;
      seen.add(w);
      const part = [w];
      for (let k = 0; k < part.length; k++) for (const v of cov[part[k]]) if (!seen.has(v)) { seen.add(v); part.push(v); }
      out.push(...part);
    }
    return out;
  };
  // cis/trans: the lowest-numbered neighbour at each end, on the same side or not (as drawn, or
  // as `given`: read from the drawing a flat stand-in was made from)
  const crossed: [number, BondDisplay][] = [];
  for (const { bid, i, j, ni, nj, was: drawnWas, open } of doubleBondReadings(doc, ids, index, cov, before)) {
    // (one whose drawing gave no sides, both groups of an end on one side of its line: laid out as it comes, and crossed where that would give it an E or Z)
    if (open && !given?.has(bid)) {
      const twins = (e: number, far: number, on: number[]) => on.length === 2 && sameEndGroup(doc, ids[e], ids[on[0]], ids[on[1]], ids[far]);
      // (nor an end of an allene, which has no E or Z)
      const more = [i, j].some((e) => (doc.adj.get(ids[e]) ?? []).some((x) => x !== bid && doc.bonds.get(x)!.order === 2));
      if (!more && ringSize(cov, i, j) >= 8 && !twins(i, j, ni) && !twins(j, i, nj)) crossed.push([bid, 'wavy']);
      continue;
    }
    const ri = Math.min(...ni), rj = Math.min(...nj);
    const was = given?.has(bid) ? given.get(bid)! : drawnWas, now = sideSense(i, j, ri, rj, after);
    if (!now || was === now) continue;
    const side = sideOf(i, j);
    const inRing = ni.some((x) => side.includes(x));
    if (!was) {
      // drawn straight on: neither cis nor trans, so the end with one neighbour (not in a ring) is
      // turned back into line with the double bond; in a ring of eight or more, where it can be either, the layout is not used
      if (inRing) { if (ringSize(cov, i, j) >= 8) return null; continue; }
      const [end, far, r] = ni.length === 1 ? [i, j, ri] : nj.length === 1 ? [j, i, rj] : [-1, -1, -1];
      if (end < 0) continue;
      const hang = carried(sideOf(end, r), sideOf(r, end));
      const want = angleOf(sub(after[end], after[far])), got = angleOf(sub(after[r], after[end]));
      const t = want - got, cs = Math.cos(t), sn = Math.sin(t);
      for (const a of hang) {
        const d = sub(after[a], after[end]);
        after[a] = add(after[end], { x: d.x * cs - d.y * sn, y: d.x * sn + d.y * cs });
      }
      continue;
    }
    // a double bond in a ring can't be put right by mirroring one end; in a ring of eight or more
    // atoms it can be trans ((E)-cyclooctene; IUPAC 2013 recommendations, P-9), so a layout that
    // turns it round is not used
    if (inRing) {
      if (ringSize(cov, i, j) >= 8) return null;
      continue;
    }
    const other = sideOf(j, i);
    const [pivot, move] = side.length <= other.length ? [i, carried(side, other)] : [j, carried(other, side)];
    const p0 = after[pivot], axis = sub(after[pivot === i ? j : i], p0);
    // (across the bond's direction, not divided by its squared length, which runs out of range on
    // a structure drawn very small or very large)
    const l = Math.hypot(axis.x, axis.y);
    if (!(l > 0) || !Number.isFinite(l)) continue;
    const u = { x: axis.x / l, y: axis.y / l };
    for (const a of move) {
      if (a === i || a === j) continue;
      const d = sub(after[a], p0);
      const t = d.x * u.x + d.y * u.y;
      after[a] = add(p0, sub(mul(u, 2 * t), d));
    }
  }
  // Direct callers can supply a turned drawing without going through cleanUpOptions.
  // Its wedges and H-Dots describe its own plane even when the page view has collapsed.
  before = sheetView(doc, ids, before) ?? before;
  // stereocentres: the handedness the wedges give, before and after
  const out: [number, BondDisplay][] = crossed;
  for (const id of ids) {
    const c = index.get(id)!;
    const wedges = (doc.adj.get(id) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => index.has(b.a1 === id ? b.a2 : b.a1) && wedgeZ(doc, b, id) !== 0);
    if (!wedges.length) continue;
    const was = handedness(doc, id, c, around[c], ids, before), now = handedness(doc, id, c, around[c], ids, after);
    if (!was || !now || was === now) continue;
    // (every bond counted for its handedness is turned, a ring's plain bold or hashed one too)
    for (const b of wedges) out.push([b.id, turnedDisplay(b.display)]);
  }
  // a ring-fusion H-Dot or H-Dash: its hydrogen stands straight out of the page, so the atom's
  // handedness is the way round its three neighbours go; a layout that turns that round (a mirror
  // image) turns the mark over (dot for dash) to keep the configuration
  for (const id of ids) {
    const h = doc.atoms.get(id)!.hDot;
    const c = index.get(id)!;
    if (!h || nbr[c].length !== 3) continue;
    const round = (pos: Vec[]) => {
      const [p, q, r] = [...nbr[c]].sort((x, y) => ids[x] - ids[y]).map((j) => sub(pos[j], pos[c]));
      const a = cross(p, q) + cross(q, r) + cross(r, p);
      return Math.abs(a) < 1e-6 ? 0 : Math.sign(a);
    };
    const was = round(before), now = round(after);
    if (was && now && was !== now) hDots.push([id, turnedHDot(h)]);
  }
  return out;
}

/** The most atoms two groups on one end of a double bond are compared over; larger ones are taken as different. */
const END_ATOMS = 200;

/** Are the two groups `x` and `y` on the end `e` of a double bond (to `far`) the same, the CMe₂ of an isopropylidene, so that it has no E or Z? Each read as the tree of its atoms from the end. */
function sameEndGroup(doc: Doc, e: number, x: number, y: number, far: number): boolean {
  let left = END_ATOMS;
  const key = (id: number, from: number, path: Set<number>): string => {
    if (--left < 0) return `#${id}`;
    const a = doc.atoms.get(id)!, kids: string[] = [];
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!, n = b.a1 === id ? b.a2 : b.a1;
      if (n === from) continue;
      if (n === e || n === far) { kids.push(`${b.order}@`); continue; }
      if (path.has(n)) { kids.push(`${b.order}~`); continue; }
      path.add(n);
      kids.push(`${b.order}${stereoSense(b) ?? ''}${key(n, id, path)}`);
      path.delete(n);
    }
    // (a methyl typed Me is the one drawn as a line's end)
    return `(${a.z}|${/^(?:Me|CH3|H3C)$/.test(a.label ?? '') ? '' : a.label ?? ''}|${a.group ?? ''}|${a.charge ?? 0}|${a.isotope ?? 0}|${a.radical ?? 0}${kids.sort().join('')})`;
  };
  // (each group its own number of atoms, so two alike are told so whichever is read first)
  const first = key(x, e, new Set([x]));
  if (left < 0) return false;
  left = END_ATOMS;
  return first === key(y, e, new Set([y]));
}

/** The fewest atoms in a ring through the bond between atoms i and j (Infinity when it is in none). */
function ringSize(nbr: number[][], i: number, j: number): number {
  const depth = new Map([[i, 0]]);
  const queue = [i];
  for (let k = 0; k < queue.length; k++) {
    const a = queue[k];
    for (const w of nbr[a]) {
      if (depth.has(w) || (a === i && w === j)) continue;
      depth.set(w, depth.get(a)! + 1);
      if (w === j) return depth.get(w)! + 1;
      queue.push(w);
    }
  }
  return Infinity;
}

/**
 * Which way a stereo bond points from the stereocentre `id`: +1 toward the viewer (a wedge, a
 * hollow wedge, which is read as a wedge, or a plain bold bond), −1 away (a hashed wedge, or a
 * plain hashed or dashed bond), 0 when it says nothing about which way (a wavy bond, any other
 * bond, or a stereo bond read for its other end), as the chemistry engine is shown it.
 */
function wedgeZ(doc: Doc, b: Bond, id: number): number {
  if (stereoAnchor(doc, b) !== id) return 0;
  const s = stereoSense(b);
  return s === 'up' ? 1 : s === 'down' ? -1 : 0;
}


/** Which way round a stereocentre's wedges make it (+1 / −1), or 0 when the drawing doesn't say. */
function handedness(doc: Doc, id: number, c: number, around: number[], ids: number[], pos: Vec[]): number {
  if (around.length < 3 || around.length > 4) return 0;
  const zOf = (j: number) => {
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid)!;
      if ((b.a1 === id && b.a2 === ids[j]) || (b.a2 === id && b.a1 === ids[j])) return wedgeZ(doc, b, id);
    }
    return 0;
  };
  const v = [...around].sort((p, q) => ids[p] - ids[q]).map((j) => {
    const d = sub(pos[j], pos[c]);
    const l = Math.hypot(d.x, d.y) || 1;
    return [d.x / l, d.y / l, zOf(j)];
  });
  const det3 = (a: number[], b: number[], e: number[]) => a[0] * (b[1] * e[2] - b[2] * e[1]) - a[1] * (b[0] * e[2] - b[2] * e[0]) + a[2] * (b[0] * e[1] - b[1] * e[0]);
  const minus = (a: number[], b: number[]) => a.map((x, k) => x - b[k]);
  const d = v.length === 3 ? det3(v[0], v[1], v[2]) : det3(minus(v[1], v[0]), minus(v[2], v[0]), minus(v[3], v[0]));
  return Math.abs(d) < 0.05 ? 0 : Math.sign(d);
}

// ------------------------------------------------------------------ the graph

class Graph {
  nbr: number[][];
  /** Atoms with two double bonds and a lone pair, drawn bent (CleanAtom.bent). */
  bent: boolean[] = [];
  /** The bonds of chiral axes a wedge shows (key). */
  axes = new Set<string>();
  private orders = new Map<string, number>();
  constructor(public n: number, bonds: CleanBond[]) {
    this.nbr = Array.from({ length: n }, () => []);
    for (const [a, b, o] of bonds) {
      if (a === b || this.orders.has(key(a, b))) continue;
      this.nbr[a].push(b);
      this.nbr[b].push(a);
      this.orders.set(key(a, b), o);
    }
  }
  order(a: number, b: number): number {
    return this.orders.get(key(a, b)) ?? 1;
  }
  components(): number[][] {
    const seen = new Uint8Array(this.n);
    const out: number[][] = [];
    for (let s = 0; s < this.n; s++) {
      if (seen[s]) continue;
      const comp = [s];
      seen[s] = 1;
      for (let k = 0; k < comp.length; k++) for (const j of this.nbr[comp[k]]) if (!seen[j]) { seen[j] = 1; comp.push(j); }
      out.push(comp);
    }
    return out;
  }
  /** Bonds in rings: everything except bridges (Tarjan). */
  ringBonds(): Set<string> {
    const disc = new Int32Array(this.n).fill(-1), low = new Int32Array(this.n);
    const bridges = new Set<string>();
    let t = 0;
    for (let s = 0; s < this.n; s++) {
      if (disc[s] >= 0) continue;
      // iterative DFS: [node, parent, next neighbour index]
      const stack: [number, number, number][] = [[s, -1, 0]];
      disc[s] = low[s] = t++;
      while (stack.length) {
        const top = stack[stack.length - 1];
        const [u, p] = top;
        if (top[2] < this.nbr[u].length) {
          const w = this.nbr[u][top[2]++];
          if (w === p) continue;
          if (disc[w] < 0) { disc[w] = low[w] = t++; stack.push([w, u, 0]); }
          else low[u] = Math.min(low[u], disc[w]);
        } else {
          stack.pop();
          if (p >= 0) {
            low[p] = Math.min(low[p], low[u]);
            if (low[u] > disc[p]) bridges.add(key(u, p));
          }
        }
      }
    }
    const out = new Set<string>();
    for (let a = 0; a < this.n; a++) for (const b of this.nbr[a]) if (a < b && !bridges.has(key(a, b))) out.add(key(a, b));
    return out;
  }
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// ------------------------------------------------------------------ ring systems

interface RingSystem {
  atoms: Set<number>;
  /** Positions in the system's own frame, drawn the same way round as the original. */
  local: Map<number, Vec>;
  /** Other layouts worth offering (an untangled cage can be drawn more than one good way), and how good each is (lower is better). */
  alts?: Map<number, Vec>[];
  altScores?: number[];
}

/** Ring systems: groups of atoms joined by ring bonds. */
function ringSystems(g: Graph, comp: number[], ringBonds: Set<string>): Set<number>[] {
  const seen = new Set<number>();
  const out: Set<number>[] = [];
  for (const s of comp) {
    if (seen.has(s) || !g.nbr[s].some((j) => ringBonds.has(key(s, j)))) continue;
    const sys = new Set([s]);
    seen.add(s);
    const stack = [s];
    while (stack.length) {
      const u = stack.pop()!;
      for (const w of g.nbr[u]) if (ringBonds.has(key(u, w)) && !seen.has(w)) { seen.add(w); sys.add(w); stack.push(w); }
    }
    out.push(sys);
  }
  return out;
}

/** The smallest ring through a bond, within a ring system (atoms in order, from a round to b). */
function smallestRing(g: Graph, sys: Set<number>, ringBonds: Set<string>, a: number, b: number): number[] | null {
  const prev = new Map<number, number>([[b, -1]]);
  let frontier = [b];
  while (frontier.length) {
    const next: number[] = [];
    for (const u of frontier) {
      for (const w of g.nbr[u]) {
        if ((u === b && w === a) || !sys.has(w) || !ringBonds.has(key(u, w)) || prev.has(w)) continue;
        prev.set(w, u);
        if (w === a) {
          const path = [a];
          for (let c = u; c !== -1; c = prev.get(c)!) path.push(c);
          return path;
        }
        next.push(w);
      }
    }
    frontier = next;
  }
  return null;
}

const lowest = (edges: ReadonlySet<number>): number => { let n = Infinity; for (const e of edges) if (e < n) n = e; return n; };

/** A set of smallest rings that together cover the system (a cycle basis), smallest first. */
function ringsOf(g: Graph, sys: Set<number>, ringBonds: Set<string>): number[][] | null {
  const edges: string[] = [];
  for (const a of sys) for (const b of g.nbr[a]) if (a < b && sys.has(b) && ringBonds.has(key(a, b))) edges.push(key(a, b));
  const need = edges.length - sys.size + 1;
  // One independent cycle: every ring edge leads back round the same ring.
  if (need === 1 && edges.length) {
    const [a, b] = edges[edges.length - 1].split('-').map(Number);
    const only = smallestRing(g, sys, ringBonds, a, b);
    return only ? [only] : null;
  }
  const cands = new Map<string, number[]>();
  for (const e of edges) {
    const [a, b] = e.split('-').map(Number);
    const r = smallestRing(g, sys, ringBonds, a, b);
    if (r) cands.set([...r].sort((x, y) => x - y).join(','), r);
  }
  const rings = [...cands.values()].sort((p, q) => p.length - q.length);
  // keep rings whose edge sets are independent (Gaussian elimination over GF(2))
  const index = new Map(edges.map((e, i) => [e, i]));
  // (each ring by its own edges, not by a flag for every edge of the system: a chain of thousands of rings stays small)
  const basis = new Map<number, Set<number>>();
  const chosen: number[][] = [];
  for (const r of rings) {
    const own = new Set(r.map((a, i) => index.get(key(a, r[(i + 1) % r.length]))!));
    let pivot = lowest(own);
    // bounded: each round takes the lowest edge away and puts in only higher ones
    for (let by = basis.get(pivot); by; by = basis.get(pivot)) {
      for (const e of by) if (!own.delete(e)) own.add(e);
      pivot = lowest(own);
    }
    if (!own.size) continue;
    basis.set(pivot, own);
    chosen.push(r);
    if (chosen.length === need) break;
  }
  return chosen.length === need ? chosen : null;
}

/** Signed area: which way round a polygon goes. */
const turning = (pts: Vec[]) => pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % pts.length]), 0);

/** Regular polygon with side L on edge p→q, centre on the given side (+1 / −1). Starts p, q. */
function polygonOn(p: Vec, q: Vec, n: number, side: number): Vec[] {
  const L = dist(p, q);
  const R = L / (2 * Math.sin(Math.PI / n));
  const mid = mul(add(p, q), 0.5);
  const apo = Math.sqrt(Math.max(0, R * R - (L * L) / 4));
  const d = sub(q, p);
  const c = add(mid, mul({ x: -d.y / L, y: d.x / L }, side * apo));
  const a0 = angleOf(sub(p, c));
  let step = normAngle(angleOf(sub(q, c)) - a0);
  if (step > Math.PI) step -= 2 * Math.PI;
  return Array.from({ length: n }, (_, i) => (i === 0 ? p : i === 1 ? q : add(c, fromAngle(a0 + i * step, R))));
}

/** Lay out a ring system from regular polygons, or null if it can't be done (bridged rings). */
function regularRings(g: Graph, orig: Vec[], sys: Set<number>, ringBonds: Set<string>, L: number): Map<number, Vec> | null {
  const rings = ringsOf(g, sys, ringBonds);
  if (!rings || rings.some((r) => r.length > 12)) return null;
  const pos = new Map<number, Vec>();
  const done = new Set<number>();
  // start with the ring fused to the most others
  const shares = (r: number[], s: number[]) => r.filter((x) => s.includes(x)).length;
  let first = 0, most = -1;
  rings.forEach((r, i) => {
    const k = rings.filter((s, j) => j !== i && shares(r, s) >= 2).length;
    if (k > most) { most = k; first = i; }
  });
  {
    const r = rings[first];
    const sense = Math.sign(turning(r.map((i) => orig[i]))) || 1;
    const R = L / (2 * Math.sin(Math.PI / r.length));
    r.forEach((a, k) => pos.set(a, fromAngle((sense * 2 * Math.PI * k) / r.length, R)));
    done.add(first);
  }
  while (done.size < rings.length) {
    // next: the ring sharing most atoms with what is placed
    let next = -1, best = 0;
    rings.forEach((r, i) => {
      if (done.has(i)) return;
      const k = r.filter((a) => pos.has(a)).length;
      if (k > best) { best = k; next = i; }
    });
    if (next < 0) return null;
    const r = rings[next];
    const m = r.length;
    const placed = r.map((a) => pos.has(a));
    if (best === 1) {
      // spiro: the ring sits on the shared atom, away from what is there, the same way round as drawn
      const k = placed.indexOf(true);
      const a = r[k];
      // straight out from the rings already there, or as drawn if that is unclear
      const around = g.nbr[a].filter((x) => pos.has(x)).map((x) => pos.get(x)!);
      let dir = around.length ? sub(pos.get(a)!, centroid(around)) : { x: 0, y: 0 };
      if (Math.hypot(dir.x, dir.y) < L * 1e-3) dir = fromAngle(angleOf(sub(centroid(r.map((i) => orig[i])), orig[a])) - fitAngle(orig, pos));
      dir = fromAngle(angleOf(dir));
      const R = L / (2 * Math.sin(Math.PI / m));
      const c = add(pos.get(a)!, mul(dir, R));
      const sense = Math.sign(turning(r.map((i) => orig[i]))) || 1;
      const a0 = angleOf(sub(pos.get(a)!, c));
      for (let j = 1; j < m; j++) pos.set(r[(k + j) % m], add(c, fromAngle(a0 + (sense * 2 * Math.PI * j) / m, R)));
    } else {
      // fused: build the polygon on a shared edge, on the side the ring was drawn
      let k = -1;
      for (let j = 0; j < m; j++) if (placed[j] && placed[(j + 1) % m] && (!placed[(j + 2) % m] || !placed[(j + m - 1) % m])) { k = j; break; }
      if (k < 0) for (let j = 0; j < m; j++) if (placed[j] && placed[(j + 1) % m]) { k = j; break; }
      if (k < 0) return null; // shared atoms not next to each other: bridged
      const u = r[k], w = r[(k + 1) % m];
      const oc = centroid(r.map((i) => orig[i]));
      const want = Math.sign(cross(sub(orig[w], orig[u]), sub(oc, orig[u]))) || 1;
      const pu = pos.get(u)!, pw = pos.get(w)!;
      let poly = polygonOn(pu, pw, m, 1);
      const pc = centroid(poly);
      if (Math.sign(cross(sub(pw, pu), sub(pc, pu))) !== want) poly = polygonOn(pu, pw, m, -1);
      // poly[j] belongs to ring atom r[k + j]
      for (let j = 0; j < m; j++) {
        const a = r[(k + j) % m];
        const p = poly[j];
        const had = pos.get(a);
        if (had) { if (dist(had, p) > L * 0.3) return null; }
        else {
          // a new atom must not land on one already placed
          for (const q of pos.values()) if (dist(q, p) < L * 0.3) return null;
          pos.set(a, p);
        }
      }
    }
    done.add(next);
  }
  return pos.size === sys.size ? pos : null;
}

const centroid = (pts: Vec[]): Vec => mul(pts.reduce((s, p) => add(s, p), { x: 0, y: 0 }), 1 / Math.max(1, pts.length));

/** The turn that best lays the new positions over the original ones (no mirror image). */
function fitAngle(orig: Vec[], pos: Map<number, Vec>): number {
  const ids = [...pos.keys()];
  const co = centroid(ids.map((i) => orig[i])), cn = centroid(ids.map((i) => pos.get(i)!));
  let sxx = 0, sxy = 0;
  for (const i of ids) {
    const a = sub(pos.get(i)!, cn), b = sub(orig[i], co);
    sxx += a.x * b.x + a.y * b.y;
    sxy += a.x * b.y - a.y * b.x;
  }
  return Math.atan2(sxy, sxx);
}

/** The most atoms of a ring system drawn tangled that is untangled. */
const MOST_UNTANGLED = 300;

function layoutSystem(g: Graph, orig: Vec[], sys: Set<number>, ringBonds: Set<string>, L: number, seeds: Vec[][]): RingSystem {
  // the drawn shape, resized so the average bond is L long
  const drawn = resized(g, orig, sys, L);
  const regular = regularRings(g, orig, sys, ringBonds, L);
  // Regular polygons, unless they run into each other where the drawing didn't (rings that are
  // really twisted out of the page, such as the binaphthyl in BINOL)
  if (regular && closestPair(g, regular) >= Math.min(L * 0.5, closestPair(g, drawn) * 0.9)) return { atoms: sys, local: regular };
  // A bridged system drawn cleanly (norbornane, a cage in perspective) keeps its drawn shape. One
  // drawn tangled, with bonds crossing or atoms on top of one another, is untangled.
  const edges = systemEdges(g, sys);
  // (nor for a ring or cage of hundreds of atoms, which would take minutes: it keeps its drawn shape)
  if (sys.size > MOST_UNTANGLED) return { atoms: sys, local: drawn };
  const drawnCrossings = countCrossings(edges, drawn);
  // only worth it when bonds stop crossing, or atoms drawn on top of one another come apart
  const piled = closestPair(g, drawn) < L * 0.3;
  if (drawnCrossings === 0 && !piled) return { atoms: sys, local: drawn };
  const rings = ringsOf(g, sys, ringBonds) ?? [];
  // the starting shapes take in the first atom of each substituent too
  const withShell = new Set(sys);
  for (const a of sys) for (const b of g.nbr[a]) withShell.add(b);
  const unit = (from: Vec[]) => new Map([...resized(g, from, sys, L, withShell)].map(([i, p]) => [i, mul(p, 1 / L)]));
  const ways = untangleSystem({ nbr: g.nbr, atoms: [...sys], rings, seeds: [unit(orig), ...seeds.map(unit)] });
  const best = ways[0];
  if (!best || best.crossings > drawnCrossings || (best.crossings === drawnCrossings && !piled)) return { atoms: sys, local: drawn };
  const scaled = ways.map((w) => new Map([...w.pos].filter(([i]) => sys.has(i)).map(([i, p]) => [i, mul(p, L)])));
  return { atoms: sys, local: scaled[0], alts: scaled, altScores: ways.map((w) => w.score) };
}

/** A ring system's drawn shape about its centre, resized so the average bond is L long. */
function resized(g: Graph, orig: Vec[], sys: Set<number>, L: number, atoms: Set<number> = sys): Map<number, Vec> {
  let sum = 0, count = 0;
  for (const a of sys) for (const b of g.nbr[a]) if (a < b && sys.has(b)) { sum += dist(orig[a], orig[b]); count++; }
  const k = count && sum > 0 ? L / (sum / count) : 1;
  const c = centroid([...sys].map((i) => orig[i]));
  return new Map([...atoms].map((i) => [i, mul(sub(orig[i], c), k)]));
}

function systemEdges(g: Graph, sys: Iterable<number>): [number, number][] {
  const set = sys instanceof Set ? sys : new Set(sys);
  const out: [number, number][] = [];
  for (const a of set) for (const b of g.nbr[a]) if (a < b && set.has(b)) out.push([a, b]);
  return out;
}

/** The shortest distance between two atoms that aren't bonded. */
function closestPair(g: Graph, pos: Map<number, Vec>): number {
  const ids = [...pos.keys()];
  let best = Infinity;
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (g.nbr[ids[i]].includes(ids[j])) continue;
    best = Math.min(best, dist(pos.get(ids[i])!, pos.get(ids[j])!));
  }
  return best;
}

// ------------------------------------------------------------------ the whole structure

/** Is the atom straight (a triple bond, or two double bonds with no lone pair: CO2 and allene, not SO2)? */
function linear(g: Graph, a: number): boolean {
  if (g.nbr[a].length !== 2) return false;
  const [p, q] = g.nbr[a].map((b) => g.order(a, b));
  return p === 3 || q === 3 || (p === 2 && q === 2 && !g.bent[a]);
}

/** Ways of laying out one structure, best first (more than one only when a ring system was untangled). */
function layoutComponent(g: Graph, orig: Vec[], keep: boolean[], labelled: boolean[], comp: number[], L: number, seeds: Vec[][] = []): Map<number, Vec>[] {
  if (comp.length === 1) return [new Map([[comp[0], orig[comp[0]]]])];
  const ringBonds = g.ringBonds();
  const systems = ringSystems(g, comp, ringBonds).map((s) => layoutSystem(g, orig, s, ringBonds, L, seeds));
  // an untangled ring system can be drawn a few ways: lay the structure out round each
  const varied = systems.filter((s) => s.alts && s.alts.length > 1).sort((a, b) => b.atoms.size - a.atoms.size)[0];
  if (!varied) return [placeComponent(g, orig, keep, labelled, comp, L, systems, ringBonds)];
  const sysEdges = systemEdges(g, varied.atoms);
  const rings = ringsOf(g, varied.atoms, ringBonds) ?? [];
  const outside = comp.filter((i) => !varied.atoms.has(i));
  const ways = varied.alts!.map((alt, k) => {
    varied.local = alt;
    const pos = placeComponent(g, orig, keep, labelled, comp, L, systems, ringBonds);
    // the ring system's own score, plus whatever the rest of the structure adds
    const unit = new Map([...pos].map(([i, p]) => [i, mul(p, 1 / L)]));
    // a substituent tucked inside a ring (an OH in the middle of a hexagon) reads as part of it
    let tucked = 0;
    for (const i of outside) for (const r of rings) if (inPolygon(unit.get(i)!, r.map((a) => unit.get(a)!))) tucked += labelled[i] ? 2 : 1;
    const extra = componentScore(g, pos, comp, labelled, L) - countCrossings(sysEdges, unit) * CROSSING + tucked * CROSSING;
    return { pos, score: varied.altScores![k] + extra };
  });
  // the system's own best first unless the whole structure says otherwise
  ways.sort((a, b) => a.score - b.score);
  return ways.map((w) => w.pos);
}

/** Lower is better: crossing bonds above all, then atoms on top of one another. */
function componentScore(g: Graph, pos: Map<number, Vec>, comp: number[], labelled: boolean[], L: number): number {
  const unit = new Map([...pos].map(([i, p]) => [i, mul(p, 1 / L)]));
  const edges = systemEdges(g, comp);
  // a label (N, OH) needs more room round it than a bare corner: no bond may run through it
  let labels = 0;
  for (const [a, b] of edges) {
    const p = unit.get(a)!, q = unit.get(b)!;
    for (const c of comp) {
      if (!labelled[c] || c === a || c === b) continue;
      const d = distToSegment(unit.get(c)!, p, q);
      if (d < 0.7) labels += (0.7 - d) * (0.7 - d);
    }
  }
  return countCrossings(edges, unit) * CROSSING + atomsOnBonds(edges, unit) * 30 + labels * 150 + (crowding(g, pos, comp, labelled, L).score / L) * 20;
}

function placeComponent(g: Graph, orig: Vec[], keep: boolean[], labelled: boolean[], comp: number[], L: number, systems: RingSystem[], ringBonds: Set<string>): Map<number, Vec> {
  const pos = new Map<number, Vec>();
  const sysOf = new Map<number, RingSystem>();
  for (const s of systems) for (const a of s.atoms) sysOf.set(a, s);

  const queue: number[] = [];
  const placeSystem = (s: RingSystem, angle: number, shift: Vec) => {
    for (const [a, p] of s.local) {
      const c = Math.cos(angle), sn = Math.sin(angle);
      pos.set(a, add({ x: p.x * c - p.y * sn, y: p.x * sn + p.y * c }, shift));
      queue.push(a);
    }
  };

  // start from the biggest ring system, or the most connected atom
  if (systems.length) {
    const big = systems.reduce((m, s) => (s.atoms.size > m.atoms.size ? s : m));
    placeSystem(big, 0, { x: 0, y: 0 });
  } else {
    const root = comp.reduce((m, a) => (g.nbr[a].length > g.nbr[m].length ? a : m));
    pos.set(root, { x: 0, y: 0 });
    queue.push(root);
  }

  // original angle of each neighbour round an atom, for keeping their order
  const oang = (a: number, b: number) => angleOf(sub(orig[b], orig[a]));
  // which way the path p → a → b turned as drawn (+1 / −1), +1 when drawn straight
  const drawnTurn = (a: number, p: number, b: number) => {
    const u = sub(orig[p], orig[a]), w = sub(orig[b], orig[a]);
    const c = cross(u, w);
    return Math.abs(c) > 0.02 * Math.hypot(u.x, u.y) * Math.hypot(w.x, w.y) ? Math.sign(c) : 1;
  };
  while (queue.length) {
    const a = queue.shift()!;
    const all = g.nbr[a];
    const todo = all.filter((b) => !pos.has(b));
    if (!todo.length) continue;
    const pa = pos.get(a)!;
    // neighbours in their drawn order round the atom
    const order = [...all].sort((p, q) => normAngle(oang(a, p) - oang(a, all[0])) - normAngle(oang(a, q) - oang(a, all[0])));
    const dirs = new Map<number, number>();
    const done = order.filter((b) => pos.has(b));
    const nang = (b: number) => angleOf(sub(pos.get(b)!, pa));
    if (done.length === 0) {
      // the lone starting atom: first neighbour as drawn (squared to 30°), the rest spread round
      const a0 = Math.round(oang(a, order[0]) / (30 * DEG)) * 30 * DEG;
      if (all.length === 2 && !linear(g, a)) {
        dirs.set(order[0], a0);
        dirs.set(order[1], a0 + drawnTurn(a, order[0], order[1]) * 120 * DEG);
      } else {
        order.forEach((b, k) => dirs.set(b, a0 + (k * 2 * Math.PI) / all.length));
      }
    } else if (done.length === 1) {
      const p = done[0];
      const base = nang(p);
      if (all.length === 2) {
        const b = todo[0];
        if (linear(g, a)) dirs.set(b, base + Math.PI);
        else {
          // Next to a double bond, turn the way it was drawn (keeps cis/trans). Elsewhere zig-zag:
          // turn against the turn before, or the way it was drawn after a branch or a ring.
          const before = g.nbr[p].length === 2 ? g.nbr[p].find((q) => q !== a && pos.has(q)) : undefined;
          const s = g.order(p, a) === 2 || g.order(a, b) === 2 || before === undefined
            ? drawnTurn(a, p, b)
            : -(Math.sign(cross(sub(pos.get(before)!, pos.get(p)!), sub(pa, pos.get(p)!))) || 1);
          dirs.set(b, base + s * 120 * DEG);
        }
      } else {
        // spread evenly, in the drawn order going round from the placed neighbour
        const k0 = order.indexOf(p);
        const step = (2 * Math.PI) / all.length;
        for (let k = 1; k < all.length; k++) dirs.set(order[(k0 + k) % all.length], base + k * step);
      }
    } else {
      // between placed neighbours: each run of new ones goes in the gap where it was drawn
      const m = order.length;
      const runs: { from: number; gap: number; run: number[] }[] = [];
      for (let k = 0; k < m; k++) {
        if (!pos.has(order[k])) continue;
        const run: number[] = [];
        let j = (k + 1) % m;
        while (!pos.has(order[j])) { run.push(order[j]); j = (j + 1) % m; }
        const from = nang(order[k]);
        let gap = normAngle(nang(order[j]) - from);
        if (gap < 1e-9) gap = 2 * Math.PI;
        runs.push({ from, gap, run });
      }
      // A substituent drawn inside a ring goes outside, in the widest gap, unless the order of the
      // bonds round this atom matters (a stereocentre).
      const filled = runs.filter((r) => r.run.length);
      if (!keep[a] && filled.length === 1) {
        const wide = runs.reduce((w, r) => (r.gap > w.gap + 1e-6 ? r : w));
        if (wide !== filled[0]) { wide.run = filled[0].run; filled[0].run = []; }
      }
      for (const { from, gap, run } of runs) run.forEach((b, i) => dirs.set(b, from + (gap * (i + 1)) / (run.length + 1)));
    }
    for (const b of todo) {
      const ang = dirs.get(b)!;
      const s = sysOf.get(b);
      if (!s) {
        pos.set(b, add(pa, fromAngle(ang, L)));
        queue.push(b);
        continue;
      }
      // a ring system hangs off this atom: turn it so its atom points back along the bond
      const lb = s.local.get(b)!;
      const ringNbrs = g.nbr[b].filter((x) => s.atoms.has(x)).map((x) => s.local.get(x)!);
      const out = ringNbrs.length ? sub(lb, centroid(ringNbrs)) : mul(lb, -1);
      const angle = ang + Math.PI - angleOf(out);
      const c = Math.cos(angle), sn = Math.sin(angle);
      const rb = { x: lb.x * c - lb.y * sn, y: lb.x * sn + lb.y * c };
      placeSystem(s, angle, sub(add(pa, fromAngle(ang, L)), rb));
    }
  }

  untangle(g, pos, keep, labelled, ringBonds, L);

  // lay the result over the original, square it to the 30° grid, and put it back in place
  const rot = fitAngle(orig, pos);
  const ids = [...pos.keys()];
  let sx = 0, sy = 0, count = 0;
  for (const a of ids) for (const b of g.nbr[a]) {
    if (a > b) continue;
    const t = 6 * (angleOf(sub(pos.get(b)!, pos.get(a)!)) + rot);
    sx += Math.cos(t); sy += Math.sin(t); count++;
  }
  // bonds at 30°, 90°, 150°…: six times the angle is 180°. Only when most bonds agree (not for
  // five-membered rings or bridged shapes kept as drawn).
  let snap = 0;
  if (count && Math.hypot(sx, sy) > 0.5 * count) {
    snap = (Math.PI - Math.atan2(sy, sx)) / 6;
    snap = Math.atan2(Math.sin(6 * snap), Math.cos(6 * snap)) / 6;
  }
  const total = rot + snap;
  const cn = centroid(ids.map((i) => pos.get(i)!)), co = centroid(ids.map((i) => orig[i]));
  const c = Math.cos(total), sn = Math.sin(total);
  for (const i of ids) {
    const p = sub(pos.get(i)!, cn);
    pos.set(i, add(co, { x: p.x * c - p.y * sn, y: p.x * sn + p.y * c }));
  }
  return pos;
}

// ------------------------------------------------------------------ crowding

type CellSpan = [x1: number, y1: number, x2: number, y2: number];
const cellKey = (x: number, y: number) => x + ',' + y;

function cellSpan(p: Vec, q: Vec, size: number): CellSpan {
  return [Math.floor(Math.min(p.x, q.x) / size), Math.floor(Math.min(p.y, q.y) / size),
    Math.floor(Math.max(p.x, q.x) / size), Math.floor(Math.max(p.y, q.y) / size)];
}

/** A bond covers at most nine cells, even after a branch turns. */
function visitCells(span: CellSpan, visit: (key: string) => void): boolean {
  const [x1, y1, x2, y2] = span;
  if (!span.every(Number.isSafeInteger) || x2 - x1 > 2 || y2 - y1 > 2) return false;
  for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) visit(cellKey(x, y));
  return true;
}

/**
 * How badly atoms that aren't bonded sit on top of each other (0 when none are too close). Two
 * labels need more room than two bare carbons.
 */
function crowding(g: Graph, pos: Map<number, Vec>, ids: number[], labelled: boolean[], L: number, ringBonds?: Set<string>): { score: number; pairs: [number, number][] } {
  const reach = L * 1.15;
  // Only things in the same or neighbouring squares of a grid can be close or cross: each pair
  // is looked at only there, not every pair of the whole structure (which made Clean Up of a large
  // chain that curls round take tens of seconds: this is asked for every way of moving a branch).
  // What is found is put in the order the pairs come in the lists, and added up in that order,
  // so the result is the same as looking at every pair.
  // (where the squares can't be numbered, coordinates too large, every pair is looked at instead,
  // up to 600 atoms, as many as untangle works on; a larger drawing that far out is left unscored,
  // checked before the bonds' pairs as well as the atoms')
  const indexable = reach > 0 && ids.every((id) => { const p = pos.get(id)!; return Math.abs(p.x / reach) < Number.MAX_SAFE_INTEGER && Math.abs(p.y / reach) < Number.MAX_SAFE_INTEGER; });
  if (!indexable && ids.length > 600) return { score: 0, pairs: [] };
  const found: { i: number; j: number; add: number; pair: [number, number] }[] = [];
  // a substituent's bond crossing another bond counts as badly as two atoms on top of each other
  if (ringBonds) {
    const inSet = new Set(ids);
    const edges: [number, number][] = [];
    for (const a of ids) for (const b of g.nbr[a]) if (a < b && inSet.has(b)) edges.push([a, b]);
    // (squares at least as wide as any bond is wide or tall, so a bond covers four at most)
    let size = reach;
    for (const [a, b] of edges) { const p = pos.get(a)!, q = pos.get(b)!; size = Math.max(size, Math.abs(p.x - q.x), Math.abs(p.y - q.y)); }
    const span = edges.map(([a, b]) => cellSpan(pos.get(a)!, pos.get(b)!, size));
    const cells = new Map<string, number[]>();
    let grid = true;
    for (const [i, bounds] of span.entries()) {
      grid = visitCells(bounds, (k) => {
        const l = cells.get(k);
        if (l) l.push(i); else cells.set(k, [i]);
      });
      if (!grid) break;
    }
    const tryPair = (i: number, j: number) => {
      const [a, b] = edges[i], [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) return;
      if (ringBonds.has(key(a, b)) && ringBonds.has(key(c, d))) return;
      if (segmentsCross(pos.get(a)!, pos.get(b)!, pos.get(c)!, pos.get(d)!)) found.push({ i, j, add: L, pair: ringBonds.has(key(a, b)) ? [c, a] : [a, c] });
    };
    // (where the grid can't hold the drawing, coordinates too large to number its squares, every
    // pair is looked at, rather than counting no crossings at all)
    if (!grid) {
      if (ids.length > 600) return { score: 0, pairs: [] };
      for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) tryPair(i, j);
    } else for (const [k, list] of cells) {
      if (list.length < 2) continue;
      const [cx, cy] = k.split(',').map(Number);
      for (let u = 0; u < list.length; u++) for (let w = u + 1; w < list.length; w++) {
        const i = Math.min(list[u], list[w]), j = Math.max(list[u], list[w]);
        // (each pair once: in the first square both cover)
        if (Math.max(span[i][0], span[j][0]) !== cx || Math.max(span[i][1], span[j][1]) !== cy) continue;
        tryPair(i, j);
      }
    }
  }
  const crossings = found.length;
  const where = new Map<string, number[]>();
  const cellOf = (p: Vec) => [Math.floor(p.x / reach), Math.floor(p.y / reach)];
  const tryAtoms = (i: number, j: number, p = pos.get(ids[i])!) => {
    const q = pos.get(ids[j])!;
    if (Math.abs(p.x - q.x) >= reach || Math.abs(p.y - q.y) >= reach) return;
    const near = labelled[ids[i]] && labelled[ids[j]] ? reach : L * 0.8;
    const d = dist(p, q);
    if (d < near && !g.nbr[ids[i]].includes(ids[j])) found.push({ i, j, add: near - d, pair: [ids[i], ids[j]] });
  };
  if (!indexable) for (let i = 0; i < ids.length; i++) { const p = pos.get(ids[i])!; for (let j = i + 1; j < ids.length; j++) tryAtoms(i, j, p); }
  else ids.forEach((id, i) => {
    const [x, y] = cellOf(pos.get(id)!);
    const k = x + ',' + y;
    const l = where.get(k);
    if (l) l.push(i); else where.set(k, [i]);
  });
  if (indexable) for (let i = 0; i < ids.length; i++) {
    const p = pos.get(ids[i])!;
    const [x, y] = cellOf(p);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of where.get(x + dx + ',' + (y + dy)) ?? []) if (j > i) tryAtoms(i, j, p);
    }
  }
  const order = (x: { i: number; j: number }, y: { i: number; j: number }) => x.i - y.i || x.j - y.j;
  const sorted = [...found.slice(0, crossings).sort(order), ...found.slice(crossings).sort(order)];
  let score = 0;
  for (const f of sorted) score += f.add;
  return { score, pairs: sorted.map((f) => f.pair) };
}

/**
 * Where atoms land on top of each other (crowded branches, chains that curl round), swing or
 * mirror a branch out of the way: turn it by 30° about the atom it hangs from, or mirror it
 * across its bond when that can't change any stereochemistry.
 */
function untangle(g: Graph, pos: Map<number, Vec>, keep: boolean[], labelled: boolean[], ringBonds: Set<string>, L: number): void {
  const ids = [...pos.keys()];
  if (ids.length > 600) return;
  const reach = L * 1.15;
  const inSet = new Set(ids);
  const edges: [number, number][] = [];
  for (const a of ids) for (const b of g.nbr[a]) if (a < b && inSet.has(b)) edges.push([a, b]);
  const edgesAt = new Map<number, number[]>();
  edges.forEach(([a, b], i) => { for (const x of [a, b]) { const l = edgesAt.get(x); if (l) l.push(i); else edgesAt.set(x, [i]); } });
  const ringEdge = edges.map(([a, b]) => ringBonds.has(key(a, b)));
  // (squares at least as wide as any bond is wide or tall as drawn now, so a bond covers a few at
  // most, nine once a branch is turned: its length stays the same, its width or height can grow by
  // up to √2. Every square a bond covers is looked in, so this only bounds the work)
  let size = reach;
  for (const [a, b] of edges) { const p = pos.get(a)!, q = pos.get(b)!; size = Math.max(size, Math.abs(p.x - q.x), Math.abs(p.y - q.y)); }
  const indexable = (p: Vec) => Math.abs(p.x / reach) < Number.MAX_SAFE_INTEGER && Math.abs(p.y / reach) < Number.MAX_SAFE_INTEGER;
  if (!(reach > 0) || !Number.isFinite(size) || !ids.every((id) => indexable(pos.get(id)!))) return;
  for (let round = 0; round < 6; round++) {
    const now = crowding(g, pos, ids, labelled, L, ringBonds);
    if (!now.pairs.length) return;
    // A branch turned or mirrored about the atom it hangs from moves as one piece with that atom
    // (distances and crossings within it stay as they were), so a try changes only what is
    // between the branch and the rest: that is all that is worked out for it, found through a
    // grid of where the rest is now. (Working out the whole structure's crowding for every try
    // made Clean Up of a large chain that curls round take a minute and more.)
    const atomGrid = new Map<string, number[]>();
    for (const id of ids) { const p = pos.get(id)!; const k = cellKey(Math.floor(p.x / reach), Math.floor(p.y / reach)); const l = atomGrid.get(k); if (l) l.push(id); else atomGrid.set(k, [id]); }
    const edgeGrid = new Map<string, number[]>();
    const edgeCells = (p: Vec, q: Vec, visit: (k: string) => void) => visitCells(cellSpan(p, q, size), visit);
    for (const [i, [a, b]] of edges.entries()) {
      const ok = edgeCells(pos.get(a)!, pos.get(b)!, (k) => { const l = edgeGrid.get(k); if (l) l.push(i); else edgeGrid.set(k, [i]); });
      if (!ok) return;
    }
    /**
     * The crossings among a branch's own bonds (its atoms at `at`). Turned or mirrored, the branch
     * keeps them, but a pair of bonds that lie on top of each other can be read as crossing or
     * not either way by rounding, so they are counted afresh, as scoring the whole would.
     */
    const within = (sideEdges: number[], at: (a: number) => Vec): number => {
      if (sideEdges.length < 2) return 0;
      const ends = sideEdges.map((i) => [at(edges[i][0]), at(edges[i][1])]);
      const span = ends.map(([p, q]) => cellSpan(p, q, size));
      const cells = new Map<string, number[]>();
      for (const [k, bounds] of span.entries()) {
        const ok = visitCells(bounds, (c) => {
          const l = cells.get(c);
          if (l) l.push(k); else cells.set(c, [k]);
        });
        if (!ok) return Infinity;
      }
      let sc = 0;
      for (const [c, list] of cells) {
        if (list.length < 2) continue;
        const [cx, cy] = c.split(',').map(Number);
        for (let u = 0; u < list.length; u++) for (let w = u + 1; w < list.length; w++) {
          const k1 = list[u], k2 = list[w];
          // (each pair once: in the first square both cover)
          if (Math.max(span[k1][0], span[k2][0]) !== cx || Math.max(span[k1][1], span[k2][1]) !== cy) continue;
          const i = sideEdges[k1], j = sideEdges[k2];
          const [a, b] = edges[i], [cc, d] = edges[j];
          if (a === cc || a === d || b === cc || b === d) continue;
          if (ringEdge[i] && ringEdge[j]) continue;
          // (in the order the whole count takes them, so rounding goes the same way)
          const [f, g2] = i < j ? [k1, k2] : [k2, k1];
          if (segmentsCross(ends[f][0], ends[f][1], ends[g2][0], ends[g2][1])) sc += L;
        }
      }
      return sc;
    };
    /** The crowding between a branch (its atoms at `at`) and the atoms and bonds not in it. */
    const across = (inSide: Set<number>, sideEdges: number[], at: (a: number) => Vec): number => {
      let sc = 0;
      for (const a of inSide) {
        const p = at(a);
        const cx = Math.floor(p.x / reach), cy = Math.floor(p.y / reach);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const b of atomGrid.get(cellKey(cx + dx, cy + dy)) ?? []) {
            if (inSide.has(b)) continue;
            const q = pos.get(b)!;
            if (Math.abs(p.x - q.x) >= reach || Math.abs(p.y - q.y) >= reach) continue;
            const near = labelled[a] && labelled[b] ? reach : L * 0.8;
            const d = dist(p, q);
            if (d < near && !g.nbr[a].includes(b)) sc += near - d;
          }
        }
      }
      for (const i of sideEdges) {
        const [a, b] = edges[i];
        const p = inSide.has(a) ? at(a) : pos.get(a)!, q = inSide.has(b) ? at(b) : pos.get(b)!;
        const seen = new Set<number>();
        const ok = edgeCells(p, q, (k) => {
          for (const j of edgeGrid.get(k) ?? []) {
            if (seen.has(j)) continue;
            seen.add(j);
            const [c, d] = edges[j];
            if (inSide.has(c) || inSide.has(d) || a === c || a === d || b === c || b === d) continue;
            if (ringEdge[i] && ringEdge[j]) continue;
            const r = pos.get(c)!, t = pos.get(d)!;
            if (i < j ? segmentsCross(p, q, r, t) : segmentsCross(r, t, p, q)) sc += L;
          }
        });
        if (!ok) return Infinity;
      }
      return sc;
    };
    let best: Map<number, Vec> | null = null, bestScore = now.score - 1e-6;
    for (const [u, v] of now.pairs.slice(0, 4)) {
      for (const [x, y] of pathBonds(g, u, v)) {
        if (ringBonds.has(key(x, y))) continue;
        for (const [from, to] of [[x, y], [y, x]]) {
          const side = sideOf(g, from, to);
          if (side.length > ids.length / 2 + 1) continue;
          const pf = pos.get(from)!;
          // a turn bends a bond angle away from 120°, so a mirror image is better when both work
          const tries: [(p: Vec) => Vec, number][] = [30, -30].map((deg) => {
            const c = Math.cos(deg * DEG), sn = Math.sin(deg * DEG);
            return [(p: Vec) => { const d = sub(p, pf); return add(pf, { x: d.x * c - d.y * sn, y: d.x * sn + d.y * c }); }, L * 0.1];
          });
          // mirroring a branch turns its stereocentres over and, for a double bond, swaps cis/trans
          // (and about a chiral axis it draws the other atropisomer; a small turn does not)
          if (g.order(from, to) !== 2 && !g.axes.has(key(from, to)) && !side.some((a) => keep[a])) {
            const axis = sub(pos.get(to)!, pf);
            const length = Math.hypot(axis.x, axis.y);
            if (length > 0 && Number.isFinite(length)) {
              const unit = { x: axis.x / length, y: axis.y / length };
              tries.push([(p: Vec) => {
                const d = sub(p, pf);
                return add(pf, sub(mul(unit, 2 * dot(d, unit)), d));
              }, 0]);
            }
          }
          const inSide = new Set(side);
          const sideEdges = [...new Set(side.flatMap((a) => edgesAt.get(a) ?? []))];
          const here = (a: number) => pos.get(a)!;
          const before = across(inSide, sideEdges, here) + within(sideEdges, here);
          for (const [f, cost] of tries) {
            const to2 = new Map(side.map((a) => [a, f(pos.get(a)!)]));
            if (side.some((a) => !indexable(to2.get(a)!))) continue;
            const there = (a: number) => to2.get(a) ?? pos.get(a)!;
            const sc = now.score - before + across(inSide, sideEdges, there) + within(sideEdges, there) + cost;
            // (a score worked out by difference can be off by rounding, so one near the best so
            // far, or better, is worked out whole: near-ties then break as they always did)
            if (sc < bestScore + 1e-6 * L) {
              const moved = new Map(pos);
              for (const [a, p] of to2) moved.set(a, p);
              const whole = crowding(g, moved, ids, labelled, L, ringBonds).score + cost;
              if (whole < bestScore) { bestScore = whole; best = moved; }
            }
          }
        }
      }
    }
    if (!best) return;
    for (const [a, p] of best) pos.set(a, p);
  }
}

/** The bonds on the path between two atoms. */
function pathBonds(g: Graph, u: number, v: number): [number, number][] {
  const prev = new Map<number, number>([[u, -1]]);
  const queue = [u];
  for (let k = 0; k < queue.length && !prev.has(v); k++) {
    for (const w of g.nbr[queue[k]]) if (!prev.has(w)) { prev.set(w, queue[k]); queue.push(w); }
  }
  const out: [number, number][] = [];
  for (let c = v; prev.get(c)! >= 0 && prev.has(c); c = prev.get(c)!) out.push([prev.get(c)!, c]);
  return out;
}

/** The atoms on `to`'s side of the bond from–to (which is not in a ring). */
function sideOf(g: Graph, from: number, to: number): number[] {
  const seen = new Set([from, to]);
  const out = [to];
  for (let k = 0; k < out.length; k++) for (const w of g.nbr[out[k]]) if (!seen.has(w)) { seen.add(w); out.push(w); }
  return out;
}

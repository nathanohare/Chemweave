// The Perspective tools: press on a structure and drag to turn it in 3-D. Perspective turns the
// drawing as a flat sheet, as ChemDraw does; 3-D Perspective turns the structure's real shape
// (built once, then kept: a structure turned that way stays "live" and turns on from where it
// is, until an atom or bond of it changes and the shape is built again from the drawing).
// Turn in 3-D… does the same by angles typed in. See src/chem/perspective.ts for the geometry.

import { isWedge, type BondDisplay, type Doc } from '../model';
import { toMolfile, type MolExport } from '../chem/molfile';
import { bracketedCopy, followBrackets } from '../chem/bracket-refit';
import { layerByDepth } from '../chem/crossing';
import { axesToCarry, carryAxes, type HeldAxes } from '../chem/orbital-follow';
import { spaceOf } from '../chem/atom-place';
import { bondRoom, roomMemo } from '../chem/bond-room';
import { axesDiffer, drawnAxes } from '../chem/axis-keep';
import { onlyAxesShown, redrawWedges, wedgeCentres } from '../chem/place3d';
import { mirrorRule, stereoAnchor, turnedHDot } from '../chem/stereo';
import { depthCentres, drawnHand, flatCentre, haworthToTurn, sheetOf } from '../chem/ring-views';
import { axesShown, axisTurned, flatUnlessChanged, keepAxes } from '../chem/shown-molecule';
import type { PoseResult, Pose } from '../chem/pose3d';
import {
  IDENT, apply, centroid, cisTrans3d, clearOfEdge, drawingFrame, facingNormal, fitToDrawing, fitTurn, keepsStereo, mirrored, modelScale, neighbours, offPlane, sheetSide, sheetWidth, turnAbout,
  type DepthCues, type M3, type V3,
} from '../chem/perspective';

/** What the tools need from the rest of the app: the 3-D builder (a worker) and a way to tell two drawings of a compound apart. */
export interface PerspectiveHost {
  pose(molblock: string, cues: DepthCues, L: number): Promise<PoseResult>;
  smiles(molblock: string): Promise<string | null>;
}

/** What the drawing says about its own depth (wedges, bold and hashed bonds), for the molfile it makes. */
export function depthCues(doc: Doc, ex: MolExport): DepthCues {
  const index = new Map<number, number>();
  ex.map.forEach((id, i) => { if (id >= 0 && !index.has(id)) index.set(id, i); });
  const xy = ex.map.map((id, i): [number, number] | null => {
    const a = id >= 0 && index.get(id) === i ? doc.atoms.get(id) : undefined;
    return a ? [a.x, a.y] : null;
  });
  const cues: DepthCues = { xy, wedges: [], near: [], far: [] };
  // (a Haworth ring's stereocentres as wedges, its heavy edge in front)
  const sugar = haworthToTurn(doc, [...index.keys()], false);
  for (const id of sugar?.edge ?? []) {
    const b = doc.bonds.get(id)!, i = index.get(b.a1), j = index.get(b.a2);
    if (i !== undefined && j !== undefined) (b.display === 'hash' || b.display === 'hashWedge' ? cues.far : cues.near).push([i, j]);
  }
  for (const b of (sugar?.doc ?? doc).bonds.values()) {
    const i = index.get(b.a1), j = index.get(b.a2);
    if (i === undefined || j === undefined) continue;
    // (a hollow wedge is read as a wedge: toward the reader)
    if (b.display === 'wedge' || b.display === 'hollowWedge' || b.display === 'hashWedge') cues.wedges.push({ a: i, b: j, toward: b.display !== 'hashWedge' });
    else if (b.display === 'bold') cues.near.push([i, j]);
    else if (b.display === 'hash') cues.far.push([i, j]);
  }
  return cues;
}

const SHOWN: Partial<Record<BondDisplay, string>> = { wedge: 'w', hollowWedge: 'w', hashWedge: 'h', bold: 'b', hash: 'x' };

/** A structure as the 3-D builder sees it: its atoms and bonds and the depth its bonds show (not where anything is). */
export function structureKey(doc: Doc, ids: Iterable<number>): string {
  const set = new Set(ids);
  const parts: string[] = [];
  for (const id of [...set].sort((p, q) => p - q)) {
    const a = doc.atoms.get(id);
    if (a) parts.push(`${id}:${a.z}:${a.label ?? ''}:${a.charge}:${a.isotope}${a.hDot ? `:${a.hDot}` : ''}`);
  }
  const bonds = [...doc.bonds.values()].filter((b) => set.has(b.a1) && set.has(b.a2)).sort((p, q) => p.id - q.id);
  for (const b of bonds) parts.push(`${b.a1}-${b.a2}:${b.order}${b.order === 2 ? cisTrans(doc, set, b.a1, b.a2) : ''}:${SHOWN[b.display] ?? ''}`);
  return parts.join('|');
}

/**
 * Which side of a double bond its first neighbours are on, from where its atoms are in 3-D (x, y
 * and depth: a turn doesn't change it, dragging an end across does): 'c' together, 't' across,
 * '' when it can't be told (an end with no other neighbour, or one in line with the bond).
 */
function cisTrans(doc: Doc, set: Set<number>, a1: number, a2: number): string {
  const at = (id: number): V3 | null => { const a = doc.atoms.get(id); return a ? spaceOf(a) : null; };
  const other = (end: number, partner: number): number | undefined => {
    let best: number | undefined;
    for (const bid of doc.adj.get(end) ?? []) {
      const b = doc.bonds.get(bid);
      const o = b && (b.a1 === end ? b.a2 : b.a1);
      if (o !== undefined && o !== partner && set.has(o) && (best === undefined || o < best)) best = o;
    }
    return best;
  };
  const n1 = other(a1, a2), n2 = other(a2, a1);
  const p = at(a1), q = at(a2), r = n1 !== undefined ? at(n1) : null, t = n2 !== undefined ? at(n2) : null;
  if (!p || !q || !r || !t) return '';
  // (by the sign alone, so two shapes with their neighbours a little either way round a twisted
  // bond don't share a key, and one's pose is never used for the other; review of #795)
  return cisTrans3d(p, q, r, t, 0);
}

/** Shapes built (or being built), by document and structure: built once, used for every turn after. */
const built = new WeakMap<Doc, Map<string, { map: number[]; result: Promise<PoseResult> }>>();
/** How many structures' shapes a drawing keeps (the ones used last), so a long session doesn't hold every shape ever built. */
export const POSES_KEPT = 40;
/** How many shapes a drawing keeps now (for tests). */
export function posesKept(doc: Doc): number { return built.get(doc)?.size ?? 0; }
/** Keep a shape, as the one used last, dropping the shape used longest ago when there are too many. */
function keep(byKey: Map<string, { map: number[]; result: Promise<PoseResult> }>, key: string, v: { map: number[]; result: Promise<PoseResult> }): void {
  byKey.delete(key);
  byKey.set(key, v);
  while (byKey.size > POSES_KEPT) byKey.delete(byKey.keys().next().value!);
}

function poseFor(doc: Doc, ids: number[], host: PerspectiveHost): { ex: MolExport; result: Promise<PoseResult> } {
  const ex = toMolfile(doc, ids);
  let byKey = built.get(doc);
  if (!byKey) built.set(doc, (byKey = new Map()));
  const key = structureKey(doc, ids);
  const had = byKey.get(key);
  const L = doc.style.bondLength || 14.4;
  const build = (): Promise<PoseResult> => (ex.generic.length
    ? Promise.resolve({ problem: 'build', message: 'A structure with R groups, or labels that can\'t be read, has no 3-D shape.' })
    : host.pose(ex.molblock, depthCues(doc, ex), L).catch((e) => ({ problem: 'build' as const, message: String((e as Error)?.message ?? e) })));
  // (a shape whose depth gives its configuration, a camphor template, is built afresh each time:
  // a plain Flip makes the other enantiomer without changing anything the key sees; #1136 outside review)
  if (had && had.map.length === ex.map.length && had.map.every((v, i) => v === ex.map[i]) && !depthCentres(doc, new Set(ids)).size) {
    // the same atoms and bonds, but its wedges may now mean the other hand (a flip): a shape that
    // no longer keeps them is built again
    const cues = depthCues(doc, ex);
    const result = cues.wedges.length ? had.result.then((r) => ('pose' in r && !keepsWedges(r.pose, cues, ex, L) ? build() : r)) : had.result;
    const v = result === had.result ? had : { map: had.map, result };
    keep(byKey, key, v);
    return { ex, result };
  }
  const result: Promise<PoseResult> = build();
  keep(byKey, key, { map: ex.map, result });
  // a failure is tried again next time (the worker may have been busy starting)
  void result.then((r) => { if ('problem' in r && r.problem === 'build' && byKey!.get(key)?.result === result) byKey!.delete(key); });
  return { ex, result };
}

/** After a turn the wedges may sit on other bonds: the same shape serves the structure as it now is. */
function rememberAs(doc: Doc, oldKey: string, ids: number[]): void {
  const byKey = built.get(doc);
  const had = byKey?.get(oldKey);
  if (had) keep(byKey!, structureKey(doc, ids), had);
}

/** The structures (atom ids, η-centres left out) these atoms belong to. */
export function structuresOf(doc: Doc, atomIds: Iterable<number>): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const id of atomIds) {
    if (seen.has(id) || !doc.atoms.has(id)) continue;
    const frag = doc.fragmentOf(id);
    for (const f of frag) seen.add(f);
    const ids = [...frag].filter((f) => !doc.atoms.get(f)!.multi).sort((p, q) => p - q);
    if (ids.length) out.push(ids);
  }
  return out;
}

/** Whether a shape built before still has each wedged stereocentre the way the drawing shows it now. */
function keepsWedges(pose: Pose, cues: DepthCues, ex: MolExport, L: number): boolean {
  const M = drawingFrame(pose.pts, modelScale(pose.pts, pose.bonds, L, (i) => i < ex.map.length && !!cues.xy[i]));
  return keepsStereo(M, cues, neighbours(pose.pts.length, pose.bonds), L);
}

const posOf = (doc: Doc, id: number): V3 => { return spaceOf(doc.atoms.get(id)!); };
const median = (xs: number[]): number => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

/**
 * Where each H-Dot's or H-Dash's hydrogen points at the start: from the 3-D shape's hydrogen (`hs`)
 * when there is one, else straight out of the plane of the atom's neighbours, on the reader's side
 * for a dot (depth grows toward the reader) and the far side for a dash.
 */
function hDotRefs(doc: Doc, ids: number[], start: V3[], hs?: Map<number, V3>): Map<number, { h: 'dot' | 'dash'; ref: V3 }> {
  const out = new Map<number, { h: 'dot' | 'dash'; ref: V3 }>();
  const at = new Map(ids.map((id, i) => [id, start[i]]));
  for (const id of ids) {
    const h = doc.atoms.get(id)?.hDot;
    const p = at.get(id);
    if (!h || !p) continue;
    const toward = h === 'dot' ? 1 : -1;
    const hp = hs?.get(id);
    if (hp) {
      const v: V3 = [hp[0] - p[0], hp[1] - p[1], hp[2] - p[2]];
      if (Math.abs(v[2]) > 0.2 * Math.hypot(...v)) { out.set(id, { h, ref: v }); continue; }
    }
    const nb = doc.neighbors(id).map((n) => at.get(n.id)).filter((q): q is V3 => !!q);
    if (nb.length < 2) continue;
    const u: V3 = [nb[0][0] - p[0], nb[0][1] - p[1], nb[0][2] - p[2]], w: V3 = [nb[1][0] - p[0], nb[1][1] - p[1], nb[1][2] - p[2]];
    const n: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9 || Math.abs(n[2]) < 0.2 * l) continue;
    const k = Math.sign(n[2]) * toward;
    out.set(id, { h, ref: [n[0] * k, n[1] * k, n[2] * k] });
  }
  return out;
}

/** One structure being turned: its atoms, where they start (x, y, depth), and how its wedges follow. */
interface Piece {
  ids: number[];
  start: V3[];
  /** Wedges go by depth (a real shape, or a drawing that already has depth); otherwise they turn over with the sheet. */
  solid: boolean;
  centres: Set<number>;
  /** A flat sheet: the side facing the reader at the start, and its wedges as drawn. */
  normal?: V3;
  /** How wide the sheet is at its narrowest (clearOfEdge). */
  width?: number;
  /** A flat sheet's stereo bonds: as drawn, and turned over for when the sheet is seen from behind. */
  wedges?: Map<number, [BondDisplay, BondDisplay]>;
  /**
   * Ring-fusion H-Dots and H-Dashes, as drawn, with where each one's hydrogen points at the start
   * (`ref`): turned over (dot for dash) when the turn takes that side from facing the reader to
   * facing away, or back.
   */
  hDots?: Map<number, { h: 'dot' | 'dash'; ref: V3 }>;
  /** The real shape's hydrogens (start positions), by the drawn atom each is on: for a crowded centre's wedge. */
  hs?: Map<number, V3>;
  /** Stereocentres of a solid drawn flat (on a chair's side chain), with the side facing the reader: their wedges turn over with it. */
  flats?: Map<number, V3>;
  /** For the shape kept for this structure. */
  key?: string;
  /** A Haworth ring's heavy edge, plain once the ring is turned: its stereocentres are wedged instead. */
  edge?: Set<number>;
  /** A Haworth projection's bonds as drawn, for when it is back facing the reader as it was. */
  asDrawn?: Map<number, { display: BondDisplay; a1: number; a2: number }>;
  /** The depths its atoms had then (a chair linked to it). */
  depths?: Map<number, number>;
}

/** A drawing turned as a flat sheet, keeping any depth its atoms have (a chair, a structure turned before). */
function flatPiece(doc: Doc, ids: number[]): Piece {
  // (a Haworth projection is a ring at right angles to the page, turned as the solid it shows: as a
  // sheet, its bold edge would no longer say what its groups' sides do)
  const sugar = haworthToTurn(doc, ids, true);
  if (sugar) {
    const asDrawn = new Map(ids.flatMap((id) => (doc.adj.get(id) ?? []).map((bid) => { const { display, a1, a2 } = doc.bonds.get(bid)!; return [bid, { display, a1, a2 }] as const; })));
    const depths = new Map(ids.flatMap((id) => { const d = doc.atoms.get(id)?.depth; return d === undefined ? [] : [[id, d] as const]; }));
    return { ...flatPiece(sugar.doc, ids), solid: true, edge: sugar.edge, hs: sugar.hs, asDrawn, depths };
  }
  // (a sheet turned before, as it is read: an atom nudged, or drawn since, turns with it)
  const sheet = ids.some((id) => doc.atoms.get(id)?.depth !== undefined) ? sheetOf(doc, ids) : null;
  const start = sheet?.at ?? ids.map((id) => posOf(doc, id));
  const L = doc.style.bondLength || 14.4;
  const normal = sheet?.n ?? facingNormal(start) ?? [0, 0, 1];
  const set = new Set(ids);
  // (every bond that says which way a stereocentre points: wedges, and plain bold, hashed or dashed
  // bonds read for one, a ring's edge too where it is read for one: turnedOver)
  const wedges = new Map<number, [BondDisplay, BondDisplay]>();
  const rule = mirrorRule(doc);
  for (const id of set) for (const bid of doc.adj.get(id) ?? []) {
    const b = doc.bonds.get(bid)!;
    if (b.a1 !== id || !set.has(b.a2)) continue;
    const to = rule(b);
    if (to !== b.display) wedges.set(b.id, [b.display, to]);
  }
  const centres = wedgeCentres(doc, ids);
  // a drawing with depth (a chair, a 3-D template) shows its other centres by their depth: each
  // is given its wedge as it turns, as a wedged one is (one whose own stereo bond is not a wedge
  // keeps that bond), and the drawing is turned as a solid even when it lies nearly flat (a chair
  // seen from above)
  let byDepth = false;
  if (ids.some((id) => doc.atoms.get(id)?.depth !== undefined)) {
    // (the centres the drawing shows at rest, as the engine reads it: depthCentres)
    for (const c of depthCentres(doc, set)) {
      if (doc.atoms.get(c)?.depth === undefined) continue;
      const bonds = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!);
      if (bonds.some((b) => stereoAnchor(doc, b) === c)) continue;
      if (bonds.every((b) => doc.atoms.get(b.a1 === c ? b.a2 : b.a1)?.depth !== undefined)) { centres.add(c); byDepth = true; }
    }
  }
  // (a small 3-D shape is hardly thicker than that: its centres' bonds don't lie in a plane)
  const flats = new Map<number, V3>();
  let shaped = false;
  // (a wedge that shows a biaryl's axis is on a ring atom, flat whichever way it is turned: it is drawn by its depths)
  const axial = sheet || !centres.size ? null : new Set(drawnAxes(doc, ids).flatMap((x) => x.shownBy.map((bid) => doc.bonds.get(bid)!.a1)));
  if (!sheet) for (const c of centres) {
    if (axial?.has(c) || doc.neighbors(c).length < 3 || doc.neighbors(c).some((a) => a.depth === undefined) || doc.atoms.get(c)!.depth === undefined) continue;
    const flat = flatCentre(doc, c);
    // (one whose depths say what its wedge does is drawn by them)
    const own = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).find((b) => b.a1 === c && isWedge(b.display));
    if (flat && !(flat.hand && own && flat.n[2] >= 0.2 && drawnHand(doc, c, own.id, own.display !== 'hashWedge') === flat.hand)) flats.set(c, flat.n);
    else shaped = true;
  }
  const solid = byDepth || shaped || (!sheet && offPlane(start, normal) > 0.25 * L);
  if (solid) for (const c of flats.keys()) centres.delete(c);
  const hDots = hDotRefs(doc, ids, start);
  if (!solid) for (const id of ids) {
    const h = doc.atoms.get(id)?.hDot;
    if (h) hDots.set(id, { h, ref: normal });
  }
  const width = sheetWidth(sheet ? start.filter((_, i) => sheet.near[i]) : start);
  return { ids, start, solid, centres, normal, width, wedges, ...(solid && flats.size ? { flats } : {}), ...(hDots.size ? { hDots } : {}) };
}

/**
 * A structure's real shape, placed where the drawing is: a structure turned before (its atoms'
 * depths are the shape's) goes on from where it is; otherwise the shape is turned to lie over
 * the drawing as best it can, which shows its true form at the first move. The 3-D builder reads no
 * wedge that shows a biaryl's axis, so the shape may be the other atropisomer: its mirror image is used
 * where the axis is all the configuration drawn (as Place on Page does), and it is 'axis', not used, elsewhere.
 */
function solidPiece(doc: Doc, ids: number[], pose: Pose, ex: MolExport): Piece | 'axis' | null {
  // (a Haworth ring's stereocentres are wedged as the shape turns, its bold edge plain)
  const sugar = haworthToTurn(doc, ids, false);
  if (sugar) {
    const piece = solidPiece(sugar.doc, ids, pose, ex);
    return piece && piece !== 'axis' ? { ...piece, edge: sugar.edge, key: structureKey(doc, ids) } : piece;
  }
  const as = placedShape(doc, ids, pose, ex, false);
  if (as !== 'axis') return as;
  return onlyAxesShown(doc, ids, drawnAxes(doc, ids)) ? placedShape(doc, ids, pose, ex, true) : 'axis';
}

/** solidPiece for the shape, or (`mirror`) its mirror image: 'axis' when it has a chiral axis the other way round than the drawing. */
function placedShape(doc: Doc, ids: number[], pose: Pose, ex: MolExport, mirror: boolean): Piece | 'axis' | null {
  const drawnAt: number[] = [];
  const pids: number[] = [];
  ex.map.forEach((id, i) => { if (id >= 0 && doc.atoms.has(id) && !pids.includes(id)) { pids.push(id); drawnAt.push(i); } });
  if (pids.length < 2) return null;
  const isDrawn = new Set(drawnAt);
  const index = new Map(pids.map((id, k) => [id, drawnAt[k]]));
  const lens: number[] = [];
  for (const b of doc.bonds.values()) {
    if (!index.has(b.a1) || !index.has(b.a2)) continue;
    const p = posOf(doc, b.a1), q = posOf(doc, b.a2);
    lens.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  const L = median(lens) || doc.style.bondLength || 14.4;
  const built = drawingFrame(pose.pts, modelScale(pose.pts, pose.bonds, L, (i) => isDrawn.has(i)));
  const M = mirror ? mirrored(built) : built;
  // (a shape that doesn't have every atom drawn can't be laid over the drawing)
  if (drawnAt.some((i) => !M[i])) return null;
  const now = pids.map((id) => posOf(doc, id));
  let place: (p: V3) => V3;
  let start: V3[];
  const live = pids.every((id) => doc.atoms.get(id)!.depth !== undefined) ? fitTurn(drawnAt.map((i) => M[i]), now) : null;
  if (live && live.rms < 0.2 * L) {
    place = (p) => { const q = apply(live.R, [p[0] - live.pc[0], p[1] - live.pc[1], p[2] - live.pc[2]]); return [q[0] + live.qc[0], q[1] + live.qc[1], q[2] + live.qc[2]]; };
    start = now;
  } else {
    const xy = ex.map.map((id, i): [number, number] | null => (isDrawn.has(i) ? [doc.atoms.get(id)!.x, doc.atoms.get(id)!.y] : null));
    const fit = fitToDrawing(M, xy);
    if (!fit) return null;
    place = (p) => { const q = apply(fit.R, [p[0] - fit.pc[0], p[1] - fit.pc[1], p[2] - fit.pc[2]]); return [q[0] + fit.qc[0], q[1] + fit.qc[1], q[2] + fit.qc[2]]; };
    start = drawnAt.map((i) => place(M[i]));
  }
  const place3 = new Map(pids.map((id, k) => [id, { x: start[k][0], y: start[k][1], depth: start[k][2] }]));
  const axes = drawnAxes(doc, pids);
  if (axes.length && axesDiffer(axes, drawnAxes(doc, pids, (id) => place3.get(id)!, undefined, true))) return 'axis';
  const hs = new Map<number, V3>();
  for (const [a, b] of pose.bonds) {
    for (const [heavy, h] of [[a, b], [b, a]]) {
      if (pose.z[h] !== 1 || !isDrawn.has(heavy) || h < ex.map.length) continue;
      const id = ex.map[heavy];
      if (!hs.has(id) && M[h]) hs.set(id, place(M[h]));
    }
  }
  const hDots = hDotRefs(doc, pids, start, hs);
  // (and the centres a drawing with depth shows by it, a chair's or a 3-D template's, as for a sheet
  // turn: each is wedged as it turns, so a camphor template keeps the configuration its cage shows)
  const centres = wedgeCentres(doc, pids);
  if (pids.some((id) => doc.atoms.get(id)?.depth !== undefined)) {
    for (const c of depthCentres(doc, new Set(pids))) {
      if (!(doc.adj.get(c) ?? []).some((bid) => stereoAnchor(doc, doc.bonds.get(bid)!) === c)) centres.add(c);
    }
  }
  return { ids: pids, start, solid: true, centres, hs, key: structureKey(doc, ids), ...(hDots.size ? { hDots } : {}) };
}

/** Structures being turned together about their common middle. */
export class PerspectiveTurn {
  readonly centre: V3;
  /** The last turn at which every stereocentre could be drawn so it reads right. */
  lastGood: M3 = IDENT;
  /** What the drawing meant before (a SMILES per structure), to check it still does after. */
  before: Promise<(string | null)[]> | null = null;
  /** The chiral axes each structure showed before, which that SMILES leaves out. */
  axes: ReturnType<typeof axesShown>[] = [];
  /** The structures with repeat brackets as they were before the turn, to put the brackets round them again (null: none; undefined: not looked for yet). */
  private bracketed: Doc | null | undefined;
  /** The orbitals this turn has to carry itself, as they were before it, by piece. */
  private orbitals: HeldAxes[][] | undefined;

  /** What finding room for the bonds between labels needn't work out again at each step. */
  private readonly room = roomMemo();

  constructor(readonly pieces: Piece[]) {
    this.centre = centroid(pieces.flatMap((p) => p.start));
  }

  get atomIds(): number[] { return this.pieces.flatMap((p) => p.ids); }

  /**
   * Put every atom where the turn takes it, wedges and crossings following. `final` (at the
   * end of a turn) also draws a crowded centre's hydrogen when no bond can carry its wedge.
   * Call inside an edit. Returns how many stereocentres can't be drawn so they read right.
   */
  apply(doc: Doc, turn: M3, final = false): number {
    let unshown = 0;
    if (this.bracketed === undefined) this.bracketed = bracketedCopy(doc, new Set(this.atomIds));
    this.orbitals ??= axesToCarry(doc, this.pieces.map((p) => p.ids));
    const axes: { held: HeldAxes[]; R: M3 }[] = [], upright = new Set<number>();
    for (const [k, piece] of this.pieces.entries()) {
      // (a sheet is never left exactly edge-on, where its wedges would be for neither face)
      let R = piece.solid || !piece.normal ? turn : clearOfEdge(turn, piece.normal, piece.width ?? 0);
      for (const n of piece.flats?.values() ?? []) R = clearOfEdge(R, n, doc.style.bondLength || 14.4);
      const pts = turnAbout(R, this.centre, piece.start);
      // (a Haworth projection only turned round on the page, or not at all, is still one)
      const asWas = !!piece.asDrawn && R[8] > 1 - 1e-9;
      if (asWas) upright.add(k);
      piece.ids.forEach((id, i) => {
        if (!doc.atoms.has(id)) return;
        const [x, y] = pts[i], depth = asWas ? piece.depths?.get(id) : pts[i][2];
        // (ChemDraw's xyz has the reader at −z)
        doc.updateAtom(id, { x, y, depth, nudge: undefined, xyz: depth === undefined ? undefined : [x, y, -depth] });
      });
      if (this.orbitals![k].length && piece.ids.some((id) => doc.atoms.get(id)?.depth !== undefined)) axes.push({ held: this.orbitals![k], R });
      if (asWas) {
        for (const [bid, was] of piece.asDrawn!) if (doc.bonds.has(bid)) doc.updateBond(bid, was);
        continue;
      }
      for (const bid of piece.edge ?? []) if (doc.bonds.has(bid)) doc.updateBond(bid, { display: 'solid' });
      if (piece.solid) {
        const hs = piece.hs;
        const hydrogen = final && hs ? (c: number) => { const h = hs.get(c); return h ? turnAbout(R, this.centre, [h])[0] : null; } : undefined;
        unshown += redrawWedges(doc, piece.centres, new Set(piece.ids), hydrogen);
        for (const [c, n] of piece.flats ?? []) {
          const behind = sheetSide(apply(R, n)) < 0;
          for (const bid of doc.adj.get(c) ?? []) {
            const w = piece.wedges?.get(bid);
            if (w && doc.bonds.get(bid)!.a1 === c) doc.updateBond(bid, { display: behind ? w[1] : w[0] });
          }
        }
      } else if (piece.wedges?.size) {
        // a flat sheet seen from behind: what pointed towards the reader now points away
        const behind = sheetSide(apply(R, piece.normal!)) < 0;
        for (const [bid, [d, turned]] of piece.wedges) if (doc.bonds.has(bid)) doc.updateBond(bid, { display: behind ? turned : d });
      }
      // an H-Dot's hydrogen turned to point away from the reader is an H-Dash, and back
      for (const [id, { h, ref }] of piece.hDots ?? []) {
        const v = apply(R, ref);
        const z = piece.solid ? v[2] : sheetSide(v);
        if (doc.atoms.has(id) && Math.abs(z) > 1e-9) {
          const want = Math.sign(z) === (piece.solid ? Math.sign(ref[2]) : 1) ? h : turnedHDot(h);
          if (doc.atoms.get(id)!.hDot !== want) doc.updateAtom(id, { hDot: want });
        }
      }
    }
    // (atoms moved apart only once the wedges have been read from the true shape)
    for (const [k, piece] of this.pieces.entries()) if (!upright.has(k)) for (const [id, p] of bondRoom(doc, piece.ids, this.room)) doc.updateAtom(id, p);
    // (once every structure is in its place: the drawing's shapes are gone through once, not for each)
    carryAxes(doc, axes);
    followBrackets(doc, this.bracketed, { turned: true, quick: !final });
    layerByDepth(doc, this.atomIds);
    // (an allene drawn flat beside a chair has no depth that tells which way round it is: its wedge says it, as before the turn)
    if (final) for (const [k, piece] of this.pieces.entries()) if (this.axes[k]?.size) keepAxes(doc, piece.ids.filter((id) => doc.atoms.has(id)), this.axes[k]);
    return unshown;
  }

  /** After a turn: the shapes built serve the structures as they now are. */
  remember(doc: Doc): void {
    for (const p of this.pieces) if (p.key) rememberAs(doc, p.key, p.ids);
  }
}

export interface Prepared {
  turn: PerspectiveTurn;
  /** Why a structure is turned flat when its 3-D shape was asked for. */
  notes: string[];
}

/**
 * Get structures ready to turn: flat sheets, or (`real`) their 3-D shapes, built if need be.
 * A structure with no 3-D shape that fits its drawing is turned flat, with a note saying why.
 */
export async function prepareTurn(doc: Doc, structures: number[][], real: boolean, host: PerspectiveHost | null): Promise<Prepared> {
  const notes: string[] = [];
  const pieces: Piece[] = [];
  const jobs = structures.map((ids) => (real && host ? poseFor(doc, ids, host) : null));
  // each structure as it was when its shape was asked for (before any wait), to tell whether it changed meanwhile
  const version = doc.version;
  const keys = structures.map((ids) => structureKey(doc, ids));
  /** Atoms already in a piece (two structures joined meanwhile are turned as one). */
  const taken = new Set<number>();
  /** The structure as it is now: it may have gained or lost atoms, or joined another, during the waits. */
  const now = (k: number) => structuresOf(doc, structures[k].filter((id) => doc.atoms.has(id) && !taken.has(id))).flat().filter((id) => !taken.has(id));
  const add = (piece: Piece) => { pieces.push(piece); for (const id of piece.ids) taken.add(id); };
  for (let k = 0; k < structures.length; k++) {
    let job = jobs[k];
    if (!job) {
      const ids = now(k);
      if (ids.length) add(flatPiece(doc, ids));
      continue;
    }
    let r = await job.result;
    let ids = now(k);
    if (!ids.length) continue;
    if (doc.version !== version && (ids.length !== structures[k].length || structureKey(doc, ids) !== keys[k])) {
      // its shape no longer matches: built again for the structure as it is
      job = poseFor(doc, ids, host!);
      r = await job.result;
      ids = ids.filter((id) => doc.atoms.has(id) && !taken.has(id));
      if (!ids.length) continue;
    }
    // (the shape's atoms are those of the molfile it was built from)
    const piece = 'pose' in r ? solidPiece(doc, ids, r.pose, job.ex) : null;
    if (piece && piece !== 'axis') add(piece);
    else {
      notes.push('problem' in r ? r.message : piece === 'axis' ? 'The 3-D shape has a chiral axis (Ra or Sa) in the opposite configuration from the drawing.' : 'No 3-D shape could be placed over this drawing.');
      add(flatPiece(doc, ids));
    }
  }
  const turn = new PerspectiveTurn(pieces);
  turn.axes = pieces.map((p) => axesShown(doc, p.ids));
  if (host) turn.before = Promise.all(pieces.map((p) => host.smiles(toMolfile(doc, p.ids).molblock).catch(() => null)));
  return { turn, notes };
}

/** Whether the structures still mean what they did before the turn (null: can't tell). */
export async function stillMeans(doc: Doc, turn: PerspectiveTurn, host: PerspectiveHost): Promise<boolean | null> {
  const before = await turn.before;
  if (!before) return null;
  // (the engine's SMILES leave out an axis of an allene or a biaryl: one that now reads the other way round is another molecule)
  if (turn.pieces.some((p, k) => !!turn.axes[k]?.size && axisTurned(turn.axes[k], axesShown(doc, structuresOf(doc, p.ids).flat())))) return false;
  // (with the atoms the turn added to each structure: a crowded centre's hydrogen, drawn wedged
  // when no bond could carry its wedge, is what says the centre's configuration now)
  const after = await Promise.all(turn.pieces.map((p) => host.smiles(toMolfile(doc, structuresOf(doc, p.ids).flat()).molblock).catch(() => null)));
  // (a structure the engine couldn't read, before or after, says nothing either way: that is "can't tell",
  //  not "the same". One of the others that did change still says no, so a turn that changed one is undone)
  const read = before.flatMap((s, i) => (s && after[i] ? [[s, after[i]!] as const] : []));
  const same = await Promise.all(read.map(([s, a]) => sameCompound(s, a, host.smiles)));
  if (!same.every(Boolean)) return false;
  return read.length === before.length ? true : null;
}

/** Whether two SMILES the engine wrote of drawings are of one compound, its stereochemistry included. */
export async function sameCompound(s: string, a: string, smiles: PerspectiveHost['smiles']): Promise<boolean> {
  if (s === a) return true;
  // a hydrogen drawn as an atom (wedged) stays in the engine's SMILES of a drawing ([H][C@@](F)…)
  // but not in its SMILES of a SMILES, so both are read back once more before they count as different
  const [x, y] = await Promise.all([smiles(s).catch(() => null), smiles(a).catch(() => null)]);
  return !!x && x === y;
}

/** Make structures ordinary flat drawings again: they keep how they look but forget their depth. Call inside an edit. */
export function flatten(doc: Doc, atomIds: Iterable<number>): number {
  let n = 0;
  for (const id of atomIds) {
    const a = doc.atoms.get(id);
    if (!a || (a.depth === undefined && !a.xyz)) continue;
    doc.updateAtom(id, { depth: undefined, xyz: undefined });
    n++;
  }
  return n;
}

/**
 * Flatten each structure that stays the same molecule without its depths (`flattened`, atoms). `kept`: the structures
 * left as they are, which would turn into another isomer or lose a configuration (a chair upside down, a drawing seen edge-on). Call inside an edit.
 */
export function flattenSafely(doc: Doc, structures: readonly number[][]): { flattened: number; kept: number } {
  let flattened = 0, kept = 0;
  for (const ids of structures) {
    let n = 0;
    if (flatUnlessChanged(doc, ids, () => { n = flatten(doc, ids); })) flattened += n;
    else kept++;
  }
  return { flattened, kept };
}

/**
 * Structures turned as they are (no shape built): flat sheets, or the 3-D shape their atoms'
 * depths already give them (a structure turned with 3-D Perspective). For the slide show's Turn
 * in 3-D, which turns copies of the slide's drawing frame by frame.
 */
export function sheetTurn(doc: Doc, atomIds: Iterable<number>): PerspectiveTurn {
  return new PerspectiveTurn(structuresOf(doc, atomIds).map((ids) => flatPiece(doc, ids)));
}

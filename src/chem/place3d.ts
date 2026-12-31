// Turning a drawn structure to match a view of its 3-D model (the 3-D Model window's Place on
// Page): each atom goes where the model's atom is seen, scaled to the drawing's bond length and
// kept centred where the structure was. Its depth comes too, so the bond nearer the reader is
// in front where two cross, and wedges and hashes point the way their bonds now lie. Each atom
// also keeps its 3-D position (CDXML's xyz, as ChemDraw keeps after a 3-D turn), so two placed
// views of one molecule turn into each other in a reaction animation.

import type { Doc } from '../model';
import { bracketedCopy, followBrackets } from './bracket-refit';
import { bondRoom } from './bond-room';
import { layerByDepth } from './crossing';
import { ringsThroughBond } from './aromatic';
import { haworthFaces } from './haworth';
import { axesDiffer, axisTurns, drawnAxes, type DrawnAxis } from './axis-keep';
import { depthCentres } from './ring-views';
import { possibleStereocentres, stereoAnchor } from './stereo';

/**
 * Move the drawn atoms to the view. `map` is the molfile's atom index → drawn atom id (−1 for
 * atoms made from a label), `view` the model's atoms as seen (Å; y up, z towards the reader), the
 * drawn atoms first in molfile order. Call inside an edit. Returns how many stereocentres could
 * not be shown from this view (a bond pointing straight at the reader leaves no wedge that reads
 * right): turning the model a little fixes that. The 3-D builder doesn't read a wedge that shows a
 * biaryl's axis and lists one conformer of each mirror pair, so the model may be the other atropisomer:
 * where the axis is all the configuration drawn, the view's mirror image in the page is placed (each atom
 * where it is seen, nearer for further). `otherAxis`: it is the other one and can't be mirrored, as that
 * would turn a stereocentre over, so the drawing would be too.
 */
export function placeView(doc: Doc, map: number[], view: [number, number, number][]): { unshown: number; otherAxis?: boolean } {
  const pairs: [number, [number, number, number]][] = [];
  const seen = new Set<number>();
  map.forEach((id, i) => {
    if (id < 0 || seen.has(id) || !doc.atoms.has(id) || !view[i]) return;
    seen.add(id);
    pairs.push([id, view[i]]);
  });
  if (!pairs.length) return { unshown: 0 };
  // Å to drawing units: the drawn bond length over the model's mean bond between drawn atoms
  const at = new Map(pairs);
  const lens: number[] = [];
  for (const b of doc.bonds.values()) {
    const p = at.get(b.a1), q = at.get(b.a2);
    if (p && q) lens.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  const mean = lens.length ? lens.reduce((s, v) => s + v, 0) / lens.length : 1.5;
  const s = (doc.style.bondLength || 14.4) / mean;
  const old = pairs.map(([id]) => doc.atoms.get(id)!);
  const cx = old.reduce((t, a) => t + a.x, 0) / old.length, cy = old.reduce((t, a) => t + a.y, 0) / old.length;
  const mx = pairs.reduce((t, [, v]) => t + v[0], 0) / pairs.length, my = pairs.reduce((t, [, v]) => t + v[1], 0) / pairs.length;
  const mz = pairs.reduce((t, [, v]) => t + v[2], 0) / pairs.length;
  // (a Haworth ring's groups show its configuration by their side of the ring, its heavy edge only the drawing's
  // perspective: placed, the ring is drawn plain and its stereocentres get wedges)
  const sugars = haworthFaces(doc, new Set(at.keys())), real = sugars.length ? possibleStereocentres(doc, at.keys()) : new Set<number>();
  const upright = sugars.flatMap((h) => [...h.centres.keys()]).filter((id) => real.has(id));
  // (nor has a chair, a boat or a cage any wedge: its shape shows its stereocentres)
  for (const c of depthCentres(doc, new Set(at.keys()))) if (!(doc.adj.get(c) ?? []).some((bid) => stereoAnchor(doc, doc.bonds.get(bid)!) === c)) upright.push(c);
  const axes = drawnAxes(doc, at.keys());
  // (the sign of the depths: -1 for the mirror image)
  let near = 1;
  const reversed = () => axesDiffer(axes, drawnAxes(doc, at.keys(), (id) => { const [x, y, z] = at.get(id)!; return { x, y: -y, depth: z * near }; }, undefined, true));
  let otherAxis = axes.length > 0 && reversed();
  if (otherAxis && onlyAxesShown(doc, at.keys(), axes)) {
    near = -1;
    // (two axes, one as drawn and the other not: neither the model nor its mirror image)
    otherAxis = reversed();
    if (otherAxis) near = 1;
  }
  const bracketed = bracketedCopy(doc, at.size < doc.atoms.size ? new Set(doc.fragments().filter((f) => [...f].some((id) => at.has(id))).flatMap((f) => [...f])) : new Set(at.keys()));
  for (const [id, [x, y, z]] of pairs) {
    const px = cx + (x - mx) * s, py = cy - (y - my) * s, depth = (z - mz) * s * near;
    // ChemDraw's xyz has the reader at −z
    doc.updateAtom(id, { x: px, y: py, depth, nudge: undefined, xyz: [px, py, -depth] });
  }
  for (const h of sugars) for (const id of h.edge) doc.updateBond(id, { display: 'solid' });
  const centres = wedgeCentres(doc, at.keys());
  for (const id of upright) centres.add(id);
  // a crowded centre's hydrogen, where the model has it
  const hydrogen = (c: number): [number, number, number] | null => {
    const vc = view[map.indexOf(c)];
    const h = vc ? view.findIndex((p, i) => i >= map.length && Math.hypot(p[0] - vc[0], p[1] - vc[1], p[2] - vc[2]) < 1.25) : -1;
    if (h < 0) return null;
    const [x, y, z] = view[h];
    return [cx + (x - mx) * s, cy - (y - my) * s, (z - mz) * s * near];
  };
  const unshown = redrawWedges(doc, centres, new Set(at.keys()), hydrogen);
  // a ring fusion's H-Dot whose hydrogen now points away from the reader is an H-Dash, and back
  for (const id of at.keys()) {
    const a = doc.atoms.get(id)!, h = a.hDot ? hydrogen(id) : null;
    const up = h ? h[2] - (a.depth ?? 0) : 0;
    const mark = up > 0 ? 'dot' : 'dash';
    if (Math.abs(up) > 1e-9 && a.hDot !== mark) doc.updateAtom(id, { hDot: mark });
  }
  for (const [id, p] of bondRoom(doc, at.keys())) doc.updateAtom(id, p);
  followBrackets(doc, bracketed, { turned: true });
  layerByDepth(doc, at.keys());
  return { unshown, ...(otherAxis ? { otherAxis } : {}) };
}

/**
 * Whether the axes in `axes` are all the configuration these atoms are drawn with (no stereocentre has a
 * wedge, an H-Dot, a depth or a side of a Haworth ring that shows it), so that the mirror image of a 3-D shape is the same
 * molecule but for the axes.
 */
export function onlyAxesShown(doc: Doc, atoms: Iterable<number>, axes: readonly DrawnAxis[]): boolean {
  const ids = new Set(atoms), axial = new Set(axes.flatMap((x) => x.shownBy));
  const centres = possibleStereocentres(doc, ids);
  if (haworthFaces(doc, ids).some((h) => [...h.centres.keys()].some((id) => centres.has(id)))) return false;
  for (const id of ids) {
    if (doc.atoms.get(id)?.hDot) return false;
    for (const bid of doc.adj.get(id) ?? []) if (!axial.has(bid) && centres.has(id) && stereoAnchor(doc, doc.bonds.get(bid)!) === id) return false;
  }
  return !depthCentres(doc, ids).size;
}

/** The stereocentres among these atoms that are drawn with a wedge, hollow wedge or hashed wedge (its narrow end). */
export function wedgeCentres(doc: Doc, atomIds: Iterable<number>): Set<number> {
  const at = new Set(atomIds);
  const centres = new Set<number>();
  for (const b of doc.bonds.values()) if ((b.display === 'wedge' || b.display === 'hollowWedge' || b.display === 'hashWedge') && at.has(b.a1) && at.has(b.a2)) centres.add(b.a1);
  return centres;
}

/**
 * Whether two of an atom's bonds (their ways on the page) lie one over the other, or one points almost straight at the
 * reader: which comes first round the atom can't be seen. Two of four bonds with a third opposite them, all nearly in
 * one line, have to stand further apart (the engine may read those three alone, by the order they are in).
 */
const oneOverOther = (ways: readonly (readonly number[])[], L: number): boolean => {
  const cos = (a: readonly number[], b: readonly number[]) => (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]));
  return ways.some((a, i) => Math.hypot(a[0], a[1]) < 0.03 * L || ways.some((b, j) => {
    if (j <= i || cos(a, b) <= 0) return false;
    const inLine = ways.length === 4 && ways.some((c, k) => k !== i && k !== j && cos(a, c) < -0.98);
    return Math.sqrt(Math.max(0, 1 - cos(a, b) ** 2)) < (inLine ? 0.1 : 0.05);
  }));
};

/**
 * Draw the wedges of these stereocentres again for where their atoms now lie in 3-D (x, y and
 * depth): each gets one on the bond that leaves it most steeply towards or away from the reader
 * (a wedge or a hashed wedge as it points), on a bond to another atom in `at`. On a turned
 * structure the old wedge can lie nearly flat, or point the wrong way for the hydrogen the
 * reader no longer sees. A centre left with no bond that reads right (a crowded ring fusion)
 * gets its hydrogen drawn, wedged, when `hydrogen` says where it is. Call inside an edit.
 * A wedge that shows a chiral axis (on a biaryl's flat ring atom, which is no stereocentre) stays on
 * its bond, turned over where the axis would otherwise read the other way round than it lies.
 * Returns how many centres and axes could not be shown.
 */
export function redrawWedges(doc: Doc, centres: Set<number>, at: Set<number>, hydrogen?: (centre: number) => [number, number, number] | null): number {
  const axes = drawnAxes(doc, at, undefined, undefined, true);
  if (axes.length) {
    const flat = new Set(axes.flatMap((x) => x.shownBy.map((id) => stereoAnchor(doc, doc.bonds.get(id)!)!)));
    centres = new Set([...centres].filter((c) => !flat.has(c)));
  }
  for (const b of doc.bonds.values()) if (centres.has(b.a1) && (b.display === 'wedge' || b.display === 'hollowWedge' || b.display === 'hashWedge')) doc.updateBond(b.id, { display: 'solid' });
  const taken = new Set<number>();
  const L = doc.style.bondLength || 14.4;
  const P = (id: number) => { const a = doc.atoms.get(id)!; return [a.x, a.y, a.depth ?? 0] as const; };
  const det = (u: readonly number[], v: readonly number[], w: readonly number[]) =>
    u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
  // whether a centre's bond `n` must be drawn toward the reader to read as its four bonds really lie: with it in front, the
  // other three go round it on the page the way they do seen from its side (null: they lie in a plane)
  const goesRound = (o: readonly (readonly number[])[], n: readonly number[]): boolean | null => {
    const unit = (x: readonly number[]) => { const l = Math.hypot(x[0], x[1], x[2]) || 1; return x.map((t) => t / l); };
    const m = unit(n), [p, q, r] = o.map((x) => unit(x).map((t, k) => t - m[k])), real = det(p, q, r);
    const angle = o.map((x) => Math.atan2(x[1], x[0])), from = (k: number) => (angle[k] - angle[0] + 4 * Math.PI) % (2 * Math.PI);
    return Math.abs(real) < 1e-2 ? null : (from(1) < from(2)) !== real > 0;
  };
  type Choice = { id: number; score: number; n: number; toward: boolean };
  const choices = new Map<number, Choice[]>();
  for (const c of centres) {
    const pc = P(c);
    const nbrs = (doc.adj.get(c) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => b && at.has(b.a1 === c ? b.a2 : b.a1));
    const others = (n: number) => nbrs.map((b) => (b.a1 === c ? b.a2 : b.a1)).filter((o) => o !== n);
    // a wedge on c–n reads (with the other bonds flat on the page) as the centre's real handedness
    const reads = (n: number, toward: boolean): number => {
      const os = others(n);
      if (os.length < 2) return 0;
      const v = (id: number, flat: boolean) => { const p = P(id); return [p[0] - pc[0], p[1] - pc[1], flat ? 0 : p[2] - pc[2]]; };
      const w = v(n, true);
      w[2] = (toward ? 1 : -1) * L * 0.5;
      let least = Infinity;
      for (let i = 0; i < os.length; i++) for (let j = i + 1; j < os.length; j++) {
        const seen = det(w, v(os[i], true), v(os[j], true)), real = det(v(n, false), v(os[i], false), v(os[j], false));
        // (two bonds in line, a Haworth ring's group and hydrogen: the other pairs, and goesRound, say)
        if (os.length === 3 && Math.abs(real) < 1e-3 * L ** 3) continue;
        if (Math.sign(seen) !== Math.sign(real)) return 0;
        least = Math.min(least, Math.abs(seen) / L ** 3);
      }
      // (two of its bonds one over the other on the page: which comes first can't be seen; with three bonds the wedge itself may
      // lie over one, as it is the way from one plain bond to the other that is read)
      if (oneOverOther((os.length === 3 ? [n, ...os] : os).map((id) => v(id, true)), L)) return 0;
      if (os.length === 3 && goesRound(os.map((id) => v(id, false)), v(n, false)) !== toward) return 0;
      return least;
    };
    const list: Choice[] = [];
    for (const b of nbrs) {
      if (b.order !== 1 || b.display !== 'solid') continue;
      const n = b.a1 === c ? b.a2 : b.a1;
      const an = doc.atoms.get(n)!;
      const toward = (an.depth ?? 0) >= pc[2];
      const clear = reads(n, toward);
      if (clear < 0.005) continue;
      const ring = ringsThroughBond(doc, b.id).length > 0;
      list.push({ id: b.id, n, toward, score: clear + (Math.abs((an.depth ?? 0) - pc[2]) / L) * 0.2 + (ring ? 0 : 0.1) - (centres.has(n) ? 0.2 : 0) });
    }
    choices.set(c, list.sort((p, q) => q.score - p.score));
  }
  const hydrogenToward = (c: number, h: readonly number[]): boolean | null => {
    const p = P(c), from = (q: readonly number[]) => [q[0] - p[0], q[1] - p[1], q[2] - p[2]], o = doc.neighbors(c).map((a) => from(P(a.id)));
    return o.length === 3 ? goesRound(o, from(h)) : null;
  };
  // the centres with fewest good bonds choose first, so crowded ring fusions all get one
  let unshown = 0;
  for (const c of [...centres].sort((p, q) => choices.get(p)!.length - choices.get(q)!.length)) {
    const best = choices.get(c)!.find((ch) => !taken.has(ch.id));
    if (!best) {
      // no bond left that reads right (a crowded ring fusion): draw the centre's hydrogen, wedged
      const h = hydrogen?.(c);
      if (!h) { unshown++; continue; }
      const [hx, hy, depth] = h;
      // (where it points straight at the reader, or two of the centre's bonds lie one over the other, it shows nothing)
      const p = P(c), ways = [[hx - p[0], hy - p[1]], ...doc.neighbors(c).map((a) => [a.x - p[0], a.y - p[1]])];
      if (Math.hypot(...ways[0]) < 0.1 * L || oneOverOther(ways, L)) { unshown++; continue; }
      const atom = doc.addAtom(hx, hy, 1, { depth, xyz: [hx, hy, -depth] });
      doc.addBond(c, atom.id, 1, hydrogenToward(c, h) ?? depth >= P(c)[2] ? 'wedge' : 'hashWedge');
      continue;
    }
    taken.add(best.id);
    doc.updateBond(best.id, { a1: c, a2: best.n, display: best.toward ? 'wedge' : 'hashWedge' });
  }
  const turns = axisTurns(doc, at, axes);
  if (!turns) unshown++;
  for (const [id, display] of turns ?? []) doc.updateBond(id, { display });
  return unshown;
}

/**
 * What Place on Page says when a stereocentre can't be drawn clearly from the view. `undone`: the
 * rotation was taken back; `step`: the rotation made a step of its own in the drawing's history
 * (when it moved nothing there is no 3-D Rotation to undo, so the person isn't told to undo one).
 */
export function unclearStereoMessage(undone: boolean, step: boolean, otherAxis = false): string {
  if (otherAxis) {
    const why = 'This conformer has the chiral axis (Ra or Sa) in the opposite configuration from the drawing.';
    return undone || !step ? `${why} Choose another conformer and place it again.` : `${why} Undo the 3-D Rotation, choose another conformer and place it again.`;
  }
  const what = 'A stereocenter can\'t be drawn clearly from this angle (a bond points straight at you).';
  return undone || !step ? `${what} Rotate the model slightly and place it again.` : `${what} Undo the 3-D Rotation, rotate the model slightly and place it again.`;
}

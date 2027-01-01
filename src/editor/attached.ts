// Captions tied to a structure: ID labels, captions and descriptors (formula, masses) that keep
// their place beside the structure when it moves, grows or turns. They are put back in place at
// the end of every change, inside the same undo step, as frames are. Moving one by hand keeps
// the new place (as a gap and a shift from the middle of its side), so it follows from there.

import { maxOf, minOf } from '../io/min-max';
import type { AttachSide, Attachment, Bond, Caption, Doc, Entity, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import { POINTS, rememberingMeasure, selectionBox, type Measure, type Selection } from './arrange';
import { alignPoint, focalDefault } from '../chem/focal';
import { chemText, groupedIonFragments, groupedIons, saltFragment } from '../chem/species';
import { plainMeasure } from '../chem/reaction';
import { groupsRound, visibleRepeatGroups, type RepeatGroup } from '../chem/polymer';
import { isPolymer } from '../chem/polymer-smiles';
import { labelsSayStereo } from '../chem/lookup-smiles';
import { stereoAnchor, stereoSense } from '../chem/stereo';
import { flatStandIn } from '../chem/ring-views';
import { defaultDescriptors } from '../chem/analysis-prefs';
import { flagOwners, flagsByAtom, isChiralFlag } from '../chem/chiral-flag';

/** The name of the tag that saves a caption's tie in a CDXML file. */
export const ATTACH_TAG = 'Chem Illustrator attached';
/** The tag that marks a caption whose label warning was ignored. */
export const IGNORE_TAG = 'Chem Illustrator ignore';
/** The objecttag on a text box set by hand to be read as chemistry ('yes') or as plain text ('no'). */
export const CHEM_TAG = 'Chem Illustrator chemistry';
/** Marks text under a reaction arrow as its Results line (yield, ee, dr); ChemDraw sees ordinary text below the arrow. */
export const RESULTS_TAG = 'Chem Illustrator results';

/** The usual gap between a structure and its label: 30% of a bond length (0.3, to a tenth of a point). */
export function defaultGap(doc: Doc): number {
  return Math.round(doc.style.bondLength * 0.3 * 10) / 10;
}

/** The structure a caption is tied to, as it is now (empty when it is gone). */
export function attachedAtoms(doc: Doc, a: Attachment): Set<number> {
  // (the largest piece the listed atoms are in now, as the Eraser and Delete choose it: a structure cut in two, or
  // with an atom erased from its middle, keeps its label on the larger piece; the one with the lowest atom id on a tie, as the reaction step names it)
  // (descriptors are worked out for the whole salt, its ions grouped together: the text sits by all of it and is not tied to one ion, which may
  // be the counterion, so whole salts are compared)
  const piece = (x: number) => (a.role === 'descriptors' ? saltFragment(doc, x) : doc.fragmentOf(x));
  let best: Set<number> | undefined, bestLow = Infinity;
  const seen = new Set<number>();
  for (const x of a.atoms) {
    if (!doc.atoms.has(x) || seen.has(x)) continue;
    const f = piece(x);
    for (const y of f) seen.add(y);
    const low = minOf(f);
    if (!best || f.size > best.size || (f.size === best.size && low < bestLow)) { best = f; bestLow = low; }
  }
  return best ?? new Set();
}

/** A structure's box, with its atom labels. */
export function structureBox(doc: Doc, atoms: Set<number>, m: Measure): Rect | null {
  if (!atoms.size) return null;
  return selectionBox(doc, { atoms, bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }, m);
}

type Place = Pick<Attachment, 'side' | 'gap' | 'shift' | 'align'>;
/** Above or below, the edge (or middle) of a box that lines up with the structure's. */
const across = (r: Rect, align: Attachment['align'], mid?: number) =>
  align === 'left' ? r.x1 : align === 'right' ? r.x2 : mid ?? (r.x1 + r.x2) / 2;

/**
 * Where the structure's middle is, for centering what is tied to it: its focal point (one set on
 * it, or its largest ring when that is the default in Preferences), else the middle of its box.
 */
export function structureMiddle(doc: Doc, atoms: Set<number>, box: Rect): Vec {
  const middle = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
  return alignPoint(doc, [...atoms], middle, focalDefault()) ?? middle;
}

/** The point of the caption's box that is held to the structure: the edge facing it, in the middle (or at the lined-up edge). */
function capPoint(cap: Rect, side: AttachSide, align?: Attachment['align']): Vec {
  const cx = across(cap, align), cy = (cap.y1 + cap.y2) / 2;
  return side === 'below' ? { x: cx, y: cap.y1 } : side === 'above' ? { x: cx, y: cap.y2 } : side === 'left' ? { x: cap.x2, y: cy } : { x: cap.x1, y: cy };
}

/** Where that point goes, beside the structure's box (`mid`: the structure's middle, when not its box's). */
export function anchorPoint(box: Rect, a: Place, mid?: Vec): Vec {
  const cx = across(box, a.align, mid?.x), cy = mid?.y ?? (box.y1 + box.y2) / 2;
  switch (a.side) {
    case 'below': return { x: cx + a.shift, y: box.y2 + a.gap };
    case 'above': return { x: cx + a.shift, y: box.y1 - a.gap };
    case 'left': return { x: box.x1 - a.gap, y: cy + a.shift };
    case 'right': return { x: box.x2 + a.gap, y: cy + a.shift };
  }
}

/** How far to move a caption (its box `cap`) so it sits in its place beside the structure's box. */
export function attachOffset(box: Rect, cap: Rect, a: Place, mid?: Vec): Vec {
  const vertical = a.side === 'below' || a.side === 'above';
  const want = anchorPoint(box, a, mid), now = capPoint(cap, a.side, vertical ? a.align : undefined);
  return { x: want.x - now.x, y: want.y - now.y };
}

/** The gap and shift of a caption where it is now (after it was moved by hand), on its side. */
export function readPlace(box: Rect, cap: Rect, side: AttachSide, align?: Attachment['align'], mid?: Vec): { gap: number; shift: number } {
  const vertical = side === 'below' || side === 'above';
  const p = capPoint(cap, side, vertical ? align : undefined);
  const cx = across(box, vertical ? align : undefined, mid?.x), cy = mid?.y ?? (box.y1 + box.y2) / 2;
  const r = (v: number) => Math.round(v * 100) / 100;
  switch (side) {
    case 'below': return { gap: r(p.y - box.y2), shift: r(p.x - cx) };
    case 'above': return { gap: r(box.y1 - p.y), shift: r(p.x - cx) };
    case 'left': return { gap: r(box.x1 - p.x), shift: r(p.y - cy) };
    case 'right': return { gap: r(p.x - box.x2), shift: r(p.y - cy) };
  }
}

/** The side a caption sits on, judged from where it is (for captions tied to a structure after the fact). */
export function sideOf(box: Rect, cap: Rect): AttachSide {
  const cx = (cap.x1 + cap.x2) / 2, cy = (cap.y1 + cap.y2) / 2;
  const bx = (box.x1 + box.x2) / 2, by = (box.y1 + box.y2) / 2;
  const w = Math.max(1, box.x2 - box.x1), h = Math.max(1, box.y2 - box.y1);
  const dx = (cx - bx) / w, dy = (cy - by) / h;
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? 'below' : 'above';
  return dx >= 0 ? 'right' : 'left';
}

/** An atom's own part of a structure's signature: what it is, without its number or position. */
function atomToken(doc: Doc, id: number): string | undefined {
  const a = doc.atoms.get(id);
  // a labelled atom is what its label says (its element number is only a guess from the first
  // letter, and is not kept in the file), so its number is left out
  return a && `${a.label ? '' : a.z}:${a.charge}:${a.isotope || ''}:${a.label ?? ''}:${a.group ?? ''}:${a.radical ?? ''}`;
}

/** A bond as seen from one of its atoms: its order, its kind, and for a dative bond which way it points. */
function bondToken(b: Bond, from: number): string {
  // a dative, hydrogen or ionic bond leaves the valences as they were, so it changes the hydrogens (and formula)
  if (b.display === 'dative') return `${b.order}d${b.a1 === from ? '>' : '<'}`;
  return b.display === 'hydrogen' ? `${b.order}h` : b.display === 'ionic' ? `${b.order}i` : `${b.order}`;
}

/** The most rounds atomRanks refines its ranks by (stereoSig takes 6). */
const RANK_ROUNDS = 24;

/**
 * Each atom of a structure told apart by what it is and where it sits: its own token refined by
 * its neighbours' and the bonds to them, round after round until no more atoms are told apart or
 * RANK_ROUNDS rounds have gone (Morgan's method, J. Chem. Doc. 1965, 5, 107), without ids or
 * positions. A neighbour outside the structure counts as '?'. So o- and m-xylene, or a dative bond turned round, differ.
 */
function atomRanks(doc: Doc, atoms: Set<number>): Map<number, string> {
  let rank = new Map<number, string>();
  for (const id of atoms) { const t = atomToken(doc, id); if (t !== undefined) rank.set(id, t); }
  const links = new Map<number, { o: string; n: number }[]>();
  for (const id of rank.keys()) {
    const out: { o: string; n: number }[] = [];
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid);
      if (b) out.push({ o: bondToken(b, id), n: b.a1 === id ? b.a2 : b.a1 });
    }
    links.set(id, out);
  }
  let classes = new Set(rank.values()).size;
  // (at most RANK_ROUNDS rounds, so atoms are told apart by what is up to that many bonds away:
  // a long chain would otherwise take one round for every two atoms, and this is worked out
  // after every change)
  for (let round = 0; round < Math.min(rank.size, RANK_ROUNDS); round++) {
    const next = new Map<number, string>();
    for (const [id, t] of rank) next.set(id, hashText(`${t}(${links.get(id)!.map((l) => `${l.o}${rank.get(l.n) ?? '?'}`).sort().join(',')})`));
    const now = new Set(next.values()).size;
    // (the first round always counts: it brings in the bonds; after that, stop once nothing new is told apart)
    if (round > 0 && now <= classes) break;
    rank = next;
    classes = now;
  }
  return rank;
}

/** The most atoms, and bonds counted from both ends, distanceSig works out for; above them only atomRanks tells structures apart. */
const DISTANCE_MAX_ATOMS = 1500;
const DISTANCE_MAX_LINKS = 8 * DISTANCE_MAX_ATOMS;

/**
 * How far apart the atoms of a structure are: for each atom, its own bonds' orders, the sum of
 * its distances in bonds to the others, how many it can't reach, and its closed walks of three to
 * six bonds (the rings of three to six it is in, roughly), taken together without ids. The ranks
 * of atomRanks can't tell apart some structures in which every atom looks alike from close by,
 * such as decalin and bicyclopentyl, a methyl or a double bond moved along a chain further than
 * RANK_ROUNDS bonds from anything else, or cages with three bonds to every atom; the distances
 * and walks can (#605). Some cages still look the same to it. It walks the structure once from
 * each atom, so its time grows with the square of the atoms: above DISTANCE_MAX_ATOMS (or a
 * structure with very many bonds to each atom) it gives
 * nothing, and it is kept for the drawing as it is (by its change counter), for the last few
 * structures asked about, so a click that changes nothing costs nothing.
 */
function distanceSig(doc: Doc, atoms: Set<number>): string {
  const ids: number[] = [];
  const tok: string[] = [];
  for (const id of atoms) { const t = atomToken(doc, id); if (t !== undefined) { ids.push(id); tok.push(t); } }
  if (ids.length > DISTANCE_MAX_ATOMS) return 'big';
  const key = `${doc.stamp}|${ids.join(',')}`;
  const kept = distanceKept.get(doc) ?? distanceKept.set(doc, new Map()).get(doc)!;
  const hit = kept.get(key);
  if (hit !== undefined) { kept.delete(key); kept.set(key, hit); return hit; }
  const n = ids.length;
  const index = new Map(ids.map((id, i) => [id, i]));
  // (the bonds as flat arrays, each atom's neighbours from start[i] to start[i + 1])
  const start = new Int32Array(n + 1);
  const to: number[] = [];
  const own: string[] = [];
  ids.forEach((id, i) => {
    start[i] = to.length;
    const orders: string[] = [];
    for (const bid of doc.adj.get(id) ?? []) {
      const bd = doc.bonds.get(bid);
      const j = bd && index.get(bd.a1 === id ? bd.a2 : bd.a1);
      if (j !== undefined) { to.push(j); orders.push(bondToken(bd!, id)); }
    }
    own.push(orders.sort().join(','));
  });
  start[n] = to.length;
  // (a hostile file with many bonds to each atom: the walks grow with the bonds too)
  if (to.length > DISTANCE_MAX_LINKS) return 'big';
  const next = Int32Array.from(to);
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);
  let cur = new Float64Array(n), nxt = new Float64Array(n);
  const each: string[] = [];
  for (let s = 0; s < n; s++) {
    dist.fill(-1);
    dist[s] = 0;
    let head = 0, tail = 0, sum = 0;
    queue[tail++] = s;
    while (head < tail) {
      const u = queue[head++];
      const du = dist[u] + 1;
      for (let k = start[u]; k < start[u + 1]; k++) {
        const v = next[k];
        if (dist[v] < 0) { dist[v] = du; sum += du; queue[tail++] = v; }
      }
    }
    // (and the closed walks of three to six bonds from it, spreading the count of walks out one
    // bond at a time over the atoms reached so far: they tell apart cages in which every atom has
    // the same sum, such as the two eight-carbon cages with three bonds to each atom)
    const walks: number[] = [];
    let active = [s];
    cur[s] = 1;
    for (let len = 1; len <= 6; len++) {
      const reached: number[] = [];
      for (const u of active) {
        const c = cur[u];
        for (let k = start[u]; k < start[u + 1]; k++) { const v = next[k]; if (!nxt[v]) reached.push(v); nxt[v] += c; }
        cur[u] = 0;
      }
      if (len >= 3) walks.push(nxt[s]);
      [cur, nxt] = [nxt, cur];
      active = reached;
    }
    for (const u of active) cur[u] = 0;
    each.push(`${tok[s]}:${own[s]}:${sum}:${n - tail}:${walks.join(':')}`);
  }
  const sig = hashText(each.sort().join('|'));
  kept.set(key, sig);
  // (the last few structures asked about, so that two captioned structures don't keep pushing each other out)
  while (kept.size > DISTANCE_KEPT) kept.delete(kept.keys().next().value!);
  return sig;
}

/** How many structures' distanceSig each drawing keeps. */
const DISTANCE_KEPT = 16;

/** The last distanceSigs worked out for each drawing, by the change counter and atoms they were for. */
const distanceKept = new WeakMap<Doc, Map<string, string>>();

/**
 * The distance signature as #605 first wrote it (distance sums, unreachable count, closed walks of
 * three and four bonds, no cap), only to tell whether a descriptor saved with it still matches.
 */
function distanceSigV1(doc: Doc, atoms: Set<number>): string {
  // (never worked out for a structure too big for distanceSig: an older file that large is
  // weighed once more instead, not walked in square time on every change)
  if (atoms.size > DISTANCE_MAX_ATOMS || [...atoms].reduce((n, id) => n + (doc.adj.get(id)?.length ?? 0), 0) > DISTANCE_MAX_LINKS) return 'none';
  const ids: number[] = [];
  const tok: string[] = [];
  for (const id of atoms) { const t = atomToken(doc, id); if (t !== undefined) { ids.push(id); tok.push(t); } }
  const key = `${doc.stamp}|${ids.join(',')}`;
  const kept = distanceKeptV1.get(doc);
  if (kept?.key === key) return kept.sig;
  const n = ids.length;
  const index = new Map(ids.map((id, i) => [id, i]));
  // (the bonds as flat arrays, each atom's neighbours from start[i] to start[i + 1])
  const start = new Int32Array(n + 1);
  const to: number[] = [];
  ids.forEach((id, i) => {
    start[i] = to.length;
    for (const bid of doc.adj.get(id) ?? []) {
      const bd = doc.bonds.get(bid);
      const j = bd && index.get(bd.a1 === id ? bd.a2 : bd.a1);
      if (j !== undefined) to.push(j);
    }
  });
  start[n] = to.length;
  const next = Int32Array.from(to);
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);
  const paths2 = new Int32Array(n);
  const each: string[] = [];
  for (let s = 0; s < n; s++) {
    dist.fill(-1);
    dist[s] = 0;
    let head = 0, tail = 0, sum = 0;
    queue[tail++] = s;
    while (head < tail) {
      const u = queue[head++];
      const du = dist[u] + 1;
      for (let k = start[u]; k < start[u + 1]; k++) {
        const v = next[k];
        if (dist[v] < 0) { dist[v] = du; sum += du; queue[tail++] = v; }
      }
    }
    // (and the closed walks of three and four bonds from it, counted from the paths of two bonds:
    // triangles and four-rings, which tell apart cages in which every atom has the same sum,
    // such as the two eight-carbon cages with three bonds to each atom)
    let w3 = 0, w4 = 0;
    const touched: number[] = [];
    for (let k = start[s]; k < start[s + 1]; k++) {
      const u = next[k];
      for (let j = start[u]; j < start[u + 1]; j++) { const v = next[j]; if (!paths2[v]) touched.push(v); paths2[v]++; }
    }
    for (let k = start[s]; k < start[s + 1]; k++) w3 += paths2[next[k]];
    for (const v of touched) { w4 += paths2[v] * paths2[v]; paths2[v] = 0; }
    each.push(`${tok[s]}:${sum}:${n - tail}:${w3}:${w4}`);
  }
  const sig = hashText(each.sort().join('|'));
  distanceKeptV1.set(doc, { key, sig });
  return sig;
}

/** The last distanceSigV1 worked out for each drawing. */
const distanceKeptV1 = new WeakMap<Doc, { key: string; sig: string }>();

/** Which distance signature a structure signature holds: none, the current one, or the first one (for files saved with it). */
type Distances = boolean | 'v1';
const distancePart = (doc: Doc, atoms: Set<number>, d: Distances) => `dist:${d === 'v1' ? distanceSigV1(doc, atoms) : distanceSig(doc, atoms)}`;

/**
 * A structure as written now (its atoms and how they are bonded), to tell when its descriptors
 * need working out again. It leaves out atom numbers and positions, so it is the same for the
 * same structure read back from a file, and is saved with the descriptors. Atoms are told apart
 * by where they sit in the structure (atomRanks) and how far apart they are (distanceSig), so
 * regioisomers (o- and m-xylene) differ, and so do decalin and bicyclopentyl.
 */
export function structureSig(doc: Doc, atoms: Set<number>, more: readonly string[] = [], withDistances: Distances = true): string {
  return sigOf(doc, atoms, atomRanks(doc, atoms), withDistances ? [...more, distancePart(doc, atoms, withDistances)] : more);
}

function sigOf(doc: Doc, atoms: Set<number>, rank: Map<number, string>, more: readonly string[]): string {
  const parts: string[] = [];
  for (const id of atoms) {
    const r = rank.get(id);
    if (r === undefined) continue;
    const orders: string[] = [];
    for (const b of doc.adj.get(id) ?? []) {
      const bd = doc.bonds.get(b);
      if (!bd) continue;
      orders.push(bondToken(bd, id));
      if (bd.a1 !== id) continue;
      // (ends in order, so a bond drawn the other way round is the same; a dative bond's token says its way)
      const v = rank.get(bd.a2) ?? '?';
      parts.push(`${bd.display === 'dative' || r < v ? `${r}~${v}` : `${v}~${r}`}~${bondToken(bd, id)}`);
    }
    parts.push(`${r}/${orders.sort().join(',')}`);
  }
  for (const x of more) parts.push(`+${x}`);
  return hashText(parts.sort().join('|'));
}

/**
 * The signature as it was worked out before atoms were told apart by where they sit (by each
 * atom's own token and the tokens at its bonds' ends only), so a descriptor saved with it is
 * still taken as current when its structure is as it was (descriptorSigNow).
 */
function legacyStructureSig(doc: Doc, atoms: Set<number>, more: readonly string[]): string {
  const tok = new Map<number, string>();
  for (const id of atoms) { const t = atomToken(doc, id); if (t !== undefined) tok.set(id, t); }
  const parts: string[] = [];
  for (const [id, t] of tok) {
    const orders: string[] = [];
    for (const b of doc.adj.get(id) ?? []) {
      const bd = doc.bonds.get(b);
      if (!bd) continue;
      const o = bd.display === 'dative' ? `${bd.order}d` : bd.display === 'hydrogen' ? `${bd.order}h` : bd.display === 'ionic' ? `${bd.order}i` : `${bd.order}`;
      orders.push(o);
      if (bd.a1 !== id) continue;
      const u = t, v = tok.get(bd.a2) ?? '?';
      parts.push(`${u < v ? u + '~' + v : v + '~' + u}~${o}`);
    }
    parts.push(`${t}/${orders.sort().join(',')}`);
  }
  for (const x of more) parts.push(`+${x}`);
  return hashText(parts.sort().join('|'));
}

/**
 * A structure exactly as it is drawn now, atom by atom and bond by bond by their ids (not where
 * they are): any change to what is bonded to what changes it, a methyl moved from C2 to C3 of a
 * pentane among them, which structureSig (each atom by its element and bond orders) can't tell
 * apart. Positions, and so the stereochemistry drawn by them, are left to stereoSig.
 */
export function drawnGraphSig(doc: Doc, atoms: Set<number>): string {
  const parts: string[] = [];
  for (const id of [...atoms].sort((a, b) => a - b)) {
    const a = doc.atoms.get(id);
    if (!a) { parts.push(`${id}:gone`); continue; }
    parts.push(`${id}:${a.z}:${a.charge}:${a.isotope || ''}:${a.label ?? ''}:${a.group ?? ''}:${a.radical ?? ''}:${a.multi ? 'multi' : ''}`);
    for (const bid of doc.adj.get(id) ?? []) {
      const b = doc.bonds.get(bid);
      if (b) parts.push(`${id}-${bid}:${b.a1}:${b.a2}:${b.order}:${b.display ?? ''}`);
    }
  }
  return hashText(parts.join('|'));
}

/**
 * How many bonds away like stereocentres are told apart (stereoSig): far enough for a ring of 32
 * (a centre's opposite is 16 bonds away), not so far that a long wedged chain is slow.
 */
const FAR_CENTRES = 16;

/**
 * A structure's drawn stereochemistry, for a descriptor that shows its name ((R) or (S), (E) or
 * (Z)): structureSig leaves out wedges and positions, so a centre inverted (a wedge made a hash,
 * a structure flipped) would keep the old name. Atoms are told apart by their element, label,
 * charge and bonds refined by their neighbours' (Morgan's method, J. Chem. Doc. 1965, 5, 107),
 * without ids or positions. Each stereo bond gives its centre's neighbours in turn round it from
 * the stereo bond, with a hash read as a wedge going the other way round; each double bond gives
 * whether its first-ranked neighbours are on the same side. Moving or turning the structure
 * leaves it the same; mirroring it, or changing a wedge or a double bond's geometry, changes it.
 * `olderStereo` works it out as it was before it held a wedge's sense at a centre with like
 * neighbours and the H-dots, to check a signature saved then (descriptorSigNow).
 */
export function stereoSig(doc: Doc, atoms: Set<number>, older: boolean | 'v2' = false): string {
  // ('v2': as it was before like centres were told apart by where they sit, coordinators #936)
  const olderStereo = older === true;
  const ids = [...atoms].filter((id) => doc.atoms.has(id));
  // a ring drawn as a chair or boat shows its configuration by its shape and depths: read as the
  // chemistry engine is shown it, flat with wedges (flatStandIn), so mirroring the chair counts
  const stand = flatStandIn(doc, new Set(ids));
  const at = (id: number): { x: number; y: number } => stand?.moves.get(id) ?? doc.atoms.get(id)!;
  const shown = (b: Bond): Bond => { const n = stand?.bonds.get(b.id); return n ? { ...b, ...n } : b; };
  let rank = new Map<number, string>();
  for (const id of ids) {
    const a = doc.atoms.get(id)!;
    rank.set(id, `${a.label ? '' : a.z}:${a.charge}:${a.isotope || ''}:${a.label ?? ''}:${doc.degree(id)}`);
  }
  const nbrs = (id: number) => (doc.adj.get(id) ?? []).flatMap((bid) => {
    const b = doc.bonds.get(bid);
    const n = b && (b.a1 === id ? b.a2 : b.a1);
    return b && n !== undefined && atoms.has(n) && doc.atoms.has(n) ? [{ b, n }] : [];
  });
  for (let round = 0; round < 6; round++) {
    const next = new Map<number, string>();
    for (const id of ids) next.set(id, hashText(`${rank.get(id)}(${nbrs(id).map((x) => `${x.b.order}${rank.get(x.n)}`).sort().join(',')})`));
    rank = next;
  }
  const parts: string[] = [];
  // (each centre's own part, with the face its wedge or hash gives, for telling apart like centres below)
  const centres: { id: number; far: number; part: string; sense: 'up' | 'down' }[] = [];
  for (const drawn of doc.bonds.values()) {
    if (!atoms.has(drawn.a1) || !atoms.has(drawn.a2)) continue;
    const b = shown(drawn);
    const sense = stereoSense(b);
    if (sense === 'up' || sense === 'down') {
      const c = stereoAnchor(doc, b);
      const ca = c !== null && doc.atoms.has(c) ? { id: c, ...at(c) } : undefined;
      if (!ca) continue;
      const far = c === b.a1 ? b.a2 : b.a1;
      const round = nbrs(ca.id).map((x) => ({ n: x.n, ang: Math.atan2(at(x.n).y - ca.y, at(x.n).x - ca.x) }));
      const from = round.find((x) => x.n === far)?.ang ?? 0;
      // anticlockwise on the page (y grows downward) from the stereo bond
      const turn = (v: number) => ((from - v) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const order = round.filter((x) => x.n !== far).sort((p, q) => turn(p.ang) - turn(q.ang)).map((x) => rank.get(x.n));
      if (sense === 'down') order.reverse();
      // (with like neighbours round it, as C2 and C6 of a 1,4-disubstituted cyclohexane, the order
      // reads the same either way round, so the wedge's own sense says which face it is on)
      const even = !olderStereo && order.every((r, i) => r === order[order.length - 1 - i]);
      const part = `s:${rank.get(ca.id)}:${rank.get(far)}:${order.join(',')}${even ? `:${sense}` : ''}`;
      parts.push(part);
      centres.push({ id: ca.id, far, part, sense });
    } else if (b.order === 2 && b.display !== 'wavy') {
      // (a crossed double bond, drawn wavy, has no geometry to keep)
      const p = { id: b.a1, ...at(b.a1) }, q = { id: b.a2, ...at(b.a2) };
      const best = (end: number, other: number) => nbrs(end).filter((x) => x.n !== other).sort((x, y) => (rank.get(x.n)! < rank.get(y.n)! ? -1 : 1))[0];
      const u = best(p.id, q.id), v = best(q.id, p.id);
      if (!u || !v) continue;
      const side = (o: { x: number; y: number }) => Math.sign((q.x - p.x) * (o.y - p.y) - (q.y - p.y) * (o.x - p.x));
      const same = side(at(u.n)) * side(at(v.n));
      const ends = [rank.get(p.id)!, rank.get(q.id)!].sort().join('=');
      parts.push(`d:${ends}:${same > 0 ? 'cis' : same < 0 ? 'trans' : '-'}`);
    }
  }
  // an H drawn as a dot or a dash on a ring-fusion atom (cis or trans decalin): which, with its
  // neighbours in turn round it, so flipping the H or mirroring the atom counts
  // (only on an atom with three neighbours, as the Style panel offers it and the molfile writes it)
  for (const id of olderStereo ? [] : ids) {
    const h = doc.atoms.get(id)!.hDot;
    if (!h || nbrs(id).length !== 3) continue;
    const c = at(id);
    const round = nbrs(id).map((x) => ({ r: rank.get(x.n)!, ang: Math.atan2(at(x.n).y - c.y, at(x.n).x - c.x) })).sort((p, q) => q.ang - p.ang).map((x) => x.r);
    const turns = round.map((_, i) => [...round.slice(i), ...round.slice(0, i)].join(',')).sort();
    parts.push(`h:${rank.get(id)}:${h}:${turns[0] ?? ''}`);
  }
  // Like centres with like parts (the six of a hexachlorocyclohexane) are told apart only by where
  // they sit, so three up then three down is not alternating, and the α isomer is not its mirror
  // image. Only where like centres repeat: centres alike but for their own face, as the middle two
  // of 1,2,3,6,7,8-hexachlorocyclodecane (coordinators #936; review of PR #1083)
  if (older === false) {
    const kind = (c: typeof centres[number]) => `${rank.get(c.id)}>${rank.get(c.far)}`;
    const count = new Map<string, number>();
    for (const c of centres) count.set(kind(c), (count.get(kind(c)) ?? 0) + 1);
    // (one centre with two stereo bonds has no one wedge to measure from: left out)
    const seen = new Map<number, number>();
    for (const c of centres) seen.set(c.id, (seen.get(c.id) ?? 0) + 1);
    const like = new Map(centres.filter((c) => count.get(kind(c))! > 1 && seen.get(c.id) === 1).map((c) => [c.id, c]));
    // (each like centre's walk notes every centre with one stereo bond, like or not, by its rank)
    const marked = new Map(centres.filter((c) => seen.get(c.id) === 1).map((c) => [c.id, c]));
    const side = (p: typeof centres[number], q: number): number => {
      const o = at(p.id), f = at(p.far), t = at(q);
      const turn = Math.sign((f.x - o.x) * (t.y - o.y) - (f.y - o.y) * (t.x - o.x));
      return turn * (p.sense === 'up' ? 1 : -1);
    };
    // each centre's like centres, by how many bonds away they are, the side of its wedge the path
    // to them leaves on (turned by the wedge's sense, so the page turned over with every wedge
    // flipped reads the same) and whether their wedges give the same face: one part for the centre,
    // as the whole of it. Every distance counts, so 1,4,7,10-tetrachlorocyclododecane's centres three
    // bonds apart tell ++−− from +−+− (review of PR #1083); a breadth-first walk from each centre,
    // only until every like centre is found: through the whole structure when there are few marked
    // centres (a large ring's marks far apart, 17 bonds or more), and up to FAR_CENTRES bonds when
    // there are many, so a long wedged chain or polymer stays quick
    const reach = marked.size <= FAR_CENTRES ? ids.length : FAR_CENTRES;
    for (const p of like.values()) {
      const seenAt: string[] = [];
      // (the sides of the first bonds the shortest paths to each atom leave by)
      const via = new Map<number, Set<number>>([[p.id, new Set()]]);
      const dist = new Map<number, number>([[p.id, 0]]);
      let layer = [p.id];
      let left = marked.size - 1;
      for (let d = 1; layer.length && d <= reach && left > 0; d++) {
        const next: number[] = [];
        for (const u of layer) {
          for (const x of nbrs(u)) {
            const sides = u === p.id ? new Set([side(p, x.n)]) : via.get(u)!;
            if (!dist.has(x.n)) { dist.set(x.n, d); via.set(x.n, new Set(sides)); next.push(x.n); if (marked.has(x.n)) left--; }
            else if (dist.get(x.n) === d) for (const t of sides) via.get(x.n)!.add(t);
          }
        }
        layer = next;
      }
      for (const [q, d] of dist) {
        const lq = q !== p.id ? marked.get(q) : undefined;
        // (with the centre seen's own rank: two kinds of like centres are not one)
        if (lq) seenAt.push(`${rank.get(q)}:${[...via.get(q)!].sort().join('/')}:${d}:${p.sense === lq.sense ? 'same' : 'other'}`);
      }
      if (seenAt.length) parts.push(`n:${rank.get(p.id)}:${seenAt.sort().join(',')}`);
    }
  }
  if (older === false) parts.push('v:3');
  else if (older === 'v2') parts.push('v:2');
  return hashText(parts.sort().join('|'));
}

/**
 * What a structure is weighed with by the Analysis panel and Attach Descriptors: its atoms with
 * the counterions drawn and grouped with it, the ion text boxes grouped with it, and the repeat
 * groups (`groups`, every one in the drawing: pass them in to look them up once for many structures).
 */
export function weighInputs(doc: Doc, atoms: Set<number>, m?: Measure, groups: RepeatGroup[] = visibleRepeatGroups(doc)): { atoms: Set<number>; ions: Caption[]; groups: RepeatGroup[] } {
  const f = new Set(atoms);
  for (const g of groupedIonFragments(doc, f)) for (const x of g) f.add(x);
  return { atoms: f, ions: groupedIons(doc, f, m), groups };
}

/**
 * A structure as Structure to Name names it, so one edited while its name is worked out doesn't
 * get the old name: its atoms and bonds and its stereochemistry with the counterions drawn and
 * grouped with it (weighInputs), the text of the ion text boxes grouped with it, each atom's and/or
 * stereo group and the chiral flag of each of its structures (Rac, Rel, Abs), which the name says
 * too (rac-, rel-). Where it is isn't part of it.
 */
export function nameSig(doc: Doc, atoms: Set<number>, m?: Measure): string {
  const w = weighInputs(doc, atoms, m);
  const enh = [...w.atoms].sort((a, b) => a - b).flatMap((id) => {
    const e = doc.atoms.get(id)?.enhStereo;
    return e ? [`${id}:${e.type}${e.group ?? ''}`] : [];
  });
  const flags = [...new Set([...flagsByAtom(doc, w.atoms).values()].map((x) => `${x.frag}:${x.flag}`))].sort();
  return [drawnGraphSig(doc, w.atoms), stereoSig(doc, w.atoms), ...w.ions.map((c) => `ion:${chemText(c.runs)}`).sort(), `enh:${enh.join(',')}`, `flags:${flags.join(',')}`].join('/');
}

/** Does a descriptor caption show the structure's name (its own choice, or Settings ▸ Analysis for new ones)? */
export function showsName(a: Pick<Attachment, 'show'>): boolean {
  return (a.show ?? defaultDescriptors()).includes('name');
}

/**
 * A descriptor's signature: the structure (structureSig) and what else its formula and masses
 * depend on, so they are worked out again when that changes too: the counterions drawn and
 * grouped with it, the text of the ion text boxes grouped with it, and the label of each repeat
 * bracket round its atoms (a count changed from 3 to 4) and which atoms it holds. Ids are left
 * out, as in structureSig. `legacy` works it out the older way (legacyStructureSig); `olderStereo`
 * works the stereochemistry out as it was before it held a wedge's sense at a centre with like
 * neighbours and the H-dots (stereoSig); `withDistances` false leaves out how far apart the
 * atoms are (distanceSig), as in a signature saved before it held them, and 'v1' uses the first
 * distance signature (distanceSigV1), as in one saved between them and its walks of five and six;
 * `olderGroups` leaves out the and/or stereo groups and the chiral flags, as in a signature saved
 * before the name said rac- and rel-.
 */
export function descriptorSig(doc: Doc, atoms: Set<number>, m?: Measure, groups?: RepeatGroup[], withStereo = false, legacy = false, olderStereo: boolean | 'v2' = false, withDistances: Distances = !legacy, olderGroups = legacy || olderStereo !== false || withDistances !== true): string {
  const w = weighInputs(doc, atoms, m, groups);
  const more: string[] = [];
  const ionAtoms = [...w.atoms].filter((id) => !atoms.has(id));
  const sig = legacy ? (ids: Set<number>, x: readonly string[] = []) => legacyStructureSig(doc, ids, x) : (ids: Set<number>, x: readonly string[] = []) => structureSig(doc, ids, x, withDistances);
  if (ionAtoms.length) more.push(`ions:${sig(new Set(ionAtoms))}`);
  for (const c of w.ions) {
    // (and the brackets it is inside, as it counts in their unit: moved out of them, it no longer does)
    const b = (m ??= plainMeasure(doc)).captionBox(c), at = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    const inside = groupsRound(w.groups.filter((g) => g.inner.some((id) => w.atoms.has(id))), at).map((g) => g.text);
    more.push(`ion:${chemText(c.runs)}${inside.length ? `:in:${inside.sort().join(',')}` : ''}`);
  }
  // (which atoms a bracket holds, by where they sit, so moving a bracket to other atoms counts)
  const rank = legacy ? undefined : atomRanks(doc, atoms);
  for (const g of w.groups) {
    if (!g.inner.some((id) => w.atoms.has(id))) continue;
    if (!rank) { more.push(`repeat:${g.text}:${g.inner.length}:${g.crossing.length}`); continue; }
    const inner = g.inner.map((id) => rank.get(id) ?? '?').sort().join(',');
    const crossing = g.crossing.map((x) => {
      const b = doc.bonds.get(x.bond);
      const out = b ? (b.a1 === x.inner ? b.a2 : b.a1) : undefined;
      return `${rank.get(x.inner) ?? '?'}-${out === undefined ? '?' : rank.get(out) ?? '?'}`;
    }).sort().join(',');
    more.push(`repeat:${g.text}:${inner}:${crossing}`);
  }
  // (a polymer's has said so since its box shows its own formula: one saved before, with one unit's formula and masses, matches no older signature either)
  if (isPolymer(w.atoms, w.groups)) more.push('polymer');
  // (a name says the configuration too, so it is worked out again when a wedge or a geometry changes)
  if (withStereo) more.push(`stereo:${stereoSig(doc, atoms, olderStereo)}`);
  // (and it says rac- and rel-, so a group or a flag changed is a name worked out again: nameSig holds the same)
  if (withStereo && !olderGroups) {
    // (by where the atoms sit, as the rest of the signature is: a copy of the structure, whose atoms
    // are given new ids, is the same structure and keeps the name it was given)
    const at = rank ?? atomRanks(doc, atoms);
    const enh = [...w.atoms].flatMap((id) => {
      const e = doc.atoms.get(id)?.enhStereo;
      return e ? [`${at.get(id) ?? '?'}:${e.type}${e.group ?? 1}`] : [];
    }).sort();
    const flags = [...new Set([...flagsByAtom(doc, w.atoms).values()].map((x) => `${at.get(x.frag) ?? '?'}:${x.flag}`))].sort();
    more.push(`enh:${enh.join(',')}`, `flags:${flags.join(',')}`);
    // (and what a label of its own says, where nothing on the atoms says it: a name says rac- or
    // rel- because that label does, so editing the label is the name worked out again)
    if (!enh.length && !flags.length) {
      const said = labelsSayStereo(doc);
      const g = [...atoms].map((id) => said.get(id)).find(Boolean);
      if (g) more.push(`said:${g}`);
    }
  }
  // (and how far apart its atoms are, which the ranks can miss)
  if (withDistances) more.push(distancePart(doc, atoms, withDistances));
  if (legacy) return legacyStructureSig(doc, atoms, more);
  return sigOf(doc, atoms, rank!, more);
}

/**
 * A descriptor caption's signature now (with the stereochemistry when it shows the name), and
 * whether its text is still current. A signature saved before it held the stereochemistry, or
 * worked out the older way (legacyStructureSig), that still matches the structure is taken up as it is now, without the engine being asked again, an
 * undo step or the file marked changed: it is set in place, as it only says what the text was
 * worked out for, and goes to the file with the next save.
 */
export function descriptorSigNow(doc: Doc, a: Attachment, atoms: Set<number>, m?: Measure, groups?: RepeatGroup[]): { sig: string; current: boolean } {
  const named = showsName(a);
  const sig = descriptorSig(doc, atoms, m, groups, named);
  if (sig === a.sig) return { sig, current: true };
  // (a signature kept as no structure's, its name or lookup having failed (main.ts): no older one either)
  if (a.sig?.endsWith('?')) return { sig, current: false };
  // (every signature below is worked out the older way, without the and/or stereo groups and the chiral flags)
  const older = (withStereo: boolean, legacy = false, olderStereo: boolean | 'v2' = false, withDistances: Distances = !legacy): string =>
    descriptorSig(doc, atoms, m, groups, withStereo, legacy, olderStereo, withDistances, true);
  // (one saved before the groups and the flags were part of it, so a name saved then is not asked for again)
  if (named && a.sig !== undefined && a.sig === older(true)) { a.sig = sig; return { sig, current: true }; }
  // (one saved before it held the stereochemistry, or before atoms were told apart by where they sit)
  // (or before the distances between atoms were part of it)
  if (a.sig !== undefined && ((named && a.sig === older(false))
    || a.sig === older(named, false, false, false) || (named && a.sig === older(false, false, false, false))
    || a.sig === older(named, true) || (named && a.sig === older(false, true))
    // (or with the first distance signature, before walks of five and six bonds and bond orders)
    || a.sig === older(named, false, false, 'v1') || (named && a.sig === older(false, false, false, 'v1')))) {
    a.sig = sig;
    return { sig, current: true };
  }
  // (or one saved before a wedge at a centre with like neighbours, or an H-dot, counted, also
  // with the structure worked out the older way; one saved since is marked, stereoSig, so never
  // matches). A trade-off: a name saved then for the other isomer (cis kept after a wedge was
  // flipped) matches that older signature too, so it is taken up as current and stays until the
  // structure is next changed; the other way, every name saved before would be marked out of date at once
  // (one saved before like centres were told apart by where they sit, coordinators #936: the same
  // trade-off, for a name saved then for another isomer of a structure with like centres)
  if (named && a.sig !== undefined && a.sig === older(true, false, 'v2')) {
    a.sig = sig;
    return { sig, current: true };
  }
  if (named && a.sig !== undefined) {
    for (const legacy of [false, true]) {
      // (with or without the distances: one saved before them, or since with the older stereochemistry)
      if (a.sig === older(true, legacy, true) || (!legacy && (a.sig === older(true, false, true, false) || a.sig === older(true, false, true, 'v1')))) {
        a.sig = sig;
        return { sig, current: true };
      }
    }
  }
  // (descriptors saved before a salt's were worked out for the whole salt carry the signature of the one ion they were tied to; taken as current
  // when that ion is as it was, and set in place, as the others are, so the file is not marked changed: the maintainer. Which ion it was is not saved: each is tried)
  if (a.role === 'descriptors' && a.sig !== undefined) {
    const tried = new Set<number>();
    for (const id of a.atoms) {
      if (tried.has(id) || !doc.atoms.has(id)) continue;
      const one = doc.fragmentOf(id);
      for (const x of one) tried.add(x);
      if (one.size !== atoms.size && descriptorSigNow(doc, { ...a, atoms: [...one] }, one, m, groups).current) {
        a.sig = sig;
        return { sig, current: true };
      }
    }
  }
  return { sig, current: false };
}

/** A short hash of some text (two 32-bit FNV-1a runs), the same in every session. */
function hashText(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 13);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

const RANK: Record<Attachment['role'], number> = { label: 0, caption: 1, descriptors: 2 };

/** Which of two tied captions on one side sits nearer the structure: ID label, then caption, then descriptors (an outer ID label, last). */
function nearer(x: Caption, y: Caption): number {
  const rank = (a: Attachment) => (a.outer && a.role === 'label' ? 3 : RANK[a.role]);
  return rank(x.attach!) - rank(y.attach!) || x.id - y.id;
}

/**
 * The box a tied caption is placed against: its structure's, grown past the tied captions that
 * sit nearer the structure on the same side, so several stack up instead of overlapping.
 */
export function placeBox(doc: Doc, c: Caption, atoms: Set<number>, m: Measure): Rect | null {
  const box = structureBox(doc, atoms, m);
  if (!box || !c.attach) return box;
  const side = c.attach.side;
  const out = { ...box };
  for (const o of doc.captions.values()) {
    if (o.id === c.id || !o.attach || o.attach.side !== side || nearer(o, c) > 0) continue;
    if (!o.attach.atoms.some((a) => atoms.has(a))) continue;
    const b = m.captionBox(o);
    if (side === 'below') out.y2 = Math.max(out.y2, b.y2);
    else if (side === 'above') out.y1 = Math.min(out.y1, b.y1);
    else if (side === 'left') out.x1 = Math.min(out.x1, b.x1);
    else out.x2 = Math.max(out.x2, b.x2);
  }
  return out;
}

/** Whether an ID label stands below every other caption tied under its structure (Attachment.outer), so it is to stay there. */
function standsOuter(doc: Doc, c: Caption, a: Attachment, atoms: Set<number>, m: Measure): boolean {
  if (a.role !== 'label' || a.side !== 'below') return false;
  const y = m.captionBox(c).y1;
  const others = [...doc.captions.values()].filter((o) => o.id !== c.id && o.attach?.side === 'below' && o.attach.role !== 'label' && o.attach.atoms.some((x) => atoms.has(x)));
  return others.length > 0 && others.every((o) => m.captionBox(o).y1 < y);
}

/** The structure's middle (its own box, not grown past other captions), or undefined when that is its box's. */
function middleFor(doc: Doc, atoms: Set<number>, m: Measure): Vec | undefined {
  const box = structureBox(doc, atoms, m);
  if (!box) return undefined;
  const mid = structureMiddle(doc, atoms, box);
  return Math.abs(mid.x - (box.x1 + box.x2) / 2) < 1e-9 && Math.abs(mid.y - (box.y1 + box.y2) / 2) < 1e-9 ? undefined : mid;
}

/** Put a caption in its place beside its structure (inside an edit). */
export function placeAttached(doc: Doc, c: Caption, m: Measure): void {
  if (!c.attach) return;
  const atoms = attachedAtoms(doc, c.attach);
  const box = placeBox(doc, c, atoms, m);
  if (!box) return;
  const d = attachOffset(box, m.captionBox(c), c.attach, middleFor(doc, atoms, m));
  if (Math.abs(d.x) > 1e-6 || Math.abs(d.y) > 1e-6) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y });
}

/**
 * Puts a new text box under other text (the Analysis panel's captions for a text box read as
 * chemistry, which has no atoms to tie one to), lined up with its left edge and below any text
 * already there.
 */
export function placeUnderText(doc: Doc, c: Caption, texts: readonly Caption[], m: Measure): void {
  const boxes = texts.map((t) => m.captionBox(t));
  if (!boxes.length) return;
  const own = m.captionBox(c), gap = doc.style.bondLength * 0.3;
  const x1 = minOf(boxes.map((b) => b.x1)), w = own.x2 - own.x1, h = own.y2 - own.y1;
  let y1 = maxOf(boxes.map((b) => b.y2)) + gap;
  // (down past each text in the way, from the top: once through them is enough)
  const others = [...doc.captions.values()].filter((o) => o.id !== c.id).map((o) => m.captionBox(o)).sort((p, q) => p.y1 - q.y1);
  for (const o of others) if (o.x1 < x1 + w && o.x2 > x1 && o.y1 < y1 + h && o.y2 > y1) y1 = o.y2 + gap;
  doc.updateCaption(c.id, { x: c.x + x1 - own.x1, y: c.y + y1 - own.y1 });
}

const sameList = (a: number[], b: Set<number>) => a.length === b.size && a.every((x) => b.has(x));

/**
 * At the end of a change (`before` holds how the changed things were): captions whose structure
 * moved or changed take their places beside it again, as do the others tied to a structure when
 * one of them changed (they stack); a caption moved by hand on its own keeps its new place; captions
 * whose structure was deleted go with it.
 */
export function refitAttached(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure): void {
  const tied = [...doc.captions.values()].filter((c) => c.attach).sort(nearer);
  if (!tied.length) return;
  // structures (by an atom) with a tied caption that changed
  const touched = new Set<number>();
  for (const c of tied) if (before.has('c' + c.id)) for (const a of c.attach!.atoms) touched.add(a);
  // (and one that had a caption taken away: the rest close up where it was. One only unlinked is there still, so they stay)
  for (const [k, was] of before) {
    if (k[0] !== 'c') continue;
    const now = doc.captions.get(Number(k.slice(1)));
    if (!now || now.attach) for (const a of (was as Caption | null)?.attach?.atoms ?? []) touched.add(a);
  }
  // (an ID label dragged back up over the others stands nearest the structure again: said before they are placed in
  // their order, so they make room for it now, not at the next change)
  for (const c of tied) {
    const a = c.attach!, old = before.get('c' + c.id) as Caption | null | undefined;
    if (!a.outer || !old || (old.x === c.x && old.y === c.y) || !sameAttach(old.attach, a) || a.atoms.some((id) => before.has('a' + id))) continue;
    const atoms = attachedAtoms(doc, a);
    if (atoms.size && !standsOuter(doc, c, a, atoms, m)) { const at = { ...a }; delete at.outer; doc.updateCaption(c.id, { attach: at }); }
  }
  for (const c0 of tied.map((c) => doc.captions.get(c.id)!).sort(nearer)) {
    const c = doc.captions.get(c0.id);
    const a = c?.attach;
    if (!c || !a) continue;
    const atoms = attachedAtoms(doc, a);
    if (!atoms.size) {
      // the structure is gone: so is its label, unless the caption was what changed
      if (a.atoms.some((id) => before.has('a' + id))) doc.removeCaption(c.id);
      continue;
    }
    const structure = a.atoms.some((id) => before.has('a' + id)) || [...atoms].some((id) => before.has('a' + id));
    const old = before.get('c' + c.id) as Caption | null | undefined;
    const neighbour = [...atoms].some((id) => touched.has(id));
    if (!structure && !old && !neighbour) continue;
    // keep the list of atoms up to date (atoms added to or erased from the structure)
    let at: Attachment = a;
    if (!sameList(a.atoms, atoms)) at = { ...a, atoms: [...atoms] };
    const moved = !!old && !structure && (old.x !== c.x || old.y !== c.y) && sameAttach(old.attach, a);
    if (moved) {
      // moved by hand: it stays there, and follows the structure from there on
      // (an ID label moved below the others, or back up over them, keeps that order)
      if (standsOuter(doc, c, a, atoms, m)) at = { ...at, outer: true }; else if (at.outer) { at = { ...at }; delete at.outer; }
      const box = placeBox(doc, { ...c, attach: at }, atoms, m);
      if (!box) continue;
      at = { ...at, ...readPlace(box, m.captionBox(c), a.side, a.align, middleFor(doc, atoms, m)) };
      doc.updateCaption(c.id, { attach: at });
      continue;
    }
    // above or below its structure, its alignment is also where it lines up with the structure:
    // Center puts it back in the middle (as a label made there sits; it was left off the middle
    // when tied where it stood, or dragged), Left and Right line up its edge with the structure's
    if (old && old.justify !== c.justify && (a.side === 'below' || a.side === 'above')) {
      const align = c.justify === 'left' || c.justify === 'right' ? c.justify : undefined;
      if (at.shift !== 0 || at.align !== align) { at = { ...at, shift: 0 }; if (align) at.align = align; else delete at.align; }
    }
    if (at !== a) doc.updateCaption(c.id, { attach: at });
    placeAttached(doc, doc.captions.get(c.id)!, m);
  }
}

function sameAttach(x: Attachment | undefined, y: Attachment): boolean {
  return !!x && x.side === y.side && x.gap === y.gap && x.shift === y.shift && x.align === y.align;
}

/**
 * Tie a caption to a structure where it sits now: on the side it is on, at its present gap and
 * shift (Tie to Structure, and captions read back from a file).
 */
export function attachWhereItIs(doc: Doc, c: Caption, atoms: Set<number>, m: Measure, role: Attachment['role'], extra: Partial<Attachment> = {}): Attachment | null {
  const box = structureBox(doc, atoms, m);
  if (!box) return null;
  const cap = m.captionBox(c);
  const side = extra.side ?? sideOf(box, cap);
  // (a number typed below a yield tied to the structure stays below it; a file says itself)
  const outer: Attachment = { atoms: [...atoms], side, gap: 0, shift: 0, role, outer: true };
  if (extra.gap === undefined && standsOuter(doc, c, outer, atoms, m)) return { ...outer, ...readPlace(placeBox(doc, { ...c, attach: outer }, atoms, m)!, cap, side, extra.align, middleFor(doc, atoms, m)), ...extra };
  return { atoms: [...atoms], side, ...readPlace(box, cap, side, extra.align, middleFor(doc, atoms, m)), role, ...extra };
}

/** Each structure of the drawing with its box (labels included), worked out once for a pass that looks at them all many times. */
type StructureBoxes = { f: Set<number>; b: Rect }[];
function structureBoxes(doc: Doc, m: Measure): StructureBoxes {
  const out: StructureBoxes = [];
  for (const f of doc.fragments()) {
    const b = structureBox(doc, f, m);
    if (b) out.push({ f, b });
  }
  return out;
}

/** The structure nearest a caption (its box closest to the caption's box), for tying one after the fact. */
export function nearestStructure(doc: Doc, cap: Rect, m: Measure, maxDist = Infinity, boxes: StructureBoxes = structureBoxes(doc, m)): Set<number> | null {
  let best: Set<number> | null = null, bd = maxDist;
  for (const { f, b } of boxes) {
    const dx = Math.max(0, b.x1 - cap.x2, cap.x1 - b.x2), dy = Math.max(0, b.y1 - cap.y2, cap.y1 - b.y2);
    const d = Math.hypot(dx, dy);
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}

/**
 * An attachment as saved in a file (the structure is found again from where the caption sits).
 * Descriptors keep the signature of the structure they were worked out for, so a structure
 * changed in ChemDraw since gets them worked out again when the file is opened.
 */
export function attachTag(a: Attachment, on?: string, by?: Vec): string {
  const { atoms: _atoms, ...rest } = a;
  // `on`: an atom of the structure (its id in the file), so the tie is found again as it was
  // instead of guessed from where the caption sits (issue #573)
  // `by`: how far the text is from that atom, so text moved in ChemDraw since is told from text
  // left where it was, however far from its structure that is
  const r = (v: number) => Math.round(v * 100) / 100;
  return JSON.stringify(on ? { ...rest, on, ...(by ? { by: [r(by.x), r(by.y)] } : {}) } : rest);
}

/** How far from the atom it names a saved tie's text was, if the file says (attachTag). */
export function attachedBy(text: string | null): Vec | undefined {
  if (!text) return undefined;
  try {
    const by = (JSON.parse(text) as { by?: unknown } | null)?.by;
    return Array.isArray(by) && by.length === 2 && by.every((v) => typeof v === 'number' && Number.isFinite(v)) ? { x: by[0], y: by[1] } : undefined;
  } catch {
    return undefined;
  }
}

/** The atom (its id in the file) a saved tie names, if any. */
export function attachedNode(text: string | null): string | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as { on?: unknown };
    return typeof v.on === 'string' && v.on ? v.on : typeof v.on === 'number' ? String(v.on) : undefined;
  } catch {
    return undefined;
  }
}

const SIDES: AttachSide[] = ['below', 'above', 'left', 'right'];
const KEYS = ['formula', 'name', 'exact', 'mw', 'mz', 'ea', 'hrms'];

export function attachFromTag(text: string | null): Attachment | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as Partial<Attachment>;
    const n = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
    const role = v.role === 'label' || v.role === 'caption' || v.role === 'descriptors' ? v.role : 'caption';
    const out: Attachment = { atoms: [], side: SIDES.includes(v.side as AttachSide) ? (v.side as AttachSide) : 'below', gap: n(v.gap, 4), shift: n(v.shift, 0), role };
    // (a lab calculation is kept by its id: one this computer hasn't got is left out of the text)
    if (Array.isArray(v.show)) out.show = v.show.filter((k) => KEYS.includes(k) || (typeof k === 'string' && /^calc:[\w-]{1,20}$/.test(k)));
    if (typeof v.adduct === 'string') out.adduct = v.adduct;
    if (v.outer === true && role === 'label') out.outer = true;
    if (v.keepText === true) out.keepText = true;
    if (v.formulaFallback === true) out.formulaFallback = true;
    if (v.problem === true) out.problem = true;
    if ((v.align === 'left' || v.align === 'right') && (out.side === 'below' || out.side === 'above')) out.align = v.align;
    if (role === 'descriptors' && typeof v.sig === 'string' && v.sig) out.sig = v.sig;
    return out;
  } catch {
    return undefined;
  }
}

/** What a file says about a saved tie: the atom it names, how far from it the caption was, and the caption's box as the file has it. */
export interface AttachHint {
  atom?: number;
  by?: Vec;
  box?: Rect;
}

/** How far a box is from another (0 when they touch or overlap). */
function boxGap(a: Rect, b: Rect): number {
  return Math.hypot(Math.max(0, b.x1 - a.x2, a.x1 - b.x2), Math.max(0, b.y1 - a.y2, a.y1 - b.y2));
}

/**
 * The structure a saved caption was placed against: the one it would move least to take its saved
 * place beside (its side, gap and shift), among those within `reach` of it. Figures packed tight
 * put a label nearer the next row's structure than its own, so the nearest isn't enough.
 */
function fittingStructure(cap: Rect, a: Attachment, boxes: StructureBoxes, reach: number): Set<number> | null {
  let best: Set<number> | null = null, bd = Infinity;
  for (const { f, b } of boxes) {
    if (boxGap(b, cap) > reach) continue;
    const d = attachOffset(b, cap, a);
    const miss = Math.hypot(d.x, d.y);
    if (miss < bd) { bd = miss; best = f; }
  }
  return best;
}

/**
 * After reading a file: tie each saved attached caption to its structure. That is the structure
 * the file names, while the caption is where it was saved or still beside it (it may have been moved in
 * ChemDraw); else the structure nearest the caption's whole box, not only its anchor point, which could sit
 * nearer the next structure along and tie the label to that one (issue #573). One moved since it was
 * saved, or tied to another structure now, is tied where it is, not put back at the next change.
 */
export function fillAttachments(doc: Doc, m: Measure = POINTS, hints?: ReadonlyMap<number, AttachHint>): void {
  const L = doc.style.bondLength, reach = L * 6;
  // (each structure's box worked out once, when first needed, not again for each caption: only captions change here)
  m = rememberingMeasure(m);
  let boxes: StructureBoxes | null = null;
  const all = () => (boxes ??= structureBoxes(doc, m));
  /** How far a caption is from its saved place beside a structure. */
  const miss = (c: Caption, box: Rect, cap: Rect, atoms: Set<number>) => { const d = attachOffset(box, cap, c.attach!, middleFor(doc, atoms, m)); return Math.hypot(d.x, d.y); };
  const moved: number[] = [];
  // those of a file that doesn't say how far they were from their atom: moved when they are not in their saved place
  const unsaid = new Set<number>();
  for (const c of [...doc.captions.values()]) {
    if (!c.attach || c.attach.atoms.length) continue;
    const hint = hints?.get(c.id);
    const cap = hint?.box ?? m.captionBox(c);
    let f: Set<number> | null = null;
    let named: Set<number> | null = null;
    // (where it was saved, from the atom the file names: true or false when the file says how far that was)
    let still: boolean | undefined;
    if (hint?.atom !== undefined && doc.atoms.has(hint.atom)) {
      named = doc.fragmentOf(hint.atom);
      const at = doc.atoms.get(hint.atom)!;
      if (hint.by) still = Math.hypot(c.x - at.x - hint.by.x, c.y - at.y - hint.by.y) <= 0.1 * L;
      const b = structureBox(doc, named, m);
      // (a file that doesn't say: still in its place when about a bond from it at most, text measured here and there apart)
      if (still || (b && (boxGap(b, cap) <= reach || (still === undefined && miss(c, b, cap, named) <= L)))) f = named;
    }
    f ??= hint?.box ? fittingStructure(cap, c.attach, all(), reach) : nearestStructure(doc, cap, m, reach, all());
    // (a caption moved far from the structure the file names, with no other one near it, stays tied to the one named: a
    // tied caption can be moved anywhere here and still follows its structure)
    f ??= named;
    if (f && (still === undefined || still === false || (named && f !== named))) moved.push(c.id);
    if (still === undefined && !(named && f !== named)) unsaid.add(c.id);
    // (descriptors are tied to the whole salt, as attachedAtoms has them)
    if (f && c.attach.role === 'descriptors') f = saltFragment(doc, [...f][0]);
    // descriptors saved with a signature keep it, so they are redone if the structure no longer
    // matches it (changed in ChemDraw); older files had none, so theirs are taken to match
    if (f) doc.updateCaption(c.id, { attach: { ...c.attach, atoms: [...f], ...(c.attach.role === 'descriptors' ? { sig: c.attach.sig ?? descriptorSig(doc, f, m, undefined, showsName(c.attach)) } : {}) } });
    else doc.updateCaption(c.id, { attach: undefined });
  }
  // moved since it was saved: its side, gap and shift are read where it is now (the text nearest the structure first,
  // as the rest are placed past it)
  for (const c of moved.map((id) => doc.captions.get(id)!).sort(nearer)) {
    const atoms = attachedAtoms(doc, c.attach!), box = structureBox(doc, atoms, m), cap = m.captionBox(c);
    if (!box) continue;
    if (unsaid.has(c.id)) {
      // (half a bond of leeway: text measured here and there apart)
      const d = attachOffset(placeBox(doc, c, atoms, m) ?? box, hints?.get(c.id)?.box ?? cap, c.attach!, middleFor(doc, atoms, m));
      if (Math.hypot(d.x, d.y) <= 0.5 * L) continue;
    }
    const side = sideOf(box, cap);
    const { align: was, ...rest } = c.attach!;
    const align = side === 'below' || side === 'above' ? was : undefined;
    doc.updateCaption(c.id, { attach: { ...rest, side, ...(align ? { align } : {}) } });
    const at = doc.captions.get(c.id)!;
    doc.updateCaption(c.id, { attach: { ...at.attach!, ...readPlace(placeBox(doc, at, atoms, m) ?? box, cap, side, align, middleFor(doc, atoms, m)) } });
  }
}

/**
 * `sel` with the text tied to a structure that goes whole with it, its chiral flag, and the charge signs, lone pairs and dots stuck to it: Delete takes
 * them with their structure (refitAttached, followPins), so Copy and Cut copy them too, and Paste
 * brings them back with the structure. Text or a flag tied to a structure that keeps some of its
 * atoms stays, as Delete leaves it: also the atoms `kept`, which Delete keeps though they are
 * selected (a bond Shift+clicked out of the selection), and the ends of the bonds a copy leaves out
 * (the editor's Selection.leftOut): a ring copied open is not the compound its label names.
 */
export function withTiedText(doc: Doc, sel: Selection & { leftOut?: ReadonlySet<number> }, kept: ReadonlySet<number> = new Set()): Selection {
  if (!sel.atoms.size) return sel;
  const cut = new Set(kept);
  for (const id of sel.leftOut ?? []) { const b = doc.bonds.get(id); if (b) cut.add(b.a1).add(b.a2); }
  let out: Selection | null = null;
  // (with whatever else the selection says, the bonds a copy leaves out: the editor's Selection.leftOut)
  const taking = (): Selection => (out ??= { ...sel, captions: new Set(sel.captions), shapes: new Set(sel.shapes) });
  for (const c of doc.captions.values()) {
    if (!c.attach || sel.captions.has(c.id)) continue;
    const atoms = attachedAtoms(doc, c.attach);
    if (!atoms.size || ![...atoms].every((id) => sel.atoms.has(id) && !cut.has(id))) continue;
    taking().captions.add(c.id);
  }
  // (each structure looked at once, however many signs, lone pairs and dots are on it)
  const whole = new Map<number, boolean>();
  const goesWhole = (at: number): boolean => {
    let is = whole.get(at);
    if (is === undefined) {
      const frag = [...doc.fragmentOf(at)];
      is = frag.every((id) => sel.atoms.has(id) && !cut.has(id));
      for (const id of frag) whole.set(id, is);
    }
    return is;
  };
  for (const s of doc.shapes.values()) {
    const at = s.pin?.on === 'atom' ? s.pin.ref[0] : undefined;
    if (at === undefined || sel.shapes.has(s.id) || !sel.atoms.has(at) || !(isChiralFlag(s) || s.kind === 'symbol') || !doc.atoms.has(at)) continue;
    if (goesWhole(at)) taking().shapes.add(s.id);
  }
  for (const id of looseFlags(doc, (first) => sel.atoms.has(first) && goesWhole(first))) if (!sel.shapes.has(id)) taking().shapes.add(id);
  return out ?? sel;
}

/** The chiral flags stuck to no atom of the structures that go whole with these atoms: left behind, one would be read as the nearest other structure's. */
export function flagsGoing(doc: Doc, atoms: Iterable<number>): number[] {
  const gone = new Set(atoms);
  return gone.size ? looseFlags(doc, (first) => gone.has(first) && [...doc.fragmentOf(first)].every((id) => gone.has(id))) : [];
}

/** The chiral flags stuck to no atom that belong (flagOwners) to a structure that `goes`, asked by one of its atoms. */
export function looseFlags(doc: Doc, goes: (atom: number) => boolean): number[] {
  const loose = (s: Shape): boolean => isChiralFlag(s) && !s.pin;
  if (![...doc.shapes.values()].some(loose)) return [];
  return [...flagOwners(doc)].filter(([first, s]) => loose(s) && goes(first)).map(([, s]) => s.id);
}

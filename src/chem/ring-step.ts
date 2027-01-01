// Redrawing a ring as a chair or boat, flat, flipped or walked round so that the molecule stays the same. The new ring holds its groups at other
// angles, and a group turned in 3-D, or one with another chair in it, can then show a double bond or a stereocenter the other way round. So each way to
// lay the groups out is tried on a copy and read as the chemistry engine reads it, and of those that keep every one the clearest is drawn, the
// gentlest of them first.

import type { Doc } from '../model';
import { spaceOf } from './atom-place';
import { doubleBondSenses } from './cleanup';
import { layerByDepth } from './crossing';
import { cisTrans3d, type V3 } from './perspective';
import { stepRing, structuresCopy, type GroupLayout, type RingStep, type RingView, type ViewRing } from './ring-views';
import { configurationsKept, marksToKeep } from './shown-molecule';

/** One way to redraw the ring: how its groups are laid out, and whether double bonds that then read the other way round are tilted (tiltDoubles). */
interface Way { groups: GroupLayout; tilt: boolean }

// (the gentlest first, as the first of two as clear is drawn: as few of the groups as can be are seen from another side)
const WAYS: readonly Way[] = (['flat', 'as-drawn', ...[0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((k) => ({ about: k * Math.PI / 6 }))] as GroupLayout[])
  .flatMap((groups) => [{ groups, tilt: false }, { groups, tilt: true }]);

/**
 * Tilt each double bond that reads the other way round than it did (`was`) until its depths read it so again: the new ring and another chair at its far
 * end each put their bond to it in front or behind, and level between them it can read wrong. Everything from one of its ends on moves in depth as a
 * piece, by as little as does it: the page, and how each ring holds its group, stay. Where no tilt does it, nothing is changed.
 */
function tiltDoubles(doc: Doc, ring: ReadonlySet<number>, ids: number[], was: ReturnType<typeof doubleBondSenses>, L: number): void {
  for (const [bid, { read, ends }] of doubleBondSenses(doc, ids)) {
    const before = was.get(bid)?.read;
    if (!before || read === before) continue;
    const at = ends.map((id) => { const a = doc.atoms.get(id)!; return a.depth === undefined ? null : spaceOf(a); });
    if (at.some((p) => !p)) continue;
    for (const k of [1, 0]) {
      const near = ends[1 - k], piece = new Set([ends[k]]), todo = [ends[k]];
      // bounded: each atom is gone to once
      while (todo.length) for (const n of doc.neighbors(todo.pop()!)) if (n.id !== near && !piece.has(n.id)) { piece.add(n.id); todo.push(n.id); }
      // (the end away from the ring, and not one that comes round to the other end another way)
      if (piece.has(ends[3 - k]) || [...ring].some((id) => piece.has(id))) continue;
      let by = 0;
      for (let i = 1; i <= 80 && !by; i++) by = [i * L / 20, -i * L / 20].find((dz) => {
        const [p, q, r, t] = at.map((v, e): V3 => (e === k || e === k + 2 ? [v![0], v![1], v![2] + dz] : v!));
        return cisTrans3d(p, q, r, t) === (before > 0 ? 'c' : 't');
      }) ?? 0;
      if (by) for (const id of piece) { const a = doc.atoms.get(id)!; if (a.depth !== undefined) doc.updateAtom(id, { depth: a.depth + by, ...(a.xyz ? { xyz: [a.xyz[0], a.xyz[1], a.xyz[2] - by] as [number, number, number] } : {}) }); }
      break;
    }
  }
}

/** What a reader would be misled by, or couldn't see: double bonds the page shows the other way round than they read, and bonds seen end on. */
function unclear(doc: Doc, ids: number[], L: number): number {
  let n = 0;
  for (const { read, seen } of doubleBondSenses(doc, ids).values()) if (read && seen !== read) n += ids.length;
  for (const id of ids) for (const o of doc.neighbors(id)) {
    const a = doc.atoms.get(id)!;
    if (id < o.id && a.depth !== undefined && Math.hypot(a.x - o.x, a.y - o.y) < 0.3 * L) n++;
  }
  return n;
}

/**
 * Redraw the ring for one step, keeping the molecule (stepRing). Call inside an edit. Returns the shape it is drawn in now, or null, with nothing
 * changed, when every way to draw it would change a double bond's E or Z or a stereocenter.
 */
export function redrawRing(doc: Doc, vr: ViewRing, step: RingStep): RingView | null {
  // (the structure from its first atom in the drawing, as the engine is given it)
  const own = doc.fragmentOf(vr.ring[0]), start = [...doc.atoms.keys()].find((id) => own.has(id))!, ids = [...doc.fragmentOf(start)];
  const ring = new Set(vr.ring), L = doc.style.bondLength * (doc.atoms.get(vr.ring[0])!.s ?? 1);
  const kept = configurationsKept(doc, ids), marks = marksToKeep(doc, ids), was = doubleBondSenses(doc, ids);
  const go = (d: Doc, way: Way): RingView => {
    const view = stepRing(d, vr, step, way.groups);
    if (way.tilt) tiltDoubles(d, ring, ids, was, L);
    layerByDepth(d, [...vr.ring, ...vr.subs.map((x) => x.first)]);
    return view;
  };
  // how well a copy shows the molecule, listed as the engine is given it (0: not): and worse where its atoms listed otherwise read differently, as two
  // rings on one bond can be by which comes first
  const shows = (copy: Doc): number => {
    const first = Math.min(kept(copy), kept(copy, [...copy.fragmentOf(start)]));
    return first && [[...own], [...copy.atoms.keys()], [...ids].reverse()].every((listed) => kept(copy, listed)) ? first : first / 2;
  };
  let best: { way: Way; rank: number; looks: ReturnType<typeof marks> } | null = null;
  for (const way of WAYS) {
    const copy = structuresCopy(doc, ids);
    let looks: ReturnType<typeof marks> = [];
    copy.edit('Ring', () => { go(copy, way); looks = marks(copy); });
    const clear = shows(copy);
    if (!clear) continue;
    const rank = unclear(copy, ids, L) + (2 - clear) / 4 + (looks.length ? 0.1 : 0);
    if (!best || rank < best.rank) best = { way, rank, looks };
    if (!rank) break;
  }
  if (!best) return null;
  const view = go(doc, best.way);
  for (const [id, display] of best.looks) doc.updateBond(id, { display });
  return view;
}

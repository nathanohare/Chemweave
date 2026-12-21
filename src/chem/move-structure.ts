// Moving structures with their repeat brackets. A repeat group is the atoms its brackets enclose
// (polymer.ts repeatGroups), so a structure moved without them slides out of its brackets and becomes
// another compound: CH3-[CH2]4-CH3 reads as propane beside a pair of empty brackets. Everything that
// moves whole structures by itself (a scheme laid out, Align, a paste moved clear, a table's cells)
// moves them through structureMover, or asks repeatBracketsOf which brackets go too.

import type { Doc } from '../model';
import type { Vec } from '../geom';
import { repeatGroups } from './polymer';
import { moveItemShape } from './reaction';

/**
 * Which repeat brackets go with atoms that move: a function giving the bracket shapes of the groups
 * whose atoms all move, those bonded to them across the brackets as well. Brackets round something that
 * stays, wholly or in part, stay with it (one atom pulled along a chain leaves the brackets where they
 * are), and so do locked ones. `near`: only groups that hold one of these atoms.
 * Which atoms each pair encloses is read once, as the drawing is now: make it before anything moves,
 * since a structure on its way can pass through another's brackets.
 */
export function repeatBracketsOf(doc: Doc): (moving: ReadonlySet<number>, near?: Iterable<number>) => number[] {
  const some = [...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat);
  const groups = !some ? [] : repeatGroups(doc).filter((g) => g.inner.length).map((g) => ({
    shapes: [...new Set([g.label.id, g.other.id])],
    inner: g.inner,
    // (the atoms outside that the crossing bonds go to)
    outer: g.crossing.map((c) => { const b = doc.bonds.get(c.bond)!; return b.a1 === c.inner ? b.a2 : b.a1; }),
  }));
  return (moving, near) => {
    if (!groups.length) return [];
    const mine = near && new Set(near);
    const out = new Set<number>();
    for (const g of groups) {
      if (mine && !g.inner.some((id) => mine.has(id))) continue;
      if (!g.inner.every((id) => moving.has(id)) || !g.outer.every((id) => moving.has(id))) continue;
      for (const id of g.shapes) { const s = doc.shapes.get(id); if (s && !s.locked) out.add(id); }
    }
    return [...out];
  };
}

/**
 * Moves structures with their repeat brackets: one mover for everything a command moves, made before
 * the first move. `together`: all the atoms that move by the same distance in the command, when a group
 * can enclose more than this structure (a salt's two ions in one pair of brackets). `skip`: shapes the
 * caller moves itself. Call inside an edit.
 */
export function structureMover(doc: Doc): (atoms: Iterable<number>, d: Vec, together?: ReadonlySet<number>, skip?: ReadonlySet<number>) => void {
  const bracketsOf = repeatBracketsOf(doc);
  const moved = new Set<number>();
  return (atoms, d, together, skip) => {
    const ids = [...atoms];
    if (!ids.length) return;
    const all = together ?? new Set(ids);
    for (const id of bracketsOf(all, ids)) {
      if (moved.has(id) || skip?.has(id)) continue;
      moved.add(id);
      moveItemShape(doc, id, d, all);
    }
    doc.moveAtoms(ids, d.x, d.y);
  };
}

/** Move atoms just added and the repeat brackets drawn with them (`brackets`, as their reader gave them) by d. Call inside an edit. */
export function moveStructure(doc: Doc, atoms: Iterable<number>, brackets: Iterable<number>, d: Vec): void {
  const ids = new Set(atoms);
  for (const id of brackets) moveItemShape(doc, id, d, ids);
  doc.moveAtoms(ids, d.x, d.y);
}

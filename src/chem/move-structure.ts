// Moving structures with their repeat brackets. A repeat group is the atoms its brackets enclose
// (polymer.ts keptRepeatGroups), so a structure moved without them slides out of its brackets and becomes
// another compound: CH3-[CH2]4-CH3 reads as propane beside a pair of empty brackets. Everything that
// moves whole structures by itself (a scheme laid out, Align, a paste moved clear, a table's cells)
// moves them through structureMover, or asks repeatBracketsOf which brackets go too; everything that takes
// structures out does it through structureRemover, so no empty brackets are left to close round what comes next.

import { Doc, type Contents } from '../model';
import type { Vec } from '../geom';
import { carryFlag, flagAtom, flagOwners, isChiralFlag } from './chiral-flag';
import { marksOf } from './pins';
import { keptRepeatGroups } from './polymer';
import { hydrogensOfGroups, looseH } from './ring-views';
import { moveItemShape, type Item } from './reaction';

/** A repeat group's bracket shapes, the atoms they enclose, and all its atoms: those and the ones bonded to them across the brackets. */
export interface HeldGroup { shapes: number[]; inner: number[]; atoms: number[] }

/** The groups to go by while a drawing is being laid out, where reading them off the page would be wrong (layoutWithGroups). */
const known = new WeakMap<Doc, HeldGroup[]>();

/** Every repeat group in the drawing that encloses something. */
export function heldGroups(doc: Doc): HeldGroup[] {
  const told = known.get(doc);
  if (told) return told.filter((g) => g.shapes.every((id) => doc.shapes.has(id)) && g.atoms.every((id) => doc.atoms.has(id)));
  if (![...doc.shapes.values()].some((s) => s.kind === 'bracket' && s.repeat)) return [];
  return keptRepeatGroups(doc).filter((g) => g.inner.length).map((g) => ({
    shapes: [...new Set([g.label.id, g.other.id])],
    inner: g.inner,
    // (a hydrogen bond only touches another structure, which stays where it is without the brackets staying too)
    atoms: [...new Set([...g.inner, ...g.crossing.flatMap((c) => { const b = doc.bonds.get(c.bond)!; return b.display === 'hydrogen' ? [] : [b.a1 === c.inner ? b.a2 : b.a1]; })])],
  }));
}

/** The repeat groups of some of a drawing's structures, read as if nothing else were there. */
export function groupsAmong(doc: Doc, sel: { atoms: ReadonlySet<number>; shapes: ReadonlySet<number> }): HeldGroup[] {
  const brackets = [...sel.shapes].map((id) => doc.shapes.get(id)!).filter((s) => s?.kind === 'bracket');
  if (!brackets.some((s) => s.repeat)) return [];
  const alone = new Doc();
  alone.style = { ...doc.style };
  alone.bulk(() => {
    for (const id of sel.atoms) { const a = doc.atoms.get(id); if (a) alone.addAtom(a.x, a.y, a.z, structuredClone(a)); }
    for (const b of doc.bonds.values()) if (alone.atoms.has(b.a1) && alone.atoms.has(b.a2)) alone.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b));
    for (const s of brackets) alone.addShape(structuredClone(s));
  });
  return heldGroups(alone);
}

/**
 * Runs a layout with these as the drawing's repeat groups: a structure just put down over others (a species put
 * in a Smart Scheme, before the scheme makes room for it) has their atoms inside its brackets until it is moved.
 */
export function layoutWithGroups<T>(doc: Doc, groups: HeldGroup[], run: () => T): T {
  if (!groups.length || known.has(doc)) return run();
  known.set(doc, groups);
  try { return run(); } finally { known.delete(doc); }
}

/** Atoms that go together, or how to work them out (asked only when a repeat group is there to need them). */
type Atoms = ReadonlySet<number> | (() => ReadonlySet<number>);

/**
 * Which repeat brackets go with atoms that move (or are copied, or deleted): a function giving the
 * bracket shapes of the groups whose atoms all go, those bonded to them across the brackets as well.
 * Brackets round something that stays, wholly or in part, stay with it (one atom pulled along a chain
 * leaves the brackets where they are). Locked ones go too: locking keeps a bracket from being picked and
 * dragged by itself, and one left behind would make its structure another compound. `near`: only groups
 * that hold one of these atoms.
 * Which atoms each pair encloses is read once, as the drawing is now: make it before anything moves,
 * since a structure on its way can pass through another's brackets.
 */
export function repeatBracketsOf(doc: Doc): (moving: Atoms, near?: Iterable<number>) => number[] {
  const byAtom = new Map<number, HeldGroup[]>();
  for (const g of heldGroups(doc)) for (const id of g.inner) { const list = byAtom.get(id); if (list) list.push(g); else byAtom.set(id, [g]); }
  return (moving, near) => {
    if (!byAtom.size) return [];
    let all = typeof moving === 'function' ? undefined : moving;
    const seen = new Set<HeldGroup>(), out = new Set<number>();
    for (const id of near ?? (all ??= (moving as () => ReadonlySet<number>)())) for (const g of byAtom.get(id) ?? []) {
      if (seen.has(g)) continue;
      seen.add(g);
      const set = (all ??= (moving as () => ReadonlySet<number>)());
      // (a hydrogen bonded to nothing doesn't keep the brackets of the structure it lies on)
      if (g.atoms.every((a) => set.has(a) || looseH(doc, a)) && g.atoms.some((a) => set.has(a) && (!looseH(doc, a) || g.atoms.every((x) => looseH(doc, x))))) for (const s of g.shapes) if (doc.shapes.has(s)) out.add(s);
    }
    return [...out];
  };
}

/** The plain hydrogens drawn inside repeat groups whose every other atom, and those bonded across the brackets, are among `atoms`: a copy takes them, or its brackets would stay behind. */
export function hydrogensOfHeld(doc: Doc, atoms: ReadonlySet<number>): number[] {
  return hydrogensOfGroups(doc, atoms, heldGroups(doc).filter((g) => { const inner = new Set(g.inner); return g.atoms.every((id) => inner.has(id) || atoms.has(id)); }));
}

/**
 * Sets of atoms (structures) with those that share a pair of repeat brackets joined into one: a salt's
 * two ions in one pair are lined up, spaced out and resized as one thing, or the pair would lose one of
 * them. Only for a pair whose atoms are all in the sets. Gives, for each set, the number of the set it is joined to.
 */
export function joinedByBrackets(doc: Doc, sets: readonly Iterable<number>[]): number[] {
  const to = sets.map((_, i) => i);
  const groups = heldGroups(doc);
  if (!groups.length) return to;
  const root = (i: number): number => { while (to[i] !== i) i = to[i]; return i; };
  const setOf = new Map<number, number>();
  sets.forEach((s, i) => { for (const id of s) setOf.set(id, i); });
  for (const g of groups) {
    const at = g.atoms.map((id) => setOf.get(id));
    if (at.some((i) => i === undefined)) continue;
    // (to the first of them, which keeps its place in the order)
    const roots = at.map((i) => root(i!)), first = Math.min(...roots);
    for (const r of roots) to[r] = first;
  }
  return to.map((_, i) => root(i));
}

/** The repeat brackets among a drawing's contents (a structure kept in a diagram's settings). */
export const repeatBracketsIn = (c: Contents): Set<number> => new Set(repeatPairsIn(c).flatMap((g) => g.shapes));

/** The same by pairs, each with the region between its brackets. */
export function repeatPairsIn(c: Contents): { shapes: number[]; poly: Vec[] }[] {
  if (!c.shapes.some((s) => s.kind === 'bracket' && s.repeat)) return [];
  const d = new Doc();
  d.restoreContents(structuredClone(c));
  return keptRepeatGroups(d).filter((g) => g.inner.length).map((g) => ({ shapes: [...new Set([g.label.id, g.other.id])], poly: g.poly }));
}

/**
 * Moves structures with their repeat brackets: one mover for everything a command moves, made before
 * the first move. `together`: all the atoms that move by the same distance in the command, when a group
 * can enclose more than this structure (a salt's two ions in one pair of brackets), or a function giving
 * them, asked only for a structure in a repeat group. `skip`: shapes the caller moves itself. Call inside an edit.
 */
export function structureMover(doc: Doc): (atoms: Iterable<number>, d: Vec, together?: Atoms, skip?: ReadonlySet<number>) => void {
  const bracketsOf = repeatBracketsOf(doc);
  const moved = new Set<number>();
  // (a chiral flag stuck to no atom goes with the structure it is read as belonging to, and is stuck to it then, so it isn't read as another's at its new place)
  const flags = new Map<number, number>();
  if ([...doc.shapes.values()].some((s) => isChiralFlag(s) && !s.pin)) for (const [first, s] of flagOwners(doc)) if (!s.pin && !s.locked) flags.set(first, s.id);
  return (atoms, d, together, skip) => {
    const ids = [...atoms];
    if (!ids.length) return;
    if (flags.size) for (const a of ids) {
      const flag = flags.get(a);
      if (flag === undefined || moved.has(flag) || skip?.has(flag)) continue;
      moved.add(flag);
      const near = flagAtom(doc, doc.shapes.get(flag)!, a);
      if (near !== undefined) carryFlag(doc, flag, near, d);
    }
    for (const id of bracketsOf(together ?? new Set(ids), ids)) {
      if (moved.has(id) || skip?.has(id)) continue;
      moved.add(id);
      moveItemShape(doc, id, d);
    }
    doc.moveAtoms(ids, d.x, d.y);
  };
}

/** Move a scheme item by `d`: a structure (by `move`, with its repeat brackets), a text or a shape (`together`: see moveItemShape). */
export function moveItem(doc: Doc, it: Item, d: Vec, together: ReadonlySet<number>, move: ReturnType<typeof structureMover>): void {
  if (it.atoms.length) move(it.atoms, d, together);
  else if (it.caption !== undefined) { const c = doc.captions.get(it.caption); if (c) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y }); }
  else if (it.shape !== undefined) moveItemShape(doc, it.shape, d, together);
}

/** Move atoms just added and the repeat brackets drawn with them (`brackets`, as their reader gave them) by d. Call inside an edit. */
export function moveStructure(doc: Doc, atoms: Iterable<number>, brackets: Iterable<number>, d: Vec): void {
  for (const id of brackets) moveItemShape(doc, id, d);
  doc.moveAtoms(atoms, d.x, d.y);
}

/** Takes atoms out of the drawing. */
export type StructureRemover = (atoms: Iterable<number>) => void;

/**
 * Takes structures out with their repeat brackets, lone pairs, signs and orbitals: made before anything is removed, and before a
 * structure put in their place is there, whose atoms their brackets would enclose. Call inside an edit.
 */
export function structureRemover(doc: Doc): StructureRemover {
  const bracketsOf = repeatBracketsOf(doc);
  return (atoms) => {
    const ids = new Set(atoms);
    for (const id of new Set([...bracketsOf(ids), ...marksOf(doc, ids)])) doc.removeShape(id);
    for (const id of ids) doc.removeAtom(id);
  };
}

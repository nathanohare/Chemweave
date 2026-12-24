// Structures a table or diagram only lies over (Atom.loose). A table's cells and a diagram's items hold the structures
// whose middles are in them. One that was there before the table or diagram was moved, made or grown over it is not
// theirs: it is marked as each change finishes, and loses the mark when it is itself dragged or pasted there, or when
// nothing lies over it any more (coordinators #2301).

import type { Atom, Doc, Entity, Shape } from '../model';
import type { Vec } from '../geom';
import { maxOf, minOf } from '../io/min-max';

type Before = ReadonlyMap<string, Entity | null>;

const middle = (atoms: Iterable<{ x: number; y: number }>): Vec => {
  const all = [...atoms], xs = all.map((a) => a.x), ys = all.map((a) => a.y);
  return { x: (minOf(xs) + maxOf(xs)) / 2, y: (minOf(ys) + maxOf(ys)) / 2 };
};
const atomsOf = (doc: Doc, f: Iterable<number>): Atom[] => [...f].flatMap((id) => doc.atoms.get(id) ?? []);
const holds = (s: Shape): boolean => (s.kind === 'table' && !!s.table) || (!!s.diagram && !!s.frame);
const inBox = (s: Shape, p: Vec): boolean => p.x >= Math.min(s.x1, s.x2) && p.x <= Math.max(s.x1, s.x2) && p.y >= Math.min(s.y1, s.y2) && p.y <= Math.max(s.y1, s.y2);

/** Is this structure one that a table or diagram only lies over? */
export function isLoose(doc: Doc, f: Iterable<number>): boolean {
  for (const id of f) if (doc.atoms.get(id)?.loose) return true;
  return false;
}

/** How far a structure was moved as a whole since `before` (null when it wasn't, or is new). */
function shifted(atoms: Atom[], before: Before): Vec | null {
  let d: Vec | null = null;
  for (const a of atoms) {
    const was = before.get('a' + a.id) as Atom | null | undefined;
    if (!was) return null;
    const by = { x: a.x - was.x, y: a.y - was.y };
    if (d && Math.hypot(by.x - d.x, by.y - d.y) > 1e-3) return null;
    d ??= by;
  }
  return d && Math.hypot(d.x, d.y) > 1e-3 ? d : null;
}

/** The tables, and the diagrams with their shapes, as they were before a change (null: made by it). */
export type HoldersBefore = ReadonlyMap<number, Shape | null>;

/**
 * Before the tables and diagrams are fitted to a change: the marks of the structures it dragged or joined to
 * others brought up to date (one it uncovers is still not the table's while the table is fitted: see markLoose). Gives the tables and diagrams as they were, for markLoose. Call inside the edit.
 */
export function settleLoose(doc: Doc, before: Before): HoldersBefore {
  const holders = [...doc.shapes.values()].filter(holds), was = new Map<number, Shape | null>();
  const keep = (id: number) => {
    const s = before.has('s' + id) ? before.get('s' + id) as Shape | null : doc.shapes.get(id);
    if (s !== undefined && !was.has(id)) was.set(id, s && { ...s });
  };
  for (const s of holders) {
    keep(s.id);
    if (s.diagram) for (const id of [...s.frame!.shapes, ...((before.get('s' + s.id) as Shape | null | undefined)?.frame?.shapes ?? [])]) keep(id);
  }
  const seen = new Set<number>();
  for (const a of [...doc.atoms.values()]) {
    if (!a.loose || seen.has(a.id)) continue;
    const f = doc.fragmentOf(a.id);
    for (const id of f) seen.add(id);
    const atoms = atomsOf(doc, f), at = middle(atoms);
    const over = holders.filter((s) => inBox(s, at));
    // (joined to a structure a cell or item holds: held with it)
    const others = atoms.filter((x) => !x.loose && before.get('a' + x.id) !== null);
    const joined = others.length > 0 && holders.some((s) => inBox(s, middle(others)));
    const untouched = over.every((s) => !before.has('s' + s.id));
    // (dragged, or put down as a copy, by itself: it goes where it was put)
    const placed = untouched && (!!shifted(atoms, before) || atoms.every((x) => before.get('a' + x.id) === null));
    const loose = !joined && !placed;
    for (const x of atoms) if (!!x.loose !== loose) doc.updateAtom(x.id, { loose: loose || undefined });
  }
  return was;
}

/**
 * After the tables and diagrams are fitted to a change: the structures that stayed put and that one of them changed (or
 * made) now lies over, where it didn't before, are marked, and those nothing lies over any more lose the mark. `over` says whether a point is in a cell or item of `s`, with
 * the drawing's other shapes as `shapeOf` gives them. Call inside the edit.
 */
export function markLoose(doc: Doc, before: Before, was: HoldersBefore, over: (s: Shape, shapeOf: (id: number) => Shape | null | undefined) => (p: Vec) => boolean): void {
  const holders = [...doc.shapes.values()].filter(holds);
  const same = (s: Shape, o: Shape | null | undefined) => !!o && s.x1 === o.x1 && s.y1 === o.y1 && s.x2 === o.x2 && s.y2 === o.y2 && s.table === o.table && s.diagram === o.diagram;
  if (holders.every((s) => same(s, was.get(s.id)))) return;
  const all = holders.map((s) => { const o = was.get(s.id); return { s, on: over(s, (id) => doc.shapes.get(id)), wasOn: o && holds(o) ? over(o, (id) => was.get(id)) : () => false }; });
  for (const f of doc.fragments()) {
    const atoms = atomsOf(doc, f);
    if (!atoms.length) continue;
    const at = middle(atoms), mine = all.filter(({ s }) => inBox(s, at));
    if (atoms.some((a) => a.loose)) {
      if (!mine.length) for (const a of atoms) if (a.loose) doc.updateAtom(a.id, { loose: undefined });
      continue;
    }
    if (!mine.length) continue;
    const stayed = atoms.every((a) => { const was = before.has('a' + a.id) ? before.get('a' + a.id) as Atom | null : a; return !!was && Math.hypot(was.x - a.x, was.y - a.y) < 1e-3; });
    if (!stayed || mine.some((h) => h.wasOn(at)) || !mine.some((h) => h.on(at))) continue;
    for (const a of atoms) doc.updateAtom(a.id, { loose: true });
  }
}

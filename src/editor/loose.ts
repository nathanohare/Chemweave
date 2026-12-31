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

type Kind = 'table' | 'diagram';
const kindOf = (s: Shape): Kind => (s.kind === 'table' ? 'table' : 'diagram');
const hasKind = (l: Atom['loose'], k: Kind): boolean => l === k || l === 'both';
/** The mark with this kind of holder added or taken away. */
function withKind(l: Atom['loose'], k: Kind, on: boolean): Atom['loose'] {
  const has = (x: Kind) => (x === k ? on : hasKind(l, x));
  return has('table') && has('diagram') ? 'both' : has('table') ? 'table' : has('diagram') ? 'diagram' : undefined;
}
const setLoose = (doc: Doc, atoms: Atom[], loose: Atom['loose']): void => { for (const a of atoms) if (a.loose !== loose) doc.updateAtom(a.id, { loose }); };

/** Is this structure one that tables (or diagrams) only lie over? */
export function isLoose(doc: Doc, f: Iterable<number>, kind: Kind): boolean {
  for (const id of f) { if (hasKind(doc.atoms.get(id)?.loose, kind)) return true; }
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

/** Whether a point is in a cell or item of `s`, with the drawing's other shapes as `shapeOf` gives them. */
export type Over = (s: Shape, shapeOf: (id: number) => Shape | null | undefined) => (p: Vec) => boolean;

/** How things were before a change: the tables, and the diagrams with their shapes (null: made by it), and the atoms it made or moved. */
export interface HeldBefore { shapes: ReadonlyMap<number, Shape | null>; moved: ReadonlySet<number> }

/**
 * Before the tables and diagrams are fitted to a change: the marks of the structures it dragged or joined to others
 * brought up to date (one it uncovers is still not the table's while the table is fitted: see markLoose). Gives how
 * things were, for markLoose. Call inside the edit.
 *
 * `sized`: the change is one that sizes, turns or flips, which moves a single atom, or a structure that
 * lies along the axis of a flip, as a drag would. `chosen`, `atoms`: the shapes and atoms selected, which tell a frame moved
 * with what it holds from a structure dragged with the frame round it.
 */
export function settleLoose(doc: Doc, before: Before, over: Over, by: { sized?: boolean; chosen?: ReadonlySet<number>; atoms?: ReadonlySet<number> } = {}): HeldBefore {
  const now = (id: number) => doc.shapes.get(id);
  const holders = [...doc.shapes.values()].filter(holds), shapes = new Map<number, Shape | null>(), moved = new Set<number>();
  const keep = (id: number) => {
    const s = before.has('s' + id) ? before.get('s' + id) as Shape | null : doc.shapes.get(id);
    if (s !== undefined && !shapes.has(id)) shapes.set(id, s && { ...s });
  };
  for (const s of holders) {
    keep(s.id);
    if (s.diagram) for (const id of [...s.frame!.shapes, ...((before.get('s' + s.id) as Shape | null | undefined)?.frame?.shapes ?? [])]) keep(id);
  }
  const framed = [...(by.chosen ?? [])].map((id) => doc.shapes.get(id)).filter((s): s is Shape => !!s?.frame && s.frame.fit && !s.diagram && !!before.get('s' + s.id));
  const seen = new Set<number>();
  for (const a of [...doc.atoms.values()]) {
    const o = before.get('a' + a.id) as Atom | null | undefined;
    if (o === null || (o && Math.hypot(o.x - a.x, o.y - a.y) > 1e-3)) moved.add(a.id);
    if (!a.loose || seen.has(a.id)) continue;
    const f = doc.fragmentOf(a.id);
    for (const id of f) seen.add(id);
    const atoms = atomsOf(doc, f), at = middle(atoms);
    // (dragged, or put down as a copy, by itself: it goes where it was put)
    // (not sized or turned with others where it is, nor carried by a frame round it, or round a part of it)
    const untouched = holders.every((s) => !inBox(s, at) || !before.has('s' + s.id)) && !(framed.some((s) => atoms.some((x) => s.frame!.atoms.includes(x.id))) && !atoms.some((x) => by.atoms?.has(x.id)));
    if (untouched && ((!by.sized && !!shifted(atoms, before)) || atoms.every((x) => before.get('a' + x.id) === null))) { setLoose(doc, atoms, undefined); continue; }
    // (joined to a structure that a cell or item holds: held with it; two loose ones joined: the marks of both)
    let loose: Atom['loose'];
    for (const k of ['table', 'diagram'] as const) {
      const others = atoms.filter((x) => !hasKind(x.loose, k) && before.get('a' + x.id) !== null);
      if (others.length === atoms.length) continue;
      const by = others.length ? middle(others) : null;
      if (!by || !holders.some((s) => kindOf(s) === k && inBox(s, by) && over(s, now)(by))) loose = withKind(loose, k, true);
    }
    setLoose(doc, atoms, loose);
  }
  return { shapes, moved };
}

/**
 * After the tables and diagrams are fitted to a change: the structures that stayed put and that one of them changed (or
 * made) now lies over, where none of its kind did before, are marked, but not those fitted into them (`held`). Those
 * nothing lies over any more lose the mark. Call inside the edit.
 */
export function markLoose(doc: Doc, was: HeldBefore, held: Record<Kind, ReadonlySet<number>>, over: Over): void {
  const holders = [...doc.shapes.values()].filter(holds), seen = new Set<number>();
  for (const a of [...doc.atoms.values()]) {
    if (!a.loose || seen.has(a.id)) continue;
    const atoms = atomsOf(doc, doc.fragmentOf(a.id)), at = middle(atoms);
    for (const x of atoms) seen.add(x.id);
    let loose = a.loose as Atom['loose'];
    for (const k of ['table', 'diagram'] as const) if (!holders.some((s) => kindOf(s) === k && inBox(s, at))) loose = withKind(loose, k, false);
    setLoose(doc, atoms, loose);
  }
  const now = (id: number) => doc.shapes.get(id), then = (id: number) => was.shapes.get(id);
  const sameBox = (s: Shape | undefined, o: Shape | null | undefined) => !!s && !!o && s.x1 === o.x1 && s.y1 === o.y1 && s.x2 === o.x2 && s.y2 === o.y2;
  const same = (s: Shape) => { const o = then(s.id); return sameBox(s, o) && s.table === o!.table && s.diagram === o!.diagram && (!s.diagram || s.frame!.shapes.every((id) => sameBox(now(id), then(id)))); };
  if (holders.every(same)) return;
  const all = holders.map((s) => { const o = then(s.id); return { s, kind: kindOf(s), on: over(s, now), wasOn: o && holds(o) ? over(o, then) : () => false }; });
  for (const f of doc.fragments()) {
    const atoms = atomsOf(doc, f);
    if (!atoms.length || atoms.some((a) => was.moved.has(a.id))) continue;
    const at = middle(atoms);
    let loose = atoms[0].loose;
    for (const k of ['table', 'diagram'] as const) {
      const mine = all.filter((h) => h.kind === k);
      if (atoms.some((a) => held[k].has(a.id)) || mine.some((h) => h.wasOn(at)) || !mine.some((h) => h.on(at))) continue;
      loose = withKind(loose, k, true);
    }
    setLoose(doc, atoms, loose);
  }
}

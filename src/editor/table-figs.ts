// Structures in the cells of a table in a drawing. A structure dropped so its middle is in a
// cell belongs to that cell: the cell keeps room for it at its top (its text goes underneath),
// the column widens to fit it, and it is centred there. It moves with the table, and dragging
// it out of the table takes it out of the cell. A table moved over a structure that stays put
// doesn't take it in: the structure is marked (loose.ts). Otherwise worked out from where things are as each change
// finishes, so nothing but the room kept needs saving.

import type { Doc, Entity, Shape, TableData } from '../model';
import { add, sub, type Rect, type Vec } from '../geom';
import { cellMovedTo, forgetShifts, partAt, rowSpanOf, spanOf, type TableLayout } from '../table';
import { withAttachMarks } from '../render/atom-marks';
import { selectionBox, type Measure, type Selection } from './arrange';
import { followPins, hasPins, mapArrowPins } from '../chem/pins';
import { pinnedTo } from './compound-parts';
import { refitRingFills } from '../chem/ring-fill';
import { isLoose } from './loose';
import { repeatBracketsOf, structureMover } from '../chem/move-structure';

const atomsOnly = (atoms: Set<number>, brackets: Iterable<number> = []): Selection => ({ atoms, bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(brackets) });
const mid = (b: Rect): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });

/** The middle of a structure's atoms (what decides which cell it is in). */
function atomsMiddle(doc: Doc, f: Set<number>): Vec {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const id of f) { const a = doc.atoms.get(id); if (!a) continue; x1 = Math.min(x1, a.x); y1 = Math.min(y1, a.y); x2 = Math.max(x2, a.x); y2 = Math.max(y2, a.y); }
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

/**
 * The structures whose middles lie in a table's body cells, as `r,c` → atoms: every structure in a
 * cell, as one (a salt drawn as a cation and an anion is two; coordinators #932, from #905).
 */
function inCells(doc: Doc, t: TableData, lay: TableLayout, at: Vec, frags: Set<number>[], pick: (f: Set<number>) => boolean): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const f of frags) {
    const c = atomsMiddle(doc, f);
    const part = partAt(t, lay, { x: c.x - at.x, y: c.y - at.y });
    // (whose it is is asked last, of the few over this table: that looks at every other table)
    if (!part || typeof part === 'string' || !pick(f)) continue;
    const k = `${part.r},${part.c}`;
    const had = out.get(k);
    if (had) for (const id of f) had.add(id);
    else out.set(k, new Set(f));
  }
  return out;
}

/**
 * For a table's own structures: not one it only lies over (loose.ts), nor, where tables lie over each other, one that
 * sits in the room another's cell keeps for it.
 */
function ownOf(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): (f: Set<number>) => boolean {
  const others = [...doc.shapes.values()].filter((o) => o.id !== s.id && o.kind === 'table' && o.table);
  const toRoom = (o: Shape, c: Vec): number => {
    if (c.x < o.x1 || c.x > o.x2 || c.y < o.y1 || c.y > o.y2) return Infinity;
    const lay = layoutOf(o.table!), part = partAt(o.table!, lay, sub(c, { x: o.x1, y: o.y1 }));
    const room = part && typeof part !== 'string' && lay.figs.find((x) => x.r === part.r && x.c === part.c)?.box;
    if (!room) return Infinity;
    const d = sub(c, add(mid(room), { x: o.x1, y: o.y1 }));
    return Math.hypot(d.x, d.y);
  };
  return (f) => {
    if (isLoose(doc, f, 'table')) return false;
    if (!others.length) return true;
    const c = atomsMiddle(doc, f), near = Math.min(...others.map((o) => toRoom(o, c)));
    return near === Infinity || toRoom(s, c) <= near;
  };
}

/** The atoms of the structures lying over a table's cells, its own or not (each is saved in its cell, where ChemDraw shows it). */
export function structuresOver(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): number[] {
  return s.kind === 'table' && s.table ? [...inCells(doc, s.table, layoutOf(s.table), { x: s.x1, y: s.y1 }, doc.fragments(), () => true).values()].flatMap((f) => [...f]) : [];
}

/** Whether a point is in one of a table's cells. */
export function overCells(s: Shape, layoutOf: (t: TableData) => TableLayout): (p: Vec) => boolean {
  const lay = layoutOf(s.table!);
  return (p) => { const part = partAt(s.table!, lay, { x: p.x - s.x1, y: p.y - s.y1 }); return !!part && typeof part !== 'string'; };
}

/** The structures a table's cells hold now (to move with it). */
export function tableContents(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): number[] {
  return [...tableCells(doc, s, layoutOf).values()].flatMap((f) => [...f]);
}

/** The box a structure fills in a cell: its atoms, labels and repeat brackets, and the marks of its points of attachment. */
export function figureBox(doc: Doc, atoms: Set<number>, brackets: Iterable<number> | undefined, m: Measure): Rect | null {
  const b = selectionBox(doc, atomsOnly(atoms, brackets), m);
  return b && withAttachMarks(doc, atoms, b);
}

/** The room a cell keeps for a structure whose atoms and labels fill `b`. */
export function figureRoom(b: Rect, bondLength: number): { w: number; h: number } {
  const pad = 0.15 * bondLength;
  return { w: Math.round((b.x2 - b.x1 + 2 * pad) * 100) / 100, h: Math.round((b.y2 - b.y1 + 2 * pad) * 100) / 100 };
}

/** The structures each of a table's cells holds now, as `r,c` → atoms. */
export function tableCells(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): Map<string, Set<number>> {
  return s.kind === 'table' && s.table ? inCells(doc, s.table, layoutOf(s.table), { x: s.x1, y: s.y1 }, doc.fragments(), ownOf(doc, s, layoutOf)) : new Map();
}

/** What else lies in a table's cells: text and arrows, each with its cell, and the middles of those cells. */
export interface CellExtras { captions: Map<number, string>; arrows: Map<number, string>; mids: Map<string, Vec> }

/** The text and arrows among these whose middles lie in a table's body cells, by cell, and the middle of each such cell. */
export function cellExtras(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout, captions: Iterable<number>, arrows: Iterable<number>, m: Measure): CellExtras {
  const out: CellExtras = { captions: new Map(), arrows: new Map(), mids: new Map() };
  const t = s.table;
  if (!t) return out;
  const lay = layoutOf(t);
  const put = (into: Map<number, string>, id: number, p: Vec) => {
    const part = partAt(t, lay, { x: p.x - s.x1, y: p.y - s.y1 });
    if (!part || typeof part === 'string') return;
    const k = `${part.r},${part.c}`;
    into.set(id, k);
    out.mids.set(k, cellMiddle(s, t, lay, k));
  };
  for (const id of captions) { const c = doc.captions.get(id); if (c) put(out.captions, id, mid(m.captionBox(c))); }
  for (const id of arrows) { const r = doc.arrows.get(id); if (r) put(out.arrows, id, { x: (r.tail.x + r.head.x) / 2, y: (r.tail.y + r.head.y) / 2 }); }
  return out;
}

function cellMiddle(s: Shape, t: TableData, lay: TableLayout, k: string): Vec {
  const [r, c] = k.split(',').map(Number);
  return { x: s.x1 + (lay.xs[c] + lay.xs[c + spanOf(t, r, c)]) / 2, y: s.y1 + (lay.ys[r] + lay.ys[r + rowSpanOf(t, r, c)]) / 2 };
}

/**
 * Put structures (`cells`, as tableCells gave them) back in their cells of the table as it is now, scaled since, and the
 * text and arrows beside them (`extras`; `at` is how a point was scaled, `was` where the atoms were before) as far as
 * their cell's structures go. Call inside the edit.
 */
export function putInCells(doc: Doc, s: Shape, cells: ReadonlyMap<string, Set<number>>, extras: CellExtras, was: ReadonlyMap<number, Vec>, at: (p: Vec) => Vec, m: Measure, layoutOf: (t: TableData) => TableLayout): void {
  if (!s.table) return;
  const lay = layoutOf(s.table);
  const before = new Map<string, Entity | null>(), move = structureMover(doc);
  for (const [k, f] of cells) {
    for (const id of f) before.set('a' + id, { ...doc.atoms.get(id)! });
    move(f, sub(cellMiddle(s, s.table, lay, k), atomsMiddle(doc, f)));
  }
  if (!extras.mids.size) return;
  // (where each structure ends up in its cell, as it does when the change finishes: the text beside it goes there too)
  if (cells.size) refitTableFigures(doc, before, m, layoutOf);
  const now = doc.shapes.get(s.id)!, fin = layoutOf(now.table!);
  const shift = (k: string): Vec => {
    const id = [...(cells.get(k) ?? [])][0], a = id === undefined ? undefined : doc.atoms.get(id);
    return a ? sub(a, at(was.get(id)!)) : sub(cellMiddle(now, now.table!, fin, k), at(extras.mids.get(k)!));
  };
  for (const [id, k] of extras.captions) { const c = doc.captions.get(id)!; doc.updateCaption(id, add(c, shift(k))); }
  for (const [id, k] of extras.arrows) {
    const r = doc.arrows.get(id)!, d = shift(k), go = (p: Vec) => add(p, d);
    doc.updateArrow(id, { tail: go(r.tail), head: go(r.head), ...(r.pin ? { pin: mapArrowPins(r.pin, go) } : {}) });
  }
}

/**
 * After a change: each table's structures held in their cells (room kept, column widened,
 * centred), and room let go where a structure has left. Gives the atoms of those held. Call inside the edit.
 */
export function refitTableFigures(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure, layoutOf: (t: TableData) => TableLayout): Set<number> {
  const tables = [...doc.shapes.values()].filter((s) => s.kind === 'table' && s.table);
  const all = new Set<number>();
  if (!tables.length) return all;
  // (a table moved: another whose cells' rooms were never worked out, read from a file, has them now, so what it holds is told apart)
  const anyTable = tables.some((s) => before.has('s' + s.id));
  let atomsChanged = false;
  for (const k of before.keys()) if (k[0] === 'a') { atomsChanged = true; break; }
  const L = doc.style.bondLength;
  let frags: Set<number>[] | null = null;
  let moved = false;
  let move: ReturnType<typeof structureMover> | undefined, bracketsOf: ReturnType<typeof repeatBracketsOf> | undefined;
  for (const s of tables) {
    const was = before.get('s' + s.id) as Shape | null | undefined;
    if (!atomsChanged && !anyTable && !s.table!.rows.some((r) => r.some((c) => c.fig))) continue;
    frags ??= doc.fragments();
    const t = s.table!;
    const lay = layoutOf(t);
    // a structure that moved is placed by where it is now; one that stayed put, by where the table was
    const oldT = was && was.kind === 'table' && was.table ? was.table : t;
    const oldAt = was && was.kind === 'table' ? { x: was.x1, y: was.y1 } : { x: s.x1, y: s.y1 };
    const movedNow = (f: Set<number>) => [...f].some((id) => before.has('a' + id));
    const own = ownOf(doc, s, layoutOf);
    // (a row or column put in or taken out renumbers the cells: a structure that stayed put goes with its cell, not
    // with the row and column number; one in a cell taken out goes with it, in the same undo step)
    const kept = new Map<string, Set<number>>();
    const gone: Set<number>[] = [];
    for (const [k, f] of inCells(doc, oldT, layoutOf(oldT), oldAt, was === null ? [] : frags, (f) => !movedNow(f) && own(f))) {
      const [r0, c0] = k.split(',').map(Number);
      const to = cellMovedTo(oldT, t, r0, c0);
      if (!to) { gone.push(f); continue; }
      // (two cells joined, each with a structure: the joined cell holds both)
      const at = `${to.r},${to.c}`, had = kept.get(at);
      if (had) for (const id of f) had.add(id);
      else kept.set(at, f);
    }
    // (with their repeat brackets, one pair round structures of two cells too)
    // (and what is stuck to atoms that go, as Delete takes it: lone pairs, dots, signs, orbitals, flags and arrows)
    const going = new Set(gone.flatMap((f) => [...f])), stuck = pinnedTo(doc, going);
    for (const id of stuck.arrows) {
      if (!before.has('r' + id)) (before as Map<string, Entity | null>).set('r' + id, { ...doc.arrows.get(id)! });
      doc.removeArrow(id);
    }
    for (const id of going.size ? new Set([...repeatBracketsOf(doc)(going), ...stuck.shapes]) : []) {
      const b = doc.shapes.get(id);
      if (!b) continue;
      if (!before.has('s' + id)) (before as Map<string, Entity | null>).set('s' + id, { ...b });
      doc.removeShape(id);
    }
    for (const f of gone) {
      for (const id of f) {
        const a = doc.atoms.get(id);
        if (!a) continue;
        if (!before.has('a' + id)) (before as Map<string, Entity | null>).set('a' + id, { ...a });
        doc.removeAtom(id);
      }
      moved = true;
    }
    if (gone.length) frags = doc.fragments();
    // (a structure moved into a cell that holds one already joins it: a counter-ion added later)
    const held = new Map(kept);
    for (const [k, f] of inCells(doc, t, lay, { x: s.x1, y: s.y1 }, frags, (f) => movedNow(f) && own(f))) {
      const had = held.get(k);
      if (had) for (const id of f) had.add(id);
      else held.set(k, f);
    }
    for (const f of held.values()) for (const id of f) all.add(id);
    // the room each cell needs now (with the structure's repeat brackets, which stand out past its atoms)
    if (held.size) bracketsOf ??= repeatBracketsOf(doc);
    const brackets = new Map([...held].map(([k, f]) => [k, bracketsOf!(f)]));
    let next: TableData = t;
    const rows = t.rows.map((row, r) => row.map((cell, c) => {
      const f = held.get(`${r},${c}`);
      const b = f && figureBox(doc, f, brackets.get(`${r},${c}`), m);
      const fig = b ? figureRoom(b, L) : undefined;
      if (!fig && !cell.fig) return cell;
      if (fig && cell.fig && Math.abs(fig.w - cell.fig.w) < 0.5 && Math.abs(fig.h - cell.fig.h) < 0.5) return cell;
      const { fig: _, ...rest } = cell;
      return fig ? { ...rest, fig } : rest;
    }));
    if (rows.some((row, r) => row.some((cell, c) => cell !== t.rows[r][c]))) next = { ...t, rows };
    // columns widen to fit their structures
    const cols = [...next.cols];
    next.rows.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell.fig) return;
      const span = spanOf(next, r, c);
      const have = cols.slice(c, c + span).reduce((x, y) => x + y, 0);
      const want = cell.fig.w + 2 * lay.padX;
      if (want > have + 0.01) cols[c + span - 1] += want - have;
    }));
    if (cols.some((w, i) => w !== next.cols[i])) next = { ...next, cols };
    const fin = layoutOf(next);
    if (next !== t) doc.updateShape(s.id, { table: next, x2: s.x1 + fin.width, y2: s.y1 + fin.height });
    // each structure centred in its room
    for (const fig of fin.figs) {
      const f = held.get(`${fig.r},${fig.c}`);
      const b = f && figureBox(doc, f, brackets.get(`${fig.r},${fig.c}`), m);
      if (!f || !b) continue;
      const want = { x: s.x1 + (fig.box.x1 + fig.box.x2) / 2, y: s.y1 + (fig.box.y1 + fig.box.y2) / 2 };
      const now = mid(b);
      const dx = want.x - now.x, dy = want.y - now.y;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
      for (const id of f) {
        const a = doc.atoms.get(id)!;
        // (what follows this refit, the labels and the frames, looks for the atoms that changed in `before`, which Doc.commit
        // hands each refit as a copy of the edit's own record (the edit's own keeps these atoms too, as updateAtom notes them
        // there): the atoms moved here are added to the copy, as they were before, so those later refits see them)
        if (!before.has('a' + id)) (before as Map<string, Entity | null>).set('a' + id, { ...a });
      }
      // (with its repeat brackets; found before the first structure moves)
      (move ??= structureMover(doc))(f, { x: dx, y: dy });
      moved = true;
    }
  }
  // (how each table was renumbered has been followed now: a later change keeping the same table must not follow it again)
  for (const s of tables) forgetShifts(s.table!);
  if (moved && hasPins(doc)) followPins(doc);
  // the ring fills ran before this: they follow the atoms moved here
  if (moved) refitRingFills(doc, before);
  return all;
}

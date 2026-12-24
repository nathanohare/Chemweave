// Structures in the cells of a table in a drawing. A structure dropped so its middle is in a
// cell belongs to that cell: the cell keeps room for it at its top (its text goes underneath),
// the column widens to fit it, and it is centred there. It moves with the table, and dragging
// it out of the table takes it out of the cell. The room kept (TableCell.fig, saved with the table)
// is what says a cell holds a structure: a table moved over one that stays put doesn't take it in
// (coordinators #2301).

import type { Atom, Doc, Entity, Shape, TableData } from '../model';
import { add, sub, type Rect, type Vec } from '../geom';
import { cellMovedTo, forgetShifts, partAt, rowSpanOf, spanOf, type TableLayout } from '../table';
import { selectionBox, type Measure, type Selection } from './arrange';
import { followPins, hasPins, mapArrowPins } from '../chem/pins';
import { maxOf, minOf } from '../io/min-max';
import { refitRingFills } from '../chem/ring-fill';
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
    if (!pick(f)) continue;
    const c = atomsMiddle(doc, f);
    const part = partAt(t, lay, { x: c.x - at.x, y: c.y - at.y });
    if (!part || typeof part === 'string') continue;
    const k = `${part.r},${part.c}`;
    const had = out.get(k);
    if (had) for (const id of f) had.add(id);
    else out.set(k, new Set(f));
  }
  return out;
}

/** The structures whose middles lie over a table's cells, the cells' own or not, as `r,c` → atoms. */
export function structuresOver(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): Map<string, Set<number>> {
  return s.kind === 'table' && s.table ? inCells(doc, s.table, layoutOf(s.table), { x: s.x1, y: s.y1 }, doc.fragments(), () => true) : new Map();
}

/**
 * The structures a table's cells hold, as `r,c` → atoms: of those `pick` takes that lie over its cells, the ones in a
 * cell that keeps room for one. Where such a cell has others over it too, only those in its room are its own.
 */
function heldIn(doc: Doc, t: TableData, lay: TableLayout, at: Vec, frags: Set<number>[], pick: (f: Set<number>) => boolean): Map<string, Set<number>> {
  const over = new Map<string, Set<number>[]>();
  for (const f of frags) for (const k of inCells(doc, t, lay, at, [f], pick).keys()) over.set(k, [...(over.get(k) ?? []), f]);
  const out = new Map<string, Set<number>>();
  for (const [k, fs] of over) {
    const [r, c] = k.split(',').map(Number);
    if (!t.rows[r]?.[c]?.fig) continue;
    const room = lay.figs.find((x) => x.r === r && x.c === c)?.box;
    const inside = (f: Set<number>) => !!room && [...f].every((id) => {
      const a = doc.atoms.get(id);
      return !a || (a.x - at.x >= room.x1 - 1 && a.x - at.x <= room.x2 + 1 && a.y - at.y >= room.y1 - 1 && a.y - at.y <= room.y2 + 1);
    });
    const own = fs.length > 1 && fs.some(inside) ? fs.filter(inside) : fs;
    out.set(k, new Set(own.flatMap((f) => [...f])));
  }
  return out;
}

/** The structures a table's cells hold now (to move, copy or delete with it). */
export function tableContents(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): number[] {
  return [...tableCells(doc, s, layoutOf).values()].flatMap((f) => [...f]);
}

/** The room a cell keeps for a structure whose atoms and labels fill `b`. */
export function figureRoom(b: Rect, bondLength: number): { w: number; h: number } {
  const pad = 0.15 * bondLength;
  return { w: Math.round((b.x2 - b.x1 + 2 * pad) * 100) / 100, h: Math.round((b.y2 - b.y1 + 2 * pad) * 100) / 100 };
}

/** The structures each of a table's cells holds now, as `r,c` → atoms (not one the table only lies over). */
export function tableCells(doc: Doc, s: Shape, layoutOf: (t: TableData) => TableLayout): Map<string, Set<number>> {
  return s.kind === 'table' && s.table ? heldIn(doc, s.table, layoutOf(s.table), { x: s.x1, y: s.y1 }, doc.fragments(), () => true) : new Map();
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
 * centred), and room let go where a structure has left. Call inside the edit.
 */
export function refitTableFigures(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure, layoutOf: (t: TableData) => TableLayout): void {
  const tables = [...doc.shapes.values()].filter((s) => s.kind === 'table' && s.table);
  if (!tables.length) return;
  let atomsChanged = false;
  for (const k of before.keys()) if (k[0] === 'a') { atomsChanged = true; break; }
  const L = doc.style.bondLength;
  let frags: Set<number>[] | null = null;
  let moved = false;
  let move: ReturnType<typeof structureMover> | undefined, bracketsOf: ReturnType<typeof repeatBracketsOf> | undefined;
  for (const s of tables) {
    const was = before.get('s' + s.id) as Shape | null | undefined;
    if (!atomsChanged && !was && !s.table!.rows.some((r) => r.some((c) => c.fig))) continue;
    frags ??= doc.fragments();
    const t = s.table!;
    const lay = layoutOf(t);
    // a structure that moved is placed by where it is now; one that stayed put, by where the table was, and only if
    // its cell held it then; one that moved just as the table did is in its cell if it was in it before
    const oldT = was && was.kind === 'table' && was.table ? was.table : t;
    const oldAt = was && was.kind === 'table' ? { x: was.x1, y: was.y1 } : { x: s.x1, y: s.y1 };
    const by = { x: s.x1 - oldAt.x, y: s.y1 - oldAt.y };
    // (a new atom, or one that went another way than `d`, makes it a structure that moved)
    const wentBy = (f: Set<number>, d: Vec) => [...f].every((id) => {
      const a = doc.atoms.get(id)!, a0 = before.has('a' + id) ? before.get('a' + id) as Atom | null : a;
      return !!a0 && Math.abs(a.x - a0.x - d.x) < 1e-3 && Math.abs(a.y - a0.y - d.y) < 1e-3;
    });
    const still = (f: Set<number>) => wentBy(f, { x: 0, y: 0 });
    const along = (f: Set<number>) => !still(f) && wentBy(f, by);
    const oldLay = layoutOf(oldT);
    // (changed along with the table in another way, scaled with it, a structure it only lay over stays so)
    const looseBefore = (f: Set<number>) => {
      if (!was || (was.table === s.table && !by.x && !by.y)) return false;
      const old = [...f].map((id) => (before.has('a' + id) ? before.get('a' + id) as Atom | null : doc.atoms.get(id)!));
      if (old.some((a) => !a)) return false;
      const xs = old.map((a) => a!.x), ys = old.map((a) => a!.y);
      const part = partAt(oldT, oldLay, { x: (minOf(xs) + maxOf(xs)) / 2 - oldAt.x, y: (minOf(ys) + maxOf(ys)) / 2 - oldAt.y });
      return !!part && typeof part !== 'string' && !oldT.rows[part.r]?.[part.c]?.fig;
    };
    const movedNow = (f: Set<number>) => !still(f) && !wentBy(f, by) && !looseBefore(f);
    // (a row or column put in or taken out renumbers the cells: a structure that stayed put goes with its cell, not
    // with the row and column number; one in a cell taken out goes with it, in the same undo step)
    const kept = new Map<string, Set<number>>();
    const gone: Set<number>[] = [];
    // (a table just made holds only what was put in it)
    const stayed: [string, Set<number>][] = was === null ? [] : [...heldIn(doc, oldT, oldLay, oldAt, frags, still), ...heldIn(doc, oldT, oldLay, { x: s.x1, y: s.y1 }, frags, along)];
    for (const [k, f] of stayed) {
      const [r0, c0] = k.split(',').map(Number);
      const to = cellMovedTo(oldT, t, r0, c0);
      if (!to) { gone.push(f); continue; }
      // (two cells joined, each with a structure: the joined cell holds both)
      const at = `${to.r},${to.c}`, had = kept.get(at);
      if (had) for (const id of f) had.add(id);
      else kept.set(at, f);
    }
    // (with their repeat brackets, one pair round structures of two cells too)
    for (const id of gone.length ? repeatBracketsOf(doc)(new Set(gone.flatMap((f) => [...f]))) : []) {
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
    for (const [k, f] of inCells(doc, t, lay, { x: s.x1, y: s.y1 }, frags, movedNow)) {
      const had = held.get(k);
      if (had) for (const id of f) had.add(id);
      else held.set(k, f);
    }
    // the room each cell needs now (with the structure's repeat brackets, which stand out past its atoms)
    if (held.size) bracketsOf ??= repeatBracketsOf(doc);
    const brackets = new Map([...held].map(([k, f]) => [k, bracketsOf!(f)]));
    let next: TableData = t;
    const rows = t.rows.map((row, r) => row.map((cell, c) => {
      const f = held.get(`${r},${c}`);
      const b = f && selectionBox(doc, atomsOnly(f, brackets.get(`${r},${c}`)), m);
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
      const b = f && selectionBox(doc, atomsOnly(f, brackets.get(`${fig.r},${fig.c}`)), m);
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
}

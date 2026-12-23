// A document's words in the order they are read, those in its tables' cells with them: the text
// with each cell's own text put in after its table's character, a line break before each cell and
// after the last one, so nothing found or checked runs from one cell into another. The words of a
// table deleted with Track Changes are marked as deleted as it is. Find and Replace
// and the Editor pane work through this; a change goes back to the text or the cell it is in.

import type { ParaStyle, TableCell, TextRun } from '../model';
import * as rt from '../richtext';
import { coveringCell } from '../table';
import { storedParas } from '../text/paragraphs';
import type { DocText } from './document';
import { parseRev } from './revisions';

/** A cell of a table in the document. */
export interface CellPlace { id: number; r: number; c: number }
/** A stretch of the document's own text, or of a cell's (its places counted in that text). */
export interface TextPlace { cell?: CellPlace; start: number; end: number }

/** A stretch of the text (`cell` null) or of a cell's: from `from` in its own text, `at` in the whole. */
interface Piece { at: number; cell: CellPlace | null; from: number }

const keyOf = (c: CellPlace | null | undefined) => (c ? `${c.id}:${c.r}:${c.c}` : '');

export class FlatText {
  /** Every word, the cells' too. In a document with no tables, its own runs. */
  readonly runs: TextRun[];
  readonly text: string;
  private readonly pieces: Piece[] = [];
  private readonly own = new Map<string, Piece[]>();

  constructor(t: Pick<DocText, 'runs' | 'objects'>) {
    const out: TextRun[] = [];
    const seen = new Set<number>();
    let at = 0;
    const piece = (cell: CellPlace | null, from: number) => {
      const p = { at, cell, from }, k = keyOf(cell);
      this.pieces.push(p);
      const mine = this.own.get(k);
      if (mine) mine.push(p); else this.own.set(k, [p]);
    };
    const gap = () => { out.push({ text: '\n' }); at++; };
    const add = (runs: readonly TextRun[], cell: CellPlace | null, gone?: string) => {
      let here = 0;
      piece(cell, 0);
      for (const r of runs) {
        out.push(gone ? { ...r, rev: gone } : r);
        at += r.text.length;
        here += r.text.length;
        const o = r.obj !== undefined ? t.objects[r.obj] : undefined;
        if (o?.kind !== 'table' || seen.has(r.obj!)) continue;
        const id = r.obj!;
        seen.add(id);
        const del = gone ?? (parseRev(r.rev)?.kind === 'del' ? r.rev : undefined);
        o.table.rows.forEach((row, ri) => row.forEach((x, c) => {
          const cv = coveringCell(o.table, ri, c);
          if (cv.r !== ri || cv.c !== c) return;
          gap();
          add(x.runs, { id, r: ri, c }, del);
        }));
        gap();
        piece(cell, here);
      }
    };
    add(t.runs, null);
    this.runs = seen.size ? out : t.runs;
    this.text = rt.plainText(this.runs);
  }

  /** Whether any of it is in a table's cells. */
  get cells(): boolean { return this.own.size > 1; }

  /** Where a stretch of the whole is: in the text, or in a cell (a stretch never runs from one into another). */
  placeOf(start: number, end: number): TextPlace {
    let lo = 0, hi = this.pieces.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.pieces[mid].at <= start) lo = mid; else hi = mid - 1; }
    const p = this.pieces[lo], a = p.from + start - p.at;
    return { ...(p.cell ? { cell: p.cell } : {}), start: a, end: a + end - start };
  }

  /** Where a place in the text (no cell), or in a cell, is in the whole (the start for a cell no longer there). */
  at(cell: CellPlace | null | undefined, offset: number): number {
    const mine = this.own.get(keyOf(cell));
    if (!mine) return 0;
    let lo = 0, hi = mine.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (mine[mid].from <= offset) lo = mid; else hi = mid - 1; }
    return mine[lo].at + offset - mine[lo].from;
  }
}

const made = new WeakMap<object, FlatText>();
/** The document's words, its cells' with them (worked out once for each change to it). */
export function flatText(t: DocText): FlatText {
  let f = made.get(t);
  if (!f) made.set(t, (f = new FlatText(t)));
  return f;
}

/** A text with its paragraphs' styles: the document's own, or a cell's. */
export interface OwnText { runs: TextRun[]; paras: ParaStyle[] }

/** The document with some cells' text changed: `change` gives each cell's new text from the one it has. */
export function changeCells(t: DocText, cells: Iterable<CellPlace>, change: (text: OwnText, cell: CellPlace) => { runs: TextRun[]; paras?: ParaStyle[] }): DocText {
  const tables = new Map<number, TableCell[][]>();
  const fresh = new Set<TableCell[]>();
  for (const at of cells) {
    const o = t.objects[at.id];
    if (o?.kind !== 'table') continue;
    let rows = tables.get(at.id);
    if (!rows) tables.set(at.id, (rows = o.table.rows.slice()));
    const cell = rows[at.r]?.[at.c];
    if (!cell) continue;
    if (!fresh.has(rows[at.r])) fresh.add((rows[at.r] = rows[at.r].slice()));
    const got = change({ runs: cell.runs, paras: cell.paras ?? [] }, at);
    const paras = storedParas(got.paras ?? []);
    const next: TableCell = { ...cell, runs: rt.normalizeRuns(got.runs) };
    if (paras) next.paras = paras; else delete next.paras;
    rows[at.r][at.c] = next;
  }
  if (!tables.size) return t;
  const objects = { ...t.objects };
  for (const [id, rows] of tables) { const o = objects[id]; if (o?.kind === 'table') objects[id] = { ...o, table: { ...o.table, rows } }; }
  return { ...t, objects } as DocText;
}

/** Things at places in the whole, sorted into those in the document's text and those in each cell. */
export function byText<T>(flat: FlatText, list: readonly T[], span: (x: T) => [number, number], moved: (x: T, start: number, end: number) => T): { body: T[]; cells: { cell: CellPlace; list: T[] }[] } {
  const body: T[] = [];
  const cells = new Map<string, { cell: CellPlace; list: T[] }>();
  for (const x of list) {
    const p = flat.placeOf(...span(x)), y = moved(x, p.start, p.end);
    if (!p.cell) { body.push(y); continue; }
    const k = keyOf(p.cell), had = cells.get(k);
    if (had) had.list.push(y); else cells.set(k, { cell: p.cell, list: [y] });
  }
  return { body, cells: [...cells.values()] };
}

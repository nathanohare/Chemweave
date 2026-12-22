// A block of cells chosen by dragging across them, worked on as one: their texts joined for a
// command to change together and parted again, and the block as a table of its own, to copy.

import type { ParaStyle, TableData, TextRun } from '../model';
import * as rt from '../richtext';
import { isCovered } from '../table';
import { fitParas, paraCount } from '../text/paragraphs';
import type { OwnText } from './flat-text';
import type { CellBlock } from './table-styles';
import { pushAll } from '../io/min-max';

/** The cells of a block, row by row (none that a merged cell covers). */
export function blockCells(t: TableData, b: CellBlock): { r: number; c: number }[] {
  const out: { r: number; c: number }[] = [];
  for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) if (t.rows[r]?.[c] && !isCovered(t, r, c)) out.push({ r, c });
  return out;
}

/**
 * The texts of some cells as one, each cell's after a line break. The break looks as the text by it,
 * so what the cells' text has in common (all of it bold) is what the whole has.
 */
export function joinTexts(texts: readonly OwnText[]): OwnText {
  const runs: TextRun[] = [], paras: ParaStyle[] = [];
  let look = rt.lookOnly(rt.styleOf(texts.flatMap((x) => x.runs).find((r) => r.text) ?? { text: '' }));
  texts.forEach((x, i) => {
    if (i) runs.push({ ...look, text: '\n' });
    pushAll(runs, x.runs);
    const last = x.runs.filter((r) => r.text).at(-1);
    if (last) look = rt.lookOnly(rt.styleOf(last));
    pushAll(paras, fitParas(x.paras, paraCount(rt.plainText(x.runs))));
  });
  return { runs, paras };
}

/** The joined text parted into the cells' again (null when a line was added or taken out, so which is whose can't be told). */
export function partTexts(all: OwnText, was: readonly OwnText[]): OwnText[] | null {
  const text = rt.plainText(all.runs);
  const counts = was.map((x) => paraCount(rt.plainText(x.runs)));
  if (counts.reduce((a, b) => a + b, 0) !== paraCount(text)) return null;
  const paras = fitParas(all.paras, paraCount(text));
  let at = 0, p = 0;
  return counts.map((n) => {
    let end = at - 1;
    for (let i = 0; i < n; i++) { const nl = text.indexOf('\n', end + 1); end = nl < 0 ? text.length : nl; }
    const out = { runs: rt.sliceRuns(all.runs, at, end), paras: paras.slice(p, p + n) };
    at = end + 1;
    p += n;
    return out;
  });
}

/** A block of cells as a table of its own, with the look it has in the table (a title, notes and the table's own indent stay behind). */
export function blockTable(t: TableData, b: CellBlock): TableData {
  const { title: _t, notes: _n, edges: _e, edgesKey: _k, float: _f, indent: _i, width: _w, ...rest } = t;
  const cut = <T>(list: T[] | undefined, a: number, z: number) => list && Array.from({ length: z - a + 1 }, (_, i) => list[a + i]);
  const align = cut(t.align, b.c0, b.c1), rowH = cut(t.rowH, b.r0, b.r1)?.map((h) => h ?? null);
  return {
    ...rest,
    cols: t.cols.slice(b.c0, b.c1 + 1),
    rows: t.rows.slice(b.r0, b.r1 + 1).map((row) => row.slice(b.c0, b.c1 + 1)),
    head: Math.max(0, Math.min(t.head, b.r1 + 1) - b.r0),
    ...(align ? { align } : {}),
    ...(rowH ? { rowH } : {}),
  };
}

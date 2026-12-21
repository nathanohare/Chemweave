// How wide a document table's cells can be, measured as the layout sets their text: each cell's
// text on one line (the widest it wants) and its widest unbreakable piece (a word, the part of a
// hyphenated name up to a hyphen, a picture: the narrowest it goes without breaking a word).
// AutoFit to Contents (si/table-format.ts fitColumnWidths) shares the width out from these.

import type { TableData, TextRun } from '../model';
import * as rt from '../richtext';
import { breakPoints } from '../text/layout';
import { isCovered, spanOf } from '../table';
import { OBJECT_CHAR, fieldTexts, styleOf, type DocText } from './document';
import { DocLayouter } from './doc-layout';
import { cellMargins, resolveTable } from './table-styles';
import { docMeasure, figures } from './doc-file';
import type { CellWidthRange } from '../si/table-format';

/**
 * Each cell's widths (null for one covered by another; a cell spanning columns says how many),
 * in points with its margins. Fields (a citation, a cross-reference) count as the text they show;
 * the table style's bold or italic for its cell counts too. `cache`: ranges already measured, by
 * what decides them (a cell typed in again is measured again).
 */
export function cellWidthRanges(lay: DocLayouter, t: DocText, tb: TableData, cache?: Map<string, CellWidthRange>, fields: Map<number, string> = fieldTexts(t)): (CellWidthRange | null)[][] {
  // (fields as the text they show: the layouter measures an object it can't size as nothing)
  lay.cellCtx = { N: t.styles.Normal ?? styleOf(t, {}), inline: (id) => { const f = fields.get(id); return f !== undefined ? { text: f } : null; }, objKey: (id) => `=${fields.get(id) ?? '?'}`, t };
  const looks = resolveTable(tb, t.tableStyles).text;
  return tb.rows.map((row, r) => row.map((cell, c) => {
    if (!cell || isCovered(tb, r, c)) return null;
    const span = spanOf(tb, r, c);
    const look = looks[r]?.[c];
    const runs: TextRun[] = look ? cell.runs.map((x) => ({ ...x, bold: x.bold ?? look.bold, italic: x.italic ?? look.italic })) : cell.runs;
    const m = cellMargins(tb, r, c);
    // (a picture or drawing by its size: the object's number can name another picture the next time the SI is compiled)
    const key = cache ? JSON.stringify([runs.map((x) => (x.obj !== undefined ? { ...x, obj: fields.get(x.obj) ?? objectKey(lay, t, x.obj) } : x)), cell.paras ?? null, m.left + m.right, span]) : '';
    const kept = cache?.get(key);
    if (kept) return kept;
    const got: CellWidthRange = { ...measureCell(lay, t, runs, cell.paras, m.left + m.right), ...(span > 1 ? { span } : {}) };
    cache?.set(key, got);
    return got;
  }));
}

/** What decides how wide an object is in a cell: its kind and size (a picture's, a drawing's laid-out width). */
function objectKey(lay: DocLayouter, t: DocText, id: number): string {
  const o = t.objects[id];
  if (!o) return `#${id}`;
  if (o.kind === 'picture') return `#${id}:picture:${o.w}x${o.h}:${o.scale ?? 1}:${JSON.stringify(o.crop ?? null)}:${JSON.stringify(o.look ?? null)}`;
  // (a drawing by the width it is laid out at, as it measures in the line (its scale, frame and look in it), not by its contents: a large drawing makes a long key to build for every cell, every time)
  if (o.kind === 'drawing') return `#${id}:drawing:${lay.naturalWidth(t, [{ text: OBJECT_CHAR, obj: id }], undefined)}`;
  return `#${id}:${o.kind}`;
}

function measureCell(lay: DocLayouter, t: DocText, runs: TextRun[], paras: TableData['rows'][number][number]['paras'], margins: number): { min: number; max: number } {
  // (the text's own width: what naturalWidth adds for the standard margins taken off)
  const none = lay.naturalWidth(t, [], undefined);
  const own = (x: TextRun[], ps: typeof paras): number => lay.naturalWidth(t, x, ps) - none;
  const max = own(runs, paras) + margins;
  // the pieces a line may break between, as the layout breaks a document's lines (after spaces
  // and hyphens, either side of a picture), each paragraph of the cell on its own
  const text = rt.plainText(runs);
  // (a field, a citation or a cross-reference, is text in the line: the layout does not break either side of it)
  const shown = new Set<number>();
  let off = 0;
  for (const r of runs) {
    if (r.obj !== undefined) { const box = lay.cellCtx?.inline(r.obj); if (box && 'text' in box) for (let i = 0; i < r.text.length; i++) shown.add(off + i); }
    off += r.text.length;
  }
  let min = 0, from = 0;
  // (Chinese and Japanese break at nearly every character, all as wide as each other: one of each length and run is measured)
  const wideSeen = new Set<string>();
  let run = 0, runEnd = runs[0]?.text.length ?? 0;
  for (const line of text.split('\n')) {
    const around = new Set<number>();
    for (let i = 0; i < line.length; i++) if (line[i] === OBJECT_CHAR && !shown.has(from + i)) around.add(i);
    let at = 0;
    for (const end of breakPoints(line, around, true)) {
      const piece = line.slice(at, end).trimEnd();
      while (run + 1 < runs.length && runEnd <= from + at) runEnd += runs[++run].text.length; // bounded: run only goes up, to the last run
      const same = /^[\u3040-\u30ff\u4e00-\u9fff\uff01-\uff60]+$/.test(piece) ? `${run}:${piece.length}` : null;
      if (piece && !(same && wideSeen.has(same))) min = Math.max(min, own(rt.sliceRuns(runs, from + at, from + at + piece.length), undefined) + margins);
      if (same) wideSeen.add(same);
      at = end;
    }
    from += line.length + 1;
  }
  return { min: Math.min(min, max), max };
}

let measurer: DocLayouter | null = null;
const measured = new Map<string, CellWidthRange>();
/** How many fonts had loaded when the cells were measured: more since, and they are measured afresh. */
let fontsSeen = -1;

/** The ranges of a document's tables with the document's own measuring (what the SI compiles use: CompileHost.cellWidths); cells measured before are taken as they were. */
export function measuredCellWidths(t: DocText, tables: readonly TableData[]): (CellWidthRange | null)[][][] {
  measurer ??= new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) });
  let fonts = 0;
  try { if (typeof document !== 'undefined' && document.fonts) document.fonts.forEach((f) => { if (f.status === 'loaded') fonts++; }); } catch { /* (no font list: kept) */ }
  if (fonts !== fontsSeen || measured.size > 20000) { fontsSeen = fonts; measured.clear(); measurer.clear(); }
  const fields = fieldTexts(t);
  return tables.map((tb) => cellWidthRanges(measurer!, t, tb, measured, fields));
}

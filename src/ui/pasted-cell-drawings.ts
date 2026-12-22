// The structures in cells copied from a spreadsheet here, drawn in the cells of the table they are
// pasted as on a slide or a drawing: each sits in the room its cell keeps for it
// (editor/table-figs.ts). In a document they are figures in the cells' text (document/pasted-cells.ts).
// The clipboard itself holds their SMILES, for other programs.

import type { Doc, TableData, TextRun } from '../model';
import type { DocStyle } from '../style';
import { PAD_X, spanOf, tableFromCells, type TableLayout } from '../table';
import type { Measure as TextMeasure } from '../text/layout';
import type { Rect } from '../geom';
import type { CopiedDrawing, PastedRows } from '../io/table-clip';
import { fitPasted, typicalBondLength } from '../io/fit-drawing';
import { insertDrawing } from '../io/clipboard';
import { structureDoc } from '../sheet/structure-doc';
import { selectionBox, type Measure } from '../editor/arrange';
import { figureRoom } from '../editor/table-figs';
import { repeatBracketsOf } from '../chem/move-structure';

/** A copied structure drawn in the style `to`, with bonds `bond` long when that is given. */
export function fitted(d: CopiedDrawing, to: DocStyle, bond?: number): Doc {
  const doc = structureDoc(structuredClone(d.contents), d.style);
  fitPasted(doc, to, bond);
  return doc;
}

export const hasDrawings = (rows: PastedRows) => rows.some((r) => r.some((c) => c.drawing));

/** The words of a structure's own text (its compound number, a note under it), one line for each. */
function captionLines(d: Doc): TextRun[] {
  const caps = [...d.captions.values()].filter((c) => c.runs.some((r) => r.text.trim())).sort((a, b) => a.y - b.y || a.x - b.x);
  return caps.flatMap((c, i) => [...(i ? [{ text: '\n' }] : []), ...c.runs.map(({ size: _s, font: _f, ...r }) => r)]);
}

/**
 * Pasted cells as a slide's (or drawing's) table, with room in its cells for their structures, and
 * `place`, which draws them there once the table is at `at` (inside the same edit). A structure's own
 * text goes under it as the cell's text, since a table moves only the structures in its cells. The
 * structures are drawn smaller, down to two fifths, when the table would not fit in `area`.
 */
export function tableWithStructures(rows: PastedRows, to: DocStyle, o: {
  text: TextMeasure; measure: (d: Doc) => Measure; layoutOf: (t: TableData) => TableLayout; bond?: number; area?: Rect | null;
}): { table: TableData; place: (doc: Doc, at: { x: number; y: number }) => void } {
  if (!hasDrawings(rows)) return { table: tableFromCells(rows, o.text, to.captionSize), place: () => {} };
  const found: { r: number; c: number; d: CopiedDrawing; bond: number }[] = [];
  const plain = rows.map((row, r) => row.map((cell, c) => {
    if (!cell.drawing) return cell;
    const { drawing, ...rest } = cell;
    const d = fitted(drawing, to, o.bond);
    // (a scheme with arrows keeps its text where it is, round the arrows)
    const text = d.arrows.size ? [] : captionLines(d);
    if (!d.atoms.size) return text.length ? { ...rest, runs: text } : rest;
    found.push({ r, c, d: drawing, bond: typicalBondLength(d) ?? to.bondLength });
    return { ...rest, runs: text };
  }));
  const base = tableFromCells(plain, o.text, to.captionSize);
  const build = (k: number) => {
    const figs = found.map((f) => {
      const d = fitted(f.d, to, f.bond * k);
      if (!d.arrows.size) d.edit('Paste', () => { for (const id of [...d.captions.keys()]) d.removeCaption(id); });
      const box = selectionBox(d, { atoms: new Set(d.atoms.keys()), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(repeatBracketsOf(d)(new Set(d.atoms.keys()))) }, o.measure(d))!;
      return { ...f, drawn: d, box, room: figureRoom(box, to.bondLength) };
    });
    const cols = [...base.cols];
    const cells = base.rows.map((row) => [...row]);
    const pad = 2 * PAD_X * to.captionSize;
    for (const f of figs) {
      cells[f.r][f.c] = { ...cells[f.r][f.c], fig: f.room };
      const span = spanOf(base, f.r, f.c);
      const have = cols.slice(f.c, f.c + span).reduce((a, b) => a + b, 0);
      if (f.room.w + pad > have) cols[f.c + span - 1] += f.room.w + pad - have;
    }
    const table = { ...base, cols, rows: cells };
    return { table, figs, lay: o.layoutOf(table) };
  };
  let got = build(1);
  const fits = (l: TableLayout) => !o.area || (l.width <= o.area.x2 - o.area.x1 && l.height <= o.area.y2 - o.area.y1);
  // (no smaller when the words alone are too much for the slide: small structures would not make them fit)
  if (!fits(got.lay) && fits(o.layoutOf(base))) for (const k of [0.8, 0.6, 0.4]) { got = build(k); if (fits(got.lay)) break; }
  return {
    table: got.table,
    place: (doc, at) => {
      for (const f of got.lay.figs) {
        const g = got.figs.find((x) => x.r === f.r && x.c === f.c);
        const all = g?.drawn.bounds();
        if (!g || !all) continue;
        // (insertDrawing centers the whole drawing: moved so that its atoms and labels are what the cell centers)
        const dx = (all.x1 + all.x2 - g.box.x1 - g.box.x2) / 2, dy = (all.y1 + all.y2 - g.box.y1 - g.box.y2) / 2;
        insertDrawing(doc, g.drawn, { x: at.x + (f.box.x1 + f.box.x2) / 2 + dx, y: at.y + (f.box.y1 + f.box.y2) / 2 + dy });
      }
    },
  };
}

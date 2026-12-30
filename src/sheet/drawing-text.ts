// A drawing that is only text (a text box copied from a slide), as the cells its words go in.

import type { Contents, TextRun as DrawnRun } from '../model';
import { canHoldRuns, type RunLook, type TextRun } from './rich-text';
import { readWithUnit } from './units';
import type { Cell, CellBlock } from './workbook';

/** What a cell keeps of a text box's look: bold, italic, underlined, struck out, lowered and raised (its size, font and color stay the cell's). */
function look(r: DrawnRun): RunLook {
  return {
    ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}), ...(r.underline ? { underline: true } : {}), ...(r.strike ? { strike: true } : {}),
    ...(r.sub ? { pos: 'sub' as const } : r.sup ? { pos: 'sup' as const } : {}),
  };
}

/** Does a raised or lowered digit or sign follow a digit that is not, as in 10⁵ (or 2e⁻³), which would read as another number without it? */
export function splitsNumber(runs: readonly DrawnRun[]): boolean {
  let last = '', at: string | undefined;
  for (const r of runs) {
    if (!r.text) continue;
    const pos = r.sub ? 'sub' : r.sup ? 'sup' : '';
    if (pos !== at && /\d[eE]?$/.test(last) && /^(?:[\d+\-−–]|[.,]\d)/.test(r.text)) return true;
    last = r.text;
    at = pos;
  }
  return false;
}

/** `length` letters of a line from the one at `from` on, each with its look. */
function cut(line: readonly DrawnRun[], from: number, length: number): DrawnRun[] {
  const out: DrawnRun[] = [];
  let at = 0;
  for (const r of line) {
    const text = r.text.slice(Math.max(0, from - at), Math.max(0, from + length - at));
    if (text) out.push({ ...r, text });
    at += r.text.length;
  }
  return out;
}

/**
 * One line's runs as a cell (undefined for an empty line). The cell is text where typing the words would be something
 * else: with a number partly raised or lowered, as 10⁵ is not the number 105 (nor 10⁵ mg one of 105 mg), and starting with =, as no words of a
 * drawing are a formula. A raised part of the unit alone, as in 1.05 g/cm³, leaves the number one.
 */
export function lineCell(line: readonly DrawnRun[]): Cell | undefined {
  const words = line.map((r) => r.text).join(''), bare = words.trim();
  // (a measurement with spaces round it is that measurement)
  if (bare !== words && readWithUnit(bare)) return lineCell(cut(line, words.length - words.trimStart().length, bare.length));
  if (!bare) return undefined;
  const runs: TextRun[] = line.filter((r) => r.text).map((r) => ({ text: r.text, ...look(r) }));
  // (some of it, that is: a 5 raised as a whole is a 5)
  const moved = new Set(runs.filter((r) => r.text.trim()).map((r) => r.pos)).size > 1;
  const input = words.trimStart().startsWith('=') || words.startsWith("'") || (moved && (splitsNumber(line) || (!canHoldRuns(words) && !readWithUnit(words)))) ? `'${words}` : words;
  return { input, ...(canHoldRuns(input) && runs.some((r) => Object.keys(r).length > 1) ? { runs } : {}) };
}

/**
 * The words of a drawing that holds nothing but text, a line to a row as Excel pastes a text box's
 * paragraphs (several text boxes from the top down); null when there is anything else in it (a
 * structure, an arrow, a shape with an outline or a fill), or no words.
 */
export function textOfDrawing(c: Contents): CellBlock | null {
  if (c.atoms.length || c.bonds.length || c.arrows.length) return null;
  const boxes: { x: number; y: number; runs: DrawnRun[] }[] = c.captions.map((p) => ({ x: p.x, y: p.y, runs: p.runs }));
  for (const s of c.shapes) {
    if (!s.text?.runs.some((r) => r.text.trim()) || s.filled || s.fill || s.pattern || s.lineWidth !== 0) return null;
    boxes.push({ x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), runs: s.text.runs });
  }
  boxes.sort((a, b) => a.y - b.y || a.x - b.x);
  const cells: (Cell | undefined)[][] = [];
  for (const b of boxes) {
    let line: DrawnRun[] = [];
    for (const r of b.runs) {
      r.text.split(/\r\n?|[\n\v\u2028\u2029]/).forEach((t, i) => {
        if (i) { cells.push([lineCell(line)]); line = []; }
        line.push({ ...r, text: t });
      });
    }
    cells.push([lineCell(line)]);
  }
  while (cells.length && !cells[cells.length - 1][0]) cells.pop();
  while (cells.length && !cells[0][0]) cells.shift();
  return cells.length ? { rows: cells.length, cols: 1, cells, origin: null, foreign: true } : null;
}

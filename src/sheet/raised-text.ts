// What the plain text of cells copied in another program leaves out: that part of a number is raised or lowered (10⁵ is
// 105 in the clipboard's text). Its HTML says so.

import type { TextRun } from '../model';
import { parseHtmlTable } from '../io/table-clip';
import { htmlToRich } from '../text/html';
import { lineCell } from './drawing-text';
import { canHoldRuns } from './rich-text';
import type { Cell } from './workbook';

/** Could this text be a number with a raised or lowered part, as far as it goes without the HTML (which is only then asked for)? */
export const mayBeRaised = (text: string): boolean => /\d[\d+\-−]/.test(text);

/** A cell's text as both the clipboard's forms give it: with any spaces and line breaks alike. */
const plain = (t: string) => t.replace(/\s+/g, ' ').trim();

/** The lines of runs with no table round them. */
function linesOf(runs: readonly TextRun[]): TextRun[][] {
  const out: TextRun[][] = [[]];
  for (const r of runs) r.text.split('\n').forEach((t, i) => { if (i) out.push([]); if (t) out[out.length - 1].push({ ...r, text: t }); });
  return out;
}

/**
 * The cells of pasted text (`rows`, as parsePasted gives them) that typing would make a number, a date or an amount and whose HTML has a part
 * raised or lowered, as text with that part so: 10⁵, not 105. By row and column ("0,2"); a cell the HTML has other words for is left out.
 */
export function raisedCells(html: string, rows: readonly (readonly string[])[]): Map<string, Cell> {
  const out = new Map<string, Cell>();
  if (!/<su[bp][\s>]|vertical-align/i.test(html)) return out;
  const table = parseHtmlTable(html);
  const cells: TextRun[][][] = table ? table.map((row) => row.map((x) => x.runs)) : linesOf(htmlToRich(html)?.runs ?? []).map((line) => [line]);
  rows.forEach((row, r) => row.forEach((text, c) => {
    const runs = cells[r]?.[c];
    if (!runs?.some((x) => x.sub || x.sup) || plain(runs.map((x) => x.text).join('')) !== plain(text)) return;
    const cell = lineCell(runs);
    // (text already, H₂O, comes as the text it always was)
    if (cell?.input?.startsWith("'") && (!canHoldRuns(text) || /^\s*[+\-−]?[\d.,]/.test(text))) out.set(`${r},${c}`, cell);
  }));
  return out;
}

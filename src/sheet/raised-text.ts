// What the plain text of cells copied in another program leaves out: that part of a number is raised or lowered (10⁵ is
// 105 in the clipboard's text). Its HTML says so.

import type { TextRun } from '../model';
import { htmlToRich } from '../text/html';
import { lineCell } from './drawing-text';
import { raisedOnly } from './rich-text';
import { parsePasted } from './csv';
import type { Cell, CellBlock } from './workbook';

/** Could this text have a number with a raised or lowered part, or a formula with one (H2O, m2), as far as it goes without the HTML (which is only then asked for)? */
export const mayBeRaised = (text: string): boolean => /\d[eE]?[\d+\-−–]|\d[.,]\d|[\p{L})\]]\d/u.test(text);

/** Is anything in the HTML raised or lowered? (Excel's names a vertical-align for every cell: only one that moves text counts.) */
export const RAISES = /<su[bp][\s>]|vertical-align\s*:\s*su/i;
/** A list item's own number or bullet, which the text has and the HTML's words don't. */
const MARKER = /^(?:[(]?(?:\d{1,4}|[a-z]|[ivxl]{1,8})[.)]|[•·◦▪o§*–-])$/i;

const squeeze = (s: string): string => s.replace(/\s+/g, '');

/**
 * The cells of pasted text (`rows`, as parsePasted gives them) whose HTML has a part of them raised or lowered,
 * as text with that part so: 10⁵, not 105, and H₂O. By row and column ("0,2"). The words of the text and of the HTML are followed side by side,
 * spaces and line breaks aside, as the two part their lines differently; none where they are not the same words, which leaves the text as it is.
 */
export function raisedCells(html: string, rows: readonly (readonly string[])[]): Map<string, Cell> {
  const none = new Map<string, Cell>();
  if (!RAISES.test(html)) return none;
  let runs: TextRun[];
  // (HTML too tangled to read never loses the paste of the text)
  try { runs = htmlToRich(html)?.runs ?? []; } catch { return none; }
  // the HTML's letters without its spaces, and where each part that is raised or lowered is in them
  let words = '';
  const moved: { from: number; to: number; pos: 'sub' | 'sup' }[] = [];
  for (const r of runs) {
    const from = words.length;
    words += squeeze(r.text);
    if ((r.sub || r.sup) && words.length > from) moved.push({ from, to: words.length, pos: r.sub ? 'sub' : 'sup' });
  }
  if (!moved.length) return none;
  const out = new Map<string, Cell>();
  let at = 0, next = 0;
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const text = rows[r][c], bare = squeeze(text);
      if (!bare) continue;
      // (a page's text-transform: uppercase is in the text alone)
      if (words.slice(at, at + bare.length).toLowerCase() !== bare.toLowerCase()) {
        if (MARKER.test(bare)) continue;
        return none;
      }
      const end = at + bare.length;
      while (next < moved.length && moved[next].to <= at) next++;
      if (next < moved.length && moved[next].from < end) {
        const line = partsOf(text, at, moved, next);
        const cell = lineCell(line);
        // (a value all the same, such as 1.05 g/cm³, is typed as its text is)
        if (cell?.runs) { const only = raisedOnly(cell.runs); out.set(`${r},${c}`, { input: cell.input, ...(only ? { runs: only } : {}) }); }
      }
      at = end;
    }
  }
  // (words left over: the text is not all of what the HTML holds, and what was matched may be other cells')
  return at === words.length ? out : none;
}

/** The cells of pasted text, split at tabs as Excel's Paste does, with the raised and lowered parts of its numbers from the HTML beside it. */
export function pastedBlock(text: string, html?: string | null): CellBlock {
  const rows = parsePasted(text);
  let cols = 0;
  for (const x of rows) cols = Math.max(cols, x.length);
  const raised = html ? raisedCells(html, rows) : null;
  return { rows: rows.length, cols, cells: rows.map((x, i) => x.map((t, j) => (t === '' ? undefined : raised?.get(`${i},${j}`) ?? { input: t } as Cell))), origin: null };
}

/**
 * What to type for a cell's text with its raised and lowered parts as letters of their own, 10⁵. A part that has no such
 * letters, as the a of a footnote, is left plain, and the cell is still text where it was so (its leading apostrophe kept).
 */
export function inRaisedLetters(cell: Cell): string {
  const plain = '0123456789+-−– \u00a0';
  let out = '', left = false;
  for (const r of cell.runs ?? []) {
    const letters = r.pos === 'sub' ? '₀₁₂₃₄₅₆₇₈₉₊₋₋₋ \u00a0' : '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻ \u00a0';
    const can = !!r.pos && [...r.text].every((ch) => plain.includes(ch));
    if (r.pos && !can) left = true;
    out += can ? [...r.text].map((ch) => letters[plain.indexOf(ch)]).join('') : r.text;
  }
  return cell.input?.startsWith("'") && (left || /^\s*[='+-]/.test(out)) ? `'${out}` : out;
}

/** A cell's text in runs, raised and lowered as `moved` says from its `next` on; `at` is where the text starts among the letters without spaces. */
function partsOf(text: string, at: number, moved: readonly { from: number; to: number; pos: 'sub' | 'sup' }[], next: number): TextRun[] {
  const out: TextRun[] = [];
  let was: 'sub' | 'sup' | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let pos = was;
    if (!/\s/.test(ch)) {
      while (next < moved.length && moved[next].to <= at) next++;
      pos = next < moved.length && moved[next].from <= at ? moved[next].pos : undefined;
      at++;
    }
    if (out.length && pos === was) out[out.length - 1].text += ch;
    else out.push({ text: ch, ...(pos ? { [pos]: true } : {}) });
    was = pos;
  }
  return out;
}

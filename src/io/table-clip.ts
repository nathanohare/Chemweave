// Tables on the clipboard: cells copied from Excel, Word, a web page or a sheet here (as an
// HTML table or as tab-separated text) become a table when pasted on a drawing or slide; and a
// table copied from a drawing goes out the same two ways, so Excel and Word get its cells.

import type { Contents, ParaStyle, TableCell, TableData, TextRun } from '../model';
import type { DocStyle } from '../style';
import { AS_AROUND, fillOf, htmlToRich, leftOutNote, paleColor, parasHtml, runsHtml, styleDecl } from '../text/html';
import { fitParas, lineGroups, listMarkers, splitParagraphs } from '../text/paragraphs';
import { parseDelimited, toDelimited } from '../sheet/csv';
import { cxSmiles, isReactionSmiles } from '../chem/reaction-io';
import { safeColor } from '../render/css-string';
import { pageOf } from '../text/html-classes';

/**
 * A pasted cell: its text (with bold, italic, subscripts and so on), how many columns it spans and
 * how many rows it is merged down over. `covered`: a cell another cell's merge reaches into (across
 * or down), which shows nothing of its own. `drawing`: the structure in a cell copied from a
 * spreadsheet here, whose text is its SMILES.
 */
export interface PastedCell { runs: TextRun[]; /** Its paragraphs, when it has a list in it. */ paras?: ParaStyle[]; span?: number; rowSpan?: number; covered?: true; drawing?: CopiedDrawing }

/** A drawing and the style it is drawn in. */
export interface CopiedDrawing { contents: Contents; style: DocStyle }

/**
 * The spreadsheet cells copied here last: the mark in their HTML table (COPY_MARK), what went on the
 * clipboard, and the drawings of the cells with structures, by row and column of the table (`text`:
 * what the cell says to other programs).
 */
export interface CopiedCells { id: string; text: string; html: string; drawings: Map<string, CopiedDrawing & { text: string }>; /** The browser could put only the text on the clipboard, so no table of ours is there. */ textOnly?: boolean }

let copiedCells: CopiedCells | null = null;

/** Keep the drawings of the cells just copied, for a paste into a document or on a slide (the clipboard holds only their SMILES). */
export function rememberCopiedCells(c: CopiedCells | null): void { copiedCells = c; }

const oneSpace = (t: string) => t.replace(/\s+/g, ' ').trim();

/** The HTML of the cells copied here last, when the clipboard's text is theirs (a browser gives a Paste command the text alone). */
export function copiedCellsHtml(text: string): string | null {
  return copiedCells && text && text.replace(/\r\n?/g, '\n') === copiedCells.text.replace(/\r\n?/g, '\n') ? copiedCells.html : null;
}

/** Whether the cells copied here last reached the clipboard as text alone (no table of ours to know them by). */
export function copiedCellsAsText(): boolean { return !!copiedCells?.textOnly; }

/** The cells copied here last went on the clipboard as text alone (the browser refused the rest). */
export function copiedCellsWereText(id: string): void { if (copiedCells?.id === id) copiedCells = { ...copiedCells, textOnly: true }; }

/** The structures of cells copied here put with a table read back from the clipboard: where the table has the copy's mark and the cell still says what it did. */
function withDrawings(rows: PastedRows, mark: string | null): void {
  if (!copiedCells || !mark || mark !== copiedCells.id) return;
  for (const [k, d] of copiedCells.drawings) {
    const [r, c] = k.split(',').map(Number);
    const cell = rows[r]?.[c];
    if (!cell || cell.covered || oneSpace(cell.runs.map((x) => x.text).join('')) !== oneSpace(d.text)) continue;
    cell.drawing = { contents: d.contents, style: d.style };
  }
}

/** The most columns and rows a pasted table keeps: an Excel sheet's (XFD, row 1,048,576). */
const MAX_PASTE_COLS = 16384, MAX_PASTE_ROWS = 1048576;

/** The most cells a pasted table keeps, covered ones included (rows past it are left out): far more than any table on a page or slide. */
const MAX_PASTE_CELLS = 100_000;

/** Rows of pasted cells. */
export type PastedRows = PastedCell[][];

/** Rows of a pasted table left out to stay within the paste's limits, by the rows kept. */
const leftOut = new WeakMap<PastedRows, number>();

/** What a table copied from a document held that its cells couldn't bring (a structure, an equation), said, by the rows. */
const objectsLeftOut = new WeakMap<PastedRows, string>();

/**
 * How many rows of the copied table were left out to keep the paste within its limits (100,000
 * cells, 1,048,576 rows), so the paste can say so; 0 when none were (review of PR #1085).
 */
export function rowsLeftOut(rows: PastedRows): number {
  return leftOut.get(rows) ?? 0;
}

/** The attribute of the HTML table a spreadsheet copy puts on the clipboard that names the copy (a browser keeps no format of our own to say it). */
export const COPY_MARK = 'data-cw-copy';

/**
 * What the clipboard's HTML says about a pending Cut in a browser: the mark of the copy made
 * here, or, with no mark, another program's copy. HTML that could not be read (null) can't vouch
 * for the copy either, so it counts as another program's: the same text alone is not enough to
 * move the cut cells (Paste then pastes the text and leaves the cut cells where they are).
 */
export function copyMarkIn(html: string | null): { copyId?: string; foreign?: boolean } {
  // (the attribute is COPY_MARK)
  const id = html === null ? undefined : /data-cw-copy="([^"]+)"/.exec(html)?.[1];
  return id ? { copyId: id } : { foreign: true };
}

/** The attribute a table copied from a drawing, slide or document here carries: its empty rows at the end are part of it. */
export const OWN_TABLE = 'data-cw-table';

/** A line saying how many rows of a pasted table were left out, or '' when none were. */
export function rowsLeftOutNote(rows: PastedRows): string {
  const n = rowsLeftOut(rows), objects = objectsLeftOut.get(rows) ?? '';
  const cut = n ? `${n.toLocaleString('en-US')} row${n > 1 ? 's' : ''} of the copied table ${n > 1 ? 'were' : 'was'} left out: a pasted table holds up to ${MAX_PASTE_CELLS.toLocaleString('en-US')} cells.` : '';
  return [cut, objects].filter(Boolean).join(' ');
}

/** The properties of its text a cell has from its row, its section or its table where it says none itself, and the others that set them too. */
const FROM_ROW: readonly (readonly string[])[] = [['font-weight'], ['font-style'], ['text-transform'], ['font-variant', 'font-variant-caps'], ['color']];
/** In a style that a browser wrote whole as it copied a page: its color is the page's, not one the row was given. */
const COPIED = '-webkit-text-stroke-width';
/** What the tags round a table say as a style would: <b>, <i> and <font color>, where the tag's own style says nothing. */
const TAG_SAYS: Record<string, [prop: string, value: string]> = { B: ['font-weight', 'bold'], STRONG: ['font-weight', 'bold'], I: ['font-style', 'italic'], EM: ['font-style', 'italic'] };
const tagSays = (e: Element): (string | null)[] => FROM_ROW.map(([prop]) => (styleDecl(e, prop) ? null : TAG_SAYS[e.tagName]?.[0] === prop ? TAG_SAYS[e.tagName][1] : prop === 'color' && e.tagName === 'FONT' ? e.getAttribute('color') : null));
const tagLine = (e: Element): string[] => (TAG_LINES[e.tagName] && !styleDecl(e, 'text-decoration', 'text-decoration-line') ? [TAG_LINES[e.tagName]] : []);
const TAG_LINES: Record<string, string> = { U: 'underline', INS: 'underline', S: 'line-through', STRIKE: 'line-through', DEL: 'line-through' };
/** Whether an element's strikethrough is a double one, in its style or in Word's own words. */
const doubleThrough = (e: Element): boolean => wordStrike(e) === 'double' || (linesOf(e).includes('line-through') && /\bdouble\b/i.test(styleDecl(e, 'text-decoration-style') ?? styleDecl(e, 'text-decoration') ?? ''));
/** The lines a style draws through or under text. */
const linesOf = (e: Element): string[] => (styleDecl(e, 'text-decoration', 'text-decoration-line') ?? '').toLowerCase().match(/\b(?:underline|line-through)\b/g) ?? [];
/** The kind of strikethrough a cell says in Word's own words (text-line-through), which a browser drops from a style; null for none. */
const wordStrike = (e: Element): string | null => { const v = styleDecl(e, 'text-line-through')?.toLowerCase(); return v && v !== 'none' && !AS_AROUND.test(v) ? v : null; };

/**
 * What a cell holds, in the bold, italic, underline, capitals and color set on the cell itself (Google Sheets
 * puts them there), or on its row, section, table or what the table is in where it says none; a line under or through a row is drawn
 * in its cells whatever they say (CSS Text Decoration 3 §2).
 */
function cellHtml(td: Element, over: Map<Element, { says: (string | null)[]; lines: string[]; twice: boolean }>): string {
  const box = td.ownerDocument.createElement('span');
  for (const prop of ['text-decoration', 'text-decoration-line']) {
    const v = styleDecl(td, prop);
    if (v) box.style.setProperty(prop, v);
  }
  // (said once for a row, a section and a table, whose style a browser writes in full)
  const saysOf = (e: Element): (string | null)[] => FROM_ROW.map((props) => { if (e !== td && props[0] === 'color' && e.getAttribute('style')?.toLowerCase().includes(COPIED)) return null; const v = styleDecl(e, ...props); return v && !AS_AROUND.test(v) && !/^var\(/i.test(v) ? v : null; });
  const own = saysOf(td), lines = linesOf(td), mine = lines.length;
  const word = wordStrike(td);
  let twice = false;
  if (word && !lines.includes('line-through')) lines.push('line-through');
  for (let e = td.tagName === 'TABLE' ? null : td.parentElement; e; e = e.tagName === 'TABLE' ? null : e.parentElement) {
    let says = over.get(e);
    if (!says) {
      says = { says: saysOf(e), lines: linesOf(e), twice: doubleThrough(e) };
      if (wordStrike(e) && !says.lines.includes('line-through')) says.lines.push('line-through');
      // (a table's with those of what it is in, once for all its cells; not a pale color there: it stood on a dark page, which is not pasted)
      let pale = false;
      if (e.tagName === 'TABLE') for (let up = e.parentElement; up && up.tagName !== 'BODY'; up = up.parentElement) {
        const tag = tagSays(up), more = saysOf(up).map((v, k) => v ?? tag[k]), color = FROM_ROW.findIndex((p) => p[0] === 'color'), shade = more[color];
        pale ||= !!shade && !says.says[color] && paleColor(shade);
        if (pale) more[color] = null;
        says.says = says.says.map((v, k) => v ?? more[k]);
        if (!says.lines.includes('line-through')) says.twice = doubleThrough(up);
        for (const l of [...linesOf(up), ...tagLine(up), ...(wordStrike(up) ? ['line-through'] : [])]) if (!says.lines.includes(l)) says.lines.push(l);
      }
      over.set(e, says);
    }
    own.forEach((v, k) => { own[k] = v ?? says!.says[k]; });
    twice ||= says.twice && !lines.includes('line-through');
    for (const l of says.lines) if (!lines.includes(l)) lines.push(l);
  }
  own.forEach((v, k) => { if (v) box.style.setProperty(FROM_ROW[k][0], v); });
  if (lines.length > mine) box.style.setProperty('text-decoration', lines.join(' '));
  const kind = word === 'double' ? word : styleDecl(td, 'text-decoration-style') ?? (twice && !lines.includes('underline') ? 'double' : null);
  if (kind) box.style.setProperty('text-decoration-style', kind);
  box.innerHTML = td.innerHTML;
  return box.outerHTML;
}

/** Is a cell filled, by itself, its row, its section or its table, or on a dark fill of a column it is in (`cols`) or of what the table is in? */
function filled(td: Element, cols: Element[]): boolean {
  for (let e: Element | null = td; e; e = e.tagName === 'TABLE' ? null : e.parentElement) {
    if (e.hasAttribute('bgcolor') || styleDecl(e, 'background-color') || styleDecl(e, 'background') || /gradient\(/i.test(styleDecl(e, 'background-image') ?? '')) return true;
  }
  return cols.some((col) => (fillOf(col) ?? (col.parentElement?.tagName === 'COLGROUP' ? fillOf(col.parentElement) : null)) === 'dark');
}

/** The <col> or <colgroup> each column of a table is under, by column. */
function columnsOf(table: Element): Element[] {
  const out: Element[] = [];
  for (const g of table.children) {
    if (g.tagName !== 'COLGROUP' && g.tagName !== 'COL') continue;
    const cols = [...g.children].filter((x) => x.tagName === 'COL');
    for (const x of cols.length ? cols : [g]) {
      // (none or fewer is one: HTML Living Standard, the col element's span)
      const n = Math.max(1, parseInt(x.getAttribute('span') ?? '1', 10) || 1);
      for (let k = 0; k < Math.min(n, 1000) && out.length < MAX_PASTE_COLS; k++) out.push(x);
    }
  }
  return out;
}

/** A filled cell's text, the pale of it in the text's usual color: the fill is not pasted, and the text would not show without it. */
const readable = (runs: TextRun[]): TextRun[] => runs.map((t) => {
  if (!t.color || !paleColor(t.color)) return t;
  const { color: _, ...rest } = t;
  return rest;
});

/** The cells of the first table in some HTML, or null when there is none. */
export function parseHtmlTable(html: string): PastedRows | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const dom = pageOf(html);
  const table = dom.querySelector('table');
  if (!table) return null;
  const rows: PastedRows = [];
  const cols = columnsOf(table);
  // (what each row, section and the table say of the text in their cells: cellHtml)
  const over: Parameters<typeof cellHtml>[1] = new Map();
  // (the nearest fill round the table is the one behind it)
  let behind: 'dark' | 'pale' | null = null;
  for (let e = table.parentElement; e && !behind; e = e.parentElement) behind = fillOf(e);
  const allTrs = [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table);
  const trs = allTrs.slice(0, MAX_PASTE_ROWS);
  // (counted among this table's own rows only, not a table's inside a cell; review F603)
  // cells a cell above reaches down into (rowspan), by row and column
  const below = new Map<string, true>();
  // (the last column a merge from above covers, by row)
  const coveredTo = new Map<number, number>();
  // a span is held to the HTML standard's limits (colspan at most 1000, rowspan at most 65534: HTML
  // Living Standard, attributes common to td and th elements), to the rows of its own group
  // (thead, tbody or tfoot; rowspan="0" reaches to the group's last), to the width of a sheet,
  // and to a budget of cells: a cell's attributes can't make a huge table out of nothing
  let widest = 0, coverLeft = MAX_PASTE_CELLS;
  // (read as HTML reads a non-negative integer: a missing or unreadable value is 1)
  const num = (v: string | null) => { const n = v === null ? NaN : parseInt(v.trim(), 10); return Number.isFinite(n) && n >= 0 ? n : 1; };
  // (the last row of each row's group, thead, tbody or tfoot: a span ends there, as HTML's does)
  const groupEnd = new Array<number>(trs.length);
  for (let i = trs.length - 1; i >= 0; i--) groupEnd[i] = i + 1 < trs.length && trs[i + 1].parentElement === trs[i].parentElement ? groupEnd[i + 1] : i;
  for (let gi = 0; gi < trs.length; gi++) {
    const tr = trs[gi];
    const r = rows.length;
    const row: PastedCell[] = [];
    let c = 0;
    const cover = () => { while (below.has(`${r},${c}`) && c < MAX_PASTE_COLS) { row.push({ runs: [], covered: true }); c++; } };
    for (const td of [...tr.children].filter((el) => el.tagName === 'TD' || el.tagName === 'TH')) {
      cover();
      if (c >= MAX_PASTE_COLS) break;
      // (a span across stops at a cell a merge from above covers: merges never overlap)
      let span = Math.min(Math.max(1, num(td.getAttribute('colspan'))), 1000, MAX_PASTE_COLS - c);
      for (let k = 1; k < span; k++) if (below.has(`${r},${c + k}`)) { span = k; break; }
      const rs = num(td.getAttribute('rowspan'));
      const left = groupEnd[gi] - gi + 1;
      const down = Math.min(rs === 0 ? left : Math.max(1, rs), 65534, left, 1 + Math.floor(coverLeft / span));
      coverLeft -= span * (down - 1);
      // line breaks inside a cell stay; the text is read with its styles
      const rich: { runs: TextRun[]; paras?: ParaStyle[] } = htmlToRich(cellHtml(td, over)) ?? { runs: [] };
      const runs = plainRuns(behind === 'dark' || filled(td, cols.slice(c, c + span)) ? readable(rich.runs) : rich.runs);
      const paras = rich.paras?.some((p) => p.list) ? rich.paras : undefined;
      row.push({ runs, ...(paras ? { paras } : {}), ...(span > 1 ? { span } : {}), ...(down > 1 ? { rowSpan: down } : {}) });
      for (let k = 1; k < span; k++) row.push({ runs: [], covered: true });
      for (let d = 1; d < down; d++) {
        for (let k = 0; k < span; k++) below.set(`${r + d},${c + k}`, true);
        coveredTo.set(r + d, Math.max(coveredTo.get(r + d) ?? -1, c + span - 1));
      }
      c += span;
    }
    // (merges from above reaching past this row's last cell, with empty cells between: a row that
    // ends early still has its covered cells where they are)
    const reach = coveredTo.get(r) ?? -1;
    while (c <= reach && c < MAX_PASTE_COLS) { row.push(below.has(`${r},${c}`) ? { runs: [], covered: true } : { runs: [] }); c++; }
    rows.push(row);
    // (counted as the table will be, every row as wide as the widest: one wide row and many short
    // ones make a grid far past the limit; review #747)
    widest = Math.max(widest, row.length);
    if (rows.length * widest >= MAX_PASTE_CELLS) break;
  }
  // (rows never read, past the limits, are said to have been left out)
  const unread = allTrs.length - rows.length;
  withDrawings(rows, table.getAttribute(COPY_MARK));
  // Excel ends some rows early; rows of nothing at the end are dropped (not a table copied here, whose rows are all its own)
  if (!table.hasAttribute(OWN_TABLE)) while (rows.length && rows[rows.length - 1].every((x) => !x.drawing && !x.runs.some((t) => t.text.trim()))) rows.pop();
  if (!rows.length) return null;
  // (a merge down ends at the last row kept, counted once the rows are held to the cell limit)
  const kept = withinCells(rows);
  kept.forEach((row, r) => row.forEach((x) => { if (x.rowSpan && x.rowSpan > kept.length - r) { if (kept.length - r > 1) x.rowSpan = kept.length - r; else delete x.rowSpan; } }));
  if (unread + rows.length - kept.length > 0) leftOut.set(kept, unread + rows.length - kept.length);
  return kept;
}

/**
 * Rows held to MAX_PASTE_COLS columns and to MAX_PASTE_CELLS cells once every row is as wide as
 * the widest (as a table makes them), the rows past that left out.
 */
function withinCells(rows: PastedRows): PastedRows {
  const cut = rows.map((r) => (r.length > MAX_PASTE_COLS ? r.slice(0, MAX_PASTE_COLS) : r));
  // (the rows from the top while they fit, counted as wide as the widest of those kept: one wide row
  // late in the table ends it there, rather than cutting the narrow rows before it; review of PR #1085)
  let widest = 1, n = 0;
  for (const r of cut) {
    const w = Math.max(widest, r.length);
    if (n > 0 && (n + 1) * w > MAX_PASTE_CELLS) break;
    widest = w;
    n++;
  }
  return cut.slice(0, Math.max(1, n));
}

/** Tab-separated text (as Excel copies cells) as rows of cells, or null for text without tabs. */
export function parseTextTable(text: string): PastedRows | null {
  if (!text.includes('\t')) return null;
  const rows = parseDelimited(text.replace(/\r?\n$/, ''), '\t');
  if (!rows.length) return null;
  // (spaces round a cell are not part of it, as a spreadsheet's own paste drops them)
  const kept = withinCells(rows.map((r) => r.map((t) => ({ runs: t.trim() ? [{ text: t.trim() }] : [] }))));
  if (kept.length < rows.length) leftOut.set(kept, rows.length - kept.length);
  return kept;
}

/** Runs as a table cell keeps them: their bold, italic, sub- and superscripts and colour, but the table's own size and font. */
function plainRuns(runs: TextRun[]): TextRun[] {
  return runs.filter((r) => r.text).map((r) => {
    const { size: _s, font: _f, ...rest } = r;
    return rest;
  });
}

/**
 * A table as HTML, for Word and Excel: its title above, the cells, and its footnotes below. Runs
 * go through the same writer as other copied text (text/html.ts runsHtml: every look, and formula
 * runs with their digits lowered and charges raised); cells keep their fill, merges across and down,
 * alignment (each paragraph's own) and the table's text size. A column with no alignment of its own
 * is centered after the first in a drawing's table, and left in a Document's (`document`: as the Word,
 * RTF and OpenDocument writers have it, docCellAlign).
 */
export function tableHtml(t: TableData, opts: { document?: boolean } = {}): string {
  const rule = '0.75pt solid #000';
  // (every value put in a style attribute is one CSS can only read as that value: an alignment
  // from a file, a fill or a size with a quote or a ';' in it would end the attribute or add a rule;
  // coordinators #808, from #742)
  const okAlign = (a: unknown): string | null => (a === 'left' || a === 'center' || a === 'right' || a === 'justify' ? a : null);
  const size = typeof t.size === 'number' && Number.isFinite(t.size) && t.size > 0 ? t.size : null;
  const look = { font: null, defaultSize: size };
  const out: string[] = [];
  if (t.title?.length) out.push(`<p>${runsHtml(t.title, look)}</p>`);
  out.push(`<table ${OWN_TABLE}="1" border="0" cellspacing="0" cellpadding="4" style="border-collapse:collapse">`);
  // cells a cell above is merged down over, by row and column
  const below = new Set<string>();
  t.rows.forEach((row, r) => {
    const tds: string[] = [];
    let skip = 0;
    row.forEach((cell, c) => {
      if (skip > 0) { skip--; return; }
      const span = Math.max(1, Math.min(cell.span ?? 1, t.cols.length - c));
      skip = span - 1;
      if (below.has(`${r},${c}`)) return;
      const down = Math.max(1, Math.min(cell.rowSpan ?? 1, t.rows.length - r));
      for (let d = 1; d < down; d++) for (let k = 0; k < span; k++) below.add(`${r + d},${c + k}`);
      // a cell's own alignment, else its only paragraph's (a table opened from RTF or OpenDocument has it there), else its column's, else the default
      const lines = splitParagraphs(cell.runs.filter((x) => x.obj === undefined));
      const groups = lineGroups(fitParas(cell.paras, lines.length));
      const align = okAlign(cell.align) ?? (groups.length <= 1 ? okAlign(cell.paras?.[groups[0]?.[0] ?? 0]?.align) : null) ?? okAlign(t.align?.[c]) ?? (opts.document || c === 0 ? 'left' : 'center');
      // (a cell with a list in it: its paragraphs and lists written as other copied text's, each with its own alignment)
      const listed = cell.paras?.some((p) => p?.list) ?? false;
      const css: string[] = [`text-align:${listed ? 'left' : align}`];
      if (t.lines === 'grid') css.push(`border:${rule}`);
      else if (t.lines === 'acs') {
        if (r === 0) css.push(`border-top:${rule}`);
        if (r + down - 1 === t.head - 1 || r + down - 1 === t.rows.length - 1) css.push(`border-bottom:${rule}`);
      }
      const fill = safeColor(cell.fill);
      if (fill) css.push(`background:${fill}`);
      if (cell.valign) css.push(`vertical-align:${cell.valign === 'center' ? 'middle' : 'bottom'}`);
      if (size) css.push(`font-size:${size}pt`);
      // a cell of several paragraphs: one <p> each, with its own alignment, and the lines after a
      // line break (Shift+Enter, `soft`) in the paragraph above, after a <br>
      const lineHtml = (k: number) => runsHtml(lines[k], look) || '&nbsp;';
      const body = listed ? parasHtml({ runs: cell.runs.filter((x) => x.obj === undefined), paras: fitParas(cell.paras, lines.length) }, { ...look, justify: align as 'left' }) : groups.length > 1
        ? groups.map((g) => {
          const a = okAlign(cell.paras?.[g[0]]?.align);
          return `<p style="margin:0${a && a !== align ? `;text-align:${a}` : ''}">${g.map(lineHtml).join('<br>')}</p>`;
        }).join('')
        : (groups[0] ?? []).map((k, j) => (j ? lineHtml(k) : runsHtml(lines[k], look))).join('<br>');
      const tag = r < t.head ? 'th' : 'td';
      tds.push(`<${tag}${span > 1 ? ` colspan="${span}"` : ''}${down > 1 ? ` rowspan="${down}"` : ''} style="${css.join(';')};font-weight:normal">${body}</${tag}>`);
    });
    out.push(`<tr>${tds.join('')}</tr>`);
  });
  out.push('</table>');
  if (t.notes?.length) out.push(`<p style="font-size:smaller">${runsHtml(t.notes, look)}</p>`);
  return out.join('');
}

/**
 * A table as tab-separated text, as Excel copies cells (a cell with a line break is quoted). A list in
 * a cell keeps its bullets and numbers, each before its item with a space (a tab there would end the cell).
 */
export function tableTsv(t: TableData): string {
  const text = (c: TableCell): string => {
    const plain = c.runs.map((r) => r.text).join('');
    if (!c.paras?.some((p) => p?.list)) return plain;
    const lines = plain.split('\n');
    const paras = fitParas(c.paras, lines.length), marks = listMarkers(paras);
    return lines.map((l, i) => (paras[i].list ? '  '.repeat(Math.max(0, Math.min(8, paras[i].level ?? 0))) + (marks[i] ? `${marks[i]} ` : '') + l : l)).join('\n');
  };
  return toDelimited(t.rows.map((row) => row.map(text)), '\t');
}

/** Whether HTML holds a list: a web page's items, or Word's paragraphs in a list (mso-list:l0 level1 lfo1). */
export const holdsList = (html: string | null | undefined): boolean => !!html && !/<table[\s>]/i.test(html) && /<li[\s>]|mso-list\s*:\s*l\d/i.test(html);

/** Whether HTML holds a list and no picture: the picture Word or a page puts beside it is only one of the list, so its text is pasted. */
export const listOnly = (html: string | null | undefined): boolean => holdsList(html) && !/<(?:img|v:imagedata)[\s/>]/i.test(html!);

/** Whether each line of a list's plain text with a tab in it has it after a bullet or number (•, o, 1., a), (iv), 1.2), not between cells, as a page's text beside its menu may. */
const tabsAfterMarks = (text: string): boolean => text.split(/\r?\n/).every((l) => !l.includes('\t') || /^\s*(?:o|[^\s\w]{1,2}|\(?[\w.]{1,12}[.)]|\d{1,3}(?:\.\d{1,3}){1,8})\t/.test(l));

/**
 * Whether plain text is the list beside it in HTML: every tab in it is after a bullet or number, or a
 * line of it is an item of the list, whatever its numbers look like ([1], Step 1:).
 */
function listText(html: string, text: string): boolean {
  if (!text.includes('\t') || tabsAfterMarks(text)) return true;
  const bare = (s: string) => s.replace(/\s+/g, '');
  const items = new Set<string>();
  const page = new DOMParser().parseFromString(html, 'text/html');
  const walk = page.createTreeWalker(page, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let line = '';
  const done = () => { if (line) items.add(line); line = ''; };
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { // bounded: each node of the copied page once
    if (n.nodeType === Node.ELEMENT_NODE) { if (/^(?:P|LI|UL|OL|DIV|BR|PRE)$/.test(n.nodeName)) done(); }
    else if (inList(n.parentElement)) line += bare(n.nodeValue ?? '');
  }
  done();
  return text.split(/\r?\n/).some((l) => l.includes('\t') && (items.has(bare(l)) || items.has(bare(l.slice(l.indexOf('\t'))))));
}

/** Whether an element is in an item of a list, a web page's or Word's. */
const inList = (el: Element | null): boolean => !!el?.closest('li') || /mso-list\s*:\s*l\d/i.test(el?.closest('p')?.getAttribute('style') ?? '');

/**
 * A table from what's on the clipboard: an HTML table if there is one, else tab-separated text; null for a
 * single cell or none, or for a list, whose plain text has a tab after each bullet or number.
 */
export function pastedTable(html: string | null | undefined, text: string | null | undefined): PastedRows | null {
  const rows = (html ? parseHtmlTable(html) : null) ?? (text && !(html && holdsList(html) && listText(html, text)) ? parseTextTable(text) : null);
  if (!rows) return null;
  const left = leftOutNote(html);
  if (left) objectsLeftOut.set(rows, left);
  const cells = rows.reduce((n, r) => n + r.length, 0);
  return cells >= 2 ? rows : null;
}

/**
 * Structure text that may have a tab in it, read as a structure rather than as cells: a molfile or
 * SD record, an RXN file ($RXN first), or a CXSMILES or reaction SMILES whose |…| extras follow a
 * tab (CTfile formats; ChemAxon's CXSMILES).
 */
export function isStructureText(text: string): boolean {
  const t = text.replace(/\r\n?/g, '\n');
  if (/^\$RXN\b/.test(t.trimStart()) && /^M {2}END\b/m.test(t)) return true;
  return hasMolfile(t) || !!cxSmiles(t) || isReactionSmiles(t);
}

/**
 * Whether text holds a whole molfile: a counts line (numbers, with V2000 or V3000 at its end in all
 * but old files) with the three header lines before it, followed by an atom line (or the V3000
 * block, or M  END for no atoms), and an M  END line after it (CTfile formats). Wherever it starts:
 * a blank line or other text before it is allowed. `cell`: a table cell's text, whose blank lines
 * and runs of spaces HTML may have collapsed (M END, no header lines needed).
 */
export function hasMolfile(text: string, cell = false): boolean {
  const end = cell ? /^M +END\b/ : /^M {2}END\b/;
  if (!(cell ? /^M +END\b/m : /^M {2}END\b/m).test(text)) return false;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = cell ? 0 : 3; i < lines.length - 1; i++) {
    // (a counts line with a damaged bond count, " 3 2x", is still one, as the molfile reader takes it; review of PR #1085)
    if (!/^ *\d+ *\d+[\d ]*(?:V[23]000)? *$/.test(lines[i]) && !/^[ \d]{3}.{3}[\d ]*V2000 *$/.test(lines[i])) continue;
    const next = lines[i + 1];
    if (!/^ *-?\d+\.\d+ +-?\d+\.\d+ +-?\d+\.\d+ +\S/.test(next) && !(cell ? /^M +(?:V30|END)\b/ : /^M {2}(?:V30|END)\b/).test(next)) continue;
    for (let k = i + 1; k < lines.length; k++) if (end.test(lines[k])) return true;
    return false;
  }
  return false;
}

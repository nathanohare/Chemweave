// The picture an embedded object shows (Insert > Document > Object): the cells of a workbook, the first
// page of a PDF, a picture file itself, or an icon with the file's name for anything else
// (and whenever the person asks for the icon).

import { xmlChars } from '../io/xml';
import { cssFamily } from './css-string';
import { dataUrl, imageSize, pictureMime } from './images';
import { cutPieces, showsChem, turnedLine } from '../sheet/cell-text';
import { looksOf, lookPieces, runsOf, type RunLook } from '../sheet/rich-text';
import type { Value } from '../sheet/values';
import { shownBorders, type CellStyle, type Workbook } from '../sheet/workbook';
import { formatValue, numberFitting, numberWrapping, TOO_LARGE, turnedNumber, turnedPlace, wrapWords } from '../sheet/numfmt';
import { themeOf } from '../sheet/themes';
import { cellMarks, type SparkLimitsKept } from '../sheet/print-marks';
import { documentMeasure } from '../text/font-measure';
import type { Measure } from '../text/layout';
import { arialWidth } from '../text-metrics';

/** A picture for a document: its data URL and its size in points (`px` its pixels, for bitmaps). */
export interface ObjectPicture { src: string; w: number; h: number; px?: { w: number; h: number } }

const esc = (s: string) => xmlChars(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const svgUrl = (svg: string) => dataUrl(new TextEncoder().encode(svg), 'image/svg+xml');

/** The extension of a file name, in lower case. */
function extOf(name: string): string {
  return /\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? '';
}

/**
 * Whether a file shows its contents (otherwise it shows as an icon). Given its bytes, a picture is
 * told as objectPicture tells it, by what the bytes are and whether their size can be read, so a
 * .tif holding a PNG shows its contents and a .png holding a TIFF an icon.
 */
export function showsContents(name: string, bytes?: Uint8Array): boolean {
  const ext = extOf(name);
  if (ext === 'xlsx' || ext === 'xlsm' || ext === 'pdf') return true;
  const mime = pictureMime(name, bytes ?? new Uint8Array(0));
  if (bytes) return !!mime && !!imageSize(bytes, mime);
  // (a TIFF picture can't be read here: it is shown as an icon, objectPicture)
  return !!mime && mime !== 'image/tiff';
}

/**
 * The picture for a file: its contents where we can show them, else (or when `icon` is set)
 * its icon. `readBook` reads a workbook (the app's Excel reader), its text measured with `measure`; `pdfPage` draws a PDF's first page.
 */
export async function objectPicture(
  name: string, bytes: Uint8Array, icon: boolean,
  deps: { readBook?(bytes: Uint8Array): Promise<Workbook>; pdfPage?(bytes: Uint8Array): Promise<ObjectPicture | null>; /** How the cells' text is measured (the app gives the screen's fonts). */ measure?: Measure } = {},
): Promise<ObjectPicture> {
  if (!icon) {
    const ext = extOf(name);
    try {
      if ((ext === 'xlsx' || ext === 'xlsm') && deps.readBook) {
        const pic = cellsPicture(await deps.readBook(bytes), deps.measure);
        if (pic) return pic;
      }
      if (ext === 'pdf' && deps.pdfPage) {
        const pic = await deps.pdfPage(bytes);
        if (pic) return pic;
      }
      const mime = pictureMime(name, bytes);
      const px = mime ? imageSize(bytes, mime) : null;
      if (mime && px) return { src: dataUrl(bytes, mime), w: px.w * 0.75, h: px.h * 0.75, px };
    } catch { /* not readable: its icon */ }
  }
  return iconPicture(name);
}

/** An icon for a file: a page with its kind on a band, and its name underneath (as Word's Display as Icon shows it). */
export function iconPicture(name: string): ObjectPicture {
  const ext = extOf(name).toUpperCase().slice(0, 4) || 'FILE';
  const colour = /^XLS/.test(ext) ? '#1d6f42' : /^DOC/.test(ext) ? '#2b579a' : /^PPT/.test(ext) ? '#c4472b' : ext === 'PDF' ? '#b30b00' : '#5f6b7a';
  const shown = name.length > 28 ? name.slice(0, 25) + '…' : name;
  const w = Math.max(72, Math.min(160, shown.length * 5.6 + 8)), h = 70;
  const x = w / 2 - 15;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<path d="M${x} 2h22l8 8v36h-30z" fill="#fff" stroke="#8a94a3" stroke-width="1"/><path d="M${x + 22} 2v8h8" fill="none" stroke="#8a94a3" stroke-width="1"/>` +
    `<rect x="${x - 4}" y="24" width="30" height="12" rx="1.5" fill="${colour}"/>` +
    `<text x="${x + 11}" y="33" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#fff" text-anchor="middle">${esc(ext)}</text>` +
    `<text x="${w / 2}" y="62" font-family="Arial, sans-serif" font-size="9" fill="#222" text-anchor="middle">${esc(shown)}</text></svg>`;
  return { src: svgUrl(svg), w, h };
}

type LookPart = ReturnType<typeof lookPieces>[number];
const MAX_ROWS = 40, MAX_COLS = 15;
/** The most characters of the picture's cells looked at for bold, raised or lowered parts, and the most such parts drawn: the largest cells of a real sheet have a few hundred characters. */
const MAX_LOOK_CHARS = 200_000, MAX_LOOK_PARTS = 20_000;
const COL_PX = 64, ROW_PX = 20;
/** The tallest a row can be (Excel's 409 points). */
const MAX_ROW_PX = 546;

/** Text widths where the screen's aren't given: published ones, and Calibri's from Arial's (its digits are 0.507 em wide, Arial's 0.556). */
const plainMeasure: Measure = documentMeasure((text, size, family, style) => arialWidth(text, size, /bold/.test(style)) * (/calibri|carlito/i.test(family) ? 0.507 / 0.556 : 1));

/** The cells in use on a workbook's active sheet (up to 40 rows and 15 columns), drawn as Excel shows them, with the gridlines unless they are turned off. */
export function cellsPicture(book: Workbook, measure: Measure = plainMeasure): ObjectPicture | null {
  const s = book.sheets[book.active] ?? book.sheets[0];
  if (!s) return null;
  // (as far as the cells in use, and the sparklines, which can stand in empty cells beside or below them)
  const used = { ...(s.usedRange() ?? { r2: -1, c2: -1 }) };
  for (const g of s.sparklines) for (const it of g.items) if (it.row < MAX_ROWS && it.col < MAX_COLS) { used.r2 = Math.max(used.r2, it.row); used.c2 = Math.max(used.c2, it.col); }
  if (used.r2 < 0 || used.c2 < 0) return null;
  const rows = Math.min(used.r2, MAX_ROWS - 1) + 1, cols = Math.min(used.c2, MAX_COLS - 1) + 1;
  const xs = [0], ys = [0];
  for (let c = 0; c < cols; c++) xs.push(xs[c] + (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? COL_PX));
  const sizeOf = (st: CellStyle | undefined) => (st?.size ?? 11) * (96 / 72);
  const lineOf = (st: CellStyle | undefined) => Math.round(sizeOf(st) * 1.22);
  /** A cell's font, the theme's body font where it has none, as in the grid. */
  const body = book.theme ? themeOf(book.theme).minor : 'Calibri';
  const familyOf = (st: CellStyle | undefined) => `${cssFamily(st?.font || body)}, Carlito, Arial, sans-serif`;
  // (a cell set to Subscript or Superscript is smaller)
  const widthIn = (st: CellStyle | undefined) => (t: string) => measure(t, sizeOf(st) * (st?.pos ? 0.7 : 1), familyOf(st), `${st?.italic ? 'italic ' : ''}${st?.bold ? 'bold ' : ''}`);
  const padOf = (st: CellStyle | undefined, align: string) => 3 + (align === 'center' ? 0 : 9 * (st?.indent ?? 0));
  const wrapped = new Map<string, string[]>();
  /** The lines of a cell with Wrap Text on, `w` wide. */
  const linesIn = (text: string, st: CellStyle | undefined, w: number) => {
    // (kept: the row's height and the drawing need the same lines)
    const key = JSON.stringify([w, st?.font, st?.size, st?.bold, st?.italic, st?.pos, text]);
    let got = wrapped.get(key);
    if (!got) wrapped.set(key, got = wrapWords(text, w, widthIn(st), true));
    return got;
  };
  /** The same of a cell that may hold a number, broken only as the grid breaks one (a date between its words). */
  const linesOf = (v: Value, text: string, st: CellStyle | undefined, w: number) => linesIn(typeof v === 'number' ? numberWrapping(v, text, st?.numFmt, w, widthIn(st)) : text, st, w);
  // (a row with no height of its own is as tall as its wrapped or turned text)
  const fitted = (r: number) => {
    let h = ROW_PX;
    for (let c = 0; c < cols; c++) {
      const st = s.shownStyleAt(r, c);
      if (st?.rotate && !s.mergeAt(r, c)) {
        const text = turnedLine(s.shownText(r, c)), a = (st.rotate * Math.PI) / 180, line = lineOf(st);
        if (text) h = Math.max(h, (st.rotate === 255 ? [...text].length * line : Math.abs(widthIn({ ...st, pos: undefined })(text) * Math.sin(a)) + Math.abs(line * Math.cos(a))) + 6);
      }
      if (st?.wrap && !st.rotate && xs[c + 1] > xs[c] && !s.mergeAt(r, c) && s.shownText(r, c)) h = Math.max(h, linesOf(s.value(r, c), s.shownText(r, c), st, xs[c + 1] - xs[c] - 2 * padOf(st, st.align ?? 'left')).length * lineOf(st) + 4);
    }
    return Math.min(h, MAX_ROW_PX);
  };
  for (let r = 0; r < rows; r++) ys.push(ys[r] + (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? s.fittedRows.get(r) ?? fitted(r)));
  const W = xs[cols], H = ys[rows];
  if (W <= 0 || H <= 0) return null;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>`];
  // a merged block is drawn as one cell, its anchor's (the top-left), spanning the cells of the block shown
  const blockAt = (r: number, c: number) => {
    const m = s.mergeAt(r, c);
    return m ? { r1: m.r1, c1: m.c1, r2: Math.min(m.r2, rows - 1), c2: Math.min(m.c2, cols - 1) } : null;
  };
  const sameBlock = (r: number, c: number, r2: number, c2: number) => {
    const m = s.mergeAt(r, c);
    return !!m && m === s.mergeAt(r2, c2);
  };
  // gridlines, left out inside merged blocks and round cells with a fill, and altogether when they are turned off
  const lines: string[] = [], runOver = new Set<string>();
  const grid = s.viewOpts?.gridlines !== false;
  const filledIn = (r: number, c: number) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return false;
    const m = s.mergeAt(r, c);
    return !!s.shownStyleAt(m ? m.r1 : r, m ? m.c1 : c)?.fill;
  };
  const plain = Array.from({ length: grid ? rows : 0 }, (_, r) => Array.from({ length: cols }, (_x, c) => !filledIn(r, c)));
  const bare = (r: number, c: number) => plain[r]?.[c] ?? true;
  const fills: string[] = [], texts: string[] = [], borders: string[] = [], clips: string[] = [];
  const limits: SparkLimitsKept = new Map();
  // (how many characters may still be looked at for the look of their parts, and how many parts drawn, before the rest is drawn as plain text)
  let lookChars = MAX_LOOK_CHARS, lookParts = MAX_LOOK_PARTS;
  /** Does a cell stop text running into it: it shows something, or is in a merged block? */
  const filled = (r: number, cc: number) => s.shownText(r, cc) !== '' || !!s.mergeAt(r, cc);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const block = blockAt(r, c);
      if (block && (block.r1 !== r || block.c1 !== c)) continue;
      const c2 = block ? block.c2 : c, r2 = block ? block.r2 : r;
      const left = xs[c], right = xs[c2 + 1], top = ys[r], bottom = ys[r2 + 1];
      const cw = right - left, ch = bottom - top;
      if (cw <= 0 || ch <= 0) continue;
      const st = s.shownStyleAt(r, c), edges = shownBorders(s, r, c);
      if (st?.fill) fills.push(`<rect x="${left}" y="${top}" width="${cw}" height="${ch}" fill="${esc(st.fill)}"/>`);
      for (const [side, d] of [['top', `M${left} ${top + 0.5}h${cw}`], ['bottom', `M${left} ${bottom < H ? bottom + 0.5 : H - 0.5}h${cw}`], ['left', `M${left + 0.5} ${top}v${ch}`], ['right', `M${right < W ? right + 0.5 : W - 0.5} ${top}v${ch}`]] as const) {
        const b = edges?.[side];
        if (b) borders.push(`<path d="${d}" stroke="${esc(b.color ?? '#000')}" stroke-width="${b.style === 'thick' ? 3 : b.style === 'medium' ? 2 : 1}"/>`);
      }
      // conditional formatting's data bar or icon, and a sparkline (ids of their own for each cell)
      const marks = cellMarks(s, r, c, cw, ch, limits).replace(/(id="|url\(#)/g, `$1m${r}_${c}`);
      if (marks) fills.push(`<svg x="${left}" y="${top}" width="${cw}" height="${ch}">${marks}</svg>`);
      if (s.condLook(r, c)?.hideValue) continue; // (Show Bar Only, Show Icon Only)
      const v = s.value(r, c);
      const shown = formatValue(v, st?.numFmt);
      let text = shown.text;
      if (!text) continue;
      const align = st?.align ?? shown.align;
      const size = sizeOf(st), lineH = lineOf(st), pad = padOf(st, align), widthOf = widthIn(st?.rotate ? { ...st, pos: undefined } : st);
      const x = align === 'right' ? right - pad : align === 'center' ? (left + right) / 2 : left + pad;
      const deco = [st?.underline ? 'underline' : '', st?.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      const look = `${st?.bold ? ' font-weight="bold"' : ''}${st?.italic ? ' font-style="italic"' : ''}${deco ? ` text-decoration="${deco}"` : ''}`;
      const face = `font-family="${esc(familyOf(st))}" font-size="${size.toFixed(2)}" fill="${esc(shown.color ?? st?.color ?? '#000')}"`;
      const clip = `clip-path="url(#k${r}_${c})"`;
      const clipTo = (x1: number, x2: number) => clips.push(`<clipPath id="k${r}_${c}"><rect x="${x1}" y="${top}" width="${x2 - x1}" height="${ch}"/></clipPath>`);
      if (st?.rotate) {
        // turned text stays in its cell: at an angle, or stacked a letter to a line (255)
        clipTo(left, right);
        text = turnedLine(text);
        const cell = { w: cw, h: ch, line: lineH, size, pad, align, valign: st.valign };
        const isNumber = typeof v === 'number' && text !== TOO_LARGE.text;
        if (isNumber) text = turnedNumber(v, text, st.numFmt, st.rotate, cell, widthOf);
        const stacked = st.rotate === 255;
        const rows1 = stacked ? [...text] : [text];
        const a = stacked ? 0 : st.rotate, tw = stacked ? lineH : widthOf(text), th = rows1.length * lineH;
        const at = turnedPlace(st.rotate, tw, rows1.length, cell), cx = left + at.x, cy = top + at.y;
        // (nor cut where the picture is drawn in a wider font than was measured: the width it has is said)
        const fit = isNumber && !stacked && tw > 0 ? ` textLength="${tw.toFixed(2)}" lengthAdjust="spacingAndGlyphs"` : '';
        const words = rows1.map((line, i) => `<text x="${cx}" y="${cy - th / 2 + i * lineH + lineH * 0.78}" ${face} text-anchor="middle"${look}${fit}${a ? ` transform="rotate(${-a} ${cx} ${cy})"` : ''}>${esc(line)}</text>`);
        texts.push(`<g ${clip}>${words.join('')}</g>`);
        continue;
      }
      // part of the text bold, red or raised, and the numbers of a formula lowered, as the grid shows them
      const runs = typeof v === 'string' ? runsOf(s.cell(r, c)) : undefined, own = runs && runs.map((q) => q.text).join('') === text ? runs : undefined;
      const chem = typeof v === 'string' && showsChem(st?.chem, v, book.autoChem, runs);
      const split = (own || chem) && text.length <= lookChars ? lookPieces(text, { ...st, chem }, looksOf(text, own)) : null;
      // (a cell past what is left is drawn plain, and leaves the room to those after it)
      const parts = split && split.length <= lookParts ? split : null;
      if (split) lookChars -= text.length;
      if (parts) lookParts -= parts.length;
      /** The parts of one line of the text, which starts at `from` in it (a number's or a date's as it is fitted to its cell). */
      const lineParts = (line: string, from: number) => (parts ? cutPieces(parts, from, line.length) : st?.pos ? lookPieces(line, { ...st, chem: false }, []) : null);
      const faceOf = ({ bold, italic, font, size: pt, pos }: RunLook): CellStyle => ({ bold, italic, font, size: (pt ?? 11) * (pos === 'sub' || pos === 'sup' ? 0.7 : 1) });
      const spans = (line: LookPart[]) => {
        let down = 0;
        return line.map(({ text: t, look: l }) => {
          const px = sizeOf(l), dy = l.pos === 'sub' ? px * 0.25 : l.pos === 'sup' ? -px * 0.38 : 0, by = dy - down, f = faceOf(l);
          down = dy;
          const under = [l.underline ? 'underline' : '', l.strike ? 'line-through' : ''].filter(Boolean).join(' ');
          return `<tspan${by ? ` dy="${by.toFixed(2)}"` : ''} font-family="${esc(familyOf(f))}" font-size="${sizeOf(f).toFixed(2)}"${l.bold ? ' font-weight="bold"' : ''}${l.italic ? ' font-style="italic"' : ''}${under ? ` text-decoration="${under}"` : ''}${l.color && l.color !== st?.color ? ` fill="${esc(l.color)}"` : ''}>${esc(t)}</tspan>`;
        }).join('');
      };
      const anchorOf = (inParts: boolean) => `text-anchor="${align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start'}"${inParts ? '' : look} ${clip}`, anchor = anchorOf(false);
      /** A line of the text at a baseline. */
      const lineAt = (line: string, from: number, base: number, fit = '') => { const own1 = lineParts(line, from); return `<text x="${x}" y="${base}" ${face} ${own1 ? anchorOf(true) : anchor}${fit}>${own1 ? spans(own1) : esc(line)}</text>`; };
      const rowsOf = st?.wrap ? linesOf(v, text, st, cw - 2 * pad) : [];
      // (a number on one line is fitted below)
      if (st?.wrap && (typeof v !== 'number' || rowsOf.length > 1)) {
        clipTo(left, right);
        const y0 = st.valign === 'top' ? top + 2 : st.valign === 'middle' ? (top + bottom - rowsOf.length * lineH) / 2 : bottom - rowsOf.length * lineH - 2;
        // (only the lines the cell shows, not those of a long text above or below it)
        let at = 0;
        rowsOf.forEach((line, i) => {
          // (where the line is in the text, for the look of its parts)
          const y = y0 + i * lineH, from = Math.max(at, text.indexOf(line, at));
          at = from + line.length;
          if (line && y + lineH > top && y < bottom) texts.push(lineAt(line, from, y + lineH * 0.78));
        });
        continue;
      }
      // a number too wide for its column: fewer decimals (General), else #### as in Excel, never cut
      let fit = '';
      // (an error a number shows as, too large for its percent format, is no number: cut where it doesn't fit, as in the grid)
      if (typeof v === 'number' && text !== TOO_LARGE.text) {
        const room = cw - 2 * pad;
        text = numberFitting(v, text, st?.numFmt, room, widthOf);
        // (nor cut where the picture is drawn in a wider font than was measured: the width it has is said)
        const tw = widthOf(text);
        if (tw > 0.85 * room && room > 0) fit = ` textLength="${Math.min(tw, room).toFixed(2)}" lengthAdjust="spacingAndGlyphs"`;
      }
      // (room under the baseline for what is lowered, a formula's numbers, as the grid leaves it)
      const low = (lineParts(text, 0) ?? []).reduce((n, { text: t, look: l }) => (l.pos === 'sub' ? Math.max(n, sizeOf(l) * (0.26 + (/[gjpqy,;()[\]{}Q|_/@]/.test(t) ? 0.17 : 0))) : n), 0);
      const under = Math.max(4, low + 1), y = st?.valign === 'top' ? top + size : st?.valign === 'middle' ? Math.min((top + bottom) / 2 + size * 0.35, bottom - (low ? under : 0)) : bottom - under;
      // text runs on over empty cells beside it, as in Excel, up to the first filled one (numbers,
      // and the text of a merged block, always stay in their cell)
      let from = c, to = c2;
      if (typeof v !== 'number' && !block && !st?.wrap) {
        if (align !== 'right') while (to + 1 < cols && !filled(r, to + 1)) to++;
        if (align !== 'left') while (from > 0 && !filled(r, from - 1)) from--;
      }
      clipTo(xs[from], xs[to + 1]);
      if (grid && (from < c || to > c)) {
        const own1 = lineParts(text, 0), tw = own1 ? own1.reduce((n, p) => n + widthIn(faceOf(p.look))(p.text), 0) : widthOf(text);
        const start = align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x, end = start + tw + 1;
        // (a cell with a bar, an icon or a sparkline keeps its lines)
        const drawnIn = (k: number) => !!cellMarks(s, r, k, xs[k + 1] - xs[k], ch, limits);
        for (let k = c + 1; k <= to && xs[k] < end; k++) if (!drawnIn(k)) runOver.add(`${r} ${k}`);
        for (let k = c; k > from && xs[k] > start - 1; k--) if (!drawnIn(k - 1)) runOver.add(`${r} ${k}`);
      }
      texts.push(lineAt(text, 0, y, fit));
    }
  }
  // (none under text that runs on into the next cells, as in the grid)
  if (grid) for (let c = 0; c <= cols; c++) {
    for (let r = 0; r < rows; r++) if (bare(r, c - 1) && bare(r, c) && (c === 0 || c === cols || !sameBlock(r, c - 1, r, c)) && !runOver.has(`${r} ${c}`)) lines.push(`M${xs[c] + 0.5} ${ys[r]}V${ys[r + 1]}`);
  }
  if (grid) for (let r = 0; r <= rows; r++) {
    for (let c = 0; c < cols; c++) if (bare(r - 1, c) && bare(r, c) && (r === 0 || r === rows || !sameBlock(r - 1, c, r, c))) lines.push(`M${xs[c]} ${ys[r] + 0.5}H${xs[c + 1]}`);
  }
  out.push(clips.length ? `<defs>${clips.join('')}</defs>` : '', lines.length ? `<path d="${lines.join('')}" stroke="#d4d4d4" stroke-width="1" fill="none"/>` : '', ...fills, ...borders, ...texts, '</svg>');
  return { src: svgUrl(out.join('')), w: W * 0.75, h: H * 0.75 };
}

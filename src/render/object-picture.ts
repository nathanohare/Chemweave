// The picture an embedded object shows (Insert > Document > Object): the cells of a workbook, the first
// page of a PDF, a picture file itself, or an icon with the file's name for anything else
// (and whenever the person asks for the icon).

import { cssFamily } from './css-string';
import { dataUrl, imageSize, pictureMime } from './images';
import type { CellStyle, Workbook } from '../sheet/workbook';
import { formatValue, generalFitting, turnedNumber } from '../sheet/numfmt';
import { cellMarks } from '../sheet/print-marks';
import { documentMeasure } from '../text/font-measure';
import type { Measure } from '../text/layout';
import { arialWidth } from '../text-metrics';

/** A picture for a document: its data URL and its size in points (`px` its pixels, for bitmaps). */
export interface ObjectPicture { src: string; w: number; h: number; px?: { w: number; h: number } }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

const MAX_ROWS = 40, MAX_COLS = 15;
const COL_PX = 64, ROW_PX = 20;
/** The tallest a row can be (Excel's 409 points). */
const MAX_ROW_PX = 546;

/** Text widths where the screen's aren't given: published ones, and Calibri's from Arial's (its digits are 0.507 em wide, Arial's 0.556). */
const plainMeasure: Measure = documentMeasure((text, size, family, style) => arialWidth(text, size, /bold/.test(style)) * (/calibri|carlito/i.test(family) ? 0.507 / 0.556 : 1));

/**
 * A cell's text broken into lines that fit a width, at spaces (inside a word only when it is wider
 * than that by itself). Each line measures only about as much text as fits in it, so a long text
 * without spaces (a sequence, a SMILES) takes time by its length, not its square.
 */
function wrapCell(text: string, width: number, widthOf: (t: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r\n|\r|\n/)) {
    let at = 0, guess = 8;
    do { // bounded: each turn takes at least one character
      const rest = para.length - at;
      const fits = (n: number) => widthOf(para.slice(at, at + n).trimEnd()) <= width;
      // the most characters that fit: about as many as in the line before, more while they do, then halving between
      let lo = 0, hi = Math.min(guess, rest);
      while (lo < hi && fits(hi)) { lo = hi; hi = Math.min(rest, hi * 2); }
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
      let end = lo;
      if (lo < rest) {
        while (end > 0 && !/\s/.test(para[at + end - 1])) end--;
        // (no space to break at: inside the word, not between the two halves of a letter of two code units)
        if (!end) end = Math.max(1, lo);
        if (/^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(para.slice(at + end - 1, at + end + 1))) end += end > 1 ? -1 : 1;
      }
      out.push(para.slice(at, at + end).trimEnd());
      at += end;
      guess = end + 8;
    } while (at < para.length);
  }
  return out;
}

/** The cells in use on a workbook's active sheet (up to 40 rows and 15 columns), drawn as Excel shows them, with the gridlines unless they are turned off. */
export function cellsPicture(book: Workbook, measure: Measure = plainMeasure): ObjectPicture | null {
  const s = book.sheets[book.active] ?? book.sheets[0];
  const used = s?.usedRange();
  if (!s || !used) return null;
  const rows = Math.min(used.r2, MAX_ROWS - 1) + 1, cols = Math.min(used.c2, MAX_COLS - 1) + 1;
  const xs = [0], ys = [0];
  for (let c = 0; c < cols; c++) xs.push(xs[c] + (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? COL_PX));
  const sizeOf = (st: CellStyle | undefined) => (st?.size ?? 11) * (96 / 72);
  const lineOf = (st: CellStyle | undefined) => Math.round(sizeOf(st) * 1.22);
  const widthIn = (st: CellStyle | undefined) => (t: string) => measure(t, sizeOf(st), `${cssFamily(st?.font || 'Calibri')}, Carlito, Arial, sans-serif`, `${st?.italic ? 'italic ' : ''}${st?.bold ? 'bold ' : ''}`);
  const padOf = (st: CellStyle | undefined, align: string) => 3 + (align === 'center' ? 0 : 9 * (st?.indent ?? 0));
  const wrapped = new Map<string, string[]>();
  /** The lines of a cell with Wrap Text on, `w` wide (a number is never wrapped). */
  const linesIn = (text: string, st: CellStyle | undefined, w: number) => {
    // (kept: the row's height and the drawing need the same lines)
    const key = JSON.stringify([w, st?.font, st?.size, st?.bold, st?.italic, text]);
    let got = wrapped.get(key);
    if (!got) wrapped.set(key, got = wrapCell(text, w, widthIn(st)));
    return got;
  };
  // (a row with no height of its own is as tall as its wrapped or turned text)
  const fitted = (r: number) => {
    let h = ROW_PX;
    for (let c = 0; c < cols; c++) {
      const st = s.shownStyleAt(r, c);
      if (st?.rotate && !s.mergeAt(r, c)) {
        const text = s.shownText(r, c), a = (st.rotate * Math.PI) / 180, line = lineOf(st);
        if (text) h = Math.max(h, (st.rotate === 255 ? [...text].length * line : Math.abs(widthIn(st)(text) * Math.sin(a)) + Math.abs(line * Math.cos(a))) + 6);
      }
      if (st?.wrap && !st.rotate && xs[c + 1] > xs[c] && !s.mergeAt(r, c) && typeof s.value(r, c) === 'string') h = Math.max(h, linesIn(s.shownText(r, c), st, xs[c + 1] - xs[c] - 2 * padOf(st, st.align ?? 'left')).length * lineOf(st) + 4);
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
  const lines: string[] = [];
  const grid = s.viewOpts?.gridlines !== false;
  const filledIn = (r: number, c: number) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return false;
    const m = s.mergeAt(r, c);
    return !!s.shownStyleAt(m ? m.r1 : r, m ? m.c1 : c)?.fill;
  };
  const plain = Array.from({ length: grid ? rows : 0 }, (_, r) => Array.from({ length: cols }, (_x, c) => !filledIn(r, c)));
  const bare = (r: number, c: number) => plain[r]?.[c] ?? true;
  if (grid) for (let c = 0; c <= cols; c++) {
    for (let r = 0; r < rows; r++) if (bare(r, c - 1) && bare(r, c) && (c === 0 || c === cols || !sameBlock(r, c - 1, r, c))) lines.push(`M${xs[c] + 0.5} ${ys[r]}V${ys[r + 1]}`);
  }
  if (grid) for (let r = 0; r <= rows; r++) {
    for (let c = 0; c < cols; c++) if (bare(r - 1, c) && bare(r, c) && (r === 0 || r === rows || !sameBlock(r - 1, c, r, c))) lines.push(`M${xs[c]} ${ys[r] + 0.5}H${xs[c + 1]}`);
  }
  const fills: string[] = [], texts: string[] = [], borders: string[] = [], clips: string[] = [];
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
      const st = s.shownStyleAt(r, c);
      if (st?.fill) fills.push(`<rect x="${left}" y="${top}" width="${cw}" height="${ch}" fill="${esc(st.fill)}"/>`);
      for (const [side, d] of [['top', `M${left} ${top + 0.5}h${cw}`], ['bottom', `M${left} ${bottom + 0.5}h${cw}`], ['left', `M${left + 0.5} ${top}v${ch}`], ['right', `M${right + 0.5} ${top}v${ch}`]] as const) {
        const b = st?.borders?.[side];
        if (b) borders.push(`<path d="${d}" stroke="${esc(b.color ?? '#000')}" stroke-width="${b.style === 'thick' ? 3 : b.style === 'medium' ? 2 : 1}"/>`);
      }
      // conditional formatting's data bar or icon, and a sparkline (ids of their own for each cell)
      const marks = cellMarks(s, r, c, cw, ch).replace(/(id="|url\(#)/g, `$1m${r}_${c}`);
      if (marks) fills.push(`<svg x="${left}" y="${top}" width="${cw}" height="${ch}">${marks}</svg>`);
      if (s.condLook(r, c)?.hideValue) continue; // (Show Bar Only, Show Icon Only)
      const v = s.value(r, c);
      const shown = formatValue(v, st?.numFmt);
      let text = shown.text;
      if (!text) continue;
      const align = st?.align ?? shown.align;
      const size = sizeOf(st), lineH = lineOf(st), pad = padOf(st, align), widthOf = widthIn(st);
      const x = align === 'right' ? right - pad : align === 'center' ? (left + right) / 2 : left + pad;
      const deco = [st?.underline ? 'underline' : '', st?.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      const look = `${st?.bold ? ' font-weight="bold"' : ''}${st?.italic ? ' font-style="italic"' : ''}${deco ? ` text-decoration="${deco}"` : ''}`;
      const face = `font-family="${esc(cssFamily(st?.font || 'Calibri'))}, Carlito, Arial, sans-serif" font-size="${size.toFixed(2)}" fill="${esc(shown.color ?? st?.color ?? '#000')}"`;
      const clip = `clip-path="url(#k${r}_${c})"`;
      const clipTo = (x1: number, x2: number) => clips.push(`<clipPath id="k${r}_${c}"><rect x="${x1}" y="${top}" width="${x2 - x1}" height="${ch}"/></clipPath>`);
      if (st?.rotate) {
        // turned text stays in its cell: at an angle, or stacked a letter to a line (255)
        clipTo(left, right);
        text = text.replace(/\s*\n/g, ' ');
        if (typeof v === 'number') text = turnedNumber(v, text, st.numFmt, st.rotate, { w: cw, h: ch, line: lineH }, widthOf);
        const stacked = st.rotate === 255;
        const rows1 = stacked ? [...text] : [text];
        const a = stacked ? 0 : (st.rotate * Math.PI) / 180;
        const tw = stacked ? lineH : widthOf(text), th = rows1.length * lineH;
        const bw = Math.abs(tw * Math.cos(a)) + Math.abs(th * Math.sin(a)), bh = Math.abs(tw * Math.sin(a)) + Math.abs(th * Math.cos(a));
        const cx = align === 'left' ? left + pad + bw / 2 : align === 'center' ? x : right - pad - bw / 2;
        const cy = st.valign === 'top' ? top + 2 + bh / 2 : st.valign === 'middle' ? (top + bottom) / 2 : bottom - 2 - bh / 2;
        const words = rows1.map((line, i) => `<text x="${cx}" y="${cy - th / 2 + i * lineH + lineH * 0.78}" ${face} text-anchor="middle"${look}${a ? ` transform="rotate(${-st.rotate!} ${cx} ${cy})"` : ''}>${esc(line)}</text>`);
        texts.push(`<g ${clip}>${words.join('')}</g>`);
        continue;
      }
      const anchor = `text-anchor="${align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start'}"${look} ${clip}`;
      if (st?.wrap && typeof v !== 'number') {
        clipTo(left, right);
        const rowsOf = linesIn(text, st, cw - 2 * pad);
        const y0 = st.valign === 'top' ? top + 2 : st.valign === 'middle' ? (top + bottom - rowsOf.length * lineH) / 2 : bottom - rowsOf.length * lineH - 2;
        // (only the lines the cell shows, not those of a long text above or below it)
        rowsOf.forEach((line, i) => { const y = y0 + i * lineH; if (line && y + lineH > top && y < bottom) texts.push(`<text x="${x}" y="${y + lineH * 0.78}" ${face} ${anchor}>${esc(line)}</text>`); });
        continue;
      }
      // a number too wide for its column: fewer decimals (General), else #### as in Excel, never cut
      let fit = '';
      if (typeof v === 'number') {
        const room = cw - 4 - (pad - 3), fits = (t: string) => widthOf(t) <= room;
        if (!fits(text)) text = (!st?.numFmt || /^general$/i.test(st.numFmt) ? generalFitting(v, fits) : null) ?? '#'.repeat(Math.max(1, Math.floor(room / Math.max(1, widthOf('#')))));
        // (nor cut where the picture is drawn in a wider font than was measured: the width it has is said)
        const tw = widthOf(text);
        if (tw > 0.85 * room && room > 0) fit = ` textLength="${Math.min(tw, room).toFixed(2)}" lengthAdjust="spacingAndGlyphs"`;
      }
      const y = st?.valign === 'top' ? top + size : st?.valign === 'middle' ? (top + bottom) / 2 + size * 0.35 : bottom - 4;
      // text runs on over empty cells beside it, as in Excel, up to the first filled one (numbers,
      // and the text of a merged block, always stay in their cell)
      let from = c, to = c2;
      if (typeof v !== 'number' && !block) {
        if (align !== 'right') while (to + 1 < cols && !filled(r, to + 1)) to++;
        if (align !== 'left') while (from > 0 && !filled(r, from - 1)) from--;
      }
      clipTo(xs[from], xs[to + 1]);
      texts.push(`<text x="${x}" y="${y}" ${face} ${anchor}${fit}>${esc(text)}</text>`);
    }
  }
  out.push(clips.length ? `<defs>${clips.join('')}</defs>` : '', lines.length ? `<path d="${lines.join('')}" stroke="#d4d4d4" stroke-width="1" fill="none"/>` : '', ...fills, ...borders, ...texts, '</svg>');
  return { src: svgUrl(out.join('')), w: W * 0.75, h: H * 0.75 };
}

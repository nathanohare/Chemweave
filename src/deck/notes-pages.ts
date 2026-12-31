// Notes pages and handouts (View > Notes Page, Notes Master, Handout Master): where the slide's
// picture, its notes and the header, date, footer and page number go on the page, as
// PowerPoint lays them out (7.5 × 10 inches, the slide in the top half, the notes under it), and
// the masters as PowerPoint's own notes master and handout master parts.

import type { Master, NotesHF, SlideSize } from './deck';
import { xmlChars } from '../io/xml';
import { dateText, notesFooterShown, notesHeaderShown, safeDateFormat } from './deck';
import { cssFamily, widePieces } from '../text/layout';
import { NOTE_BULLET, notesCharLooks, type NotesLook } from './notes-look';
import type { RunLook } from '../sheet/rich-text';

/** Notes Master: the page's way up, how much of it the slide's picture takes, and the notes' type. */
export interface NotesPageSetup { landscape?: boolean; slide?: number; font?: string; size?: number }

/** Handout Master: slides to a page, the page's way up, and frames round the slides. */
export interface HandoutSetup { perPage: 1 | 2 | 3 | 4 | 6 | 9; landscape?: boolean; frame?: boolean }

export const HANDOUT_COUNTS = [1, 2, 3, 4, 6, 9] as const;
export const defaultHandout = (): HandoutSetup => ({ perPage: 3, frame: true });

/** A Handout Master as a file or saved session has it, made safe: a number of slides there is a layout for (none, or 0, would never get through the slides). */
export function handoutSetup(raw: unknown): HandoutSetup {
  const d = defaultHandout();
  if (!raw || typeof raw !== 'object') return d;
  const h = raw as Partial<HandoutSetup>;
  return {
    perPage: HANDOUT_COUNTS.includes(h.perPage as HandoutSetup['perPage']) ? h.perPage! : d.perPage,
    ...(h.landscape === true ? { landscape: true } : {}),
    ...(typeof h.frame === 'boolean' ? { frame: h.frame } : {}),
  };
}

/** A Notes Master as a file has it, made safe: what is no size, share or font name is left out, for its usual one. */
export function notesPageSetup(raw: unknown): NotesPageSetup {
  if (!raw || typeof raw !== 'object') return {};
  const h = raw as NotesPageSetup, num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
  const slide = num(h.slide, 0.2, 0.75), size = num(h.size, 1, 96);
  return { ...(h.landscape === true ? { landscape: true } : {}), ...(slide ? { slide } : {}), ...(typeof h.font === 'string' && h.font ? { font: h.font } : {}), ...(size ? { size } : {}) };
}

/** A notes page: 7.5 × 10 inches (PowerPoint's notes size), turned for landscape. */
export function notesPageSize(setup?: NotesPageSetup): SlideSize {
  return setup?.landscape ? { w: 720, h: 540 } : { w: 540, h: 720 };
}

export interface Box { x: number; y: number; w: number; h: number }

/** Where things go on a notes page or handout: the header and date along the top, the footer and number along the bottom. */
export interface PageFrame { page: SlideSize; header: Box; date: Box; footer: Box; number: Box }

function frame(page: SlideSize): PageFrame {
  const m = 36, h = 36, w = (page.w - 2 * m) / 2;
  return {
    page,
    header: { x: m, y: 18, w, h },
    date: { x: m + w, y: 18, w, h },
    footer: { x: m, y: page.h - 18 - h, w, h },
    number: { x: m + w, y: page.h - 18 - h, w, h },
  };
}

/** The least height of the notes under the slide: with it they end above the footer, however large the slide's picture. */
const LEAST_NOTES = 36;

/** A notes page's layout: its frame, the slide's picture (keeping the slide's shape) and the notes under it. */
export function notesLayout(slide: SlideSize, setup?: NotesPageSetup): PageFrame & { slide: Box; notes: Box } {
  const page = notesPageSize(setup);
  const f = frame(page);
  const share = Math.max(0.2, Math.min(0.75, setup?.slide ?? 0.42));
  const top = 72, room = { w: page.w - 2 * 72, h: Math.min(page.h * share - top + 24, page.h - 72 - LEAST_NOTES - 24 - top) };
  const k = Math.min(room.w / slide.w, room.h / slide.h);
  const sw = slide.w * k, sh = slide.h * k;
  const pic = { x: (page.w - sw) / 2, y: top, w: sw, h: sh };
  const notesTop = pic.y + pic.h + 24;
  return { ...f, slide: pic, notes: { x: 72, y: notesTop, w: page.w - 144, h: Math.max(LEAST_NOTES, page.h - 72 - notesTop) } };
}

/** A handout page's layout: its frame and the cells the slides go in (with lines for notes beside three to a page). */
export function handoutLayout(slide: SlideSize, setup: HandoutSetup, paper: SlideSize = { w: 612, h: 792 }): PageFrame & { cells: Box[]; lines: Box[] } {
  const long = Math.max(paper.w, paper.h), short = Math.min(paper.w, paper.h);
  const page = setup.landscape ? { w: long, h: short } : { w: short, h: long };
  const f = frame(page);
  const n = setup.perPage;
  const area = { x: 54, y: 72, w: page.w - 108, h: page.h - 144 };
  const land = !!setup.landscape;
  const cols = n === 1 ? 1 : n === 2 ? (land ? 2 : 1) : n === 3 ? 1 : n === 4 ? 2 : n === 6 ? (land ? 3 : 2) : 3;
  const rows = Math.ceil(n / cols);
  const gap = 18;
  const cw = n === 3 ? area.w / 2 - gap / 2 : (area.w - gap * (cols - 1)) / cols, ch = (area.h - gap * (rows - 1)) / rows;
  const cells: Box[] = [], lines: Box[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (cells.length >= n) break;
    const k = Math.min(cw / slide.w, ch / slide.h);
    const w = slide.w * k, h = slide.h * k;
    const x = area.x + c * (cw + gap) + (cw - w) / 2, y = area.y + r * (ch + gap) + (ch - h) / 2;
    cells.push({ x, y, w, h });
    if (n === 3) lines.push({ x: area.x + cw + gap, y, w: area.w - cw - gap, h });
  }
  return { ...f, cells, lines };
}

/** The header, date, footer and page number a notes page or handout shows (each empty when off). */
export function pageTexts(hf: NotesHF | undefined, page: number, now = new Date()): { header: string; date: string; footer: string; number: string } {
  if (!hf) return { header: '', date: '', footer: '', number: String(page) };
  return {
    header: notesHeaderShown(hf),
    date: hf.date ? dateText({ dateFormat: hf.dateFormat, dateFixed: hf.dateFixed }, now) : '',
    footer: notesFooterShown(hf),
    number: hf.pageNumbers ? String(page) : '',
  };
}

const esc = (s: string) => xmlChars(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** The header, date, footer and number as SVG text in a page's frame. */
export function frameSvg(f: PageFrame, t: ReturnType<typeof pageTexts>, font = 'Arial'): string {
  const text = (s: string, b: Box, end: boolean) => s ? `<text x="${end ? b.x + b.w : b.x}" y="${b.y + b.h / 2 + 4}" font-family="${esc(cssFamily(font))}" font-size="11" fill="#444"${end ? ' text-anchor="end"' : ''}>${esc(s)}</text>` : '';
  return text(t.header, f.header, false) + text(t.date, f.date, true) + text(t.footer, f.footer, false) + text(t.number, f.number, true);
}

let characters: Intl.Segmenter | null | undefined;

/**
 * How much of `w` fits in `width`, in UTF-16 units: all of it, or up to the end of a character as it is read (never half
 * a surrogate pair or a letter without its accents), at least the first however narrow the width.
 */
function fitting(w: string, width: number, size: number, measure: (s: string, size: number) => number): number {
  const fits = (n: number) => !(measure(w.slice(0, n), size) > width);
  // (doubled, then halved, so only about a line's worth is measured however long the piece is)
  let lo = 0, hi = 1;
  while (hi < w.length && fits(hi)) { lo = hi; hi *= 2; }
  if (hi >= w.length) { hi = w.length; if (fits(hi)) return hi; }
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
  if (characters === undefined) characters = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const head = w.slice(0, lo + 64);
  let end = 0;
  // (looked at one by one, only as far as the line goes)
  for (const g of characters ? characters.segment(head) : head) {
    const c = typeof g === 'string' ? g : g.segment;
    if (end && end + c.length > lo) break;
    end += c.length;
  }
  return end;
}

/**
 * The notes as lines of text in the notes box, wrapped to its width (`measure` gives a text's
 * width at a size). Lines past the bottom are left off, and nothing is worked out for them.
 */
export function notesLines(text: string, box: Box, size: number, measure: (s: string, size: number) => number): { text: string; y: number }[] {
  const out: { text: string; y: number }[] = [];
  const lead = size * 1.25;
  let y = box.y + size;
  const full = () => y > box.y + box.h;
  for (const para of text.split('\n')) {
    if (full()) break;
    const words = para.split(/(\s+)/).flatMap(widePieces);
    let line = '';
    const push = () => { if (!full()) out.push({ text: line.trimEnd(), y }); y += lead; line = ''; };
    if (!para.trim()) { push(); continue; }
    for (let w of words) {
      if (full()) return out;
      if (line && measure(line + w, size) > box.w && w.trim()) push();
      // a piece wider than the box (Chinese or Japanese, a long web address) is broken between characters
      if (!line && w.trim()) for (let n = fitting(w, box.w, size, measure); n < w.length && !full(); n = fitting(w, box.w, size, measure)) { line = w.slice(0, n); w = w.slice(n); push(); }
      line += line || w.trim() ? w : '';
    }
    if (line) push();
  }
  return out;
}

/** How notes longer than their page print: on as many pages as they need, in smaller type to fit the one, or only as far as the page goes. */
export type LongNotes = 'pages' | 'shrink' | 'cut';
/** How a slide's notes print: long ones, and whether with their bold, italic and underlined words and set-in bullets. */
export interface NotesPrint { long: LongNotes; formatted: boolean }

type StyledMeasure = (s: string, size: number, style?: string) => number;
type LineStyle = Pick<RunLook, 'bold' | 'italic' | 'underline' | 'strike'>;
interface NotesLine { x: number; bullet?: boolean; runs: ({ text: string } & LineStyle)[] }

const styleKey = (l: LineStyle) => (l.bold ? 'b' : '') + (l.italic ? 'i' : '') + (l.underline ? 'u' : '') + (l.strike ? 's' : '');

/** A paragraph's words and the spaces between them (`from` to `to` in the text), one at a time: only as much of a long one is looked at as is laid out. */
function* piecesOf(text: string, from: number, to: number): Generator<string> {
  // bounded: a piece of at least one character each time
  while (from < to) {
    const blank = !text[from].trim();
    let end = from + 1;
    while (end < to && !text[end].trim() === blank) end++;
    yield* widePieces(text.slice(from, end));
    from = end;
  }
}

/**
 * Notes as lines `width` wide, at most `most` of them: with `formatted`, in their own looks (one entry a
 * character) and a bulleted line's later lines set in under its words. Breaks as notesLines does.
 */
function styledLines(text: string, looks: readonly LineStyle[] | null, width: number, size: number, measure: StyledMeasure, most: number): NotesLine[] {
  const out: NotesLine[] = [];
  /** The runs from `a` to `b`, split where the look changes. */
  const runs = (a: number, b: number): NotesLine['runs'] => {
    const got: NotesLine['runs'] = [];
    for (let i = a; i < b;) {
      const l = looks?.[i] ?? {}, k = styleKey(l);
      let e = i + 1;
      while (e < b && styleKey(looks?.[e] ?? {}) === k) e++;
      got.push({ text: text.slice(i, e), ...(l.bold ? { bold: true } : {}), ...(l.italic ? { italic: true } : {}), ...(l.underline ? { underline: true } : {}), ...(l.strike ? { strike: true } : {}) });
      i = e;
    }
    return got;
  };
  const wide = (a: number, b: number) => (looks ? runs(a, b).reduce((w, r) => w + measure(r.text, size, [r.italic ? 'italic' : '', r.bold ? 'bold' : ''].filter(Boolean).join(' ')), 0) : measure(text.slice(a, b), size));
  let at = 0;
  for (const para of text.split('\n')) {
    if (out.length >= most) break;
    const start = at, bullet = !!looks && para.startsWith(NOTE_BULLET);
    at += para.length + 1;
    if (!para.trim()) { out.push({ x: 0, runs: [] }); continue; }
    const first = start + (bullet ? NOTE_BULLET.length : 0), indent = bullet ? size * 1.2 : 0;
    const room = Math.max(size, width - indent);
    let from = first, to = first, lead = bullet;
    const push = (next: number) => {
      const line = runs(from, from + text.slice(from, to).trimEnd().length);
      out.push({ x: indent, ...(lead ? { bullet: true } : {}), runs: line });
      lead = false;
      from = to = next;
    };
    for (const w of piecesOf(text, first, start + para.length)) {
      if (out.length >= most) return out;
      const blank = !w.trim(), a = to;
      // (spaces a paragraph starts with, when the word after them doesn't fit beside them or they fill the line, make no line of their own)
      if (blank && to === from && wide(to, to + w.length) > room) { from = to += w.length; continue; }
      if (to > from && !blank && wide(from, a + w.length) > room) { if (text.slice(from, a).trim()) push(a); else from = a; }
      let left = w;
      if (to === from) {
        // a piece wider than the line (Chinese or Japanese, a long web address) is broken between characters
        // (no line starts with a space it broke at: a blank piece never starts one but the paragraph's first)
        for (let n = fitting(left, room, size, (s) => wide(to, to + s.length)); n < left.length && out.length < most; n = fitting(left, room, size, (s) => wide(to, to + s.length))) { left = left.slice(n); to += n; push(to); }
      }
      to += left.length;
    }
    if ((to > from || lead) && out.length < most) push(to);
  }
  return out;
}

/** The smallest type long notes are scaled down to, in points (or the Notes Master's own, when that is smaller). */
const SMALLEST_NOTES = 6;
const LINE = 1.25;
/** How many lines of a size a box takes (none, in one lower than a line). */
const linesIn = (b: Box, size: number) => Math.max(0, Math.floor((b.h - size) / (size * LINE) + 1e-6) + 1);

/**
 * A slide's notes page as SVG, and the pages its notes go on to when they are longer than it: the slide's picture
 * (an SVG of the slide), its notes, and the header and footer. Scaled to fit, notes still too long at the smallest
 * type go on to more pages, so only 'cut' leaves any out.
 */
export function notesPagesSvg(m: Master, slide: SlideSize, slideSvg: string, notes: { text: string; look?: NotesLook }, page: number, measure: StyledMeasure, place: (svg: string, b: Box) => string, how: NotesPrint): string[] {
  const setup = notesPageSetup(m.notesPage);
  const L = notesLayout(slide, setup);
  const font = setup.font || m.bodyFont || 'Arial';
  const text = notes.text.trimEnd(), looks = how.formatted ? notesCharLooks(notes.text, notes.look) : null;
  let size = setup.size ?? 12;
  const laid = (at: number, most: number) => styledLines(text, looks, L.notes.w, at, measure, most);
  if (how.long === 'shrink') {
    // (each size asks only whether one line more than fits is needed)
    const fits = (at: number) => { const n = linesIn(L.notes, at); return n > 0 && laid(at, n + 1).length <= n; };
    // bounded: down in half points from 96 at most to SMALLEST_NOTES
    while (size > SMALLEST_NOTES && !fits(size)) size = Math.max(SMALLEST_NOTES, size - 0.5);
  }
  const first = linesIn(L.notes, size);
  const lines = text ? laid(size, how.long === 'cut' ? first : Infinity) : [];
  // the pages after the first: the notes from the top margin down, under whose they are
  const title = `Slide ${page} Notes (continued)`, wide = measure(title, 16.8, 'bold');
  const head = Math.min(size * 1.4, 16.8, wide > L.notes.w ? 16.8 * L.notes.w / wide : 16.8);
  const rest: Box = { x: L.notes.x, y: 72 + head * 1.5, w: L.notes.w, h: L.page.h - 144 - head * 1.5 }, more = Math.max(1, linesIn(rest, size));
  const line = (l: NotesLine, x: number, y: number) => {
    const at = (tx: number, inner: string) => `<text x="${tx}" y="${y}" font-family="${esc(cssFamily(font))}" font-size="${size}" fill="#000" xml:space="preserve">${inner}</text>`;
    const runs = l.runs.map((r) => {
      const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      const style = (r.bold ? ' font-weight="bold"' : '') + (r.italic ? ' font-style="italic"' : '') + (deco ? ` text-decoration="${deco}"` : '');
      return style ? `<tspan${style}>${esc(r.text)}</tspan>` : esc(r.text);
    }).join('');
    return (l.bullet ? at(x, esc(NOTE_BULLET.trim())) : '') + (runs ? at(x + l.x, runs) : '');
  };
  const sheet = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${L.page.w}pt" height="${L.page.h}pt" viewBox="0 0 ${L.page.w} ${L.page.h}"><rect width="${L.page.w}" height="${L.page.h}" fill="#fff"/>` +
    inner + frameSvg(L, pageTexts(m.notesHF, page), font) + '</svg>';
  const block = (part: NotesLine[], b: Box) => part.map((l, i) => line(l, b.x, b.y + size + i * size * LINE)).join('');
  const out = [sheet(place(slideSvg, L.slide) + `<rect x="${L.slide.x}" y="${L.slide.y}" width="${L.slide.w}" height="${L.slide.h}" fill="none" stroke="#000" stroke-width="0.75"/>` + block(lines.slice(0, first), L.notes))];
  // (the first line that shows: pages of blank lines before it hold no notes to go on from)
  const begins = lines.findIndex((l) => l.runs.length || l.bullet);
  // bounded: `more` is at least 1
  for (let i = first; i < lines.length; i += more) {
    // (blank lines where a page would start are left out)
    while (i < lines.length && !lines[i].runs.length && !lines[i].bullet) i++;
    out.push(sheet(`<text x="${rest.x}" y="${72 + head}" font-family="${esc(cssFamily(font))}" font-size="${head}" font-weight="bold" fill="#000">${i > begins ? title : `Slide ${page} Notes`}</text>` + block(lines.slice(i, i + more), rest)));
  }
  return out;
}

/** One handout page as SVG: its slides (SVGs), lines for notes when three to a page, frames, header and footer. */
export function handoutPageSvg(m: Master, slide: SlideSize, setup: HandoutSetup, slideSvgs: string[], page: number, place: (svg: string, b: Box) => string, paper?: SlideSize): string {
  const L = handoutLayout(slide, setup, paper);
  const parts: string[] = [];
  slideSvgs.forEach((svg, i) => {
    const c = L.cells[i];
    if (!c) return;
    parts.push(place(svg, c));
    if (setup.frame !== false) parts.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="none" stroke="#888" stroke-width="0.5"/>`);
    const l = L.lines[i];
    if (l) for (let y = l.y + 22; y <= l.y + l.h; y += 22) parts.push(`<line x1="${l.x}" x2="${l.x + l.w}" y1="${y}" y2="${y}" stroke="#bbb" stroke-width="0.5"/>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.page.w}pt" height="${L.page.h}pt" viewBox="0 0 ${L.page.w} ${L.page.h}"><rect width="${L.page.w}" height="${L.page.h}" fill="#fff"/>` +
    parts.join('') + frameSvg(L, pageTexts(m.notesHF, page), m.bodyFont || 'Arial') + '</svg>';
}

// ---------------------------------------------------------------- PowerPoint's notes and handout masters

const EMU = 12700;
const emu = (v: number) => Math.round(v * EMU);
const off = (b: Box) => `<a:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm>`;

/** The header, date, footer and slide number placeholders of a notes or handout master, and which it shows (p:hf). */
function hfShapes(f: PageFrame, hf: NotesHF | undefined, lang: string, startId: number): { shapes: string; hf: string } {
  const ph = (id: number, name: string, type: string, idx: number, b: Box, algn: string, body: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}" sz="quarter" idx="${idx}"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${off(b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="${type === 'hdr' || type === 'dt' ? 't' : 'b'}"/><a:lstStyle><a:lvl1pPr algn="${algn}"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle>` +
    `<a:p>${body}</a:p></p:txBody></p:sp>`;
  const text = (t: string) => (t ? `<a:r><a:rPr ${lang}/><a:t>${esc(t)}</a:t></a:r>` : `<a:endParaRPr ${lang}/>`);
  const date = hf?.dateFixed?.trim() ? text(hf.dateFixed) : `<a:fld id="{B2E3F1C4-5D6A-4B7C-8E9F-0A1B2C3D4E5F}" type="${safeDateFormat(hf?.dateFormat)}"><a:rPr ${lang}/><a:t>‹date›</a:t></a:fld>`;
  const num = `<a:fld id="{C3F4A2D5-6E7B-4C8D-9F0A-1B2C3D4E5F60}" type="slidenum"><a:rPr ${lang}/><a:t>‹#›</a:t></a:fld>`;
  const shapes = ph(startId, 'Header Placeholder 1', 'hdr', 0, f.header, 'l', text(hf?.header ?? '')) +
    ph(startId + 1, 'Date Placeholder 2', 'dt', 1, f.date, 'r', date) +
    ph(startId + 2, 'Footer Placeholder 3', 'ftr', 2, f.footer, 'l', text(hf?.footer ?? '')) +
    ph(startId + 3, 'Slide Number Placeholder 4', 'sldNum', 3, f.number, 'r', num);
  // (PowerPoint shows each unless told not to; a header or footer turned off keeps its text in its placeholder)
  const show = hf ?? { header: '', footer: '', date: false, pageNumbers: true };
  const flags = `${notesHeaderShown(show) ? '' : ' hdr="0"'}${notesFooterShown(show) ? '' : ' ftr="0"'}${show.date ? '' : ' dt="0"'}${show.pageNumbers ? '' : ' sldNum="0"'}`;
  return { shapes, hf: `<p:hf${flags}/>` };
}

const CLR_MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

/** PowerPoint's notes master: the slide picture and notes where the Notes Master puts them, the notes' size and the header and footer. */
export function notesMasterXml(m: Master, slide: SlideSize, head: string, ns: string, group: string, lang: string): string {
  const setup = m.notesPage;
  const L = notesLayout(slide, setup);
  const { shapes, hf } = hfShapes(L, m.notesHF, lang, 4);
  const size = Math.round((setup?.size ?? 12) * 100);
  const font = setup?.font ? `<a:latin typeface="${esc(setup.font)}"/>` : '<a:latin typeface="+mn-lt"/>';
  return `${head}<p:notesMaster ${ns}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${group}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${off(L.slide)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${off(L.notes)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr ${lang}/><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody></p:sp>` +
    shapes + `</p:spTree></p:cSld>${CLR_MAP}${hf}` +
    `<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="${size}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>${font}<a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
}

/**
 * PowerPoint's handout master: the header, date, footer and page number of printed handouts, on
 * the page PowerPoint has for notes and handouts (notesSz), not a sheet of letter paper, which
 * put the date past its right edge and the footer below it (laptop bench pp-effects-masters).
 */
export function handoutMasterXml(m: Master, slide: SlideSize, head: string, ns: string, group: string, lang: string): string {
  // (PowerPoint has the one page for both, the notes' way up; our own handout settings ride in our tags)
  const L = handoutLayout(slide, { ...(m.handout ?? defaultHandout()), landscape: !!m.notesPage?.landscape }, notesPageSize(m.notesPage));
  const { shapes, hf } = hfShapes(L, m.notesHF, lang, 2);
  return `${head}<p:handoutMaster ${ns}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${group}${shapes}</p:spTree></p:cSld>${CLR_MAP}${hf}</p:handoutMaster>`;
}

/** The header, footer and date a notes or handout master shows (from a file PowerPoint saved), or null. */
export function readMasterHF(root: Element | null | undefined): NotesHF | null {
  if (!root) return null;
  const all = (name: string) => Array.from(root.getElementsByTagNameNS('*', name));
  const hfEl = all('hf')[0];
  const textOf = (type: string) => {
    const sp = all('sp').find((s) => Array.from(s.getElementsByTagNameNS('*', 'ph')).some((p) => p.getAttribute('type') === type));
    if (!sp) return { text: '', field: false };
    const field = sp.getElementsByTagNameNS('*', 'fld').length > 0;
    const text = Array.from(sp.getElementsByTagNameNS('*', 't')).map((t) => t.textContent ?? '').join('');
    return { text, field };
  };
  // (xsd:boolean is written either way, 0 or false)
  const on = (a: string) => !/^(0|false)$/.test(hfEl?.getAttribute(a) ?? '');
  const dt = textOf('dt');
  const header = textOf('hdr').text, footer = textOf('ftr').text;
  const fld = all('fld').find((f) => /^datetime\d+$/.test(f.getAttribute('type') ?? ''));
  return {
    header,
    footer,
    ...(header && !on('hdr') ? { headerOff: true } : {}),
    ...(footer && !on('ftr') ? { footerOff: true } : {}),
    date: on('dt'),
    ...(fld ? { dateFormat: safeDateFormat(fld.getAttribute('type') ?? undefined) } : dt.text && !dt.field ? { dateFixed: dt.text } : {}),
    pageNumbers: on('sldNum'),
  };
}

type Measure = (s: string, size: number) => number;
interface PrintedLine { text: string; x: number; bold: boolean }

/** Lines of text as pages (w × h points) under a title, going on to as many pages as they need. */
function textPages(page: { w: number; h: number }, title: string, lines: PrintedLine[], margin: number, size: number, font: string): string[] {
  const lead = size * 1.3, head = title ? size * 1.4 : 0;
  const top = margin + head + (title ? lead * 1.5 : size), per = Math.max(1, Math.floor((page.h - margin - top) / lead) + 1);
  const out: string[] = [];
  // bounded: per is at least 1 (above)
  for (let i = 0; i < Math.max(1, lines.length); i += per) {
    const t = title ? `<text x="${margin}" y="${margin + head}" font-family="${esc(cssFamily(font))}" font-size="${head}" font-weight="bold" fill="#000">${esc(title + (i ? ' (continued)' : ''))}</text>` : '';
    const body = lines.slice(i, i + per).map((l, j) => l.text ? `<text x="${l.x}" y="${top + j * lead}" font-family="${esc(cssFamily(font))}" font-size="${size}"${l.bold ? ' font-weight="bold"' : ''} fill="#000">${esc(l.text)}</text>` : '').join('');
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${page.w}pt" height="${page.h}pt" viewBox="0 0 ${page.w} ${page.h}"><rect width="${page.w}" height="${page.h}" fill="#fff"/>${t}${body}</svg>`);
  }
  return out;
}

/** A paragraph as lines of text wrapped to a width (at least a few letters wide). */
const wrapped = (text: string, w: number, size: number, measure: Measure) =>
  notesLines(text, { x: 0, y: 0, w: Math.max(size * 4, w), h: Number.MAX_SAFE_INTEGER }, size, measure).map((l) => l.text);

/** A comment as File ▸ Print ▸ Print Comments lists it: who wrote it, when, what it says, and its replies. */
export interface PrintedComment { author: string; date: string; text: string; replies?: { author: string; date: string; text: string }[] }

/**
 * The comments on a slide as pages of their own (w × h points, as the slides print), after the
 * slide: each one's author and date in bold, its words wrapped to the page, its replies set in.
 */
export function commentPagesSvg(page: { w: number; h: number }, slideNo: number, comments: readonly PrintedComment[], measure: Measure, font = 'Arial'): string[] {
  const m = Math.max(24, Math.min(54, Math.min(page.w, page.h) * 0.08));
  const size = Math.max(9, Math.min(14, page.h / 40));
  const lines: PrintedLine[] = [];
  const add = (note: { author: string; date: string; text: string }, x: number) => {
    const when = note.date && !Number.isNaN(Date.parse(note.date)) ? new Date(note.date).toLocaleString() : note.date;
    // (bold is wider than it is measured, by up to about a tenth)
    for (const text of wrapped([note.author || 'Unknown author', when].filter(Boolean).join(', '), (page.w - m - x) * 0.9, size, measure)) lines.push({ text, x, bold: true });
    for (const text of wrapped(note.text, page.w - m - x, size, measure)) lines.push({ text, x, bold: false });
  };
  comments.forEach((c, i) => {
    if (i) lines.push({ text: '', x: m, bold: false });
    add(c, m);
    for (const r of c.replies ?? []) add(r, m + size * 2);
  });
  return textPages(page, `Slide ${slideNo} Comments`, lines, m, size, font);
}

/** Outline: each slide's number and title in bold, its body text under it, set in by level. */
export function outlinePagesSvg(page: { w: number; h: number }, slides: readonly { no: number; title: string | null; body: readonly { text: string; level: number }[] | null }[], measure: Measure, font = 'Arial'): string[] {
  const m = 54, size = 12, num = size * 2.5;
  const lines: PrintedLine[] = [];
  slides.forEach((s, i) => {
    if (i) lines.push({ text: '', x: m, bold: false });
    // (bold letters run wider than measured)
    wrapped(s.title || 'Untitled Slide', (page.w - 2 * m - num) / 1.1, size, measure).forEach((t, j) => lines.push({ text: j ? t : `${s.no}. ${t}`, x: j ? m + num : m, bold: true }));
    for (const b of s.body ?? []) {
      if (!b.text.trim()) continue;
      const x = m + num + b.level * size * 1.5;
      wrapped(b.text, page.w - m - x - size, size, measure).forEach((t, j) => lines.push({ text: j ? t : `• ${t}`, x: j ? x + size * 0.7 : x, bold: false }));
    }
  });
  return textPages(page, '', lines, m, size, font);
}

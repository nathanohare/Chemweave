// A document (Document mode, as in Word): one long styled text, each paragraph with its own
// formatting, plus the named styles (Normal, Heading 1…), the page setup, the header and
// footer, and the figures, tables and fields that sit in the text. It is a RichText, so the
// text editing every other mode uses works on it, and it is plain data changed by making new
// copies, so Undo can put back any earlier state.
//
// Every paragraph and run holds its formatting in full (a Heading 1 paragraph's runs say
// bold, 13 pt). A named style is applied by changing the runs and paragraphs that look the
// way the style did into the way it looks now, so changing a style once changes the whole
// document, while anything formatted by hand (an italic word, a paragraph centred on its
// own) keeps its own look.
import { DEFAULT_TAB } from '../text/layout';
import { ACS_1996 } from '../style';
import * as rt from '../richtext';
import { cleanPara, fitParas, paraCount, paraRange } from '../text/paragraphs';
import { cleanBorders } from './para-borders';
import { citationTexts } from './references';
import { allHf, hfObjectIds } from './hf-bodies';
import { innerObjects, objectsInText } from './inner-objects';
import { fieldText, needsPages, SEQ_HIDDEN_TEXT } from './fields';
/** The character that stands for a figure, table or field in the text (Unicode's object replacement character). */
export const OBJECT_CHAR = '￼';
/** Word's watermark presets. */
export const WATERMARKS = ['CONFIDENTIAL', 'DRAFT', 'DO NOT COPY', 'SAMPLE', 'PRELIMINARY', 'NOT FOR DISTRIBUTION', 'ASAP', 'URGENT'];
export function defaultWatermark(text = 'DRAFT') {
    return { text, font: 'Calibri', color: '#c0c0c0', layout: 'diagonal', faded: true };
}
/** Two page borders (or none) are the same. */
export function samePageBorder(a, b) {
    if (!a || !b)
        return !a === !b;
    return a.style === b.style && a.width === b.width && a.color.toLowerCase() === b.color.toLowerCase() && a.from === b.from && a.space === b.space;
}
export function defaultPageBorder() {
    return { style: 'single', width: 0.5, color: '#000000', from: 'page', space: 24 };
}
/** The size and place of a watermark's words on a page: their font size, the middle of the margins, and how far they are turned. */
export function watermarkPlace(w, p, measure) {
    const pg = p.setup;
    const tw = Math.max(36, p.w - pg.left - pg.right), th = Math.max(36, p.h - pg.top - pg.bottom);
    const k = Math.max(0.1, measure(w.text, 100, w.font, 'bold ') / 100);
    const diag = w.layout === 'diagonal';
    const size = diag ? (Math.min(tw, th) * Math.SQRT2) / (k + 1) : Math.min((tw * 0.95) / k, th / 2);
    return { size, cx: p.x + pg.left + tw / 2, cy: p.top + pg.top + th / 2, angle: diag ? -Math.PI / 4 : 0, width: size * k };
}
/** The rectangle a page border is drawn on (the middle of its line). */
export function borderRect(b, p) {
    const pg = p.setup;
    const half = b.width / 2;
    if (b.from === 'text') {
        const x = p.x + pg.left - b.space - half, y = p.top + pg.top - b.space - half;
        return { x, y, w: p.w - pg.left - pg.right + 2 * (b.space + half), h: p.h - pg.top - pg.bottom + 2 * (b.space + half) };
    }
    return { x: p.x + b.space + half, y: p.top + b.space + half, w: p.w - 2 * (b.space + half), h: p.h - 2 * (b.space + half) };
}
/** The space between columns unless set (Word's half inch). */
export const COL_GAP = 36;
/** The number of columns and the width of each, for a page whose text is `textW` wide. */
export function columnsOf(page, textW) {
    const n = Math.max(1, Math.min(4, Math.round(page.cols ?? 1)));
    const gap = n > 1 ? Math.max(0, page.colGap ?? COL_GAP) : 0;
    return { n, gap, w: Math.max(36, (textW - gap * (n - 1)) / n) };
}
/** Word's Auto distance from the text to the line numbers (a quarter inch). */
export const LINE_NUMBER_GAP = 18;
/** A print of a structure's drawing, to tell whether it changed since Word cropped or recolored its picture. */
export const contentsPrint = (c) => {
    const text = JSON.stringify(c, (_k, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++)
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return `${text.length}|${h.toString(36)}`;
};
/** The two shadows: how far down and right, how blurred and how dark, in points. */
export const SHADOWS = {
    soft: { off: 3, blur: 6, alpha: 0.35 },
    hard: { off: 3, blur: 0, alpha: 0.5 },
};
/** How far a frame and shadow reach outside a figure's box: left, top, right, bottom, in points. */
export function lookExtent(look) {
    const f = (look?.frame ?? 0) / 2;
    const s = look?.shadow ? SHADOWS[look.shadow] : null;
    const r = s ? s.off + s.blur : 0;
    return [f, f, Math.max(f, r), Math.max(f, r)];
}
/** The room text keeps from a floating figure unless set (Word's 0.13 inch). */
export const FLOAT_GAP = 9;
/** The room a floating figure keeps from the text round it on each side, in points. */
export function floatGaps(fl) {
    const g = fl.gap ?? FLOAT_GAP;
    return { t: fl.gapTop ?? g, b: fl.gapBottom ?? g, l: g, r: fl.gapRight ?? g };
}
/** A text box's inner margins, in points (Word's: 0.1 in at the sides, 0.05 in above and below). */
export const BOX_PAD = { x: 7.2, y: 3.6 };
/** Nothing drawn (a figure waiting for its structures). */
export function emptyContents(c) {
    return !c.atoms.length && !c.bonds.length && !c.arrows.length && !c.shapes.length && !c.captions.length;
}
/**
 * A drawing's own size in points: its figure's area when it has one, else what its structures
 * take up (`natural`, worked out only when needed).
 */
export function drawingOwnSize(o, natural) {
    return o.frame ? { w: o.frame.w, h: o.frame.h } : natural();
}
/** A figure's, picture's or text box's frame and shadow (none for other objects). */
export function lookOf(o) {
    return o && (o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox') ? o.look : undefined;
}
/** Where a figure, picture or text box floats on the page (none when it sits in its line). */
/**
 * A picture or drawing put in the line or made to float (Position, In Line with Text): its name
 * and hidden mark in Word's Selection Pane go with it, from its float to its wordPr or back.
 */
export function withFloat(o, float) {
    if (o.kind !== 'picture' && o.kind !== 'drawing')
        return { ...o, float };
    const was = o.float ? { name: o.float.name, hidden: o.float.hidden } : { ...o.wordPr };
    const pane = { ...(was.name ? { name: was.name } : {}), ...(was.hidden ? { hidden: true } : {}) };
    const { wordPr: _w, float: _f, ...rest } = o;
    if (float) {
        const { name: _n, hidden: _h, ...fl } = float;
        return { ...rest, float: { ...fl, ...pane } };
    }
    return { ...rest, ...(Object.keys(pane).length ? { wordPr: pane } : {}) };
}
export function floatOf(o) {
    return o && (o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox') ? o.float : undefined;
}
/** Tracing as it starts: off, at 35% in gray. */
export const TRACE_START = { on: false, opacity: 0.35, tint: 'gray' };
/** Tracing as kept, or as it starts. */
export const traceOf = (fp) => ({ ...TRACE_START, ...fp.trace });
/** Word's own numbering: footnotes 1, 2, 3 and endnotes i, ii, iii. */
export const FOOT_FORMAT = 'decimal';
export const END_FORMAT = 'lowerRoman';
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const CHICAGO = ['*', '†', '‡', '§'];
/** The `n`th note's mark (from 1) in a numbering format: 3, iii, c, ‡ (then **, ††… as Word goes on). */
export function noteLabel(n, fmt) {
    // (no mark for a number that is none, NaN or Infinity, as romanId and letterId give none)
    if (!Number.isFinite(n))
        return '';
    n = Math.max(1, Math.floor(n));
    // (a number read from a file, such as a section's first page number, can be any size: past what Roman numerals
    // reach, or where letters or symbols would repeat more than 100 times, it is written in digits, as formatNumber does)
    if (n > 3999 && (fmt === 'lowerRoman' || fmt === 'upperRoman'))
        return String(n);
    if (n > 26 * 100 && (fmt === 'lowerLetter' || fmt === 'upperLetter'))
        return String(n);
    if (n > 4 * 100 && fmt === 'chicago')
        return String(n);
    switch (fmt) {
        case 'lowerRoman':
        case 'upperRoman': {
            let out = '', v = n;
            for (const [k, s] of ROMAN)
                while (v >= k) {
                    out += s;
                    v -= k;
                } // bounded: n ≤ 3,999 (checked above)
            return fmt === 'upperRoman' ? out.toUpperCase() : out;
        }
        case 'lowerLetter':
        case 'upperLetter': {
            // a, b … z, then aa, bb … (Word's way)
            const ch = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);
            return fmt === 'upperLetter' ? ch.toUpperCase() : ch;
        }
        case 'chicago': return CHICAGO[(n - 1) % 4].repeat(Math.floor((n - 1) / 4) + 1);
        default: return String(n);
    }
}
/** The style of footnote and endnote text: the document's Footnote Text style, or Normal a point smaller, single spaced, with no space round paragraphs. */
export function noteStyle(t) {
    const own = t.styles.FootnoteText;
    if (own)
        return own;
    const N = styleOf(t, undefined);
    return { ...N, id: 'FootnoteText', name: 'Footnote Text', size: Math.max(6, N.size - 1), align: 'left', spaceBefore: 0, spaceAfter: 0, line: 1, indent: 0, firstLine: 0, keepNext: false, next: undefined, outline: undefined, border: undefined, shade: undefined, link: undefined, basedOn: undefined, wnum: undefined };
}
// ---------------------------------------------------------------- defaults
/** Paper sizes in points. */
/** The least and the most width and height of a page, in points (0.1 in and 22 in, Word's own limits). */
export const MIN_PAPER = 7.2, MAX_PAPER = 1584;
/** The least width and height of the text on a page: what the layout uses when the margins leave less. */
export const MIN_TEXT = 36;
/**
 * Whether a page's new paper, margins and columns leave room for its text (each column of it), with
 * its header and footer on the page. One that had less before (a file made elsewhere) can still be
 * changed, as long as it doesn't get worse.
 */
export function pageFits(was, now) {
    return pageRefusal(was, now) === null;
}
/** Why pageFits refuses a page, to be shown; null when it doesn't. */
export function pageRefusal(was, now) {
    const room = (p) => {
        const n = Math.max(1, Math.min(4, Math.round(p.cols ?? 1)));
        const gaps = n > 1 ? Math.max(0, p.colGap ?? COL_GAP) * (n - 1) : 0;
        return [(p.w - p.left - p.right - gaps) / n - MIN_TEXT, p.h - p.top - p.bottom - MIN_TEXT, p.h - p.header, p.h - p.footer];
    };
    const a = room(was), b = room(now);
    const bad = b.findIndex((x, i) => x < Math.min(0, a[i]) - 0.01);
    return bad < 0 ? null : bad < 2 ? PAGE_NO_ROOM : HF_OFF_PAGE;
}
/** Said when Page Setup refuses a page its header or footer would be off. */
export const HF_OFF_PAGE = 'These settings put the header or footer off the page: its distance from the edge can be no more than the height of the page.';
/** Said when Page Setup refuses a page with no room for its text. */
export const PAGE_NO_ROOM = 'These settings leave no room for the text: leave at least 0.5 in between the margins, and for each column.';
export const LETTER = { w: 612, h: 792 };
export const A4 = { w: 595.3, h: 841.9 };
export const INCH = 72;
export const CM = 72 / 2.54;
const FONT = 'Times New Roman';
/** Headings 4 to 9: size, bold and italic, each a little quieter than the one above. */
const LOWER_HEADINGS = [[11, false, true], [11, false, false], [10.5, false, true], [10.5, false, false], [10, false, true], [10, false, false]];
/**
 * The standard styles, as in a journal's Supporting Information (taken from SI Assistant's ACS
 * style): Times New Roman 11 pt, justified, headings in bold, captions 10 pt. All can be changed.
 */
export function defaultStyles() {
    const base = { font: FONT, bold: false, italic: false, indent: 0, firstLine: 0, line: 1, keepNext: false };
    const list = [
        { ...base, id: 'Normal', name: 'Normal', size: 11, align: 'justify', spaceBefore: 0, spaceAfter: 8 },
        { ...base, id: 'Title', name: 'Title', size: 16, bold: true, align: 'center', spaceBefore: 0, spaceAfter: 12, next: 'Normal' },
        { ...base, id: 'Heading1', name: 'Heading 1', size: 13, bold: true, align: 'left', spaceBefore: 18, spaceAfter: 8, keepNext: true, next: 'Normal', outline: 1 },
        { ...base, id: 'Heading2', name: 'Heading 2', size: 11.5, bold: true, align: 'left', spaceBefore: 12, spaceAfter: 6, keepNext: true, next: 'Normal', outline: 2 },
        { ...base, id: 'Heading3', name: 'Heading 3', size: 11, bold: true, italic: true, align: 'left', spaceBefore: 10, spaceAfter: 4, keepNext: true, next: 'Normal', outline: 3 },
        ...LOWER_HEADINGS.map(([size, bold, italic], i) => ({ ...base, id: `Heading${i + 4}`, name: `Heading ${i + 4}`, size, bold, italic, align: 'left', spaceBefore: 8, spaceAfter: 4, keepNext: true, next: 'Normal', outline: i + 4 })),
        { ...base, id: 'Caption', name: 'Caption', size: 10, align: 'justify', spaceBefore: 4, spaceAfter: 12, next: 'Normal' },
    ];
    return Object.fromEntries(list.map((s) => [s.id, s]));
}
export function defaultPage() {
    return { ...LETTER, top: INCH, bottom: INCH, left: INCH, right: INCH, header: 0.5 * INCH, footer: 0.5 * INCH };
}
export function defaultHeaderFooter() {
    return { header: ['', '', ''], footer: ['', '', ''], numbers: 'footer-center', prefix: '', start: 1, onFirst: true };
}
/** A new, empty document. */
export function newDocument() {
    const styles = defaultStyles();
    return {
        runs: [],
        paras: [paraFromStyle(styles.Normal, {})],
        justify: 'left',
        styles,
        page: defaultPage(),
        hf: defaultHeaderFooter(),
        objects: {},
        drawingStyle: { ...ACS_1996 },
    };
}
// ---------------------------------------------------------------- styles
/** The named style of a paragraph (Normal when it names none, or one the document doesn't have). */
/**
 * How a paragraph's list number is set, as Word sets it: in its paragraph style's bold and italic,
 * unless the paragraph gives the number its own ('bold ', 'italic bold ', '' as layouts write them).
 */
export function numberStyle(t, p) {
    if (p?.list !== 'number')
        return '';
    const st = styleOf(t, p);
    const bold = p.numLook?.bold ?? !!st.bold, italic = p.numLook?.italic ?? !!st.italic;
    return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}`;
}
export function styleOf(t, p) {
    return t.styles[p?.style ?? 'Normal'] ?? t.styles.Normal ?? defaultStyles().Normal;
}
/** The text formatting a style gives. */
export function runStyleOf(s) {
    return rt.cleanStyle({ font: s.font, size: s.size, bold: s.bold, italic: s.italic, color: s.color });
}
/** Word's kept settings that say which of the file's lists a list paragraph is in (io/docx-read.ts, docx-write.ts). */
const LIST_WPX = ['num', 'nk', 'nl', 'ni', 'nv', 'nr', 'nd'];
/**
 * Of a paragraph's kept Word settings (ParaStyle.wpx), only those naming its list: the rest are
 * its own formatting (contextual spacing, an outline level, text direction...), which a style
 * applied or Clear All Formatting replaces.
 */
function listWpx(wpx) {
    if (!wpx)
        return undefined;
    let raw;
    try {
        raw = JSON.parse(wpx);
    }
    catch {
        return undefined;
    }
    const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => LIST_WPX.includes(k)));
    return Object.keys(kept).length ? JSON.stringify(kept) : undefined;
}
/** A paragraph in a style: the style's spacing, indents and alignment, keeping its list, level and page break. */
export function paraFromStyle(s, keep, was) {
    // (lines and shading the paragraph had from its old style give way to the new style's; its own stay)
    const ownBorder = keep.border && !(was && JSON.stringify(cleanBorders(keep.border) ?? null) === JSON.stringify(cleanBorders(was.border) ?? null)) ? keep.border : undefined;
    const ownShade = keep.shade && !(was && keep.shade.toLowerCase() === (was.shade ?? '').toLowerCase()) ? keep.shade : undefined;
    return cleanPara({
        list: keep.list, level: keep.level, cont: keep.cont, pageBreak: keep.pageBreak, colBreak: keep.colBreak, section: keep.section, noLineNumbers: keep.noLineNumbers,
        marks: keep.marks, tabs: keep.tabs, scheme: keep.scheme, bullet: keep.bullet,
        // what the paragraph is or holds, not its look: index and authority marks, its content
        // control, a Shift+Enter line, its list numbering, a frame, Word's kept settings
        xe: keep.xe, ta: keep.ta, cc: keep.cc, soft: keep.soft, clear: keep.clear, frame: keep.frame, wpx: keep.list ? listWpx(keep.wpx) : undefined,
        startAt: keep.startAt, restart: keep.restart, numLook: keep.numLook, numType: keep.numType, noHyphen: keep.noHyphen, border: was ? ownBorder ?? s.border : s.border ?? keep.border, shade: was ? ownShade ?? s.shade : s.shade ?? keep.shade,
        style: s.id === 'Normal' ? undefined : s.id,
        align: s.align === 'left' ? undefined : s.align,
        spaceBefore: s.spaceBefore, spaceAfter: s.spaceAfter,
        line: s.line === 1 ? undefined : s.line,
        indent: s.indent, firstLine: s.firstLine, keepNext: s.keepNext, keepLines: s.keepLines, noWidow: s.noWidow, rtl: s.rtl,
    });
}
/** A paragraph's own value of a style setting (as stored: missing means 0, left, single, off). */
function paraValue(p, k) {
    switch (k) {
        case 'align': return p.align ?? 'left';
        case 'line': return p.line ?? 1;
        case 'keepNext':
        case 'keepLines':
        case 'noWidow':
        case 'rtl': return !!p[k];
        default: return p[k] ?? 0;
    }
}
const PARA_KEYS = ['align', 'spaceBefore', 'spaceAfter', 'line', 'indent', 'firstLine', 'keepNext', 'keepLines', 'noWidow', 'rtl'];
/** A paragraph after its style changed from `from` to `to`: what looked like `from` now looks like `to`. */
export function restylePara(p, from, to) {
    const want = paraFromStyle(to, p, from);
    // (lines and shading as the other settings: where the paragraph had the old style's, the new style's)
    const sameLines = JSON.stringify(cleanBorders(p.border) ?? null) === JSON.stringify(cleanBorders(from.border) ?? null);
    const sameShade = (p.shade ?? '').toLowerCase() === (from.shade ?? '').toLowerCase();
    const out = { ...p, style: want.style, border: sameLines ? to.border : p.border, shade: sameShade ? to.shade : p.shade };
    for (const k of PARA_KEYS) {
        const fromV = k === 'keepLines' || k === 'noWidow' || k === 'rtl' ? !!from[k] : from[k];
        if (paraValue(p, k) === fromV)
            out[k] = want[k];
    }
    return cleanPara(out);
}
/** A run after its paragraph's style changed: each setting that matched the old style takes the new one. */
export function restyleRun(r, from, to) {
    const out = { ...r };
    if ((r.font ?? from.font) === from.font)
        out.font = to.font;
    if ((r.size ?? from.size) === from.size)
        out.size = to.size;
    if (!!r.bold === from.bold)
        out.bold = to.bold || undefined;
    if (!!r.italic === from.italic)
        out.italic = to.italic || undefined;
    if ((r.color ?? undefined) === (from.color ?? undefined))
        out.color = to.color;
    return out;
}
/** Runs of the text, each paragraph's runs changed by `f` (which gets the paragraph's index). */
function mapParagraphRuns(runs, f) {
    const out = [];
    let p = 0;
    for (const r of runs) {
        const parts = r.text.split('\n');
        parts.forEach((text, i) => {
            // a line break takes the look of the paragraph it ends
            if (i > 0) {
                out.push(f({ ...r, text: '\n' }, p));
                p++;
            }
            if (text)
                out.push(f({ ...r, text }, p));
        });
    }
    return rt.normalizeRuns(out);
}
/** Give paragraphs `first` to `last` a named style (Normal, Heading 1…). */
export function setParaStyle(t, first, last, id) {
    if (!t.styles[id])
        return t;
    return setParaStyles(t, (p) => (p < first || p > last ? null : id));
}
/**
 * Give each paragraph the named style `pick` names for it (null or an unknown id: left as it
 * is), all in one pass over the text.
 */
export function setParaStyles(t, pick) {
    const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    const to = paras.map((ps, i) => { const id = pick(i, ps); return id ? t.styles[id] ?? null : null; });
    if (!to.some(Boolean))
        return t;
    const from = paras.map((p) => styleOf(t, p));
    const runs = mapParagraphRuns(t.runs, (r, p) => { const s = to[p]; return s ? restyleRun(r, from[p], s) : r; });
    return { ...t, runs, paras: paras.map((p, i) => { const s = to[i]; return s ? paraFromStyle(s, p, from[i]) : p; }) };
}
/** Change a named style: every paragraph in it changes too (except what was formatted by hand). */
export function modifyStyle(t, s) {
    const old = t.styles[s.id];
    const styles = { ...t.styles, [s.id]: s };
    if (!old)
        return { ...t, styles };
    const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    const mine = paras.map((p) => (p.style ?? 'Normal') === s.id);
    const runs = mapParagraphRuns(t.runs, (r, p) => (mine[p] ? restyleRun(r, old, s) : r));
    return { ...t, styles, runs, paras: paras.map((p, i) => (mine[i] ? restylePara(p, old, s) : p)) };
}
/** The standard paragraph styles' ids (they can be changed but not deleted). */
export const STANDARD_STYLES = new Set(Object.keys(defaultStyles()));
/** A document with a standard style it may lack (one read from a file, or made before Heading 4 to 9 were added). */
export function withStyle(t, id) {
    if (t.styles[id])
        return t;
    const d = defaultStyles()[id];
    return d ? { ...t, styles: { ...t.styles, [id]: d } } : t;
}
/** A style id from a name: its letters and digits (Word's way), unlike any id the document has. */
export function styleIdFor(name, taken) {
    const base = name.replace(/[^\p{L}\p{N}]/gu, '') || 'Style';
    let id = base;
    for (let k = 2; taken(id); k++)
        id = `${base}${k}`;
    return id;
}
/**
 * Styles pane > New Style: a paragraph style that looks like the paragraph the caret is in (its
 * text's look and its spacing), given to that paragraph.
 */
export function newParaStyle(t, name, para, look) {
    const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    const p = paras[para] ?? {};
    const from = styleOf(t, p);
    const id = styleIdFor(name, (x) => !!t.styles[x] || !!charStylesOf(t)[x] || !!t.kept?.styles?.some((k) => k.id === x));
    const s = {
        ...from, id, name: name.trim() || id, custom: true, outline: undefined, link: undefined, basedOn: undefined, wnum: undefined,
        font: look.font ?? from.font, size: look.size ?? from.size, bold: !!look.bold, italic: !!look.italic, color: look.color,
        align: p.align ?? 'left', spaceBefore: p.spaceBefore ?? 0, spaceAfter: p.spaceAfter ?? 0, line: p.line ?? 1,
        indent: p.indent ?? 0, firstLine: p.firstLine ?? 0, keepNext: !!p.keepNext, next: undefined,
        // (the paragraph's lines and shading, as it shows)
        border: cleanBorders(p.border), shade: p.shade,
    };
    const withIt = { ...t, styles: { ...t.styles, [id]: s } };
    return { t: setParaStyle(withIt, para, para, id), id };
}
/** Delete a style made here: its paragraphs go back to Normal (and its text to the paragraph's look). */
export function deleteStyle(t, id) {
    if (t.styles[id] && !STANDARD_STYLES.has(id)) {
        const out = setParaStyles(t, (_p, ps) => (ps.style === id ? 'Normal' : null));
        const { [id]: _, ...rest } = out.styles;
        // (those based on it: on Normal)
        const styles = Object.fromEntries(Object.entries(rest).map(([k, s]) => [k, s.basedOn === id ? { ...s, basedOn: undefined } : s]));
        return { ...out, styles };
    }
    const cs = t.charStyles?.[id];
    if (cs?.custom) {
        const { [id]: _, ...charStyles } = t.charStyles;
        return { ...clearCharStyle(t, 0, rt.plainText(t.runs).length, id), charStyles };
    }
    return t;
}
// ---------------------------------------------------------------- character styles
/** Word's own character styles (and one for compound numbers, which journals set in bold). */
export function defaultCharStyles() {
    const list = [
        { id: 'Emphasis', name: 'Emphasis', italic: true },
        { id: 'Strong', name: 'Strong', bold: true },
        { id: 'SubtleEmphasis', name: 'Subtle Emphasis', italic: true, color: '#404040' },
        { id: 'IntenseEmphasis', name: 'Intense Emphasis', italic: true, color: '#2f5496' },
        { id: 'CompoundNumber', name: 'Compound Number', bold: true, custom: false },
    ];
    return Object.fromEntries(list.map((s) => [s.id, s]));
}
/** The document's character styles: the standard ones, with any changed or made here. */
export function charStylesOf(t) {
    return { ...defaultCharStyles(), ...(t.charStyles ?? {}) };
}
const CHAR_KEYS = ['font', 'size', 'bold', 'italic', 'underline', 'ukind', 'color', 'smallCaps', 'allCaps', 'strike'];
/** The text formatting a character style gives (only what it sets; off-switches included, so Strong on bold text stays bold). */
export function charStyleLook(s) {
    const o = {};
    for (const k of CHAR_KEYS)
        if (s[k] !== undefined)
            o[k] = s[k];
    return o;
}
/** Put the text between two offsets in a character style. */
export function applyCharStyle(t, start, end, id) {
    const s = charStylesOf(t)[id];
    if (!s || end <= start)
        return t;
    return { ...t, runs: rt.applyStyle(t.runs, start, end, { ...charStyleLook(s), cstyle: id }) };
}
/**
 * Take text out of a character style (all of them when `id` isn't given): what the style gave
 * goes back to the look of the paragraph's style.
 */
export function clearCharStyle(t, start, end, id) {
    const all = charStylesOf(t);
    const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    let at = 0, p = 0;
    const out = [];
    for (const r of t.runs) {
        for (const piece of r.text.split(/(\n)/)) {
            if (!piece)
                continue;
            const a = Math.max(start, at), b = Math.min(end, at + piece.length);
            const cs = r.cstyle ? all[r.cstyle] : undefined;
            if (b > a && r.cstyle && (!id || r.cstyle === id)) {
                const back = runStyleOf(styleOf(t, paras[p]));
                const patch = { cstyle: undefined };
                for (const k of CHAR_KEYS)
                    if (cs && cs[k] !== undefined)
                        patch[k] = back[k];
                const fixed = rt.applyStyle([{ ...r, text: piece }], a - at, b - at, patch);
                out.push(...fixed);
            }
            else
                out.push({ ...r, text: piece });
            if (piece === '\n')
                p++;
            at += piece.length;
        }
    }
    return { ...t, runs: rt.normalizeRuns(out) };
}
/** Change a character style: text in it changes too, where it still looked the way the style did. */
export function modifyCharStyle(t, s) {
    const old = charStylesOf(t)[s.id];
    const charStyles = { ...(t.charStyles ?? {}), [s.id]: s };
    if (!old)
        return { ...t, charStyles };
    const runs = t.runs.map((r) => {
        if (r.cstyle !== s.id)
            return r;
        const out = { ...r };
        for (const k of CHAR_KEYS) {
            if (s[k] === old[k])
                continue;
            // what the style gave changes; what was changed by hand stays
            if (old[k] === undefined || (r[k] ?? undefined) === (old[k] || undefined))
                out[k] = s[k] === false ? undefined : s[k];
        }
        return out;
    });
    return { ...t, charStyles, runs: rt.normalizeRuns(runs) };
}
/** Styles pane > New Style (character): a character style with the look of the selected text, given to it. */
export function newCharStyle(t, name, start, end, look, para) {
    const N = styleOf(t, para);
    const id = styleIdFor(name, (x) => !!t.styles[x] || !!charStylesOf(t)[x] || !!t.kept?.styles?.some((k) => k.id === x));
    const s = { id, name: name.trim() || id, custom: true };
    if (look.font && look.font !== N.font)
        s.font = look.font;
    if (look.size && look.size !== N.size)
        s.size = look.size;
    if (!!look.bold !== N.bold)
        s.bold = !!look.bold;
    if (!!look.italic !== N.italic)
        s.italic = !!look.italic;
    if (look.color && look.color !== N.color)
        s.color = look.color;
    for (const k of ['underline', 'smallCaps', 'allCaps', 'strike'])
        if (look[k])
            s[k] = true;
    const withIt = { ...t, charStyles: { ...(t.charStyles ?? {}), [id]: s } };
    return { t: end > start ? applyCharStyle(withIt, start, end, id) : withIt, id };
}
// ---------------------------------------------------------------- clear formatting
/**
 * Home > Clear All Formatting: the selected text goes back to the plain look of Normal (or of
 * its paragraph's style, `keepStyle`), and its paragraphs to Normal. What the text is (links,
 * comments, tracked changes, figures) stays; a formula stays a formula.
 */
export function clearFormatting(t, start, end, first, last, keepStyle = false) {
    const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
    const out = [];
    let at = 0, p = 0;
    for (const r of t.runs) {
        for (const piece of r.text.split(/(\n)/)) {
            if (!piece)
                continue;
            const a = Math.max(start, at), b = Math.min(end, at + piece.length);
            if (b > a || (start === end && p >= first && p <= last)) {
                const st = keepStyle ? styleOf(t, paras[p]) : styleOf(t, undefined);
                const plain = { ...runStyleOf(st), text: '' };
                // (and what the text is or belongs to: its field or citation, its content control, its language, a tracked format change)
                for (const k of ['obj', 'rev', 'fmt', 'cmt', 'link', 'formula', 'field', 'cite', 'cc', 'lang', 'noProof'])
                    if (r[k] !== undefined)
                        plain[k] = r[k];
                // a link keeps its link look
                if (r.link) {
                    plain.color = r.color;
                    plain.underline = r.underline;
                }
                const lo = start === end ? 0 : a - at, hi = start === end ? piece.length : b - at;
                out.push({ ...r, text: piece.slice(0, lo) }, { ...plain, text: piece.slice(lo, hi) }, { ...r, text: piece.slice(hi) });
            }
            else
                out.push({ ...r, text: piece });
            if (piece === '\n')
                p++;
            at += piece.length;
        }
    }
    let next = { ...t, runs: rt.normalizeRuns(out) };
    if (!keepStyle) {
        const ps = fitParas(next.paras, paras.length).map((q, i) => (i < first || i > last ? q : paraFromStyle(styleOf(t, undefined), { ...q, list: undefined, level: undefined, cont: undefined, tabs: undefined, border: undefined, shade: undefined, startAt: undefined, restart: undefined, numLook: undefined, numType: undefined })));
        next = { ...next, paras: ps.map((q, i) => (i < first || i > last ? q : cleanPara({ ...q, pageBreak: paras[i].pageBreak, colBreak: paras[i].colBreak, section: paras[i].section, marks: paras[i].marks }))) };
    }
    return next;
}
// ---------------------------------------------------------------- objects and fields
export { innerObjects, objectsInText };
export function nextObjectId(t) {
    let max = 0;
    for (const k of Object.keys(t.objects))
        max = Math.max(max, Number(k));
    return max + 1;
}
/** The runs that put an object in the text, in the formatting of the text around it. */
export function objectRun(id, style) {
    return { ...style, obj: id, text: OBJECT_CHAR };
}
/** An equation's run (Insert ▸ Equation): an object in the look of the text around it, never raised or lowered. */
export function equationRun(id, style) {
    return objectRun(id, rt.cleanStyle({ ...style, sub: undefined, sup: undefined }));
}
/**
 * The text with each table's cells' text after its character, cell by cell: the order the
 * objects come in, for numbering captions and compounds wherever they are. Text the markup view
 * leaves out (`gone`) is left out with all it holds, but for its paragraph breaks.
 */
export function flatRuns(t, cellBreaks = false, gone) {
    if (!gone && !Object.values(t.objects).some((o) => o.kind === 'table' || o.kind === 'textbox' || o.kind === 'note'))
        return t.runs;
    const out = [];
    const seen = new Set();
    const add = (runs) => {
        for (const r of runs) {
            if (gone?.(r)) {
                const breaks = r.obj === undefined ? r.text.replace(/[^\n]/g, '') : '';
                if (breaks)
                    out.push({ ...r, text: breaks });
                continue;
            }
            out.push(r);
            const o = r.obj !== undefined ? t.objects[r.obj] : undefined;
            // a table's cells (and those of any table inside them)
            if (o?.kind === 'table' && !seen.has(r.obj)) {
                seen.add(r.obj);
                // (a paragraph break around each cell, so a caption's label never reads into the cell before it)
                for (const row of o.table.rows)
                    for (const c of row) {
                        if (cellBreaks)
                            out.push({ text: '\n' });
                        add(c.runs);
                    }
                if (cellBreaks)
                    out.push({ text: '\n' });
            }
            else if ((o?.kind === 'textbox' || o?.kind === 'note') && !seen.has(r.obj)) {
                seen.add(r.obj);
                if (cellBreaks)
                    out.push({ text: '\n' });
                add(o.runs);
                if (cellBreaks)
                    out.push({ text: '\n' });
            }
        }
    };
    add(t.runs);
    return out;
}
/**
 * The tables inside table cells, the innermost first (each laid out before the cell holding
 * it), with how deep each one is (1 for a table in a cell of a table in the text).
 */
export function nestedTables(t) {
    const out = [];
    const seen = new Set();
    const held = new Set();
    for (const o of Object.values(t.objects)) {
        if (o.kind === 'table')
            for (const row of o.table.rows)
                for (const c of row)
                    for (const r of c.runs)
                        if (r.obj !== undefined && t.objects[r.obj]?.kind === 'table')
                            held.add(r.obj);
    }
    const visit = (id, depth) => {
        const o = t.objects[id];
        if (o?.kind !== 'table')
            return;
        for (const row of o.table.rows)
            for (const c of row)
                for (const r of c.runs) {
                    if (r.obj === undefined || t.objects[r.obj]?.kind !== 'table' || seen.has(r.obj))
                        continue;
                    seen.add(r.obj);
                    visit(r.obj, depth + 1);
                    out.push({ id: r.obj, depth: depth + 1, parent: id });
                }
    };
    for (const [k, o] of Object.entries(t.objects)) {
        const id = Number(k);
        if (o.kind === 'table' && !held.has(id)) {
            seen.add(id);
            visit(id, 0);
        }
    }
    return out;
}
/** The table cell an object sits in (a structure or picture in a table), or null for one in the text. */
export function cellHolding(t, id) {
    for (const [k, o] of Object.entries(t.objects)) {
        if (o.kind !== 'table')
            continue;
        for (let r = 0; r < o.table.rows.length; r++) {
            const c = o.table.rows[r].findIndex((cell) => cell.runs.some((x) => x.obj === id));
            if (c >= 0)
                return { id: Number(k), r, c };
        }
    }
    return null;
}
/** Every object the text uses, with those inside tables. */
export function usedObjects(t) {
    const used = new Set(objectsInText(flatRuns(t)));
    // with those in the headers and footers
    if (t.hf)
        for (const id of hfObjectIds(allHf({ hf: t.hf, paras: t.paras }), t.objects))
            used.add(id);
    // and those inside them (citations in footnotes), at any depth: a Set's loop also visits the ids
    // added while it runs (an equation in a text box in a table cell)
    for (const id of used)
        for (const x of innerObjects(t.objects[id]))
            used.add(x);
    return used;
}
/** Keep only the objects the text still uses (before saving). */
export function pruneObjects(t) {
    t = promoteCompoundMentions(t);
    const used = usedObjects(t);
    const objects = {};
    for (const [k, v] of Object.entries(t.objects))
        if (used.has(Number(k)))
            objects[Number(k)] = v;
    return { ...t, objects };
}
/** Where each object's character is in the text. */
/**
 * Moving an in-line figure (the one character at `at`) to the text place `to`: where to put the copy
 * first and then where the old one is left to delete. Null when the drop is on or beside itself.
 */
export function inlineMove(at, to) {
    if (to === null || to === at || to === at + 1)
        return null;
    return to > at ? { insertAt: to, removeAt: at } : { insertAt: to, removeAt: at + 1 };
}
export function objectOffsets(runs) {
    const out = new Map();
    let at = 0;
    for (const r of runs) {
        if (r.obj !== undefined)
            for (let i = 0; i < r.text.length; i++)
                if (!out.has(r.obj))
                    out.set(r.obj, at + i);
        at += r.text.length;
    }
    return out;
}
/** What compound numbers count: each new compound gets the next number, in order of first mention. */
export const COMPOUND = 'Compound';
/**
 * Compound numbers whose first mention (the number itself) was deleted while later mentions
 * remain: the first mention left stands in for it (by the deleted number's id, the mention's id).
 */
export function compoundStandIns(t, order) {
    const out = new Map();
    let present = null;
    for (const id of order) {
        const o = t.objects[id];
        if (o?.kind !== 'ref')
            continue;
        const s = t.objects[o.target];
        if (s?.kind !== 'seq' || s.name !== COMPOUND)
            continue;
        present ??= new Set(order);
        if (!present.has(o.target) && !out.has(o.target))
            out.set(o.target, id);
    }
    return out;
}
/**
 * The same made real (before saving): the first mention left becomes the number, with its link
 * to the SI, and the other mentions refer to it.
 */
export function promoteCompoundMentions(t) {
    const standIns = compoundStandIns(t, objectsInText(flatRuns(t)));
    if (!standIns.size)
        return t;
    const objects = { ...t.objects };
    for (const [seq, ref] of standIns)
        objects[ref] = objects[seq];
    const retarget = (o) => (o.kind === 'ref' && standIns.has(o.target) ? { ...o, target: standIns.get(o.target) } : o);
    for (const [k, o] of Object.entries(objects)) {
        const id = Number(k);
        if (o.kind === 'ref' && standIns.has(o.target) && standIns.get(o.target) !== id)
            objects[id] = retarget(o);
    }
    for (const seq of standIns.keys())
        delete objects[seq];
    return { ...t, objects };
}
/**
 * The objects of a copy pasted into a document, each under a new id (`ids`: its id in the copy →
 * here). A compound number copied from this same document (`sameDoc`) must not give one compound
 * two numbers: while its number is still in the text the copy is another mention of it, and when
 * its number was cut out it is put back as it was (so the mentions left still refer to it).
 */
export function pastedObjects(t, own, sameDoc) {
    let next = nextObjectId(t);
    const ids = new Map();
    const objects = { ...t.objects };
    const inText = sameDoc ? new Set(objectsInText(flatRuns(t))) : null;
    const sameNumber = (k, o) => {
        const mine = t.objects[k];
        return !!inText && o.kind === 'seq' && o.name === COMPOUND && mine?.kind === 'seq' && mine.name === COMPOUND && JSON.stringify(mine.si ?? {}) === JSON.stringify(o.si ?? {});
    };
    for (const [k, o] of Object.entries(own)) {
        const was = Number(k);
        if (sameNumber(was, o) && !inText.has(was)) {
            ids.set(was, was);
            inText.add(was);
            continue;
        }
        const id = next++;
        ids.set(was, id);
        objects[id] = sameNumber(was, o) ? { kind: 'ref', target: was } : o;
    }
    // figures copied as a group are a group of their own here, never part of one already in the document
    const used = new Set(Object.values(t.objects).map((o) => floatOf(o)?.group));
    const groups = new Map();
    for (const id of ids.values()) {
        const g = t.objects[id] ? undefined : floatOf(objects[id])?.group;
        if (g !== undefined)
            groups.set(g, [...groups.get(g) ?? [], id]);
    }
    let free = 1;
    for (const members of groups.values()) {
        while (used.has(free))
            free++;
        // (one figure of a group, copied without the others, is in no group)
        const g = members.length > 1 ? free++ : undefined;
        for (const id of members) {
            const { group: _g, ...fl } = floatOf(objects[id]);
            objects[id] = { ...objects[id], float: g === undefined ? fl : { ...fl, group: g } };
        }
    }
    // a reference copied from another document, to a caption or number that was not copied with it, points at nothing here (its number there is some other object's here)
    if (!sameDoc)
        for (const id of ids.values()) {
            const o = objects[id];
            if (o.kind === 'ref' && !ids.has(o.target))
                objects[id] = { ...o, target: -1 };
        }
    return { ids, objects };
}
/** The compound numbers (Compound seq fields) in the order of the text, tables included. */
export function compoundSeqs(t) {
    return objectsInText(flatRuns(t)).filter((id) => { const o = t.objects[id]; return o?.kind === 'seq' && o.name === COMPOUND; });
}
/**
 * A sequence's number after a caption number of it, `n` the number before: one more; for a SEQ
 * field kept as Word had it, as Word counts it (Word's field reference, SEQ): \c repeats the
 * number before, \r starts again at its number, \s (again at each heading) at the number it showed.
 */
export function seqStep(o, n) {
    const sw = o.switches;
    if (sw === undefined)
        return n + 1;
    if (/\\c\b/i.test(sw))
        return n;
    const r = /\\r\s*(\d+)/i.exec(sw);
    if (r)
        return Number(r[1]);
    const t = o.text?.trim() ?? '';
    // (\s written with or without a space before its heading level: \s 1, \s1)
    if (/\\s(?![a-z])/i.test(sw)) {
        // (the number it showed, in arabic numbers, roman numerals (\* ROMAN, \* roman) or letters (\* ALPHABETIC: A to Z, then AA, BB…))
        if (/^\d+$/.test(t))
            return Number(t);
        const roman = /\\\*\s*roman\b/i.test(sw) ? romanValue(t) : null;
        if (roman)
            return roman;
        if (/\\\*\s*alphabetic\b/i.test(sw) && /^([a-z])\1*$/i.test(t))
            return (t.length - 1) * 26 + t.toLowerCase().charCodeAt(0) - 96;
        // (another format led by its number, as \* Ordinal's 1st)
        const lead = /^(\d+)/.exec(t);
        if (lead)
            return Number(lead[1]);
        // (in words: \* CardText's "three", \* OrdText's "third")
        if (/\\\*\s*(?:cardtext|ordtext)\b/i.test(sw)) {
            const words = numberWords(t);
            if (words !== null)
                return words;
        }
    }
    return n + 1;
}
// (Maps, not objects: a word from a file such as "constructor" must not find anything through the prototype)
const WORD_UNITS = new Map(Object.entries({ zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }));
const WORD_TENS = new Map(Object.entries({ twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }));
/** An ordinal word's cardinal one (Word's \* OrdText: first, second, third, fifth, eighth, ninth, twelfth, twentieth, and the rest by -th). */
const ORDINAL_WORDS = new Map(Object.entries({ first: 'one', second: 'two', third: 'three', fifth: 'five', eighth: 'eight', ninth: 'nine', twelfth: 'twelve' }));
/**
 * The number words say, as Word's \* CardText ("twenty-one", "one hundred five") and \* OrdText
 * ("twenty-first") show it, up to 999,999; null when they are not such a number.
 */
export function numberWords(text) {
    // (spaces, hyphens and the non-breaking hyphen Word may write between the words of a number)
    const parts = text.toLowerCase().trim().split(/[\s\-\u2010\u2011]+/).filter((w) => w && w !== 'and');
    if (!parts.length || parts.length > 12)
        return null;
    // (only the last word of an ordinal is one)
    const last = parts[parts.length - 1];
    const card = ORDINAL_WORDS.get(last) ?? (/(?:hundred|thousand|ie)th$/.test(last) ? last.replace(/ieth$/, 'y').replace(/th$/, '') : last.endsWith('th') ? last.slice(0, -2) : last);
    parts[parts.length - 1] = card;
    let total = 0, group = 0;
    for (const w of parts) {
        const unit = WORD_UNITS.get(w), tens = WORD_TENS.get(w);
        if (unit !== undefined)
            group += unit;
        else if (tens !== undefined)
            group += tens;
        else if (w === 'hundred')
            group = (group || 1) * 100;
        else if (w === 'thousand') {
            total += (group || 1) * 1000;
            group = 0;
        }
        else
            return null;
    }
    const n = total + group;
    return Number.isInteger(n) && n >= 0 ? n : null;
}
/** A roman numeral's value (either case), or null when it isn't one written the usual way. */
function romanValue(text) {
    const t = text.toLowerCase();
    if (!/^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(t) || !t)
        return null;
    const val = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let n = 0;
    for (let i = 0; i < t.length; i++)
        n += val[t[i]] < (val[t[i + 1]] ?? 0) ? -val[t[i]] : val[t[i]];
    return n;
}
/**
 * What each field shows: a caption's number counts the captions of its name before it (the
 * third Figure caption shows 3); a reference shows its caption's label and number, as Word's
 * "label and number" does: the caption's text from its start up to the number ("Figure S3").
 * A reference to a compound shows just its number. A citation shows the numbers of the
 * references it cites (in the order references are first cited).
 * Text the markup view leaves out (`gone`: deleted text in No Markup) takes no number, and is given none here;
 * a reference still shown to a caption left out keeps the text it has with everything counted, until the deletion is accepted.
 * `numbers`, if given, is filled with the count each caption number reached (a hidden one shows nothing, but a file writes the number it counts to).
 */
export function fieldTexts(t, pages, pageCount, gone, numbers) {
    const shown = new Map();
    const counts = new Map();
    const top = t.runs, whole = t;
    const resets = headingResets(t, gone);
    // numbers inside tables count in their place too
    t = { ...t, runs: flatRuns(t, false, gone) };
    const order = objectsInText(t.runs);
    let foot = 0, end = 0;
    // a compound number deleted while later mentions remain: the first of them is the number now
    const standIns = order.some((id) => t.objects[id]?.kind === 'ref') ? compoundStandIns(t, order) : null;
    for (const id of order) {
        const o = t.objects[id];
        if (o?.kind === 'ref' && standIns?.get(o.target) === id) {
            const n = (counts.get(COMPOUND) ?? 0) + 1;
            counts.set(COMPOUND, n);
            shown.set(id, String(n));
            shown.set(o.target, String(n));
            continue;
        }
        // footnotes and endnotes are numbered apart, each in its own format
        if (o?.kind === 'note') {
            shown.set(id, o.end ? noteLabel(++end, t.notes?.end ?? END_FORMAT) : noteLabel(++foot, t.notes?.foot ?? FOOT_FORMAT));
            continue;
        }
        if (o?.kind === 'form') {
            shown.set(id, formShown(o));
            continue;
        }
        if (o?.kind === 'si') {
            shown.set(id, o.text || '??');
            continue;
        }
        if (o?.kind !== 'seq')
            continue;
        // (one that starts again at each heading of a level, \s, counts from 0 after such a heading: what a hidden one with no number kept shows)
        const n = seqStep(o, resets?.(id, o) ? 0 : counts.get(o.name) ?? 0);
        counts.set(o.name, n);
        numbers?.set(id, n);
        // (one kept as Word had it but with no result in its file: the number it counts to; a hidden one shows nothing but its cached number stays in its text)
        shown.set(id, o.hidden ? SEQ_HIDDEN_TEXT : o.text || String(n));
    }
    if (order.some((id) => t.objects[id]?.kind === 'ref')) {
        const lined = flatRuns({ runs: top, objects: t.objects }, true, gone);
        const text = rt.plainText(lined);
        const at = objectOffsets(lined);
        let everything = null;
        for (const id of order) {
            const o = t.objects[id];
            if (o?.kind !== 'ref')
                continue;
            // (a hidden caption number shows nothing, in a reference to it too: no invisible character in its text)
            if (standIns?.has(o.target)) {
                shown.set(id, shown.get(o.target).split(SEQ_HIDDEN_TEXT).join(''));
                continue;
            }
            const target = at.get(o.target);
            if (target === undefined || !shown.has(o.target)) {
                if (gone)
                    everything ??= fieldTexts(whole);
                shown.set(id, everything?.get(id) ?? 'Error! Reference source not found.');
                continue;
            }
            const seq = t.objects[o.target];
            if (seq?.kind === 'seq' && seq.name === COMPOUND) {
                shown.set(id, shown.get(o.target).split(SEQ_HIDDEN_TEXT).join(''));
                continue;
            }
            shown.set(id, labelText(text, target, (i) => objectAtChar(lined, i), shown).split(SEQ_HIDDEN_TEXT).join('').trim());
        }
    }
    // (citations in footnotes too, as note styles put them)
    if (Object.values(t.objects).some((o) => o.kind === 'cite'))
        for (const [id, s] of citationTexts({ ...t, runs: top }, gone))
            shown.set(id, s);
    if (order.some((id) => t.objects[id]?.kind === 'field')) {
        const at = objectParas({ runs: top, objects: t.objects });
        const doc = { runs: top, paras: t.paras ?? [], objects: t.objects, props: t.props, gone, shown };
        const cache = {};
        for (const id of order) {
            const o = t.objects[id];
            if (o?.kind === 'field')
                shown.set(id, fieldText(o, doc, at.get(id) ?? 0, pages, pageCount, cache) || (needsPages(o) ? '1' : ''));
        }
    }
    return shown;
}
/**
 * What each field shows in a saved file: as fieldTexts in the view shown (`gone`), and for the fields
 * that view leaves out, still in the file as tracked changes, what they show with everything counted.
 */
export function savedFieldTexts(t, pages, pageCount, gone, numbers) {
    const shown = fieldTexts(t, pages, pageCount, gone, numbers);
    if (!gone)
        return shown;
    const all = new Map();
    for (const [id, s] of fieldTexts(t, pages, pageCount, undefined, all))
        if (!shown.has(id))
            shown.set(id, s);
    for (const [id, n] of all)
        if (numbers && !numbers.has(id))
            numbers.set(id, n);
    return shown;
}
/**
 * For caption numbers that start again at each heading of a level (SEQ's \s n: at Heading n, and so at the headings above it), whether one
 * comes after such a heading with no number of its name between: null when the text has no styles or no such caption number. Each caption
 * number is asked in the order of the text, once.
 */
function headingResets(t, gone) {
    const styles = t.styles;
    if (!styles || !Object.values(t.objects).some((o) => o.kind === 'seq' && o.switches !== undefined && /\\s\s*\d/i.test(o.switches)))
        return null;
    const at = objectParas(t);
    const paras = fitParas(t.paras ?? [], paraCount(rt.plainText(t.runs)));
    const levels = paras.map((ps) => styleOf({ styles }, ps).outline ?? 0);
    if (gone) {
        // (a heading the view leaves out starts nothing again; paragraphs joined by a mark it leaves out are one, in the style of the first with text shown, or the last)
        const shows = levels.map(() => false), joined = levels.map(() => false);
        let q = 0;
        for (const r of t.runs) {
            const off = gone(r);
            r.text.split('\n').forEach((x, i) => { if (i)
                joined[q++] = off; if (x && !off)
                shows[q] = true; });
        }
        for (let a = 0; a < levels.length;) {
            let b = a;
            while (joined[b] && b + 1 < levels.length)
                b++;
            let own = a;
            while (own < b && !shows[own])
                own++;
            for (let p = a; p <= b; p++)
                if (p !== own)
                    levels[p] = 0;
            a = b + 1;
        }
    }
    // (each level's last heading at or before each paragraph, made when a caption number of that level is first met)
    const upTo = new Map();
    const lastHead = (n, p) => {
        let a = upTo.get(n);
        if (!a) {
            a = [];
            let last = -1;
            for (let q = 0; q < levels.length; q++) {
                if (levels[q] >= 1 && levels[q] <= n)
                    last = q;
                a.push(last);
            }
            upTo.set(n, a);
        }
        return a[Math.min(p, a.length - 1)] ?? -1;
    };
    // (where the last number of each name was: a heading after it starts the count again)
    const seen = new Map();
    return (id, o) => {
        // (one that repeats the number before it, \c, starts nothing again: it shows that number, as Word does; one set to a number, \r, is that number)
        if (o.switches !== undefined && /\\c\b/i.test(o.switches))
            return false;
        const p = at.get(id) ?? 0;
        const before = seen.get(o.name);
        seen.set(o.name, p);
        const lv = o.switches === undefined ? null : /\\s\s*(\d)/i.exec(o.switches);
        if (!lv || /\\r\s*\d/i.test(o.switches))
            return false;
        const h = lastHead(Math.max(1, Number(lv[1])), p);
        return h >= 0 && (before === undefined || h > before);
    };
}
/** The paragraph each object is in (an object in a table's cell, also in a table in a cell at any depth: the outer table's paragraph). */
export function objectParas(t) {
    const out = new Map();
    let p = 0;
    for (const r of t.runs) {
        if (r.obj !== undefined) {
            out.set(r.obj, p);
            // (without calling itself, each object once: a damaged file's table that holds itself is met once)
            const stack = [...innerObjects(t.objects[r.obj])];
            while (stack.length) {
                const inner = stack.pop();
                if (out.has(inner))
                    continue;
                out.set(inner, p);
                for (const x of innerObjects(t.objects[inner]))
                    stack.push(x);
            }
        }
        else
            for (const ch of r.text)
                if (ch === '\n')
                    p++;
    }
    return out;
}
/** What a form field shows: its entry (five wide spaces when empty, as in Word), its box ticked or not, its item chosen. */
export function formShown(o) {
    if (o.type === 'check')
        return o.checked ? '\u2612' : '\u2610';
    if (o.type === 'drop')
        return o.value || (o.value === '' && o.items?.includes('') ? EMPTY_FORM : o.items?.[0] || EMPTY_FORM);
    return o.value || EMPTY_FORM;
}
/** How form fields are shaded (Word's grey). */
export const FORM_SHADE = '#d9d9d9';
/** An empty text field's look in Word: five en spaces, shaded. */
export const EMPTY_FORM = '\u2002'.repeat(5);
/** The object whose character is at an offset. */
function objectAtChar(runs, offset) {
    let at = 0;
    for (const r of runs) {
        if (offset < at + r.text.length)
            return r.obj;
        at += r.text.length;
    }
    return undefined;
}
/** A caption's label and number: its paragraph's text from the start through the number at `at`. */
function labelText(text, at, objAt, shown) {
    const start = text.lastIndexOf('\n', at - 1) + 1;
    let out = '';
    for (let i = start; i <= at; i++) {
        if (text[i] === OBJECT_CHAR) {
            const id = objAt(i);
            out += id !== undefined ? shown.get(id) ?? '' : '';
        }
        else
            out += text[i];
    }
    return out;
}
/** The kinds of caption, with what each counts. */
export const CAPTION_NAMES = ['Figure', 'Scheme', 'Table', 'Chart', 'Equation'];
/**
 * A new caption paragraph's runs: "Figure 1. " with the label and number in bold, as journals
 * set them, then a space for the caption itself. `prefix` goes before the number (S for S1).
 */
export function captionRuns(name, prefix, seqId, style) {
    const bold = { ...style, bold: true };
    return [
        { ...bold, text: `${name} ${prefix}` },
        objectRun(seqId, bold),
        { ...bold, text: '.' },
        { ...style, text: ' ' },
    ];
}
// ---------------------------------------------------------------- paragraphs
/** The paragraph range around an offset (start, end, index). */
export function paragraphAt(t, offset) {
    const text = rt.plainText(t.runs);
    let index = 0;
    for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1))
        index++;
    return { index, ...paraRange(text, index) };
}
/** Text of a document without objects (for word counts, searching and plain copies). */
export function documentPlainText(t) {
    const shown = fieldTexts(t);
    let out = '';
    for (const r of t.runs) {
        if (r.obj === undefined) {
            out += r.text;
            continue;
        }
        const s = shown.get(r.obj);
        // (a hidden caption number is nothing: no invisible character in a plain copy)
        if (s !== undefined)
            out += s.split(SEQ_HIDDEN_TEXT).join('');
    }
    return out;
}
/** The document's default tab stops apart, in points (Word's 0.5 in when not set). */
export function defaultTabOf(t) {
    return t.defaultTab !== undefined && Number.isFinite(t.defaultTab) && t.defaultTab > 0 ? t.defaultTab : DEFAULT_TAB;
}

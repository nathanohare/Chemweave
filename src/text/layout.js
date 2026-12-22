// Laying out styled text: where every piece of text goes, line by line. One layout serves the
// page (captions and text boxes), the pictures made for Word and PowerPoint, and the text
// editor (caret, selection, clicking into text), so all of them agree to the point.
//
// A text has paragraphs (split at line breaks), each with its own list bullet or number,
// indent, spacing and alignment. In a text box (`wrap` set) lines also break between words to
// fit its width; a word longer than the width sticks out, as in ChemDraw. Coordinates are in points with
// the origin at the left end of the first line's baseline, as captions are placed.
import { textFx } from './fx';
import { formulaRunParts } from '../richtext';
import { fitParas, laidParas, listMarkers, paraCount } from './paragraphs';
import { fallbackFonts, lineFactor } from './font-standins';
import { bracketDirs, dirChunks, hasRtl, visualOrder } from './bidi';
import { wordLook } from './word-look';
export const FONT_STACK = "Arial, 'Liberation Sans', Helvetica, sans-serif";
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'math']);
/**
 * A font's name as CSS can read it in a font list: quoted, unless it is already quoted, a list,
 * or a generic family. Unquoted, a name with a word starting with a digit (Source Sans 3) is not
 * valid CSS, and the browser then ignores the whole font setting.
 */
export function cssFamily(name) {
    const n = name.trim();
    if (!n || /^['"]/.test(n) || n.includes(',') || GENERIC.has(n.toLowerCase()))
        return n;
    return `"${n.replace(/["\\]/g, '')}"`;
}
/**
 * A font, then the usual fallbacks: first a free font with the same letter widths where there is
 * one (Carlito for Calibri, Caladea for Cambria, Times New Roman or Tinos for a serif font), so
 * text keeps its line breaks on a computer without the font.
 */
export const withStack = (font) => {
    const extra = fallbackFonts(font);
    return `${cssFamily(font)}, ${extra.length ? `${extra.map(cssFamily).join(', ')}, ` : ''}${FONT_STACK}`;
};
/**
 * Added to the style a document measures unkerned text with (Word's kerning off). Only documents'
 * measures (documentMeasure) are given it; they take it off before measuring on screen.
 */
export const NO_KERN = 'nokern ';
const NO_CUT = { left: 0, right: 0 };
/** Word's default tab stops: every half inch from the left margin. */
export const DEFAULT_TAB = 36;
/** Small capitals' size, as a part of the text's. */
export const SMALL_CAPS = 0.8;
/** Fraction of the text size above and below the baseline (Arial). */
export const ASCENT = 0.8;
export const DESCENT = 0.25;
/**
 * How narrow Word (2013 on) lets the spaces of a justified line get to fit one more word on it,
 * as a part of their width. Measured from Word's own PDF of a document: the narrowest spaces in
 * its justified lines are about 0.76 to 0.8 of a space (LibreOffice's Word-compatible
 * justification allows 0.8); not a value Word publishes.
 */
export const SQUEEZE = 0.8;
/** Single line spacing as a multiple of the text size. */
export const SINGLE = 1.15;
/**
 * PowerPoint's single line spacing as a multiple of the text size: it spaces lines at the
 * percentage times 1.2 times the size (90% of 20 pt is 21.6 pt, 120% is 28.8 pt). Used for text
 * on slides (TextFrame.single); Word's line spacing is its own.
 */
export const PPT_SINGLE = 1.2;
/**
 * ChemDraw's variable line spacing, measured from its own drawings (Arial and Times New Roman,
 * 10 and 20 point): a line's baseline is 7/6 of its ink's height above the baseline below the
 * line above's, plus how far the line above's ink reaches below it. So AAA under BBB is 0.83 of
 * the size apart, x under x 0.61, and lll under ggg 1.04. A line with no ink counts as capitals.
 */
function inkGap(above, line) {
    const reach = (l) => {
        let up = 0, down = 0;
        for (const p of l.pieces) {
            if (!p.text.trim())
                continue;
            const [a, d] = inkOf(p.text, p.size, p.family, p.style);
            up = Math.max(up, a - p.dy);
            down = Math.max(down, d + p.dy);
        }
        return up > 0 ? [up, down] : [0.716 * l.size, 0];
    };
    return (7 / 6) * reach(line)[0] + reach(above)[1];
}
let inkCtx;
/** How far text's ink reaches above and below its baseline: the browser's measure, else a close guess. */
function inkOf(text, size, family, style) {
    if (inkCtx === undefined) {
        try {
            inkCtx = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d') : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
        }
        catch {
            inkCtx = null;
        }
    }
    if (inkCtx) {
        inkCtx.font = `${style}100px ${family}`;
        const m = inkCtx.measureText(text);
        if (Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent))
            return [(m.actualBoundingBoxAscent / 100) * size, (m.actualBoundingBoxDescent / 100) * size];
    }
    // capitals, digits and letters with ascenders; x-height letters; descenders (Arial's proportions)
    const up = /[A-Z0-9bdfhiklt()[\]{}|/\\'"!?#$%&@]/.test(text) ? 0.716 : /[a-z]/.test(text) ? 0.53 : 0.716;
    const down = /[gjpqy()[\]{}|,;Q]/.test(text) ? 0.21 : 0;
    return [up * size, down * size];
}
/**
 * Text in capitals (all caps), or in small capitals: lower-case letters as capitals, smaller.
 * Letters whose capital is longer (ß) stay as they are, so every place in the text keeps its offset.
 */
function capsParts(text, small) {
    const out = [];
    for (const ch of text) {
        const up = ch.toUpperCase();
        const lower = up !== ch && up.length === ch.length;
        const t = lower ? up : ch;
        const sm = small && lower;
        const last = out[out.length - 1];
        if (last && last.small === sm)
            last.text += t;
        else
            out.push({ text: t, small: sm });
    }
    return out;
}
/** Cut runs into pieces of one look, with formula style worked out, paragraph by paragraph. */
/**
 * Subscripts and superscripts: their size and how far they are lowered and raised, as fractions of
 * the text's size. Drawings and slides keep the program's own; documents (lines stacked as boxes,
 * as Word's) use Word's, measured on Word's own PDFs (12 pt Times New Roman: 8 pt figures, a
 * subscript's baseline 0.08 em down, a superscript's a third of an em up), so text spaced for Word
 * (a subscript lowered more with Word's position) doesn't reach the next line.
 */
export const SCRIPTS = { size: 0.75, sub: 0.22, sup: 0.42 };
export const WORD_SCRIPTS = { size: 2 / 3, sub: 0.08, sup: 1 / 3 };
function segments(runs, defaultSize, n, sc = SCRIPTS, font) {
    const segs = Array.from({ length: n }, () => []);
    // the size (and font) an empty paragraph takes: that of the text its line break was typed in
    const sizes = Array.from({ length: n }, () => 0);
    const fams = Array.from({ length: n }, () => (font ? withStack(font) : FONT_STACK));
    let p = 0, off = 0;
    if (runs.length) {
        sizes[0] = runs[0].size ?? defaultSize;
        if (runs[0].font)
            fams[0] = withStack(runs[0].font);
    }
    for (const [k, r] of runs.entries()) {
        const from0 = { p, k: segs[p]?.length ?? 0 };
        collect(r, k);
        // hidden text (a markup view's): every piece the run made
        if (r.hide)
            for (let q = from0.p; q <= Math.min(p, n - 1); q++)
                for (const sg of segs[q].slice(q === from0.p ? from0.k : 0))
                    sg.hide = true;
    }
    return { segs, sizes, fams };
    function collect(r, k) {
        const base = r.size ?? defaultSize;
        const style = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}`;
        const family = r.font ? withStack(r.font) : FONT_STACK;
        if (r.obj !== undefined) {
            // each object character is a piece of its own (a field in superscript, a citation, shows its text raised)
            const size = r.sub || r.sup ? base * sc.size : base;
            // a run raised or lowered by some points (Word's position) moves on top of that
            const dy = (r.sub ? base * sc.sub : r.sup ? -base * sc.sup : 0) - (r.raise ?? 0);
            for (const ch of r.text) {
                if (ch === '\n') {
                    off++;
                    p++;
                    if (p < n) {
                        sizes[p] = base;
                        fams[p] = family;
                    }
                    continue;
                }
                if (p < n)
                    segs[p].push({ text: ch, start: off, size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, highlight: r.highlight, obj: r.obj });
                off += ch.length;
            }
            return;
        }
        const from = { p, k: segs[p]?.length ?? 0 };
        const parts = r.formula && !r.sub && !r.sup ? formulaRunParts(runs, k) : [{ text: r.text, pos: r.sub ? 'sub' : r.sup ? 'sup' : 'base' }];
        for (const part of parts) {
            const small = part.pos !== 'base';
            const size = small ? base * sc.size : base;
            const dy = (part.pos === 'sub' ? base * sc.sub : part.pos === 'sup' ? -base * sc.sup : 0) - (r.raise ?? 0);
            const chunks = part.text.split('\n');
            chunks.forEach((t, i) => {
                if (i > 0) {
                    off++;
                    p++;
                    if (p < n) {
                        sizes[p] = base;
                        fams[p] = family;
                    }
                }
                if (!t || p >= n) {
                    off += t.length;
                    return;
                }
                // tabs are pieces of their own (their width depends on where they are)
                t.split('\t').forEach((piece, k) => {
                    if (k > 0) {
                        segs[p].push({ text: '\t', start: off, size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, highlight: r.highlight, tab: true, w: 0 });
                        off++;
                    }
                    if (!piece)
                        return;
                    const caps = r.smallCaps || r.allCaps ? capsParts(piece, !!r.smallCaps && !r.allCaps) : [{ text: piece, small: false }];
                    for (const c of caps) {
                        segs[p].push({ text: c.text, start: off, size: c.small ? size * SMALL_CAPS : size, base, dy, family, style, color: r.color, underline: r.underline, strike: r.strike, highlight: r.highlight });
                        off += c.text.length;
                    }
                });
            });
        }
        // character spacing goes on every piece the run made
        if (r.spacing)
            for (let q = from.p; q <= Math.min(p, n - 1); q++)
                for (const sg of segs[q].slice(q === from.p ? from.k : 0))
                    sg.spacing = r.spacing;
        // and so do its text effects
        const fx = textFx(r);
        if (fx)
            for (let q = from.p; q <= Math.min(p, n - 1); q++)
                for (const sg of segs[q].slice(q === from.p ? from.k : 0))
                    sg.fx = fx;
        // and Word's character effects kept from the file
        const look = r.wrx || r.wfx ? wordLook(r) : undefined;
        if (look)
            for (let q = from.p; q <= Math.min(p, n - 1); q++)
                for (const sg of segs[q].slice(q === from.p ? from.k : 0))
                    sg.look = look;
        if (r.raise)
            for (let q = from.p; q <= Math.min(p, n - 1); q++)
                for (const sg of segs[q].slice(q === from.p ? from.k : 0))
                    sg.raised = true;
    }
}
/**
 * Places a line may break before (offsets into the paragraph): after spaces, and after a hyphen
 * or slash inside a word, as ChemDraw breaks lines; and either side of a figure (`around`).
 * Documents (`word`) break as Word does: after a hyphen or dash, but not after a slash ("EtOAc/hexanes")
 * or a degree sign.
 */
export function breakPoints(text, around = new Set(), word = false) {
    const out = [];
    for (let i = 1; i < text.length; i++) {
        const prev = text[i - 1], ch = text[i];
        if (prev === ' ' && ch !== ' ')
            out.push(i);
        else if ((around.has(i) || around.has(i - 1)) && ch !== ' ')
            out.push(i);
        else if ((prev === '-' || prev === '–' || prev === '—' || (prev === '/' && !word)) && ch !== ' ' && i >= 2 && /[\p{L}\p{N})\]]/u.test(text[i - 2]))
            out.push(i);
        // ChemDraw also breaks between a degree sign and a letter ("−78 °" | "C")
        else if (prev === '°' && !word && /\p{L}/u.test(ch))
            out.push(i);
    }
    out.push(text.length);
    return out;
}
/** Word's soft (optional) hyphen: no width, and a hyphen only where a line breaks at it. */
const SHY = '\u00ad';
const unshy = (t) => (t.includes(SHY) ? t.split(SHY).join('') : t);
export function layoutText(f, defaultSize, measure) {
    if (f.fit === 'shrink' && f.boxH && f.boxH > 0)
        return shrunk(f, defaultSize, measure);
    if (f.cols && f.cols > 1 && f.wrap !== undefined)
        return inColumns(f, defaultSize, measure);
    return layoutPlain(f, defaultSize, measure);
}
/** Height of a layout from the top of its first line to the bottom of its last. */
const heightOf = (lay) => lay.box.y2 - lay.box.y1;
/**
 * Shrink text on overflow: the largest size, in steps of PowerPoint's fontScale, at which the
 * text fits its box's height.
 */
function shrunk(f, defaultSize, measure) {
    const plain = { ...f, fit: undefined };
    const full = layoutText(plain, defaultSize, measure);
    if (heightOf(full) <= f.boxH + 0.01)
        return full;
    const at = (k) => layoutText({
        ...plain,
        runs: f.runs.map((r) => ({ ...r, size: (r.size ?? defaultSize) * k })),
        lineHeight: f.lineHeight !== undefined ? f.lineHeight * k : undefined,
    }, defaultSize * k, measure);
    let lo = 0.25, hi = 1;
    for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (heightOf(at(mid)) <= f.boxH)
            lo = mid;
        else
            hi = mid;
    }
    const k = Math.floor(lo * 40) / 40;
    return { ...at(k), fontScale: k };
}
/**
 * Text in columns: laid out to a column's width, then its lines shared between the columns,
 * filling each to the box's height (or evenly, in a box that grows with its text).
 */
function inColumns(f, defaultSize, measure) {
    const n = Math.max(2, Math.min(16, Math.round(f.cols)));
    const gap = Math.max(0, f.colGap ?? 0);
    const w = Math.max(1, (f.wrap - gap * (n - 1)) / n);
    const lay = layoutPlain({ ...f, cols: undefined, wrap: w }, defaultSize, measure);
    const ls = lay.lines;
    const top0 = ls[0].y - (ls[0].above ?? ls[0].ascent);
    const per = Math.ceil(ls.length / n);
    let col = 0, colTop = top0, inCol = 0;
    let y2 = -Infinity;
    for (const l of ls) {
        const bottom = l.y + (l.below ?? l.descent);
        const full = f.boxH ? inCol > 0 && bottom - colTop > f.boxH + 0.01 : inCol >= per;
        if (full && col < n - 1) {
            col++;
            colTop = l.y - (l.above ?? l.ascent);
            inCol = 0;
        }
        const dx = col * (w + gap), dy = top0 - colTop;
        l.y += dy;
        l.x += dx;
        l.left += dx;
        for (const g of l.pieces)
            g.x += dx;
        if (l.marker)
            l.marker = { ...l.marker, x: l.marker.x + dx };
        l.band = [dx, dx + w];
        inCol++;
        y2 = Math.max(y2, l.y + (l.below ?? l.descent));
    }
    return { ...lay, boxWidth: f.wrap, box: { x1: 0, y1: top0, x2: f.wrap, y2 } };
}
function layoutPlain(f, defaultSize, measure) {
    const text = f.runs.map((r) => r.text).join('');
    const n = paraCount(text);
    const paras = laidParas(fitParas(f.paras, n));
    const markers = f.markers ?? listMarkers(paras);
    const { segs, sizes, fams } = segments(f.runs, defaultSize, n, f.boxes ? WORD_SCRIPTS : SCRIPTS, f.font);
    const spacing = f.lineSpacing && f.lineSpacing > 0 ? f.lineSpacing : 1;
    const lines = [];
    let paraStart = 0;
    let y = 0;
    for (let p = 0; p < n; p++) {
        const ps = paras[p];
        const pSegs = segs[p];
        const pText = pSegs.map((s) => s.text).join('');
        const pLen = pText.length;
        /** The paragraph's paired brackets and their directions (rule N0), worked out when a line first needs them. */
        let paraBrackets = null;
        const em = pSegs.length ? pSegs[0].base : sizes[p] || defaultSize;
        const pSpacing = ps.line && ps.line > 0 ? ps.line : spacing;
        // indents: list items hang their bullet or number in front of the text
        let left = ps.indent ?? 0;
        let firstLine = 0;
        let marker;
        if (ps.list) {
            const level = Math.max(0, Math.min(8, ps.level ?? 0));
            const step = 1.6 * em;
            const markLeft = left + level * step;
            left = markLeft + (ps.list === 'number' ? 1.6 : 1.1) * em;
            const m = markers[p];
            if (m) {
                const first = pSegs[0];
                const family = first?.family ?? FONT_STACK;
                // bullets and numbers are plain (not bold or italic) unless a document says otherwise, in the colour of the text
                const style = (ps.list === 'number' && f.markerStyles?.[p]) || '';
                marker = { text: m, start: paraStart, x: markLeft, w: measure(m, em, family, style), dy: 0, size: em, family, style, color: first?.color };
                left = Math.max(left, markLeft + marker.w + 0.3 * em);
            }
        }
        else
            firstLine = ps.firstLine ?? 0;
        const right = ps.indentRight ?? 0;
        const room = f.wrap !== undefined ? Math.max(1, f.wrap - left - right) : Infinity;
        // figures and fields: their size, and what a field shows
        const around = new Set();
        for (const s of pSegs) {
            if (s.obj === undefined)
                continue;
            const box = f.inline?.(s.obj, room) ?? null;
            if (box && 'text' in box) {
                s.shown = box.text;
                s.w = measure(box.text, s.size, s.family, s.style);
            }
            else {
                s.w = box?.w ?? 0;
                s.objAscent = box?.ascent ?? 0;
                s.objDescent = box?.descent ?? 0;
                around.add(s.start - paraStart);
            }
        }
        const segWidth = (s, a, b) => s.hide ? 0 : s.obj !== undefined || s.tab ? (b > a ? s.w ?? 0 : 0) : measure(unshy(s.text.slice(a, b)), s.size, s.family, f.boxes && s.fx?.noKern ? s.style + NO_KERN : s.style) + (s.spacing ? s.spacing * (b - a) : 0);
        // the width of part of the paragraph (offsets within it), piece by piece
        const widthOf = (a, b) => {
            let w = 0;
            for (const s of pSegs) {
                const s0 = s.start - paraStart, s1 = s0 + s.text.length;
                const x0 = Math.max(a, s0), x1 = Math.min(b, s1);
                if (x1 > x0)
                    w += segWidth(s, x0 - s0, x1 - s0);
            }
            return w;
        };
        // tabs: each reaches to the next tab stop (a right, centre or decimal stop lines up the text
        // after it there); worked out for the paragraph as one line, then again for each line
        const stops = (ps.tabs ?? []).filter((x) => x.pos > 0).sort((x, y) => x.pos - y.pos);
        const lastStop = stops.length ? stops[stops.length - 1].pos : 0;
        const hasTabs = pSegs.some((s) => s.tab);
        const every = f.defaultTab && f.defaultTab > 0 ? f.defaultTab : DEFAULT_TAB;
        /** Set the widths of the tabs between two offsets of the paragraph, the first at `lineLeft` from the margin. Gives how much wider they made the line. */
        const widened = new Map();
        const fitTabs = (a, b, lineLeft, hang) => {
            let x = 0, delta = 0;
            widened.clear();
            for (let i = 0; i < pSegs.length; i++) {
                const s = pSegs[i];
                const s0 = s.start - paraStart, s1 = s0 + s.text.length;
                if (s1 <= a || s0 >= b)
                    continue;
                if (!s.tab) {
                    x += segWidth(s, Math.max(a, s0) - s0, Math.min(b, s1) - s0);
                    continue;
                }
                const at = lineLeft + x;
                let stop = stops.find((st) => st.pos > at + 0.01);
                // a hanging indent is a tab stop too (a list's or a reference's number, then a tab)
                if (hang !== null && hang > at + 0.01 && (!stop || hang < stop.pos))
                    stop = { pos: hang, kind: 'left' };
                if (!stop) {
                    stop = { pos: (Math.floor(Math.max(at, lastStop) / every + 1e-9) + 1) * every, kind: 'left' };
                    // (in a document, a tab with no stop before the right margin goes only as far as the
                    // margin, as in Word, so a tab after the last words doesn't push them onto a new line)
                    const edge = f.boxes && f.wrap ? f.wrap - (ps.indentRight ?? 0) : Infinity;
                    if (stop.pos > edge)
                        stop = { pos: Math.max(at, edge), kind: 'left' };
                }
                // the text after the tab, up to the next tab or the end of the line
                let after = 0, toPoint = -1;
                for (let j = i + 1; j < pSegs.length; j++) {
                    const n2 = pSegs[j];
                    const t0 = n2.start - paraStart;
                    if (n2.tab || t0 >= b)
                        break;
                    const t1 = Math.min(b, t0 + n2.text.length);
                    if (stop.kind === 'decimal' && toPoint < 0 && n2.obj === undefined) {
                        const dot = n2.text.slice(0, t1 - t0).search(/[.,·]/);
                        if (dot >= 0)
                            toPoint = after + segWidth(n2, 0, dot);
                    }
                    after += segWidth(n2, 0, t1 - t0);
                }
                const lead = stop.kind === 'right' ? after : stop.kind === 'center' ? after / 2 : stop.kind === 'decimal' ? (toPoint >= 0 ? toPoint : after) : 0;
                const w = Math.max(0, stop.pos - at - lead);
                // (a center or right tab widened: what it may give back when its line runs past the edge)
                if ((stop.kind === 'center' || stop.kind === 'right') && w > (s.w ?? 0))
                    widened.set(s, w - (s.w ?? 0));
                delta += w - (s.w ?? 0);
                s.w = w;
                if (stop.leader)
                    s.leader = stop.leader;
                else
                    delete s.leader;
                x += w;
            }
            return delta;
        };
        if (hasTabs)
            fitTabs(0, pLen, left + (ps.list ? 0 : firstLine), !ps.list && firstLine < 0 ? left : null);
        // words: from one break point to the next, with the spaces after them
        const words = [];
        let ws = 0;
        for (const bp of breakPoints(pText, around, !!f.boxes)) {
            let be = bp;
            while (be > ws && pText[be - 1] === ' ')
                be--;
            words.push({ start: ws, end: bp, body: widthOf(ws, be), spaces: widthOf(be, bp) });
            ws = bp;
        }
        if (!words.length)
            words.push({ start: 0, end: 0, body: 0, spaces: 0 });
        const pLines = [];
        const step = SINGLE * pSpacing * em;
        const lineGuess = ps.linePt && ps.linePt > 0 ? (ps.lineRule === 'exact' ? ps.linePt : Math.max(ps.linePt, step)) : step;
        let top = 0;
        const cutAt = () => {
            if (!f.narrow)
                return NO_CUT;
            let down = 0;
            for (let k = 0; k < 50; k++) {
                const c = f.narrow(top + down, lineGuess);
                if (!c)
                    break;
                if (!c.down)
                    return { left: c.left, right: c.right, down: down || undefined };
                down += c.down;
            }
            return down ? { left: 0, right: 0, down } : NO_CUT;
        };
        let cut = cutAt();
        if (cut.down)
            top += cut.down;
        // (spc: the width of the spaces between the line's words so far)
        let cur = null;
        let hyphensInRow = 0;
        // a document's justified line may take one more word by narrowing its spaces, as Word (2013 on)
        // does, down to SQUEEZE of their width; and spaces at the end of a document's line hang past
        // the margin, as in Word, so they don't push the last word onto the next line
        const squeeze = f.boxes && (ps.align ?? f.justify) === 'justify' ? 1 - SQUEEZE : 0;
        const trailing = (w) => (f.boxes ? 0 : w.spaces);
        const emit = (hyphen) => {
            if (cur) {
                pLines.push({ start: cur.start, end: cur.end, width: cur.width, cut, ...(hyphen ? { hyphen } : {}) });
                hyphensInRow = hyphen ? hyphensInRow + 1 : 0;
                top += lineGuess;
                cut = cutAt();
                if (cut.down)
                    top += cut.down;
            }
            cur = null;
        };
        const segAt = (at) => pSegs.find((s) => s.start - paraStart <= at && at < s.start - paraStart + s.text.length);
        /** The last soft hyphen in a word that leaves the start of it on the line; undefined when the word has none. */
        const softBreak = (w, room) => {
            const text = pText.slice(w.start, w.end);
            if (!text.includes(SHY))
                return undefined;
            const body = text.trimEnd().length;
            for (let k = body - 2; k >= 1; k--) {
                if (text[k] !== SHY)
                    continue;
                const s = segAt(w.start + k);
                if (!s || s.obj !== undefined || s.tab)
                    continue;
                const hw = measure('-', s.size, s.family, s.style);
                const width = widthOf(w.start, w.start + k + 1) + hw;
                if (width <= room + 1e-6)
                    return { at: w.start + k + 1, width, hyphen: { text: '-', start: 0, x: 0, w: hw, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, decor: true } };
            }
            return null;
        };
        /**
         * Where to break a word that doesn't fit on the line (`room` left after the line so far, its
         * spaces squeezed; `gap` without squeezing them), with the hyphen to draw; null to leave it whole.
         */
        const hyphenBreak = (w, room, gap = room) => {
            // an optional hyphen the writer put in (Word's soft hyphen) breaks the word there, hyphenation on or off
            const shy = softBreak(w, room);
            if (shy !== undefined)
                return shy;
            const hy = f.hyphenate;
            if (!hy || gap <= hy.zone || (hy.limit > 0 && hyphensInRow >= hy.limit))
                return null;
            // (in a document, as in Word, also a word in brackets, or with more after its letters:
            // "(methylenedioxy)phenylboronic" breaks in "methylenedioxy")
            const m = (f.boxes ? /^([(\[{"'\u201c\u2018]*)(\p{L}+)(\S*)\s*$/u : /^()(\p{L}+)([^\p{L}\d\s]*)\s*$/u).exec(pText.slice(w.start, w.end));
            if (!m || m[2].length < 5 || (!hy.caps && m[2] === m[2].toUpperCase()))
                return null;
            // (a name with digits after its letters, such as triethylamine-d15, is never broken, though it
            // is several words here, split after its hyphen: from the word on to the next space is looked
            // at; a locant in front, as in 4-methoxybenzaldehyde, doesn't stop it)
            let tb = w.end;
            while (tb < pText.length && !/\s/.test(pText[tb]))
                tb++;
            if (/\d/.test(pText.slice(w.start, tb)))
                return null;
            const at0 = w.start + m[1].length;
            // the word in one plain piece of text (not a formula, figure or field)
            const s = segAt(at0);
            if (!s || s.obj !== undefined || s.tab || s.start - paraStart + s.text.length < at0 + m[2].length)
                return null;
            const points = hy.points(m[2]).filter((k) => k >= 2 && k <= m[2].length - 2).sort((a, b) => b - a);
            for (const k0 of points) {
                const k = m[1].length + k0;
                const hw = measure('-', s.size, s.family, s.style);
                const width = widthOf(w.start, w.start + k) + hw;
                if (width <= room + 1e-6)
                    return { at: w.start + k, width, hyphen: { text: '-', start: 0, x: 0, w: hw, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, decor: true } };
            }
            return null;
        };
        /** The rest of a word after a break at `at`. */
        const restOf = (w, at) => {
            let be = w.end;
            while (be > at && pText[be - 1] === ' ')
                be--;
            return { start: at, end: w.end, body: widthOf(at, be), spaces: w.spaces };
        };
        for (let w of words) {
            // (a loop: the rest of a broken word starts a line and may still be too wide for it)
            for (;;) {
                const lineRoom = (pLines.length ? room : room - firstLine) - cut.left - cut.right;
                // a word fits when it and the space after it do (ChemDraw counts that space too; Word doesn't)
                // (the spaces between the words already on the line may be squeezed; counting the space before
                // this word as well matched Word's line ends less well: 283 against 307 of 504 lines)
                const give = cur ? squeeze * cur.spc : 0;
                if (cur && cur.full + w.body + trailing(w) - give > lineRoom + 1e-6) {
                    const hb = hyphenBreak(w, lineRoom - cur.full + give, lineRoom - cur.full);
                    if (hb) {
                        // the start of the word, and a hyphen, end this line; the rest starts the next
                        cur.end = hb.at;
                        cur.width = cur.full + hb.width;
                        emit(hb.hyphen);
                        w = restOf(w, hb.at);
                    }
                    else
                        emit();
                    continue;
                }
                if (!cur && w.body + trailing(w) > lineRoom + 1e-6) {
                    // a word wider than the whole line (the rest of a broken word, the first word of the
                    // paragraph, or a word moved whole to a new line): broken at the last soft hyphen or
                    // hyphenation point that fits there, so it doesn't run past the edge
                    const hb = hyphenBreak(w, lineRoom);
                    if (hb) {
                        cur = { start: w.start, end: hb.at, width: hb.width, full: hb.width, spc: 0 };
                        emit(hb.hyphen);
                        w = restOf(w, hb.at);
                        continue;
                    }
                }
                break;
            }
            if (!cur)
                cur = { start: w.start, end: w.end, width: w.body, full: w.body + w.spaces, spc: 0 };
            else {
                cur.spc += cur.full - cur.width;
                cur.end = w.end;
                cur.width = cur.full + w.body;
                cur.full += w.body + w.spaces;
            }
        }
        emit();
        if (!pLines.length)
            pLines.push({ start: 0, end: 0, width: 0, cut });
        // place the pieces of each line
        pLines.forEach((pl, li) => {
            // refit each line's tabs from where that line starts and ends (line 0 too, when wrapped or narrowed)
            if (hasTabs && (li > 0 || pLines.length > 1 || pl.cut.left)) {
                let tabEnd = pl.end;
                if (li < pLines.length - 1)
                    while (tabEnd > pl.start && pText[tabEnd - 1] === ' ')
                        tabEnd--;
                const grew = fitTabs(pl.start, tabEnd, (li === 0 ? left + (ps.list ? 0 : firstLine) : left) + pl.cut.left, li === 0 && !ps.list && firstLine < 0 ? left + pl.cut.left : null);
                pl.width += grew;
                // (the line was broken with its tabs as wide as they were for the whole paragraph: a center or
                // right tab widened now, for the text of this line alone, gives back what would run past the
                // right edge, so the text after it ends at the edge and not past it; only such a tab, and no
                // more than it widened: a left or decimal tab keeps its text at its stop)
                const over = pl.width - ((li ? room : room - firstLine) - pl.cut.left - pl.cut.right);
                if (grew > 0 && over > 1e-6) {
                    let give = Math.min(grew, over);
                    for (let i = pSegs.length - 1; i >= 0 && give > 0; i--) {
                        const s = pSegs[i];
                        const more = widened.get(s);
                        if (!more || !s.w)
                            continue;
                        const g = Math.min(give, more, s.w);
                        s.w -= g;
                        pl.width -= g;
                        give -= g;
                    }
                }
            }
            const pieces = [];
            let x = 0;
            let size = 0;
            // (a document's line is as tall as its tallest font's single spacing: Calibri's is taller)
            let single = 0;
            let objUp = 0, objDown = 0;
            // (text raised or lowered by some points reaches above or below the line's own height in a
            // document, and the line makes room for it, as Word does; a plain subscript or superscript doesn't)
            let liftUp = 0, liftDown = 0;
            // (rule N0 over the whole paragraph's shown text, by offset in the paragraph, as UAX #9 pairs brackets
            // before lines are made: a pair of brackets takes one direction, also when the line breaks between
            // them, and the pieces are cut where that says, though the line is cut into pieces, and runs, before
            // the brackets could be paired. Only on a line with right-to-left letters, or in a right-to-left paragraph)
            const brackets = ps.rtl || shownHasRtl(pSegs, paraStart, pl.start, pl.end) ? (paraBrackets ??= paragraphBrackets(pSegs, paraStart, pLen, !!ps.rtl)) : NO_BRACKETS;
            for (const s of pSegs) {
                const s0 = s.start - paraStart, s1 = s0 + s.text.length;
                const a = Math.max(pl.start, s0), b = Math.min(pl.end, s1);
                if (b <= a)
                    continue;
                const t = s.text.slice(a - s0, b - s0);
                // (text with right-to-left letters, or a bracket given a direction: a piece for each stretch of one direction)
                if (s.obj === undefined && !s.tab && !s.hide && (ps.rtl || hasRtl(t) || bracketWithin(brackets.at, a, b))) {
                    for (const [ca, cb, rtl, paired] of dirChunks(t, (k) => brackets.dirs.get(a + k))) {
                        const w = segWidth(s, a - s0 + ca, a - s0 + cb);
                        const g = { text: t.slice(ca, cb), start: paraStart + a + ca, x, w, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, underline: s.underline };
                        if (rtl)
                            g.dir = rtl;
                        if (paired)
                            g.paired = true;
                        if (rtl === 'R')
                            g.rtl = true;
                        if (s.highlight)
                            g.highlight = s.highlight;
                        if (s.strike)
                            g.strike = true;
                        if (s.spacing)
                            g.spacing = s.spacing;
                        if (s.fx)
                            g.fx = s.fx;
                        if (s.look)
                            g.look = s.look;
                        pieces.push(g);
                        x += w;
                    }
                    size = Math.max(size, s.base);
                    if (f.boxes)
                        single = Math.max(single, lineFactor(s.family) * s.base);
                    if (f.boxes && s.raised) {
                        liftUp = Math.max(liftUp, (lineFactor(s.family) - DESCENT) * s.size - s.dy);
                        liftDown = Math.max(liftDown, DESCENT * s.size + s.dy);
                    }
                    continue;
                }
                const w = segWidth(s, a - s0, b - s0);
                const g = { text: t, start: paraStart + a, x, w, dy: s.dy, size: s.size, family: s.family, style: s.style, color: s.color, underline: s.underline };
                if (s.highlight)
                    g.highlight = s.highlight;
                if (s.strike)
                    g.strike = true;
                if (s.spacing)
                    g.spacing = s.spacing;
                if (s.fx)
                    g.fx = s.fx;
                if (s.look)
                    g.look = s.look;
                if (s.tab) {
                    g.tab = true;
                    if (s.leader)
                        g.leader = s.leader;
                }
                if (s.hide) {
                    g.hidden = true;
                    pieces.push(g);
                    continue;
                }
                if (s.obj !== undefined) {
                    g.obj = s.obj;
                    if (s.shown !== undefined)
                        g.shown = s.shown;
                    objUp = Math.max(objUp, s.objAscent ?? 0);
                    objDown = Math.max(objDown, s.objDescent ?? 0);
                }
                pieces.push(g);
                x += w;
                size = Math.max(size, s.base);
                if (f.boxes && !s.hide)
                    single = Math.max(single, lineFactor(s.family) * s.base);
                if (f.boxes && s.raised) {
                    liftUp = Math.max(liftUp, (lineFactor(s.family) - DESCENT) * s.size - s.dy);
                    liftDown = Math.max(liftDown, DESCENT * s.size + s.dy);
                }
            }
            if (pl.hyphen)
                pieces.push({ ...pl.hyphen, start: paraStart + pl.end, x });
            if (!size)
                size = em;
            if (f.boxes && !single)
                single = lineFactor(pSegs[0]?.family ?? fams[p]) * size;
            const last = li === pLines.length - 1;
            const lineLeft = (li === 0 ? left + firstLine : left) + pl.cut.left;
            const l = {
                para: p, start: paraStart + pl.start, end: paraStart + pl.end, y: 0, ascent: Math.max(ASCENT * size, objUp), descent: Math.max(DESCENT * size, objDown),
                size, left: lineLeft, room: (li === 0 ? room - firstLine : room) - pl.cut.left - pl.cut.right, x: lineLeft, width: pl.width, pieces, marker: li === 0 ? marker : undefined, last,
            };
            if (pl.cut.right)
                l.cutRight = pl.cut.right;
            if (pl.cut.left)
                l.cutLeft = pl.cut.left;
            if (l.marker && pl.cut.left)
                l.marker = { ...l.marker, x: l.marker.x + pl.cut.left };
            if (f.boxes) {
                // a document's line: the height of single spacing (times the line spacing), or of its tallest figure;
                // the extra of spacing over single goes below the text, as Word puts it (less than single takes from above)
                const sgl = single / size;
                const extra = Math.max(0, sgl * (pSpacing - 1) * size);
                l.above = Math.max((sgl * Math.min(1, pSpacing) - DESCENT) * size, objUp);
                l.below = l.descent + extra;
                if (liftUp > l.above)
                    l.above = liftUp;
                if (liftDown > l.descent)
                    l.below += liftDown - l.descent;
                // spacing in points: exactly (figures may then reach into the line above), or at least
                if (ps.linePt && ps.linePt > 0)
                    l.above = ps.lineRule === 'exact' ? Math.max(0, ps.linePt - l.below) : Math.max(l.above, ps.linePt - l.below);
                // moved down past a figure
                if (pl.cut.down)
                    l.above += pl.cut.down;
            }
            lines.push(l);
        });
        paraStart += pLen + 1;
    }
    // box width, then line positions
    let widest = 0;
    for (const l of lines)
        widest = Math.max(widest, l.left + l.width, l.marker ? l.marker.x + l.marker.w : 0);
    const boxWidth = f.wrap ?? f.width ?? widest;
    let prev = null;
    for (const l of lines) {
        if (prev) {
            if (f.boxes)
                y += prev.below + l.above;
            else {
                const sp = paras[prev.para].line && paras[prev.para].line > 0 ? paras[prev.para].line : spacing;
                y += f.lineHeight ?? (f.inkLines && sp === 1 ? inkGap(prev, l) : (f.single ?? SINGLE) * sp * prev.size);
            }
            if (prev.para !== l.para)
                y += (paras[prev.para].spaceAfter ?? 0) + (paras[l.para].spaceBefore ?? 0);
        }
        l.y = y;
        prev = l;
        const room = Math.max(0, boxWidth - l.left - (paras[l.para].indentRight ?? 0) - (l.cutRight ?? 0));
        const align = paras[l.para].align ?? f.justify;
        let shift = 0;
        if (align === 'center')
            shift = (room - l.width) / 2;
        else if (align === 'right')
            shift = room - l.width;
        else if (align === 'justify' && f.wrap !== undefined && (!l.last ? l.width < room || f.boxes : f.boxes && l.width > room + 1e-6))
            spread(l, room, text);
        l.x = l.left + shift;
        for (const g of l.pieces)
            g.x += l.x;
        // a bullet or number moves with its centred or right-aligned text, as in Word
        if (l.marker && shift > 0)
            l.marker.x += shift;
        // right to left: the paragraph's lines from the right, and the pieces of either direction in the order they are seen
        if (paras[l.para].rtl || l.pieces.some((g) => g.rtl))
            seenOrder(l, boxWidth, !!paras[l.para].rtl);
    }
    // the area covered
    let x1 = Infinity, x2 = -Infinity;
    for (const l of lines) {
        if (l.pieces.length) {
            const lo = Math.min(...l.pieces.map((g) => g.x));
            x1 = Math.min(x1, lo);
            x2 = Math.max(x2, lo + l.width);
        }
        if (l.marker) {
            x1 = Math.min(x1, l.marker.x);
            x2 = Math.max(x2, l.marker.x + l.marker.w);
        }
    }
    if (x1 > x2) {
        x1 = x2 = 0;
    }
    if (f.wrap !== undefined) {
        x1 = Math.min(x1, 0);
        x2 = Math.max(x2, f.wrap);
    }
    const first = lines[0], lastLine = lines[lines.length - 1];
    const box = { x1, y1: first.y - (first.above ?? first.ascent), x2, y2: lastLine.y + (lastLine.below ?? lastLine.descent) };
    return { lines, boxWidth, box, length: text.length, measure };
}
const NO_BRACKETS = { dirs: new Map(), at: [] };
/**
 * The directions rule N0 gives the paired brackets of a paragraph (offsets 0 to `len`), by offset in
 * the paragraph: over the shown text of every run, a tab ending a stretch and a figure counted as
 * punctuation. Empty when the paragraph has no right-to-left letter and runs left to right.
 */
function paragraphBrackets(pSegs, paraStart, len, rtl) {
    let text = '';
    const at = [];
    for (const s of pSegs) {
        if (s.hide)
            continue;
        const s0 = s.start - paraStart;
        const a = Math.max(0, s0), b = Math.min(len, s0 + s.text.length);
        if (b <= a)
            continue;
        const t = s.tab ? '\t' : s.obj !== undefined ? '\uFFFC' : s.text.slice(a - s0, b - s0);
        for (let k = 0; k < t.length; k++)
            at.push(s.tab || s.obj !== undefined ? a : a + k);
        text += t;
    }
    if (!rtl && !hasRtl(text))
        return NO_BRACKETS;
    const dirs = new Map();
    for (const [k, d] of bracketDirs(text, rtl))
        dirs.set(at[k], d);
    return { dirs, at: [...dirs.keys()].sort((x, y) => x - y) };
}
/** Whether the shown text of a line (paragraph offsets `start` to `end`) has a right-to-left letter. */
function shownHasRtl(pSegs, paraStart, start, end) {
    for (const s of pSegs) {
        if (s.hide || s.tab || s.obj !== undefined)
            continue;
        const s0 = s.start - paraStart;
        const a = Math.max(start, s0), b = Math.min(end, s0 + s.text.length);
        if (b > a && hasRtl(s.text.slice(a - s0, b - s0)))
            return true;
    }
    return false;
}
/** Whether a sorted list of offsets has one from `a` up to (not with) `b`: found by halving, not by going through the list for each piece. */
function bracketWithin(at, a, b) {
    let lo = 0, hi = at.length;
    while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (at[m] < a)
            lo = m + 1;
        else
            hi = m;
    }
    return lo < at.length && at[lo] < b;
}
/**
 * A line laid out from the left, as seen: a right-to-left paragraph's turned round in its box of
 * `boxWidth` (so its start, indents, alignment and bullet are on the right), and the pieces of each
 * direction in the order they read (visualOrder), in the room the line's pieces take.
 */
function seenOrder(l, boxWidth, rtl) {
    // (turned round in the room the line has: the box, less what figures beside it take at either side)
    const left = l.cutLeft ?? 0, right = boxWidth - (l.cutRight ?? 0);
    if (rtl) {
        for (const g of l.pieces)
            g.x = left + right - g.x - (g.hidden ? 0 : g.w);
        if (l.marker)
            l.marker.x = left + right - l.marker.x - l.marker.w;
        l.x = left + right - l.x;
    }
    const shown = l.pieces.filter((g) => !g.hidden);
    if (!shown.length)
        return;
    const lo = Math.min(...shown.map((g) => g.x));
    // (each piece's own direction; a tab the paragraph's, ending a stretch; a figure none)
    const dir = (g) => {
        if (g.tab)
            return 'B';
        if (g.dir)
            return g.dir;
        if (g.obj !== undefined)
            return null;
        return hasRtl(g.text) ? 'R' : /\p{L}/u.test(g.text) ? 'L' : /\p{Nd}/u.test(g.text) ? 'EN' : null;
    };
    const { order, levels } = visualOrder(shown.map(dir), rtl, shown.map((g) => !!g.paired));
    shown.forEach((g, i) => { if (levels[i] % 2 === 1 && !g.tab && g.obj === undefined)
        g.rtl = true;
    else
        delete g.rtl; });
    let x = lo;
    for (const i of order) {
        shown[i].x = x;
        x += shown[i].w;
    }
    // where the line's text is seen to begin: its left end
    l.x = lo;
    // (hidden pieces, which take no room, where the next piece in the text is)
    for (let i = 0; i < l.pieces.length; i++) {
        const g = l.pieces[i];
        if (!g.hidden)
            continue;
        const next = l.pieces.slice(i + 1).find((h) => !h.hidden) ?? l.pieces.slice(0, i).reverse().find((h) => !h.hidden);
        if (next)
            g.x = next.rtl ? next.x + next.w : next.x;
    }
}
function trailingSpaces(text, a, b) {
    let k = 0;
    while (b - k > a && text[b - k - 1] === ' ')
        k++;
    return k;
}
/** Stretch the spaces of a line so it fills its room (justified text). */
function spread(l, room, text) {
    const extra = room - l.width;
    // (a negative extra narrows the spaces: a document's line squeezed to take one more word)
    if (Math.abs(extra) < 1e-6)
        return;
    // spaces inside the line (not the ones it ends with)
    let inner = 0;
    const end = l.end - trailingSpaces(text, l.start, l.end);
    for (let i = l.start; i < end; i++)
        if (text[i] === ' ')
            inner++;
    // spaces in hidden text (a markup view's) don't widen
    for (const g of l.pieces)
        if (g.hidden)
            for (let i = 0; i < g.text.length; i++)
                if (g.text[i] === ' ' && g.start + i < end)
                    inner--;
    if (!inner)
        return;
    const each = extra / inner;
    let added = 0;
    for (const g of l.pieces) {
        g.x += added;
        if (g.hidden)
            continue;
        let k = 0;
        for (let i = 0; i < g.text.length; i++)
            if (g.text[i] === ' ' && g.start + i < end)
                k++;
        if (k) {
            g.spread = each;
            g.w += each * k;
            added += each * k;
        }
    }
    l.width += added;
}
// ------------------------------------------------------------------ caret and selection
/** Distance from a piece's left end to the place before its k-th character. */
export function pieceX(lay, g, k) {
    if (k <= 0 || g.hidden)
        return 0;
    if (k >= g.text.length)
        return g.w;
    const t = g.text.slice(0, k);
    // (soft hyphens have no width, as in the piece's own: segWidth)
    let w = lay.measure(unshy(t), g.size, g.family, g.style);
    if (g.spacing)
        w += g.spacing * k;
    if (g.spread)
        for (const ch of t)
            if (ch === ' ')
                w += g.spread;
    return w;
}
/** Where the place before a piece's k-th character is, from the piece's left end: from its right end in right-to-left text. */
export function placeX(lay, g, k) {
    return g.rtl ? g.w - pieceX(lay, g, k) : pieceX(lay, g, k);
}
/**
 * Whether a wrapped line ends in spaces: they hang past its end, so the caret goes at the end of
 * its text, before them. A line broken after a hyphen, a slash, a dash or at a hyphenation point
 * doesn't: the caret can go after its last character.
 */
export function endsInSpace(l) {
    if (l.end <= l.start)
        return false;
    for (const g of textPieces(l)) {
        const k = l.end - 1 - g.start;
        if (k >= 0 && k < g.text.length)
            return /\s/.test(g.text[k]);
    }
    return false;
}
/**
 * Where End puts the caret on a line: the end of its text (before the spaces a wrapped line ends
 * with, which hang past it).
 */
export function lineEndCaret(l) {
    return l.last || !endsInSpace(l) ? l.end : Math.max(l.start, l.end - 1);
}
/**
 * The line a place in the text is on. A place where a line wraps belongs to the next line, unless
 * `upstream` (the caret was put after the last character of the line before, by End, a click past
 * its end or typing) and that line doesn't end in spaces.
 */
export function lineOf(lay, offset, upstream = false) {
    const ls = lay.lines;
    for (let i = 0; i < ls.length; i++) {
        const l = ls[i];
        if (offset < l.start)
            return Math.max(0, i - 1);
        if (offset < l.end || (offset === l.end && (l.last || i === ls.length - 1)))
            return i;
        if (upstream && offset === l.end && l.end > l.start && !endsInSpace(l))
            return i;
    }
    return ls.length - 1;
}
/** Where the caret goes for a place in the text: x and the line it is on (`upstream`: see lineOf). */
export function caretPos(lay, offset, upstream = false) {
    const li = lineOf(lay, offset, upstream);
    const l = lay.lines[li];
    const pieces = textPieces(l);
    for (const g of pieces) {
        if (offset >= g.start && offset <= g.start + g.text.length)
            return { x: g.x + placeX(lay, g, offset - g.start), line: li };
    }
    // an empty line, or past the end: after the last piece or where the text would start
    const lastPiece = pieces[pieces.length - 1];
    if (lastPiece && offset > lastPiece.start)
        return { x: lastPiece.x + placeX(lay, lastPiece, lastPiece.text.length), line: li };
    return { x: pieces[0]?.x ?? l.x, line: li };
}
/** The place in the text nearest a point (relative to the origin). */
export function offsetAt(lay, x, y) {
    return placeAt(lay, x, y).offset;
}
/** The place nearest a point, with the line it is on: past the end of a line broken after a hyphen, at its end, not the next line's start. */
export function placeAt(lay, x, y) {
    let idx = lay.lines.map((_, i) => i);
    // text in columns: pick the multi-column block nearest y, then the column band nearest x
    if (lay.lines.some((l) => l.band)) {
        const sameBand = (a, b) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
        const blocks = [];
        for (let i = 0; i < lay.lines.length; i++) {
            const l = lay.lines[i];
            const top = l.y - l.ascent, bot = l.y + l.descent;
            const cur = blocks[blocks.length - 1];
            if (!l.band) {
                blocks.push({ y1: top, y2: bot, lines: [i], banded: false });
                continue;
            }
            const prev = cur?.banded ? lay.lines[cur.lines[cur.lines.length - 1]] : undefined;
            if (cur?.banded && prev?.band && (sameBand(prev.band, l.band) || top < cur.y2 - 0.5)) {
                cur.lines.push(i);
                cur.y1 = Math.min(cur.y1, top);
                cur.y2 = Math.max(cur.y2, bot);
            }
            else {
                blocks.push({ y1: top, y2: bot, lines: [i], banded: true });
            }
        }
        const yGap = (b) => Math.max(0, b.y1 - y, y - b.y2);
        let bestBlock = blocks[0], bestY = yGap(blocks[0]);
        for (let k = 1; k < blocks.length; k++) {
            const g = yGap(blocks[k]);
            if (g < bestY) {
                bestY = g;
                bestBlock = blocks[k];
            }
        }
        if (bestBlock.banded) {
            const gap = (l) => (l.band ? Math.max(0, l.band[0] - x, x - l.band[1]) : Infinity);
            let bestX = Infinity;
            for (const i of bestBlock.lines)
                bestX = Math.min(bestX, gap(lay.lines[i]));
            const band = lay.lines[bestBlock.lines.find((i) => gap(lay.lines[i]) === bestX)].band;
            idx = bestBlock.lines.filter((i) => sameBand(lay.lines[i].band, band));
        }
        else {
            idx = bestBlock.lines;
        }
    }
    const ls = idx.map((i) => lay.lines[i]);
    let li = ls.length - 1;
    for (let i = 0; i < ls.length; i++) {
        if (y < ls[i].y + ls[i].descent + (i + 1 < ls.length ? (ls[i + 1].y - ls[i + 1].ascent - ls[i].y - ls[i].descent) / 2 : Infinity)) {
            li = i;
            break;
        }
    }
    return placeInLine(lay, idx[Math.max(0, li)], x);
}
/** The place on a line nearest an x position. */
export function offsetInLine(lay, li, x) {
    return placeInLine(lay, li, x).offset;
}
/** The place on a line nearest an x position, with the line it is on (the end of a wrapped line is on that line). */
export function placeInLine(lay, li, x) {
    const l = lay.lines[li];
    // a wrapped line's trailing spaces belong to it, but the caret can't sit after them; after a
    // hyphen, slash or dash it can sit after the last character, on this line
    const lastPos = lineEndCaret(l);
    let best = l.start, bestD = Infinity;
    const consider = (o, ox) => {
        const d = Math.abs(ox - x);
        if (d < bestD && o <= lastPos) {
            bestD = d;
            best = o;
        }
    };
    const pieces = textPieces(l);
    if (!pieces.length)
        return { offset: l.start, upstream: false };
    for (const g of pieces) {
        for (let k = 0; k <= g.text.length; k++)
            consider(g.start + k, g.x + placeX(lay, g, k));
    }
    return { offset: best, upstream: !l.last && best === l.end && best > l.start };
}
/**
 * A line's ink from top to bottom, reaching halfway into the gaps to the lines above and below it
 * in the same paragraph (where offsetAt changes lines), so a paragraph's lines meet with no gap.
 * A line far from its neighbour (another page or column) keeps its own edge.
 */
export function joinedBand(lines, i) {
    const l = lines[i], prev = lines[i - 1], next = lines[i + 1];
    let y1 = l.y - l.ascent, y2 = l.y + l.descent;
    // (up to triple spacing; a line on the next page or in the next column is farther, or above)
    const near = (gap, h) => gap >= 0 && gap <= 3 * h;
    if (prev && !prev.last) {
        const gap = y1 - (prev.y + prev.descent);
        if (near(gap, l.ascent + l.descent))
            y1 -= gap / 2;
    }
    if (next && !l.last) {
        const gap = next.y - next.ascent - y2;
        if (near(gap, l.ascent + l.descent))
            y2 += gap / 2;
    }
    return { y1, y2 };
}
/**
 * Rectangles covering the text between two places (relative to the origin), one per line;
 * `joined`: each reaching into the gaps between the lines of its paragraph (joinedBand), so they
 * meet as one stretch.
 */
export function selectionRects(lay, a, b, joined = false) {
    if (b <= a)
        return [];
    const out = [];
    lay.lines.forEach((l, i) => {
        const s = Math.max(a, l.start), e = Math.min(b, l.end);
        const crossesBreak = l.last && b > l.end && a <= l.end && i < lay.lines.length - 1;
        if (e < s || (e === s && !crossesBreak))
            return;
        const band = joined ? joinedBand(lay.lines, i) : { y1: l.y - l.ascent, y2: l.y + l.descent };
        // (text of both directions: each piece's part, as its letters are seen)
        if (l.pieces.some((g) => g.rtl) && e > s) {
            for (const g of textPieces(l)) {
                const ga = Math.max(s, g.start), gb = Math.min(e, g.start + g.text.length);
                if (gb <= ga)
                    continue;
                const p = g.x + placeX(lay, g, ga - g.start), q = g.x + placeX(lay, g, gb - g.start);
                out.push({ x1: Math.min(p, q), x2: Math.max(p, q), ...band });
            }
            // a selected line break: a little space at the end of the line (its left, in a right-to-left paragraph)
            if (crossesBreak) {
                const xs = textPieces(l).map((g) => [g.x, g.x + g.w]).flat();
                const end = l.pieces.some((g) => g.rtl) && caretPos(lay, l.end).x <= Math.min(...xs) + 1e-6 ? Math.min(...xs) : Math.max(...xs);
                const w = l.ascent * 0.35;
                out.push(end === Math.min(...xs) ? { x1: end - w, x2: end, ...band } : { x1: end, x2: end + w, ...band });
            }
            return;
        }
        const x1 = caretPos(lay, s).x;
        let x2 = e === s ? x1 : xAt(lay, i, e);
        // a selected line break shows as a little space at the end of the line
        if (crossesBreak)
            x2 += l.ascent * 0.35;
        out.push(joined ? { x1, x2, ...joinedBand(lay.lines, i) } : { x1, y1: l.y - l.ascent, x2, y2: l.y + l.descent });
    });
    return out;
}
/**
 * selectionRects for a short stretch of one text whose lines are in the text's order (a table
 * cell's), looking only at the lines around it: for many finds in a long cell.
 */
export function selectionRectsNear(lay, a, b) {
    const { lines } = lay;
    /** The first line `past` is true of (it stays true for those after it). */
    const first = (past) => { let lo = 0, hi = lines.length; while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (past(lines[m]))
            hi = m;
        else
            lo = m + 1;
    } return lo; };
    // (and one more each way, for a break at the end of a line)
    return selectionRects({ ...lay, lines: lines.slice(Math.max(0, first((l) => l.end >= a) - 1), first((l) => l.start > b) + 1) }, a, b);
}
/** x of a place on a given line (the end of a wrapped line stays on that line). */
function xAt(lay, li, offset) {
    const pieces = textPieces(lay.lines[li]);
    for (const g of pieces)
        if (offset >= g.start && offset <= g.start + g.text.length)
            return g.x + placeX(lay, g, offset - g.start);
    const last = pieces[pieces.length - 1];
    return last ? last.x + placeX(lay, last, last.text.length) : lay.lines[li].x;
}
/**
 * Whether x (from the origin) falls in a run of spaces on a line at least `wide` across: the
 * room left in a line for something drawn there (an equation set among the words).
 */
export function blankRoomAt(lay, l, x, wide) {
    for (const g of textPieces(l)) {
        if (g.hidden || x < g.x || x > g.x + g.w)
            continue;
        let k = 0;
        while (k < g.text.length && g.x + pieceX(lay, g, k + 1) < x)
            k++;
        if (!/\s/.test(g.text[k] ?? ''))
            return false;
        let a = k, b = k + 1;
        while (a > 0 && /\s/.test(g.text[a - 1]))
            a--;
        while (b < g.text.length && /\s/.test(g.text[b]))
            b++;
        return pieceX(lay, g, b) - pieceX(lay, g, a) >= wide;
    }
    return false;
}
/** A line's pieces that hold its text (not the ones only shown, as a bibliography's). */
function textPieces(l) {
    return l.pieces.some((g) => g.decor) ? l.pieces.filter((g) => !g.decor) : l.pieces;
}
/** Start and end of the word around a place (for double-click). */
export function wordAt(text, offset) {
    const isWord = (ch) => !!ch && /[\p{L}\p{N}_'’\-]/u.test(ch);
    let a = offset, b = offset;
    if (!isWord(text[offset]) && isWord(text[offset - 1]))
        a = b = offset - 1;
    if (!isWord(text[a]))
        return [offset, Math.min(text.length, offset + (text[offset] && text[offset] !== '\n' ? 1 : 0))];
    while (a > 0 && isWord(text[a - 1]))
        a--;
    while (b < text.length && isWord(text[b]))
        b++;
    return [a, b];
}

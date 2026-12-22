// File > Print: the choices on the Print screen, which pages they pick, and how the pages are put
// on the paper (its size and orientation, margins, scaling and pages per sheet). The pages of every
// mode come in at their own size; what is here lays them out on sheets of paper, the same way for
// the preview and for the printer, so what the preview shows is what prints. Sizes in points.
import { PAPERS } from './print-layout';
/** Margins of the presets, in inches. */
export const MARGIN_INCHES = { none: 0, narrow: 0.25, normal: 0.5, wide: 1 };
/** The choices a new Print screen starts with in a mode. */
export function defaultOptions(mode) {
    const canvas = mode === 'drawing';
    return {
        copies: 1, collate: true, duplex: 'one',
        which: 'all', range: '', parity: 'all',
        color: 'color', pictureDpi: 600, markup: true,
        paper: 'setup', orientation: 'auto',
        // a drawing has no margins of its own: half an inch round it, as printing it always had
        margins: canvas ? 'normal' : 'none', marginIn: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
        // a drawing prints at its own size (smaller only when it would not fit); pages fill the paper
        scaling: canvas ? 'actual' : 'fit', scalePct: 100,
        perSheet: 1,
        canvasLayout: 'pages', skipBlank: true,
        slideLayout: '1', frame: false, hiddenSlides: true,
        sheetWhat: 'area',
    };
}
const PICTURE_DPIS = [300, 600, 1200];
const PER_SHEET = [1, 2, 4, 6, 9, 16];
const pick = (v, ok, d) => (ok.includes(v) ? v : d);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/**
 * Choices kept from before (in the app's storage, so possibly old or hand-edited) made safe: each
 * one a value the screen offers, else the mode's default. The pages picked aren't kept: a new
 * printout starts with all of them, as Office's does.
 */
export function cleanOptions(mode, raw) {
    const d = defaultOptions(mode);
    const o = (raw && typeof raw === 'object' ? raw : {});
    const m = (o.marginIn && typeof o.marginIn === 'object' ? o.marginIn : {});
    return {
        ...d,
        collate: typeof o.collate === 'boolean' ? o.collate : d.collate,
        duplex: pick(o.duplex, ['one', 'long', 'short'], d.duplex),
        parity: 'all',
        color: pick(o.color, ['color', 'gray', 'bw'], d.color),
        pictureDpi: (PICTURE_DPIS.includes(o.pictureDpi) ? o.pictureDpi : d.pictureDpi),
        markup: typeof o.markup === 'boolean' ? o.markup : d.markup,
        paper: o.paper === 'setup' || (typeof o.paper === 'string' && Object.hasOwn(PAPERS, o.paper)) ? o.paper : d.paper,
        orientation: pick(o.orientation, ['auto', 'portrait', 'landscape'], d.orientation),
        margins: pick(o.margins, ['none', 'narrow', 'normal', 'wide', 'custom'], d.margins),
        marginIn: { top: num(m.top, 0, 5, d.marginIn.top), right: num(m.right, 0, 5, d.marginIn.right), bottom: num(m.bottom, 0, 5, d.marginIn.bottom), left: num(m.left, 0, 5, d.marginIn.left) },
        scaling: pick(o.scaling, ['actual', 'fit', 'custom'], d.scaling),
        scalePct: Math.round(num(o.scalePct, 10, 400, d.scalePct)),
        perSheet: (PER_SHEET.includes(o.perSheet) ? o.perSheet : d.perSheet),
        canvasLayout: pick(o.canvasLayout, ['pages', 'one'], d.canvasLayout),
        skipBlank: typeof o.skipBlank === 'boolean' ? o.skipBlank : d.skipBlank,
        slideLayout: pick(o.slideLayout, ['1', 'notes', 'outline', 'master', '2', '3', '4', '6', '9'], d.slideLayout),
        frame: typeof o.frame === 'boolean' ? o.frame : d.frame,
        hiddenSlides: typeof o.hiddenSlides === 'boolean' ? o.hiddenSlides : d.hiddenSlides,
        // (what of the workbook to print is never kept: a new printout starts with the active sheet)
        sheetWhat: 'area',
    };
}
/** The most pages a typed range prints (a page may be typed more than once). */
const MAX_TYPED_PAGES = 100_000;
/**
 * Page numbers as typed ("1-3, 5, 8-"): single pages, ranges, and a range left open at its end
 * (to the last page), in the order typed. Returns 0-based indexes, or what is wrong with the text.
 */
export function parsePageRange(text, count, unit = 'page') {
    const parts = text.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
    if (!parts.length)
        return { error: `Type the ${unit}s to print, such as 1-3, 5.` };
    const pages = [];
    for (const part of parts) {
        const m = /^(\d+)\s*(?:[-–]\s*(\d*))?$/.exec(part);
        if (!m)
            return { error: `“${part}” isn't a ${unit} or a range of ${unit}s: use numbers like 1-3, 5 or 8-.` };
        const a = Number(m[1]);
        const b = m[2] === undefined ? a : m[2] === '' ? count : Number(m[2]);
        if (a < 1 || a > count)
            return { error: `There is no ${unit} ${a}: ${unit}s go from 1 to ${count}.` };
        if (b < a)
            return { error: `${part} goes backward: give its first ${unit} before its last.` };
        if (b > count)
            return { error: `There is no ${unit} ${b}: ${unit}s go from 1 to ${count}.` };
        if (pages.length + (b - a) >= MAX_TYPED_PAGES)
            return { error: `That is more than ${MAX_TYPED_PAGES.toLocaleString('en-US')} ${unit}s: print them in smaller parts.` };
        for (let i = a; i <= b; i++)
            pages.push(i - 1);
    }
    return { pages };
}
/**
 * The pages (0-based) the choices print, of `count`: all, the current one, those typed, then only
 * the odd or even ones of those (by their page number, as Word counts them).
 */
export function pickPages(count, o, current = 0, unit = 'page') {
    let pages;
    if (o.which === 'current')
        pages = count ? [Math.min(Math.max(0, current), count - 1)] : [];
    else if (o.which === 'custom') {
        const got = parsePageRange(o.range, count, unit);
        if ('error' in got)
            return got;
        pages = got.pages;
    }
    else
        pages = Array.from({ length: count }, (_, i) => i);
    if (o.parity !== 'all')
        pages = pages.filter((i) => (i % 2 === 0) === (o.parity === 'odd'));
    return { pages };
}
/** The sheet layout the choices ask for; `setupPaper` is the paper the file is set up for, when it has one. */
export function sheetLayout(o, setupPaper) {
    const m = o.margins === 'custom' ? o.marginIn : (() => { const v = MARGIN_INCHES[o.margins]; return { top: v, right: v, bottom: v, left: v }; })();
    const paper = o.paper === 'setup' ? setupPaper ?? null : PAPERS[o.paper] ?? null;
    return {
        paper, orientation: o.orientation,
        margins: { top: m.top * 72, right: m.right * 72, bottom: m.bottom * 72, left: m.left * 72 },
        scaling: o.scaling, scale: o.scalePct / 100, perSheet: o.perSheet,
    };
}
/** Rows and columns for n pages to a sheet: the arrangement that lets the pages be largest. */
function gridFor(n, area, page) {
    const pairs = n === 1 ? [[1, 1]] : n === 2 ? [[2, 1], [1, 2]] : n === 4 ? [[2, 2]] : n === 6 ? [[3, 2], [2, 3]] : n === 9 ? [[3, 3]] : [[4, 4]];
    let best = { cols: 1, rows: 1, k: -1 };
    for (const [cols, rows] of pairs) {
        const k = Math.min(area.w / cols / page.w, area.h / rows / page.h);
        if (k > best.k + 1e-9)
            best = { cols, rows, k };
    }
    return best;
}
/** Where the pages of a sheet go, and its size: the same sums for the preview's margin lines and the printout. */
export function placeOnSheet(page, L) {
    page = { w: Math.max(1, page.w), h: Math.max(1, page.h) };
    const base = L.paper ?? page;
    const turned = (land) => (land ? { w: Math.max(base.w, base.h), h: Math.min(base.w, base.h) } : { w: Math.min(base.w, base.h), h: Math.max(base.w, base.h) });
    const try1 = (sheet) => {
        const area = { w: Math.max(1, sheet.w - L.margins.left - L.margins.right), h: Math.max(1, sheet.h - L.margins.top - L.margins.bottom) };
        const g = gridFor(L.perSheet, area, page);
        return { sheet, area, ...g };
    };
    let got;
    if (L.orientation === 'auto') {
        // the paper's own way round, unless turning it lets the pages be larger
        // (pages of their own size, with no paper set, keep their own orientation)
        const own = try1(L.paper ? turned(base.w > base.h) : base);
        const other = L.paper || L.perSheet > 1 ? try1(turned(!(own.sheet.w > own.sheet.h))) : own;
        got = other.k > own.k * 1.0001 ? other : own;
    }
    else
        got = try1(turned(L.orientation === 'landscape'));
    const { sheet, area, cols, rows } = got;
    const cw = area.w / cols, ch = area.h / rows;
    const fit = Math.min(cw / page.w, ch / page.h);
    const whole = !!L.ownMargins && L.perSheet === 1 && page.w <= sheet.w + 0.5 && page.h <= sheet.h + 0.5;
    const scale = L.scaling === 'fit' ? fit : L.scaling === 'actual' ? (whole ? 1 : Math.min(1, fit)) : L.scale;
    const w = page.w * scale, h = page.h * scale;
    const cells = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            // (centered in the margins; a whole page wider than those is kept on the paper)
            const x = L.margins.left + c * cw + (cw - w) / 2, y = L.margins.top + r * ch + (ch - h) / 2;
            cells.push(whole ? { x: Math.max(0, Math.min(x, sheet.w - w)), y: Math.max(0, Math.min(y, sheet.h - h)), w, h } : { x, y, w, h });
        }
    }
    return { w: sheet.w, h: sheet.h, cells: cells.slice(0, L.perSheet), scale, cols, rows };
}
const pt = (v) => `${+v.toFixed(3)}pt`;
/**
 * The pages laid out on sheets of paper. A page that goes on its sheet as it is (one to a sheet,
 * the sheet its own size, at 100% with no margins) is passed through untouched.
 */
export function layOutSheets(pages, L) {
    if (!pages.length)
        return { pages: [], w: L.paper?.w ?? 612, h: L.paper?.h ?? 792, scale: 1 };
    const first = pages[0];
    const at = placeOnSheet(first, L);
    const same = L.perSheet === 1 && Math.abs(at.w - first.w) < 0.5 && Math.abs(at.h - first.h) < 0.5 && Math.abs(at.scale - 1) < 1e-6
        && Math.abs(at.cells[0].x) < 0.5 && Math.abs(at.cells[0].y) < 0.5;
    if (same && pages.every((p) => Math.abs(p.w - first.w) < 0.5 && Math.abs(p.h - first.h) < 0.5))
        return { pages: pages.map((p) => p.html), w: first.w, h: first.h, scale: 1 };
    const out = [];
    const step = Math.max(1, L.perSheet);
    // bounded: step is at least 1 (above)
    for (let i = 0; i < pages.length; i += step) {
        const parts = pages.slice(i, i + step).map((p, j) => {
            const cell = at.cells[j];
            // (a page of another size than the first goes in the first's cell, made to fit it)
            // (one the same paper turned the other way, a landscape section among upright pages, is turned
            // a quarter to go on it at its own size, as it would on paper)
            if (L.perSheet === 1 && p.w > p.h !== first.w > first.h && Math.abs(p.w - first.h) < 1 && Math.abs(p.h - first.w) < 1) {
                const q = at.scale, x = cell.x + (cell.w + p.h * q) / 2, y = cell.y + (cell.h - p.w * q) / 2;
                return `<div class="print-cell" style="position:absolute;left:${pt(x)};top:${pt(y)};width:${pt(p.w)};height:${pt(p.h)};transform:rotate(90deg) scale(${+q.toFixed(6)});transform-origin:0 0;overflow:hidden">${p.html}</div>`;
            }
            const k = Math.min(cell.w / p.w, cell.h / p.h);
            const x = cell.x + (cell.w - p.w * k) / 2, y = cell.y + (cell.h - p.h * k) / 2;
            return `<div class="print-cell" style="position:absolute;left:${pt(x)};top:${pt(y)};width:${pt(p.w)};height:${pt(p.h)};transform:scale(${+k.toFixed(6)});transform-origin:0 0;overflow:hidden">${p.html}</div>`;
        });
        out.push(`<div class="print-sheet" style="position:relative;width:${pt(at.w)};height:${pt(at.h)};overflow:hidden;background:#fff">${parts.join('')}</div>`);
    }
    return { pages: out, w: at.w, h: at.h, scale: at.scale };
}

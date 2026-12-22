// Prints of what Office shows. Chemweave keeps its own copy of many things it writes to
// an Office file (a PowerPoint tag, the model in a Word file's custom XML part), so they come back
// exactly as made here. Office never updates those copies (ECMA-376 Part 1, 19.3.3.1 and 15.2.5),
// so a print of the native markup the copy stands in for is kept with it: taken from the markup as
// written here, and taken again from the markup in the file when it is read. While the two agree,
// Office has not changed the thing and the copy is used; once they differ, the file's own markup
// is read, so a change made in Office (bold, a colour, a new shape, a new chart type) is kept.
//
// A print takes only what a person can change in Office: element names, their settings and the
// text. It leaves out what Office rewrites by itself when it saves a file nobody changed: the
// order of attributes, proofing and language marks, relationship ids, runs split by the spell
// checker, end-of-paragraph marks and extension lists. (PowerPoint's and Word's saves of the files
// in the test bench give the same prints as the files written here.)
import { parseNoDoctype } from './xml';
import { NS, kid, kids } from './ooxml';
import { readChartXml } from './xlsx-chart';
import { OWN_MAX_COLS } from '../table';
import { FORMULA_STYLE } from './docx-base';
/** A print's bits as a short text: how many there are, and an FNV-1a hash of them in hex. */
export function printOf(bits) {
    let h = 0x811c9dc5;
    const s = bits.join('\u0001');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `${bits.length}.${h.toString(16)}`;
}
/** Namespaces of the markup written here, for reading a piece of it on its own. */
const FRAGMENT_NS = {
    a: NS.a, p: NS.p, r: NS.r,
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
    mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
    w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
};
/**
 * A piece of markup written here (with the usual prefixes, a:, p:, r:, w:), read into an element
 * for printing; null when it doesn't read.
 */
export function fragment(xml) {
    const decl = Object.entries(FRAGMENT_NS).map(([k, v]) => `xmlns:${k}="${v}"`).join(' ');
    try {
        const doc = new DOMParser().parseFromString(`<x ${decl}>${xml}</x>`, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length)
            return null;
        return doc.documentElement.firstElementChild;
    }
    catch {
        return null;
    }
}
/** Settings Office sets or rewrites by itself (proofing, language, spell checking). */
const SKIP_ATTRS = new Set(['lang', 'altLang', 'dirty', 'err', 'smtClean', 'smtId', 'noProof', 'bmk']);
/** Elements Office adds, drops or rewrites by itself. */
const SKIP_ELS = new Set(['extLst', 'endParaRPr']);
/** Font elements: only the font's name counts (PowerPoint may add its panose and family). */
const FONT_ELS = new Set(['latin', 'ea', 'cs', 'sym', 'buFont']);
/**
 * Settings' default values (from the DrawingML schema, dml-main.xsd), which PowerPoint leaves out
 * when it saves: a setting at its default counts as not given.
 */
const DEFAULTS = {
    alphaModFix: { amt: '100%' }, bevelB: { h: '76200', prst: 'circle', w: '76200' }, bevelT: { h: '76200', prst: 'circle', w: '76200' },
    blur: { grow: 'true', rad: '0' }, bodyPr: { upright: 'false' }, buAutoNum: { startAt: '1' }, camera: { zoom: '100%' },
    clrChange: { useA: 'true' }, defRPr: { cap: 'none' }, rPr: { cap: 'none' }, fillRect: { b: '0%', l: '0%', r: '0%', t: '0%' },
    fillToRect: { b: '0%', l: '0%', r: '0%', t: '0%' }, srcRect: { b: '0%', l: '0%', r: '0%', t: '0%' }, tileRect: { b: '0%', l: '0%', r: '0%', t: '0%' },
    glow: { rad: '0' }, gradFill: { flip: 'none' }, tile: { flip: 'none' }, headEnd: { type: 'none' }, tailEnd: { type: 'none' },
    hsl: { hue: '0', lum: '0%', sat: '0%' }, innerShdw: { blurRad: '0', dir: '0', dist: '0' }, prstShdw: { dir: '0', dist: '0' },
    outerShdw: { algn: 'b', blurRad: '0', dir: '0', dist: '0', kx: '0', ky: '0', rotWithShape: 'true', sx: '100%', sy: '100%' },
    reflection: { algn: 'b', blurRad: '0', dir: '0', dist: '0', endA: '0%', endPos: '100%', fadeDir: '5400000', kx: '0', ky: '0', rotWithShape: 'true', stA: '100%', stPos: '0%', sx: '100%', sy: '100%' },
    relOff: { tx: '0%', ty: '0%' }, sp3d: { contourW: '0', extrusionH: '0', prstMaterial: 'warmMatte', z: '0' },
    tblPr: { bandCol: 'false', bandRow: 'false', firstCol: 'false', firstRow: 'false', lastCol: 'false', lastRow: 'false', rtl: 'false' },
    tc: { gridSpan: '1', hMerge: 'false', rowSpan: '1', vMerge: 'false' },
    tcPr: { anchor: 't', anchorCtr: 'false', horzOverflow: 'clip', marB: '45720', marL: '91440', marR: '91440', marT: '45720', vert: 'horz' },
};
/** A value as written in a file: percentages in thousandths, true and false as 1 and 0. */
const plainValue = (v) => (/^-?[\d.]+%$/.test(v) ? String(Math.round(parseFloat(v) * 1000)) : v === 'true' ? '1' : v === 'false' ? '0' : v);
/** An element's setting, '' when it is not given or at its default. */
export function setting(el, name) {
    const v = el.getAttribute(name);
    if (v === null)
        return '';
    const d = DEFAULTS[el.localName]?.[name];
    return d !== undefined && plainValue(d) === plainValue(v) ? '' : v;
}
/**
 * An element as text: its name, its settings in order and what is in it, without the bits Office
 * rewrites by itself. Elements named in `skip` are left out.
 */
export function canon(el, skip = SKIP_ELS) {
    if (!el || skip.has(el.localName))
        return '';
    const name = el.localName;
    const attrs = [];
    for (const a of Array.from(el.attributes)) {
        const local = a.localName;
        if (a.namespaceURI === NS.r || a.name === 'xmlns' || a.prefix === 'xmlns' || SKIP_ATTRS.has(local))
            continue;
        if (FONT_ELS.has(name) && local !== 'typeface')
            continue;
        // AutoFit's shrinking is worked out again by PowerPoint as it lays the text out
        if (name === 'normAutofit')
            continue;
        if (!a.namespaceURI && !setting(el, local))
            continue;
        attrs.push(`${local}=${local === 'val' && /Clr$/.test(name) ? a.value.toUpperCase() : a.value}`);
    }
    attrs.sort();
    let inner = '';
    for (let c = el.firstElementChild; c; c = c.nextElementSibling)
        inner += canon(c, skip);
    return `<${name}${attrs.length ? ` ${attrs.join(' ')}` : ''}>${inner}</>`;
}
/** Links are compared on their own (they point through relationships, renumbered on a save). */
const RUN_SKIP = new Set([...SKIP_ELS, 'hlinkClick', 'hlinkMouseOver']);
/**
 * The print of DrawingML text (a txBody, or anything holding a:p paragraphs): the body's settings,
 * each paragraph's settings, and the text with how each piece of it looks. Runs that look the same
 * count as one (PowerPoint splits runs where its spell checker marks a word). Text with no words
 * prints as '' whatever its settings. `linkOf`: where a link's relationship id goes (the part's
 * relationships): given, each run's link is part of its look (a link address changed in PowerPoint is a change).
 */
export function textPrint(body, linkOf) {
    if (!body)
        return '';
    const bits = [];
    let words = false;
    bits.push(`b${canon(kid(body, 'bodyPr'))}`, `l${canon(kid(body, 'lstStyle'))}`);
    for (const p of kids(body, 'p')) {
        bits.push(`p${canon(kid(p, 'pPr'))}`);
        let look = null, text = '';
        const flush = () => { if (text)
            bits.push(`r${look}\u0002${text}`); text = ''; };
        for (const k of kids(p)) {
            if (k.localName === 'br') {
                flush();
                look = null;
                bits.push('n');
                continue;
            }
            if (k.localName !== 'r' && k.localName !== 'fld')
                continue;
            const t = kid(k, 't')?.textContent ?? '';
            if (!t)
                continue;
            words = true;
            const click = linkOf ? kid(kid(k, 'rPr'), 'hlinkClick') : null;
            const rid = click?.getAttributeNS(NS.r, 'id') ?? click?.getAttribute('r:id');
            const link = click ? `>${rid ? linkOf(rid) ?? '' : ''}|${click.getAttribute('action') ?? ''}` : '';
            const now = (k.localName === 'fld' ? `f${k.getAttribute('type') ?? ''}` : '') + canon(kid(k, 'rPr'), RUN_SKIP) + link;
            if (now !== look) {
                flush();
                look = now;
            }
            text += t;
        }
        flush();
    }
    return words ? printOf(bits) : '';
}
/**
 * The print of a shape's look from its shape properties (and its style, when it has one): its
 * outline ('geom', prstGeom or custGeom) or everything else ('look': fill, line, effects), never
 * its place and size (a:xfrm), which are read from the file anyway.
 */
export function spPrPrint(spPr, which, style = null) {
    const bits = [];
    for (const k of kids(spPr)) {
        const geom = k.localName === 'prstGeom' || k.localName === 'custGeom';
        if (k.localName === 'xfrm' || geom !== (which === 'geom'))
            continue;
        bits.push(canon(k));
    }
    if (which === 'look' && style)
        bits.push(canon(style));
    return printOf(bits);
}
/**
 * The prints of a PowerPoint table (a:tbl): `text`, its cells' text and how it looks; `frame`,
 * its style, joined cells and each cell's margins, lines and fill (not its column widths, which
 * are read from the file anyway). `linkOf`: where a link's relationship id goes: given, the cells' links
 * are part of `text`, which then starts with `L` (the prints stored before links were counted are compared without them).
 */
export function slideTablePrint(tbl, linkOf) {
    const text = [], frame = [canon(kid(tbl, 'tblPr'))];
    for (const tr of kids(tbl, 'tr')) {
        for (const tc of kids(tr, 'tc')) {
            text.push(textPrint(kid(tc, 'txBody'), linkOf));
            const joined = ['gridSpan', 'rowSpan', 'hMerge', 'vMerge'].map((a) => setting(tc, a)).join(',');
            frame.push(`${joined}${canon(kid(tc, 'tcPr'))}`);
        }
        text.push('|');
        frame.push('|');
    }
    return { text: `${linkOf ? 'L' : ''}${printOf(text)}`, frame: printOf(frame) };
}
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/**
 * The print of a Word table (w:tbl): how its text looks and its cells' lines and shading. Word
 * rewrites much of a table when it saves (revision ids, proofing marks, complex-script twins of
 * each setting), so this takes only the settings a person sets: bold, italic, underline, strike,
 * size, colour, font, raised or lowered, highlight and shading on the text; each paragraph's
 * alignment; and each cell's span, lines and shading. `inserts`: text still tracked as inserted is
 * told from the same text accepted in Word, and the print starts with `i` to say so; the print
 * earlier builds stored has neither (a file saved by one is compared with `inserts` off).
 * `linkOf`: where a link's relationship id goes (the part's relationships): given, the text's links
 * are part of the print too (a link address changed in Word is a change), and the print starts with `L`;
 * the prints stored before links were counted are compared without them.
 */
export function wordTablePrint(tbl, inserts = true, linkOf) {
    return wordTableScan(tbl, inserts, linkOf).print;
}
/**
 * The print of each cell of a Word table, by row and grid column (a cell spanning columns has its print at each of them,
 * a row's cells before its first (w:gridBefore) have an empty one), in the form of the table's own print (`inserts`, `linkOf`).
 * Taken beside the table's print, to tell which cells Word changed and which it left as they were written.
 */
export function wordCellPrints(tbl, inserts = true, linkOf) {
    return wordTableScan(tbl, inserts, linkOf).cells;
}
/** A Word table's print and each cell's print (wordTablePrint, wordCellPrints) from one pass over the table. */
export function wordTableScan(tbl, inserts, linkOf) {
    const bits = [];
    const cells = [];
    const val = (el) => el?.getAttributeNS(W, 'val') ?? el?.getAttribute('w:val') ?? null;
    const attr = (el, a) => el?.getAttributeNS(W, a) ?? el?.getAttribute(`w:${a}`) ?? null;
    // a toggle (w:b, w:i): on unless its value says off
    const on = (el) => (el && !/^(0|false|off)$/.test(val(el) ?? '') ? '1' : '');
    const color = (v) => (v && v.toLowerCase() !== 'auto' ? v.toUpperCase() : '');
    const lines = (el) => kids(el).map((s) => `${s.localName}:${val(s) ?? ''}:${attr(s, 'sz') ?? ''}:${color(attr(s, 'color'))}`).join(';');
    const tblPr = kid(tbl, 'tblPr');
    bits.push(`t${val(kid(tblPr, 'tblStyle')) ?? ''}|${lines(kid(tblPr, 'tblBorders'))}`);
    for (const tr of kids(tbl, 'tr')) {
        const row = [];
        cells.push(row);
        const before = Number(val(kid(kid(tr, 'trPr'), 'gridBefore')));
        for (let i = 0; i < (Number.isInteger(before) && before > 0 ? Math.min(before, OWN_MAX_COLS) : 0); i++)
            row.push('');
        for (const tc of kids(tr).filter((k) => k.localName === 'tc' || k.localName === 'sdt')) {
            const cell = tc.localName === 'sdt' ? kid(tc, 'sdtContent', 'tc') : tc;
            const tcPr = kid(cell, 'tcPr');
            const from = bits.length;
            bits.push(`c${val(kid(tcPr, 'gridSpan')) ?? ''}|${kid(tcPr, 'vMerge') ? val(kid(tcPr, 'vMerge')) ?? 'continue' : ''}|${lines(kid(tcPr, 'tcBorders'))}|${color(attr(kid(tcPr, 'shd'), 'fill'))}`);
            for (const p of kids(cell, 'p')) {
                // (a style is told only when there is one: prints stored before this still match; the cells of a table made here have none)
                bits.push(`p${val(kid(p, 'pPr', 'jc')) ?? ''}${val(kid(p, 'pPr', 'pStyle')) ? `|ps:${val(kid(p, 'pPr', 'pStyle'))}` : ''}`);
                let look = null, text = '';
                const flush = () => { if (text)
                    bits.push(`r${look}\u0002${text}`); text = ''; };
                for (const r of Array.from(p.getElementsByTagNameNS(W, 'r'))) {
                    // deleted text (tracked changes) isn't shown; text still tracked as inserted is told from the same text once it was accepted in Word (which it comes back as plain text then, not tracked again)
                    let up = r.parentElement, gone = false, added = false;
                    let link = '';
                    for (; up && up !== p; up = up.parentElement) {
                        if (up.localName === 'del' || up.localName === 'moveFrom')
                            gone = true;
                        else if (up.localName === 'ins' || up.localName === 'moveTo')
                            added = true;
                        else if (linkOf && up.localName === 'hyperlink' && !link) {
                            const rid = up.getAttributeNS(R_NS, 'id') ?? up.getAttribute('r:id');
                            link = `${rid ? linkOf(rid) ?? '' : ''}#${attr(up, 'anchor') ?? ''}`;
                        }
                    }
                    if (gone)
                        continue;
                    let t = '';
                    for (const k of kids(r))
                        t += k.localName === 't' ? k.textContent ?? '' : k.localName === 'tab' ? '\t' : k.localName === 'br' ? '\n' : '';
                    if (!t)
                        continue;
                    const rPr = kid(r, 'rPr');
                    // (the character style this program writes itself, on a formula's runs, is not told: prints stored before styles were told still match)
                    const styleOf = (pr) => { const v = val(kid(pr, 'rStyle')); return v && v !== FORMULA_STYLE ? v : ''; };
                    const now = [
                        on(kid(rPr, 'b')), on(kid(rPr, 'i')), on(kid(rPr, 'strike')), on(kid(rPr, 'dstrike')), on(kid(rPr, 'caps')), on(kid(rPr, 'smallCaps')),
                        kid(rPr, 'u') && val(kid(rPr, 'u')) !== 'none' ? val(kid(rPr, 'u')) ?? 'single' : '',
                        val(kid(rPr, 'sz')) ?? '', color(val(kid(rPr, 'color'))), attr(kid(rPr, 'rFonts'), 'ascii') ?? '',
                        val(kid(rPr, 'vertAlign')) ?? '', val(kid(rPr, 'highlight')) ?? '', color(attr(kid(rPr, 'shd'), 'fill')),
                    ].join(',') + (styleOf(rPr) ? `,rs:${styleOf(rPr)}` : '') + (inserts && added ? ',ins' : '') + (link ? `,>${link}` : '');
                    if (now !== look) {
                        flush();
                        look = now;
                    }
                    text += t;
                }
                flush();
            }
            const own = printOf(bits.slice(from));
            const span = Number(val(kid(tcPr, 'gridSpan')));
            // (a row holds at most OWN_MAX_COLS grid columns, as a table made here does: a crafted span past that costs no more)
            for (let i = 0; i < (Number.isInteger(span) && span > 1 ? Math.min(span, OWN_MAX_COLS) : 1) && row.length < OWN_MAX_COLS; i++)
                row.push(own);
        }
        bits.push('|');
    }
    return { print: `${linkOf ? 'L' : ''}${inserts ? 'i' : ''}${printOf(bits)}`, cells };
}
/** The cells whose own print is not the stored one (by row and grid column); null when the table's shape is not the stored one's, so every cell is. */
export function wordChangedCells(stored, was, tbl, linkOf) {
    // (the cell prints come from the file's own part, which anyone can write: anything but rows of strings is not a print to compare with)
    if (!Array.isArray(was) || !was.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string')))
        return null;
    const links = stored.startsWith('L');
    const now = wordCellPrints(tbl, stored.slice(links ? 1 : 0).startsWith('i'), links ? linkOf ?? (() => undefined) : undefined);
    // (a row stored by a build that held at most 1000 columns covers the first 1000 of a longer one: the columns beyond are not told, so they count as changed)
    const OLD_MAX_COLS = 1000;
    if (now.length !== was.length || now.some((r, i) => r.length !== was[i].length && !(was[i].length === OLD_MAX_COLS && r.length > OLD_MAX_COLS)))
        return null;
    return now.map((r, i) => r.map((c, j) => j >= was[i].length || c !== was[i][j]));
}
/** Is a print stored with a kept Word table the print of this table as read (in the stored print's own form, as chartPrintMatches)? */
export function wordTablePrintMatches(stored, tbl, linkOf) {
    const links = stored.startsWith('L');
    return stored === wordTablePrint(tbl, stored.slice(links ? 1 : 0).startsWith('i'), links ? linkOf ?? (() => undefined) : undefined);
}
/**
 * The print of a chart as Word, PowerPoint and Excel show it: every setting read from its chart
 * part (type, titles, legend, axes and their number formats, each series' look and theme color,
 * labels, fonts, background), but not where its numbers come from or where it sits (its numbers
 * are compared on their own). Taken from the chart as read from its chart part, so it comes out
 * the same however the part is laid out; a setting changed in Office changes it.
 */
export function chartPrint(c) {
    const { id: _i, at: _a, w: _w, h: _h, placement: _p, pivot: _v, path: _t, ...rest } = c;
    const series = c.series.map(({ x: _x, y: _y, size: _s, ...look }) => look);
    // (keys in order, and numbers to 12 digits, so the same settings always print the same)
    const stable = (v) => {
        if (typeof v === 'number')
            return Number(v.toPrecision(12));
        if (typeof v === 'string')
            return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : v;
        if (Array.isArray(v))
            return v.map(stable);
        if (v && typeof v === 'object')
            return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, stable(v[k])]));
        return v;
    };
    // ("v2.": prints of files saved before every setting counted are compared the old way)
    return `v2.${printOf([JSON.stringify(stable({ ...rest, series }))])}`;
}
/** The print files saved before chartPrint covered every setting: type, title, legend, axes and each series' look. */
export function legacyChartPrint(c) {
    const axis = (a) => (a ? [a.title ?? '', a.min ?? '', a.max ?? '', a.step ?? '', !!a.log, !!a.grid, !!a.reverse].join(',') : '-');
    const bits = [
        c.kind, String(!!c.stacked), String(!!c.filled), c.title ?? '', c.legend, axis(c.x), axis(c.y), axis(c.y2),
        ...c.series.map((s) => [s.color?.toUpperCase() ?? '', s.marker ?? '', s.markerSize ?? '', s.line ?? '', !!s.smooth, s.dash ?? '', s.lineWidth ?? '', !!s.labels, s.as ?? '', s.secondary ?? ''].join(',')),
    ];
    return printOf(bits);
}
/** Is a print stored with a kept chart the print of this chart as read (in the stored print's own form)? */
export function chartPrintMatches(stored, got) {
    return stored.startsWith('v2.') ? stored === got.print : stored === got.legacyPrint;
}
/** chartPrint of a chart part written here (its XML), or '' when it doesn't read. */
export function chartPrintXml(xml, w, h) {
    try {
        const doc = parseNoDoctype(xml);
        if (doc.getElementsByTagName('parsererror').length)
            return '';
        const got = readChartXml(doc, { row: 0, col: 0, dx: 0, dy: 0 }, w, h, 0);
        return got ? chartPrint(got.chart) : '';
    }
    catch {
        return '';
    }
}

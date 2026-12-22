// Rich Text Format (.rtf), as Microsoft published it (RTF 1.9.1): opened and saved in Document
// mode. Text with its fonts, sizes, bold and italic, underline, strikethrough, sub- and
// superscripts and colours; paragraphs with their alignment, indents, spacing and headings;
// page breaks, tabs, tables, pictures (PNG and JPEG), footnotes and the page's size and margins.
// What RTF can't hold of ours (live fields, citations) is saved as the text it shows; comments are left out.
import { addUnique } from './add-unique';
import { PICTURE_STANDIN_FLAT_NOTE } from './picture-note';
import { pictureScale, placeholderPicture } from './picture-placeholder';
import * as rt from '../richtext';
import { acceptUnkept, parseRev, revText } from '../document/revisions';
import { asLinked, hasFirst, hasTitlePg, linkedHf, linkedInFile, ownFirstPage, sectionsOf, withKeptFirst } from '../document/sections';
import { COMPOUND, emptyContents, savedFieldTexts, pruneObjects, styleOf, usedObjects } from '../document/document';
import { isInkObject } from '../document/ink-objects';
import { fitParas, laidParas, lineGroups, paraCount, splitParagraphs } from '../text/paragraphs';
import { DocBuilder, fromCp1252, headingId, styleIdOf, toCp1252 } from './doc-build';
import { maxOf } from './min-max';
import { defaultTabTwips } from './docx-settings';
import { coveringCell, tableColumnLimit, wideTableNote, rowsWithin, LONG_TABLE_NOTE, NOTE_SCALE, WORD_MAX_COLS } from '../table';
import { dataUrl, fromDataUrl, turnedSize } from '../render/images';
import { hidesPart, knownShape, tidyFx } from '../render/picture-fx';
import { turnOf } from '../document/arrange';
import { cropFraction, cropKeeps } from '../render/crop';
import { chartPictureNow, pngDataUrlPixels } from '../render/chart-box-paint';
import { linkFromTarget, officeTarget } from '../links';
import { hyperlinkParts } from './field-link';
import { bibliography } from '../document/references';
import { BULLET_LIBRARY, defaultBullet, LIST_SCHEMES, ListCounter, formatNumber, listInfo, ownSchemeId, schemeOf } from '../text/paragraphs';
import { TOC_INDENT, captionSwitch, tocEntries, tocMark, tofEntries } from '../document/toc';
import { INDEX_INDENT, authorities, indexInstr, indexItems, parseTa, parseXe, taInstr, toaInstr, toaItems, xeInstr } from '../document/index-toa';
import { pagesApart, tablesApart } from '../document/split-tables';
import { bodyEmpty, bodyFromZones, hfFieldText, pageTotalOf, plainLook, boxesWithoutPageFields, onlyWithoutNumber, withoutPageFields, zonesAsBody, zonesFor } from '../document/hf-bodies';
import { defaultHeaderFooter, flatRuns } from '../document/document';
import { docCellAlign } from '../document/doc-layout';
import { seqShowsOther } from '../document/fields';
import { lookBudget, rowAheadIn } from './rtf-look';
import { linePoints } from '../text/line-spacing';
const TWIP = 20;
const twip = (pt) => Math.round(pt * TWIP);
/** A margin or a header's or footer's distance in twips as points: not negative (as docx-read reads Word's, Math.abs) and at most 22 inches, RTF's longest page. */
const pageTwips = (n, dflt) => Math.min(Math.abs(n ?? dflt), 31680) / TWIP;
/** Page number formats, as RTF's section words give them (RTF 1.9.1, Section Formatting Properties: \\pgndec, \\pgnucrm...). */
const PGN_FORMATS = { pgndec: 'decimal', pgnucrm: 'upperRoman', pgnlcrm: 'lowerRoman', pgnucltr: 'upperLetter', pgnlcltr: 'lowerLetter' };
const PGN_WORDS = { decimal: 'pgndec', upperRoman: 'pgnucrm', lowerRoman: 'pgnlcrm', upperLetter: 'pgnucltr', lowerLetter: 'pgnlcltr' };
/** The bookmark round a caption number that a cross-reference points at (docx-write.ts names it the same way). */
const refMark = (id) => `_Ref${100000000 + id}`;
/** A PAGE field's format switch as Word's field reference gives them (\\* ROMAN, \\* roman, \\* ALPHABETIC, \\* alphabetic, \\* Arabic), its case telling capitals. */
const PAGE_SWITCHES = { decimal: 'Arabic', upperRoman: 'ROMAN', lowerRoman: 'roman', upperLetter: 'ALPHABETIC', lowerLetter: 'alphabetic' };
function pageSwitchFormat(inst) {
    for (const m of inst.matchAll(/\\\*\s*(\w+)/g)) {
        const w = m[1];
        if (/^roman$/i.test(w))
            return w === w.toUpperCase() ? 'upperRoman' : 'lowerRoman';
        if (/^alphabetic$/i.test(w))
            return w === w.toUpperCase() ? 'upperLetter' : 'lowerLetter';
        if (/^arabic$/i.test(w))
            return 'decimal';
    }
    return undefined;
}
const clonePs = (p) => (p.tabs ? { ...p, tabs: [...p.tabs] } : { ...p });
/** Destinations whose text isn't the document's. */
const SKIP = new Set(['info', 'xmlnstbl', 'sp', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'pgdsctbl', 'filetbl', 'object', 'nonshppict', 'bkmkstart', 'bkmkend', 'annotation', 'atnid', 'atnauthor', 'pntext', 'pntxta', 'pntxtb', 'listtext', 'wgrffmtfilter', 'docvar', 'userprops', 'fchars', 'lchars', 'falt', 'panose', 'template', 'operator']);
/** The Windows code page of each font character set (\\fcharsetN, RTF 1.9.1's font table). */
// (0, ANSI, is left out: it means the file's own \\ansicpgN, not always 1252)
const CHARSET_CP = {
    128: 932, 129: 949, 130: 1361, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 77: 10000,
};
/** TextDecoder's names (the WHATWG Encoding Standard) for the code pages RTF names with \\ansicpgN. */
function cpLabel(cp) {
    if (cp >= 1250 && cp <= 1258)
        return `windows-${cp}`;
    return { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8', 20866: 'koi8-r', 28591: 'iso-8859-1', 28592: 'iso-8859-2', 28595: 'iso-8859-5' }[cp] ?? null;
}
const decoders = new Map();
/** Bytes in a code page as text (cp1252 when the code page is one the browser can't decode). */
export function fromCodePage(bytes, cp) {
    if (cp !== 1252) {
        if (!decoders.has(cp)) {
            const label = cpLabel(cp);
            let d = null;
            try {
                d = label ? new TextDecoder(label) : null;
            }
            catch {
                d = null;
            }
            decoders.set(cp, d);
        }
        const d = decoders.get(cp);
        if (d)
            return d.decode(new Uint8Array(bytes));
    }
    return bytes.map(fromCp1252).join('');
}
/** Said when a table in a text box or a note is read as text: such a table is not kept as one. */
const NESTED_TABLE_NOTE = 'A table inside a text box or a note was read as its text, with a tab after each cell.';
/**
 * The most notes and text boxes read inside one another (Word puts neither in a footnote or a text box
 * of its own; RTF can write any number). One deeper is read as text of the one round it: a document
 * of thousands of them, one in the next, overflowed the stack when it was read.
 */
const MAX_NOTE_NESTING = 8;
const DEEP_NOTES_NOTE = `Notes and text boxes nested more than ${MAX_NOTE_NESTING} levels deep were read as the text of the one round them.`;
const SYMBOLS = {
    emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', '~': '\u00a0', '-': '', _: '‑', zwj: '\u200d', zwnj: '\u200c',
};
/** Open an RTF file as a document. */
export function readRtf(bytes) {
    // one character per byte, a block at a time (not one string append per byte)
    let src = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH)
        src += String.fromCharCode(...bytes.subarray(i, i + CH));
    if (!/^\s*\{\\rtf/.test(src))
        throw new Error('Not an RTF file');
    return new RtfReader(src).read();
}
export { isRtf } from './doc-sniff';
/** A note's or text box's paragraphs with the index entries and citations read in it (`cut`: how many paragraphs were taken off its start). */
function withListed(paras, listed, cut = 0) {
    if (!listed || !paras.length)
        return paras;
    const out = paras.map((p) => ({ ...p }));
    for (const m of listed) {
        const p = out[Math.min(out.length - 1, Math.max(0, m.para - cut))];
        if (m.xe)
            (p.xe ??= []).push(m.xe);
        if (m.ta)
            (p.ta ??= []).push(m.ta);
    }
    return out;
}
/**
 * A BMP file of a packed device-independent bitmap (a BITMAPINFO, its colors and its pixels, as RTF's
 * \dibitmap holds it): the file header ([MS-WMF] 2.2.2.9 DeviceIndependentBitmap; the BMP file's
 * BITMAPFILEHEADER, "BM", its size and where its pixels start) put before it. A DIB whose pixels are a
 * JPEG or PNG file (BI_JPEG, 4, or BI_PNG, 5: [MS-WMF] 2.1.1.7 Compression) is that file. Null when its
 * header isn't one of a DIB's sizes, it gives 0 bits a pixel with other pixels, or its colors run past its end.
 */
function bmpOfDib(dib) {
    if (dib.length < 12)
        return null;
    const u32 = (at) => (dib[at] | (dib[at + 1] << 8) | (dib[at + 2] << 16) | (dib[at + 3] << 24)) >>> 0;
    const u16 = (at) => dib[at] | (dib[at + 1] << 8);
    const head = u32(0);
    let colors;
    if (head === 12) {
        // BITMAPCOREHEADER: three bytes a color, as many as the bits a pixel allow up to 8
        const bits = u16(10);
        if (bits === 0)
            return null;
        colors = bits <= 8 ? 3 * (1 << bits) : 0;
    }
    else if (head === 40 || head === 52 || head === 56 || head === 64 || head === 108 || head === 124) {
        if (dib.length < 40)
            return null;
        const bits = u16(14), compression = u32(16), used = u32(32);
        // (the JPEG or PNG file after the header, when it is one; an OS/2 header's 4 is another thing, RLE24)
        if ((compression === 4 || compression === 5) && head !== 64) {
            const img = dib.subarray(head);
            const jpeg = img[0] === 0xff && img[1] === 0xd8, png = img[0] === 0x89 && img[1] === 0x50 && img[2] === 0x4e && img[3] === 0x47;
            return compression === 4 && jpeg ? { bytes: img, type: 'image/jpeg' } : compression === 5 && png ? { bytes: img, type: 'image/png' } : null;
        }
        // (0 bits a pixel is only for a JPEG or PNG's)
        if (bits === 0)
            return null;
        // (BI_BITFIELDS and BI_ALPHABITFIELDS after the 40-byte header: three or four masks)
        const masks = head === 40 ? (compression === 3 ? 12 : compression === 6 ? 16 : 0) : 0;
        colors = masks + 4 * (used || (bits <= 8 ? 1 << bits : 0));
    }
    else
        return null;
    const offset = 14 + head + colors;
    if (offset - 14 > dib.length)
        return null;
    const out = new Uint8Array(14 + dib.length);
    const size = out.length;
    out.set([0x42, 0x4d, size & 255, (size >>> 8) & 255, (size >>> 16) & 255, (size >>> 24) & 255, 0, 0, 0, 0, offset & 255, (offset >>> 8) & 255, (offset >>> 16) & 255, (offset >>> 24) & 255]);
    out.set(dib, 14);
    return { bytes: out, type: 'image/bmp' };
}
/**
 * A tracked change's date and time from RTF's DTTM (RTF 1.9.1, Character Formatting Properties: \revdttmN; the DTTM
 * structure, [MS-DOC] 2.9.75): minutes in bits 0 to 5, the hour in 6 to 10, the day of the month in
 * 11 to 15, the month in 16 to 19 and the year less 1900 in 20 to 28; '' when not given or not a date.
 * It is the writer's local clock time, kept as docx-read.ts keeps Word's w:date, which is that time
 * too though it ends in Z (docx-base.ts, toWordDate): the same change has the same date from either file.
 */
function dttmDate(n) {
    if (n === undefined || !Number.isFinite(n) || n === 0)
        return '';
    const v = n >>> 0;
    const min = v & 0x3f, hr = (v >>> 6) & 0x1f, day = (v >>> 11) & 0x1f, mon = (v >>> 16) & 0xf, yr = 1900 + ((v >>> 20) & 0x1ff);
    if (!day || !mon || mon > 12 || hr > 23 || min > 59)
        return '';
    // (a day the month doesn't have, February 31, is no date)
    if (new Date(Date.UTC(yr, mon - 1, day)).getUTCDate() !== day)
        return '';
    const two = (k) => String(k).padStart(2, '0');
    return `${yr}-${two(mon)}-${two(day)}T${two(hr)}:${two(min)}:00Z`;
}
/** A picture shape's cropping properties (RTF 1.9.1, Drawing Object Properties; [MS-ODRAW] 2.3.23, Blip properties): 65536ths of the picture cut off each side. */
const CROP_PROPS = new Set(['cropFromLeft', 'cropFromTop', 'cropFromRight', 'cropFromBottom']);
/** RTF's \levelnfc numbering formats as ours (RTF 1.9.1, List Table: 0 Arabic, 1 and 2 upper and lower Roman, 3 and 4 upper and lower letters). */
const NFC_FORMAT = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 22: 'decimal' };
const FORMAT_NFC = { decimal: 0, upperRoman: 1, lowerRoman: 2, upperLetter: 3, lowerLetter: 4 };
/**
 * Where a HYPERLINK field goes (RTF 1.9.1, Fields): its quoted address, with \l's place in the file
 * after a # ("#name" alone for a bookmark here); null for any other field.
 */
export function hyperlinkOf(inst) {
    const got = hyperlinkParts(inst, true);
    if (!got)
        return undefined;
    const address = got.file ? linkFromTarget(got.file) : '';
    return got.mark ? `${address}#${got.mark}` : address;
}
const newSect = (at) => ({ at, kind: 'nextPage', hfs: new Map(), titlePg: false, page: {} });
/**
 * How many bytes the character that starts with byte `b` takes in code page `cp`. Lead byte ranges are
 * those of the decoders in the WHATWG Encoding Standard: Shift_JIS (932) 81 to 9F and E0 to FC (A1 to DF
 * are single-byte katakana), GBK (936), EUC-KR (949) and Big5 (950) 81 to FE; UTF-8's lead bytes (C0 and up).
 */
function charLen(cp, b) {
    if (cp === 65001)
        return b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    if (cp === 932)
        return (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc) ? 2 : 1;
    if (cp === 936 || cp === 949 || cp === 950)
        return b >= 0x81 && b <= 0xfe ? 2 : 1;
    return 1;
}
/** How many bytes the last character of a run of bytes still needs (0 when it is whole). */
function pendingBytes(bytes, cp) {
    let need = 0;
    for (const b of bytes)
        need = need > 0 ? need - 1 : charLen(cp, Number.isNaN(b) ? 0x3f : b) - 1;
    return need;
}
class RtfReader {
    src;
    i = 0;
    b = new DocBuilder();
    warnings = new Set();
    fonts = new Map();
    /** Each font's code page, from its character set (\fcharset). */
    fontCp = new Map();
    /** The file's code page for \'hh characters (\ansicpg; Windows-1252 when it says none). */
    cp = 1252;
    /** The paragraph being read began after a line break (\line): a soft line of the one before. */
    soft = false;
    /** The shape property being read (\sn, \sv). */
    spName = '';
    spValue = '';
    /** The authors of tracked changes (\revtbl), and the one being read. */
    authors = [];
    revName = '';
    colors = [];
    styles = new Map();
    st = { uc: 1, dest: 'text' };
    stack = [];
    ps = {};
    psStack = [];
    /** Where in psStack the saved states in a table cell (intbl) are, lowest first: what a row's end clears. */
    intblAt = [];
    /** How deep the stylesheet's group is (its entries are the groups just inside it). */
    sheetDepth = -1;
    defaultFont = 0;
    page = {};
    /** \deftab: the default tab stops apart (points), when not 0.5 in. */
    defaultTab;
    // the destination being collected
    fontNum = 0;
    name = '';
    rgb = null;
    styleNum = 0;
    pict = null;
    /** Footnotes and text boxes being read (one inside another stacks): their runs, kept apart from the text. */
    notes = [];
    get note() { return this.notes[this.notes.length - 1] ?? null; }
    /** Shapes being read (\shp), the innermost last. */
    shapes = [];
    get shape() { return this.shapes[this.shapes.length - 1] ?? null; }
    /** The stylesheet's alignment of each style (\sN), as its definition says. */
    styleAlign = new Map();
    curStyleAlign;
    /** Normal's (style 0's) font and size in the stylesheet, when it gives them: else the file's default font (\\deff) at RTF's 12 pt. */
    normalFont;
    normalSize;
    /** Bookmarks (\bkmkstart) met in the paragraph being read. */
    marks = [];
    /** Index entries and marked citations (XE and TA fields) met in the body paragraph being read. */
    xe = [];
    ta = [];
    bkmkName = '';
    /** The text of a list item's number (\listtext) when its list isn't in the list table, put in the text. */
    listText = '';
    pendingText = '';
    /** What the list counter here would number the body's paragraphs, and what Word would, level by level, in each list. */
    counter = new ListCounter();
    wordCount = new Map();
    /** A field being read (a HYPERLINK field's result is the link's text), and the field it is in. */
    field = null;
    // the list table: each list's levels by its id, and which list each \lsN is
    lists = new Map();
    overrides = new Map();
    curOver = null;
    overLevel = -1;
    listMode = null;
    curLevels = [];
    levelText = '';
    schemeCache = new Map();
    // a table being read: rows of cells, and the cells' right edges
    row = [];
    rows = [];
    cellx = [];
    /** A row has been set out (\\trowd) somewhere in the file: \\intbl means a table cell only after one. */
    rowDefined = false;
    /** A \\trowd has been read in the body (a header's or note's own are not counted): a \\intbl after a table is closed may be a row's cell with no \\trowd of its own. */
    rowEver = false;
    /**
     * A \\intbl read where no row is set out (before the first \\trowd, or after a table is closed): its paragraphs are kept
     * as cells until it is clear what they are. A \\trowd before the cells are over makes them a row's; a \\cell and then
     * a \\row, with a row set out earlier in the file, makes them a row too; anything else makes them ordinary paragraphs.
     */
    maybe = null;
    /** Empty paragraphs that stand between a row's cells, put after the table when it ends. */
    held = [];
    tableCols = [];
    /** Each cell's merge (\\clmgf, \\clmrg, \\clvmgf, \\clvmrg) in the row being defined, and in each row read. */
    cellMerge = [];
    nextMerge = {};
    rowMerges = [];
    cell = { runs: [], paras: [] };
    /** Saved here (writeRtf names this program as the file's generator): its tables as wide as they were made. */
    own;
    /** A paragraph was begun (\\pard) since the last \\par or the end of a row: a \\sect after it ends an empty paragraph of a file saved here, and after a table's last \\row it ends none. */
    pardBegun = false;
    /**
     * A row ended with no paragraph since: a \\pard right after it is not a paragraph begun (files saved by an earlier build ended each table with
     * `\\pard\\plain ` before \\sect) unless it carries paragraph settings, as the paragraph of a file saved now does (\\ql...).
     */
    pardAfterRow = false;
    /** A \\pard met right after a row (see pardAfterRow), with no paragraph ended since. */
    pardRowSeen = false;
    /**
     * Each section's headers and footers, Different First Page (\\titlepg), page numbers and how it
     * starts, as read: the first section's are the document's, each later one's (after a \\sect) its
     * own section break's. Different Odd & Even Pages (\\facingp) is the document's.
     */
    first = newSect(0);
    sec = this.first;
    later = [];
    facing = false;
    /** Past the first section (\\sect): a later section's page settings are not the document's. */
    laterSect = false;
    /** The page number fields read in headers and footers. */
    pageFields = new Set();
    constructor(src) {
        this.src = src;
        this.lookWork = lookBudget(src.length);
        this.own = src.includes('{\\*\\generator Chemweave;}');
    }
    read() {
        const s = this.src;
        while (this.i < s.length) {
            const c = s[this.i];
            if (c === '{') {
                this.stack.push({ ...this.st });
                if (this.ps.intbl)
                    this.intblAt.push(this.psStack.length);
                this.psStack.push(clonePs(this.ps));
                this.i++;
                this.groupOpened();
            }
            else if (c === '}') {
                this.groupClosing();
                this.st = this.stack.pop() ?? this.st;
                // (the root group's end keeps the last paragraph's settings, for a last paragraph the file ends without \par)
                const inner = this.ps;
                this.ps = this.psStack.pop() ?? this.ps;
                if (!this.psStack.length)
                    this.ps = inner;
                if (this.intblAt.length && this.intblAt[this.intblAt.length - 1] >= this.psStack.length)
                    this.intblAt.pop();
                this.i++;
                if (this.pendingText) {
                    const t = this.pendingText;
                    this.pendingText = '';
                    this.chars(t);
                }
            }
            else if (c === '\\')
                this.control();
            else if (c === '\r' || c === '\n')
                this.i++;
            else {
                let j = this.i;
                while (j < s.length && !'{}\\\r\n'.includes(s[j]))
                    j++;
                const text = s.slice(this.i, j);
                const bytes = this.st.dest !== 'pict' && /[\u0080-\u00ff]/.test(text) ? Array.from(text, (ch) => ch.charCodeAt(0) & 0xff) : null;
                // (a run that ends on a lead byte still waiting for its trail byte goes on past the break: \'hh, a line break or an escaped brace)
                if (bytes && pendingBytes(bytes, this.codePage()) > 0) {
                    this.i = j;
                    this.moreBytes(bytes);
                    this.chars(fromCodePage(bytes.map((b) => (Number.isNaN(b) ? 0x3f : b)), this.codePage()));
                }
                else {
                    this.chars(this.literal(text));
                    this.i = j;
                }
            }
        }
        // (input that stops inside a note or a text box keeps what was read of it)
        while (this.note)
            this.endNote();
        this.settleMaybe(true);
        // (a last paragraph the file ends without \\par keeps its own settings, as Word reads it)
        if (this.b.hasText && (!this.ps.intbl || this.marks.length || this.xe.length || this.ta.length))
            this.par();
        // (input that ends inside a table cell, with no \\cell or \\row: the cell's text is kept as a cell of a last row, not lost)
        // (an open cell of only spaces or an empty paragraph, as after a row's \\row, is no cell: it makes no row of its own)
        if (this.cellHasContent() || this.row.length) {
            if (!this.cellHasContent())
                this.cell = { runs: [], paras: [] };
            this.endRow();
        }
        this.flushTable();
        // (the document's paper, \\paperw and the like, that \\sectd puts back; the first section's own on it)
        const paper = { ...this.b.doc.page, ...this.page };
        const page = { ...paper, ...this.first.page };
        const hf = this.headerFooter(this.first);
        const numFormat = this.first.pgnFormat ?? this.first.pageSwitch;
        const doc = this.b.finish({ page, hf, ...(numFormat && numFormat !== 'decimal' ? { numFormat } : {}), ...(this.defaultTab !== undefined ? { defaultTab: this.defaultTab } : {}) });
        this.sections(doc, paper, page);
        // (finish kept the objects the text and the first section's headers use: a picture, table or
        // page number field only in a later section's header or footer is kept too)
        if (this.later.length) {
            const used = usedObjects({ ...doc, objects: this.b.objects });
            for (const id of used)
                if (this.b.objects[id] && !doc.objects[id])
                    doc.objects[id] = this.b.objects[id];
        }
        return { doc, warnings: [...this.warnings] };
    }
    /**
     * The later sections read, each as the section break on its first paragraph: how it starts, its
     * paper and margins where it gives them, its page numbers, and its own headers and footers; a
     * section with none takes the section before's (Word's Link to Previous, as RTF has it), and one
     * with only some takes the others from the section before, as docx-read reads Word's.
     */
    sections(doc, page, firstPage) {
        let hfs = this.first.hfs, was = firstPage, owner = doc.hf, last = doc.hf, shownFirst = false;
        for (const s of this.later) {
            if (s.at <= 0 || s.at >= doc.paras.length)
                continue;
            const own = s.hfs.size > 0;
            // (one with only a first page header and footer of its own, which a linked section's own Different First
            // Page or Number the First Page can say, is linked, as docx-read reads Word's)
            const hf = own ? this.headerFooter({ ...s, hfs: new Map([...hfs, ...s.hfs]) }) : owner;
            const objects = this.b.objects, firstOnly = own && [...s.hfs.keys()].every((k) => k.startsWith('first'));
            let as = firstOnly ? asLinked(owner, hf, s.titlePg, undefined, objects) : own ? null : linkedInFile(owner, last, s.titlePg, objects);
            // (or the first page header and footer the section it is linked to kept, where none between has shown another)
            const kept = !as && firstOnly && !shownFirst ? withKeptFirst(owner, hf) : null;
            if (kept && (as = asLinked(kept, hf, s.titlePg, undefined, objects)))
                Object.assign(owner, kept);
            shownFirst = !!as && (shownFirst || !!linkedHf(owner, as.titlePg, as.firstNumber).firstPage);
            if (own)
                last = hf;
            // (a first page's of its own goes on to a later section without one, linked or not)
            if (own)
                hfs = new Map([...hfs, ...s.hfs]);
            if (!as)
                owner = hf;
            // (its paper and margins: the document's with its own on them; kept on the section only where
            // they differ from the section before's, which a section without its own takes)
            const pg = { ...page, ...s.page };
            const differs = Object.keys(pg).some((k) => pg[k] !== was[k]);
            was = pg;
            const format = s.pgnFormat ?? s.pageSwitch;
            const brk = {
                kind: s.kind,
                ...(differs ? { page: pg } : {}),
                ...(as ?? { hf }),
                ...(s.restart ? { restart: s.pgnStart !== undefined && s.pgnStart >= 0 && s.pgnStart < 1e6 ? Math.round(s.pgnStart) : 1 } : {}),
                ...(format && format !== 'decimal' ? { format } : {}),
            };
            doc.paras[s.at] = { ...doc.paras[s.at], section: brk };
        }
    }
    groupOpened() {
        // \*\dest: an optional destination we don't read
        if (this.src.startsWith('\\*', this.i)) {
            const m = /^\\\*\\([a-zA-Z]+)/.exec(this.src.slice(this.i, this.i + 40));
            const word = m?.[1] ?? '';
            if (word === 'fldinst')
                return;
            // a bookmark's name (RTF 1.9.1, Bookmarks: \bkmkstart)
            if (word === 'bkmkstart') {
                this.st.dest = 'bkmk';
                this.bkmkName = '';
                return;
            }
            // a shape with no text of its own is a picture: its result (\shprslt) is the picture; with text, the result is another drawing of the same
            if (word === 'shprslt' && this.shape && !this.shape.hadText) {
                this.st.dest = 'text';
                return;
            }
            // a shape's own group (RTF 1.9.1, Drawing Object Properties: \shpinst) holds its place and its text
            if (word === 'shpinst' || word === 'listtable' || word === 'listoverridetable' || word === 'revtbl')
                return;
            if (word === 'shppict' || word === 'blipuid') {
                if (word === 'blipuid')
                    this.st.dest = 'skip';
                return;
            }
            this.st.dest = 'skip';
        }
    }
    groupClosing() {
        const d = this.st.dest;
        const parent = this.stack[this.stack.length - 1]?.dest;
        if (d === 'leveltxt' && parent !== 'leveltxt')
            this.endLevelText();
        if (d === 'fonttbl' && parent === 'fonttbl' && this.name)
            this.endFont();
        if (d === 'bkmk' && parent !== 'bkmk') {
            const nm = this.bkmkName.trim();
            if (nm)
                addUnique(this.marks, nm);
        }
        if (d === 'listtxt' && parent !== 'listtxt')
            this.pendingText = this.listText;
        if (d === 'colortbl')
            return;
        // (a style's entry ends at its own group's end, not at a group inside it)
        if (d === 'stylesheet' && parent === 'stylesheet' && this.stack.length === this.sheetDepth + 1) {
            const name = this.name.replace(/;\s*$/, '').trim();
            if (name) {
                this.styles.set(this.styleNum, name);
                if (this.curStyleAlign)
                    this.styleAlign.set(this.styleNum, this.curStyleAlign);
            }
            this.name = '';
            this.curStyleAlign = undefined;
            this.styleNum = 0;
        }
        if (d === 'pict' && parent !== 'pict')
            this.endPicture();
        if (d === 'sp' && parent !== 'sp')
            this.endShapeProperty();
        if (this.note && this.stack.length === this.note.depth)
            this.endNote();
        if (this.field && this.stack.length === this.field.depth) {
            // (a page number field with no result text: in the look round it)
            if (this.field.page && !this.field.page.placed)
                this.pageField(this.field.page.code);
            // (a caption number with no result text: in the look round it)
            if (this.field.seq && !this.field.seq.placed)
                this.place(this.seqObject(this.field.seq, !!this.st.hidden), this.look());
            // an index entry or a marked citation (Word's XE and TA fields, as written here and by Word): kept on its paragraph, a cell's too (the index
            // and table of authorities read the cells of a table on its paragraph's page), as docx-read keeps them
            const ins = this.field.inst.trim();
            if (!this.note?.hf && /^(XE|TA)\b/i.test(ins)) {
                const xe = /^XE\b/i.test(ins) ? parseXe(ins) : null, ta = xe ? null : parseTa(ins);
                // (in a footnote, endnote or text box, on the paragraph of its own text)
                const n = this.note;
                if (n && (xe || ta))
                    (n.listed ??= []).push({ para: n.breaks ?? 0, ...(xe ? { xe } : {}), ...(ta ? { ta } : {}) });
                else if (xe)
                    this.xe.push(xe);
                else if (ta)
                    this.ta.push(ta);
            }
            this.field = this.field.outer;
        }
        if (this.shape && this.stack.length === this.shape.depth)
            this.shapes.pop();
    }
    endFont() {
        const name = this.name.replace(/;\s*$/, '').trim();
        if (name)
            this.fonts.set(this.fontNum, name);
        this.name = '';
    }
    control() {
        const s = this.src;
        this.i++;
        const c = s[this.i];
        if (c === undefined)
            return;
        if (!/[a-zA-Z]/.test(c)) {
            this.i++;
            if (c === '\'') {
                // a run of bytes together, as a character of a multi-byte code page can take two or more: \'hh bytes and literal ones share one run
                const bytes = [parseInt(s.slice(this.i, this.i + 2), 16)];
                this.i += 2;
                this.moreBytes(bytes);
                // the text's code page is its font's character set's, else the file's
                this.chars(fromCodePage(bytes.map((b) => (Number.isNaN(b) ? 0x3f : b)), this.codePage()));
            }
            else if (c === '\\' || c === '{' || c === '}')
                this.chars(c);
            else if (c === '\n' || c === '\r')
                this.par();
            else if (SYMBOLS[c] !== undefined)
                this.chars(SYMBOLS[c]);
            else if (c === '*') { /* handled with the group */ }
            return;
        }
        let j = this.i;
        while (j < s.length && /[a-zA-Z]/.test(s[j]))
            j++;
        const word = s.slice(this.i, j);
        let k = j;
        if (s[k] === '-' || /\d/.test(s[k] ?? '')) {
            k++;
            while (k < s.length && /\d/.test(s[k]))
                k++;
        }
        const num = k > j ? Number(s.slice(j, k)) : null;
        if (s[k] === ' ')
            k++;
        this.i = k;
        this.word(word, num);
    }
    /**
     * Carry on a run of bytes of text from the source position: \'hh bytes and literal 8-bit bytes
     * alike go into the one run, so a character of a multi-byte code page (a lead byte and its trail
     * byte; UTF-8's lead byte and its continuation bytes) is read whole whichever way each of its
     * bytes is written (RTF 1.9.1, Character Sets and Code Pages: \'hh is a byte of the text in the
     * current code page, written literally or as an escape). A lead byte still waiting for its trail byte
     * takes a plain literal character as the trail (a Shift_JIS or GBK trail byte can be ASCII), skips
     * the line breaks in the file (RTF ignores a bare CR or LF) and, in a double-byte code page, takes
     * \\, \{ and \} as the bytes 5C, 7B and 7D (a raw brace or backslash would end the run).
     */
    moreBytes(bytes) {
        const s = this.src, cp = this.codePage();
        const dbcs = cp === 932 || cp === 936 || cp === 949 || cp === 950;
        // (how many bytes the character being read still needs; counted along the run)
        let need = pendingBytes(bytes, cp);
        // bounded: every pass takes at least one character of the source, and the run ends at the source's end or the first other character
        while (this.i < s.length) {
            if (s.startsWith('\\\'', this.i)) {
                const b = parseInt(s.slice(this.i + 2, this.i + 4), 16);
                bytes.push(b);
                need = need > 0 ? need - 1 : charLen(cp, Number.isNaN(b) ? 0x3f : b) - 1;
                this.i += 4;
                continue;
            }
            const ch = s[this.i], code = s.charCodeAt(this.i);
            if (this.st.dest === 'pict')
                return;
            if (need > 0 && (ch === '\r' || ch === '\n')) {
                this.i++;
                continue;
            }
            if (need > 0 && dbcs && ch === '\\') {
                const nx = s[this.i + 1];
                if (nx !== '\\' && nx !== '{' && nx !== '}')
                    return;
                bytes.push(nx.charCodeAt(0));
                need--;
                this.i += 2;
                continue;
            }
            if ('{}\\\r\n'.includes(ch))
                return;
            if (code < 0x80 && !(need > 0 && dbcs))
                return;
            bytes.push(code & 0xff);
            need = need > 0 ? need - 1 : charLen(cp, code & 0xff) - 1;
            this.i++;
        }
    }
    /** The code page of the bytes being read: the text's font's character set's, else the file's. */
    codePage() {
        return this.st.dest === 'text' ? this.fontCp.get(this.st.font ?? this.defaultFont) ?? this.cp : this.cp;
    }
    /** Text as it stands in the file, one character to a byte: its 8-bit bytes (a character past ASCII written as itself, not as \'hh) in the code page, as \'hh's are. */
    literal(t) {
        if (!/[\u0080-\u00ff]/.test(t) || this.st.dest === 'pict')
            return t;
        return fromCodePage(Array.from(t, (c) => c.charCodeAt(0) & 0xff), this.codePage());
    }
    chars(t) {
        const d = this.st.dest;
        if (d === 'skip' || d === 'listtbl' || d === 'shpbody')
            return;
        if (d === 'leveltxt') {
            this.levelText += t;
            return;
        }
        if (d === 'bkmk') {
            this.bkmkName += t;
            return;
        }
        if (d === 'listtxt') {
            this.listText += t;
            return;
        }
        if (d === 'fonttbl' || d === 'stylesheet') {
            this.name += t;
            if (d === 'fonttbl' && t.includes(';') && this.stack[this.stack.length - 1]?.dest !== 'fonttbl')
                this.endFont();
            return;
        }
        if (d === 'colortbl') {
            for (const ch of t)
                if (ch === ';') {
                    this.colors.push(this.rgb ? `#${this.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : undefined);
                    this.rgb = null;
                }
            return;
        }
        if (d === 'pict') {
            if (this.pict)
                this.pict.hex += t.replace(/[^0-9a-fA-F]/g, '');
            return;
        }
        if (d === 'sn') {
            this.spName += t;
            return;
        }
        if (d === 'sv') {
            this.spValue += t;
            return;
        }
        if (d === 'sp')
            return;
        // the authors of tracked changes (\revtbl), each ending at a semicolon, in order: \revauthN is the Nth, from 0
        if (d === 'revtbl') {
            for (const ch of t)
                if (ch === ';') {
                    this.authors.push(this.revName.trim());
                    this.revName = '';
                }
                else
                    this.revName += ch;
            return;
        }
        if (d === 'fldinst') {
            if (this.field)
                this.field.inst += t;
            return;
        }
        // (hidden text isn't shown; a caption number whose result is hidden still counts, shown as nothing, as Word counts it)
        if (this.st.hidden) {
            const hs = this.field?.seq;
            if (hs) {
                hs.hid = true;
                hs.cache = (hs.cache ?? '') + t;
            }
            return;
        }
        const pg = this.field?.page;
        if (pg) {
            if (!pg.placed && t.trim()) {
                pg.placed = true;
                this.pageField(pg.code);
            }
            return;
        }
        const sq = this.field?.seq;
        if (sq) {
            // (a hidden \\h field's result isn't shown: it is put in at the field's end, as a count only)
            if (sq.hid && sq.switches && /\\h\b/i.test(sq.switches)) {
                sq.cache = (sq.cache ?? '') + t;
                return;
            }
            if (sq.kept)
                sq.kept.text += t;
            if (!sq.placed && t.trim()) {
                sq.placed = true;
                this.place(sq.kept ?? { kind: 'seq', name: sq.name }, this.look());
            }
            return;
        }
        // (no empty run in a note or a cell: an optional hyphen repeated many times would make every \page look back over all of them)
        if (t === '' && (this.note || this.ps.intbl))
            return;
        const look = this.look();
        if (this.note && !this.hfCell()) {
            // (spaces between a header row's cells, each in a group of its own, do not end the row)
            if (this.note.hf && this.row.length && !t.trim())
                return;
            this.flushHfTable();
            this.note.runs.push({ ...look, text: t });
            return;
        }
        if (this.ps.intbl) {
            this.cell.runs.push({ ...look, text: t });
            return;
        }
        // (spaces between a row's cells, each in a group of its own, are not a paragraph before the table)
        if (this.row.length && !t.trim())
            return;
        // (text after a row's last cell that is not in the row ends the row: the table is before it, not after)
        this.settleMaybe();
        if (this.row.length)
            this.endRow();
        this.flushTable();
        this.b.text(t, look);
    }
    /** The object a caption number field ends as: this program's number, one kept as Word had it, or (hidden) one that counts and shows nothing. */
    seqObject(sq, hiddenNow) {
        if (sq.hid || hiddenNow)
            return { kind: 'seq', name: sq.name, switches: sq.switches, text: (sq.cache ?? '').trim(), hidden: true };
        return sq.kept ?? { kind: 'seq', name: sq.name };
    }
    look() {
        const s = this.st;
        const font = this.fonts.get(s.font ?? this.defaultFont);
        return rt.cleanStyle({
            bold: s.bold, italic: s.italic, underline: s.underline, strike: s.strike, sub: s.sub, sup: s.sup, smallCaps: s.smallCaps, allCaps: s.allCaps,
            font: font || 'Times New Roman', size: s.size ?? 12, color: s.color ? this.colors[s.color] : undefined, highlight: s.highlight ? this.colors[s.highlight] : undefined, link: this.field?.link,
            // text deleted or inserted while changes were tracked: kept as the tracked change it is, as Word's own files are read (docx-read.ts, w:del and w:ins)
            rev: s.deleted ? revText({ kind: 'del', author: this.authors[s.authDel ?? 0] ?? '', date: dttmDate(s.dttmDel) })
                : s.revised ? revText({ kind: 'ins', author: this.authors[s.auth ?? 0] ?? '', date: dttmDate(s.dttm) }) : undefined,
        });
    }
    /**
     * The look of the text round a note, text box or picture that is ending: its group's own character
     * formatting (a note's smaller size, say) is not the look of the anchor it leaves in the text.
     */
    outerLook() {
        const inner = this.st;
        this.st = this.stack[this.stack.length - 1] ?? inner;
        try {
            return this.look();
        }
        finally {
            this.st = inner;
        }
    }
    /** A table cell's paragraph: its bookmarks read so far stay on it, not on the paragraph after the table. */
    cellParaStyle() {
        const ps = this.paraStyle();
        if (this.marks.length) {
            ps.marks = this.marks;
            this.marks = [];
        }
        // (and its index and authority entries)
        if (this.xe.length) {
            ps.xe = this.xe;
            this.xe = [];
        }
        if (this.ta.length) {
            ps.ta = this.ta;
            this.ta = [];
        }
        return ps;
    }
    paraStyle(body = false) {
        const p = this.ps;
        const named = p.style !== undefined ? styleIdOf(this.styles.get(p.style)) : undefined;
        const style = named ?? (p.outline !== undefined && p.outline < 9 ? headingId(p.outline + 1) : undefined);
        // a value the paragraph says itself (\ql, \li0) stays when its style would say otherwise, and is left out when it is the style's own
        const st = styleOf(this.b.doc, { style });
        const lv = p.ls !== undefined ? this.listLevelOf(p.ls, p.ilvl ?? 0) : null;
        const list = lv ? (lv.nfc === 23 ? 'bullet' : lv.nfc === 255 ? undefined : 'number') : p.list;
        const scheme = lv && list === 'number' ? this.schemeOf(lv.levels) : undefined;
        // a bullet from the bullet library that the level isn't given by default (as the Word reader keeps them: docx-read.ts)
        const bullet = lv && list === 'bullet' && lv.level.text !== defaultBullet(p.ilvl ?? 0) && BULLET_LIBRARY.includes(lv.level.text) ? lv.level.text : undefined;
        // the paragraph's own alignment, else its style's in the file's stylesheet, else RTF 1.9.1's \ql default (where no style of ours says more)
        const own = p.align ?? this.styleAlign.get(p.style ?? 0) ?? (style ? undefined : 'left');
        const out = {
            ...(style ? { style } : {}), align: own === 'left' && st.align === 'left' ? undefined : own, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter,
            indent: p.indent === 0 && !st.indent ? undefined : p.indent, firstLine: p.firstLine === 0 && !st.firstLine ? undefined : p.firstLine, indentRight: p.indentRight === 0 ? undefined : p.indentRight,
            line: p.line, linePt: p.linePt, lineRule: p.lineRule, keepNext: p.keepNext, list,
            ...(p.tabs?.length ? { tabs: [...p.tabs].sort((a, b) => a.pos - b.pos) } : {}),
            ...(lv && list ? { level: Math.min(8, Math.max(0, p.ilvl ?? 0)) } : {}),
            ...(scheme ? { scheme } : {}),
            ...(bullet ? { bullet } : {}),
            // a soft line (after \\line) goes on the paragraph's page and, in a list, in its item (no number of its own)
            ...(this.soft ? { soft: true, ...(list ? { cont: true } : {}) } : p.pageBreak ? { pageBreak: true } : {}),
        };
        if (body)
            this.numbered(out, lv, p.ls);
        return out;
    }
    /**
     * A body paragraph's list number as Word counts it (a list goes on past plain paragraphs, and a
     * list override may start it again), as a start number where counting here would give another;
     * then counted here, so the next paragraph is compared with this one.
     */
    numbered(out, lv, ls) {
        if (lv && out.list === 'number' && !out.cont) {
            const key = lv.restart ? `ls${ls}` : `list${lv.listId}`;
            const level = out.level ?? 0;
            const seen = this.wordCount.get(key) ?? [];
            const began = seen[level] === undefined;
            const want = began ? lv.start : seen[level] + 1;
            seen[level] = want;
            seen.length = level + 1;
            this.wordCount.set(key, seen);
            // (an item that begins a list or a level begins the count again, even where it has the start the item before had: Restart Numbering)
            if (this.counter.clone().step(out).n !== want) {
                out.startAt = want;
                if (began)
                    out.restart = true;
            }
        }
        else if (lv && out.list === 'bullet' && !out.cont) {
            // (a bulleted item of the list starts its deeper levels' counts again, as a numbered one does: Word restarts a level after any item
            // above it, ECMA-376 Part 1, 17.9.10 lvlRestart, whatever that item shows)
            const seen = this.wordCount.get(lv.restart ? `ls${ls}` : `list${lv.listId}`);
            if (seen)
                seen.length = Math.min(seen.length, (out.level ?? 0) + 1);
        }
        this.counter.step(out);
    }
    /** End the paragraph (\par); `soft` when it ends at a line break (\line), so the next one is its next line. */
    par(soft = false) {
        if (this.st.dest !== 'text')
            return;
        this.pardBegun = false;
        this.pardAfterRow = false;
        this.pardRowSeen = false;
        if (this.note && !this.hfCell()) {
            this.flushHfTable(true);
            this.note.runs.push({ ...this.look(), text: '\n' });
            this.note.breaks = (this.note.breaks ?? 0) + 1;
            // (a line break in a text box is its next line, as in the body)
            if (this.note.box || this.note.hf) {
                this.note.paras.push(this.paraStyle());
                this.soft = soft;
            }
            // (in a footnote, each break's kind: the paragraph after a \line is the next line of the one before)
            else
                this.note.paras.push(soft ? { soft: true } : {});
            return;
        }
        if (this.ps.intbl) {
            this.cell.runs.push({ ...this.look(), text: '\n' });
            this.cell.paras.push(this.cellParaStyle());
            this.soft = soft;
            return;
        }
        this.settleMaybe();
        // (an empty paragraph between a row's cells, as in {\\par} in a group of its own, does not end the row: it is put after the table)
        if (this.row.length) {
            const held = this.paraStyle(true);
            if (this.marks.length) {
                held.marks = this.marks;
                this.marks = [];
            }
            if (this.xe.length) {
                held.xe = this.xe;
                this.xe = [];
            }
            if (this.ta.length) {
                held.ta = this.ta;
                this.ta = [];
            }
            this.held.push(held);
            this.soft = soft;
            return;
        }
        this.flushTable();
        const ps = this.paraStyle(true);
        if (this.marks.length) {
            ps.marks = this.marks;
            this.marks = [];
        }
        if (this.xe.length) {
            ps.xe = this.xe;
            this.xe = [];
        }
        if (this.ta.length) {
            ps.ta = this.ta;
            this.ta = [];
        }
        // (the mark is deleted or inserted only when \par itself is, as in the cell and note paths above)
        this.b.endPara(ps, this.look().rev);
        this.soft = soft;
    }
    /** Whether the paragraph being read, in the body, a note, a text box or a table cell, has text yet (an empty one is not split by \\page; one that stands after a \\line has its line). */
    paraHasText() {
        const inNote = !!this.note && !this.hfCell();
        const runs = inNote ? this.note.runs : this.ps.intbl ? this.cell.runs : null;
        if (!runs)
            return this.b.hasText || this.soft;
        // (an empty run, an optional hyphen, is no text: the last run with text is the one that counts)
        let last;
        for (let k = runs.length - 1; k >= 0 && !last; k--)
            if (runs[k].text !== '')
                last = runs[k];
        if (!last)
            return false;
        if (!last.text.endsWith('\n'))
            return true;
        // (a break that is a line break, \line, not a paragraph's end: the text before it is this paragraph's)
        return inNote && !this.note.box && !this.note.hf ? !!this.note.paras[this.note.paras.length - 1]?.soft : this.soft;
    }
    /** A note, header or text box begins: the body's rows are kept aside, and put back when it ends. */
    leaveBody() {
        const body = { rowDefined: this.rowDefined, rowEver: this.rowEver, maybe: this.maybe, held: this.held, cellx: this.cellx, cellMerge: this.cellMerge, nextMerge: this.nextMerge };
        this.maybe = null;
        this.held = [];
        // (a note's or header's row is set out by its own \trowd: the body's cell edges stay as they were for the body's row)
        this.cellx = [];
        this.cellMerge = [];
        this.nextMerge = {};
        return body;
    }
    returnBody(n) {
        if (!n.body)
            return;
        this.rowDefined = n.body.rowDefined;
        this.rowEver = n.body.rowEver;
        this.maybe = n.body.maybe;
        this.held = n.body.held;
        this.cellx = n.body.cellx;
        this.cellMerge = n.body.cellMerge;
        this.nextMerge = n.body.nextMerge;
    }
    /**
     * What a \\intbl read with no row set out was: if a \\trowd has not come, and no cell of it has ended (or no row was set
     * out in the file before), its paragraphs are ordinary ones and are put in the body now; else they are a row's cells.
     * True when they were put in the body. `closing`: where a \\row or the end of the input settles them, a last cell with no \\cell ends its paragraph.
     */
    settleMaybe(closing = false) {
        const m = this.maybe;
        if (!m || this.note)
            return false;
        this.maybe = null;
        if (m.cells > 0 && this.rowEver) {
            this.rowDefined = true;
            return false;
        }
        // (the cells' text, in the order it was read, as the paragraphs it is)
        // (a last cell with text and no \\cell ends its paragraph too where a \\row or the end of the input follows it, or it would run into the paragraph after it; where other text goes on in it, it is the same paragraph)
        const raw = [...m.raw, closing && this.cell.runs.length ? { ...this.cell, tail: this.cellParaStyle() } : this.cell];
        this.row = [];
        this.cell = { runs: [], paras: [] };
        this.ps.intbl = undefined;
        // (a group's end puts back the \intbl it saved: these paragraphs are not in a cell, nor are the ones after)
        this.clearSavedIntbl();
        const breaks = m.breaks ?? [];
        // (a section or page break read in the cells, made where it was: after the paragraph it ended)
        const breakAt = (cell, paras) => {
            for (const b of breaks) {
                if (b.cell !== cell || b.paras !== paras)
                    continue;
                if (b.kind === 'page') {
                    this.b.pendingBreak = true;
                    continue;
                }
                this.laterSect = true;
                const was = this.sec.page;
                this.sec = newSect(this.b.paraCount);
                this.sec.page = { ...was };
                this.later.push(this.sec);
            }
        };
        raw.forEach((c, ci) => {
            let k = 0;
            breakAt(ci, 0);
            for (const run of c.runs) {
                const { text, obj, ...look } = run;
                if (obj !== undefined) {
                    const o = this.b.objects[obj];
                    delete this.b.objects[obj];
                    if (o)
                        this.b.object(o, look);
                }
                else if (text === '\n') {
                    this.b.endPara(c.paras[k++] ?? {}, look.rev);
                    breakAt(ci, k);
                }
                else if (text)
                    this.b.text(text, look);
            }
            // (a cell that ended with no paragraph mark: a paragraph of its own, with its bookmarks)
            // (an empty cell, or one with marks after its last paragraph, is an empty paragraph that keeps them)
            if (c.tail) {
                const open = c.runs.length > 0 && c.runs[c.runs.length - 1].text !== '\n';
                if (open || c.tail.marks?.length || c.tail.xe?.length || c.tail.ta?.length)
                    this.b.endPara(c.tail);
            }
        });
        return true;
    }
    /** A stray \\intbl with no cell ended yet is settled; cells already ended may still be a row's, so they are left (its \\trowd can follow). */
    settleStray() {
        if (this.maybe && !this.maybe.cells)
            this.settleMaybe();
    }
    /**
     * A \\sect or \\page in a paragraph that may be a row's cell: its paragraph ends and the break is noted, not made yet. If the
     * cells turn out to be a row's (a \\trowd, or an earlier row, makes them one) the break was inside the cell; else settleMaybe
     * makes it where it was read. False when there are no such cells.
     */
    deferBreak(kind) {
        const m = this.maybe;
        if (!m || this.note || !this.ps.intbl)
            return false;
        if (this.paraHasText())
            this.par();
        (m.breaks ??= []).push({ kind, cell: m.raw.length, paras: this.cell.paras.length });
        return true;
    }
    /** The cell being read has something in it: an object, or text that is not only spaces and breaks. */
    cellHasContent() {
        return this.cell.runs.some((r) => r.text.trim() !== '');
    }
    setOuterList(kind, keepExisting = false) {
        // {\*\pn ...} marks the enclosing text paragraph's list kind, which survives its group closing
        for (let k = this.stack.length - 1; k >= 0; k--) {
            if (this.stack[k].dest === 'skip')
                continue;
            if (this.stack[k].dest === 'text' && (!keepExisting || !this.psStack[k].list))
                this.psStack[k].list = kind;
            return;
        }
    }
    word(w, n) {
        const st = this.st;
        const on = n !== 0;
        // inside what isn't read, only what moves through the file counts (and an old-style list's kind)
        if (st.dest === 'skip') {
            if (w === 'bin')
                this.skipBin(n);
            else if (w === 'u')
                this.skipFallback(st.uc);
            // (\\ucN still sets how many characters stand in for the \\u words after it in this group)
            else if (w === 'uc')
                st.uc = n ?? 1;
            else if (w === 'pnlvlblt')
                this.setOuterList('bullet');
            else if (w === 'pnlvlbody' || w === 'pndec')
                this.setOuterList('number', true);
            return;
        }
        if (st.dest === 'bkmk') {
            // (a bookmark's name: a \\u in it is its character, and what stands in for it is skipped)
            if (w === 'uc')
                st.uc = n ?? 1;
            else if (w === 'u') {
                const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0;
                this.chars(String.fromCharCode(code));
                this.skipFallback(st.uc);
            }
            else if (w === 'bin')
                this.skipBin(n);
            return;
        }
        // a style's own alignment in the stylesheet, kept for the paragraphs that name it
        // Normal's font and size (style 0, the one a paragraph with no \\sN has), which a plain header's text is shown in
        if (st.dest === 'stylesheet') {
            if (w === 's')
                this.styleNum = n ?? 0;
            else if (this.styleNum === 0 && w === 'f')
                this.normalFont = n ?? 0;
            else if (this.styleNum === 0 && w === 'fs' && n !== null && n > 0)
                this.normalSize = n / 2;
            else if (w === 'ql' || w === 'qc' || w === 'qr' || w === 'qj')
                this.curStyleAlign = { ql: 'left', qc: 'center', qr: 'right', qj: 'justify' }[w];
            else if (w === 'uc')
                st.uc = n ?? 1;
            else if (w === 'u') {
                const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0;
                this.chars(String.fromCharCode(code));
                this.skipFallback(st.uc);
            }
            else if (w === 'bin')
                this.skipBin(n);
            else if (SKIP.has(w))
                st.dest = 'skip';
            else if (SYMBOLS[w] !== undefined)
                this.chars(SYMBOLS[w]);
            return;
        }
        if (st.dest === 'listtbl') {
            this.listWord(w, n);
            return;
        }
        if (st.dest === 'shpbody') {
            this.shapeWord(w, n);
            return;
        }
        // a shape property (RTF 1.9.1, Drawing Object Properties: {\sp{\sn name}{\sv value}}): only a picture's cropping is read
        if (st.dest === 'sp' || st.dest === 'sn' || st.dest === 'sv') {
            if (w === 'sn' && st.dest === 'sp')
                st.dest = 'sn';
            else if (w === 'sv' && st.dest === 'sp')
                st.dest = CROP_PROPS.has(this.spName.trim()) ? 'sv' : 'skip';
            else if (w === 'bin')
                this.skipBin(n);
            else if (w === 'uc')
                st.uc = n ?? 1;
            else if (w === 'u')
                this.skipFallback(st.uc);
            return;
        }
        switch (w) {
            case 'listtable':
            case 'listoverridetable':
                st.dest = 'listtbl';
                return;
            case 'shp':
                this.shapes.push({ depth: this.stack.length, l: 0, t: 0, r: 0, b: 0, wr: 2, behind: false, hadText: false });
                st.dest = 'shpbody';
                return;
            // the number of a list item as typed (\listtext), kept as text where the list it names isn't in the file
            case 'listtext':
                if (this.ps.ls !== undefined && !this.listLevelOf(this.ps.ls, this.ps.ilvl ?? 0)) {
                    st.dest = 'listtxt';
                    this.listText = '';
                }
                else
                    st.dest = 'skip';
                return;
            case 'ls':
                if (st.dest === 'text')
                    this.ps.ls = n ?? 0;
                return;
            case 'ilvl':
                if (st.dest === 'text')
                    this.ps.ilvl = n ?? 0;
                return;
            case 'fonttbl':
                st.dest = 'fonttbl';
                return;
            case 'colortbl':
                st.dest = 'colortbl';
                return;
            case 'stylesheet':
                st.dest = 'stylesheet';
                this.sheetDepth = this.stack.length;
                return;
            case 'pict':
                st.dest = 'pict';
                this.pict = { hex: '', bins: [] };
                return;
            case 'field':
                this.field = { inst: '', depth: this.stack.length, outer: this.field, ...(st.dest === 'fldinst' || this.field?.inCode ? { inCode: true } : {}) };
                return;
            case 'fldinst':
                st.dest = 'fldinst';
                return;
            // a HYPERLINK field's result is the text of a link (RTF 1.9.1, Fields: \fldrslt); another field in it is in the link too
            case 'fldrslt': {
                // (the result of a field inside another field's instruction is part of that instruction, shown nowhere)
                if (this.field?.inCode) {
                    st.dest = 'skip';
                    return;
                }
                st.dest = 'text';
                // a page number (PAGE) or the number of pages (NUMPAGES) in a header or footer: the field, not the number it showed when saved
                const pg = this.note?.hf && this.field ? /^\s*(PAGE|NUMPAGES)\b/i.exec(this.field.inst) : null;
                if (pg) {
                    this.field.page = { code: pg[1].toUpperCase() === 'PAGE' ? 'page' : 'numpages', placed: false };
                    // (its number format, \\* roman and the like: the document's when the section gives none)
                    const fmt = pg[1].toUpperCase() === 'PAGE' ? pageSwitchFormat(this.field.inst) : undefined;
                    if (fmt)
                        this.sec.pageSwitch ??= fmt;
                    return;
                }
                if (this.field)
                    this.field.link = hyperlinkOf(this.field.inst) ?? this.field.outer?.link;
                // a caption's or a compound's number (SEQ, as docx-read reads Word's): this program's own number, not the text it showed;
                // one that starts again (\r, \s), repeats the last (\c), is not in arabic numbers or has a numeric
                // picture (\#) is kept as Word had it, showing that text and still counting in its sequence;
                // a hidden one (\h, or in hidden text) still counts, shown as nothing; one in a header or footer (not part of the text's sequence) keeps its text
                const sq = this.field && !this.note?.hf ? /^\s*SEQ\s+(?:"([^"]+)"|([^\s\\]+))(.*)$/i.exec(this.field.inst) : null;
                if (sq) {
                    const name = sq[1] ?? sq[2];
                    const hid = /\\h\b/i.test(sq[3]);
                    const kept = /\\[rs](?![a-z])/i.test(sq[3]) || seqShowsOther(sq[3]);
                    this.field.seq = { name, placed: false, switches: sq[3].trim(), ...(hid ? { hid } : {}), ...(kept ? { kept: { kind: 'seq', name, switches: sq[3].trim(), text: '' } } : {}) };
                }
                return;
            }
            // the page number in a header or footer, the old way (RTF 1.9.1, Special Characters: \chpgn)
            case 'chpgn':
                if (this.note?.hf)
                    this.pageField('page');
                return;
            // a header or footer: its text kept apart, as a note's; the first section's only (each section may have its own)
            case 'header':
            case 'headerr':
            case 'headerl':
            case 'headerf':
            case 'footer':
            case 'footerr':
            case 'footerl':
            case 'footerf': {
                const kind = w.startsWith('header') ? 'header' : 'footer', which = w.slice(6);
                const key = which === 'f' ? (kind === 'header' ? 'firstHeader' : 'firstFooter') : which === 'l' ? (kind === 'header' ? 'evenHeader' : 'evenFooter') : kind;
                this.settleMaybe();
                if (this.note || this.ps.intbl || this.sec.hfs.has(key)) {
                    st.dest = 'skip';
                    return;
                }
                // (a table of the body's before it ends there: a table in the header is the header's)
                this.flushTable();
                this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, paras: [], hf: key, marks: this.marks, body: this.leaveBody(), heldMarks: { xe: this.xe, ta: this.ta }, ...(this.rowAheadInGroup() ? { rowAhead: true } : {}) });
                this.xe = [];
                this.ta = [];
                // (a header's table is set out by its own \\trowd, not by the body's)
                this.rowDefined = false;
                this.ps = {};
                this.soft = false;
                this.marks = [];
                st.dest = 'text';
                return;
            }
            case 'titlepg':
                this.sec.titlePg = n !== 0;
                return;
            case 'facingp':
                this.facing = n !== 0;
                return;
            case 'pgnstarts':
                this.sec.pgnStart = n ?? 1;
                return;
            // a later section's page numbers start again, or carry on from the section before's (the default)
            case 'pgnrestart':
                this.sec.restart = true;
                return;
            case 'pgncont':
                this.sec.restart = false;
                return;
            case 'pgndec':
            case 'pgnucrm':
            case 'pgnlcrm':
            case 'pgnucltr':
            case 'pgnlcltr':
                this.sec.pgnFormat = PGN_FORMATS[w];
                return;
            case 'headery':
                (this.laterSect ? this.sec.page : this.page).header = pageTwips(n, 720);
                return;
            case 'footery':
                (this.laterSect ? this.sec.page : this.page).footer = pageTwips(n, 720);
                return;
            // a section's own paper and margins (RTF 1.9.1, Section Formatting Properties); the first
            // section's are the document's page, a later one's its section break's
            case 'pgwsxn':
                this.sec.page.w = pageTwips(n, 12240);
                return;
            case 'pghsxn':
                this.sec.page.h = pageTwips(n, 15840);
                return;
            case 'marglsxn':
                this.sec.page.left = pageTwips(n, 1440);
                return;
            case 'margrsxn':
                this.sec.page.right = pageTwips(n, 1440);
                return;
            case 'margtsxn':
                this.sec.page.top = pageTwips(n, 1440);
                return;
            case 'margbsxn':
                this.sec.page.bottom = pageTwips(n, 1440);
                return;
            // tab stops (RTF 1.9.1, Tabs): the kind and the leader come before the stop's place
            case 'tqc':
                this.ps.tabKind = 'center';
                return;
            case 'tqr':
                this.ps.tabKind = 'right';
                return;
            case 'tqdec':
                this.ps.tabKind = 'decimal';
                return;
            case 'tldot':
            case 'tlmdot':
                this.ps.tabLeader = 'dot';
                return;
            case 'tlhyph':
                this.ps.tabLeader = 'hyphen';
                return;
            case 'tlul':
            case 'tlth':
                this.ps.tabLeader = 'underscore';
                return;
            case 'tx':
                if (st.dest === 'text' && n !== null && n >= 0 && n <= 31680 && (this.ps.tabs?.length ?? 0) < 64)
                    (this.ps.tabs ??= []).push({ pos: n / TWIP, kind: this.ps.tabKind ?? 'left', ...(this.ps.tabLeader ? { leader: this.ps.tabLeader } : {}) });
                this.ps.tabKind = undefined;
                this.ps.tabLeader = undefined;
                return;
            case 'tb':
                this.ps.tabKind = undefined;
                this.ps.tabLeader = undefined;
                return;
            case 'footnote': {
                // (one deep inside others: its text is theirs)
                if (this.notes.length >= MAX_NOTE_NESTING) {
                    this.warnings.add(DEEP_NOTES_NOTE);
                    st.dest = 'text';
                    st.flatNote = true;
                    return;
                }
                // the note's text, kept apart; its mark (\chftn) is already in the text
                this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, paras: [], body: this.leaveBody() });
                st.dest = 'text';
                return;
            }
            // an endnote, which RTF writes as a footnote marked \ftnalt
            case 'ftnalt':
                if (this.note && !st.flatNote)
                    this.note.end = true;
                return;
            case 'deff':
                this.defaultFont = n ?? 0;
                return;
            case 'ansicpg':
                this.cp = n ?? 1252;
                return;
            // the Macintosh character set (RTF 1.9.1, Character Sets: \\mac), Mac Roman for \'hh
            case 'mac':
                this.cp = 10000;
                return;
            case 'fcharset':
                if (st.dest === 'fonttbl' && n !== null && CHARSET_CP[n])
                    this.fontCp.set(this.fontNum, CHARSET_CP[n]);
                return;
            case 'f':
                if (st.dest === 'fonttbl') {
                    if (this.name.trim())
                        this.endFont();
                    else
                        this.name = '';
                    this.fontNum = n ?? 0;
                }
                else
                    st.font = n ?? 0;
                return;
            case 'red':
                if (st.dest === 'colortbl')
                    (this.rgb ??= [0, 0, 0])[0] = n ?? 0;
                return;
            case 'green':
                if (st.dest === 'colortbl')
                    (this.rgb ??= [0, 0, 0])[1] = n ?? 0;
                return;
            case 'blue':
                if (st.dest === 'colortbl')
                    (this.rgb ??= [0, 0, 0])[2] = n ?? 0;
                return;
            case 's':
                this.ps.style = n ?? 0;
                return;
            case 'outlinelevel':
                this.ps.outline = n ?? 0;
                return;
            case 'b':
                st.bold = on || undefined;
                return;
            case 'i':
                st.italic = on || undefined;
                return;
            case 'ul':
                st.underline = on || undefined;
                return;
            case 'uld':
            case 'uldb':
            case 'ulw':
            case 'ulth':
            case 'uldash':
                st.underline = true;
                return;
            case 'ulnone':
                st.underline = undefined;
                return;
            case 'strike':
            case 'striked':
                st.strike = on || undefined;
                return;
            case 'sub':
                st.sub = true;
                st.sup = undefined;
                return;
            case 'super':
                st.sup = true;
                st.sub = undefined;
                return;
            case 'nosupersub':
                st.sub = st.sup = undefined;
                return;
            case 'scaps':
                st.smallCaps = on || undefined;
                return;
            case 'caps':
                st.allCaps = on || undefined;
                return;
            case 'v':
                st.hidden = on || undefined;
                return;
            case 'revtbl':
                st.dest = 'revtbl';
                this.revName = '';
                return;
            case 'deleted':
                st.deleted = on || undefined;
                return;
            case 'revised':
                st.revised = on || undefined;
                return;
            case 'revauthdel':
                st.authDel = n ?? 0;
                return;
            case 'revauth':
                st.auth = n ?? 0;
                return;
            case 'revdttmdel':
                st.dttmDel = n ?? undefined;
                return;
            case 'revdttm':
                st.dttm = n ?? undefined;
                return;
            case 'fs':
                st.size = (n ?? 24) / 2;
                return;
            case 'cf':
                st.color = n ?? 0;
                return;
            case 'highlight':
            case 'cb':
            case 'chcbpat':
                st.highlight = n || undefined;
                return;
            case 'plain':
                Object.assign(st, { bold: undefined, italic: undefined, underline: undefined, strike: undefined, sub: undefined, sup: undefined, font: undefined, size: undefined, color: undefined, highlight: undefined, smallCaps: undefined, allCaps: undefined, hidden: undefined, deleted: undefined, revised: undefined, authDel: undefined, auth: undefined, dttmDel: undefined, dttm: undefined });
                return;
            case 'uc':
                st.uc = n ?? 1;
                return;
            case 'u': {
                const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0;
                this.chars(String.fromCharCode(code));
                this.skipFallback(st.uc);
                return;
            }
            case 'par':
                this.par();
                return;
            case 'line':
                this.par(true);
                return;
            case 'tab':
                this.chars('\t');
                return;
            // a page break after a table goes before the next paragraph, so the table is closed first
            // (in a note, a text box or a table cell it ends the paragraph but starts no page of the body: like \sect)
            case 'page':
                if (st.dest === 'text') {
                    if (this.deferBreak('page'))
                        return;
                    this.settleStray();
                    if (this.paraHasText())
                        this.par();
                    if (!this.ps.intbl) {
                        if (!this.note)
                            this.flushTable();
                        else
                            this.flushHfTable();
                    }
                    if (!this.note && !this.ps.intbl)
                        this.b.pendingBreak = true;
                }
                return;
            // a column break ends its paragraph (no column break is kept: the text after it is a paragraph of its own, not joined to the text before)
            // (not settled: the row it may be in can still follow, as the cells before a \\trowd do)
            case 'column':
                if (st.dest === 'text' && this.paraHasText())
                    this.par();
                return;
            // a section break ends its paragraph, and starts a new page unless the section says not (\sbknone)
            case 'sect':
                // (in a note or a table cell it ends the paragraph and starts no section, as \page starts no page there)
                // (a stray \\intbl with no cell is settled first: it is not a row's cell, so the break goes through; cells that ended may be a row's, whose \\trowd can follow)
                if (st.dest === 'text') {
                    if (this.deferBreak('sect'))
                        return;
                    this.settleStray();
                }
                if (st.dest === 'text' && (this.note || this.ps.intbl)) {
                    if (this.paraHasText())
                        this.par();
                    return;
                }
                if (st.dest === 'text' && !this.note && !this.ps.intbl) {
                    // (a file saved here ends an empty paragraph before a section break with \\sect alone, as it ends the others: that paragraph is kept; another program's \\sect after text only ends its paragraph)
                    if (this.b.hasText || (this.own && (this.pardBegun || (this.pardRowSeen && Object.keys(this.ps).some((k) => k !== 'intbl')))))
                        this.par();
                    // (a line break just before it ends nothing more: the section's first paragraph is not a continuation of the line)
                    else
                        this.soft = false;
                    this.flushTable();
                    // (the next paragraph starts the new section, on a new page unless it says otherwise)
                    this.laterSect = true;
                    // (its paper and margins as the section before's until \\sectd puts the document's back)
                    const was = this.sec.page;
                    this.sec = newSect(this.b.paraCount);
                    this.sec.page = { ...was };
                    this.later.push(this.sec);
                }
                return;
            // the section's properties back to their defaults (RTF 1.9.1, Section Formatting Properties): Different First Page, the first number and its format
            case 'sectd':
                this.sec.titlePg = false;
                this.sec.pgnStart = undefined;
                this.sec.pgnFormat = undefined;
                if (this.laterSect)
                    this.sec.page = {};
                return;
            // how a later section starts (RTF 1.9.1: \\sbknone on the same page, \\sbkeven and \\sbkodd on the next even or odd one)
            case 'sbknone':
                if (this.laterSect)
                    this.sec.kind = 'continuous';
                return;
            case 'sbkeven':
                if (this.laterSect)
                    this.sec.kind = 'evenPage';
                return;
            case 'sbkodd':
                if (this.laterSect)
                    this.sec.kind = 'oddPage';
                return;
            case 'sbkpage':
                if (this.laterSect)
                    this.sec.kind = 'nextPage';
                return;
            case 'pard':
                this.ps = { intbl: undefined };
                this.pardBegun = !this.pardAfterRow;
                this.pardRowSeen = this.pardAfterRow;
                return;
            case 'ql':
                this.ps.align = 'left';
                return;
            case 'qc':
                this.ps.align = 'center';
                return;
            case 'qr':
                this.ps.align = 'right';
                return;
            case 'qj':
                this.ps.align = 'justify';
                return;
            case 'sb':
                this.ps.spaceBefore = (n ?? 0) / TWIP;
                return;
            case 'sa':
                this.ps.spaceAfter = (n ?? 0) / TWIP;
                return;
            case 'li':
                this.ps.indent = (n ?? 0) / TWIP;
                return;
            case 'ri':
                this.ps.indentRight = (n ?? 0) / TWIP;
                return;
            case 'fi':
                this.ps.firstLine = (n ?? 0) / TWIP;
                return;
            case 'keepn':
                this.ps.keepNext = true;
                return;
            case 'pagebb':
                this.ps.pageBreak = true;
                return;
            case 'sl': {
                const v = n ?? 0;
                if (v === 0) {
                    this.ps.line = undefined;
                    this.ps.linePt = undefined;
                    this.ps.lineRule = undefined;
                    return;
                }
                // a multiple of single (with \slmult1), or points, exact when negative
                this.ps.linePt = linePoints(Math.abs(v) / TWIP);
                this.ps.lineRule = v < 0 ? 'exact' : 'atLeast';
                return;
            }
            case 'slmult':
                if (n === 1 && this.ps.linePt) {
                    this.ps.line = Math.round((this.ps.linePt * TWIP / 240) * 100) / 100;
                    this.ps.linePt = undefined;
                    this.ps.lineRule = undefined;
                }
                return;
            case 'pnlvlblt':
                this.ps.list = 'bullet';
                return;
            case 'pnlvlbody':
            case 'pndec':
                this.ps.list ??= 'number';
                return;
            // (a paragraph in a table: only when a row was set out (\\trowd, RTF 1.9.1 Tables); a stray \\intbl with no row defined anywhere is a plain paragraph)
            // (cells written before their row's \\trowd are still its cells, and a row after a table, with no \\trowd of its own, is one too: see settleMaybe)
            case 'intbl':
                if (this.rowDefined || (this.note && !this.note.hf && this.rowEver) || this.note?.rowAhead)
                    this.ps.intbl = true;
                else if (!this.note) {
                    this.ps.intbl = true;
                    this.maybe ??= { raw: [], cells: 0 };
                }
                return;
            case 'trowd':
                // (paragraphs read before it with no cell ended are not this row's)
                if (this.maybe && !this.maybe.cells && !this.note && this.cell.runs.length)
                    this.settleMaybe();
                this.maybe = null;
                this.rowDefined = true;
                if (!this.note)
                    this.rowEver = true;
                this.cellx = [];
                this.cellMerge = [];
                this.nextMerge = {};
                return;
            case 'cellx':
                this.cellx.push((n ?? 0) / TWIP);
                this.cellMerge.push(this.nextMerge);
                this.nextMerge = {};
                return;
            case 'clmgf':
                this.nextMerge.across = 'first';
                return;
            case 'clmrg':
                this.nextMerge.across = 'more';
                return;
            case 'clvmgf':
                this.nextMerge.down = 'first';
                return;
            case 'clvmrg':
                this.nextMerge.down = 'more';
                return;
            // (a table in a text box or a note stays as its text, a tab after each cell and a line after each row; one in a header or footer is its table)
            case 'cell':
                if (this.note && !this.hfCell()) {
                    this.warnings.add(NESTED_TABLE_NOTE);
                    this.note.runs.push({ ...this.look(), text: '\t' });
                    return;
                }
                this.endCell();
                return;
            case 'row':
                // (cells read with no row set out that no \\trowd, or earlier row, makes a row: their paragraphs, and no row)
                if (this.settleMaybe(true))
                    return;
                if (this.note && !(this.note.hf && (this.ps.intbl || this.row.length || this.cell.runs.length))) {
                    this.note.runs.push({ ...this.look(), text: '\n' });
                    this.note.breaks = (this.note.breaks ?? 0) + 1;
                    if (this.note.box || this.note.hf)
                        this.note.paras.push(this.paraStyle());
                    this.ps.intbl = undefined;
                    return;
                }
                this.endRow();
                return;
            case 'paperw':
                this.page.w = (n ?? 12240) / TWIP;
                return;
            case 'paperh':
                this.page.h = (n ?? 15840) / TWIP;
                return;
            case 'margl':
                this.page.left = pageTwips(n, 1440);
                return;
            case 'margr':
                this.page.right = pageTwips(n, 1440);
                return;
            case 'margt':
                this.page.top = pageTwips(n, 1440);
                return;
            case 'margb':
                this.page.bottom = pageTwips(n, 1440);
                return;
            // the default tab width in twips, 720 when not given (RTF 1.5 specification, Document
            // Formatting Properties: https://techshelps.github.io/MSDN/SPECS/newrtf/documentformattingproperties.htm)
            case 'deftab':
                this.defaultTab = n !== null && n > 0 && n <= 31680 && n !== 720 ? n / TWIP : undefined;
                return;
            case 'pngblip':
                if (this.pict)
                    this.pict.type = 'image/png';
                return;
            case 'jpegblip':
                if (this.pict)
                    this.pict.type = 'image/jpeg';
                return;
            // a device-independent bitmap (RTF 1.9.1, Pictures: \dibitmapN, a packed DIB) opens as the BMP file it is the body of
            case 'dibitmap':
                if (this.pict)
                    this.pict.type = 'dib';
                return;
            case 'emfblip':
            case 'wmetafile':
            case 'macpict':
            case 'wbitmap':
                if (this.pict)
                    this.pict.type = 'other';
                return;
            // (a size that is 0 or less is none, and a scale that is 0 or less is 100%: a damaged file can give any; a
            // size past 22 inches is 22 inches, the most [MS-DOC] 2.9.193 PICMID allows, and a scale past 1000% is 1000%)
            case 'picw':
                if (this.pict)
                    this.pict.w = n !== null && n > 0 ? Math.min(n, 31680) : undefined;
                return;
            case 'pich':
                if (this.pict)
                    this.pict.h = n !== null && n > 0 ? Math.min(n, 31680) : undefined;
                return;
            case 'picwgoal':
                if (this.pict)
                    this.pict.goalW = n !== null && n > 0 ? Math.min(n, 31680) / TWIP : undefined;
                return;
            case 'pichgoal':
                if (this.pict)
                    this.pict.goalH = n !== null && n > 0 ? Math.min(n, 31680) / TWIP : undefined;
                return;
            case 'picscalex':
                if (this.pict)
                    this.pict.scaleX = n !== null && n > 0 ? Math.min(n, 1000) / 100 : undefined;
                return;
            case 'picscaley':
                if (this.pict)
                    this.pict.scaleY = n !== null && n > 0 ? Math.min(n, 1000) / 100 : undefined;
                return;
            // cropping, in twips from each side of the picture's own size (RTF 1.9.1, Pictures: \piccroplN and the rest, "a
            // positive value crops toward the center of the picture; a negative value crops away from the center, adding a
            // space border around picture": a border, which pictures here can't have, is read as no cropping)
            case 'piccropl':
                if (this.pict)
                    this.pict.cropL = Math.max(0, (n ?? 0) / TWIP);
                return;
            case 'piccropr':
                if (this.pict)
                    this.pict.cropR = Math.max(0, (n ?? 0) / TWIP);
                return;
            case 'piccropt':
                if (this.pict)
                    this.pict.cropT = Math.max(0, (n ?? 0) / TWIP);
                return;
            case 'piccropb':
                if (this.pict)
                    this.pict.cropB = Math.max(0, (n ?? 0) / TWIP);
                return;
            // binary picture data (RTF 1.9.1, Pictures: \binN, then N bytes), as the hex digits it stands for
            case 'bin':
                if (st.dest === 'pict' && this.pict)
                    this.readBin(n);
                else
                    this.skipBin(n);
                return;
            default:
                if (SKIP.has(w)) {
                    st.dest = 'skip';
                    return;
                }
                if (SYMBOLS[w] !== undefined)
                    this.chars(SYMBOLS[w]);
        }
    }
    /**
     * \binN in a picture: its N bytes (each a character of the source), copied as they are. The
     * count is checked against where the data ends (the group's closing brace): a count that is too
     * large would swallow the rest of the file, so then the data is taken up to the first brace.
     */
    readBin(n) {
        const s = this.src;
        let len = Math.min(s.length - this.i, Math.max(0, n ?? 0));
        if (len > 0) {
            let k = this.i + (n ?? 0);
            while (k < s.length && (s[k] === '\r' || s[k] === '\n' || s[k] === ' '))
                k++;
            // (the data ends at a brace or a control word: past the end of the file, or in the middle of other text, the count is wrong)
            if (k > s.length || (k < s.length && s[k] !== '}' && s[k] !== '\\' && s[k] !== '{')) {
                const close = s.indexOf('}', this.i);
                if (close >= 0)
                    len = close - this.i;
            }
        }
        const bytes = new Uint8Array(len);
        for (let k = 0; k < len; k++)
            bytes[k] = s.charCodeAt(this.i + k) & 0xff;
        if (this.pict) {
            if (this.pict.hex) {
                this.pict.bins.push(hexBytes(this.pict.hex));
                this.pict.hex = '';
            }
            this.pict.bins.push(bytes);
        }
        this.i += len;
    }
    /** Skip \binN's N bytes; a count below 1 (damaged) skips nothing, and never past the end. */
    skipBin(n) {
        this.i = Math.min(this.src.length, this.i + Math.max(0, n ?? 0));
    }
    /** Skip the characters after a \uN that stand in for it in programs without Unicode. */
    skipFallback(n) {
        const s = this.src;
        while (n > 0 && this.i < s.length) {
            const c = s[this.i];
            if (c === '{' || c === '}')
                return;
            if (c === '\\') {
                if (s[this.i + 1] === '\'') {
                    this.i += 4;
                    n--;
                    continue;
                }
                // another control word counts as one character
                const m = /^\\[a-zA-Z]+-?\d* ?/.exec(s.slice(this.i, this.i + 32));
                this.i += m ? m[0].length : 2;
                n--;
                continue;
            }
            if (c !== '\r' && c !== '\n')
                n--;
            this.i++;
        }
    }
    /** A word of the list table (RTF 1.9.1, List Table: \list, \listlevel, \listoverride...). */
    listWord(w, n) {
        const last = this.curLevels[this.curLevels.length - 1];
        switch (w) {
            case 'list':
                this.listMode = 'list';
                this.curLevels = [];
                return;
            case 'listoverride':
                this.listMode = 'over';
                this.curOver = { id: -1, starts: new Map() };
                this.overLevel = -1;
                return;
            case 'listid':
                if (this.listMode === 'list')
                    this.lists.set(n ?? 0, this.curLevels);
                else if (this.curOver)
                    this.curOver.id = n ?? -1;
                return;
            case 'ls':
                if (this.listMode === 'over' && this.curOver)
                    this.overrides.set(n ?? 0, this.curOver);
                return;
            // a list override's levels (\lfolevel, one for each level from the top): one that starts again (\listoverridestartat) at its own number
            case 'lfolevel':
                if (this.listMode === 'over')
                    this.overLevel++;
                return;
            case 'listoverridestartat': return;
            case 'listlevel':
                if (this.listMode === 'list')
                    this.curLevels.push({ nfc: 0, start: 1, text: '' });
                return;
            case 'levelnfc':
            case 'levelnfcn':
                if (this.listMode === 'list' && last)
                    last.nfc = n ?? 0;
                return;
            case 'levelstartat':
                if (this.listMode === 'list' && last)
                    last.start = n ?? 1;
                else if (this.listMode === 'over' && this.curOver && this.overLevel >= 0)
                    this.curOver.starts.set(this.overLevel, n ?? 1);
                return;
            case 'leveltext':
                this.st.dest = 'leveltxt';
                this.levelText = '';
                return;
            case 'levelnumbers':
                this.st.dest = 'skip';
                return;
            case 'bin':
                this.skipBin(n);
                return;
            case 'uc':
                this.st.uc = n ?? 1;
                return;
            case 'u':
                this.skipFallback(this.st.uc);
                return;
        }
    }
    /** A level's text (\leveltext: its length, then its characters, a number's place one of \'00 to \'08), as "%1." */
    endLevelText() {
        const lv = this.curLevels[this.curLevels.length - 1];
        if (!lv || this.listMode !== 'list')
            return;
        let rest = this.levelText.slice(1);
        if (rest.endsWith(';'))
            rest = rest.slice(0, -1);
        let text = '';
        for (const ch of rest)
            text += ch.charCodeAt(0) < 9 ? `%${ch.charCodeAt(0) + 1}` : ch;
        lv.text = text;
    }
    /** The level a paragraph's \lsN and \ilvlN name, with the list's levels. */
    listLevelOf(ls, ilvl) {
        const over = this.overrides.get(ls);
        const levels = over ? this.lists.get(over.id) : undefined;
        const at = Math.min(ilvl, (levels?.length ?? 1) - 1);
        const level = levels?.[at];
        return over && levels && level ? { nfc: level.nfc, level, levels, listId: over.id, start: over.starts.get(at) ?? level.start, restart: over.starts.size > 0 } : null;
    }
    /** The numbering scheme of ours (the library's, or a list's own) with a list's formats and texts, or none for the usual 1. a. i. */
    schemeOf(levels) {
        if (this.schemeCache.has(levels))
            return this.schemeCache.get(levels);
        const mine = LIST_SCHEMES[0].levels.map((d, i) => {
            const l = levels[i];
            return l && NFC_FORMAT[l.nfc] ? { fmt: NFC_FORMAT[l.nfc], text: l.text || d.text } : d;
        });
        const known = LIST_SCHEMES.find((sc) => sc.levels.every((d, i) => d.fmt === mine[i].fmt && d.text === mine[i].text));
        const id = known ? known.id || undefined : ownSchemeId(mine) ?? undefined;
        this.schemeCache.set(levels, id);
        return id;
    }
    /** A word inside a shape's group (RTF 1.9.1, Drawing Object Properties: \shpleft, \shpwr...): its place and its text. */
    shapeWord(w, n) {
        const sh = this.shape;
        if (!sh)
            return;
        switch (w) {
            case 'shpleft':
                sh.l = n ?? 0;
                return;
            case 'shptop':
                sh.t = n ?? 0;
                return;
            case 'shpright':
                sh.r = n ?? 0;
                return;
            case 'shpbottom':
                sh.b = n ?? 0;
                return;
            case 'shpbxpage':
                sh.xFrom = 'page';
                return;
            case 'shpbxmargin':
            case 'shpbxcolumn':
                sh.xFrom = 'margin';
                return;
            case 'shpbypage':
                sh.yFrom = 'page';
                return;
            case 'shpbymargin':
                sh.yFrom = 'margin';
                return;
            case 'shpbypara':
                sh.yFrom = 'para';
                return;
            case 'shpwr':
                sh.wr = n ?? 2;
                return;
            case 'shpfblwtxt':
                sh.behind = n === 1;
                return;
            case 'sp':
                this.st.dest = 'sp';
                this.spName = '';
                this.spValue = '';
                return;
            // its result, written with \* or without (RTF 1.9.1, Drawing Objects: {\shprslt ...}), as groupOpened reads it
            case 'shprslt':
                this.st.dest = sh.hadText ? 'skip' : 'text';
                return;
            case 'shptxt':
                sh.hadText = true;
                if (this.notes.length >= MAX_NOTE_NESTING) {
                    this.warnings.add(DEEP_NOTES_NOTE);
                    this.st.dest = 'text';
                    return;
                }
                this.notes.push({ runs: [], depth: this.stack.length, end: false, ps: clonePs(this.ps), soft: this.soft, box: true, paras: [], body: this.leaveBody() });
                // (the box's own paragraphs: nothing carried in from the one the shape is in)
                this.ps = {};
                this.soft = false;
                this.st.dest = 'text';
                return;
            case 'bin':
                this.skipBin(n);
                return;
            case 'uc':
                this.st.uc = n ?? 1;
                return;
            case 'u':
                this.skipFallback(this.st.uc);
                return;
        }
    }
    /** The shape property just read: a picture's cropping (cropFromLeft..., in 65536ths of its size; a negative one, a border, is read as none). */
    endShapeProperty() {
        const name = this.spName.trim(), v = Number(this.spValue.trim());
        const sh = this.shape;
        if (!sh || !CROP_PROPS.has(name) || !Number.isFinite(v))
            return;
        const side = { cropFromLeft: 'l', cropFromTop: 't', cropFromRight: 'r', cropFromBottom: 'b' }[name];
        (sh.crop ??= {})[side] = Math.max(0, v / 65536);
    }
    endPicture() {
        const p = this.pict;
        this.pict = null;
        if (!p)
            return;
        const older = 'Pictures in RTF\'s older picture formats (metafiles, bitmaps) were left out.';
        if (p.type !== 'image/png' && p.type !== 'image/jpeg' && p.type !== 'dib') {
            this.warnings.add(older);
            return;
        }
        const tail = p.hex ? hexBytes(p.hex) : null;
        const parts = tail ? [...p.bins, tail] : p.bins;
        let bytes = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
        let at = 0;
        for (const part of parts) {
            bytes.set(part, at);
            at += part.length;
        }
        if (!bytes.length)
            return;
        let type = p.type;
        if (type === 'dib') {
            const bmp = bmpOfDib(bytes);
            if (!bmp) {
                this.warnings.add(older);
                return;
            }
            ({ bytes, type } = bmp);
        }
        const src = dataUrl(bytes, type);
        // its own size (\picwgoal, \pichgoal: the size before cropping or scaling, as [MS-DOC] 2.9.193 PICMID's dxaGoal, which
        // they are written from), less what is cropped off each side, then scaled (\picscalex, \picscaley): what the page shows
        const fullW = p.goalW ?? (p.w ?? 100) * 0.75, fullH = p.goalH ?? (p.h ?? 100) * 0.75;
        // (a floating picture's cropping may be its shape's instead, cropFromLeft...: read when the picture has none of its own)
        const own = p.cropL || p.cropT || p.cropR || p.cropB, sc = this.shape?.crop;
        const crop = !own && sc ? { l: sc.l ?? 0, t: sc.t ?? 0, r: sc.r ?? 0, b: sc.b ?? 0 }
            : fullW > 0 && fullH > 0 ? { l: (p.cropL ?? 0) / fullW, t: (p.cropT ?? 0) / fullH, r: (p.cropR ?? 0) / fullW, b: (p.cropB ?? 0) / fullH } : NO_CROP;
        // (a crop that leaves next to nothing, as only a damaged file has, is read as none, as docx-read.ts does)
        const cut = cuts(crop) && cropKeeps(crop.l, crop.r) && cropKeeps(crop.t, crop.b);
        const w = fullW * (cut ? 1 - crop.l - crop.r : 1) * (p.scaleX ?? 1), h = fullH * (cut ? 1 - crop.t - crop.b : 1) * (p.scaleY ?? 1);
        const r4 = (v) => Math.round(v * 10000) / 10000;
        const o = { kind: 'picture', src, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, ...(p.w && p.h ? { px: { w: p.w, h: p.h } } : {}), ...(cut ? { crop: { l: r4(crop.l), t: r4(crop.t), r: r4(crop.r), b: r4(crop.b) } } : {}) };
        this.place(o, this.outerLook());
    }
    /** An object in the text where it is read: in the note or text box being read, else the table cell, else the body. */
    place(o, look) {
        const outer = this.hfCell() ? null : this.note;
        if (outer) {
            this.flushHfTable();
            outer.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' });
            return;
        }
        if (this.ps.intbl) {
            this.cell.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' });
            return;
        }
        this.flushTable();
        this.b.object(o, look);
    }
    /** A text box (the text of a shape, \shptxt) at its place in the text. */
    endBox() {
        const n = this.notes.pop();
        this.returnBody(n);
        let runs = rt.normalizeRuns(n.runs);
        let text = rt.plainText(runs);
        const paras = [...n.paras];
        // (text after the last \par is a paragraph too)
        if (text.endsWith('\n'))
            runs = rt.sliceRuns(runs, 0, text.length - 1);
        else
            paras.push(this.paraStyle());
        text = rt.plainText(runs);
        this.ps = n.ps;
        this.soft = n.soft;
        const sh = this.shape;
        const count = paraCount(text);
        // (a box's paragraphs are left aligned unless they say more)
        const clean = withListed(fitParas(paras, count), n.listed).map((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && v !== false && !(k === 'align' && v === 'left'))));
        const float = {
            wrap: !sh || sh.wr === 2 || sh.wr === 4 || sh.wr === 5 ? 'square' : sh.wr === 1 ? 'topBottom' : sh.behind ? 'behind' : 'front',
            x: sh ? boxLen(sh.l / TWIP, -BOX_MAX, 0) : 0, y: sh ? boxLen(sh.t / TWIP, -BOX_MAX, 0) : 0,
            ...(sh?.xFrom === 'page' ? { xFrom: 'page' } : {}),
            ...(sh?.yFrom === 'page' || sh?.yFrom === 'margin' ? { yFrom: sh.yFrom } : {}),
        };
        const o = { kind: 'textbox', runs: runs.length ? runs : [{ ...this.look(), text: '' }], w: sh && sh.r > sh.l ? boxLen(Math.round((sh.r - sh.l) / TWIP * 100) / 100, 1, 144) : 144, ...(sh && sh.b > sh.t ? { h: boxLen(Math.round((sh.b - sh.t) / TWIP * 100) / 100, 1, 72) } : {}), float, ...(clean.some((p) => Object.keys(p).length) ? { paras: clean } : {}) };
        this.place(o, this.outerLook());
    }
    /** A page number or number-of-pages field in the header or footer being read. */
    pageField(code) {
        const id = this.b.reserve({ kind: 'field', code });
        if (this.hfCell())
            this.cell.runs.push({ ...this.look(), obj: id, text: '￼' });
        else {
            this.flushHfTable();
            this.note?.runs.push({ ...this.look(), obj: id, text: '￼' });
        }
        if (code === 'page')
            this.pageFields.add(id);
    }
    /** A header or footer read: its paragraphs, kept for the document's (the first of each kind). */
    endHf() {
        // (a header or footer that ends inside a table's row or cell, with no \\cell or \\row, keeps that cell as the last row of its table)
        if (this.cellHasContent() || this.row.length) {
            if (!this.cellHasContent())
                this.cell = { runs: [], paras: [] };
            this.endRow();
        }
        this.flushHfTable();
        // (a cell of only a paragraph break is not carried into the body's next table, and the header's rows are not the body's)
        this.cell = { runs: [], paras: [] };
        this.ps.intbl = undefined;
        const n = this.notes.pop();
        this.returnBody(n);
        if (n.heldMarks) {
            this.xe = n.heldMarks.xe;
            this.ta = n.heldMarks.ta;
        }
        let runs = rt.normalizeRuns(n.runs);
        const text = rt.plainText(runs);
        const paras = [...n.paras];
        // (text after the last \par is a paragraph too)
        if (text.endsWith('\n'))
            runs = rt.sliceRuns(runs, 0, text.length - 1);
        else
            paras.push(this.paraStyle());
        this.ps = n.ps;
        this.soft = n.soft;
        this.marks = n.marks ?? [];
        const clean = fitParas(paras, paraCount(rt.plainText(runs))).map((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && v !== false && k !== 'soft')));
        if (!this.sec.hfs.has(n.hf))
            this.sec.hfs.set(n.hf, { runs: runs.length ? runs : [{ ...this.look(), text: '' }], ...(clean.some((p) => Object.keys(p).length) ? { paras: clean } : {}) });
    }
    /**
     * A header or footer as plain text (left, centre and right, and where its page number is), as
     * docx-read reads Word's: one line of unformatted text in Normal's font, at Normal's size or
     * 10 pt (as saved here), its parts at the paragraph's alignment and after each tab, at most one
     * page number, at the end of its part after its prefix ("S" for S1), and no blank paragraph
     * above it (or below it, in a footer). Null when it is more, and is kept as its paragraphs.
     */
    plainHf(b, footer) {
        // how the three places' text is shown, as docx-read has Word's: in Normal's font, at 10 pt at most (as saved here) or at Normal's size
        const normalFont = this.fonts.get(this.normalFont ?? this.defaultFont) || 'Times New Roman', normalSize = this.normalSize ?? 12;
        const zoneSize = Math.min(10, normalSize);
        const texts = ['', '', ''];
        let page = null;
        // (as docx-read: one line of text; a blank paragraph above it moves it down, and in a footer one below lifts it up, so those stay as they are)
        let lines = 0, blankAbove = 0, blankBelow = 0, texted = false;
        const runsOf = splitParagraphs(b.runs);
        for (let p = 0; p < runsOf.length; p++) {
            const ps = b.paras?.[p] ?? {};
            for (const [k, v] of Object.entries(ps)) {
                if (k === 'align' || k === 'style')
                    continue;
                if (k === 'tabs' && v.every((tb) => (tb.kind === 'center' || tb.kind === 'right') && !tb.leader))
                    continue;
                if ((k === 'spaceBefore' || k === 'spaceAfter' || k === 'indent' || k === 'firstLine' || k === 'indentRight') && v === 0)
                    continue;
                if (k === 'line' && v === 1)
                    continue;
                return null;
            }
            let zone = ps.align === 'center' ? 1 : ps.align === 'right' ? 2 : 0;
            const own = ['', '', ''];
            let field = false;
            for (const r of runsOf[p]) {
                // (a tracked insertion or deletion keeps its paragraphs, so Accept and Reject still see it)
                if (r.rev || r.bold || r.italic || r.underline || r.strike || r.sub || r.sup || r.smallCaps || r.allCaps || r.highlight || r.link || (r.color && r.color !== '#000000'))
                    return null;
                if (r.obj !== undefined) {
                    if (!this.pageFields.has(r.obj) || page)
                        return null;
                    field = true;
                    const m = /(\S*)$/.exec(own[zone]);
                    page = { zone, prefix: m ? m[1] : '' };
                    own[zone] = own[zone].slice(0, own[zone].length - page.prefix.length);
                    continue;
                }
                // (text in another font or size than the three places show)
                const size = r.size ?? 12;
                if (r.text.trim() && ((r.font ?? normalFont) !== normalFont || (Math.abs(size - zoneSize) > 0.25 && Math.abs(size - normalSize) > 0.25)))
                    return null;
                for (const ch of r.text) {
                    if (ch === '\t') {
                        zone++;
                        if (zone > 2)
                            return null;
                        continue;
                    }
                    // (text after the page number in its part)
                    if (page?.zone === zone && ch.trim())
                        return null;
                    own[zone] += ch;
                }
            }
            if (own.some((x) => x.trim())) {
                lines++;
                texted = true;
                blankBelow = 0;
            }
            else if (!field) {
                if (texted)
                    blankBelow++;
                else
                    blankAbove++;
            }
            else {
                texted = true;
                blankBelow = 0;
            }
            own.forEach((x, i) => { if (x.trim())
                texts[i] = x; });
        }
        if (lines > 1 || (texted && blankAbove > 0) || (texted && blankBelow > 0 && footer))
            return null;
        return { zones: texts.map((x) => x.trim()), page };
    }
    /**
     * The document's header and footer from those read, as docx-read makes Word's: plain ones as
     * their parts and the page number's place, others as their paragraphs; the first page's when
     * the section has Different First Page (\titlepg), even pages' when the document has Different
     * Odd & Even Pages (\facingp). A file with none has no page numbers either (as docx-read reads
     * Word's): not this program's own, which would show on each page and be written in the file's next save.
     */
    headerFooter(sec) {
        const got = sec.hfs;
        const hf = defaultHeaderFooter();
        hf.numbers = 'none';
        // (0 too: the first page number can be 0, as Format Page Numbers allows)
        if (sec.pgnStart !== undefined && sec.pgnStart >= 0 && sec.pgnStart < 1e6)
            hf.start = Math.round(sec.pgnStart);
        const bodies = {};
        const first = { header: ['', '', ''], footer: ['', '', ''] }, even = { header: ['', '', ''], footer: ['', '', ''] };
        let firstUsed = false, evenUsed = false, numberedFirst = false;
        /** First page headers and footers the same as the other pages' but for the number, and the kinds with something else in it. */
        const unnumbered = [], ownFirst = new Set();
        const places = ['left', 'center', 'right'];
        for (const kind of ['header', 'footer']) {
            const Kind = kind === 'header' ? 'Header' : 'Footer';
            // (an even pages' one alone, without Different Odd & Even Pages, is every page's)
            const b = got.get(kind) ?? (this.facing ? undefined : got.get(`even${Kind}`));
            let page = null;
            if (b) {
                const p = this.plainHf(b, kind === 'footer');
                // (one page number shows in a plain header or footer: a second one keeps its paragraphs)
                if (p && !(p.page && hf.numbers !== 'none')) {
                    hf[kind] = p.zones;
                    if (p.page) {
                        hf.numbers = `${kind}-${places[p.page.zone]}`;
                        hf.prefix = p.page.prefix;
                        page = p.page;
                    }
                }
                else
                    bodies[kind] = b;
            }
            const fb = got.get(`first${Kind}`);
            // (Different First Page without the first page's own header or footer, or with a blank one,
            // where the other pages have one: a blank one there, as Word shows it)
            if (sec.titlePg && b && !bodyEmpty(b))
                firstUsed = true;
            // (kept without Different First Page too, as docx-read does: a section linked to this one may show it)
            if (fb) {
                const p = this.plainHf(fb, kind === 'footer');
                const b0 = bodies[kind];
                if (sec.titlePg && b0 && onlyWithoutNumber(fb, b0, this.b.objects))
                    unnumbered.push([`first${Kind}`, fb]);
                else if (p && (!p.page || (page && p.page.zone === page.zone && p.page.prefix === page.prefix))) {
                    first[kind] = p.zones;
                    if (p.page)
                        numberedFirst = true;
                    if (p.zones.some((z) => z)) {
                        firstUsed = true;
                        ownFirst.add(kind);
                    }
                }
                else if (!bodyEmpty(fb)) {
                    ownFirst.add(kind);
                    bodies[`first${Kind}`] = fb;
                    firstUsed = true;
                }
            }
            const eb = this.facing ? got.get(`even${Kind}`) : undefined;
            if (eb) {
                evenUsed = true;
                const p = this.plainHf(eb, kind === 'footer');
                // (plain, with the page number, if any, on the other side from odd pages')
                const mirrored = !!p && ((!p.page && !page) || (!!p.page && !!page && p.page.zone === 2 - page.zone && p.page.prefix === page.prefix));
                if (p && mirrored)
                    even[kind] = p.zones;
                else
                    bodies[`even${Kind}`] = eb;
            }
        }
        if (sec.titlePg && hf.numbers !== 'none' && !numberedFirst)
            hf.onFirst = false;
        // a first page of its own, unless it is the others' without the number
        // (only where the other pages have a number to leave off: with none, it is a first page of its own, as docx-read reads it)
        const others = (kind, key) => unnumbered.some(([k]) => k === key) || (!bodies[key] && !bodies[kind] && first[kind].join('\u0000') === hf[kind].join('\u0000'));
        const sameAsOthers = hf.numbers !== 'none' && others('header', 'firstHeader') && others('footer', 'firstFooter');
        if (sec.titlePg && firstUsed && !sameAsOthers) {
            hf.firstPage = true;
            hf.first = first;
            hf.onFirst = numberedFirst;
            for (const [key, b] of unnumbered)
                bodies[key] = b;
        }
        else if (!sec.titlePg && ownFirst.size)
            hf.first = first;
        if (evenUsed) {
            hf.oddEven = true;
            hf.even = even;
        }
        if (Object.keys(bodies).length)
            hf.bodies = bodies;
        return hf;
    }
    endNote() {
        if (this.note.hf) {
            this.endHf();
            return;
        }
        if (this.note.box) {
            this.endBox();
            return;
        }
        const n = this.notes.pop();
        this.returnBody(n);
        // the text's paragraph goes on as it was before the note
        this.ps = n.ps;
        this.soft = n.soft;
        // the note's own mark at its start is shown by the note, not typed in it
        let runs = rt.normalizeRuns(n.runs);
        let text = rt.plainText(runs);
        const lead = /^\s*/.exec(text)?.[0].length ?? 0;
        const cutLead = text.slice(0, lead);
        runs = rt.sliceRuns(runs, lead, text.length);
        text = rt.plainText(runs);
        if (text.endsWith('\n'))
            runs = rt.sliceRuns(runs, 0, text.length - 1);
        // (each paragraph after the first is after the break before it: the last breaks read, as those at the start and end are cut)
        const count = paraCount(rt.plainText(runs));
        const after = count > 1 ? n.paras.slice(0, n.paras.length - (text.length === rt.plainText(runs).length ? 0 : 1)).slice(-(count - 1)) : [];
        const o = { kind: 'note', runs: runs.length ? runs : [{ ...this.look(), text: '' }], paras: withListed(fitParas([{}, ...after], count), n.listed, paraCount(cutLead) - 1), ...(n.end ? { end: true } : {}) };
        this.place(o, { ...this.outerLook(), sup: undefined });
    }
    endCell() {
        const last = this.cellParaStyle();
        if (this.maybe) {
            this.maybe.raw.push({ ...this.cell, tail: last });
            this.maybe.cells++;
        }
        this.row.push(finishCell(this.cell, last));
        this.cell = { runs: [], paras: [] };
        this.soft = false;
    }
    endRow() {
        if (this.cell.runs.length)
            this.endCell();
        const xs = this.cellx.length ? this.cellx : this.row.map((_, i) => (i + 1) * 100);
        const cols = xs.map((x, i) => Math.max(12, x - (i ? xs[i - 1] : 0)));
        if (cols.length > this.tableCols.length)
            this.tableCols = cols;
        this.rows.push(this.row);
        this.rowMerges.push(this.cellMerge);
        this.row = [];
        // (the row is over in the groups round this one too: a \\row in a group of its own, {\\row}, ends it there)
        this.ps.intbl = undefined;
        this.pardBegun = false;
        this.pardAfterRow = true;
        this.pardRowSeen = false;
        // (only those saved in a cell: each row's end costs no more however deep the groups are)
        this.clearSavedIntbl();
    }
    /** No paragraph state saved in a group (to come back at its end) is in a table cell any more. */
    clearSavedIntbl() {
        for (const k of this.intblAt) {
            const p = this.psStack[k];
            if (p)
                p.intbl = undefined;
        }
        this.intblAt.length = 0;
    }
    /** Where the last look ahead for a \\trowd ended with none found (so a header that begins inside that stretch has none either). */
    noRowIn = null;
    /** What the look aheads may still go through in all. */
    lookWork;
    /**
     * Whether a \\trowd comes before the group being read ends (a header's cells may be written before the row they are
     * in). \\binN data and nested destinations (a text box's table, \\*) are not looked into, as the reader itself skips
     * them, and a stretch already looked over with none found is not looked over again.
     */
    rowAheadInGroup() {
        const s = this.src;
        const at = this.noRowIn;
        if (at && this.i >= at.from && this.i < at.to)
            return false;
        const r = rowAheadIn(s, this.i, this.lookWork);
        if (r.found)
            return true;
        this.noRowIn = { from: this.i, to: Math.min(s.length, r.end) + 1 };
        return false;
    }
    /** In a header's or footer's table cell (\\intbl in \\header...): its text is the cell's. */
    hfCell() {
        return !!this.note?.hf && !!this.ps.intbl;
    }
    /** A table read in a header or footer, ended: a paragraph of the header's of its own, as in the body. */
    flushHfTable(keepRow = false) {
        const n = this.note;
        if (!n?.hf)
            return;
        // (a row whose last cell has ended with no \\row is over where content begins; an empty paragraph between its cells leaves it open)
        if (this.row.length && !this.ps.intbl && !keepRow)
            this.endRow();
        if (!this.rows.length)
            return;
        const table = this.takeTable();
        n.runs.push({ obj: this.b.reserve({ kind: 'table', table }), text: '￼' }, { text: '\n' });
        n.paras.push({});
    }
    flushTable() {
        this.settleMaybe();
        // (a row whose last cell has ended with no \\row is over where something else begins)
        if (this.row.length)
            this.endRow();
        if (!this.rows.length) {
            this.putHeld();
            return;
        }
        this.b.table({ kind: 'table', table: this.takeTable() });
        this.putHeld();
        // (the table is over: a \\intbl after it is a cell only when a \\cell and a \\row follow: see settleMaybe)
        this.rowDefined = false;
    }
    /** The empty paragraphs that stood between a row's cells, after the table they were in. */
    putHeld() {
        const held = this.held;
        this.held = [];
        for (const p of held)
            this.b.endPara(p);
        // (a line break read among them does not make the paragraph after the table a line of one before it)
        if (held.length)
            this.soft = false;
    }
    /** The table read so far, ended. */
    takeTable() {
        // (a table ends a list, as a paragraph that isn't an item does)
        this.counter.step({});
        // (no wider than Word's 63 columns: every row is filled out to the widest, so one damaged row can't
        // make every row huge; a table saved here as wide as its columns, each set out in the file)
        const most = tableColumnLimit(this.own, this.tableCols.length);
        const widest = Math.max(maxOf(this.rows.map((r) => r.length)), this.tableCols.length);
        if (widest > most)
            this.warnings.add(wideTableNote(most));
        const n = Math.min(most, widest);
        const cols = Array.from({ length: n }, (_, i) => this.tableCols[i] ?? 72);
        // (a wide table: no more than a million cells, every row filled out to the width)
        if (n > WORD_MAX_COLS && this.rows.length > rowsWithin(n)) {
            this.rows.length = rowsWithin(n);
            this.warnings.add(LONG_TABLE_NOTE);
        }
        const rows = this.rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? { runs: [{ text: '' }] }));
        mergeCells(rows, this.rowMerges);
        const table = { cols, rows, head: 0, lines: 'grid' };
        this.rows = [];
        this.rowMerges = [];
        this.tableCols = [];
        return table;
    }
}
/**
 * Merged cells as RTF marks them (RTF 1.9.1: \\clmgf starts cells merged across and \\clmrg goes on
 * with it; \\clvmgf starts cells merged down and \\clvmrg goes on with it), as spans on the first cell.
 */
function mergeCells(rows, merges) {
    rows.forEach((row, r) => {
        const m = merges[r] ?? [];
        for (let c = 0; c < row.length; c++) {
            if (m[c]?.across === 'first') {
                let k = 1;
                while (c + k < row.length && m[c + k]?.across === 'more')
                    k++;
                if (k > 1)
                    row[c] = { ...row[c], span: k };
            }
            if (m[c]?.down === 'first') {
                let k = 1;
                while (r + k < rows.length && merges[r + k]?.[c]?.down === 'more')
                    k++;
                if (k > 1)
                    row[c] = { ...row[c], rowSpan: k };
            }
        }
    });
}
/** The value of each hex digit's character code (-1 for what isn't one). */
const HEX_VALUE = (() => {
    const v = new Int8Array(128).fill(-1);
    for (let i = 0; i < 16; i++) {
        v['0123456789abcdef'.charCodeAt(i)] = i;
        v['0123456789ABCDEF'.charCodeAt(i)] = i;
    }
    return v;
})();
/** Hex digits (only digits: the reader keeps no others) as bytes, in one pass. */
export function hexBytes(hex) {
    const out = new Uint8Array(hex.length >> 1);
    for (let k = 0, j = 0; k < out.length; k++, j += 2)
        out[k] = (HEX_VALUE[hex.charCodeAt(j)] << 4) | HEX_VALUE[hex.charCodeAt(j + 1)];
    return out;
}
/** Each byte's two hex digits. */
const HEX2 = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
function finishCell(c, last) {
    let runs = rt.normalizeRuns(c.runs);
    const text = rt.plainText(runs);
    if (text.endsWith('\n'))
        runs = rt.sliceRuns(runs, 0, text.length - 1);
    const count = paraCount(rt.plainText(runs));
    // (a cell ending in \par before \cell, as pandoc writes it: that \par's paragraph is the last one, its marks, index entries and citations kept)
    const ended = text.endsWith('\n') ? c.paras[count - 1] : undefined;
    const tail = { ...last };
    for (const k of ['marks', 'xe', 'ta']) {
        const got = [...(ended?.[k] ?? []), ...(last[k] ?? [])];
        if (got.length)
            tail[k] = got;
    }
    const paras = [...c.paras.slice(0, count - 1), tail].map(({ style: _s, ...p }) => p);
    return { runs: runs.length ? runs : [{ text: '' }], ...(paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras } : {}) };
}
// ---------------------------------------------------------------- writing
export const EFFECTS_PICTURE_NOTE = 'Some pictures with a shape or background cut away were left out: save as .docx to keep them.';
/** Said when a picture's color changes couldn't be worked in (it goes in as it was). */
export const EFFECTS_LOST_NOTE = 'Some pictures were saved without their Picture Format changes.';
/**
 * A Document picture's data as it is shown: with its Picture Format effects worked in (as PNG),
 * so a part cut away by Crop to Shape or Remove Background isn't in the file. Null (and said) when
 * such a cut can't be made; a picture whose effects only change its colors goes in as it is then.
 */
export async function shownSrc(o, deps) {
    if (!tidyFx(o.fx))
        return { src: o.src, worked: false };
    // a shape the library can't cut would come back whole, cut-away part and all: left out like an unmade picture
    const shape = tidyFx(o.fx)?.shape;
    if (shape && !knownShape(shape)) {
        deps.warn?.(EFFECTS_PICTURE_NOTE);
        return null;
    }
    let png = null;
    // (the crop too: a shape is cut to the part of the picture shown, as on the page; the crop itself is made afterwards)
    try {
        png = deps.effectsPicture ? await deps.effectsPicture({ src: o.src, fx: o.fx, crop: o.crop, px: o.px }) : null;
    }
    catch {
        png = null;
    }
    if (png)
        return { src: dataUrl(png, 'image/png'), worked: true };
    if (hidesPart(o.fx)) {
        deps.warn?.(EFFECTS_PICTURE_NOTE);
        return null;
    }
    deps.warn?.(EFFECTS_LOST_NOTE);
    return { src: o.src, worked: false };
}
/** Said when a picture can't be put in the RTF file. */
export const RTF_PICTURE_NOTE = 'Some pictures in a format RTF can\'t hold were left out: save as .docx to keep them.';
/** Said when a cropped picture can't be cut down to the part shown (the whole picture isn't saved, so what was cropped away stays out of the file). */
/**
 * The part of a cropped picture shown (`w` by `h` points), as PNG, or null when it can't be cut
 * down (turned and flipped as shown, with `turn`). An SVG picture is drawn as PNG first (whole, at 300 dpi), as a picture to cut needs to be
 * one the browser reads as a bitmap, which an SVG file isn't.
 */
export async function croppedPart(bytes, mime, crop, w, h, deps, 
/** Turned and flipped as shown (Arrange > Rotate): the PNG is then the turned picture's whole bounding box (turnedSize). */ turn) {
    if (!deps.cropPicture)
        return null;
    try {
        if (/^image\/svg\+xml$/i.test(mime)) {
            if (!deps.svgToPng)
                return null;
            const fw = w / cropFraction(crop.l, crop.r), fh = h / cropFraction(crop.t, crop.b);
            // (300 dpi, or less for a picture cropped to a sliver, so the whole one drawn stays a size a
            // canvas can hold: at most 16,384 pixels a side and 16 million in all)
            const k = Math.min(300 / 72, 16384 / Math.max(fw, fh, 1), Math.sqrt(16e6 / Math.max(1, fw * fh)));
            const png = await deps.svgToPng(new TextDecoder().decode(bytes), Math.max(1, Math.round(fw * k)), Math.max(1, Math.round(fh * k)));
            return await deps.cropPicture(png, 'image/png', crop, turn, { w, h });
        }
        return await deps.cropPicture(bytes, mime, crop, turn, { w, h });
    }
    catch {
        return null;
    }
}
export const CROP_PICTURE_NOTE = 'Some cropped pictures could not be cut down to the part shown and were left out: save as .docx to keep them.';
/** Said when a turned or flipped picture could not be made as shown (it is saved upright instead). */
export const TURN_PICTURE_NOTE = 'Some turned or flipped pictures or drawings were saved upright: save as .docx to keep them as shown.';
/** No cropping. */
export const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };
/** A crop that cuts something off. */
export const cuts = (c) => !!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0);
/** Text for RTF: its special characters escaped, characters past ASCII as cp1252 or \uN. */
export function rtfText(t) {
    let out = '';
    for (const ch of t) {
        if (ch === '\\' || ch === '{' || ch === '}')
            out += `\\${ch}`;
        else if (ch === '\t')
            out += '\\tab ';
        else if (ch === '\u00a0')
            out += '\\~';
        else {
            const c = ch.codePointAt(0);
            if (c < 0x80)
                out += ch;
            else {
                const b = toCp1252(ch);
                if (b !== null)
                    out += `\\'${b.toString(16).padStart(2, '0')}`;
                else if (c > 0xffff)
                    for (const u of [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)])
                        out += `\\u${u - (u > 32767 ? 65536 : 0)}?`;
                else
                    out += `\\u${c > 32767 ? c - 65536 : c}?`;
            }
        }
    }
    return out;
}
/** The document as RTF. */
export async function writeRtf(t, deps = {}) {
    // tracked insertions and deletions of text are written as RTF's revision marks (\revised, \deleted), in
    // headers and footers as in the body; a changed paragraph mark or object, and formatting changes, which
    // aren't written, are accepted, and said so
    const settled = acceptUnkept(t, (r, ch) => r.obj === undefined && ch !== '\n');
    // (only the objects the text still uses, and a compound number whose own mention was deleted made real in the first one left, as docx-write does: a
    // reference to a number no longer in the text is not a REF to a bookmark that is never written)
    t = pruneObjects(settled.t);
    if (settled.accepted)
        deps.warn?.(RTF_CHANGES_NOTE);
    // (the objects copied: a plain header's page number is made a field object here, for the writing)
    t = { ...t, objects: { ...t.objects } };
    // (a table sharing its paragraph with text is split from it: RTF has tables only between paragraphs)
    const apart = tablesApart(t, false);
    t = apart.t;
    const w = new RtfWriter(t, { ...deps, pages: pagesApart(deps.pages, apart.from) });
    const body = await w.body();
    const hf = await w.headersFooters();
    const s = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n${w.fontTable()}\n${w.colorTable()}\n${w.styleSheet()}\n${w.listTable()}${w.revTable()}{\\*\\generator Chemweave;}\n` +
        `${t.defaultTab !== undefined ? `\\deftab${defaultTabTwips(t.defaultTab)}` : ''}\\paperw${twip(t.page.w)}\\paperh${twip(t.page.h)}\\margl${twip(t.page.left)}\\margr${twip(t.page.right)}\\margt${twip(t.page.top)}\\margb${twip(t.page.bottom)}${hf}\n${body}}`;
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++)
        out[i] = s.charCodeAt(i) & 0xff;
    return out;
}
/** A text box's paragraphs start from this, not the document's Normal style: left, with no space round them. */
const BOX_STYLE = { align: 'left', spaceBefore: 0, spaceAfter: 0, indent: 0, firstLine: 0, line: 1, keepNext: false };
/** Said when anything else can't be put in a saved RTF file (a drawing that couldn't be made a picture...). */
export const RTF_LEFT_OUT_NOTE = 'Some objects could not be saved in the RTF file and were left out: save as .docx to keep them.';
/** The largest a text box is, and the farthest it is put from where it is measured from, either way (points): 22 inches, the largest page Word allows. */
export const BOX_MAX = 1584;
/** A text box's length or place kept within [lo, BOX_MAX]; `or` when it isn't a number (a damaged file's NaN or Infinity). */
export const boxLen = (v, lo, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(BOX_MAX, Math.max(lo, v)) : or);
/** Said when tracked changes RTF can't mark (formatting changes, and changes to a paragraph mark or an object) are accepted in a saved RTF file. */
export const RTF_CHANGES_NOTE = 'Tracked formatting changes, and tracked changes to paragraph marks and objects, were accepted in the RTF file: save as .docx to keep them.';
/**
 * A tracked change's date and time as RTF's DTTM (RTF 1.9.1, Character Formatting Properties: \revdttmN;
 * [MS-DOC] 2.9.75 DTTM), read from the stored date's own digits, as dttmDate reads one back; null when it
 * has none, or its year is outside the DTTM's (1900 to 2411).
 */
export function dttmOf(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(date);
    if (!m)
        return null;
    const [y, mo, d, h, mi] = m.slice(1).map(Number);
    if (y < 1900 || y > 2411 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59)
        return null;
    // (a day its month doesn't have, such as 31 February, is no date, as dttmDate reads one)
    if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d)
        return null;
    return mi + (h << 6) + (d << 11) + (mo << 16) + (y - 1900) * (1 << 20);
}
/** Said when ink is left out of a saved RTF file. */
export const RTF_INK_NOTE = 'Ink was left out of the RTF file: save as .docx to keep it.';
/** Said when a note, a text box or a table is inside another one: RTF keeps one level. */
export const RTF_NESTED_NOTE = 'Notes, text boxes and tables inside a note, a text box or a table cell were left out of the file: save as .docx to keep them.';
/** The heading paragraph a link to a heading by its place (#heading:N, as the link window picks one) goes to, or -1. */
function headingLinkPara(link) {
    const m = link ? /^#heading:(\d+)$/.exec(link) : null;
    return m ? Number(m[1]) : -1;
}
/** Between two tables with nothing between them, which would open as one: an empty paragraph 1 point high. */
const TABLE_GAP = '\\pard\\plain\\sl-20\\slmult0\\fs2\\par\n';
class RtfWriter {
    t;
    deps;
    /** What the fields' look-ups work out from the whole text, once for all of a header's or footer's fields. */
    fieldCache = {};
    fonts = [];
    colors = [];
    fields;
    /** Lists used so far (written in the list table, once the body is): each has its own \lsN and \listidN, which are its number. */
    lists = [];
    /** Inside a footnote or a text box (neither holds another). */
    nested = 0;
    /** Writing a table cell's paragraphs: a contents' or an index's lines in it are the cell's too (\\intbl). */
    inCell = false;
    /** Text boxes written so far (each shape's id). */
    boxes = 0;
    /** The tracked changes' authors, in the order met (\revtbl). */
    authors = [];
    /** The headings and captions a contents, a table of figures or a link goes to: each gets the hidden bookmark (tocMark) the link names, as docx-write gives them. */
    tocTargets = new Set();
    /** The bookmark names given here to those headings and captions (tocMark), each on its own paragraph only. */
    freshMarks = new Set();
    /** Bookmark names a link or a field here goes to (in lower case, as Word compares them), and those written so far: each name once in the file. */
    usedMarks = new Set();
    marksWritten = new Set();
    /** The caption numbers (SEQ) a cross-reference points at: each is written inside a bookmark, as docx-write.ts does, so the reference can be a REF field. */
    refTargets = new Set();
    /** Caption numbers whose bookmark paragraph() has started and the number's field has not yet ended, and those done. */
    refOpen = new Set();
    refDone = new Set();
    /** The count each caption number reached (a hidden one with no cached number is written as this). */
    seqCounts = new Map();
    isCompound(id) { const o = this.t.objects[id]; return o?.kind === 'seq' && o.name === COMPOUND; }
    /** How many pages the text has as laid out: what a header's or footer's NUMPAGES field shows (1 when not laid out). */
    pageTotal = 1;
    /** The page each paragraph is on as laid out here (what a PAGEREF shows in the saved file); none when not laid out. */
    get pageOf() {
        const pages = this.deps.pages;
        return pages ? (p) => pages[p] ?? '' : undefined;
    }
    constructor(t, deps) {
        this.t = t;
        this.deps = deps;
        this.pageTotal = pageTotalOf(deps.pages, deps.pageCount) ?? 1;
        this.fields = savedFieldTexts(t, this.pageOf, this.pageTotal, deps.gone, this.seqCounts);
        for (const o of Object.values(t.objects))
            if (o.kind === 'ref' && t.objects[o.target]?.kind === 'seq')
                this.refTargets.add(o.target);
        this.font(styleOf(t, {}).font);
        for (const o of Object.values(t.objects)) {
            if (o.kind === 'toc' && !o.noLinks)
                for (const e of tocEntries(t, o.levels))
                    this.tocTargets.add(e.para);
            if (o.kind === 'tof')
                for (const e of tofEntries(t, o.name, this.fields))
                    this.tocTargets.add(e.para);
        }
        // (a link to a heading by its paragraph, as the link window picks one: to the same bookmark)
        for (const r of flatRuns(t)) {
            const p = headingLinkPara(r.link);
            if (p >= 0)
                this.tocTargets.add(p);
        }
        // (the headers and footers of the later sections too, each section's own)
        const sectionHfs = [t.hf, ...t.paras.flatMap((ps) => (ps?.section?.hf ? [ps.section.hf] : []))];
        for (const h of sectionHfs)
            for (const b of Object.values(h.bodies ?? {}))
                for (const r of b?.runs ?? []) {
                    const p = headingLinkPara(r.link);
                    if (p >= 0)
                        this.tocTargets.add(p);
                }
        for (const p of this.tocTargets)
            this.freshMarks.add(tocMark(p));
        // (the bookmarks links here go to by name: a contents' old _Toc one that none goes to is left out, as docx-read's keepUsedMarks)
        const note = (runs) => { for (const r of runs)
            if (r.link?.startsWith('#'))
                this.usedMarks.add(r.link.slice(1).toLowerCase()); };
        note(flatRuns(t));
        for (const o of Object.values(t.objects))
            if (o.kind === 'field' && o.target)
                this.usedMarks.add(o.target.toLowerCase());
        for (const h of sectionHfs)
            for (const b of Object.values(h.bodies ?? {}))
                note(b?.runs ?? []);
    }
    /**
     * Is this bookmark name one this program gives a caption number: _Ref and 100000000 plus the number (refMark), or the same with a count
     * before it, as markOf makes where a link has the usual one (_Ref, a count of 1 or more with no leading zero, then the nine digits)? The number is
     * under a million (a document has no more objects); Word's own names, which are other nine digit numbers, are not taken for these.
     */
    ownRefName(name) {
        const m = /^_Ref(?:[1-9]\d*)?(1\d{8})$/i.exec(name);
        return !!m && Number(m[1]) - 100000000 < 1000000;
    }
    /** The bookmark name of each caption number a reference points at (see markOf). */
    refNames = new Map();
    /**
     * The bookmark a caption number a reference points at is written in: the name docx-write.ts gives it (refMark), unless a bookmark kept for a link
     * (one of this program's own earlier naming, a caption's of another number now) has it, when it is a name nothing else here has.
     */
    markOf(id) {
        let name = this.refNames.get(id);
        if (name === undefined) {
            name = refMark(id);
            for (let k = 1; this.usedMarks.has(name.toLowerCase()); k++)
                name = `_Ref${k}${100000000 + id}`;
            this.refNames.set(id, name);
        }
        return name;
    }
    font(f) {
        let i = this.fonts.indexOf(f);
        if (i < 0) {
            i = this.fonts.length;
            this.fonts.push(f);
        }
        return i;
    }
    color(c) {
        const hex = c.toLowerCase();
        let i = this.colors.indexOf(hex);
        if (i < 0) {
            i = this.colors.length;
            this.colors.push(hex);
        }
        return i + 1;
    }
    fontTable() {
        const kind = (f) => (/mono|courier/i.test(f) ? 'fmodern' : /serif|times|georgia|garamond|baskerville|merriweather|cambria|palatino/i.test(f) && !/sans/i.test(f) ? 'froman' : /symbol/i.test(f) ? 'ftech' : 'fswiss');
        return `{\\fonttbl${this.fonts.map((f, i) => `{\\f${i}\\${kind(f)}\\fcharset${/symbol/i.test(f) ? 2 : 0} ${rtfText(f)};}`).join('')}}`;
    }
    /** An author's place in the revision table (\revtbl, RTF 1.9.1), from 1: the first, 0, is "Unknown", as Word writes it; 0 for no author. */
    author(name) {
        if (!name)
            return 0;
        let i = this.authors.indexOf(name);
        if (i < 0) {
            this.authors.push(name);
            i = this.authors.length - 1;
        }
        return i + 1;
    }
    /** The revision table (RTF 1.9.1, Revision Marks: \revtbl), the tracked changes' authors; '' when there are none. */
    revTable() {
        if (!this.authors.length)
            return '';
        // (a semicolon ends a name in the table: one in a name is written as a comma)
        return `{\\*\\revtbl {Unknown;}${this.authors.map((a) => `{${rtfText(a.replace(/;/g, ','))};}`).join('')}}\n`;
    }
    colorTable() {
        return `{\\colortbl;${this.colors.map((c) => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('')}}`;
    }
    /** The heading styles (so Word and others know them as headings). */
    styleSheet() {
        // (Normal's size, which a plain header's text is shown at or below, as read back)
        const ns = styleOf(this.t, {}).size;
        const out = [`{\\s0${ns > 0 ? `\\fs${Math.round(ns * 2)}` : ''} Normal;}`];
        for (let n = 1; n <= 9; n++)
            if (this.t.styles[headingId(n)])
                out.push(`{\\s${n}\\outlinelevel${n - 1} heading ${n};}`);
        if (this.t.styles.Title)
            out.push('{\\s15 Title;}');
        // (Word's name for its Caption style, which a table of figures without a label lists: TOC \\t "Caption,1")
        if (this.t.styles.Caption)
            out.push('{\\s16 caption;}');
        return `{\\stylesheet${out.join('')}}`;
    }
    styleNum(ps) {
        const h = /^Heading(\d)$/.exec(ps.style ?? '');
        return h ? Number(h[1]) : ps.style === 'Title' ? 15 : ps.style === 'Caption' && this.t.styles.Caption ? 16 : 0;
    }
    /**
     * Which list each paragraph is in (its number, \lsN, in the list table) and its marker. Each
     * separate list has its own: one after a paragraph that isn't an item, one starting again at its
     * first item or at a new Start At; a level under an item stays in its list (Word counts on
     * through one \lsN, past other paragraphs too, and ignores the markers typed in the text).
     */
    listing(paras) {
        const info = listInfo(paras);
        let cur = null;
        // (the kind and Start At of the last item at each level, as listInfo keeps them)
        const kinds = [], ats = [];
        return (p) => {
            const ps = paras[p], m = info[p];
            if (!ps.list) {
                cur = null;
                kinds.length = 0;
                ats.length = 0;
                return { no: 0, marker: null };
            }
            // (a line carried on in an item has no marker and no number of its own)
            if (m.marker === null)
                return { no: 0, marker: null };
            const level = Math.max(0, Math.min(8, ps.level ?? 0));
            const scheme = ps.list === 'number' ? ps.scheme ?? '' : undefined;
            // (a level has one kind of item, one bullet and one start in the list table, which every item at it shows: an item that is another
            // kind, or another bullet, or has a Start At of its own, is in a list of its own, split off at its level from the one before)
            // (an item above such a split carries on the list it was split from: 1, bullet, bullet, 2; 1, a, bullet, bullet, b, 2)
            const want = ps.list === 'number' && ps.startAt !== undefined && ps.startAt >= 0 && ps.startAt !== 1 ? Math.round(ps.startAt) : 1;
            // (a nested item that starts the numbering again, by Restart Numbering or a Start At the item before it at its level doesn't share, as listInfo counts it:
            // it is in a list of its own, as a level has one start in the list table)
            const at = ps.list === 'number' && ps.startAt !== undefined && ps.startAt >= 0 ? ps.startAt : undefined;
            const kind = ps.list === 'number' ? `n${ps.scheme ?? ''}${ps.numType ?? ''}` : 'b';
            const restarts = level > 0 && ps.list === 'number' && kinds[level] === kind && (!!ps.restart || (at !== undefined && at !== ats[level]));
            const holds = (o) => level >= (o.splitLevel ?? 0);
            const fitsIn = (o) => {
                const had = o.levels.get(level);
                return level === 0 ? o.kind === ps.list && !(ps.list === 'number' && (m.start || scheme !== (o.scheme ?? ''))) && !(ps.list === 'bullet' && had && had.bullet !== m.marker)
                    : !had || (had.kind === ps.list && (ps.list !== 'bullet' || had.bullet === m.marker) && !restarts && !(ps.list === 'number' && ps.startAt !== undefined && had.start !== want));
            };
            // (the list the item is in: the one before if it fits there; else the nearest of its family that has this level and fits, as 1, bullet, a, bullet, b
            // goes back to the list of a, but not after an item above this level, which starts the level again: 1, bullet, a, 2, a is a new list; else, if the
            // one before has no room for this level, the nearest that has)
            let found = cur && holds(cur) && fitsIn(cur) ? cur : undefined;
            if (cur && !found) {
                const fam = cur.family.lists;
                // (the last 64 lists of a family and its first are looked at, so a document of many splits costs no more for each item)
                const near = (ok) => {
                    // bounded: at most 64 lists
                    for (let k = fam.length - 1; k >= Math.max(0, fam.length - 64); k--)
                        if (ok(fam[k]))
                            return fam[k];
                    return fam.length > 64 && ok(fam[0]) ? fam[0] : undefined;
                };
                const low = cur.family.low[level] ?? -1;
                found = near((o) => holds(o) && (level === 0 || (o.levels.has(level) && (o.seen.get(level) ?? -1) > low)) && fitsIn(o));
                if (!found && !holds(cur))
                    found = near((o) => holds(o) && fitsIn(o) && !(o.levels.has(level) && level > 0));
            }
            if (found)
                cur = found;
            else {
                const from = level > 0 && cur ? cur : undefined;
                const made = { no: this.lists.length + 1, kind: ps.list, scheme: scheme || undefined, levels: new Map(), family: from ? from.family : { lists: [], seq: 0, low: [] }, seen: new Map(), splitLevel: from ? level : undefined };
                made.family.lists.push(made);
                cur = made;
                this.lists.push(cur);
            }
            if (!cur.levels.has(level))
                cur.levels.set(level, { kind: ps.list, bullet: ps.list === 'bullet' ? m.marker : undefined, start: want });
            // (what the family has had since: this item is above every deeper level, and is the last at its own in this list)
            const fam = cur.family;
            fam.seq++;
            for (let l = level + 1; l <= 8; l++)
                fam.low[l] = fam.seq;
            cur.seen.set(level, fam.seq);
            kinds[level] = kind;
            ats[level] = ps.startAt;
            kinds.length = level + 1;
            ats.length = level + 1;
            return { no: cur.no, marker: m.marker };
        };
    }
    /** The list table and its overrides (RTF 1.9.1, List Table): each list with nine levels, in its numbering scheme's formats and texts. */
    listTable() {
        if (!this.lists.length)
            return '';
        const hex2 = (v) => v.toString(16).padStart(2, '0');
        // (a level's text is at most 255 UTF-16 units, its length one byte: a longer one is cut, never through an emoji)
        const MAX = 255;
        const upTo = (s, n) => { const cut = s.slice(0, Math.max(0, n)); return /[\uD800-\uDBFF]$/.test(cut) && cut.length < s.length ? cut.slice(0, -1) : cut; };
        const level = (l, i) => {
            const seen = l.levels.get(i);
            const kind = seen?.kind ?? l.kind;
            let nfc = 23, text, nums = '';
            if (kind === 'bullet') {
                const b = upTo(seen?.bullet ?? '•', MAX);
                text = `\\'${hex2(b.length)}${rtfText(b)}`;
            }
            else {
                const d = schemeOf(l.scheme).levels[i];
                nfc = FORMAT_NFC[d.fmt];
                // the text of the level: its length, then its characters, each number's place one of \'00 to \'08;
                // \levelnumbers: where each of those places is in the text (counting the length as 0, so the first character is 1)
                let len = 0, body = '';
                const parts = d.text.split('%');
                // (room kept for the number places still to come, so a long literal text never pushes them out)
                const ahead = [];
                for (let k = parts.length - 1, c = 0; k >= 0; k--) {
                    ahead[k] = c;
                    if (k > 0 && /^[1-9]/.test(parts[k]))
                        c++;
                }
                parts.forEach((part, k) => {
                    if (len >= MAX)
                        return;
                    let rest = part;
                    if (k > 0 && /^[1-9]/.test(part)) {
                        body += `\\'0${Number(part[0]) - 1}`;
                        len++;
                        nums += `\\'${hex2(len)}`;
                        rest = part.slice(1);
                    }
                    else if (k > 0) {
                        if (len + 1 + ahead[k] > MAX)
                            return;
                        body += '%';
                        len++;
                    }
                    rest = upTo(rest, MAX - len - Math.min(ahead[k], MAX - len));
                    body += rtfText(rest);
                    len += rest.length;
                });
                text = `\\'${hex2(len)}${body}`;
            }
            const start = kind === 'number' && seen ? seen.start : 1;
            return `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat${start}\\levelspace0\\levelindent0{\\leveltext${text};}{\\levelnumbers${nums};}\\fi-360\\li${360 * (i + 1)}}`;
        };
        const lists = this.lists.map((l) => `{\\list\\listtemplateid${l.no}${Array.from({ length: 9 }, (_, i) => level(l, i)).join('')}\\listid${l.no}}`).join('');
        const over = this.lists.map((l) => `{\\listoverride\\listid${l.no}\\listoverridecount0\\ls${l.no}}`).join('');
        return `{\\*\\listtable${lists}}{\\*\\listoverridetable${over}}\n`;
    }
    paraProps(ps, inTable = false, list, box = false) {
        const st = box ? BOX_STYLE : styleOf(this.t, ps);
        const align = ps.align ?? st.align;
        const out = [`\\pard\\plain${inTable ? '\\intbl' : ''}`];
        if (list)
            out.push(`\\ls${list}\\ilvl${Math.max(0, Math.min(8, ps.level ?? 0))}`);
        const sn = this.styleNum(ps);
        if (sn)
            out.push(`\\s${sn}${sn <= 9 ? `\\outlinelevel${sn - 1}` : ''}`);
        out.push(align === 'center' ? '\\qc' : align === 'right' ? '\\qr' : align === 'justify' ? '\\qj' : '\\ql');
        const sb = ps.spaceBefore ?? st.spaceBefore, sa = ps.spaceAfter ?? st.spaceAfter;
        if (sb)
            out.push(`\\sb${twip(sb)}`);
        if (sa)
            out.push(`\\sa${twip(sa)}`);
        const li = ps.indent ?? st.indent, fi = ps.firstLine ?? st.firstLine;
        if (li)
            out.push(`\\li${twip(li)}`);
        if (fi)
            out.push(`\\fi${twip(fi)}`);
        if (ps.indentRight)
            out.push(`\\ri${twip(ps.indentRight)}`);
        if (ps.linePt && ps.linePt > 0)
            out.push(`\\sl${ps.lineRule === 'exact' ? -twip(ps.linePt) : twip(ps.linePt)}\\slmult0`);
        else {
            const line = ps.line ?? st.line;
            if (line && line !== 1)
                out.push(`\\sl${Math.round(240 * line)}\\slmult1`);
        }
        // tab stops (RTF 1.9.1, Tabs: the kind and the leader, then \\txN)
        for (const tb of ps.tabs ?? [])
            out.push(`${tb.kind === 'center' ? '\\tqc' : tb.kind === 'right' ? '\\tqr' : tb.kind === 'decimal' ? '\\tqdec' : ''}${tb.leader === 'dot' ? '\\tldot' : tb.leader === 'hyphen' ? '\\tlhyph' : tb.leader === 'underscore' ? '\\tlul' : ''}\\tx${twip(tb.pos)}`);
        if (ps.keepNext ?? st.keepNext)
            out.push('\\keepn');
        if (ps.pageBreak)
            out.push('\\pagebb');
        return out.join('') + ' ';
    }
    runProps(r) {
        const out = [];
        if (r.font)
            out.push(`\\f${this.font(r.font)}`);
        if (r.size)
            out.push(`\\fs${Math.round(r.size * 2)}`);
        if (r.bold)
            out.push('\\b');
        if (r.italic)
            out.push('\\i');
        if (r.underline)
            out.push('\\ul');
        if (r.strike)
            out.push('\\strike');
        if (r.sub)
            out.push('\\sub');
        if (r.sup)
            out.push('\\super');
        if (r.smallCaps)
            out.push('\\scaps');
        if (r.allCaps)
            out.push('\\caps');
        if (r.color)
            out.push(`\\cf${this.color(r.color)}`);
        if (r.highlight)
            out.push(`\\chcbpat${this.color(r.highlight)}`);
        // a tracked change: its kind, author (its place in \revtbl) and date (RTF 1.9.1, Character Formatting Properties)
        const rev = parseRev(r.rev);
        if (rev) {
            const del = rev.kind === 'del';
            const a = this.author(rev.author), when = dttmOf(rev.date);
            out.push(del ? '\\deleted' : '\\revised', ...(a ? [`\\revauth${del ? 'del' : ''}${a}`] : []), ...(when !== null ? [`\\revdttm${del ? 'del' : ''}${when}`] : []));
        }
        return out.join('');
    }
    /** A run's text (a formula's digits as subscripts), inside a group with its look. */
    run(r, para) {
        if (!r.text)
            return '';
        if (r.formula && !r.sub && !r.sup)
            return rt.formulaPartsIn(para, r).map((p) => this.run({ ...r, formula: undefined, sub: p.pos === 'sub' || undefined, sup: p.pos === 'sup' || undefined, text: p.text })).join('');
        const props = this.runProps(r);
        return `{${props}${props ? ' ' : ''}${rtfText(r.text)}}`;
    }
    /**
     * Content as a HYPERLINK field (RTF 1.9.1, Fields): a place in this file as \l's bookmark, a
     * file or web address as it is in other Office files. A backslash in the address is doubled,
     * as field codes write it, and a quote can't be in one.
     */
    hyperlink(link, result) {
        const quoted = (v) => rtfText(v.split('\\').join('\\\\').split('"').join('%22'));
        const head = headingLinkPara(link);
        if (head >= 0)
            link = `#${tocMark(head)}`;
        const inst = link.startsWith('#') ? `HYPERLINK \\\\l "${quoted(link.slice(1))}"` : `HYPERLINK "${quoted(officeTarget(link))}"`;
        return `{\\field{\\*\\fldinst{${inst}}}{\\fldrslt{${result}}}}`;
    }
    /** How the page numbers of the section being written are written (the document's until a later section's start). */
    get pageFormat() {
        return this.sectFormat === null ? this.t.numFormat : this.sectFormat;
    }
    /** A later section's own format (undefined for 1, 2, 3), once its start is written; null before. */
    sectFormat = null;
    /** The document's sections, worked out once. */
    secsOf;
    get secs() { return (this.secsOf ??= sectionsOf(this.t)); }
    /** A page number's format switch (\\* roman...), when the section's page numbers aren't 1, 2, 3. */
    pageSwitch() {
        const f = this.pageFormat;
        return f && f !== 'decimal' ? `\\* ${PAGE_SWITCHES[f]} ` : '';
    }
    /** A field (RTF 1.9.1, Fields): its code as Word writes it (escaped here), and its result as it is shown now. */
    field(instr, result, dirty = false) {
        // (\\flddirty: to be worked out again when the file is opened, as docx-write's w:dirty, for a list with no page numbers yet)
        return `{\\field${dirty ? '\\flddirty' : ''}{\\*\\fldinst{${rtfText(instr)}}}{\\fldrslt{${result}}}}`;
    }
    /**
     * A table of contents or of figures (Word's TOC field), an index (INDEX) or a table of
     * authorities (TOA, one for each category) with the field codes docx-write gives them, and the
     * lines shown here as their result, each a paragraph: Word works them out again with Update
     * Field. A contents' and a figure list's lines link to their headings and captions, as Word's do
     * (\h). Without the layout here there are no page numbers in them until Word updates them.
     */
    listObject(o, r) {
        const t = this.t;
        const base = { ...r, obj: undefined, link: undefined, text: '' };
        const textW = Math.max(36, t.page.w - t.page.left - t.page.right);
        // (each line a paragraph of the table cell the contents is in, if it is in one: \\intbl, as the cell's other paragraphs)
        const lead = (indent, right) => `\\pard\\plain${this.inCell ? '\\intbl' : ''}\\ql${indent ? `\\li${twip(indent)}` : ''}${right ? `\\tqr\\tldot\\tx${twip(textW)}` : ''} `;
        // (the last line is ended by the paragraph the field is in, after the field's group, where a reader such
        // as Word goes back to that paragraph's properties: the last line's are given again after the field)
        let last = '';
        const lines = (items) => {
            last = lead(0, false);
            return items.map((it, i) => (i ? '\\par ' : '') + (last = lead(it.indent, it.right)) + it.body).join('');
        };
        // (no page numbers here, so the field is marked to be worked out again, \\flddirty, as docx-write's w:dirty)
        const fieldAt = (instr, result) => this.field(instr, result, true) + last;
        if (o.kind === 'toc' || o.kind === 'tof') {
            const entries = o.kind === 'toc' ? tocEntries(t, o.levels) : tofEntries(t, o.name, this.fields);
            const links = o.kind === 'tof' || !o.noLinks;
            const instr = o.kind === 'toc' ? ` TOC \\o "1-${o.levels}"${links ? ' \\h' : ''} \\z \\u ` : o.name ? ` TOC \\h \\z \\c "${captionSwitch(o.name)}" ` : ' TOC \\h \\z \\t "Caption,1" ';
            return fieldAt(instr, lines(entries.map((e) => {
                const shown = this.run({ ...base, text: `${e.num ? `${e.num}\t` : ''}${e.text}\t` });
                return { indent: o.kind === 'toc' ? (e.level - 1) * TOC_INDENT : 0, right: true, body: links ? this.hyperlink(`#${tocMark(e.para)}`, shown) : shown };
            })));
        }
        const item = (it, right) => {
            let body = this.run({ ...base, bold: it.level === 0 || base.bold, text: it.text });
            if (it.level) {
                it.pages.forEach((pg, k) => { body += this.run({ ...base, text: k === 0 ? (right ? '\t' : ', ') : ', ' }) + this.run({ ...base, bold: pg.bold || base.bold, italic: pg.italic || base.italic, text: pg.label }); });
                if (it.see) {
                    const w = it.see.split(/\s+/)[0];
                    body += this.run({ ...base, text: it.pages.length || !right ? '. ' : '\t' }) + this.run({ ...base, italic: true, text: w }) + this.run({ ...base, text: it.see.slice(w.length) });
                }
            }
            return { indent: it.level > 1 ? INDEX_INDENT * (it.level - 1) : 0, right: right && it.level > 0, body };
        };
        if (o.kind === 'index')
            return fieldAt(indexInstr(o), lines(indexItems(t, () => '', o.letters).map((it) => item(it, !!o.right))));
        const cats = o.cat ? [o.cat] : [...new Set(authorities(t).map((a) => a.cat))].sort((a, b) => a - b);
        if (!cats.length)
            cats.push(1);
        return cats.map((c, k) => (k ? '\\par ' : '') + fieldAt(toaInstr(c, o.passim), lines(toaItems(t, c, () => '', o.passim).map((it) => item(it, true))))).join('');
    }
    async object(r) {
        const id = r.obj;
        const o = this.t.objects[id];
        if (!o)
            return '';
        const shown = this.fields.get(id);
        // a page number, or the number of pages, as Word's PAGE and NUMPAGES fields (worked out by Word on each page), what it shows here as their result
        if (o.kind === 'field' && (o.code === 'page' || o.code === 'numpages')) {
            // (the page number in the document's format, i, ii, iii and the like: shown so, as odt.ts shows it)
            const fmt = o.code === 'page' && this.pageFormat && this.pageFormat !== 'decimal' ? this.pageFormat : null;
            const raw = shown || (o.code === 'numpages' ? String(this.pageTotal) : '1');
            const text = fmt && /^\d+$/.test(raw) ? formatNumber(Number(raw), fmt) : raw;
            return this.field(o.code === 'page' ? ` PAGE ${this.pageSwitch()}` : ' NUMPAGES ', this.run({ ...r, obj: undefined, text }));
        }
        // a caption's or a compound's number: Word's SEQ field as docx-write writes it, the number shown here as its result (a table of figures counts them)
        if (o.kind === 'seq') {
            const name = /\s/.test(o.name) ? `"${o.name}"` : o.name;
            // (one kept as Word had it: its own switches, so Word's Update Field gives what it gave)
            // (a hidden one, which Word counts but does not show: its cached number as the result, in hidden text (\\v) so Update Field keeps it hidden)
            const result = this.run({ ...r, obj: undefined, text: (o.hidden ? o.text || String(this.seqCounts.get(id) ?? '') : shown) ?? '' });
            const field = this.field(` SEQ ${name} ${o.switches !== undefined ? `${o.switches} ` : '\\* ARABIC \\* CHARFORMAT '}`, result);
            const seq = o.hidden ? `{\\v ${field}}` : field;
            if (!this.refTargets.has(id))
                return seq;
            // (one a cross-reference points at is in a bookmark, the name docx-write.ts gives it: RTF 1.9.1, Bookmarks; the caption's own, which
            // paragraph() started before its label, ends here; a compound's number, or one with no caption paragraph start, is bookmarked alone)
            const mark = this.markOf(id);
            if (this.refOpen.delete(id)) {
                this.refDone.add(id);
                return `${seq}{\\*\\bkmkend ${mark}}`;
            }
            if (this.refDone.has(id) || this.marksWritten.has(mark.toLowerCase()))
                return seq;
            this.marksWritten.add(mark.toLowerCase());
            return `{\\*\\bkmkstart ${mark}}${seq}{\\*\\bkmkend ${mark}}`;
        }
        // a cross-reference to a caption number: Word's REF field to that bookmark, showing the text it shows here
        if (o.kind === 'ref' && this.refTargets.has(o.target)) {
            return this.field(` REF ${this.markOf(o.target)} \\h \\* CHARFORMAT `, this.run({ ...r, obj: undefined, text: shown ?? '' }));
        }
        if (shown !== undefined && o.kind !== 'note')
            return this.run({ ...r, obj: undefined, text: shown });
        // (another field in a header or footer: what it shows on the first page)
        if (o.kind === 'field')
            return this.run({ ...r, obj: undefined, text: hfFieldText(o, this.t, '1', this.pageTotal, this.pageOf, this.fieldCache, 0, this.fields) });
        // a bibliography: each entry on a line of its own (a plain newline is nothing in RTF), its number or label before it, its text as the style prints it
        if (o.kind === 'bib') {
            const base = { ...r, obj: undefined, link: undefined };
            const entries = [];
            for (const e of bibliography(this.t, this.deps.gone)) {
                entries.push(await this.runs([{ ...base, text: `${e.label}\t` }, ...e.pieces.map((p) => ({ ...base, bold: p.bold, italic: p.italic, underline: p.underline, smallCaps: p.smallCaps, sup: p.sup, sub: p.sub, link: p.link, text: p.text }))]));
            }
            // (plain text, every one: Word's BIBLIOGRAPHY field would be redone from Word's own source list, empty
            // here, and a reference manager's (Zotero's, Mendeley's, EndNote's) from citation fields RTF doesn't keep)
            return entries.join('\\line ');
        }
        // a table of contents, a table of figures, an index or a table of authorities: Word's field, its lines as shown here as its result
        if (o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa')
            return this.listObject(o, r);
        if (o.kind === 'note') {
            // (a note's own pictures and citations are in it, as the text they show; another note or a text box can't be)
            if (this.nested) {
                this.deps.warn?.(RTF_NESTED_NOTE);
                return '';
            }
            this.nested++;
            let inner = '';
            try {
                const paras = splitParagraphs(o.runs);
                // (a line after a line break stays in its paragraph: \\line)
                // (its index entries and marked citations with it, as the body's)
                const noteParas = fitParas(o.paras, paras.length);
                const groups = lineGroups(noteParas);
                for (let k = 0; k < groups.length; k++) {
                    inner += (k ? '\\par ' : '') + this.markFields(noteParas[groups[k][0]]) + await this.runs(paras[groups[k][0]]);
                    for (const q of groups[k].slice(1))
                        inner += '\\line ' + this.markFields(noteParas[q]) + await this.runs(paras[q]);
                }
            }
            finally {
                this.nested--;
            }
            return `{${this.runProps({ ...r, sup: true, obj: undefined, text: '' })}\\chftn}{\\footnote${o.end ? '\\ftnalt' : ''}\\pard\\plain{\\super\\chftn} ${inner}}`;
        }
        if (o.kind === 'textbox')
            return await this.textBox(o, r);
        if (o.kind === 'picture') {
            // (a chart's picture drawn from its data now: the one kept with it is old once the chart was changed another way)
            // (drawn at the size it is placed at, so its text is the size it is shown; its pixel size is its own)
            const pw = o.w * pictureScale(o.scale), ph = o.h * pictureScale(o.scale);
            const fresh = o.chart ? chartPictureNow(o.chart, pw, ph, o.src) : null;
            const got = await shownSrc(fresh !== null ? { ...o, src: fresh } : o, this.deps);
            let px = got?.worked ? undefined : o.px;
            if (fresh !== null && fresh !== o.src) {
                px = pngDataUrlPixels(fresh) ?? undefined;
            }
            return got === null ? '' : await this.picture(got.src, pw, ph, px, o.crop, turnOf(o));
        }
        // (a turned or flipped drawing goes upright: said so)
        if (o.kind === 'drawing' && turnOf(o) && !emptyContents(o.contents))
            this.deps.warn?.(TURN_PICTURE_NOTE);
        if (o.kind === 'drawing' && this.deps.picture) {
            // (a drawing that can't be drawn is a gray box with the note below, never an aborted save)
            let pic = null;
            try {
                pic = await this.deps.picture(o.contents, this.t.drawingStyle, o.frame);
            }
            catch {
                pic = null;
            }
            // (a drawing with something in it whose picture can't be made: a light gray box in its place, and said so; a figure with nothing in it yet has nothing to show)
            if (!pic && !emptyContents(o.contents)) {
                this.deps.warn?.(PICTURE_STANDIN_FLAT_NOTE);
                pic = placeholderPicture(o.contents, o.frame);
            }
            if (pic)
                return this.pictureBytes(pic.png, 'png', pic.w * pictureScale(o.scale), pic.h * pictureScale(o.scale));
        }
        // (a figure with nothing in it yet: nothing to show and nothing left out, so no note)
        if (o.kind === 'drawing' && emptyContents(o.contents))
            return '';
        if (o.kind === 'math')
            return this.run({ ...r, obj: undefined, text: o.tex });
        if (o.kind === 'table')
            this.deps.warn?.(RTF_NESTED_NOTE);
        // (nothing above was written: said so, rather than left out without a word)
        else
            this.deps.warn?.(RTF_LEFT_OUT_NOTE);
        return '';
    }
    /** A picture: PNG and JPEG as they are, others (GIF, BMP, WebP, SVG) as PNG when they can be made one. */
    async picture(src, w, h, px, crop, turn) {
        let got;
        try {
            got = fromDataUrl(src);
        }
        catch {
            this.deps.warn?.(RTF_PICTURE_NOTE);
            return '';
        }
        const mime = got.mime.toLowerCase();
        // turned or flipped (Arrange > Rotate): the picture as it is seen, in its turned bounding box (RTF's \pict has no turn of its own)
        if (turn) {
            const part = await croppedPart(got.bytes, mime, crop ?? NO_CROP, w, h, this.deps, turn);
            if (part) {
                const box = turnedSize(w, h, turn.rot);
                return this.pictureBytes(part, 'png', box.w, box.h);
            }
            // (a crop that can't be made leaves the picture out, as below; a turn that can't be made leaves it upright)
            if (cuts(crop)) {
                this.deps.warn?.(CROP_PICTURE_NOTE);
                return '';
            }
            this.deps.warn?.(TURN_PICTURE_NOTE);
        }
        // cropped: only the part shown goes in the file (\piccrop would keep the rest in it, to be uncropped by anyone)
        if (cuts(crop)) {
            const part = await croppedPart(got.bytes, mime, crop, w, h, this.deps);
            if (!part) {
                this.deps.warn?.(CROP_PICTURE_NOTE);
                return '';
            }
            return this.pictureBytes(part, 'png', w, h, px && { w: Math.max(1, Math.round(px.w * (1 - crop.l - crop.r))), h: Math.max(1, Math.round(px.h * (1 - crop.t - crop.b))) });
        }
        if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/jpg')
            return this.pictureBytes(got.bytes, mime === 'image/png' ? 'png' : 'jpeg', w, h, px);
        let png = null;
        try {
            if (mime === 'image/svg+xml') {
                const k = 300 / 72;
                png = this.deps.svgToPng ? await this.deps.svgToPng(new TextDecoder().decode(got.bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))) : null;
                px = undefined;
            }
            else
                png = this.deps.pictureToPng ? await this.deps.pictureToPng(got.bytes, mime) : null;
        }
        catch {
            png = null;
        }
        if (!png) {
            this.deps.warn?.(RTF_PICTURE_NOTE);
            return '';
        }
        return this.pictureBytes(png, 'png', w, h, px);
    }
    pictureBytes(bytes, kind, w, h, px) {
        // two hex digits a byte, 64 bytes a line, joined once
        const lines = [];
        for (let i = 0; i < bytes.length; i += 64) {
            const end = Math.min(bytes.length, i + 64);
            let line = '';
            for (let k = i; k < end; k++)
                line += HEX2[bytes[k]];
            lines.push(line);
        }
        const hex = lines.join('\n') + (bytes.length % 64 === 0 && bytes.length ? '\n' : '');
        const pw = px?.w ?? Math.round(w / 0.75), ph = px?.h ?? Math.round(h / 0.75);
        return `{\\pict\\${kind}blip\\picw${pw}\\pich${ph}\\picwgoal${twip(w)}\\pichgoal${twip(h)}\n${hex}}`;
    }
    /** A text box as a shape with its text (RTF 1.9.1, Drawing Object Properties: \shp, \shpinst, \shptxt). */
    async textBox(o, anchor) {
        if (isInkObject(o)) {
            this.deps.warn?.(RTF_INK_NOTE);
            return '';
        }
        if (this.nested) {
            this.deps.warn?.(RTF_NESTED_NOTE);
            return '';
        }
        this.nested++;
        let body = '';
        try {
            // (the text in the document's font and size where it has none of its own, as a box shows it)
            const N = styleOf(this.t, {});
            const runs = o.runs.map((r) => (r.font && r.size ? r : { ...r, font: r.font ?? N.font, size: r.size ?? N.size }));
            const paras = splitParagraphs(runs);
            const ps = fitParas(o.paras ?? [], paras.length);
            const at = this.listing(ps);
            for (const g of lineGroups(ps))
                body += await this.lines(g, paras, ps, at(g[0]), at, false, true) + '\\par\n';
        }
        finally {
            this.nested--;
        }
        const f = o.float;
        // (its size and place within a page's, as a damaged file's needn't be)
        const x = twip(boxLen(f.x, -BOX_MAX, 0)), y = twip(boxLen(f.y, -BOX_MAX, 0));
        const w = boxLen(o.w, 1, 144);
        // (a box with no height of its own is as tall as its lines)
        const h = boxLen(o.h ?? Math.round(splitParagraphs(o.runs).length * (o.runs.find((r) => r.size)?.size ?? 12) * 1.4 + 7.2), 1, 72);
        const wr = f.wrap === 'topBottom' ? 1 : f.wrap === 'square' ? 2 : 3;
        this.boxes++;
        const shape = `{\\shp{\\*\\shpinst\\shpleft${x}\\shptop${y}\\shpright${x + twip(w)}\\shpbottom${y + twip(h)}\\shpfhdr0\\shpbx${f.xFrom === 'page' ? 'page' : 'margin'}\\shpby${f.yFrom === 'page' ? 'page' : f.yFrom === 'margin' ? 'margin' : 'para'}\\shpwr${wr}\\shpwrk0\\shpfblwtxt${f.wrap === 'behind' ? 1 : 0}\\shpz0\\shplid${1024 + this.boxes}{\\sp{\\sn shapeType}{\\sv 202}}{\\sp{\\sn fFilled}{\\sv 0}}{\\shptxt ${body}}}}`;
        // (the anchor in the look of the text it stands in, as a note's mark is: the shape's group read back takes its enclosing group's formatting)
        const props = this.runProps({ ...anchor, obj: undefined, text: '' });
        return props ? `{${props} ${shape}}` : shape;
    }
    /**
     * One paragraph's start and text (not its end): its properties, its bookmarks, its number or
     * bullet (in its list, with the typed marker and the old-style marking for programs that read
     * neither), then its runs. `box`: a text box's paragraph, which starts from the box's own style.
     */
    async paragraph(ps, rs, li, inTable = false, box = false, own) {
        const named = this.namedMarks(ps, own);
        const lead = li.no ? `{\\*\\pn${ps.list === 'bullet' ? '\\pnlvlblt' : '\\pnlvlbody\\pndec'}}{\\listtext ${rtfText(li.marker)}\\tab}` : '';
        const props = this.paraProps(ps.list ? { ...ps, indent: ps.indent ?? 18 * ((ps.level ?? 0) + 1), firstLine: ps.firstLine ?? -18 } : ps, inTable, li.no, box);
        // a caption a cross-reference points at: its bookmark starts here, before the label, and ends after the number (as docx-write.ts does), so
        // the REF field shows the label and the number, as it does here; a compound's number alone is bookmarked where it is (object)
        const open = this.refStarts(rs);
        return props + named.map((m) => `{\\*\\bkmkstart ${rtfText(m)}}`).join('') + lead + this.markFields(ps) + open + await this.runs(rs) + named.map((m) => `{\\*\\bkmkend ${rtfText(m)}}`).join('');
    }
    /**
     * The bookmarks of the captions a cross-reference points at, started at the start of a line (a paragraph's first, or one after a line break) for
     * each caption number in it, ended by object() after its number: the label and the number, as REF shows them (a second number in the line has
     * the line's text before it too, as the reference's own text has it).
     */
    refStarts(rs) {
        let open = '';
        for (const r of rs) {
            const id = r.obj;
            if (id === undefined || !this.refTargets.has(id) || this.isCompound(id) || this.refOpen.has(id) || this.refDone.has(id) || this.marksWritten.has(this.markOf(id).toLowerCase()))
                continue;
            this.refOpen.add(id);
            this.marksWritten.add(this.markOf(id).toLowerCase());
            open += `{\\*\\bkmkstart ${this.markOf(id)}}`;
        }
        return open;
    }
    /** A table's paragraph's bookmarks (moved onto it as a file was read), written just before the table, empty, so links to them still find it. */
    tableMarks(ps) {
        return this.namedMarks(ps).map((m) => `{\\*\\bkmkstart ${rtfText(m)}}{\\*\\bkmkend ${rtfText(m)}}`).join('');
    }
    /** A paragraph's (or a line's) index entries and marked citations: Word's XE and TA fields, with no result, as docx-write writes them (so Update Field finds them for an INDEX or a TOA). */
    markFields(ps) {
        return [...(ps.xe ?? []).map((m) => this.field(xeInstr(m), '')), ...(ps.ta ?? []).map((m) => this.field(taInstr(m), ''))].join('');
    }
    /** A paragraph's bookmarks to write: each name once in the file; an old contents' _Toc mark no link goes to, or one now another heading's (not `own`), left out. */
    namedMarks(ps, own) {
        return (ps.marks ?? []).filter((m) => {
            if (!m || this.marksWritten.has(m.toLowerCase()))
                return false;
            // (a caption mark of this program's own naming, read back from an earlier save: written fresh round the caption where one is pointed at, else not at all, unless a link here goes to it)
            // (or its fallback name, with a count before the number, where a link kept the usual one: ownRefName)
            if (this.ownRefName(m) && !this.usedMarks.has(m.toLowerCase()))
                return false;
            if (m !== own && (this.freshMarks.has(m) || (/^_Toc/i.test(m) && !this.usedMarks.has(m.toLowerCase()))))
                return false;
            this.marksWritten.add(m.toLowerCase());
            return true;
        });
    }
    async runs(rs) {
        let out = '';
        for (let i = 0; i < rs.length;) {
            const r = rs[i];
            if (r.link) {
                // the content of one link (text, and a picture or other object in it), together
                let j = i, result = '';
                for (; j < rs.length && rs[j].link === r.link; j++) {
                    const x = rs[j];
                    result += x.obj !== undefined ? await this.object(x) : this.run(x, rs);
                }
                out += this.hyperlink(r.link, result);
                i = j;
                continue;
            }
            out += r.obj !== undefined ? await this.object(r) : this.run(r, rs);
            i++;
        }
        return out;
    }
    /** Text above or below a table (its title, its footnotes), as paragraphs of their own. */
    async tableText(runs, k = 1, base = 12) {
        let out = '';
        // (a run with no size of its own is at RTF's default, 12 pt: \\fsN is 24 when not given, RTF 1.9.1)
        for (const rs of splitParagraphs(runs))
            out += `\\pard\\plain\\ql ${await this.runs(k === 1 ? rs : rs.map((r) => ({ ...r, size: (r.size ?? base) * k })))}\\par\n`;
        return out;
    }
    async table(tb) {
        // its title above it and its footnotes below it, as Word's writer saves them (at NOTE_SCALE of the size)
        let out = tb.title?.some((r) => r.text) ? await this.tableText(tb.title) : '';
        for (let r = 0; r < tb.rows.length; r++) {
            const row = tb.rows[r];
            let x = 0;
            out += '\\trowd\\trgaph108';
            // merged cells (RTF 1.9.1: \\clmgf / \\clmrg across, \\clvmgf / \\clvmrg down)
            tb.cols.forEach((w, c) => {
                x += w;
                const o = coveringCell(tb, r, c);
                const cell = row[c];
                let merge = '';
                if (o.r === r && o.c === c) {
                    if ((cell?.span ?? 1) > 1)
                        merge += '\\clmgf';
                    if ((cell?.rowSpan ?? 1) > 1)
                        merge += '\\clvmgf';
                }
                else {
                    if (o.c < c)
                        merge += '\\clmrg';
                    else if ((tb.rows[o.r]?.[o.c]?.span ?? 1) > 1)
                        merge += '\\clmgf';
                    if (o.r < r)
                        merge += '\\clvmrg';
                }
                out += `${merge}\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx${twip(x)}`;
            });
            out += '\n';
            for (let c = 0; c < tb.cols.length; c++) {
                const cell = row[c] ?? { runs: [{ text: '' }] };
                const paras = splitParagraphs(cell.runs);
                const ca = docCellAlign(tb, r, c);
                const ps = fitParas(cell.paras, paras.length).map((p) => ({ ...p, align: p.align ?? ca }));
                const at = this.listing(ps);
                const was = this.inCell;
                this.inCell = true;
                try {
                    const groups = lineGroups(ps);
                    for (let k = 0; k < groups.length; k++)
                        out += await this.lines(groups[k], paras, ps, at(groups[k][0]), at, true) + (k < groups.length - 1 ? '\\par ' : '');
                }
                finally {
                    this.inCell = was;
                }
                out += '\\cell ';
            }
            out += '\\row\n';
        }
        // (no \\pard here: every paragraph after the table starts with its own, and one with nothing after it would read back as an empty paragraph before a section break)
        if (tb.notes?.some((r) => r.text))
            out += '\n' + await this.tableText(tb.notes, NOTE_SCALE, tb.size ?? 12);
        return out;
    }
    /**
     * The section's page settings and its headers and footers (RTF 1.9.1, Headers and Footers):
     * \\header and \\footer, or \\headerr and \\footerr for odd pages with \\headerl and \\footerl for
     * even ones (\\facingp, Different Odd & Even Pages), and \\headerf and \\footerf for the first page
     * (\\titlepg, Different First Page, also how a first page goes without its number). A plain one
     * as Word's paragraph: its left, centre and right text at the tab stops, the page number a PAGE field.
     */
    async headersFooters() {
        const t = this.t, hf = t.hf;
        // (written after the body: the first section's page numbers are the document's, not the last section's)
        this.sectFormat = null;
        const { groups, titlepg } = await this.hfGroups(hf, t.page);
        const start = Number.isFinite(hf.start) && hf.start !== 1 ? `\\pgnstarts${Math.round(hf.start)}\\pgnrestart` : '';
        const fmt = t.numFormat && t.numFormat !== 'decimal' ? `\\${PGN_WORDS[t.numFormat]}` : '';
        // (Different Odd & Even Pages is the document's in RTF: on when any section has it)
        const facing = hf.oddEven || t.paras.some((p) => p.section?.hf?.oddEven);
        return `${facing ? '\\facingp' : ''}\\sectd\\headery${twip(t.page.header ?? 36)}\\footery${twip(t.page.footer ?? 36)}${start}${fmt}${titlepg ? '\\titlepg' : ''}${groups.length ? '\n' : ''}${groups.join('\n')}`;
    }
    /**
     * A later section's start (RTF 1.9.1, Section Formatting Properties): \\sectd and how it starts
     * (\\sbknone, \\sbkeven, \\sbkodd, else a new page), its paper and margins (\\pgwsxn ...),
     * its page numbers started again (\\pgnrestart, \\pgnstarts) or carried on (\\pgncont) and their
     * format, and its own headers and footers; a section with none of its own takes the section
     * before's (Word's Link to Previous), with its own Different First Page (\\titlepg).
     */
    async sectionStart(s, sec) {
        const page = sec.page;
        const out = ['\\sectd', s.kind === 'continuous' ? '\\sbknone' : s.kind === 'evenPage' ? '\\sbkeven' : s.kind === 'oddPage' ? '\\sbkodd' : '\\sbkpage'];
        // (always its paper and margins: \\sectd puts the document's back, where a section here without
        // its own takes the section before's)
        out.push(`\\pgwsxn${twip(page.w)}\\pghsxn${twip(page.h)}\\marglsxn${twip(page.left)}\\margrsxn${twip(page.right)}\\margtsxn${twip(page.top)}\\margbsxn${twip(page.bottom)}`);
        if (page.w > page.h)
            out.push('\\lndscpsxn');
        out.push(`\\headery${twip(page.header ?? 36)}\\footery${twip(page.footer ?? 36)}`);
        out.push(s.restart !== undefined && Number.isFinite(s.restart) ? `\\pgnrestart\\pgnstarts${Math.max(0, Math.round(s.restart))}` : '\\pgncont');
        if (s.format && s.format !== 'decimal')
            out.push(`\\${PGN_WORDS[s.format]}`);
        // (its page number fields, in its headers and footers and its text, in its own format)
        this.sectFormat = s.format;
        let groups = [];
        if (s.hf) {
            const got = await this.hfGroups(s.hf, page, true);
            groups = got.groups;
            if (got.titlepg)
                out.push('\\titlepg');
        }
        else {
            if (hasTitlePg(sec.hf))
                out.push('\\titlepg');
            // (a first page of its own, where the one it is linked to shows something else: that alone, the rest still linked)
            if (ownFirstPage(this.secs, sec))
                groups = (await this.hfGroups(sec.hf, page, true, true)).groups;
        }
        return `${out.join('')}${groups.length ? '\n' : ' '}${groups.map((g) => `${g}\n`).join('')}`;
    }
    /**
     * A section's header and footer groups, and whether its first page has its own (\\titlepg). A
     * later section's own (`own`) writes a blank one too: left out, it would be the section before's.
     */
    async hfGroups(hf, page, own = false, firstOnly = false) {
        const t = this.t;
        const textW = Math.max(36, page.w - page.left - page.right);
        const newField = () => {
            const id = Object.keys(t.objects).reduce((m, k) => Math.max(m, Number(k) || 0), 0) + 1;
            t.objects[id] = { kind: 'field', code: 'page' };
            return id;
        };
        const bodyOf = (key, of = hf) => {
            const b = of.bodies?.[key] ?? zonesAsBody(t, of, key, textW, newField);
            return bodyEmpty(b) ? null : b;
        };
        const groups = [];
        // (a first page's empty header still goes in: it is a first page without one)
        const put = async (word, b, always = false) => { if (b || always)
            groups.push(`{\\${word} ${await this.hfBody(b ?? { runs: [{ text: '' }] })}}`); };
        if (!firstOnly)
            for (const kind of ['header', 'footer'])
                await put(hf.oddEven ? `${kind}r` : kind, bodyOf(kind), own);
        let titlepg = false;
        if (hf.firstPage) {
            titlepg = true;
            for (const kind of ['header', 'footer'])
                await put(`${kind}f`, bodyOf(kind === 'header' ? 'firstHeader' : 'firstFooter'), true);
        }
        else if (!hf.onFirst && hf.numbers !== 'none') {
            // the first page as the others, without its number
            titlepg = true;
            for (const kind of ['header', 'footer']) {
                // (a formatted one without its page number fields, as such a first page shows it here)
                const own = hf.bodies?.[kind];
                const b = own ? withoutPageFields(own, t.objects) : bodyFromZones(zonesFor(hf, kind), -1, hf.prefix ?? '', plainLook(t), textW, newField);
                const whole = this.t;
                if (own)
                    this.t = boxesWithoutPageFields(whole, own);
                try {
                    await put(`${kind}f`, bodyEmpty(b) ? null : b, true);
                }
                finally {
                    this.t = whole;
                }
            }
        }
        // (a first page header and footer kept without Different First Page, as Word keeps them: a section linked to
        // this one may show them. A later section's blank ones too, or it would have those of a section before)
        if (!titlepg && (hasFirst(hf) || (own && this.secs.some((x) => hasTitlePg(x.hf) || hasFirst(x.hf))))) {
            // (as those show it: without this section's page number)
            const kept = { ...hf, onFirst: false };
            for (const kind of ['header', 'footer'])
                await put(`${kind}f`, bodyOf(kind === 'header' ? 'firstHeader' : 'firstFooter', kept), true);
        }
        if (hf.oddEven && !firstOnly)
            for (const kind of ['header', 'footer'])
                await put(`${kind}l`, bodyOf(kind === 'header' ? 'evenHeader' : 'evenFooter'), own);
        return { groups, titlepg };
    }
    /** A header's or footer's paragraphs (and tables), each ended. */
    async hfBody(b) {
        // (a note or a text box can't be in one here)
        this.nested++;
        try {
            const runsOf = splitParagraphs(b.runs);
            // (as they are: a plain one's no space after is its own, not Normal's)
            const paras = Array.from({ length: runsOf.length }, (_, i) => b.paras?.[i] ?? {});
            const at = this.listing(paras);
            let out = '';
            let afterTable = false;
            for (let p = 0; p < runsOf.length; p++) {
                const rs = runsOf[p], li = at(p);
                const only = rs.filter((r) => r.text);
                const tb = only.length === 1 && only[0].obj !== undefined ? this.t.objects[only[0].obj] : undefined;
                if (tb?.kind === 'table') {
                    out += (afterTable ? TABLE_GAP : '') + this.tableMarks(paras[p]) + await this.table(tb.table);
                    afterTable = true;
                    continue;
                }
                afterTable = false;
                out += `${await this.paragraph(paras[p], rs, li)}\\par `;
            }
            return out;
        }
        finally {
            this.nested--;
        }
    }
    async body() {
        const t = this.t;
        const runsOf = splitParagraphs(t.runs);
        const own = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
        // a line after a line break (Shift+Enter) that looks otherwise than the one above is a paragraph of its own here, with no space above it
        const paras = laidParas(own);
        let out = '';
        let afterTable = false;
        // each item's list, and its number or bullet as shown here (levels, Start At, restarts, numbering schemes)
        const at = this.listing(paras);
        const tableAt = (p) => {
            const only = (runsOf[p] ?? []).filter((r) => r.text);
            const tb = only.length === 1 && only[0].obj !== undefined ? t.objects[only[0].obj] : undefined;
            return tb?.kind === 'table' ? tb : null;
        };
        // a heading a contents or a link goes to: the bookmark its link names, round it
        const ownOf = (p) => this.tocTargets.has(p) ? tocMark(p) : undefined;
        // each later section's start: the paragraph before it ends with \\sect in place of \\par (a
        // table before it, with \\sect after it), then the section's own settings
        const secs = this.secs;
        for (const g of lineGroups(own, (p) => !!tableAt(p))) {
            const p = g[0];
            const sec = p > 0 ? secs.find((x) => x.index > 0 && x.first === p) : undefined;
            const brk = sec ? paras[p].section ?? own[p].section : undefined;
            if (sec && brk) {
                if (out.endsWith('\\par\n'))
                    out = out.slice(0, -'\\par\n'.length);
                out += `\\sect\n${await this.sectionStart(brk, sec)}`;
            }
            const li = at(p);
            // a table is a paragraph of its own
            const tb = tableAt(p);
            if (tb) {
                out += (afterTable && !brk ? TABLE_GAP : '') + this.tableMarks(paras[p]) + await this.table(tb.table);
                afterTable = true;
                continue;
            }
            afterTable = false;
            out += `${await this.lines(g, runsOf, paras, li, at, false, false, ownOf)}\\par\n`;
        }
        return out;
    }
    /**
     * One paragraph with its lines (a group of lineGroups): the first paragraph's start and text, then
     * each line after it after a line break (RTF 1.9.1, Special Characters: \\line), with its own
     * bookmarks. The paragraph keeps the space below its last line. `at` is called for each line, in order.
     * `ownOf`: a line's own contents bookmark (tocMark), first among its marks.
     */
    async lines(g, runsOf, paras, li, at, inTable = false, box = false, ownOf) {
        // (first, so no other paragraph's old mark of that name comes before it)
        const withOwn = (q) => {
            const own = ownOf?.(q);
            return [own ? { ...paras[q], marks: [own, ...(paras[q].marks ?? []).filter((m) => m !== own)] } : paras[q], own];
        };
        const [first, own] = withOwn(g[0]);
        const last = paras[g[g.length - 1]];
        const ps = g.length > 1 ? { ...first, spaceAfter: last.spaceAfter } : first;
        let out = await this.paragraph(ps, runsOf[g[0]] ?? [], li, inTable, box, own);
        for (const q of g.slice(1)) {
            at(q);
            const [qs, qOwn] = withOwn(q);
            const named = this.namedMarks(qs, qOwn);
            // (each line's own index entries and marked citations too, as paragraph() writes the first's)
            out += '\\line ' + named.map((m) => `{\\*\\bkmkstart ${rtfText(m)}}`).join('') + this.markFields(qs) + this.refStarts(runsOf[q] ?? []) + await this.runs(runsOf[q] ?? []) + named.map((m) => `{\\*\\bkmkend ${rtfText(m)}}`).join('');
        }
        return out;
    }
}

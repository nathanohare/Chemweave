// Old Word documents (.doc, Word 97 to 2003), opened in Document mode as Microsoft publishes the
// format ([MS-DOC]): the text from the piece table, its character formatting (fonts, sizes,
// bold, italic, underline, strikethrough, sub- and superscripts, colours) and paragraph
// formatting (alignment, indents, spacing, headings by their built-in styles, lists, page
// breaks), tables, links and footnotes. Pictures and drawn shapes are left out (said so), and
// fields show the text Word last showed. Saving writes .docx.
import * as rt from '../richtext';
import { cfbStreams, isCfb } from './cfb';
import { DocBuilder, fromCp1252, headingId } from './doc-build';
import { maxOf, pushAll } from './min-max';
import { hyperlinkParts } from './field-link';
import { linkFromTarget } from '../links';
import { tableColumnLimit, wideTableNote } from '../table';
import { LIST_SCHEMES, ListCounter, ownSchemeId, paraCount } from '../text/paragraphs';
import { trimEndNewlines } from '../text/space-runs';
export { isDoc } from './doc-sniff';
/** Word's 16 standard colours (ico), by index. */
const ICO = [undefined, '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0'];
/** A sprm's operand size (its spra, the top 3 bits, says; a variable one gives its own). */
function sprmSize(sprm, b, at) {
    switch (sprm >> 13) {
        case 0:
        case 1: return 1;
        case 2:
        case 4:
        case 5: return 2;
        case 3: return 4;
        case 7: return 3;
        default:
            // sprmTDefTable and sprmTDefTable10 give their size in two bytes (one more than the rest)
            if (sprm === 0xd608 || sprm === 0xd606)
                return 2 + (b[at] | (b[at + 1] << 8)) - 1;
            // sprmPChgTabs: a size of 255 means it is worked out from its parts
            if (sprm === 0xc615 && b[at] === 255) {
                const del = b[at + 1];
                const add = b[at + 2 + del * 4];
                return 1 + 1 + del * 4 + 1 + add * 3;
            }
            return 1 + b[at];
    }
}
/** Each sprm in a list of them (a grpprl): its code and where its operand starts. */
function* sprms(b, from, to) {
    let at = from;
    while (at + 2 <= to) {
        const sprm = b[at] | (b[at + 1] << 8);
        at += 2;
        const n = sprmSize(sprm, b, at);
        // (`to` is where the list ends, not its last byte: an operand that runs past it is the next record's;
        // one past the stream's end gives no size at all)
        if (!(at + n <= to))
            return;
        yield [sprm, at];
        at += n;
    }
}
/** The properties that are set (a sprm read sets its own; the others stay as the style has them). */
const defined = (c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
/**
 * A toggle's operand ([MS-DOC] 2.9.320 ToggleOperand): 0 off, 1 on, 0x80 the same as the style
 * (left unset), 0x81 the opposite of the style (noted in `flip`, worked out against the style).
 */
function toggle(c, k, v) {
    c.flip = c.flip?.filter((x) => x !== k);
    if (!c.flip?.length)
        delete c.flip;
    if (v === 0x81) {
        c[k] = undefined;
        (c.flip ??= []).push(k);
    }
    else
        c[k] = v === 0 ? false : v === 1 ? true : undefined;
}
/** Formatting set over what it is set on: its own values, and its 0x81 toggles the opposite of what is below. */
function overlay(base, own) {
    const out = { ...base, ...defined(own) };
    delete out.flip;
    for (const k of own.flip ?? [])
        out[k] = !base[k];
    return out;
}
function readChp(b, from, to) {
    const c = {};
    const i16 = (at) => ((b[at] | (b[at + 1] << 8)) << 16) >> 16;
    for (const [s, at] of sprms(b, from, to)) {
        switch (s) {
            case 0x0835:
                toggle(c, 'bold', b[at]);
                break;
            case 0x0836:
                toggle(c, 'italic', b[at]);
                break;
            case 0x0837:
            case 0x2a53:
                toggle(c, 'strike', b[at]);
                break;
            case 0x083a:
                toggle(c, 'smallCaps', b[at]);
                break;
            case 0x083b:
                toggle(c, 'allCaps', b[at]);
                break;
            case 0x083c:
                toggle(c, 'hidden', b[at]);
                break;
            case 0x0800:
                c.deleted = !!b[at];
                break;
            case 0x0855:
                c.special = !!b[at];
                break;
            case 0x2a3e:
                c.underline = b[at] !== 0;
                break;
            case 0x4a43:
                c.size = (b[at] | (b[at + 1] << 8)) / 2;
                break;
            case 0x2a48:
                c.sup = b[at] === 1;
                c.sub = b[at] === 2;
                break;
            case 0x2a42:
                c.color = ICO[b[at]];
                break;
            case 0x6870:
                c.color = b[at + 3] === 0xff ? undefined : `#${[b[at], b[at + 1], b[at + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
                break;
            case 0x4a4f:
                c.font = i16(at);
                break;
            case 0x2a0c:
                c.highlight = ICO[b[at]];
                break;
            case 0x4a30:
                c.istd = b[at] | (b[at + 1] << 8);
                break;
        }
    }
    return c;
}
function readPap(b, from, to) {
    const p = {};
    const u16 = (at) => b[at] | (b[at + 1] << 8);
    const i16 = (at) => (u16(at) << 16) >> 16;
    const tw = (v) => v / 20;
    if (to - from >= 2)
        p.istd = u16(from);
    for (const [s, at] of sprms(b, from + 2, to)) {
        switch (s) {
            case 0x2403:
            case 0x2461:
                p.align = [undefined, 'center', 'right', 'justify'][b[at]] ?? undefined;
                break;
            case 0xa413:
                p.spaceBefore = tw(u16(at));
                break;
            case 0xa414:
                p.spaceAfter = tw(u16(at));
                break;
            case 0x840f:
            case 0x845e:
                p.indent = tw(i16(at));
                break;
            case 0x8411:
            case 0x8460:
                p.firstLine = tw(i16(at));
                break;
            case 0x840e:
            case 0x845d:
                p.indentRight = tw(i16(at));
                break;
            case 0x6412: {
                const dya = i16(at), mult = i16(at + 2);
                if (mult)
                    p.line = Math.round((dya / 240) * 100) / 100;
                else {
                    p.linePt = Math.abs(dya) / 20;
                    p.lineRule = dya < 0 ? 'exact' : 'atLeast';
                }
                break;
            }
            case 0x2416:
                p.inTable = !!b[at];
                break;
            case 0x2417:
                p.rowEnd = !!b[at];
                break;
            case 0x244b:
                p.inTable = p.inTable || !!b[at];
                break;
            case 0x244c:
                p.rowEnd = p.rowEnd || !!b[at];
                break;
            case 0x2407:
                p.pageBreak = !!b[at];
                break;
            case 0x2640:
                p.outline = b[at];
                break;
            // (ilfo is signed: 0 or below, such as -2047 for numbering taken off, is no list)
            case 0x460b:
                p.list = i16(at) > 0;
                if (p.list)
                    p.ilfo = i16(at);
                else
                    delete p.ilfo;
                break;
            case 0x260a:
                p.level = b[at];
                break;
            case 0xd608: {
                // the table's cell edges (twips), with this row's end
                // (itcMac, the number of cells, held to the edges the sprm's own length (cb, [MS-DOC]
                // 2.9.312 TDefTableOperand) has room for: a damaged count would read past it into the next
                // sprm or the file's end)
                const end = Math.min(to, at + 2 + (b[at] | (b[at + 1] << 8)) - 1);
                const n = Math.max(0, Math.min(b[at + 2] ?? 0, Math.floor((end - (at + 3)) / 2) - 1));
                const xs = [];
                for (let k = 0; k <= n; k++)
                    xs.push(i16(at + 3 + 2 * k));
                p.cols = xs.slice(1).map((x, k) => Math.max(12, tw(x - xs[k])));
                break;
            }
        }
    }
    return p;
}
function lookup(runs, fc) {
    let lo = 0, hi = runs.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = runs[mid];
        if (fc < r.from)
            hi = mid - 1;
        else if (fc >= r.to)
            lo = mid + 1;
        else
            return r.v;
    }
    return undefined;
}
/** No formatting of its own (one object, so what is worked out from it is kept once). */
const NO_CHP = {};
/** Word's number format for a bullet ([MS-DOC] 2.9.? MSONFC: msonfcBullet, 0x17); 0xFF is no number at all. */
const NFC_BULLET = 0x17, NFC_NONE = 0xff;
/** A level's number format here, from Word's nfc ([MS-DOC] MSONFC: 0 Arabic, 1 and 2 upper and lower Roman, 3 and 4 upper and lower letters); any other is shown in Arabic numbers. */
const NFC_FORMAT = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter' };
/**
 * The multilevel scheme a numbered list's levels make (its id, as docx-read's schemeFor works it
 * out): one of the library's when the levels' formats and number text are its, else the list's own
 * (kept in its id) with the levels' formats; none when it is the usual 1. a. i.
 */
function schemeOfLevels(levels, at) {
    // (a level with no number placeholder in its text isn't one that can be worked out: the usual 1. a. i.)
    if (!levels[at]?.text.includes('%'))
        return {};
    const fmtOf = (l) => (l.nfc === NFC_BULLET || l.nfc === NFC_NONE ? null : NFC_FORMAT[l.nfc] ?? 'decimal');
    const same = (l, i, sc) => !!l && fmtOf(l) === sc.levels[i].fmt && l.text === sc.levels[i].text;
    const fits = LIST_SCHEMES.filter((sc) => same(levels[at], at, sc));
    const whole = fits.find((sc) => levels.every((l, i) => !fmtOf(l) || i > 8 || same(l, i, sc)));
    let id = whole?.id;
    if (id === undefined && levels[at] && fmtOf(levels[at])) {
        id = ownSchemeId(LIST_SCHEMES[0].levels.map((d, i) => { const l = levels[i], f = l && fmtOf(l); return l && f && l.text.includes('%') ? { fmt: f, text: l.text } : d; }));
    }
    id ??= fits[0]?.id;
    return id ? { scheme: id } : {};
}
/** The most fields kept open at once; a field begun deeper is read flat (its text is its enclosing field's), as the ODT reader caps its nesting. */
const MAX_FIELD_DEPTH = 64;
/**
 * The fields being read in a stretch of text ([MS-DOC] 2.4.1 fields: begin 0x13, separator 0x14, end 0x15). The
 * innermost field still in its instruction, and the innermost link, are kept as stacks of their own, so each character
 * costs the same however many fields are open (a file of thousands of fields that never end is not slow to read).
 * What a field met in an outer field's instruction shows is part of that instruction, not text.
 */
class FieldStack {
    all = [];
    /** The fields still in their instruction, and those that are links, in the order of the nesting. */
    codes = [];
    links = [];
    /** Fields begun past the cap, not kept: their ends and separators are matched to them first; each is true while still in its instruction. */
    flatCode = [];
    /** How many of those are still in their instruction (what is read then is that instruction, not text). */
    flatInCode = 0;
    /** Where the instruction of a field past the cap is read to and dropped. */
    sink = { inCode: true, code: '' };
    get flat() { return this.flatCode.length; }
    get length() { return this.all.length + this.flat; }
    begin() {
        if (this.all.length >= MAX_FIELD_DEPTH) {
            this.flatCode.push(true);
            this.flatInCode++;
            return;
        }
        const f = { inCode: true, code: '' };
        this.all.push(f);
        this.codes.push(f);
    }
    separate() {
        if (this.flat) {
            if (this.flatCode[this.flat - 1]) {
                this.flatCode[this.flat - 1] = false;
                this.flatInCode--;
            }
            return;
        }
        const f = this.all[this.all.length - 1];
        if (!f || !f.inCode)
            return;
        f.inCode = false;
        this.codes.pop();
        f.link = hyperlinkOf(f.code);
        if (f.link)
            this.links.push(f);
    }
    end() {
        if (this.flat) {
            if (this.flatCode.pop())
                this.flatInCode--;
            return;
        }
        const f = this.all.pop();
        if (!f)
            return;
        if (f.inCode)
            this.codes.pop();
        if (this.links[this.links.length - 1] === f)
            this.links.pop();
    }
    /** Text read now is part of this field's instruction (the innermost field still in its code), or none. */
    code() {
        if (this.flatInCode) {
            this.sink.code = '';
            return this.sink;
        }
        return this.codes[this.codes.length - 1];
    }
    /** The link the text read now is in, if any. */
    link() { return this.links[this.links.length - 1]?.link; }
}
/**
 * Bookmarks kept on paragraphs: those named by people, and Word's hidden ones (_Toc..., _Ref...: a name starting
 * with an underscore, [MS-DOC] SttbfBkmk) only where a link here goes to them, as docx-read does.
 */
function keepUsedMarks(t) {
    const used = new Set();
    const note = (runs) => { for (const r of runs)
        if (r.link?.startsWith('#'))
            used.add(r.link.slice(1).toLowerCase()); };
    note(t.runs);
    for (const o of Object.values(t.objects)) {
        if (o.kind === 'note' || o.kind === 'textbox')
            note(o.runs);
        if (o.kind === 'table')
            for (const row of o.table.rows)
                for (const c of row)
                    note(c.runs);
    }
    const keep = (p) => {
        if (!p?.marks)
            return p;
        const marks = p.marks.filter((m) => !m.startsWith('_') || used.has(m.toLowerCase()));
        const { marks: _m, ...rest } = p;
        return marks.length ? { ...rest, marks } : rest;
    };
    t.paras = t.paras.map(keep);
    for (const o of Object.values(t.objects)) {
        if (o.kind === 'table')
            for (const row of o.table.rows)
                for (const c of row)
                    if (c.paras)
                        c.paras = c.paras.map(keep);
    }
}
class DocReader {
    wd;
    tbl;
    warnings = new Set();
    b = new DocBuilder();
    fonts = [];
    /** Each style's built-in identifier (sti: 1 to 9 the headings), by its index. */
    sti = [];
    /** Each style's own character formatting and the style it is based on, by its index. */
    styleChp = [];
    /** Character formatting each style gives its text, worked out through the styles it is based on. */
    resolved = new Map();
    /** The font text has when nothing says otherwise (the stylesheet's default). */
    defaultFont;
    /** The lists (PlfLst), by their list id, each as its levels; and the list overrides (PlfLfo) the paragraphs name (ilfo, from 1). */
    lists = new Map();
    overrides = [];
    /** The numbers the paragraphs of each list have had, by level, as Word counts them (a list goes on past plain paragraphs). */
    wordCount = new Map();
    /** The levels of each list override (ilfo:level) that it has started again already. */
    lfoBegun = new Set();
    /** The numbers as the reader's own list counting gives them, to tell where Word's differ (a list starting at another number, or again). */
    counter = new ListCounter();
    /** A list paragraph was cut at a page break: its second part goes on in the same item. */
    cutList = null;
    constructor(streams) {
        this.wd = streams.get('WordDocument');
        const flags = this.u16(this.wd, 0x0a);
        if (this.u16(this.wd, 0) !== 0xa5ec)
            throw new Error('This is not a Word document.');
        if (flags & 0x0100)
            throw new Error('This document is protected with a password. Open it in Word, take the password off, and save it again.');
        const tbl = streams.get(flags & 0x0200 ? '1Table' : '0Table');
        if (!tbl)
            throw new Error('This Word document is damaged (it has no table stream).');
        this.tbl = tbl;
    }
    u16(b, at) { return at + 2 <= b.length ? b[at] | (b[at + 1] << 8) : 0; }
    u32(b, at) { return at + 4 <= b.length ? (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0 : 0; }
    read() {
        const wd = this.wd;
        const csw = this.u16(wd, 32);
        const lw = 34 + csw * 2 + 2;
        const cslw = this.u16(wd, lw - 2);
        const ccpText = this.u32(wd, lw + 12), ccpFtn = this.u32(wd, lw + 16);
        // what is in the other stories (comments, endnotes, text boxes, [MS-DOC] 2.5.4 FibRgLw97: ccpAtn at 28, ccpEdn at 32,
        // ccpTxbx at 36, ccpHdrTxbx at 40) isn't read: said, not dropped unsaid
        // (each only where the FIB's list of counts reaches it: cslw is 22 in Word 97 and later)
        const ccp = (byte) => (cslw > byte / 4 ? this.u32(wd, lw + byte) : 0);
        if (ccp(32) > 0)
            this.warnings.add('Endnotes were left out: open the file in Word and save it as .docx to keep them.');
        if (ccp(28) > 0)
            this.warnings.add('Comments were left out: open the file in Word and save it as .docx to keep them.');
        if (ccp(36) > 0 || ccp(40) > 0)
            this.warnings.add('Text boxes were left out: open the file in Word and save it as .docx to keep them.');
        const ccpHdd = ccp(20);
        const fcl = lw + cslw * 4 + 2;
        const fcLcb = (k) => ({ fc: this.u32(wd, fcl + 8 * k), lcb: this.u32(wd, fcl + 8 * k + 4) });
        this.readFonts(fcLcb(15));
        this.readStyles(fcLcb(1));
        // (fcPlfLst and fcPlfLfo: FibRgFcLcb97 entries 73 and 74, [MS-DOC] 2.5.6)
        this.readLists(fcLcb(73), fcLcb(74));
        // (the header document follows the footnote document: read as far as its stories are looked at, for the headers' note)
        const chars = this.pieces(fcLcb(33), ccpText + ccpFtn + ccpHdd);
        if (this.hasHeaders(fcLcb(11), chars, ccpText + ccpFtn, ccpHdd))
            this.warnings.add('Headers and footers were left out: open the file in Word and save it as .docx to keep them.');
        const chp = this.bins(fcLcb(12), (b, from, to) => readChp(b, from, to), 'chp');
        const pap = this.bins(fcLcb(13), (b, from, to) => readPap(b, from, to), 'pap');
        const notes = this.footnotes(fcLcb(2), fcLcb(3), ccpText, ccpFtn, chars, chp, pap);
        // (SttbfBkmk, PlcfBkf: FibRgFcLcb97 entries 21 and 22, [MS-DOC] 2.5.6, as the example of a bookmark there shows them at 0x142 and 0x14A)
        this.text(chars.slice(0, ccpText), chp, pap, notes, this.bookmarks(fcLcb(21), fcLcb(22), ccpText));
        const doc = this.b.finish();
        keepUsedMarks(doc);
        return { doc, warnings: [...this.warnings] };
    }
    /**
     * The bookmarks of the text, by the character each starts at: the names of SttbfBkmk ([MS-DOC] SttbfBkmk: an STTB of
     * extended characters, fExtend 0xFFFF, cData, cbExtra 0, then each name as its length and UTF-16 characters, 1 to 40 of them)
     * and the starts of PlcfBkf (2.8.10: the character positions of the starts, one more than there are bookmarks, then an FBKF of
     * 4 bytes for each). The nth name belongs to the nth start (the example of a bookmark in [MS-DOC], "parallel to the SttbfBkmk").
     * Only a start inside the text itself counts; a name met again is the first one's.
     */
    bookmarks(names, starts, ccpText) {
        const out = new Map();
        const t = this.tbl;
        if (names.lcb < 6 || names.fc + 6 > t.length || starts.lcb < 12 || starts.fc + 12 > t.length)
            return out;
        if (this.u16(t, names.fc) !== 0xffff)
            return out;
        const count = Math.min(this.u16(t, names.fc + 2), 0x3ffc);
        const end = Math.min(t.length, names.fc + names.lcb);
        // (a name is its length then its characters; a cbExtra other than 0 isn't one of these tables)
        if (this.u16(t, names.fc + 4) !== 0)
            return out;
        const startsEnd = Math.min(t.length, starts.fc + starts.lcb);
        const n = Math.floor((startsEnd - starts.fc - 4) / 8);
        const seen = new Set();
        let at = names.fc + 6;
        for (let i = 0; i < count && i < n && at + 2 <= end; i++) {
            const cch = this.u16(t, at);
            at += 2;
            if (at + 2 * cch > end)
                break;
            let name = '';
            for (let k = 0; k < Math.min(cch, 40); k++)
                name += String.fromCharCode(this.u16(t, at + 2 * k));
            at += 2 * cch;
            const cp = this.u32(t, starts.fc + 4 * i);
            if (!name || seen.has(name) || cp >= ccpText)
                continue;
            seen.add(name);
            const list = out.get(cp);
            if (list)
                list.push(name);
            else
                out.set(cp, [name]);
        }
        return out;
    }
    /**
     * Whether the file has a header or footer with something in it. The header document ([MS-DOC] Headers) holds
     * more than headers and footers: its first six stories are the footnote and endnote separators (the count of
     * its characters, FibRgLw97.ccpHdd, is not zero for a file with a footnote), and a header's story can be empty
     * or only a paragraph. PlcfHdd (FibRgFcLcb97 entry 11, fcPlcfHdd and lcbPlcfHdd, 2.5.5) gives where each
     * story starts, as characters from the start of the header document: every one but the last two starts a story,
     * which ends where the next starts; a story with content ends with a paragraph mark that is not part of it.
     * The stories after the sixth are the headers and footers, six for each section.
     */
    hasHeaders({ fc, lcb }, chars, base, ccpHdd) {
        if (ccpHdd <= 0 || lcb < 8 || fc + 8 > this.tbl.length)
            return false;
        const n = Math.floor(Math.min(lcb, this.tbl.length - fc) / 4);
        const cp = (i) => this.u32(this.tbl, fc + 4 * i);
        // (a damaged file can give any numbers: only the characters there are, none looked at twice over, and not the guard mark at a story's end)
        const end = Math.min(ccpHdd, chars.length - base);
        let budget = Math.max(0, end);
        for (let k = 6; k < n - 2; k++) {
            const from = cp(k), to = Math.min(cp(k + 1), end);
            for (let c = from; c < to - 1 && budget-- > 0; c++)
                if (chars[base + c].ch !== '\r')
                    return true;
        }
        return false;
    }
    /** A level (LVL: its LVLF, the paragraph and character properties, and its number text) at `at`, with how many bytes it takes; null past the stream. */
    level(at) {
        const t = this.tbl;
        if (at + 28 > t.length)
            return null;
        // LVLF ([MS-DOC] 2.9.151): iStartAt (4 bytes), nfc (1) ... cbGrpprlChpx at 24, cbGrpprlPapx at 25
        // (a start from 0 to 32767, as Word's own limits: iStartAt is a signed 32-bit number, and a damaged file can give any)
        const start = Math.max(0, Math.min(32767, this.u32(t, at) | 0));
        const nfc = t[at + 4];
        const body = 28 + t[at + 24] + t[at + 25];
        const cch = this.u16(t, at + body);
        // the number text (xst): its characters 0 to 8 stand for the numbers of levels 1 to 9
        let text = '';
        for (let k = 0; k < Math.min(cch, 64); k++) {
            const c = this.u16(t, at + body + 2 + 2 * k);
            text += c < 9 ? `%${c + 1}` : String.fromCharCode(c);
        }
        return { lvl: { start, nfc, text }, size: body + 2 + 2 * cch };
    }
    /**
     * The lists and their overrides, for telling a numbered list from a bulleted one and where each
     * starts. PlfLst ([MS-DOC] 2.9.? ): a count, a LSTF (28 bytes: its list id and whether it has one
     * level or nine) for each list, then their LVLs one after another; PlfLfo: a count, a LFO (16
     * bytes: the list id and the number of level overrides) for each override, then each one's LFOData.
     */
    readLists(lst, lfo) {
        const t = this.tbl;
        if (lst.lcb >= 2 && lst.fc + 2 <= t.length) {
            const count = Math.min(this.u16(t, lst.fc), Math.floor((Math.min(lst.lcb, t.length - lst.fc) - 2) / 28));
            let at = lst.fc + 2 + 28 * count;
            for (let i = 0; i < count; i++) {
                const lsid = this.u32(t, lst.fc + 2 + 28 * i);
                // (fSimpleList: the list has one level, not nine)
                const n = t[lst.fc + 2 + 28 * i + 26] & 1 ? 1 : 9;
                const levels = [];
                for (let k = 0; k < n; k++) {
                    const got = this.level(at);
                    if (!got)
                        break;
                    levels.push(got.lvl);
                    at += got.size;
                }
                if (levels.length)
                    this.lists.set(lsid, levels);
            }
        }
        if (lfo.lcb >= 4 && lfo.fc + 4 <= t.length) {
            const count = Math.min(this.u32(t, lfo.fc), Math.floor((Math.min(lfo.lcb, t.length - lfo.fc) - 4) / 16));
            let at = lfo.fc + 4 + 16 * count;
            for (let i = 0; i < count; i++) {
                const base = lfo.fc + 4 + 16 * i;
                const o = { lsid: this.u32(t, base), levels: new Map() };
                this.overrides.push(o);
                // LFOData: a cp (4 bytes), then one LFOLVL for each level overridden: iStartAt (4 bytes), then
                // iLvl (4 bits), fStartAt and fFormatting (flags in the next 4 bytes), and a LVL when fFormatting is set
                const n = t[base + 12];
                at += 4;
                for (let k = 0; k < n && at + 8 <= t.length; k++) {
                    const start = Math.max(0, Math.min(32767, this.u32(t, at) | 0)), flags = this.u32(t, at + 4);
                    at += 8;
                    const entry = {};
                    if (flags & 0x10)
                        entry.start = start;
                    if (flags & 0x20) {
                        const got = this.level(at);
                        if (!got)
                            break;
                        entry.lvl = got.lvl;
                        at += got.size;
                    }
                    o.levels.set(flags & 0x0f, entry);
                }
            }
        }
    }
    /**
     * A list paragraph's kind (a bullet, or a number in any format) and the number Word gives it, as
     * Word counts: from the level's start (or the override's), one more than the paragraph before it at
     * that level, the levels below starting again. A list override that starts a level again counts apart
     * from the list's other paragraphs. Null for a list the file doesn't describe (shown as bullets).
     */
    listItem(p) {
        const o = p.ilfo !== undefined ? this.overrides[p.ilfo - 1] : undefined;
        const levels = o ? this.lists.get(o.lsid) : undefined;
        if (!o || !levels)
            return null;
        const level = Math.max(0, Math.min(8, p.level ?? 0));
        const over = o.levels.get(level);
        const lvl = over?.lvl ?? levels[Math.min(level, levels.length - 1)];
        if (lvl.nfc === NFC_BULLET)
            return { kind: 'bullet', level, want: 0 };
        // (no number at all: a paragraph that is indented as a list item is, with nothing in front of it)
        if (lvl.nfc === NFC_NONE)
            return { kind: 'none', level, want: 0 };
        // (the list's paragraphs count on together, whichever override they name; an override starts again
        // only the levels its LFOLVL says so for, fStartAt, from iStartAt, where it is first used at that level:
        // [MS-DOC] 2.9.133 LFOLVL; a level it only reformats, fFormatting, counts on with the list)
        const key = `lst${o.lsid}`;
        const seen = this.wordCount.get(key) ?? [];
        const begins = over?.start !== undefined && !this.lfoBegun.has(`${p.ilfo}:${level}`);
        if (begins)
            this.lfoBegun.add(`${p.ilfo}:${level}`);
        const want = begins ? over.start : seen[level] === undefined ? lvl.start : seen[level] + 1;
        seen[level] = want;
        seen.length = level + 1;
        this.wordCount.set(key, seen);
        return { kind: 'number', level, want, ...schemeOfLevels(levels.map((l, i) => (o.levels.get(i)?.lvl ?? l)), Math.min(level, levels.length - 1)) };
    }
    readFonts({ fc, lcb }) {
        const t = this.tbl;
        if (!lcb)
            return;
        let at = fc;
        let count = this.u16(t, at);
        at += 2;
        if (count === 0xffff) {
            count = this.u16(t, at);
            at += 2;
        }
        at += 2; // cbExtra
        for (let i = 0; i < count && at < fc + lcb; i++) {
            const cb = t[at];
            const start = at + 1 + 39;
            let name = '';
            for (let k = start; k + 1 < at + 1 + cb; k += 2) {
                const c = this.u16(t, k);
                if (!c)
                    break;
                name += String.fromCharCode(c);
            }
            this.fonts.push(name);
            at += 1 + cb;
        }
    }
    readStyles({ fc, lcb }) {
        const t = this.tbl;
        if (!lcb)
            return;
        const cbStshi = this.u16(t, fc);
        const cstd = this.u16(t, fc + 2);
        // the STD's fixed part: 10 bytes (Word 97), 18 from Word 2000 on
        const cbBase = this.u16(t, fc + 4) || 10;
        // the default fonts (rgftcStandardChpStsh): the first, for Latin text
        if (cbStshi >= 14)
            this.defaultFont = this.u16(t, fc + 2 + 12);
        let at = fc + 2 + cbStshi;
        for (let i = 0; i < cstd && at < fc + lcb; i++) {
            const cb = this.u16(t, at);
            at += 2;
            this.sti.push(cb ? this.u16(t, at) & 0x0fff : 0x0ffe);
            this.styleChp.push(cb ? this.styleFormatting(at, cb, cbBase) : { base: 0x0fff, chp: {} });
            at += cb;
        }
    }
    /** A style's own character formatting (its UpxChpx), and the style it is based on. */
    styleFormatting(at, cb, cbBase) {
        const t = this.tbl, end = at + cb;
        const stk = this.u16(t, at + 2) & 0x000f;
        const base = this.u16(t, at + 2) >> 4;
        const cupx = this.u16(t, at + 4) & 0x000f;
        let p = at + cbBase;
        if (p + 2 > end)
            return { base, chp: {} };
        // the name: its length, then that many UTF-16 characters and a 0
        p += 2 + 2 * this.u16(t, p) + 2;
        // paragraph styles: the paragraph's then the characters' formatting; character styles: the characters'
        const chpx = stk === 1 ? 1 : stk === 2 ? 0 : -1;
        let list;
        for (let k = 0; k < cupx && p + 2 <= end; k++) {
            const n = this.u16(t, p);
            // a paragraph style's list ([MS-DOC] 2.9.325 UpxPapx: its istd, then its sprms; sprmPIlfo and sprmPIlvl):
            // a List Number or numbered heading style numbers the paragraphs in it that name no list of their own
            if (stk === 1 && k === 0 && n >= 2) {
                const pap = readPap(t, p + 2, Math.min(end, p + 2 + n));
                if (pap.ilfo !== undefined || pap.level !== undefined || pap.list === false)
                    list = { ...(pap.ilfo !== undefined ? { ilfo: pap.ilfo } : {}), ...(pap.level !== undefined ? { level: pap.level } : {}), ...(pap.list === false ? { off: true } : {}) };
            }
            if (k === chpx)
                return { base, chp: readChp(t, p + 2, Math.min(end, p + 2 + n)), ...(list ? { list } : {}) };
            p += 2 + n + (n % 2);
        }
        return { base, chp: {}, ...(list ? { list } : {}) };
    }
    /** The list a paragraph style (and the styles it is based on) puts its paragraphs in, if any: its list override (ilfo) and level. */
    styleList(istd, depth = 0) {
        if (istd === undefined || istd >= this.styleChp.length || depth > 10)
            return null;
        const s = this.styleChp[istd];
        if (s.list?.off)
            return null;
        const up = s.base !== 0x0fff && s.base !== istd ? this.styleList(s.base, depth + 1) : null;
        if (!s.list && !up)
            return null;
        return { ...up, ...s.list };
    }
    /** A paragraph's properties with its style's list, when it names none of its own (nor takes numbering off). */
    withStyleList(p) {
        if (p.list !== undefined)
            return p;
        const l = this.styleList(p.istd);
        if (!l?.ilfo)
            return p;
        return { ...p, list: true, ilfo: l.ilfo, ...(p.level === undefined && l.level !== undefined ? { level: l.level } : {}) };
    }
    /** The character formatting a style gives (with what the styles it is based on give). */
    styleLook(istd, depth = 0) {
        if (istd === undefined || istd >= this.styleChp.length || depth > 10)
            return {};
        const got = this.resolved.get(istd);
        if (got)
            return got;
        const s = this.styleChp[istd];
        const out = overlay(s.base !== 0x0fff && s.base !== istd ? this.styleLook(s.base, depth + 1) : {}, s.chp);
        this.resolved.set(istd, out);
        return out;
    }
    /** Each run's formatting worked out, by its paragraph's style (the same for every character of a run). */
    chpCache = new WeakMap();
    /** A run's formatting: its paragraph style's, then its character style's, then its own. */
    chpAt(c, para) {
        // (no style sheet: the run's own, worked out once all the same, under one key)
        const plain = !this.styleChp.length;
        const istd = plain ? -1 : para?.istd ?? 0;
        let byStyle = this.chpCache.get(c);
        if (!byStyle) {
            byStyle = new Map();
            this.chpCache.set(c, byStyle);
        }
        let got = byStyle.get(istd);
        if (!got) {
            got = plain ? overlay({}, c) : overlay({ ...this.styleLook(istd), ...defined(this.styleLook(c.istd)) }, c);
            byStyle.set(istd, got);
        }
        return got;
    }
    /** Each character of the text (cp 0 to `n`) with its offset in the WordDocument stream. */
    pieces({ fc, lcb }, n) {
        const t = this.tbl, wd = this.wd;
        let at = fc;
        const end = fc + lcb;
        while (at < end && t[at] === 0x01)
            at += 3 + this.u16(t, at + 1);
        if (t[at] !== 0x02)
            throw new Error('This Word document is damaged (its text could not be found).');
        const size = this.u32(t, at + 1);
        at += 5;
        // (a damaged file can give any sizes: no more pieces than the table holds, no more text than the stream)
        const count = Math.floor(Math.min((size - 4) / 12, Math.max(0, (Math.min(end, t.length) - at - 4) / 12)));
        n = Math.min(n, wd.length);
        const out = [];
        for (let i = 0; i < count && out.length < n; i++) {
            const cp0 = this.u32(t, at + 4 * i), cp1 = this.u32(t, at + 4 * (i + 1));
            const raw = this.u32(t, at + 4 * (count + 1) + 8 * i + 2);
            const packed = (raw & 0x40000000) !== 0;
            const start = packed ? (raw & ~0x40000000) / 2 : raw;
            for (let k = 0; k < cp1 - cp0 && out.length < n; k++) {
                const f = packed ? start + k : start + 2 * k;
                // a piece that runs past the end of the stream stops there
                if (f + (packed ? 1 : 2) > wd.length)
                    break;
                const ch = packed ? fromCp1252(wd[f]) : String.fromCharCode(this.u16(wd, f));
                out.push({ ch, fc: f });
            }
        }
        if (n > 0 && !out.length)
            throw new Error('This Word document is damaged (its text could not be found).');
        return out;
    }
    /** A bin table (PlcBteChpx or PlcBtePapx) read through its FKP pages. */
    bins({ fc, lcb }, parse, kind) {
        const t = this.tbl, wd = this.wd;
        // (no more entries than the table stream holds, whatever a damaged header says; each page read once)
        const n = Math.floor((Math.min(lcb, Math.max(0, t.length - fc)) - 4) / 8);
        const out = [];
        const seen = new Set();
        for (let i = 0; i < n; i++) {
            const pn = this.u32(t, fc + 4 * (n + 1) + 4 * i) & 0x3fffff;
            const page = pn * 512;
            if (page + 512 > wd.length || seen.has(page))
                continue;
            seen.add(page);
            const crun = wd[page + 511];
            for (let k = 0; k < crun; k++) {
                const from = this.u32(wd, page + 4 * k), to = this.u32(wd, page + 4 * (k + 1));
                let v;
                if (kind === 'chp') {
                    const off = wd[page + 4 * (crun + 1) + k] * 2;
                    v = off ? parse(wd, page + off + 1, page + off + 1 + wd[page + off]) : parse(wd, 0, 0);
                }
                else {
                    const off = wd[page + 4 * (crun + 1) + 13 * k] * 2;
                    if (!off) {
                        v = parse(wd, 0, 0);
                    }
                    else {
                        const cb = wd[page + off];
                        const [s, len] = cb ? [page + off + 1, 2 * cb - 1] : [page + off + 2, 2 * wd[page + off + 1]];
                        v = parse(wd, s, s + len);
                    }
                }
                out.push({ from, to, v });
            }
        }
        return out.sort((a, b) => a.from - b.from);
    }
    /** The footnotes' text (each a note object), by the place of its mark in the text. */
    footnotes(ref, txt, ccpText, ccpFtn, chars, chp, pap) {
        const out = new Map();
        if (!ref.lcb || !txt.lcb || !ccpFtn)
            return out;
        const storyEnd = Math.min(chars.length, ccpText + ccpFtn);
        const t = this.tbl;
        // (no more notes than both tables hold, whatever a damaged header says)
        const n = Math.min(Math.floor((Math.min(ref.lcb, Math.max(0, t.length - ref.fc)) - 4) / 6), Math.floor((Math.min(txt.lcb, Math.max(0, t.length - txt.fc)) - 4) / 4));
        for (let i = 0; i < n; i++) {
            const at = this.u32(t, ref.fc + 4 * i);
            const a = ccpText + this.u32(t, txt.fc + 4 * i), b = ccpText + this.u32(t, txt.fc + 4 * (i + 1));
            const runs = [];
            /** Each paragraph's end and line break in the note, in order: whether it is a line break. */
            const breaks = [];
            // fields as in the text: their codes left out, what they show kept (a link's text links)
            const fields = new FieldStack();
            // (no further than the footnote story: the header story follows it in the characters, and a damaged end is not read into it)
            for (let cp = a; cp < b && cp < storyEnd; cp++) {
                const { ch, fc } = chars[cp];
                const code = ch.charCodeAt(0);
                if (code === 0x13) {
                    fields.begin();
                    continue;
                }
                if (code === 0x14 && fields.length) {
                    fields.separate();
                    continue;
                }
                if (code === 0x15 && fields.length) {
                    fields.end();
                    continue;
                }
                // (what a field in an outer field's instruction shows is part of that instruction, not text)
                const field = fields.code();
                if (field) {
                    field.code += ch;
                    continue;
                }
                const c = this.chpAt(lookup(chp, fc) ?? NO_CHP, lookup(pap, fc));
                if (c.deleted || c.hidden)
                    continue;
                if (code === 0x01 || code === 0x08) {
                    this.pictures++;
                    continue;
                }
                // (a line break, 0x0B, ends a line of the paragraph: the next is a soft line of it, as in the text)
                const text = code === 0x0d || code === 0x0b ? '\n' : code === 0x07 || code === 0x09 ? '\t' : code === 0x1e ? '‑' : code < 0x20 ? '' : ch;
                if (!text)
                    continue;
                if (text === '\n')
                    breaks.push(code === 0x0b);
                const link = fields.link();
                runs.push({ ...this.look(c), ...(link ? { link } : {}), text });
            }
            let r = rt.normalizeRuns(runs);
            const text = rt.plainText(r);
            const trimmed = trimEndNewlines(text.trimStart());
            const lead = text.length - text.replace(/^\s+/, '').length;
            r = rt.sliceRuns(r, lead, lead + trimmed.length);
            // (each paragraph after the first follows a break: those cut from its start are passed over)
            const skipped = text.slice(0, lead).split('\n').length - 1;
            const after = breaks.slice(skipped, skipped + paraCount(trimmed) - 1);
            out.set(at, { kind: 'note', runs: r.length ? r : [{ text: '' }], ...(after.some(Boolean) ? { paras: [{}, ...after.map((soft) => (soft ? { soft: true } : {}))] } : {}) });
        }
        return out;
    }
    /** Pictures and drawn shapes left out (in the text and the notes). */
    pictures = 0;
    looks = new WeakMap();
    look(c) {
        let got = this.looks.get(c);
        if (!got) {
            got = this.lookOf(c);
            this.looks.set(c, got);
        }
        return got;
    }
    lookOf(c) {
        return rt.cleanStyle({
            bold: c.bold || undefined, italic: c.italic || undefined, underline: c.underline || undefined, strike: c.strike || undefined, smallCaps: c.smallCaps || undefined, allCaps: c.allCaps || undefined,
            sub: c.sub || undefined, sup: c.sup || undefined, size: c.size ?? 10, font: (c.font !== undefined ? this.fonts[c.font] : undefined) || (this.defaultFont !== undefined ? this.fonts[this.defaultFont] : undefined) || this.fonts[0] || 'Times New Roman', color: c.color && c.color !== '#000000' ? c.color : undefined, highlight: c.highlight,
        });
    }
    paraStyle(p) {
        p = this.withStyleList(p);
        const sti = p.istd !== undefined ? this.sti[p.istd] : undefined;
        const style = sti !== undefined && sti >= 1 && sti <= 9 ? headingId(sti) : sti === 62 ? 'Title' : sti === 34 ? 'Caption' : p.outline !== undefined && p.outline < 9 ? headingId(p.outline + 1) : undefined;
        const ps = {
            ...(style ? { style } : {}), align: p.align, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter,
            indent: p.list ? undefined : p.indent || undefined, firstLine: p.list ? undefined : p.firstLine || undefined, indentRight: p.indentRight || undefined,
            line: p.line, linePt: p.linePt, lineRule: p.lineRule, pageBreak: p.pageBreak,
        };
        if (!p.list) {
            this.counter.step(ps);
            this.cutList = null;
            return ps;
        }
        // the rest of a list paragraph cut at a page break goes on in its item, with no number or bullet of its own
        if (this.cutList) {
            const was = this.cutList;
            this.cutList = null;
            return { ...ps, list: was.list, ...(was.level ? { level: was.level } : {}), ...(was.scheme ? { scheme: was.scheme } : {}), cont: true };
        }
        const item = this.listItem(p);
        // (a level with no number is a paragraph of the text, as the standard's lists leave a level without one)
        if (item?.kind === 'none') {
            this.counter.step(ps);
            return { ...ps, indent: p.indent || undefined, firstLine: p.firstLine || undefined };
        }
        const out = { ...ps, list: item?.kind ?? 'bullet', ...(item ? (item.level ? { level: item.level } : {}) : p.level ? { level: p.level } : {}), ...(item?.scheme ? { scheme: item.scheme } : {}) };
        // a number Word gives that counting here wouldn't (a list starting at another number, or again after other text,
        // or again right after a list with the same start: the counting is checked again after it is set)
        if (item?.kind === 'number' && this.counter.clone().step(out).n !== item.want) {
            out.startAt = item.want;
            if (this.counter.clone().step(out).n !== item.want)
                out.restart = true;
        }
        this.counter.step(out);
        return out;
    }
    text(chars, chp, pap, notes, bookmarks) {
        // fields: their codes are left out, what they show kept (a link's text links)
        const fields = new FieldStack();
        let row = [];
        let rows = [];
        let cols = [];
        let cell = [];
        // characters of one look, put in together (not one run each)
        let pend = null;
        const flushText = () => {
            if (pend)
                this.b.text(pend.text, pend.link ? { ...pend.look, link: pend.link } : pend.look);
            pend = null;
        };
        const flushTable = () => {
            flushText();
            if (!rows.length)
                return;
            // (no wider than Word's 63 columns, as the other readers: every row is filled out to the
            // widest, so one damaged row can't make every row huge)
            const widest = Math.max(cols.length, maxOf(rows.map((r) => r.length)));
            const most = tableColumnLimit(false, 0);
            if (widest > most)
                this.warnings.add(wideTableNote(most));
            const n = Math.min(widest, most);
            const widths = Array.from({ length: n }, (_, i) => cols[i] ?? 72);
            const table = { cols: widths, rows: rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? { runs: [{ text: '' }] })), head: 0, lines: 'grid' };
            this.b.table({ kind: 'table', table });
            // (a table ends a numbered list: what follows it counts again)
            this.counter.step({});
            rows = [];
            cols = [];
        };
        /** The paragraph whose lines are being read, after a line break (0x0B): the lines after it are soft lines of it. */
        let lineOf = null;
        const softLine = (ps) => {
            const { pageBreak: _pb, startAt: _sa, restart: _rs, marks: _mk, ...rest } = ps;
            const out = { ...rest, soft: true, ...(ps.list ? { cont: true } : {}) };
            this.counter.step(out);
            return out;
        };
        /** The style of the paragraph (or line) ending here, its properties `p`. */
        // the bookmarks that started in the paragraph (or line) being read: put on the paragraph style that ends it
        let pendingMarks = [];
        const marked = (ps) => {
            if (pendingMarks.length) {
                ps.marks = pendingMarks;
                pendingMarks = [];
            }
            return ps;
        };
        /** The place of the first line of the paragraph whose lines are being read: bookmarks that start in a later line go on it, as the first line carries the paragraph's. */
        let lineAt = -1;
        const ending = (p) => {
            if (!lineOf)
                return marked(this.paraStyle(p));
            if (pendingMarks.length) {
                this.b.addMarks(lineAt, pendingMarks);
                pendingMarks = [];
            }
            return softLine(lineOf);
        };
        // the cell being read: each of its paragraphs' styles so far (lists numbered as in the cell, which counts its own
        // items here, Word's numbers kept where they differ), and the paragraph whose lines are being read
        let cellParas = [];
        let cellLine = null;
        let cellCounter = new ListCounter();
        const cellEnding = (p) => {
            const was = this.counter;
            this.counter = cellCounter;
            try {
                if (!cellLine)
                    return marked(this.paraStyle(p));
                // (a mark that starts in a later line of the cell's paragraph goes on its first line's style)
                if (pendingMarks.length) {
                    cellLine.marks = [...(cellLine.marks ?? []), ...pendingMarks];
                    pendingMarks = [];
                }
                return softLine(cellLine);
            }
            finally {
                this.counter = was;
            }
        };
        const endCell = (last) => {
            let runs = rt.normalizeRuns(cell);
            const text = rt.plainText(runs);
            if (text.endsWith('\n'))
                runs = rt.sliceRuns(runs, 0, text.length - 1);
            // (a cell's paragraphs take no named style here, as rtf.ts's cells)
            const paras = [...cellParas, ...(last ? [last] : [])].slice(0, paraCount(rt.plainText(runs))).map(({ style: _s, ...ps }) => ps);
            row.push({ runs: runs.length ? runs : [{ text: '' }], ...(paras.some((ps) => Object.values(ps).some((v) => v !== undefined)) ? { paras } : {}) });
            cell = [];
            cellParas = [];
            cellLine = null;
            cellCounter = new ListCounter();
        };
        for (let cp = 0; cp < chars.length; cp++) {
            const { ch, fc } = chars[cp];
            const c = this.chpAt(lookup(chp, fc) ?? NO_CHP, lookup(pap, fc));
            const code = ch.charCodeAt(0);
            const started = bookmarks.get(cp);
            if (started)
                pushAll(pendingMarks, started);
            if (code === 0x13) {
                fields.begin();
                continue;
            }
            if (code === 0x14 && fields.length) {
                fields.separate();
                continue;
            }
            if (code === 0x15 && fields.length) {
                fields.end();
                continue;
            }
            // (what a field in an outer field's instruction shows is part of that instruction, not text)
            const field = fields.code();
            if (field) {
                field.code += ch;
                continue;
            }
            if (c.deleted) {
                this.warnings.add('Tracked deletions were left out (the text is as it will read).');
                continue;
            }
            if (c.hidden && code !== 0x0d && code !== 0x07)
                continue;
            const link = fields.link();
            const base = this.look(c);
            const look = link ? { ...base, link } : base;
            const p = code === 0x0d || code === 0x07 ? lookup(pap, fc) ?? {} : null;
            if (code === 0x07 && p) {
                // a cell's end, or (in a row's own paragraph) the row's
                if (p.rowEnd) {
                    if (cell.length)
                        endCell();
                    if (p.cols && p.cols.length > cols.length)
                        cols = p.cols;
                    // (a bookmark that starts at the row's end mark is on the last paragraph of the row's last cell, not on the paragraph after the table)
                    const lastCell = row[row.length - 1];
                    if (pendingMarks.length && lastCell) {
                        const n = paraCount(rt.plainText(lastCell.runs));
                        const paras = Array.from({ length: n }, (_, i) => lastCell.paras?.[i] ?? {});
                        paras[n - 1] = { ...paras[n - 1], marks: [...(paras[n - 1].marks ?? []), ...pendingMarks] };
                        lastCell.paras = paras;
                        pendingMarks = [];
                    }
                    rows.push(row);
                    row = [];
                }
                else
                    endCell(cellEnding(p));
                continue;
            }
            if (code === 0x0d && p) {
                if (p.inTable) {
                    cell.push({ ...look, text: '\n' });
                    cellParas.push(cellEnding(p));
                    cellLine = null;
                    continue;
                }
                flushTable();
                this.b.endPara(ending(p));
                lineOf = null;
                continue;
            }
            let text = ch;
            if (c.special || code < 0x20) {
                if (code === 0x02 && notes.has(cp)) {
                    const note = notes.get(cp);
                    // the mark is a superscript number, as in Word (and as .docx files read)
                    if (cell.length || row.length || lookup(pap, fc)?.inTable)
                        cell.push({ ...look, sub: undefined, sup: true, obj: this.b.reserve(note), text: '￼' });
                    else {
                        flushTable();
                        this.b.object(note, { ...look, sub: undefined, sup: true });
                    }
                    continue;
                }
                if (code === 0x01 || code === 0x08) {
                    this.pictures++;
                    continue;
                }
                if (code === 0x09)
                    text = '\t';
                // a line break (Shift+Enter, Word's text wrapping break): the paragraph's next line, a soft line of it
                // ([MS-DOC] 2.4.1: 0x000B is a hard line break), as the Word files' w:br reads (docx-read.ts)
                else if (code === 0x0b) {
                    if (lookup(pap, fc)?.inTable || cell.length) {
                        cell.push({ ...look, text: '\n' });
                        const ps = cellEnding(lookup(pap, fc) ?? {});
                        cellParas.push(ps);
                        cellLine ??= ps;
                        continue;
                    }
                    flushTable();
                    const ps = ending(lookup(pap, fc) ?? {});
                    if (!lineOf)
                        lineAt = this.b.paraCount;
                    this.b.endPara(ps);
                    lineOf ??= ps;
                    continue;
                }
                else if (code === 0x0c) {
                    if (cell.length || row.length || lookup(pap, fc)?.inTable)
                        flushText();
                    else
                        flushTable();
                    if (this.b.hasText) {
                        const at = lookup(pap, fc) ?? {};
                        const done = ending(at);
                        this.b.endPara(done);
                        this.cutList = this.withStyleList(at).list && done.list ? done : null;
                    }
                    lineOf = null;
                    this.b.pendingBreak = true;
                    continue;
                }
                else if (code === 0x1e)
                    text = '‑';
                else if (code === 0x1f)
                    continue;
                else if (code < 0x20)
                    continue;
            }
            if (lookup(pap, fc)?.inTable || cell.length) {
                // (the paragraph a character is in says whether it is in a table, from its paragraph mark)
                cell.push({ ...look, text });
                continue;
            }
            if (rows.length)
                flushTable();
            if (pend && pend.look === base && pend.link === link)
                pend.text += text;
            else {
                flushText();
                pend = { text, look: base, link };
            }
        }
        if (cell.length)
            endCell();
        if (row.length)
            rows.push(row);
        flushTable();
        // (bookmarks that started after the last paragraph mark: on the last paragraph, as the text there is its own, not dropped)
        if (pendingMarks.length) {
            // (after a line break they are the paragraph's, on its first line; with no paragraph before, an empty one holds them)
            if (lineOf)
                this.b.addMarks(lineAt, pendingMarks);
            else if (this.b.hasText || !this.b.paraCount)
                this.b.endPara({ marks: pendingMarks });
            else
                this.b.addMarks(this.b.paraCount - 1, pendingMarks);
            pendingMarks = [];
        }
        const pictures = this.pictures;
        if (pictures)
            this.warnings.add(`${pictures} picture${pictures === 1 ? ' or shape was' : 's or shapes were'} left out: open the file in Word and save it as .docx to keep ${pictures === 1 ? 'it' : 'them'}.`);
    }
}
/**
 * Where a HYPERLINK field goes: its address (quoted or not) and, with \\l, the place in it
 * (#bookmark); other switches (\\o tool tip, \\t target frame, \\h, \\m, \\n) are skipped.
 */
export function hyperlinkOf(code) {
    const got = hyperlinkParts(code);
    if (!got)
        return undefined;
    const url = got.file.trim() ? linkFromTarget(got.file) : '';
    return got.mark ? `${url}#${got.mark}` : url;
}
/** Open an old Word document (.doc) as a document. */
export function readDoc(bytes) {
    if (!isCfb(bytes))
        throw new Error('This is not a Word 97-2003 document.');
    const streams = cfbStreams(bytes);
    if (!streams.has('WordDocument'))
        throw new Error('This is not a Word 97-2003 document.');
    return new DocReader(streams).read();
}

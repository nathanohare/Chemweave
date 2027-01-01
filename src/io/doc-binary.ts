// Old Word documents (.doc, Word 97 to 2003), opened in Document mode as Microsoft publishes the
// format ([MS-DOC]): the text from the piece table, its character formatting (fonts, sizes,
// bold, italic, underline, strikethrough, sub- and superscripts, colours) and paragraph
// formatting (alignment, indents, spacing, headings by their built-in styles, lists, page
// breaks), tables, links and footnotes. Pictures and drawn shapes are left out (said so), and
// fields show the text Word last showed. Saving writes .docx.

import * as rt from '../richtext';
import type { AuthorityMark, IndexMark, Justify, ParaStyle, TableCell, TableData, TextRun } from '../model';
import { COL_GAP, type DocObject, type DocText, type SectionBreak } from '../document/document';
import { cfbStreams, isCfb } from './cfb';
import { DocBuilder, symbolSign, wordsLevel, LONG_MARK_NOTE, MAX_NOTE_MARK, SIGN_FONT, shortMark, fromCp1252, headingId } from './doc-build';
import { maxOf, pushAll } from './min-max';
import { eqLook, eqPos, type EqLook } from './eq-field';
import { equationText, eqWithin, isEqCode, plainOfEq, type Overlaid } from './phonetic';
import { hyperlinkParts } from './field-link';
import { parseTa, parseXe } from '../document/index-toa';
import { linkFromTarget } from '../links';
import { tableColumnLimit, wideTableNote, CellRoom, TableFit } from '../table';
import { bulletIn, defaultBullet, LIST_SCHEMES, ListCounter, ownSchemeId, paraCount, type NumFormat } from '../text/paragraphs';
import { trimEndNewlines } from '../text/space-runs';

export { isDoc } from './doc-sniff';

/** Word's 16 standard colours (ico), by index. */
/** The longest text a note's typed mark is looked for in. */
const MAX_TYPED_MARK = 40;
const ICO = [undefined, '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0'];

/** Automatic text color ([MS-DOC] Ico 0, and cvAuto of COLORREF). */
const AUTO_COLOR = '#000000';
/** The kinds of underline ([MS-DOC] 2.9.127 Kul) by Word's name (ECMA-376 Part 1, 17.18.99 ST_Underline); a single line has none. */
const KUL: Record<number, string> = {
  0x02: 'words', 0x03: 'double', 0x04: 'dotted', 0x06: 'thick', 0x07: 'dash', 0x09: 'dotDash', 0x0a: 'dotDotDash', 0x0b: 'wave', 0x14: 'dottedHeavy',
  0x17: 'dashedHeavy', 0x19: 'dashDotHeavy', 0x1a: 'dashDotDotHeavy', 0x1b: 'wavyHeavy', 0x27: 'dashLong', 0x2b: 'wavyDouble', 0x37: 'dashLongHeavy',
};

/** The toggles a run or style can set to the opposite of its style's ([MS-DOC] ToggleOperand 0x81). */
type Toggle = 'bold' | 'italic' | 'strike' | 'dstrike' | 'smallCaps' | 'allCaps' | 'hidden';
interface Chp { flip?: Toggle[]; bold?: boolean; italic?: boolean; strike?: boolean; dstrike?: boolean; underline?: boolean; /** The underline's kind by Word's name, '' for a single line. */ ukind?: string; smallCaps?: boolean; allCaps?: boolean; hidden?: boolean; size?: number; sub?: boolean; sup?: boolean; /** Raised (or lowered, below 0) from the line, in points. */ raise?: number; color?: string; font?: number; highlight?: string; deleted?: boolean; special?: boolean; istd?: number; /** A symbol put in with Insert > Symbol: its font and its character there. */ symbol?: { font: number; ch: number }; /** The paragraph style's font (chpAt sets it): what a Symbol character is shown in. */ plain?: number }
interface Pap { istd?: number; align?: Justify; spaceBefore?: number; spaceAfter?: number; indent?: number; firstLine?: number; indentRight?: number; line?: number; linePt?: number; lineRule?: 'exact' | 'atLeast'; inTable?: boolean; rowEnd?: boolean; pageBreak?: boolean; outline?: number; list?: boolean; ilfo?: number; level?: number; row?: RowDef }
/** A table row's cells ([MS-DOC] 2.9.321 TDefTableOperand): their edges in twips (one more than there are cells) and how each is merged across and down (2.9.317 TCGRF). */
interface RowDef { edges: number[]; across: number[]; down: number[] }

/** A sprm's operand size (its spra, the top 3 bits, says; a variable one gives its own). */
function sprmSize(sprm: number, b: Uint8Array, at: number): number {
  switch (sprm >> 13) {
    case 0: case 1: return 1;
    case 2: case 4: case 5: return 2;
    case 3: return 4;
    case 7: return 3;
    default:
      // sprmTDefTable and sprmTDefTable10 give their size in two bytes (one more than the rest)
      if (sprm === 0xd608 || sprm === 0xd606) return 2 + (b[at] | (b[at + 1] << 8)) - 1;
      // sprmPChgTabs: a size of 255 means it is worked out from its parts
      if (sprm === 0xc615 && b[at] === 255) { const del = b[at + 1]; const add = b[at + 2 + del * 4]; return 1 + 1 + del * 4 + 1 + add * 3; }
      return 1 + b[at];
  }
}

/** Each sprm in a list of them (a grpprl): its code and where its operand starts. */
function* sprms(b: Uint8Array, from: number, to: number): Generator<[number, number]> {
  let at = from;
  while (at + 2 <= to) {
    const sprm = b[at] | (b[at + 1] << 8);
    at += 2;
    const n = sprmSize(sprm, b, at);
    // (`to` is where the list ends, not its last byte: an operand that runs past it is the next record's;
    // one past the stream's end gives no size at all)
    if (!(at + n <= to)) return;
    yield [sprm, at];
    at += n;
  }
}

/** The properties that are set (a sprm read sets its own; the others stay as the style has them). */
const defined = (c: Chp): Chp => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as Chp;

/**
 * A toggle's operand ([MS-DOC] 2.9.320 ToggleOperand): 0 off, 1 on, 0x80 the same as the style
 * (left unset), 0x81 the opposite of the style (noted in `flip`, worked out against the style).
 */
function toggle(c: Chp, k: Toggle, v: number): void {
  c.flip = c.flip?.filter((x) => x !== k);
  if (!c.flip?.length) delete c.flip;
  if (v === 0x81) { c[k] = undefined; (c.flip ??= []).push(k); }
  else c[k] = v === 0 ? false : v === 1 ? true : undefined;
}

/** Formatting set over what it is set on: its own values, and its 0x81 toggles the opposite of what is below. */
function overlay(base: Chp, own: Chp): Chp {
  const out: Chp = { ...base, ...defined(own) };
  delete out.flip;
  for (const k of own.flip ?? []) out[k] = !base[k];
  return out;
}

function readChp(b: Uint8Array, from: number, to: number): Chp {
  const c: Chp = {};
  const i16 = (at: number) => ((b[at] | (b[at + 1] << 8)) << 16) >> 16;
  for (const [s, at] of sprms(b, from, to)) {
    switch (s) {
      case 0x0835: toggle(c, 'bold', b[at]); break;
      case 0x0836: toggle(c, 'italic', b[at]); break;
      case 0x0837: toggle(c, 'strike', b[at]); break;
      case 0x2a53: toggle(c, 'dstrike', b[at]); break;
      case 0x083a: toggle(c, 'smallCaps', b[at]); break;
      case 0x083b: toggle(c, 'allCaps', b[at]); break;
      case 0x083c: toggle(c, 'hidden', b[at]); break;
      case 0x0800: c.deleted = !!b[at]; break;
      case 0x0855: c.special = !!b[at]; break;
      // (sprmCKul, [MS-DOC] 2.9.127 Kul: a style's kind goes with a line given again)
      case 0x2a3e: c.underline = b[at] !== 0; c.ukind = KUL[b[at]] ?? ''; break;
      case 0x4a43: c.size = (b[at] | (b[at + 1] << 8)) / 2; break;
      // (sprmCHpsPos: half-points)
      case 0x4845: c.raise = i16(at) / 2; break;
      case 0x2a48: c.sup = b[at] === 1; c.sub = b[at] === 2; break;
      // (Automatic is a color of its own, black here, so it takes the place of a style's; lookOf leaves it out)
      case 0x2a42: c.color = b[at] ? ICO[b[at]] : AUTO_COLOR; break;
      case 0x6870: c.color = b[at + 3] === 0xff ? AUTO_COLOR : `#${[b[at], b[at + 1], b[at + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`; break;
      case 0x4a4f: c.font = i16(at); break;
      // (0 is no highlight, over a style's too)
      case 0x2a0c: c.highlight = b[at] ? ICO[b[at]] : ''; break;
      // (sprmCSymbol, [MS-DOC] 2.9.47 CSymbolOperand: the font's index, then the character)
      case 0x6a09: c.symbol = { font: b[at] | (b[at + 1] << 8), ch: b[at + 2] | (b[at + 3] << 8) }; break;
      case 0x4a30: c.istd = b[at] | (b[at + 1] << 8); break;
    }
  }
  return c;
}

/** Reads the properties kept in the Data stream at an offset, over the table row given before them; null when there are none there. */
type DataPap = (at: number, row?: Pap['row']) => Pap | null;
/** Takes room for so many cells gone over; false when a damaged file has used up what there is. */
type CellWork = (cells: number) => boolean;

/** A paragraph's properties: its style's index, then its sprms (`data`: reads those kept in the Data stream; `work`: asked before cells are gone over). */
function readPap(b: Uint8Array, from: number, to: number, data?: DataPap, work?: CellWork): Pap {
  const p = to - from >= 2 ? { istd: b[from] | (b[from + 1] << 8) } : {};
  return readPapSprms(b, from + 2, to, p, data, work);
}

/** The paragraph and table sprms in [from, to), read over `p`. */
function readPapSprms(b: Uint8Array, from: number, to: number, p: Pap, data?: DataPap, work?: CellWork): Pap {
  const u16 = (at: number) => b[at] | (b[at + 1] << 8);
  const i16 = (at: number) => (u16(at) << 16) >> 16;
  const tw = (v: number) => v / 20;
  let first = true;
  for (const [s, at] of sprms(b, from, to)) {
    // sprmPHugePapx (only as the first) and sprmPTableProps ([MS-DOC] 2.6.2): the rest of the properties are in the Data
    // stream, as those of a table row with many columns are, and nothing after this one counts
    if (s === 0x646b || (s === 0x6646 && first)) {
      const got = data?.((u16(at) | (u16(at + 2) << 16)) >>> 0, p.row);
      if (got) {
        Object.assign(p, got);
        if (got.list === false) delete p.ilfo;
        return p;
      }
    }
    first = false;
    switch (s) {
      // (sprmPIstd: the paragraph's style, which properties in the Data stream give there, their own index being 0)
      case 0x4600: p.istd = u16(at); break;
      case 0x2403: case 0x2461: p.align = (['left', 'center', 'right', 'justify'] as (Justify | undefined)[])[b[at]] ?? undefined; break;
      case 0xa413: p.spaceBefore = tw(u16(at)); break;
      case 0xa414: p.spaceAfter = tw(u16(at)); break;
      case 0x840f: case 0x845e: p.indent = tw(i16(at)); break;
      case 0x8411: case 0x8460: p.firstLine = tw(i16(at)); break;
      case 0x840e: case 0x845d: p.indentRight = tw(i16(at)); break;
      case 0x6412: {
        const dya = i16(at), mult = i16(at + 2);
        // (one kind of spacing in place of the other, so either set over a style's takes its place)
        if (mult) { p.line = Math.round((dya / 240) * 100) / 100; p.linePt = undefined; p.lineRule = undefined; }
        else { p.line = undefined; p.linePt = Math.abs(dya) / 20; p.lineRule = dya < 0 ? 'exact' : 'atLeast'; }
        break;
      }
      case 0x2416: p.inTable = !!b[at]; break;
      case 0x2417: p.rowEnd = !!b[at]; break;
      case 0x244b: p.inTable = p.inTable || !!b[at]; break;
      case 0x244c: p.rowEnd = p.rowEnd || !!b[at]; break;
      case 0x2407: p.pageBreak = !!b[at]; break;
      case 0x2640: p.outline = b[at]; break;
      // (ilfo is signed: 0 or below, such as -2047 for numbering taken off, is no list)
      case 0x460b: p.list = i16(at) > 0; if (p.list) p.ilfo = i16(at); else delete p.ilfo; break;
      case 0x260a: p.level = b[at]; break;
      case 0xd608: {
        // the table's cell edges (twips), with this row's end
        // (itcMac, the number of cells, held to the edges the sprm's own length (cb, [MS-DOC]
        // 2.9.312 TDefTableOperand) has room for: a damaged count would read past it into the next
        // sprm or the file's end)
        const end = Math.min(to, at + 2 + (b[at] | (b[at + 1] << 8)) - 1);
        const n = Math.max(0, Math.min(b[at + 2] ?? 0, Math.floor((end - (at + 3)) / 2) - 1));
        const xs: number[] = [];
        for (let k = 0; k <= n; k++) xs.push(i16(at + 3 + 2 * k));
        // (then each cell's TC80, 20 bytes, its first two the merge flags: 2.9.313, 2.9.317; there may be fewer than there are cells)
        const across: number[] = [], down: number[] = [];
        for (let k = 0, tc = at + 3 + 2 * (n + 1); k < n; k++, tc += 20) {
          const f = tc + 2 <= end ? u16(tc) : 0;
          across.push(f & 3);
          down.push((f >> 5) & 3);
        }
        p.row = { edges: xs, across, down };
        break;
      }
      // cells of the row merged (or no longer), across: sprmTMerge and sprmTSplit (2.9.123 ItcFirstLim); down: sprmTVertMerge (2.9.343)
      case 0x5624: case 0x5625: {
        const last = Math.min(b[at + 1], p.row?.across.length ?? 0);
        // (four bytes go over up to 255 cells, and a damaged file can have many paragraphs read the same ones)
        if (!p.row || last <= b[at] || (work && !work(last - b[at]))) break;
        for (let k = b[at]; k < last; k++) p.row.across[k] = s === 0x5625 ? 0 : k === b[at] ? 2 : 1;
        break;
      }
      case 0xd62b: if (p.row && b[at] >= 2 && b[at + 1] < p.row.down.length) p.row.down[b[at + 1]] = b[at + 2] & 3; break;
    }
  }
  return p;
}

/** Runs of a property over ranges of file offsets (fc), from an FKP-based bin table. */
interface FcRun<T> { from: number; to: number; v: T }

function lookup<T>(runs: FcRun<T>[], fc: number): T | undefined {
  let lo = 0, hi = runs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = runs[mid];
    if (fc < r.from) hi = mid - 1;
    else if (fc >= r.to) lo = mid + 1;
    else return r.v;
  }
  return undefined;
}

/** No formatting of its own (one object, so what is worked out from it is kept once). */
const NO_CHP: Chp = {};

/** The formatting a paragraph takes from its style, of what a style's sprms set (not its list, read apart, nor a table's). */
const STYLED = ['align', 'spaceBefore', 'spaceAfter', 'indent', 'firstLine', 'indentRight', 'line', 'linePt', 'lineRule', 'pageBreak', 'outline'] as const;
/** What of it these properties set (line spacing of one kind also takes the other kind away). */
const styledPap = (p: Pap): Pap => Object.fromEntries(STYLED.filter((k) => k in p).map((k) => [k, p[k]])) as Pap;

/** One level of a list ([MS-DOC] 2.9.150 LVL): the number it starts at, and its number format (nfc). */
interface ListLevel { start: number; nfc: number; /** The number text with its level placeholders as %1 to %9 (from the level's xst). */ text: string; /** The font of its bullet, by its place in the font table. */ font?: number }
/** A list's override ([MS-DOC] 2.9.131 LFO): the list it is of, and the levels it starts again or reformats. */
interface ListOverride { lsid: number; levels: Map<number, { start?: number; lvl?: ListLevel }> }

/** Word's number format for a bullet ([MS-DOC] 2.9.? MSONFC: msonfcBullet, 0x17); 0xFF is no number at all. */
const NFC_BULLET = 0x17, NFC_NONE = 0xff;

/** A level's number format here, from Word's nfc ([MS-DOC] MSONFC: 0 Arabic, 1 and 2 upper and lower Roman, 3 and 4 upper and lower letters); any other is shown in Arabic numbers. */
const NFC_FORMAT: Record<number, NumFormat> = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter' };

/**
 * The multilevel scheme a numbered list's levels make (its id, as docx-read's schemeFor works it
 * out): one of the library's when the levels' formats and number text are its, else the list's own
 * (kept in its id) with the levels' formats; none when it is the usual 1. a. i.
 */
function schemeOfLevels(levels: ListLevel[], at: number): { scheme?: string } {
  // (a level with no text at all isn't one that can be worked out: the usual 1. a. i.; one with only words, Part, shows them)
  if (!levels[at]?.text) return {};
  const fmtOf = (l: ListLevel): NumFormat | null => (l.nfc === NFC_BULLET || l.nfc === NFC_NONE ? null : NFC_FORMAT[l.nfc] ?? 'decimal');
  const same = (l: ListLevel | undefined, i: number, sc: (typeof LIST_SCHEMES)[number]) => !!l && fmtOf(l) === sc.levels[i].fmt && l.text === sc.levels[i].text;
  const fits = LIST_SCHEMES.filter((sc) => same(levels[at], at, sc));
  const whole = fits.find((sc) => levels.every((l, i) => !fmtOf(l) || i > 8 || same(l, i, sc)));
  let id: string | null | undefined = whole?.id;
  if (id === undefined && levels[at] && fmtOf(levels[at])) {
    id = ownSchemeId(LIST_SCHEMES[0].levels.map((d, i) => { const l = levels[i], f = l && fmtOf(l); return l && f ? { fmt: f, text: i === at || (l.text && !/[\t|]/.test(l.text)) ? l.text : d.text } : undefined; }));
  }
  id ??= fits[0]?.id;
  return id ? { scheme: id } : {};
}

/** The most fields kept open at once; when one more begins, the outermost is let go (what it shows is kept, not its link). */
const MAX_FIELD_DEPTH = 64;

/** An index entry or a citation marked for a table of authorities. */
interface Listed { xe?: IndexMark; ta?: AuthorityMark }

/** The start of the instruction of one, as far as it is read. */
const ENTRY_START = /^\s{0,8}(?:$|[XT]$|(?:XE|TA)(?![A-Za-z\d]))/i;

/** `ps` with those met in it, added to the ones it has. */
function withListed(ps: ParaStyle, got: readonly Listed[]): ParaStyle {
  const xe = got.flatMap((g) => g.xe ?? []), ta = got.flatMap((g) => g.ta ?? []);
  if (xe.length) ps.xe = [...(ps.xe ?? []), ...xe];
  if (ta.length) ps.ta = [...(ps.ta ?? []), ...ta];
  return ps;
}

/** Where the reading of a field's instruction is: after a backslash, in a switch (\up 5), in quotes in one (\* "Font:Arial (a)"), after a backslash there, or in what a switch's brackets hold; none before its first switch. */
type CodeAt = 'slash' | 'switch' | 'quotes' | 'escaped' | 'text';

/**
 * The fields being read in a stretch of text ([MS-DOC] 2.4.1 fields: begin 0x13, separator 0x14, end 0x15). The
 * innermost field still in its instruction, and the innermost link, are kept as stacks of their own, so each character
 * costs the same however many fields are open (a file of thousands of fields that never end is not slow to read).
 * What a field met in an outer field's instruction shows is part of that instruction, not text.
 */
class FieldStack {
  private all: { inCode: boolean; code: string; seen: string; /** The instruction of an index entry or a marked citation, as it shows (entryChar). */ entry?: string; /** How its text looks (eqLook). */ looks?: EqLook[]; /** It is an EQ field's (isEqCode). */ eqCode?: boolean; link?: string; /** Where its result starts. */ from?: number; /** How what is read of its instruction stands to a switch: see codeChar. */ sw?: CodeAt; /** The brackets open in what its switches hold: whether each was put in with Insert > Symbol. */ open?: boolean[] }[] = [];
  /** The fields still in their instruction, and those that are links, in the order of the nesting. */
  private codes: FieldStack['all'] = [];
  private links: { inCode: boolean; code: string; seen: string; link?: string }[] = [];
  /**
   * The outermost fields let go past the cap, in the order they began: each is true while still in its instruction. It is the outermost
   * and not the newest that go, so fields that never end (a damaged file) don't cost the links after them.
   */
  private goneCode: boolean[] = [];
  /** How many of those are still in their instruction (what is read in one then is that instruction, not text). */
  private goneInCode = 0;
  /** Where the instruction of a field let go is read to and dropped. */
  private sink: FieldStack['all'][number] = { inCode: true, code: '', seen: '' };

  get length(): number { return this.all.length + this.goneCode.length; }

  begin(): void {
    if (this.all.length >= MAX_FIELD_DEPTH) {
      const old = this.all.shift()!;
      this.goneCode.push(old.inCode);
      if (old.inCode) { this.goneInCode++; this.codes.shift(); }
      if (this.links[0] === old) this.links.shift();
    }
    const f: FieldStack['all'][number] = { inCode: true, code: '', seen: '' };
    this.all.push(f);
    this.codes.push(f);
  }

  /** The innermost field's result starts, at character `at` of the text. */
  /** The innermost field's result starts, at character `at` of the text: where the reading goes on from (past the spaces that are all an EQ field's result has: that is no result). */
  separate(at: number, chars: readonly { ch: string }[], marked: ReadonlyMap<number, unknown>): number {
    const f = this.all[this.all.length - 1];
    if (!f) {
      const last = this.goneCode.length - 1;
      if (this.goneCode[last]) { this.goneCode[last] = false; this.goneInCode--; }
      return at;
    }
    if (!f.inCode) return at;
    f.inCode = false;
    f.from = at;
    this.codes.pop();
    f.link = hyperlinkOf(f.code);
    if (f.link) this.links.push(f);
    let k = at + 1;
    // (one a bookmark starts at is read)
    while (/^[ \t\u00a0\u3000]$/.test(chars[k]?.ch ?? '') && !marked.has(k)) k++;
    return k > at + 1 && chars[k]?.ch === '\x15' && equationText(f.seen) ? (f.from = k - 1) : at;
  }

  /** The index entry or the marked citation the innermost field is (Word's XE and TA fields, which show nothing), as it ends. */
  listed(): Listed | null {
    const f = this.all[this.all.length - 1];
    // (one in another field's instruction is part of that)
    if (!f || this.goneInCode || this.codes.length > (f.inCode ? 1 : 0) || !f.entry) return null;
    const xe = parseXe(f.entry.trim()), ta = xe ? null : parseTa(f.entry.trim());
    return xe ? { xe } : ta && { ta };
  }

  /** The end of the innermost field, at character `at`; what is read of the instruction (what of it is neither deleted nor hidden) of one with no result, or an empty one. */
  end(at: number): { seen: string; looks?: EqLook[] } | undefined {
    const f = this.all.pop();
    if (!f) { if (this.goneCode.pop()) this.goneInCode--; return undefined; }
    if (f.inCode) this.codes.pop();
    if (this.links[this.links.length - 1] === f) this.links.pop();
    return f.inCode || f.from === at - 1 ? f : undefined;
  }

  /** Text read now is part of this field's instruction (the innermost field still in its code), or none. */
  code(): FieldStack['all'][number] | undefined {
    const f = this.codes[this.codes.length - 1];
    if (f || !this.goneInCode) return f;
    this.sink.code = this.sink.seen = '';
    this.sink.eqCode = false;
    return this.sink;
  }

  /** The link the text read now is in, if any. */
  link(): string | undefined { return this.links[this.links.length - 1]?.link; }
}

/**
 * Bookmarks kept on paragraphs: those named by people, and Word's hidden ones (_Toc..., _Ref...: a name starting
 * with an underscore, [MS-DOC] SttbfBkmk) only where a link here goes to them, as docx-read does.
 */
function keepUsedMarks(t: DocText): void {
  const used = new Set<string>();
  const note = (runs: TextRun[]) => { for (const r of runs) if (r.link?.startsWith('#')) used.add(r.link.slice(1).toLowerCase()); };
  note(t.runs);
  for (const o of Object.values(t.objects)) {
    if (o.kind === 'note' || o.kind === 'textbox') note(o.runs);
    if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) note(c.runs);
  }
  const keep = (p: ParaStyle): ParaStyle => {
    if (!p?.marks) return p;
    const marks = p.marks.filter((m) => !m.startsWith('_') || used.has(m.toLowerCase()));
    const { marks: _m, ...rest } = p;
    return marks.length ? { ...rest, marks } : rest;
  };
  t.paras = t.paras.map(keep);
  for (const o of Object.values(t.objects)) {
    if (o.kind === 'note' && o.paras) o.paras = o.paras.map(keep);
    if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) if (c.paras) c.paras = c.paras.map(keep);
  }
}

/** Cell edges this near (twips) are the same column line, unless a row has a cell that narrow: rows of a Word table differ by a few points where someone dragged a line. */
const EDGE_NEAR = 60;
/** The same where the table would have too many columns: taken further apart, up to this. */
const EDGE_FAR = 960;
/** How far apart a row's own edges are kept at least (twips). */
const EDGE_STEP = 20;

/** Said when a damaged file merges cells over and over past what is read. */
const NOTES_CUT_NOTE = 'Some footnotes could not be read completely: check them.';
const TABLES_CUT_NOTE = 'Some tables could not be read completely: check them.';
/** Said when text in cells merged into others is left out, as Word doesn't show it. */
const HIDDEN_CELLS_NOTE = 'Text hidden under merged table cells was left out.';
/** Said when a table's rows have too many different cell edges for one set of columns. */
const UNALIGNED_NOTE = 'Some table columns could not be lined up as they were: check the tables.';

/**
 * The column lines that rows' cell edges make, those up to `near` apart taken as one, but never two of the same row's
 * (that row has a cell between them); and which line each edge of each row is on.
 */
function columnLines(rows: { edges: number[] }[], near: number): { lines: number[]; at: number[][] } {
  const all = rows.flatMap((r, row) => r.edges.map((x, k) => ({ x, row, k }))).sort((a, b) => a.x - b.x);
  const lines: number[] = [];
  const at = rows.map((r) => new Array<number>(r.edges.length));
  // (the edges at one place go together, unless one of their rows is on the line already)
  for (let i = 0; i < all.length;) {
    let to = i + 1;
    while (to < all.length && all[to].x === all[i].x) to++;
    let line = lines.length - 1;
    let joins = line >= 0 && all[i].x - lines[line] <= near;
    for (let j = i; joins && j < to; j++) { const { row, k } = all[j]; if (k > 0 && at[row][k - 1] === line) joins = false; }
    if (!joins) { lines.push(all[i].x); line++; }
    for (let j = i; j < to; j++) at[all[j].row][all[j].k] = line;
    i = to;
  }
  return { lines, at };
}

/** Whether a cell has anything in it. */
const hasContent = (c: TableCell): boolean => c.runs.some((r) => r.obj !== undefined || r.text.trim());

/** A section: how it starts (sprmSBkc) and its columns. */
interface Section { kind: number; page: { cols?: number; colGap?: number } }


/** An empty cell. */
const emptyCell = (): TableCell => ({ runs: [{ text: '' }] });

/** Which cells of a row go on in the cell before them, by its merge flags (TCGRF.horzMerge). */
function mergedAcross(flags: number[]): boolean[] {
  // ([MS-DOC] 2.9.317: 2 or 3 the first of a set and 1 the rest; older files, as Word 97's own description had these
  // two bits, the other way round: 1 the first and 2 the rest. A set is told by what it starts with.)
  let rest = 0;
  return flags.map((f) => {
    if (rest && f === rest) return true;
    rest = f === 1 ? 2 : f ? 1 : 0;
    return false;
  });
}

/**
 * A table's rows on one set of columns. Each row of a Word table has cell edges of its own ([MS-DOC] 2.9.321): the
 * columns are between all the edges of all the rows, and a cell over several of them is merged across them. A row that
 * starts further in, or ends sooner, than the others has an empty cell there. Rows with more edges between them than a
 * table here may have columns have edges further apart taken as one; where that isn't enough, cells go by their places
 * in the row instead, so no text is lost, and `warn` is told. `fit` says how many rows are kept. `warn` is told too of text under merged cells, left out.
 */
function rowsOnGrid(rows: { cells: TableCell[]; def?: RowDef }[], most: number, fit: TableFit, warn: (note: string) => void): { cols: number[]; rows: TableCell[][] } {
  // (a row that doesn't say, in a damaged file, has the edges of the row with the most, and an inch for each cell past them)
  const widest = rows.reduce<number[]>((a, r) => (r.def && r.def.edges.length > a.length ? r.def.edges : a), [0]);
  const placed = rows.map((r) => {
    const given = (r.def?.edges.length ?? 0) > 1 ? r.def!.edges : widest;
    // (each past the one before, in a damaged file too)
    const edges = [given[0]];
    for (let k = 1; k <= r.cells.length; k++) edges.push(Math.max(edges[k - 1] + EDGE_STEP, given[k] ?? edges[k - 1] + 1440));
    return { ...r, edges };
  });
  let near = EDGE_NEAR;
  let { lines, at: lineAt } = columnLines(placed, near);
  while (lines.length - 1 > most && near < EDGE_FAR) ({ lines, at: lineAt } = columnLines(placed, near *= 2));
  const fits = lines.length - 1 <= most;
  if (!fits) warn(UNALIGNED_NOTE);
  // (every row is filled out to the width: a row's end takes one byte in the file, and could ask for 63 cells)
  const over = placed.findIndex((r, row) => !fit.add(fits ? lineAt[row][r.cells.length] : r.cells.length, r.cells.length));
  if (over >= 0) placed.length = over;
  const n = fit.end(over >= 0 ? 1 : fits ? lines.length - 1 : maxOf(placed.map((r) => r.cells.length)));
  const cols = fits ? Array.from({ length: n }, (_, k) => ((lines[k + 1] ?? lines[k] + 1440) - lines[k]) / 20)
    : Array.from({ length: n }, (_, k) => (widest[k + 1] === undefined ? 72 : Math.max(12, (widest[k + 1] - widest[k]) / 20)));
  const out: TableCell[][] = [];
  // the cells the row above has that reach down (merged down, or a merge's start), by their first column
  let above = new Map<number, { cell: TableCell; span: number }>();
  placed.forEach((r, row) => {
    const line = Array.from({ length: n }, emptyCell);
    const across = mergedAcross(r.def?.across ?? []);
    const reach = new Map<number, { cell: TableCell; span: number }>();
    const byLine = fits && !fit.tight;
    const at = (k: number) => (byLine ? lineAt[row][k] : k);
    for (let k = 0; k < r.cells.length;) {
      let to = k + 1;
      while (to < r.cells.length && across[to]) to++;
      const from = at(k), span = at(to) - from;
      const down = r.def?.down[k] ?? 0;
      const up = down === 1 ? above.get(from) : undefined;
      // (a merged cell's own contents are not shown in Word: 2.9.342 VerticalMergeFlag)
      const joined = !!up && up.span === span;
      if (r.cells.slice(joined ? k : k + 1, to).some(hasContent)) warn(HIDDEN_CELLS_NOTE);
      if (joined) { up.cell.rowSpan = (up.cell.rowSpan ?? 1) + 1; reach.set(from, up); }
      else {
        const cell = span > 1 ? { ...r.cells[k], span } : r.cells[k];
        line[from] = cell;
        // (a column a cell has to itself is wide enough for some text)
        if (span === 1) cols[from] = Math.max(12, cols[from]);
        if (down) reach.set(from, { cell, span });
      }
      k = to;
    }
    // (no cells before the first or after the last: one empty cell there)
    if (byLine && r.cells.length) {
      const first = at(0), last = at(r.cells.length);
      if (first > 1) line[0].span = first;
      if (n - last > 1) line[last].span = n - last;
    }
    above = reach;
    out.push(line);
  });
  return { cols, rows: out };
}

class DocReader {
  private wd: Uint8Array;
  private tbl: Uint8Array;
  /** The Data stream, where properties too big for a formatting page are ([MS-DOC] Data Stream); not every file has one. */
  private data: Uint8Array | undefined;
  private dataDepth = 0;
  private warnings = new Set<string>();
  private tableCells = new CellRoom(this.warnings);
  private b = new DocBuilder();
  private fonts: string[] = [];
  /** The fonts (by index) the file says are symbol fonts. */
  private signFonts = new Set<number>();
  /** Each style's built-in identifier (sti: 1 to 9 the headings), by its index. */
  private sti: number[] = [];
  /** Each style's own character formatting and the style it is based on, by its index. */
  private styleChp: { base: number; chp: Chp; pap?: Pap; list?: { ilfo?: number; level?: number; off?: boolean } }[] = [];
  /** Paragraph formatting each style gives, worked out through the styles it is based on. */
  private resolvedPap = new Map<number, Pap>();
  /** Character formatting each style gives its text, worked out through the styles it is based on. */
  private resolved = new Map<number, Chp>();
  /** The font text has when nothing says otherwise (the stylesheet's default). */
  private defaultFont: number | undefined;
  /** The lists (PlfLst), by their list id, each as its levels; and the list overrides (PlfLfo) the paragraphs name (ilfo, from 1). */
  private lists = new Map<number, ListLevel[]>();
  private overrides: ListOverride[] = [];
  /** The numbers the paragraphs of each list have had, by level, as Word counts them (a list goes on past plain paragraphs). */
  private wordCount = new Map<string, (number | undefined)[]>();
  /** The levels of each list override (ilfo:level) that it has started again already. */
  private lfoBegun = new Set<string>();
  /** The numbers as the reader's own list counting gives them, to tell where Word's differ (a list starting at another number, or again). */
  private counter = new ListCounter();
  /** A list paragraph was cut at a page break: its second part goes on in the same item. */
  private cutList: ParaStyle | null = null;

  constructor(streams: Map<string, Uint8Array>) {
    this.wd = streams.get('WordDocument')!;
    const flags = this.u16(this.wd, 0x0a);
    if (this.u16(this.wd, 0) !== 0xa5ec) throw new Error('This is not a Word document.');
    if (flags & 0x0100) throw new Error('This document is protected with a password. Open it in Word, take the password off, and save it again.');
    const tbl = streams.get(flags & 0x0200 ? '1Table' : '0Table');
    if (!tbl) throw new Error('This Word document is damaged (it has no table stream).');
    this.tbl = tbl;
    this.data = streams.get('Data');
  }

  /** Paragraph properties kept in the Data stream, by their offset there (rows alike can share them); null while being read, so a chain that comes back to itself ends. */
  private dataPaps = new Map<number, Pap | null>();
  /** How many bytes of them are still read: all the stream's once, and more for those read again over a row; a damaged file can put many over the same bytes. */
  private dataBudget = -1;
  /** How many cells merging and splitting still goes over, and copying a row (a real table has at most 63 in a row). */
  private cellWork = 20_000_000;
  private takeCells = (cells: number): boolean => {
    if (cells > this.cellWork) { this.warnings.add(TABLES_CUT_NOTE); return false; }
    this.cellWork -= cells;
    return true;
  };

  /** The paragraph properties at an offset of the Data stream: a PrcData ([MS-DOC]: the size of its sprms, at most 0x3FA2, then the sprms). `row`: the table row given before them, which they can change (cells merged). */
  private dataPap(at: number, row?: Pap['row']): Pap | null {
    const kept = row ? undefined : this.dataPaps.get(at);
    if (kept !== undefined) return kept;
    const d = this.data;
    // (each is read inside the one that names it: only so deep)
    if (!d || at + 2 > d.length || this.dataDepth >= 8) return null;
    if (this.dataBudget < 0) this.dataBudget = d.length + 20_000_000;
    const n = this.u16(d, at);
    if (!n || n > 0x3fa2 || at + 2 + n > d.length || n > this.dataBudget || (row && !this.takeCells(row.across.length))) return null;
    this.dataBudget -= n;
    if (!row) this.dataPaps.set(at, null);
    this.dataDepth++;
    try {
      const got = readPapSprms(d, at + 2, at + 2 + n, row ? { row: { edges: row.edges, across: [...row.across], down: [...row.down] } } : {}, (next, r) => this.dataPap(next, r), this.takeCells);
      if (!row) this.dataPaps.set(at, got);
      return got;
    } finally { this.dataDepth--; }
  }

  private u16(b: Uint8Array, at: number): number { return at + 2 <= b.length ? b[at] | (b[at + 1] << 8) : 0; }
  private u32(b: Uint8Array, at: number): number { return at + 4 <= b.length ? (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0 : 0; }

  read(): { doc: DocText; warnings: string[] } {
    const wd = this.wd;
    const csw = this.u16(wd, 32);
    const lw = 34 + csw * 2 + 2;
    const cslw = this.u16(wd, lw - 2);
    const ccpText = this.u32(wd, lw + 12), ccpFtn = this.u32(wd, lw + 16);
    // what is in the other stories (comments, endnotes, text boxes, [MS-DOC] 2.5.4 FibRgLw97: ccpAtn at 28, ccpEdn at 32,
    // ccpTxbx at 36, ccpHdrTxbx at 40) isn't read: said, not dropped unsaid
    // (each only where the FIB's list of counts reaches it: cslw is 22 in Word 97 and later)
    const ccp = (byte: number) => (cslw > byte / 4 ? this.u32(wd, lw + byte) : 0);
    if (ccp(32) > 0) this.warnings.add('Endnotes were left out: open the file in Word and save it as .docx to keep them.');
    if (ccp(28) > 0) this.warnings.add('Comments were left out: open the file in Word and save it as .docx to keep them.');
    if (ccp(36) > 0 || ccp(40) > 0) this.warnings.add('Text boxes were left out: open the file in Word and save it as .docx to keep them.');
    const ccpHdd = ccp(20);
    const fcl = lw + cslw * 4 + 2;
    const fcLcb = (k: number) => ({ fc: this.u32(wd, fcl + 8 * k), lcb: this.u32(wd, fcl + 8 * k + 4) });
    this.readFonts(fcLcb(15));
    this.readStyles(fcLcb(1));
    // (fcPlfLst and fcPlfLfo: FibRgFcLcb97 entries 73 and 74, [MS-DOC] 2.5.6)
    this.readLists(fcLcb(73), fcLcb(74));
    // (the header document follows the footnote document: read as far as its stories are looked at, for the headers' note)
    const chars = this.pieces(fcLcb(33), ccpText + ccpFtn + ccpHdd);
    if (this.hasHeaders(fcLcb(11), chars, ccpText + ccpFtn, ccpHdd)) this.warnings.add('Headers and footers were left out: open the file in Word and save it as .docx to keep them.');
    const chp = this.bins(fcLcb(12), (b, from, to) => readChp(b, from, to), 'chp');
    const pap = this.bins(fcLcb(13), (b, from, to) => readPap(b, from, to, (at, row) => this.dataPap(at, row), this.takeCells), 'pap');
    // (SttbfBkmk, PlcfBkf: FibRgFcLcb97 entries 21 and 22, [MS-DOC] 2.5.6, as the example of a bookmark there shows them at 0x142 and 0x14A)
    // (the footnotes' characters follow the text's, 2.4.1: a bookmark in a footnote starts there)
    const marks = this.bookmarks(fcLcb(21), fcLcb(22), ccpText + ccpFtn);
    const notes = this.footnotes(fcLcb(2), fcLcb(3), ccpText, ccpFtn, chars, chp, pap, marks);
    this.text(chars.slice(0, ccpText), chp, pap, notes, marks, this.sections(fcLcb(6)));
    const first = this.firstPage;
    const doc = this.b.finish(first ? { page: { ...this.b.doc.page, ...first } } : {});
    keepUsedMarks(doc);
    return { doc, warnings: [...this.warnings] };
  }

  /**
   * How each section starts (sprmSBkc, 0x3009: 0 on the same page, 1 a new column, 2 a new page, as one
   * that doesn't say, 3 and 4 an even or odd page), by the character it starts at: PlcfSed ([MS-DOC] 2.8.26, FibRgFcLcb97
   * entry 6: the places, one more than there are sections, then a Sed of 12 bytes for each, its fcSepx at 2) and the Sepx
   * (2.9.245: its size in two bytes, then its sprms) each Sed gives the place of in the WordDocument stream, or -1 for none.
   * With its columns: how many (sprmSCcolumns, 0x500B: one less than there are) and the space between them (sprmSDxaColumns,
   * 0x900C, half an inch when not given), as docx-read's w:cols.
   */
  private sections({ fc, lcb }: { fc: number; lcb: number }): Map<number, Section> {
    const out = new Map<number, Section>();
    const n = Math.floor((Math.min(lcb, Math.max(0, this.tbl.length - fc)) - 4) / 16);
    // (a damaged file can put every section's properties over the same bytes: no more read in all than the stream holds)
    let budget = this.wd.length;
    for (let i = 0; i < n; i++) {
      let kind = 2, count = 1, gap = COL_GAP;
      const at = this.u32(this.tbl, fc + 4 * (n + 1) + 12 * i + 2);
      const cb = at !== 0xffffffff && at + 2 <= this.wd.length ? Math.min(this.u16(this.wd, at), this.wd.length - at - 2) : 0;
      if (cb <= budget) {
        budget -= cb;
        for (const [s, op] of sprms(this.wd, at + 2, at + 2 + cb)) {
          if (s === 0x3009) kind = this.wd[op];
          else if (s === 0x500b) count = this.u16(this.wd, op) + 1;
          else if (s === 0x900c) gap = this.u16(this.wd, op) / 20;
        }
      }
      // (Word has at most 44: more is a damaged count, and is one column)
      const cols = count > 44 ? 1 : count;
      if (cols > 4) this.warnings.add('Sections with more than four columns are shown as one column.');
      out.set(this.u32(this.tbl, fc + 4 * i), { kind, page: cols > 1 && cols <= 4 ? { cols, ...(Math.abs(gap - COL_GAP) > 0.5 ? { colGap: gap } : {}) } : {} });
    }
    return out;
  }

  /**
   * The bookmarks of the text and its footnotes, by the character each starts at: the names of SttbfBkmk ([MS-DOC] SttbfBkmk: an STTB of
   * extended characters, fExtend 0xFFFF, cData, cbExtra 0, then each name as its length and UTF-16 characters, 1 to 40 of them)
   * and the starts of PlcfBkf (2.8.10: the character positions of the starts, one more than there are bookmarks, then an FBKF of
   * 4 bytes for each). The nth name belongs to the nth start (the example of a bookmark in [MS-DOC], "parallel to the SttbfBkmk").
   * Only a start inside those (before `endCp`) counts; a name met again is the first one's.
   */
  private bookmarks(names: { fc: number; lcb: number }, starts: { fc: number; lcb: number }, endCp: number): Map<number, string[]> {
    const out = new Map<number, string[]>();
    const t = this.tbl;
    if (names.lcb < 6 || names.fc + 6 > t.length || starts.lcb < 12 || starts.fc + 12 > t.length) return out;
    if (this.u16(t, names.fc) !== 0xffff) return out;
    const count = Math.min(this.u16(t, names.fc + 2), 0x3ffc);
    const end = Math.min(t.length, names.fc + names.lcb);
    // (a name is its length then its characters; a cbExtra other than 0 isn't one of these tables)
    if (this.u16(t, names.fc + 4) !== 0) return out;
    const startsEnd = Math.min(t.length, starts.fc + starts.lcb);
    const n = Math.floor((startsEnd - starts.fc - 4) / 8);
    const seen = new Set<string>();
    let at = names.fc + 6;
    for (let i = 0; i < count && i < n && at + 2 <= end; i++) {
      const cch = this.u16(t, at);
      at += 2;
      if (at + 2 * cch > end) break;
      let name = '';
      for (let k = 0; k < Math.min(cch, 40); k++) name += String.fromCharCode(this.u16(t, at + 2 * k));
      at += 2 * cch;
      const cp = this.u32(t, starts.fc + 4 * i);
      if (!name || seen.has(name) || cp >= endCp) continue;
      seen.add(name);
      const list = out.get(cp);
      if (list) list.push(name); else out.set(cp, [name]);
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
  private hasHeaders({ fc, lcb }: { fc: number; lcb: number }, chars: { ch: string }[], base: number, ccpHdd: number): boolean {
    if (ccpHdd <= 0 || lcb < 8 || fc + 8 > this.tbl.length) return false;
    const n = Math.floor(Math.min(lcb, this.tbl.length - fc) / 4);
    const cp = (i: number) => this.u32(this.tbl, fc + 4 * i);
    // (a damaged file can give any numbers: only the characters there are, none looked at twice over, and not the guard mark at a story's end)
    const end = Math.min(ccpHdd, chars.length - base);
    let budget = Math.max(0, end);
    for (let k = 6; k < n - 2; k++) {
      const from = cp(k), to = Math.min(cp(k + 1), end);
      for (let c = from; c < to - 1 && budget-- > 0; c++) if (chars[base + c].ch !== '\r') return true;
    }
    return false;
  }

  /** A level (LVL: its LVLF, the paragraph and character properties, and its number text) at `at`, with how many bytes it takes; null past the stream. */
  private level(at: number, level: number): { lvl: ListLevel; size: number } | null {
    const t = this.tbl;
    if (at + 28 > t.length) return null;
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
      // (a non-breaking hyphen and an optional one, as the body text reads them: a label is one line of text)
      text += c < 9 ? `%${c + 1}` : c === 0x1e ? '\u2011' : c === 0x1f ? '' : String.fromCharCode(c);
    }
    const from = at + 28 + t[at + 25], font = nfc === NFC_BULLET && from + t[at + 24] <= t.length ? readChp(t, from, from + t[at + 24]).font : undefined;
    return { lvl: { start, ...wordsLevel(nfc, text, level), ...(font !== undefined ? { font } : {}) }, size: body + 2 + 2 * cch };
  }

  /**
   * The lists and their overrides, for telling a numbered list from a bulleted one and where each
   * starts. PlfLst ([MS-DOC] 2.9.? ): a count, a LSTF (28 bytes: its list id and whether it has one
   * level or nine) for each list, then their LVLs one after another; PlfLfo: a count, a LFO (16
   * bytes: the list id and the number of level overrides) for each override, then each one's LFOData.
   */
  private readLists(lst: { fc: number; lcb: number }, lfo: { fc: number; lcb: number }): void {
    const t = this.tbl;
    if (lst.lcb >= 2 && lst.fc + 2 <= t.length) {
      const count = Math.min(this.u16(t, lst.fc), Math.floor((Math.min(lst.lcb, t.length - lst.fc) - 2) / 28));
      let at = lst.fc + 2 + 28 * count;
      for (let i = 0; i < count; i++) {
        const lsid = this.u32(t, lst.fc + 2 + 28 * i);
        // (fSimpleList: the list has one level, not nine)
        const n = t[lst.fc + 2 + 28 * i + 26] & 1 ? 1 : 9;
        const levels: ListLevel[] = [];
        for (let k = 0; k < n; k++) {
          const got = this.level(at, k);
          if (!got) break;
          levels.push(got.lvl);
          at += got.size;
        }
        if (levels.length) this.lists.set(lsid, levels);
      }
    }
    if (lfo.lcb >= 4 && lfo.fc + 4 <= t.length) {
      const count = Math.min(this.u32(t, lfo.fc), Math.floor((Math.min(lfo.lcb, t.length - lfo.fc) - 4) / 16));
      let at = lfo.fc + 4 + 16 * count;
      for (let i = 0; i < count; i++) {
        const base = lfo.fc + 4 + 16 * i;
        const o: ListOverride = { lsid: this.u32(t, base), levels: new Map() };
        this.overrides.push(o);
        // LFOData: a cp (4 bytes), then one LFOLVL for each level overridden: iStartAt (4 bytes), then
        // iLvl (4 bits), fStartAt and fFormatting (flags in the next 4 bytes), and a LVL when fFormatting is set
        const n = t[base + 12];
        at += 4;
        for (let k = 0; k < n && at + 8 <= t.length; k++) {
          const start = Math.max(0, Math.min(32767, this.u32(t, at) | 0)), flags = this.u32(t, at + 4);
          at += 8;
          const entry: { start?: number; lvl?: ListLevel } = {};
          if (flags & 0x10) entry.start = start;
          if (flags & 0x20) {
            const got = this.level(at, flags & 0x0f);
            if (!got) break;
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
  private listItem(p: Pap): { kind: 'bullet' | 'number' | 'none'; level: number; want: number; scheme?: string; bullet?: string } | null {
    const o = p.ilfo !== undefined ? this.overrides[p.ilfo - 1] : undefined;
    const levels = o ? this.lists.get(o.lsid) : undefined;
    if (!o || !levels) return null;
    const level = Math.max(0, Math.min(8, p.level ?? 0));
    const over = o.levels.get(level);
    const lvl = over?.lvl ?? levels[Math.min(level, levels.length - 1)];
    // (its sign where it isn't the one the level has by default, as docx-read and rtf keep it; a level's number in its place is none)
    const bullet = lvl.nfc === NFC_BULLET && !/^%\d/.test(lvl.text) ? bulletIn(lvl.text, lvl.font !== undefined ? this.fonts[lvl.font] : undefined) : undefined;
    if (lvl.nfc === NFC_BULLET) return { kind: 'bullet', level, want: 0, ...(bullet && bullet !== defaultBullet(level) ? { bullet } : {}) };
    // (no number at all: a paragraph that is indented as a list item is, with nothing in front of it)
    if (lvl.nfc === NFC_NONE) return { kind: 'none', level, want: 0 };
    // (the list's paragraphs count on together, whichever override they name; an override starts again
    // only the levels its LFOLVL says so for, fStartAt, from iStartAt, where it is first used at that level:
    // [MS-DOC] 2.9.133 LFOLVL; a level it only reformats, fFormatting, counts on with the list)
    const key = `lst${o.lsid}`;
    const seen = this.wordCount.get(key) ?? [];
    const begins = over?.start !== undefined && !this.lfoBegun.has(`${p.ilfo}:${level}`);
    if (begins) this.lfoBegun.add(`${p.ilfo}:${level}`);
    const want = begins ? over!.start! : seen[level] === undefined ? lvl.start : seen[level]! + 1;
    seen[level] = want;
    seen.length = level + 1;
    this.wordCount.set(key, seen);
    return { kind: 'number', level, want, ...schemeOfLevels(levels.map((l, i) => (o.levels.get(i)?.lvl ?? l)), Math.min(level, levels.length - 1)) };
  }

  private readFonts({ fc, lcb }: { fc: number; lcb: number }): void {
    const t = this.tbl;
    if (!lcb) return;
    let at = fc;
    let count = this.u16(t, at);
    at += 2;
    if (count === 0xffff) { count = this.u16(t, at); at += 2; }
    at += 2; // cbExtra
    // budget: a 16-bit number, and each name takes a byte or more of the font table
    for (let i = 0; i < count && at < fc + lcb; i++) {
      const cb = t[at];
      const start = at + 1 + 39;
      let name = '';
      for (let k = start; k + 1 < at + 1 + cb; k += 2) {
        const c = this.u16(t, k);
        if (!c) break;
        name += String.fromCharCode(c);
      }
      // ([MS-DOC] FFN: its chs, the character set, after the ffid and the weight; 2 is SYMBOL_CHARSET)
      if (t[at + 4] === 2) this.signFonts.add(this.fonts.length);
      this.fonts.push(name);
      at += 1 + cb;
    }
  }

  private readStyles({ fc, lcb }: { fc: number; lcb: number }): void {
    const t = this.tbl;
    if (!lcb) return;
    const cbStshi = this.u16(t, fc);
    const cstd = this.u16(t, fc + 2);
    // the STD's fixed part: 10 bytes (Word 97), 18 from Word 2000 on
    const cbBase = this.u16(t, fc + 4) || 10;
    // the default fonts (rgftcStandardChpStsh): the first, for Latin text
    if (cbStshi >= 14) this.defaultFont = this.u16(t, fc + 2 + 12);
    let at = fc + 2 + cbStshi;
    // budget: a 16-bit number, and each style takes 2 bytes or more of the style sheet
    for (let i = 0; i < cstd && at < fc + lcb; i++) {
      const cb = this.u16(t, at);
      at += 2;
      this.sti.push(cb ? this.u16(t, at) & 0x0fff : 0x0ffe);
      this.styleChp.push(cb ? this.styleFormatting(at, cb, cbBase) : { base: 0x0fff, chp: {} });
      at += cb;
    }
  }

  /** A style's own character formatting (its UpxChpx) and paragraph formatting (its UpxPapx), and the style it is based on. */
  private styleFormatting(at: number, cb: number, cbBase: number): { base: number; chp: Chp; pap?: Pap; list?: { ilfo?: number; level?: number; off?: boolean } } {
    const t = this.tbl, end = at + cb;
    const stk = this.u16(t, at + 2) & 0x000f;
    const base = this.u16(t, at + 2) >> 4;
    const cupx = this.u16(t, at + 4) & 0x000f;
    let p = at + cbBase;
    if (p + 2 > end) return { base, chp: {} };
    // the name: its length, then that many UTF-16 characters and a 0
    p += 2 + 2 * this.u16(t, p) + 2;
    // paragraph styles: the paragraph's then the characters' formatting; character styles: the characters'
    const chpx = stk === 1 ? 1 : stk === 2 ? 0 : -1;
    let list: { ilfo?: number; level?: number; off?: boolean } | undefined;
    let own: Pap | undefined;
    // budget: four bits, 15 at most
    for (let k = 0; k < cupx && p + 2 <= end; k++) {
      const n = this.u16(t, p);
      // a paragraph style's list ([MS-DOC] 2.9.325 UpxPapx: its istd, then its sprms; sprmPIlfo and sprmPIlvl):
      // a List Number or numbered heading style numbers the paragraphs in it that name no list of their own
      if (stk === 1 && k === 0 && n >= 2) {
        const pap = readPap(t, p + 2, Math.min(end, p + 2 + n), undefined, this.takeCells);
        own = styledPap(pap);
        if (pap.ilfo !== undefined || pap.level !== undefined || pap.list === false) list = { ...(pap.ilfo !== undefined ? { ilfo: pap.ilfo } : {}), ...(pap.level !== undefined ? { level: pap.level } : {}), ...(pap.list === false ? { off: true } : {}) };
      }
      if (k === chpx) return { base, chp: readChp(t, p + 2, Math.min(end, p + 2 + n)), ...(own ? { pap: own } : {}), ...(list ? { list } : {}) };
      p += 2 + n + (n % 2);
    }
    return { base, chp: {}, ...(own ? { pap: own } : {}), ...(list ? { list } : {}) };
  }

  /** The list a paragraph style (and the styles it is based on) puts its paragraphs in, if any: its list override (ilfo) and level. */
  private styleList(istd: number | undefined, depth = 0): { ilfo?: number; level?: number } | null {
    if (istd === undefined || istd >= this.styleChp.length || depth > 10) return null;
    const s = this.styleChp[istd];
    if (s.list?.off) return null;
    const up = s.base !== 0x0fff && s.base !== istd ? this.styleList(s.base, depth + 1) : null;
    if (!s.list && !up) return null;
    return { ...up, ...s.list };
  }

  /** A paragraph's properties with its style's list, when it names none of its own (nor takes numbering off). */
  private withStyleList(p: Pap): Pap {
    if (p.list !== undefined) return p;
    const l = this.styleList(p.istd);
    if (!l?.ilfo) return p;
    return { ...p, list: true, ilfo: l.ilfo, ...(p.level === undefined && l.level !== undefined ? { level: l.level } : {}) };
  }

  /** The paragraph formatting a style gives (with what the styles it is based on give). */
  private styleParaLook(istd: number | undefined, depth = 0): Pap {
    if (istd === undefined || istd >= this.styleChp.length || depth > 10) return {};
    const got = this.resolvedPap.get(istd);
    if (got) return got;
    const s = this.styleChp[istd];
    const out: Pap = { ...(s.base !== 0x0fff && s.base !== istd ? this.styleParaLook(s.base, depth + 1) : {}), ...s.pap };
    this.resolvedPap.set(istd, out);
    return out;
  }

  /** The character formatting a style gives (with what the styles it is based on give). */
  private styleLook(istd: number | undefined, depth = 0): Chp {
    if (istd === undefined || istd >= this.styleChp.length || depth > 10) return {};
    const got = this.resolved.get(istd);
    if (got) return got;
    const s = this.styleChp[istd];
    const out = overlay(s.base !== 0x0fff && s.base !== istd ? this.styleLook(s.base, depth + 1) : {}, s.chp);
    this.resolved.set(istd, out);
    return out;
  }

  /** Each run's formatting worked out, by its paragraph's style (the same for every character of a run). */
  private chpCache = new WeakMap<Chp, Map<number, Chp>>();

  /** A run's formatting: its paragraph style's, then its character style's, then its own. */
  private chpAt(c: Chp, para: Pap | undefined): Chp {
    // (no style sheet: the run's own, worked out once all the same, under one key)
    const plain = !this.styleChp.length;
    const istd = plain ? -1 : para?.istd ?? 0;
    let byStyle = this.chpCache.get(c);
    if (!byStyle) { byStyle = new Map(); this.chpCache.set(c, byStyle); }
    let got = byStyle.get(istd);
    if (!got) {
      got = plain ? overlay({}, c) : overlay({ ...this.styleLook(istd), ...defined(this.styleLook(c.istd)) }, c);
      if (!plain) got.plain = this.styleLook(istd).font;
      byStyle.set(istd, got);
    }
    return got;
  }

  /** Each character of the text (cp 0 to `n`) with its offset in the WordDocument stream. */
  private pieces({ fc, lcb }: { fc: number; lcb: number }, n: number): { ch: string; fc: number }[] {
    const t = this.tbl, wd = this.wd;
    let at = fc;
    const end = fc + lcb;
    while (at < end && t[at] === 0x01) at += 3 + this.u16(t, at + 1);
    if (t[at] !== 0x02) throw new Error('This Word document is damaged (its text could not be found).');
    const size = this.u32(t, at + 1);
    at += 5;
    // (a damaged file can give any sizes: no more pieces than the table holds, no more text than the stream)
    const count = Math.floor(Math.min((size - 4) / 12, Math.max(0, (Math.min(end, t.length) - at - 4) / 12)));
    n = Math.min(n, wd.length);
    const out: { ch: string; fc: number }[] = [];
    for (let i = 0; i < count && out.length < n; i++) {
      const cp0 = this.u32(t, at + 4 * i), cp1 = this.u32(t, at + 4 * (i + 1));
      const raw = this.u32(t, at + 4 * (count + 1) + 8 * i + 2);
      const packed = (raw & 0x40000000) !== 0;
      const start = packed ? (raw & ~0x40000000) / 2 : raw;
      // budget: each pass adds a character, up to n (no more than the stream's bytes)
      for (let k = 0; k < cp1 - cp0 && out.length < n; k++) {
        const f = packed ? start + k : start + 2 * k;
        // a piece that runs past the end of the stream stops there
        if (f + (packed ? 1 : 2) > wd.length) break;
        const ch = packed ? fromCp1252(wd[f]) : String.fromCharCode(this.u16(wd, f));
        out.push({ ch, fc: f });
      }
    }
    if (n > 0 && !out.length) throw new Error('This Word document is damaged (its text could not be found).');
    return out;
  }

  /** A bin table (PlcBteChpx or PlcBtePapx) read through its FKP pages. */
  private bins<T>({ fc, lcb }: { fc: number; lcb: number }, parse: (b: Uint8Array, from: number, to: number) => T, kind: 'chp' | 'pap'): FcRun<T>[] {
    const t = this.tbl, wd = this.wd;
    // (no more entries than the table stream holds, whatever a damaged header says; each page read once)
    const n = Math.floor((Math.min(lcb, Math.max(0, t.length - fc)) - 4) / 8);
    const out: FcRun<T>[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) {
      const pn = this.u32(t, fc + 4 * (n + 1) + 4 * i) & 0x3fffff;
      const page = pn * 512;
      if (page + 512 > wd.length || seen.has(page)) continue;
      seen.add(page);
      const crun = wd[page + 511];
      for (let k = 0; k < crun; k++) {
        const from = this.u32(wd, page + 4 * k), to = this.u32(wd, page + 4 * (k + 1));
        let v: T;
        if (kind === 'chp') {
          const off = wd[page + 4 * (crun + 1) + k] * 2;
          v = off ? parse(wd, page + off + 1, page + off + 1 + wd[page + off]) : parse(wd, 0, 0);
        } else {
          const off = wd[page + 4 * (crun + 1) + 13 * k] * 2;
          if (!off) { v = parse(wd, 0, 0); } else {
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

  /** How many characters of the text each mark typed by hand takes, by its place (0 for a picture, which stays). */
  private typedMarks = new Map<number, number>();

  /** The footnotes' text (each a note object), by the place of its mark in the text. */
  private footnotes(ref: { fc: number; lcb: number }, txt: { fc: number; lcb: number }, ccpText: number, ccpFtn: number, chars: { ch: string; fc: number }[], chp: FcRun<Chp>[], pap: FcRun<Pap>[], bookmarks: Map<number, string[]>): Map<number, DocObject> {
    const out = new Map<number, DocObject>();
    if (!ref.lcb || !txt.lcb || !ccpFtn) return out;
    const storyEnd = Math.min(chars.length, ccpText + ccpFtn);
    const t = this.tbl;
    // (no more notes than both tables hold, whatever a damaged header says)
    // (the marks' own number says where what follows their places starts)
    const marked = Math.floor((Math.min(ref.lcb, Math.max(0, t.length - ref.fc)) - 4) / 6), n = Math.min(marked, Math.floor((Math.min(txt.lcb, Math.max(0, t.length - txt.fc)) - 4) / 4));
    // (each note its own part of the footnotes' text: a damaged file can give many the same part. What was read before is
    // read again for as many characters as there are in all, so that one wrong note takes nothing from those after it)
    const read = new Uint8Array(Math.max(0, storyEnd - ccpText));
    let again = read.length;
    for (let i = 0; i < n; i++) {
      const at = this.u32(t, ref.fc + 4 * i);
      // (its FRD, after the places, [MS-DOC] 2.9.72: 0 for a mark typed by hand, which stands in the text itself)
      const typed = this.u16(t, ref.fc + 4 * (marked + 1) + 2 * i) === 0 && at < ccpText && (chars[at]?.ch ?? '') > ' ';
      const a = ccpText + this.u32(t, txt.fc + 4 * i), b = ccpText + this.u32(t, txt.fc + 4 * (i + 1));
      const runs: TextRun[] = [];
      /** Each paragraph's end and line break in the note, in order: whether it is a line break. */
      const breaks: boolean[] = [];
      /** The bookmarks that start in the note, each with its paragraph's first line (how many breaks are before it). */
      const marks: { name: string; line: number }[] = [];
      /** The index entries and marked citations in it, the same way. */
      const entries: (Listed & { line: number })[] = [];
      let line = 0;
      // fields as in the text: their codes left out, what they show kept (a link's text links)
      const fields = new FieldStack();
      // (no further than the footnote story: the header story follows it in the characters, and a damaged end is not read into it)
      for (let cp = a; cp < b && cp < storyEnd; cp++) {
        if (!read[cp - ccpText]) read[cp - ccpText] = 1;
        else if (again > 0) again--;
        else { this.warnings.add(NOTES_CUT_NOTE); break; }
        for (const name of bookmarks.get(cp) ?? []) marks.push({ name, line });
        const { ch, fc } = chars[cp];
        const code = ch.charCodeAt(0);
        if (code === 0x13) { fields.begin(); continue; }
        if (code === 0x14 && fields.length) { cp = fields.separate(cp, chars, bookmarks); continue; }
        const c = this.chpAt(lookup(chp, fc) ?? NO_CHP, lookup(pap, fc));
        if (code === 0x15 && fields.length) {
          const entry = c.deleted ? null : fields.listed();
          if (entry) entries.push({ ...entry, line });
          const got = this.overlaid(fields, c, cp), link = fields.link();
          pushAll(runs, this.overlaidRuns(got, { ...this.shownChar(c, ' ').look, ...(link ? { link } : {}) }));
          continue;
        }
        // (what a field in an outer field's instruction shows is part of that instruction, not text)
        const field = fields.code();
        if (field) { field.code += ch; if (!c.deleted) this.entryChar(c, ch, field); if (!c.deleted && !c.hidden) this.readCode(c, ch, field); continue; }
        if (c.deleted || c.hidden) continue;
        if (code === 0x01 || code === 0x08) { this.pictures++; continue; }
        // (a line break, 0x0B, ends a line of the paragraph: the next is a soft line of it, as in the text)
        const text = code === 0x0d || code === 0x0b ? '\n' : code === 0x07 || code === 0x09 ? '\t' : code === 0x1e ? '‑' : code < 0x20 ? '' : ch;
        if (!text) continue;
        const shown = text === ch && code !== 0x09 ? this.shownChar(c, ch) : { text, look: this.look(c) };
        if (!shown.text) continue;
        if (text === '\n') breaks.push(code === 0x0b);
        if (code === 0x0d) line = breaks.length;
        const link = fields.link();
        runs.push({ ...shown.look, ...(link ? { link } : {}), text: shown.text });
      }
      let r = rt.normalizeRuns(runs);
      let mark = '', cut = 0;
      if (typed) {
        // (nothing says how long it is: as much of the text there as the note starts with too, where Word types it again; else what looks the same there)
        const said = rt.plainText(r).trimStart(), end = Math.min(ccpText, chars.length, i + 1 < n ? this.u32(t, ref.fc + 4 * (i + 1)) : ccpText, at + MAX_TYPED_MARK);
        const lookAt = (k: number) => lookup(chp, chars[k].fc), one = lookAt(at);
        // (raised, or in another size, color or font than the text after it: the mark ends there, though the note goes on with the same words)
        const kind = (k: number) => { const { sup, sub, size, color, font } = this.look(this.chpAt(lookAt(k) ?? NO_CHP, lookup(pap, chars[k].fc))); return JSON.stringify([!!sup, !!sub, size, color, font]); }, first = kind(at);
        let there = '', alike = 0;
        // budget: at most MAX_TYPED_MARK characters
        for (let k = at; k < end && chars[k].ch > ' ' && (lookAt(k) === one || kind(k) === first); k++) {
          there += this.shownChar(this.chpAt(lookAt(k) ?? NO_CHP, lookup(pap, chars[k].fc)), chars[k].ch).text || ' ';
          if (lookAt(k) === one && alike === k - at) alike++;
        }
        let same = 0;
        while (same < there.length && there[same] === said[same]) same++;
        // (not half of a character past U+FFFF)
        if (/[\ud800-\udbff]/.test(there[same - 1] ?? '')) same--;
        // (as long as the text goes on in that look, it is no mark of its own: its first character)
        const long = same || (alike <= MAX_NOTE_MARK ? alike : /[\ud800-\udbff]/.test(there[0] ?? '') ? 2 : 1);
        // (a picture of a font such as Wingdings is no character to number the note by: it stays, and the note has its number before it)
        const whole = there.slice(0, long).trim();
        if (whole && !/[\ue000-\uf8ff]/.test(whole)) {
          mark = shortMark(whole);
          if (mark !== whole) this.warnings.add(LONG_MARK_NOTE);
          this.typedMarks.set(at, long);
        } else this.typedMarks.set(at, 0);
        cut = same;
      }
      const text = rt.plainText(r);
      const start = text.length - text.trimStart().length + cut;
      const trimmed = trimEndNewlines(text.slice(start).trimStart());
      const lead = text.length - text.slice(start).trimStart().length;
      r = rt.sliceRuns(r, lead, lead + trimmed.length);
      // (each paragraph after the first follows a break: those cut from its start are passed over)
      const skipped = text.slice(0, lead).split('\n').length - 1;
      const after = breaks.slice(skipped, skipped + paraCount(trimmed) - 1);
      const paras: ParaStyle[] = [{}, ...after.map((soft): ParaStyle => (soft ? { soft: true } : {}))];
      // (one on a line cut from the note's start or end is on the first or last line kept)
      const paraOf = (l: number) => paras[Math.max(0, Math.min(paras.length - 1, l - skipped))];
      for (const m of marks) (paraOf(m.line).marks ??= []).push(m.name);
      for (const { line: l, ...e } of entries) withListed(paraOf(l), [e]);
      out.set(at, { kind: 'note', runs: r.length ? r : [{ text: '' }], ...(marks.length || entries.length || after.some(Boolean) ? { paras } : {}), ...(mark ? { mark } : {}) });
    }
    return out;
  }

  /** The first section's columns, when it has more than one. */
  private firstPage: Section['page'] | null = null;

  /**
   * The innermost field ended at a character that looks as `c`: the text it is on where it lays characters over one another and has no result
   * (Word's phonetic guides and enclosed characters: overlaidText), or its equation; else null. In another field's instruction it is part of that.
   */
  private overlaid(fields: FieldStack, c: Chp, at: number): Overlaid | null {
    const code = fields.end(at), got = code !== undefined ? equationText(code.seen, code.looks) : null, outer = fields.code();
    if (code === undefined || c.deleted || c.hidden) return null;
    if (outer && isEqCode(outer, outer.seen)) {
      const sign = symbolSign(code.seen, this.shownChar(c, ' ').look.font ?? '');
      const text = sign && !sign.sign ? (rt.isSymbolFont(sign.font ?? '') ? rt.fromSymbolFont(sign.ch) : sign.ch) : undefined;
      const as = { inst: outer.seen, looks: (outer.looks ??= []) };
      eqWithin(as, { inst: code.seen, looks: code.looks ?? [] }, got, text);
      outer.seen = as.inst;
      return null;
    }
    if (!got) return null;
    if (outer) {
      const text = plainOfEq(got);
      outer.code += text;
      if (outer.entry !== undefined && ENTRY_START.test(outer.entry)) outer.entry += text;
      outer.seen += text;
      return null;
    }
    if (got.note) this.warnings.add(got.note);
    return got;
  }

  /** What overlaid gives as runs of text in the look round it: its text, its raised and lowered parts, or its equation. */
  private overlaidRuns(got: Overlaid | null, look: rt.RunStyle): TextRun[] {
    if (!got) return [];
    if (got.tex !== undefined) return [{ ...look, obj: this.b.reserve({ kind: 'math', tex: got.tex }), text: '\ufffc' }];
    if (got.parts) return got.parts.filter((p) => p.text).map((p) => ({ ...look, sup: p.at === 'up' || undefined, sub: p.at === 'do' || undefined, text: p.text }));
    return got.text ? [{ ...look, text: got.text }] : [];
  }

  /**
   * The next character of a field's instruction, onto what an index entry or a marked citation says (Word's XE and TA fields, which it hides): a sign
   * put in with Insert > Symbol, a Symbol letter and a non-breaking hyphen as they show. Of any other field, only its first letter is.
   */
  private entryChar(c: Chp, ch: string, field: { entry?: string }): void {
    const was = field.entry ?? '';
    if (!ENTRY_START.test(was)) return;
    // (the instruction's own signs are themselves, whatever font they are in)
    field.entry = was + (ch === '\x1e' ? '\u2011' : ch === '\x1f' ? '' : /["\\:]/.test(ch) ? ch : this.shownChar(c, ch).text.replace(/[\ue000-\uf8ff]/g, ''));
  }

  /** The next character of a field's instruction, onto what is read of it (codeChar). */
  private readCode(c: Chp, ch: string, field: { seen: string; looks?: EqLook[]; sw?: CodeAt; open?: boolean[] }): void {
    // (raised and lowered text of an equation; a Symbol letter is read as the character it shows)
    const pos = eqPos(c.sup, c.sub, c.raise);
    if (pos || field.looks) eqLook((field.looks ??= []), field.seen.length, pos);
    // (a character put in with Insert > Symbol, which the text has as a "(": the sign it shows, but for one of a font such as Wingdings)
    const sign = c.special && ch === '(' && c.symbol ? this.shownChar(c, ch).text : null;
    if (sign === null) {
      const at = field.sw;
      field.seen += this.codeChar(c, ch, field);
      if (at === 'switch' || at === 'text') { if (ch === '(') (field.open ??= []).push(false); else if (ch === ')') field.open?.pop(); }
      return;
    }
    // (which has no character of its own to show here: it is left out, with a backslash before it)
    if (!sign || /[\ue000-\uf8ff]/.test(sign)) {
      if (field.sw === 'slash' || field.sw === 'escaped') { field.sw = field.sw === 'slash' ? 'text' : 'quotes'; field.seen = field.seen.slice(0, -1); }
      return;
    }
    if (field.sw === 'slash') {
      field.sw = 'text';
      // (the backslash makes it itself: only a sign that parts or ends what a switch holds needs it still)
      if (!/[\\(),;]/.test(sign)) field.seen = field.seen.slice(0, -1);
    }
    // (one that is a bracket itself opens what the switch holds)
    else if (field.sw === 'switch' && sign === '(') { field.sw = 'text'; (field.open ??= []).push(true); }
    // (a quote mark opens and closes as a typed one does)
    else if (field.sw === 'escaped') field.sw = 'quotes';
    else if (sign === '"' && field.sw === 'quotes') field.sw = 'switch';
    else if (sign === '"' && field.sw === 'switch') field.sw = 'quotes';
    // (a backslash, comma or bracket in what a switch holds is text, not the start of another, nor what parts or ends it; but one put in this way ends what one opened)
    else if (field.sw === 'text' && /[\\(),;]/.test(sign)) { if (sign === ')' && field.open?.at(-1)) field.open.pop(); else field.seen += '\\'; }
    else if (sign === '\\' && field.sw === 'quotes') field.sw = 'escaped';
    field.seen += sign;
  }

  /**
   * A character of a field's instruction as it shows: a letter in brackets in the Symbol font is the Greek one it shows (as in the text: shownChar), but a
   * switch's own letters (\up) and the backslash are themselves.
   */
  private codeChar(c: Chp, ch: string, field: { sw?: CodeAt }): string {
    const was = field.sw;
    // (a backslash before a letter or a * starts a switch, which goes on to its bracket; before anything else it makes that an ordinary character, itself)
    if (was === 'slash') { field.sw = /[a-z*]/i.test(ch) ? 'switch' : 'text'; return ch; }
    if (was === 'escaped') { field.sw = 'quotes'; return ch; }
    if (was === 'quotes') { if (ch === '"') field.sw = 'switch'; else if (ch === '\\') field.sw = 'escaped'; return ch; }
    if (ch === '\\') field.sw = 'slash';
    else if (was === 'switch' && ch === '"') field.sw = 'quotes';
    else if (ch === '(' && was === 'switch') field.sw = 'text';
    // (before its first switch are the field's own words)
    if (field.sw !== 'text' || was === 'switch' || c.font === undefined || ch < ' ' || !rt.isSymbolFont(this.fonts[c.font])) return ch;
    return this.shownChar(c, ch).text;
  }

  /** Pictures and drawn shapes left out (in the text and the notes). */
  private pictures = 0;
  private looks = new WeakMap<Chp, rt.RunStyle>();

  private look(c: Chp): rt.RunStyle {
    let got = this.looks.get(c);
    if (!got) { got = this.lookOf(c); this.looks.set(c, got); }
    return got;
  }

  /** Each run's look when its characters are the Symbol font's: in its paragraph's own font. */
  private symbolLooks = new WeakMap<Chp, rt.RunStyle>();

  /**
   * A character as it shows, with its look. One put in with Insert > Symbol is kept as a ( whose sprmCSymbol gives
   * the real one ([MS-DOC] 2.6.1, sprmCSymbol); one of the Symbol font, however put in, is the Greek letter or sign it
   * shows; one of another symbol font (Wingdings) stays in that font at its code there, U+F020 to U+F0FF (as docx-read's w:sym).
   */
  private shownChar(c: Chp, ch: string): { text: string; look: rt.RunStyle } {
    const sym = c.special && ch === '(' ? c.symbol : undefined;
    if (!sym && c.font === undefined) return { text: ch, look: this.look(c) };
    const font = this.fonts[sym ? sym.font : c.font!];
    const code = sym ? sym.ch : ch.charCodeAt(0);
    if (!rt.isSymbolFont(font)) {
      if (!sym) return { text: ch, look: this.look(c) };
      // (no character at all, or a control one, is none)
      if (code < 0x20) return { text: '', look: this.look(c) };
      // (a character of an ordinary font is itself)
      const own = !!font && (SIGN_FONT.test(font.trim()) || this.signFonts.has(sym.font));
      return { text: String.fromCharCode(own && code <= 0xff ? code + 0xf000 : code), look: font ? { ...this.look(c), font } : this.look(c) };
    }
    let look = this.symbolLooks.get(c);
    if (!look) {
      const plain = c.plain !== undefined && !rt.isSymbolFont(this.fonts[c.plain]) ? c.plain : undefined;
      // (the font its paragraph has, or where that is the Symbol font too, the document's)
      look = this.lookOf({ ...c, font: plain });
      if (rt.isSymbolFont(look.font)) look = { ...look, font: this.fonts.find((f) => f && !rt.isSymbolFont(f)) ?? 'Times New Roman' };
      this.symbolLooks.set(c, look);
    }
    const plain = String.fromCharCode(code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code);
    return { text: plain < ' ' ? '' : rt.fromSymbolFont(plain), look };
  }

  private lookOf(c: Chp): rt.RunStyle {
    return rt.cleanStyle({
      bold: c.bold || undefined, italic: c.italic || undefined, underline: c.underline || undefined, ukind: (c.underline && c.ukind) || undefined, strike: c.strike || c.dstrike || undefined, dstrike: c.dstrike || undefined, smallCaps: c.smallCaps || undefined, allCaps: c.allCaps || undefined,
      sub: c.sub || undefined, sup: c.sup || undefined, size: c.size ?? 10, font: (c.font !== undefined ? this.fonts[c.font] : undefined) || (this.defaultFont !== undefined ? this.fonts[this.defaultFont] : undefined) || this.fonts[0] || 'Times New Roman', color: c.color && c.color !== AUTO_COLOR ? c.color : undefined, highlight: c.highlight || undefined,
    });
  }

  private paraStyle(p: Pap): ParaStyle {
    p = this.withStyleList({ ...this.styleParaLook(p.istd ?? 0), ...p });
    const sti = p.istd !== undefined ? this.sti[p.istd] : undefined;
    const style = sti !== undefined && sti >= 1 && sti <= 9 ? headingId(sti) : sti === 62 ? 'Title' : sti === 34 ? 'Caption' : p.outline !== undefined && p.outline < 9 ? headingId(p.outline + 1) : undefined;
    const ps: ParaStyle = {
      ...(style ? { style } : {}), align: p.align === 'left' ? undefined : p.align, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter,
      indent: p.list ? undefined : p.indent || undefined, firstLine: p.list ? undefined : p.firstLine || undefined, indentRight: p.indentRight || undefined,
      line: p.line, linePt: p.linePt, lineRule: p.lineRule, pageBreak: p.pageBreak,
    };
    if (!p.list) { this.counter.step(ps); this.cutList = null; return ps; }
    // the rest of a list paragraph cut at a page break goes on in its item, with no number or bullet of its own
    if (this.cutList) { const was = this.cutList; this.cutList = null; return { ...ps, list: was.list, ...(was.level ? { level: was.level } : {}), ...(was.scheme ? { scheme: was.scheme } : {}), cont: true }; }
    const item = this.listItem(p);
    // (a level with no number is a paragraph of the text, as the standard's lists leave a level without one)
    if (item?.kind === 'none') { this.counter.step(ps); return { ...ps, indent: p.indent || undefined, firstLine: p.firstLine || undefined }; }
    const out: ParaStyle = { ...ps, list: item?.kind ?? 'bullet', ...(item ? (item.level ? { level: item.level } : {}) : p.level ? { level: p.level } : {}), ...(item?.scheme ? { scheme: item.scheme } : {}), ...(item?.bullet ? { bullet: item.bullet } : {}) };
    // a number Word gives that counting here wouldn't (a list starting at another number, or again after other text,
    // or again right after a list with the same start: the counting is checked again after it is set)
    if (item?.kind === 'number' && this.counter.clone().step(out).n !== item.want) {
      out.startAt = item.want;
      if (this.counter.clone().step(out).n !== item.want) out.restart = true;
    }
    this.counter.step(out);
    return out;
  }

  private text(chars: { ch: string; fc: number }[], chp: FcRun<Chp>[], pap: FcRun<Pap>[], notes: Map<number, DocObject>, bookmarks: Map<number, string[]>, sections: Map<number, Section>): void {
    // the columns of the section being read (the first one's are the document's)
    let columns = sections.get(0)?.page ?? {};
    if (columns.cols) this.firstPage = columns;
    /** The next paragraph starts a section: a new page, a new column or neither, or, where the columns change, a section here too. */
    const startSection = (s: Section) => {
      const same = s.page.cols === columns.cols && s.page.colGap === columns.colGap;
      columns = s.page;
      if (same) { if (s.kind === 1) this.b.pendingColumn = true; else if (s.kind !== 0) this.b.pendingBreak = true; return; }
      // (one that starts a new column, where the columns change, starts a page, as docx-read has it)
      const kind: SectionBreak['kind'] = s.kind === 0 ? 'continuous' : s.kind === 3 ? 'evenPage' : s.kind === 4 ? 'oddPage' : 'nextPage';
      this.b.pendingSection = { kind, page: { ...this.b.doc.page, ...s.page } };
    };
    // fields: their codes are left out, what they show kept (a link's text links)
    const fields = new FieldStack();
    let row: TableCell[] = [];
    let rows: { cells: TableCell[]; def?: RowDef }[] = [];
    let cell: TextRun[] = [];
    // characters of one look, put in together (not one run each)
    let pend: { text: string; look: rt.RunStyle; link?: string } | null = null;
    const flushText = () => {
      if (pend) this.b.text(pend.text, pend.link ? { ...pend.look, link: pend.link } : pend.look);
      pend = null;
    };
    const flushTable = () => {
      flushText();
      if (!rows.length) return;
      // (no wider than Word's 63 columns, as the other readers: every row is filled out to the
      // widest, so one damaged row can't make every row huge)
      const most = tableColumnLimit(false, 0);
      if (rows.some((r) => r.cells.length > most)) this.warnings.add(wideTableNote(most));
      const table: TableData = { ...rowsOnGrid(rows.map((r) => ({ ...r, cells: r.cells.slice(0, most) })), most, new TableFit(this.tableCells), (note) => this.warnings.add(note)), head: 0, lines: 'grid' };
      this.b.table({ kind: 'table', table });
      // (a table ends a numbered list: what follows it counts again)
      this.counter.step({});
      rows = [];
    };
    // the index entries and marked citations met in the paragraph (or line, or cell's paragraph) being read: on the style that ends it, as docx-read has them
    let listed: Listed[] = [];
    const listedOn = (ps: ParaStyle): ParaStyle => { const got = listed; listed = []; return withListed(ps, got); };
    /** The paragraph whose lines are being read, after a line break (0x0B): the lines after it are soft lines of it. */
    let lineOf: ParaStyle | null = null;
    const softLine = (ps: ParaStyle): ParaStyle => {
      const { pageBreak: _pb, startAt: _sa, restart: _rs, marks: _mk, xe: _xe, ta: _ta, ...rest } = ps;
      const out: ParaStyle = { ...rest, soft: true, ...(ps.list ? { cont: true } : {}) };
      this.counter.step(out);
      return listedOn(out);
    };
    /** The style of the paragraph (or line) ending here, its properties `p`. */
    // the bookmarks that started in the paragraph (or line) being read: put on the paragraph style that ends it
    let pendingMarks: string[] = [];
    const marked = (ps: ParaStyle): ParaStyle => {
      if (pendingMarks.length) { ps.marks = pendingMarks; pendingMarks = []; }
      return listedOn(ps);
    };
    /** The place of the first line of the paragraph whose lines are being read: bookmarks that start in a later line go on it, as the first line carries the paragraph's. */
    let lineAt = -1;
    const ending = (p: Pap): ParaStyle => {
      if (!lineOf) return marked(this.paraStyle(p));
      if (pendingMarks.length) { this.b.addMarks(lineAt, pendingMarks); pendingMarks = []; }
      return softLine(lineOf);
    };
    // the cell being read: each of its paragraphs' styles so far (lists numbered as in the cell, which counts its own
    // items here, Word's numbers kept where they differ), and the paragraph whose lines are being read
    let cellParas: ParaStyle[] = [];
    let cellLine: ParaStyle | null = null;
    let cellCounter = new ListCounter();
    const cellEnding = (p: Pap): ParaStyle => {
      const was = this.counter;
      this.counter = cellCounter;
      try {
        if (!cellLine) return marked(this.paraStyle(p));
        // (a mark that starts in a later line of the cell's paragraph goes on its first line's style)
        if (pendingMarks.length) { cellLine.marks = [...(cellLine.marks ?? []), ...pendingMarks]; pendingMarks = []; }
        return softLine(cellLine);
      } finally { this.counter = was; }
    };
    const endCell = (last?: ParaStyle) => {
      let runs = rt.normalizeRuns(cell);
      const text = rt.plainText(runs);
      if (text.endsWith('\n')) runs = rt.sliceRuns(runs, 0, text.length - 1);
      // (a cell's paragraphs take no named style here, as rtf.ts's cells)
      const paras = [...cellParas, ...(last ? [last] : [])].slice(0, paraCount(rt.plainText(runs))).map(({ style: _s, ...ps }) => ps);
      row.push({ runs: runs.length ? runs : [{ text: '' }], ...(paras.some((ps) => Object.values(ps).some((v) => v !== undefined)) ? { paras } : {}) });
      cell = [];
      cellParas = [];
      cellLine = null;
      cellCounter = new ListCounter();
    };
    /** Text read at file position `fc`, put in the cell or the paragraph it is in. */
    const putText = (text: string, base: rt.RunStyle, link: string | undefined, fc: number) => {
      if (lookup(pap, fc)?.inTable || cell.length) {
        // (the paragraph a character is in says whether it is in a table, from its paragraph mark)
        cell.push({ ...base, ...(link ? { link } : {}), text });
        return;
      }
      if (rows.length) flushTable();
      if (pend && pend.look === base && pend.link === link) pend.text += text;
      else { flushText(); pend = { text, look: base, link }; }
    };
    for (let cp = 0; cp < chars.length; cp++) {
      const { ch, fc } = chars[cp];
      const c = this.chpAt(lookup(chp, fc) ?? NO_CHP, lookup(pap, fc));
      const code = ch.charCodeAt(0);
      const started = bookmarks.get(cp);
      if (started) pushAll(pendingMarks, started);
      if (code === 0x13) { fields.begin(); continue; }
      if (code === 0x14 && fields.length) { cp = fields.separate(cp, chars, bookmarks); continue; }
      if (code === 0x15 && fields.length) {
        const entry = c.deleted ? null : fields.listed();
        if (entry) listed.push(entry);
        const got = this.overlaid(fields, c, cp), link = fields.link();
        for (const { text, obj, ...look } of this.overlaidRuns(got, this.shownChar(c, ' ').look)) {
          if (obj === undefined) putText(text, look, link, fc);
          else if (cell.length || row.length || lookup(pap, fc)?.inTable) { flushText(); cell.push({ ...look, ...(link ? { link } : {}), obj, text }); } else {
            flushTable();
            const o = this.b.objects[obj];
            delete this.b.objects[obj];
            this.b.object(o, { ...look, ...(link ? { link } : {}) });
          }
        }
        continue;
      }
      // (what a field in an outer field's instruction shows is part of that instruction, not text)
      const field = fields.code();
      if (field) { field.code += ch; if (!c.deleted) this.entryChar(c, ch, field); if (!c.deleted && !c.hidden) this.readCode(c, ch, field); continue; }
      if (c.deleted) { this.warnings.add('Tracked deletions were left out (the text is as it will read).'); continue; }
      if (c.hidden && code !== 0x0d && code !== 0x07) continue;
      const link = fields.link();
      let base = this.look(c);
      const look = link ? { ...base, link } : base;
      const p = code === 0x0d || code === 0x07 ? lookup(pap, fc) ?? {} : null;
      if (code === 0x07 && p) {
        // a cell's end, or (in a row's own paragraph) the row's
        if (p.rowEnd) {
          if (cell.length) endCell();
          // (a bookmark that starts at the row's end mark is on the last paragraph of the row's last cell, not on the paragraph after the table)
          const lastCell = row[row.length - 1];
          if (pendingMarks.length && lastCell) {
            const n = paraCount(rt.plainText(lastCell.runs));
            const paras = Array.from({ length: n }, (_, i) => lastCell.paras?.[i] ?? {});
            paras[n - 1] = { ...paras[n - 1], marks: [...(paras[n - 1].marks ?? []), ...pendingMarks] };
            lastCell.paras = paras;
            pendingMarks = [];
          }
          rows.push({ cells: row, def: p.row });
          row = [];
        } else endCell(cellEnding(p));
        continue;
      }
      if (code === 0x0d && p) {
        if (p.inTable) { cell.push({ ...look, text: '\n' }); cellParas.push(cellEnding(p)); cellLine = null; continue; }
        flushTable();
        this.b.endPara(ending(p));
        lineOf = null;
        continue;
      }
      let text = ch;
      const marked = notes.get(cp);
      // (one with a mark typed by hand, which its place in the text starts with)
      const typedMark = this.typedMarks.get(cp);
      if (marked && typedMark !== undefined) {
        if (cell.length || row.length || lookup(pap, fc)?.inTable) { flushText(); cell.push({ ...look, sub: undefined, sup: true, obj: this.b.reserve(marked), text: '\ufffc' }); }
        else { flushTable(); this.b.object(marked, { ...look, sub: undefined, sup: true }); }
        // (a bookmark that starts inside the mark is kept too)
        for (let k = 1; k < typedMark; k++) pushAll(pendingMarks, bookmarks.get(cp + k) ?? []);
        if (typedMark) { cp += typedMark - 1; continue; }
      }
      if (c.special || code < 0x20) {
        if (code === 0x02 && notes.has(cp)) {
          const note = notes.get(cp)!;
          // the mark is a superscript number, as in Word (and as .docx files read)
          if (cell.length || row.length || lookup(pap, fc)?.inTable) cell.push({ ...look, sub: undefined, sup: true, obj: this.b.reserve(note), text: '￼' });
          else { flushTable(); this.b.object(note, { ...look, sub: undefined, sup: true }); }
          continue;
        }
        if (code === 0x01 || code === 0x08) { this.pictures++; continue; }
        if (code === 0x09) text = '\t';
        // a line break (Shift+Enter, Word's text wrapping break): the paragraph's next line, a soft line of it
        // ([MS-DOC] 2.4.1: 0x000B is a hard line break), as the Word files' w:br reads (docx-read.ts)
        else if (code === 0x0b) {
          if (lookup(pap, fc)?.inTable || cell.length) { cell.push({ ...look, text: '\n' }); const ps = cellEnding(lookup(pap, fc) ?? {}); cellParas.push(ps); cellLine ??= ps; continue; }
          flushTable();
          const ps = ending(lookup(pap, fc) ?? {});
          if (!lineOf) lineAt = this.b.paraCount;
          this.b.endPara(ps);
          lineOf ??= ps;
          continue;
        }
        // (a page break, or a section's end, [MS-DOC] 2.8.26 PlcfSed: where the next section goes on without a new page,
        // continuous, only the paragraph ends; and a section's end is its last paragraph's, never the middle of one)
        else if (code === 0x0c) { const ends = sections.get(cp + 1); if (cell.length || row.length || lookup(pap, fc)?.inTable) flushText(); else flushTable(); if (this.b.hasText || listed.length) { const at = lookup(pap, fc) ?? {}; const done = ending(at); this.b.endPara(done); this.cutList = ends === undefined && this.withStyleList(at).list && done.list ? done : null; } lineOf = null; if (ends) startSection(ends); else this.b.pendingBreak = true; continue; }
        else if (code === 0x1e) text = '‑';
        else if (code === 0x1f) continue;
        else if (code < 0x20) continue;
      }
      if (text === ch && code >= 0x20) { const shown = this.shownChar(c, ch); if (!shown.text) continue; text = shown.text; base = shown.look; }
      putText(text, base, link, fc);
    }
    if (cell.length) endCell();
    if (row.length) rows.push({ cells: row });
    flushTable();
    // (bookmarks that started after the last paragraph mark: on the last paragraph, as the text there is its own, not dropped)
    if (pendingMarks.length) {
      // (after a line break they are the paragraph's, on its first line; with no paragraph before, an empty one holds them)
      if (lineOf) this.b.addMarks(lineAt, pendingMarks);
      else if (this.b.hasText || !this.b.paraCount) this.b.endPara({ marks: pendingMarks });
      else this.b.addMarks(this.b.paraCount - 1, pendingMarks);
      pendingMarks = [];
    }
    if (listed.length) {
      if (this.b.hasText || !this.b.paraCount) this.b.endPara(listedOn(lineOf ? { soft: true } : {}));
      else this.b.addListed(this.b.paraCount - 1, listedOn({}));
    }
    const pictures = this.pictures;
    if (pictures) this.warnings.add(`${pictures} picture${pictures === 1 ? ' or shape was' : 's or shapes were'} left out: open the file in Word and save it as .docx to keep ${pictures === 1 ? 'it' : 'them'}.`);
  }
}

/**
 * Where a HYPERLINK field goes: its address (quoted or not) and, with \\l, the place in it
 * (#bookmark); other switches (\\o tool tip, \\t target frame, \\h, \\m, \\n) are skipped.
 */
export function hyperlinkOf(code: string): string | undefined {
  const got = hyperlinkParts(code);
  if (!got) return undefined;
  return got.file.trim() ? linkFromTarget(got.file, got.mark) : got.mark ? `#${got.mark}` : '';
}

/** Open an old Word document (.doc) as a document. */
export function readDoc(bytes: Uint8Array): { doc: DocText; warnings: string[] } {
  if (!isCfb(bytes)) throw new Error('This is not a Word 97-2003 document.');
  const streams = cfbStreams(bytes);
  if (!streams.has('WordDocument')) throw new Error('This is not a Word 97-2003 document.');
  return new DocReader(streams).read();
}

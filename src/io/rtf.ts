// Rich Text Format (.rtf), as Microsoft published it (RTF 1.9.1): opened and saved in Document
// mode. Text with its fonts, sizes, bold and italic, underline, strikethrough, sub- and
// superscripts and colours; paragraphs with their alignment, indents, spacing and headings;
// page breaks, tabs, tables, pictures (PNG and JPEG), footnotes and the page's size and margins.
// What RTF can't hold of ours (live fields, citations, comments) is saved as the text it shows.

import * as rt from '../richtext';
import { decideEverywhere } from '../document/revisions';
import type { Justify, ParaStyle, TableCell, TableData, TextRun } from '../model';
import { fieldTexts, styleOf, type DocObject, type DocText, type Float } from '../document/document';
import { fitParas, laidParas, paraCount, splitParagraphs } from '../text/paragraphs';
import { DocBuilder, fromCp1252, headingId, styleIdOf, toCp1252 } from './doc-build';
import type { Contents } from '../model';
import type { DocStyle } from '../style';
import { maxOf } from './min-max';
import { defaultTabTwips } from './docx-settings';
import { coveringCell, tableColumnLimit, wideTableNote, rowsWithin, LONG_TABLE_NOTE, WORD_MAX_COLS } from '../table';
import { listMarkers } from '../text/paragraphs';
import { dataUrl, fromDataUrl } from '../render/images';
import { cropFraction } from '../render/crop';
import { LINK_COLOUR } from '../links';
import { bibliography } from '../document/references';
import { LIST_SCHEMES, ownSchemeId, schemeOf, type NumFormat } from '../text/paragraphs';

const TWIP = 20;
const twip = (pt: number) => Math.round(pt * TWIP);

// ---------------------------------------------------------------- reading

interface CharState {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sub?: boolean; sup?: boolean;
  font?: number; size?: number; color?: number; highlight?: number; smallCaps?: boolean; allCaps?: boolean; hidden?: boolean;
  /** \ucN: how many characters after a \uN stand in for it. */
  uc: number;
  /** What the group's text goes to. */
  dest: 'text' | 'skip' | 'fonttbl' | 'colortbl' | 'stylesheet' | 'pict' | 'footnote' | 'fldinst' | 'fldrslt' | 'listtbl' | 'leveltxt' | 'shpbody';
}

interface ParaState {
  align?: Justify; spaceBefore?: number; spaceAfter?: number; indent?: number; firstLine?: number; indentRight?: number;
  line?: number; linePt?: number; lineRule?: 'exact' | 'atLeast'; style?: number; outline?: number; intbl?: boolean; keepNext?: boolean; list?: 'bullet' | 'number'; pageBreak?: boolean;
  /** \\lsN and \\ilvlN: the list (by its override's number) and the level the paragraph is in. */
  ls?: number; ilvl?: number;
}

/** Destinations whose text isn't the document's. */
const SKIP = new Set(['info', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'xmlnstbl', 'sp', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'pgdsctbl', 'revtbl', 'filetbl', 'object', 'nonshppict', 'bkmkstart', 'bkmkend', 'annotation', 'atnid', 'atnauthor', 'pntext', 'pntxta', 'pntxtb', 'listtext', 'wgrffmtfilter', 'docvar', 'userprops', 'fchars', 'lchars', 'falt', 'panose', 'template', 'operator']);

/** The Windows code page of each font character set (\\fcharsetN, RTF 1.9.1's font table). */
// (0, ANSI, is left out: it means the file's own \\ansicpgN, not always 1252)
const CHARSET_CP: Record<number, number> = {
  128: 932, 129: 949, 130: 1361, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 77: 10000,
};

/** TextDecoder's names (the WHATWG Encoding Standard) for the code pages RTF names with \\ansicpgN. */
function cpLabel(cp: number): string | null {
  if (cp >= 1250 && cp <= 1258) return `windows-${cp}`;
  return ({ 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 20866: 'koi8-r', 28591: 'iso-8859-1', 28592: 'iso-8859-2', 28595: 'iso-8859-5' } as Record<number, string>)[cp] ?? null;
}

const decoders = new Map<number, TextDecoder | null>();
/** Bytes in a code page as text (cp1252 when the code page is one the browser can't decode). */
export function fromCodePage(bytes: number[], cp: number): string {
  if (cp !== 1252) {
    if (!decoders.has(cp)) {
      const label = cpLabel(cp);
      let d: TextDecoder | null = null;
      try { d = label ? new TextDecoder(label) : null; } catch { d = null; }
      decoders.set(cp, d);
    }
    const d = decoders.get(cp);
    if (d) return d.decode(new Uint8Array(bytes));
  }
  return bytes.map(fromCp1252).join('');
}

const SYMBOLS: Record<string, string> = {
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', '~': '\u00a0', '-': '', _: '‑', zwj: '\u200d', zwnj: '\u200c',
};

/** Open an RTF file as a document. */
export function readRtf(bytes: Uint8Array): { doc: DocText; warnings: string[] } {
  // one character per byte, a block at a time (not one string append per byte)
  let src = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) src += String.fromCharCode(...bytes.subarray(i, i + CH));
  if (!/^\s*\{\\rtf/.test(src)) throw new Error('Not an RTF file');
  return new RtfReader(src).read();
}

export { isRtf } from './doc-sniff';

interface Field { inst: string; depth: number; link?: string; outer: Field | null }

/** One level of a list in the list table (\listlevel): its number format (\levelnfc), start (\levelstartat) and text. */
interface LevelDef { nfc: number; start: number; text: string }

/** RTF's \levelnfc numbering formats as ours (RTF 1.9.1, List Table: 0 Arabic, 1 and 2 upper and lower Roman, 3 and 4 upper and lower letters). */
const NFC_FORMAT: Record<number, NumFormat> = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 22: 'decimal' };
const FORMAT_NFC: Record<NumFormat, number> = { decimal: 0, upperRoman: 1, lowerRoman: 2, upperLetter: 3, lowerLetter: 4 };

/**
 * Where a HYPERLINK field goes (RTF 1.9.1, Fields): its quoted address, with \l's place in the file
 * after a # ("#name" alone for a bookmark here); null for any other field.
 */
export function hyperlinkOf(inst: string): string | undefined {
  const t = inst.trim();
  if (t.slice(0, 9).toUpperCase() !== 'HYPERLINK') return undefined;
  const words: { text: string; quoted: boolean }[] = [];
  let i = 9;
  while (i < t.length) {
    if (t[i] === ' ' || t[i] === '\t') { i++; continue; }
    if (t[i] === '"') {
      const end = t.indexOf('"', i + 1);
      const stop = end < 0 ? t.length : end;
      words.push({ text: t.slice(i + 1, stop), quoted: true });
      i = stop + 1;
    } else {
      let j = i;
      while (j < t.length && t[j] !== ' ' && t[j] !== '\t') j++;
      words.push({ text: t.slice(i, j), quoted: false });
      i = j;
    }
  }
  let file = '', mark = '';
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (!w.quoted && w.text.startsWith('\\')) {
      const sw = w.text.slice(1).toLowerCase();
      // \l: a place in the file; \o, \t: tip and frame (each with a word of its own); \m, \n: no word
      if (sw === 'l') mark = words[++k]?.text ?? '';
      else if (sw === 'o' || sw === 't') k++;
    } else if (!file) file = w.text;
  }
  if (!file && !mark) return undefined;
  return mark ? `${file}#${mark}` : file;
}

class RtfReader {
  private i = 0;
  private b = new DocBuilder();
  private warnings = new Set<string>();
  private fonts = new Map<number, string>();
  /** Each font's code page, from its character set (\fcharset). */
  private fontCp = new Map<number, number>();
  /** The file's code page for \'hh characters (\ansicpg; Windows-1252 when it says none). */
  private cp = 1252;
  /** The paragraph being read began after a line break (\line): a soft line of the one before. */
  private soft = false;
  /** A section break (\sect) was just read: its kind (\sbknone, no new page) may follow. */
  private sectJust = false;
  private colors: (string | undefined)[] = [];
  private styles = new Map<number, string>();
  private st: CharState = { uc: 1, dest: 'text' };
  private stack: CharState[] = [];
  private ps: ParaState = {};
  private defaultFont = 0;
  private page: Partial<DocText['page']> = {};
  /** \deftab: the default tab stops apart (points), when not 0.5 in. */
  private defaultTab: number | undefined;
  // the destination being collected
  private fontNum = 0;
  private name = '';
  private rgb: [number, number, number] | null = null;
  private styleNum = 0;
  private pict: { hex: string; type?: string; w?: number; h?: number; goalW?: number; goalH?: number; scaleX?: number; scaleY?: number } | null = null;
  /** A footnote being read: its runs, kept apart from the text. */
  private note: { runs: TextRun[]; depth: number; end: boolean; ps: ParaState; soft: boolean; /** A text box's text (\shptxt), not a footnote's: its paragraphs' formatting. */ box?: boolean; paras: ParaStyle[] } | null = null;
  /** A field being read (a HYPERLINK field's result is the link's text), and the field it is in. */
  private field: Field | null = null;
  // the list table: each list's levels by its id, and which list each \lsN is
  private lists = new Map<number, LevelDef[]>();
  private overrides = new Map<number, number>();
  private listMode: 'list' | 'over' | null = null;
  private curLevels: LevelDef[] = [];
  private overListId = -1;
  private levelText = '';
  private schemeCache = new Map<LevelDef[], string | undefined>();
  /** A shape (\shp) being read: its place, for the text box its \shptxt makes. */
  private shape: { depth: number; l: number; t: number; r: number; b: number; xFrom?: 'page' | 'margin'; yFrom?: 'page' | 'margin' | 'para'; wr: number; behind: boolean } | null = null;
  // a table being read: rows of cells, and the cells' right edges
  private row: TableCell[] = [];
  private rows: TableCell[][] = [];
  private cellx: number[] = [];
  private tableCols: number[] = [];
  /** Each cell's merge (\\clmgf, \\clmrg, \\clvmgf, \\clvmrg) in the row being defined, and in each row read. */
  private cellMerge: { across?: 'first' | 'more'; down?: 'first' | 'more' }[] = [];
  private nextMerge: { across?: 'first' | 'more'; down?: 'first' | 'more' } = {};
  private rowMerges: { across?: 'first' | 'more'; down?: 'first' | 'more' }[][] = [];
  private cell: { runs: TextRun[]; paras: ParaStyle[] } = { runs: [], paras: [] };

  /** Saved here (writeRtf names this program as the file's generator): its tables as wide as they were made. */
  private own: boolean;

  constructor(private src: string) {
    this.own = src.includes('{\\*\\generator Chemweave;}');
  }

  read(): { doc: DocText; warnings: string[] } {
    const s = this.src;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '{') { this.stack.push({ ...this.st }); this.i++; this.groupOpened(); }
      else if (c === '}') { this.groupClosing(); this.st = this.stack.pop() ?? this.st; this.i++; }
      else if (c === '\\') this.control();
      else if (c === '\r' || c === '\n') this.i++;
      else {
        let j = this.i;
        while (j < s.length && !'{}\\\r\n'.includes(s[j])) j++;
        this.chars(s.slice(this.i, j));
        this.i = j;
      }
    }
    this.flushTable();
    const page = { ...this.b.doc.page, ...this.page };
    return { doc: this.b.finish({ page, ...(this.defaultTab !== undefined ? { defaultTab: this.defaultTab } : {}) }), warnings: [...this.warnings] };
  }

  private groupOpened(): void {
    // \*\dest: an optional destination we don't read
    if (this.src.startsWith('\\*', this.i)) {
      const m = /^\\\*\\([a-zA-Z]+)/.exec(this.src.slice(this.i, this.i + 40));
      const word = m?.[1] ?? '';
      if (word === 'fldinst') return;
      // a shape's own group (RTF 1.9.1, Drawing Object Properties: \shpinst) holds its place and its text
      if (word === 'shpinst' || word === 'listtable' || word === 'listoverridetable') return;
      if (word === 'shppict' || word === 'blipuid') { if (word === 'blipuid') this.st.dest = 'skip'; return; }
      this.st.dest = 'skip';
    }
  }

  private groupClosing(): void {
    const d = this.st.dest;
    const parent = this.stack[this.stack.length - 1]?.dest;
    if (d === 'leveltxt' && parent !== 'leveltxt') this.endLevelText();
    if (d === 'fonttbl' && parent === 'fonttbl' && this.name) this.endFont();
    if (d === 'colortbl') return;
    if (d === 'stylesheet' && parent === 'stylesheet' && this.name) { this.styles.set(this.styleNum, this.name.replace(/;\s*$/, '').trim()); this.name = ''; }
    if (d === 'pict' && parent !== 'pict') this.endPicture();
    if (this.note && this.stack.length === this.note.depth) this.endNote();
    if (this.field && this.stack.length === this.field.depth) this.field = this.field.outer;
    if (this.shape && this.stack.length === this.shape.depth) this.shape = null;
  }

  private endFont(): void {
    this.fonts.set(this.fontNum, this.name.replace(/;\s*$/, '').trim());
    this.name = '';
  }

  private control(): void {
    const s = this.src;
    this.i++;
    const c = s[this.i];
    if (c === undefined) return;
    if (!/[a-zA-Z]/.test(c)) {
      this.i++;
      if (c === '\'') {
        // a run of \'hh bytes together, as a character of a double-byte code page can take two
        const bytes = [parseInt(s.slice(this.i, this.i + 2), 16)];
        this.i += 2;
        while (s.startsWith('\\\'', this.i)) { bytes.push(parseInt(s.slice(this.i + 2, this.i + 4), 16)); this.i += 4; }
        // the text's code page is its font's character set's, else the file's
        const cp = this.st.dest === 'text' ? this.fontCp.get(this.st.font ?? this.defaultFont) ?? this.cp : this.cp;
        this.chars(fromCodePage(bytes.map((b) => (Number.isNaN(b) ? 0x3f : b)), cp));
      } else if (c === '\\' || c === '{' || c === '}') this.chars(c);
      else if (c === '\n' || c === '\r') this.par();
      else if (SYMBOLS[c] !== undefined) this.chars(SYMBOLS[c]);
      else if (c === '*') { /* handled with the group */ }
      return;
    }
    let j = this.i;
    while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
    const word = s.slice(this.i, j);
    let k = j;
    if (s[k] === '-' || /\d/.test(s[k] ?? '')) { k++; while (k < s.length && /\d/.test(s[k])) k++; }
    const num = k > j ? Number(s.slice(j, k)) : null;
    if (s[k] === ' ') k++;
    this.i = k;
    this.word(word, num);
  }

  private chars(t: string): void {
    const d = this.st.dest;
    if (d === 'skip' || d === 'listtbl' || d === 'shpbody') return;
    if (d === 'leveltxt') { this.levelText += t; return; }
    if (d === 'fonttbl' || d === 'stylesheet') { this.name += t; if (d === 'fonttbl' && t.includes(';') && this.stack[this.stack.length - 1]?.dest !== 'fonttbl') this.endFont(); return; }
    if (d === 'colortbl') {
      for (const ch of t) if (ch === ';') { this.colors.push(this.rgb ? `#${this.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : undefined); this.rgb = null; }
      return;
    }
    if (d === 'pict') { if (this.pict) this.pict.hex += t.replace(/[^0-9a-fA-F]/g, ''); return; }
    if (d === 'fldinst') { if (this.field) this.field.inst += t; return; }
    if (this.st.hidden) return;
    this.sectJust = false;
    const look = this.look();
    if (this.note) { this.note.runs.push({ ...look, text: t }); return; }
    if (this.ps.intbl) { this.cell.runs.push({ ...look, text: t }); return; }
    this.flushTable();
    this.b.text(t, look);
  }

  private look(): rt.RunStyle {
    const s = this.st;
    const font = this.fonts.get(s.font ?? this.defaultFont);
    return rt.cleanStyle({
      bold: s.bold, italic: s.italic, underline: s.underline, strike: s.strike, sub: s.sub, sup: s.sup, smallCaps: s.smallCaps, allCaps: s.allCaps,
      font: font || 'Times New Roman', size: s.size ?? 12, color: s.color ? this.colors[s.color] : undefined, highlight: s.highlight ? this.colors[s.highlight] : undefined, link: this.field?.link,
    });
  }

  private paraStyle(): ParaStyle {
    const p = this.ps;
    const named = p.style !== undefined ? styleIdOf(this.styles.get(p.style)) : undefined;
    const style = named ?? (p.outline !== undefined && p.outline < 9 ? headingId(p.outline + 1) : undefined);
    // a value the paragraph says itself (\ql, \li0) stays when its style would say otherwise, and is left out when it is the style's own
    const st = styleOf(this.b.doc, { style });
    const lv = p.ls !== undefined ? this.listLevelOf(p.ls, p.ilvl ?? 0) : null;
    const list = lv ? (lv.nfc === 23 ? 'bullet' as const : lv.nfc === 255 ? undefined : 'number' as const) : p.list;
    const scheme = lv && list === 'number' ? this.schemeOf(lv.levels) : undefined;
    return {
      // (no alignment word is left aligned, RTF 1.9.1's \ql default, where no style of ours says more)
      ...(style ? { style } : {}), align: (p.align ?? (style ? undefined : 'left')) === 'left' && st.align === 'left' ? undefined : p.align ?? (style ? undefined : 'left'), spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter,
      indent: p.indent === 0 && !st.indent ? undefined : p.indent, firstLine: p.firstLine === 0 && !st.firstLine ? undefined : p.firstLine, indentRight: p.indentRight === 0 ? undefined : p.indentRight,
      line: p.line, linePt: p.linePt, lineRule: p.lineRule, keepNext: p.keepNext, list,
      ...(lv && list ? { level: Math.min(8, Math.max(0, p.ilvl ?? 0)) } : {}),
      ...(scheme ? { scheme } : {}),
      ...(lv && list === 'number' && lv.level.start !== 1 ? { startAt: lv.level.start } : {}),
      // a soft line (after \\line) goes on the paragraph's page and, in a list, in its item (no number of its own)
      ...(this.soft ? { soft: true, ...(list ? { cont: true } : {}) } : p.pageBreak ? { pageBreak: true } : {}),
    };
  }

  /** End the paragraph (\par); `soft` when it ends at a line break (\line), so the next one is its next line. */
  private par(soft = false): void {
    if (this.st.dest !== 'text') return;
    if (this.note) { this.note.runs.push({ ...this.look(), text: '\n' }); if (this.note.box) this.note.paras.push(this.paraStyle()); return; }
    if (this.ps.intbl) { this.cell.runs.push({ ...this.look(), text: '\n' }); this.cell.paras.push(this.paraStyle()); this.soft = soft; return; }
    this.flushTable();
    this.b.endPara(this.paraStyle());
    this.soft = soft;
  }

  private word(w: string, n: number | null): void {
    const st = this.st;
    const on = n !== 0;
    // inside what isn't read, only what moves through the file counts (and an old-style list's kind)
    if (st.dest === 'skip') {
      if (w === 'bin') this.skipBin(n);
      else if (w === 'u') this.skipFallback(st.uc);
      else if (w === 'pnlvlblt') this.ps.list = 'bullet';
      else if (w === 'pnlvlbody' || w === 'pndec') this.ps.list ??= 'number';
      return;
    }
    if (st.dest === 'listtbl') { this.listWord(w, n); return; }
    if (st.dest === 'shpbody') { this.shapeWord(w, n); return; }
    switch (w) {
      case 'listtable': case 'listoverridetable': st.dest = 'listtbl'; return;
      case 'shp': this.shape = { depth: this.stack.length, l: 0, t: 0, r: 0, b: 0, wr: 2, behind: false }; st.dest = 'shpbody'; return;
      case 'ls': if (st.dest === 'text') this.ps.ls = n ?? 0; return;
      case 'ilvl': if (st.dest === 'text') this.ps.ilvl = n ?? 0; return;
      case 'fonttbl': st.dest = 'fonttbl'; return;
      case 'colortbl': st.dest = 'colortbl'; return;
      case 'stylesheet': st.dest = 'stylesheet'; return;
      case 'pict': st.dest = 'pict'; this.pict = { hex: '' }; return;
      case 'fldinst': st.dest = 'fldinst'; this.field = { inst: '', depth: this.stack.length - 1, outer: this.field }; return;
      // a HYPERLINK field's result is the text of a link (RTF 1.9.1, Fields: \fldrslt)
      case 'fldrslt': st.dest = 'text'; if (this.field) this.field.link = hyperlinkOf(this.field.inst); return;
      case 'footnote': {
        // the note's text, kept apart; its mark (\chftn) is already in the text
        this.note = { runs: [], depth: this.stack.length, end: false, ps: { ...this.ps }, soft: this.soft, paras: [] };
        st.dest = 'text';
        return;
      }
      // an endnote, which RTF writes as a footnote marked \ftnalt
      case 'ftnalt': if (this.note) this.note.end = true; return;
      case 'deff': this.defaultFont = n ?? 0; return;
      case 'ansicpg': this.cp = n ?? 1252; return;
      case 'fcharset': if (st.dest === 'fonttbl' && n !== null && CHARSET_CP[n]) this.fontCp.set(this.fontNum, CHARSET_CP[n]); return;
      case 'f':
        if (st.dest === 'fonttbl') { if (this.name) this.endFont(); this.fontNum = n ?? 0; } else st.font = n ?? 0;
        return;
      case 'red': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[0] = n ?? 0; return;
      case 'green': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[1] = n ?? 0; return;
      case 'blue': if (st.dest === 'colortbl') (this.rgb ??= [0, 0, 0])[2] = n ?? 0; return;
      case 's': if (st.dest === 'stylesheet') this.styleNum = n ?? 0; else this.ps.style = n ?? 0; return;
      case 'outlinelevel': this.ps.outline = n ?? 0; return;
      case 'b': st.bold = on || undefined; return;
      case 'i': st.italic = on || undefined; return;
      case 'ul': st.underline = on || undefined; return;
      case 'uld': case 'uldb': case 'ulw': case 'ulth': case 'uldash': st.underline = true; return;
      case 'ulnone': st.underline = undefined; return;
      case 'strike': case 'striked': st.strike = on || undefined; return;
      case 'sub': st.sub = true; st.sup = undefined; return;
      case 'super': st.sup = true; st.sub = undefined; return;
      case 'nosupersub': st.sub = st.sup = undefined; return;
      case 'scaps': st.smallCaps = on || undefined; return;
      case 'caps': st.allCaps = on || undefined; return;
      case 'v': st.hidden = on || undefined; return;
      case 'fs': st.size = (n ?? 24) / 2; return;
      case 'cf': st.color = n ?? 0; return;
      case 'highlight': case 'cb': case 'chcbpat': st.highlight = n || undefined; return;
      case 'plain': Object.assign(st, { bold: undefined, italic: undefined, underline: undefined, strike: undefined, sub: undefined, sup: undefined, font: undefined, size: undefined, color: undefined, highlight: undefined, smallCaps: undefined, allCaps: undefined, hidden: undefined }); return;
      case 'uc': st.uc = n ?? 1; return;
      case 'u': {
        const code = (n ?? 0) < 0 ? (n ?? 0) + 65536 : n ?? 0;
        this.chars(String.fromCharCode(code));
        this.skipFallback(st.uc);
        return;
      }
      case 'par': this.par(); return;
      case 'line': this.par(true); return;
      case 'tab': this.chars('\t'); return;
      // a page break after a table goes before the next paragraph, so the table is closed first
      case 'page': if (st.dest === 'text') { if (this.b.hasText) this.par(); if (!this.ps.intbl) this.flushTable(); this.b.pendingBreak = true; } return;
      // a section break ends its paragraph, and starts a new page unless the section says not (\sbknone)
      case 'sect':
        if (st.dest === 'text' && !this.note && !this.ps.intbl) { if (this.b.hasText) this.par(); this.flushTable(); this.b.pendingBreak = true; this.sectJust = true; }
        return;
      case 'sbknone': if (this.sectJust) this.b.pendingBreak = false; return;
      case 'pard': this.ps = { intbl: undefined }; return;
      case 'ql': this.ps.align = 'left'; return;
      case 'qc': this.ps.align = 'center'; return;
      case 'qr': this.ps.align = 'right'; return;
      case 'qj': this.ps.align = 'justify'; return;
      case 'sb': this.ps.spaceBefore = (n ?? 0) / TWIP; return;
      case 'sa': this.ps.spaceAfter = (n ?? 0) / TWIP; return;
      case 'li': this.ps.indent = (n ?? 0) / TWIP; return;
      case 'ri': this.ps.indentRight = (n ?? 0) / TWIP; return;
      case 'fi': this.ps.firstLine = (n ?? 0) / TWIP; return;
      case 'keepn': this.ps.keepNext = true; return;
      case 'pagebb': this.ps.pageBreak = true; return;
      case 'sl': {
        const v = n ?? 0;
        if (v === 0) { this.ps.line = undefined; this.ps.linePt = undefined; this.ps.lineRule = undefined; return; }
        // a multiple of single (with \slmult1), or points, exact when negative
        this.ps.linePt = Math.abs(v) / TWIP;
        this.ps.lineRule = v < 0 ? 'exact' : 'atLeast';
        return;
      }
      case 'slmult':
        if (n === 1 && this.ps.linePt) { this.ps.line = Math.round((this.ps.linePt * TWIP / 240) * 100) / 100; this.ps.linePt = undefined; this.ps.lineRule = undefined; }
        return;
      case 'pnlvlblt': this.ps.list = 'bullet'; return;
      case 'pnlvlbody': case 'pndec': this.ps.list ??= 'number'; return;
      case 'intbl': this.ps.intbl = true; return;
      case 'trowd': this.cellx = []; this.cellMerge = []; this.nextMerge = {}; return;
      case 'cellx': this.cellx.push((n ?? 0) / TWIP); this.cellMerge.push(this.nextMerge); this.nextMerge = {}; return;
      case 'clmgf': this.nextMerge.across = 'first'; return;
      case 'clmrg': this.nextMerge.across = 'more'; return;
      case 'clvmgf': this.nextMerge.down = 'first'; return;
      case 'clvmrg': this.nextMerge.down = 'more'; return;
      case 'cell': this.endCell(); return;
      case 'row': this.endRow(); return;
      case 'paperw': this.page.w = (n ?? 12240) / TWIP; return;
      case 'paperh': this.page.h = (n ?? 15840) / TWIP; return;
      case 'margl': this.page.left = (n ?? 1440) / TWIP; return;
      case 'margr': this.page.right = (n ?? 1440) / TWIP; return;
      case 'margt': this.page.top = (n ?? 1440) / TWIP; return;
      case 'margb': this.page.bottom = (n ?? 1440) / TWIP; return;
      // the default tab width in twips, 720 when not given (RTF 1.5 specification, Document
      // Formatting Properties: https://techshelps.github.io/MSDN/SPECS/newrtf/documentformattingproperties.htm)
      case 'deftab': this.defaultTab = n !== null && n > 0 && n <= 31680 && n !== 720 ? n / TWIP : undefined; return;
      case 'pngblip': if (this.pict) this.pict.type = 'image/png'; return;
      case 'jpegblip': if (this.pict) this.pict.type = 'image/jpeg'; return;
      case 'emfblip': case 'wmetafile': case 'macpict': case 'dibitmap': case 'wbitmap': if (this.pict) this.pict.type = 'other'; return;
      case 'picw': if (this.pict) this.pict.w = n ?? 0; return;
      case 'pich': if (this.pict) this.pict.h = n ?? 0; return;
      case 'picwgoal': if (this.pict) this.pict.goalW = (n ?? 0) / TWIP; return;
      case 'pichgoal': if (this.pict) this.pict.goalH = (n ?? 0) / TWIP; return;
      case 'picscalex': if (this.pict) this.pict.scaleX = (n ?? 100) / 100; return;
      case 'picscaley': if (this.pict) this.pict.scaleY = (n ?? 100) / 100; return;
      // binary picture data (RTF 1.9.1, Pictures: \binN, then N bytes), as the hex digits it stands for
      case 'bin': if (st.dest === 'pict' && this.pict) this.readBin(n); else this.skipBin(n); return;
      default:
        if (SKIP.has(w)) { st.dest = 'skip'; return; }
        if (SYMBOLS[w] !== undefined) this.chars(SYMBOLS[w]);
    }
  }

  /** \binN in a picture: its N bytes (each a character of the source) as the picture's data. */
  private readBin(n: number | null): void {
    const len = Math.min(this.src.length - this.i, Math.max(0, n ?? 0));
    let hex = '';
    for (let k = 0; k < len; k++) hex += HEX2[this.src.charCodeAt(this.i + k) & 0xff];
    if (this.pict) this.pict.hex += hex;
    this.i += len;
  }

  /** Skip \binN's N bytes; a count below 1 (damaged) skips nothing, and never past the end. */
  private skipBin(n: number | null): void {
    this.i = Math.min(this.src.length, this.i + Math.max(0, n ?? 0));
  }

  /** Skip the characters after a \uN that stand in for it in programs without Unicode. */
  private skipFallback(n: number): void {
    const s = this.src;
    while (n > 0 && this.i < s.length) {
      const c = s[this.i];
      if (c === '{' || c === '}') return;
      if (c === '\\') {
        if (s[this.i + 1] === '\'') { this.i += 4; n--; continue; }
        // another control word counts as one character
        const m = /^\\[a-zA-Z]+-?\d* ?/.exec(s.slice(this.i, this.i + 32));
        this.i += m ? m[0].length : 2;
        n--;
        continue;
      }
      if (c !== '\r' && c !== '\n') n--;
      this.i++;
    }
  }

  /** A word of the list table (RTF 1.9.1, List Table: \list, \listlevel, \listoverride...). */
  private listWord(w: string, n: number | null): void {
    const last = this.curLevels[this.curLevels.length - 1];
    switch (w) {
      case 'list': this.listMode = 'list'; this.curLevels = []; return;
      case 'listoverride': this.listMode = 'over'; this.overListId = -1; return;
      case 'listid': if (this.listMode === 'list') this.lists.set(n ?? 0, this.curLevels); else this.overListId = n ?? -1; return;
      case 'ls': if (this.listMode === 'over') this.overrides.set(n ?? 0, this.overListId); return;
      case 'listlevel': if (this.listMode === 'list') this.curLevels.push({ nfc: 0, start: 1, text: '' }); return;
      case 'levelnfc': case 'levelnfcn': if (this.listMode === 'list' && last) last.nfc = n ?? 0; return;
      case 'levelstartat': if (this.listMode === 'list' && last) last.start = n ?? 1; return;
      case 'leveltext': this.st.dest = 'leveltxt'; this.levelText = ''; return;
      case 'levelnumbers': this.st.dest = 'skip'; return;
      case 'bin': this.skipBin(n); return;
    }
  }

  /** A level's text (\leveltext: its length, then its characters, a number's place one of \'00 to \'08), as "%1." */
  private endLevelText(): void {
    const lv = this.curLevels[this.curLevels.length - 1];
    if (!lv || this.listMode !== 'list') return;
    let rest = this.levelText.slice(1);
    if (rest.endsWith(';')) rest = rest.slice(0, -1);
    let text = '';
    for (const ch of rest) text += ch.charCodeAt(0) < 9 ? `%${ch.charCodeAt(0) + 1}` : ch;
    lv.text = text;
  }

  /** The level a paragraph's \lsN and \ilvlN name, with the list's levels. */
  private listLevelOf(ls: number, ilvl: number): { nfc: number; level: LevelDef; levels: LevelDef[] } | null {
    const id = this.overrides.get(ls);
    const levels = id !== undefined ? this.lists.get(id) : undefined;
    const level = levels?.[Math.min(ilvl, (levels?.length ?? 1) - 1)];
    return levels && level ? { nfc: level.nfc, level, levels } : null;
  }

  /** The numbering scheme of ours (the library's, or a list's own) with a list's formats and texts, or none for the usual 1. a. i. */
  private schemeOf(levels: LevelDef[]): string | undefined {
    if (this.schemeCache.has(levels)) return this.schemeCache.get(levels);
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
  private shapeWord(w: string, n: number | null): void {
    const sh = this.shape;
    if (!sh) return;
    switch (w) {
      case 'shpleft': sh.l = n ?? 0; return;
      case 'shptop': sh.t = n ?? 0; return;
      case 'shpright': sh.r = n ?? 0; return;
      case 'shpbottom': sh.b = n ?? 0; return;
      case 'shpbxpage': sh.xFrom = 'page'; return;
      case 'shpbxmargin': case 'shpbxcolumn': sh.xFrom = 'margin'; return;
      case 'shpbypage': sh.yFrom = 'page'; return;
      case 'shpbymargin': sh.yFrom = 'margin'; return;
      case 'shpbypara': sh.yFrom = 'para'; return;
      case 'shpwr': sh.wr = n ?? 2; return;
      case 'shpfblwtxt': sh.behind = n === 1; return;
      case 'sp': this.st.dest = 'skip'; return;
      case 'shptxt':
        this.note = { runs: [], depth: this.stack.length, end: false, ps: { ...this.ps }, soft: this.soft, box: true, paras: [] };
        this.st.dest = 'text';
        return;
      case 'bin': this.skipBin(n); return;
      case 'u': this.skipFallback(this.st.uc); return;
    }
  }

  private endPicture(): void {
    const p = this.pict;
    this.pict = null;
    if (!p) return;
    if (p.type !== 'image/png' && p.type !== 'image/jpeg') { this.warnings.add('Pictures in RTF\'s older picture formats (metafiles, bitmaps) were left out.'); return; }
    const src = dataUrl(hexBytes(p.hex), p.type);
    const w = (p.goalW ?? (p.w ?? 100) * 0.75) * (p.scaleX ?? 1), h = (p.goalH ?? (p.h ?? 100) * 0.75) * (p.scaleY ?? 1);
    const o: DocObject = { kind: 'picture', src, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, ...(p.w && p.h ? { px: { w: p.w, h: p.h } } : {}) };
    const look = this.look();
    if (this.ps.intbl) { this.cell.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' }); return; }
    if (this.note) { this.note.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' }); return; }
    this.flushTable();
    this.b.object(o, look);
  }

  /** A text box (the text of a shape, \shptxt) at its place in the text. */
  private endBox(): void {
    const n = this.note!;
    this.note = null;
    let runs = rt.normalizeRuns(n.runs);
    let text = rt.plainText(runs);
    const paras = [...n.paras];
    // (text after the last \par is a paragraph too)
    if (text.endsWith('\n')) runs = rt.sliceRuns(runs, 0, text.length - 1);
    else paras.push(this.paraStyle());
    text = rt.plainText(runs);
    this.ps = n.ps;
    this.soft = n.soft;
    const sh = this.shape;
    const count = paraCount(text);
    const clean = fitParas(paras, count).map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== false)) as ParaStyle);
    const float: Float = {
      wrap: !sh || sh.wr === 2 || sh.wr === 4 || sh.wr === 5 ? 'square' : sh.wr === 1 ? 'topBottom' : sh.behind ? 'behind' : 'front',
      x: sh ? sh.l / TWIP : 0, y: sh ? sh.t / TWIP : 0,
      ...(sh?.xFrom === 'page' ? { xFrom: 'page' as const } : {}),
      ...(sh?.yFrom === 'page' || sh?.yFrom === 'margin' ? { yFrom: sh.yFrom } : {}),
    };
    const o: DocObject = { kind: 'textbox', runs: runs.length ? runs : [{ ...this.look(), text: '' }], w: sh && sh.r > sh.l ? Math.round((sh.r - sh.l) / TWIP * 100) / 100 : 144, float, ...(clean.some((p) => Object.keys(p).length) ? { paras: clean } : {}) };
    const look = this.look();
    if (this.ps.intbl) this.cell.runs.push({ ...look, obj: this.b.reserve(o), text: '￼' });
    else this.b.object(o, look);
  }

  private endNote(): void {
    if (this.note!.box) { this.endBox(); return; }
    const n = this.note!;
    this.note = null;
    // the text's paragraph goes on as it was before the note
    this.ps = n.ps;
    this.soft = n.soft;
    // the note's own mark at its start is shown by the note, not typed in it
    let runs = rt.normalizeRuns(n.runs);
    let text = rt.plainText(runs);
    const lead = /^\s*/.exec(text)?.[0].length ?? 0;
    runs = rt.sliceRuns(runs, lead, text.length);
    text = rt.plainText(runs);
    if (text.endsWith('\n')) runs = rt.sliceRuns(runs, 0, text.length - 1);
    const o: DocObject = { kind: 'note', runs: runs.length ? runs : [{ ...this.look(), text: '' }], paras: fitParas([], paraCount(rt.plainText(runs))), ...(n.end ? { end: true } : {}) };
    const look = this.look();
    if (this.ps.intbl) this.cell.runs.push({ ...look, sup: undefined, obj: this.b.reserve(o), text: '￼' });
    else this.b.object(o, { ...look, sup: undefined });
  }

  private endCell(): void {
    this.row.push(finishCell(this.cell, this.paraStyle()));
    this.cell = { runs: [], paras: [] };
    this.soft = false;
  }

  private endRow(): void {
    if (this.cell.runs.length) this.endCell();
    const xs = this.cellx.length ? this.cellx : this.row.map((_, i) => (i + 1) * 100);
    const cols = xs.map((x, i) => Math.max(12, x - (i ? xs[i - 1] : 0)));
    if (cols.length > this.tableCols.length) this.tableCols = cols;
    this.rows.push(this.row);
    this.rowMerges.push(this.cellMerge);
    this.row = [];
    this.ps.intbl = undefined;
  }

  private flushTable(): void {
    if (!this.rows.length) return;
    // (no wider than Word's 63 columns: every row is filled out to the widest, so one damaged row can't
    // make every row huge; a table saved here as wide as its columns, each set out in the file)
    const most = tableColumnLimit(this.own, this.tableCols.length);
    const widest = Math.max(maxOf(this.rows.map((r) => r.length)), this.tableCols.length);
    if (widest > most) this.warnings.add(wideTableNote(most));
    const n = Math.min(most, widest);
    const cols = Array.from({ length: n }, (_, i) => this.tableCols[i] ?? 72);
    // (a wide table: no more than a million cells, every row filled out to the width)
    if (n > WORD_MAX_COLS && this.rows.length > rowsWithin(n)) { this.rows.length = rowsWithin(n); this.warnings.add(LONG_TABLE_NOTE); }
    const rows = this.rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? { runs: [{ text: '' }] }));
    mergeCells(rows, this.rowMerges);
    const table: TableData = { cols, rows, head: 0, lines: 'grid' };
    this.rows = [];
    this.rowMerges = [];
    this.tableCols = [];
    this.b.table({ kind: 'table', table });
  }
}

/**
 * Merged cells as RTF marks them (RTF 1.9.1: \\clmgf starts cells merged across and \\clmrg goes on
 * with it; \\clvmgf starts cells merged down and \\clvmrg goes on with it), as spans on the first cell.
 */
function mergeCells(rows: TableCell[][], merges: { across?: 'first' | 'more'; down?: 'first' | 'more' }[][]): void {
  rows.forEach((row, r) => {
    const m = merges[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (m[c]?.across === 'first') {
        let k = 1;
        while (c + k < row.length && m[c + k]?.across === 'more') k++;
        if (k > 1) row[c] = { ...row[c], span: k };
      }
      if (m[c]?.down === 'first') {
        let k = 1;
        while (r + k < rows.length && merges[r + k]?.[c]?.down === 'more') k++;
        if (k > 1) row[c] = { ...row[c], rowSpan: k };
      }
    }
  });
}

/** The value of each hex digit's character code (-1 for what isn't one). */
const HEX_VALUE = (() => {
  const v = new Int8Array(128).fill(-1);
  for (let i = 0; i < 16; i++) { v['0123456789abcdef'.charCodeAt(i)] = i; v['0123456789ABCDEF'.charCodeAt(i)] = i; }
  return v;
})();

/** Hex digits (only digits: the reader keeps no others) as bytes, in one pass. */
export function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let k = 0, j = 0; k < out.length; k++, j += 2) out[k] = (HEX_VALUE[hex.charCodeAt(j)] << 4) | HEX_VALUE[hex.charCodeAt(j + 1)];
  return out;
}

/** Each byte's two hex digits. */
const HEX2 = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

function finishCell(c: { runs: TextRun[]; paras: ParaStyle[] }, last: ParaStyle): TableCell {
  let runs = rt.normalizeRuns(c.runs);
  const text = rt.plainText(runs);
  if (text.endsWith('\n')) runs = rt.sliceRuns(runs, 0, text.length - 1);
  const paras = [...c.paras.slice(0, paraCount(rt.plainText(runs)) - 1), last].map(({ style: _s, ...p }) => p);
  return { runs: runs.length ? runs : [{ text: '' }], ...(paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras } : {}) };
}

// ---------------------------------------------------------------- writing

export interface RtfDeps {
  /** A drawing's picture: PNG bytes and its size in points. */
  picture?(contents: Contents, style: DocStyle, frame?: { x: number; y: number; w: number; h: number }): Promise<{ png: Uint8Array; w: number; h: number } | null>;
  /** A picture RTF can't hold (GIF, BMP, WebP...) as PNG; null when it can't be read. */
  pictureToPng?(bytes: Uint8Array, mime: string): Promise<Uint8Array | null>;
  /** A PNG of an SVG picture (w × h pixels). */
  svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array>;
  /** The part of a cropped picture left, as PNG; without it (or when it fails) a cropped picture is left out, never saved whole. */
  cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }): Promise<Uint8Array | null>;
  /** Told what was left out of the file (each note once), to say so when it is saved. */
  warn?(note: string): void;
}

/** Said when a picture can't be put in the RTF file. */
export const RTF_PICTURE_NOTE = 'Some pictures in a format RTF can\'t hold were left out: save as .docx to keep them.';

/** Said when a cropped picture can't be cut down to the part shown (the whole picture isn't saved, so what was cropped away stays out of the file). */
/**
 * The part of a cropped picture shown (`w` by `h` points), as PNG, or null when it can't be cut
 * down. An SVG picture is drawn as PNG first (whole, at 300 dpi), as a picture to cut needs to be
 * one the browser reads as a bitmap, which an SVG file isn't.
 */
export async function croppedPart(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }, w: number, h: number,
  deps: { cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }): Promise<Uint8Array | null>; svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array> }): Promise<Uint8Array | null> {
  if (!deps.cropPicture) return null;
  try {
    if (/^image\/svg\+xml$/i.test(mime)) {
      if (!deps.svgToPng) return null;
      const fw = w / cropFraction(crop.l, crop.r), fh = h / cropFraction(crop.t, crop.b);
      // (300 dpi, or less for a picture cropped to a sliver, so the whole one drawn stays a size a
      // canvas can hold: at most 16,384 pixels a side and 16 million in all)
      const k = Math.min(300 / 72, 16384 / Math.max(fw, fh, 1), Math.sqrt(16e6 / Math.max(1, fw * fh)));
      const png = await deps.svgToPng(new TextDecoder().decode(bytes), Math.max(1, Math.round(fw * k)), Math.max(1, Math.round(fh * k)));
      return await deps.cropPicture(png, 'image/png', crop);
    }
    return await deps.cropPicture(bytes, mime, crop);
  } catch {
    return null;
  }
}

export const CROP_PICTURE_NOTE = 'Some cropped pictures could not be cut down to the part shown and were left out: save as .docx to keep them.';

/** A crop that cuts something off. */
export const cuts = (c: { l: number; t: number; r: number; b: number } | undefined): c is { l: number; t: number; r: number; b: number } => !!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0);

/** Text for RTF: its special characters escaped, characters past ASCII as cp1252 or \uN. */
export function rtfText(t: string): string {
  let out = '';
  for (const ch of t) {
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\u00a0') out += '\\~';
    else {
      const c = ch.codePointAt(0)!;
      if (c < 0x80) out += ch;
      else {
        const b = toCp1252(ch);
        if (b !== null) out += `\\'${b.toString(16).padStart(2, '0')}`;
        else if (c > 0xffff) for (const u of [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)]) out += `\\u${u - (u > 32767 ? 65536 : 0)}?`;
        else out += `\\u${c > 32767 ? c - 65536 : c}?`;
      }
    }
  }
  return out;
}

/** The document as RTF. */
export async function writeRtf(t: DocText, deps: RtfDeps = {}): Promise<Uint8Array> {
  // (tracked changes saved as the text will read, every one accepted: no revision marks are written here)
  t = decideEverywhere(t, true);
  const w = new RtfWriter(t, deps);
  const body = await w.body();
  const s = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n${w.fontTable()}\n${w.colorTable()}\n${w.styleSheet()}\n${w.listTable()}{\\*\\generator Chemweave;}\n` +
    `${t.defaultTab !== undefined ? `\\deftab${defaultTabTwips(t.defaultTab)}` : ''}\\paperw${twip(t.page.w)}\\paperh${twip(t.page.h)}\\margl${twip(t.page.left)}\\margr${twip(t.page.right)}\\margt${twip(t.page.top)}\\margb${twip(t.page.bottom)}\n${body}}`;
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

class RtfWriter {
  private fonts: string[] = [];
  private colors: string[] = [];
  private fields: Map<number, string>;
  /** Lists used so far (written in the list table, once the body is): each has its own \lsN and \listidN, which are its number. */
  private lists: { key: string; kind: 'bullet' | 'number'; scheme?: string; level: number; start: number; bullets: Map<number, string> }[] = [];
  /** Inside a footnote or a text box (neither holds another). */
  private nested = 0;
  /** Text boxes written so far (each shape's id). */
  private boxes = 0;

  constructor(private t: DocText, private deps: RtfDeps) {
    this.fields = fieldTexts(t);
    this.font(styleOf(t, {}).font);
  }

  private font(f: string): number {
    let i = this.fonts.indexOf(f);
    if (i < 0) { i = this.fonts.length; this.fonts.push(f); }
    return i;
  }

  private color(c: string): number {
    const hex = c.toLowerCase();
    let i = this.colors.indexOf(hex);
    if (i < 0) { i = this.colors.length; this.colors.push(hex); }
    return i + 1;
  }

  fontTable(): string {
    const kind = (f: string) => (/mono|courier/i.test(f) ? 'fmodern' : /serif|times|georgia|garamond|baskerville|merriweather|cambria|palatino/i.test(f) && !/sans/i.test(f) ? 'froman' : /symbol/i.test(f) ? 'ftech' : 'fswiss');
    return `{\\fonttbl${this.fonts.map((f, i) => `{\\f${i}\\${kind(f)}\\fcharset${/symbol/i.test(f) ? 2 : 0} ${rtfText(f)};}`).join('')}}`;
  }

  colorTable(): string {
    return `{\\colortbl;${this.colors.map((c) => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('')}}`;
  }

  /** The heading styles (so Word and others know them as headings). */
  styleSheet(): string {
    const out = ['{\\s0 Normal;}'];
    for (let n = 1; n <= 9; n++) if (this.t.styles[headingId(n)]) out.push(`{\\s${n}\\outlinelevel${n - 1} heading ${n};}`);
    if (this.t.styles.Title) out.push('{\\s15 Title;}');
    return `{\\stylesheet${out.join('')}}`;
  }

  private styleNum(ps: ParaStyle): number {
    const h = /^Heading(\d)$/.exec(ps.style ?? '');
    return h ? Number(h[1]) : ps.style === 'Title' ? 15 : 0;
  }

  /** The list a paragraph is in (its number in the list table), made when first used. */
  private listOf(ps: ParaStyle, marker: string | null): number {
    const kind = ps.list!;
    const level = Math.max(0, Math.min(8, ps.level ?? 0));
    const start = kind === 'number' && ps.startAt !== undefined && ps.startAt !== 1 ? Math.round(ps.startAt) : 1;
    const scheme = kind === 'number' && ps.scheme ? ps.scheme : undefined;
    // (a list of its own for each numbering that starts at another number, so a reader counts from it)
    const key = kind === 'bullet' ? 'bullet' : `number|${scheme ?? ''}${start !== 1 ? `|${level}|${start}` : ''}`;
    let i = this.lists.findIndex((l) => l.key === key);
    if (i < 0) { i = this.lists.length; this.lists.push({ key, kind, scheme, level, start, bullets: new Map() }); }
    if (kind === 'bullet' && marker && !this.lists[i].bullets.has(level)) this.lists[i].bullets.set(level, marker);
    return i + 1;
  }

  /** The list table and its overrides (RTF 1.9.1, List Table): each list with nine levels, in its numbering scheme's formats and texts. */
  listTable(): string {
    if (!this.lists.length) return '';
    const level = (l: (typeof this.lists)[number], i: number): string => {
      let nfc = 23, text: string, nums = '';
      if (l.kind === 'bullet') {
        const b = l.bullets.get(i) ?? '•';
        text = `\\'01${rtfText(b)}`;
      } else {
        const d = schemeOf(l.scheme).levels[i];
        nfc = FORMAT_NFC[d.fmt];
        let len = 0, body = '';
        const parts = d.text.split('%');
        parts.forEach((part, k) => {
          let rest = part;
          if (k > 0 && /^[1-9]/.test(part)) {
            body += `\\'0${Number(part[0]) - 1}`;
            len++;
            nums += `\\'${(len).toString(16).padStart(2, '0')}`;
            rest = part.slice(1);
          } else if (k > 0) { body += '%'; len++; }
          body += rtfText(rest);
          len += [...rest].length;
        });
        text = `\\'${len.toString(16).padStart(2, '0')}${body}`;
      }
      const start = l.kind === 'number' && l.start !== 1 && l.level === i ? l.start : 1;
      return `{\\listlevel\\levelnfc${nfc}\\levelnfcn${nfc}\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat${start}\\levelspace0\\levelindent0{\\leveltext${text};}{\\levelnumbers${nums};}\\fi-360\\li${360 * (i + 1)}}`;
    };
    const lists = this.lists.map((l, k) => `{\\list\\listtemplateid${k + 1}${Array.from({ length: 9 }, (_, i) => level(l, i)).join('')}\\listid${k + 1}}`).join('');
    const over = this.lists.map((_, k) => `{\\listoverride\\listid${k + 1}\\listoverridecount0\\ls${k + 1}}`).join('');
    return `{\\*\\listtable${lists}}{\\*\\listoverridetable${over}}\n`;
  }

  private paraProps(ps: ParaStyle, inTable = false, list?: number): string {
    const st = styleOf(this.t, ps);
    const align = ps.align ?? st.align;
    const out = [`\\pard\\plain${inTable ? '\\intbl' : ''}`];
    if (list) out.push(`\\ls${list}\\ilvl${Math.max(0, Math.min(8, ps.level ?? 0))}`);
    const sn = this.styleNum(ps);
    if (sn) out.push(`\\s${sn}${sn <= 9 ? `\\outlinelevel${sn - 1}` : ''}`);
    out.push(align === 'center' ? '\\qc' : align === 'right' ? '\\qr' : align === 'justify' ? '\\qj' : '\\ql');
    const sb = ps.spaceBefore ?? st.spaceBefore, sa = ps.spaceAfter ?? st.spaceAfter;
    if (sb) out.push(`\\sb${twip(sb)}`);
    if (sa) out.push(`\\sa${twip(sa)}`);
    const li = ps.indent ?? st.indent, fi = ps.firstLine ?? st.firstLine;
    if (li) out.push(`\\li${twip(li)}`);
    if (fi) out.push(`\\fi${twip(fi)}`);
    if (ps.indentRight) out.push(`\\ri${twip(ps.indentRight)}`);
    if (ps.linePt && ps.linePt > 0) out.push(`\\sl${ps.lineRule === 'exact' ? -twip(ps.linePt) : twip(ps.linePt)}\\slmult0`);
    else {
      const line = ps.line ?? st.line;
      if (line && line !== 1) out.push(`\\sl${Math.round(240 * line)}\\slmult1`);
    }
    if (ps.keepNext ?? st.keepNext) out.push('\\keepn');
    if (ps.pageBreak) out.push('\\pagebb');
    return out.join('') + ' ';
  }

  private runProps(r: TextRun): string {
    const out: string[] = [];
    if (r.font) out.push(`\\f${this.font(r.font)}`);
    if (r.size) out.push(`\\fs${Math.round(r.size * 2)}`);
    if (r.bold) out.push('\\b');
    if (r.italic) out.push('\\i');
    if (r.underline) out.push('\\ul');
    if (r.strike) out.push('\\strike');
    if (r.sub) out.push('\\sub');
    if (r.sup) out.push('\\super');
    if (r.smallCaps) out.push('\\scaps');
    if (r.allCaps) out.push('\\caps');
    if (r.color) out.push(`\\cf${this.color(r.color)}`);
    if (r.highlight) out.push(`\\chcbpat${this.color(r.highlight)}`);
    return out.join('');
  }

  /** A run's text (a formula's digits as subscripts), inside a group with its look. */
  private run(r: TextRun, para?: readonly TextRun[], link = false): string {
    if (!r.text) return '';
    if (r.formula && !r.sub && !r.sup) return rt.formulaPartsIn(para, r).map((p) => this.run({ ...r, formula: undefined, sub: p.pos === 'sub' || undefined, sup: p.pos === 'sup' || undefined, text: p.text }, undefined, link)).join('');
    // a link's text, in the colour and underline links have unless the text has its own
    const props = this.runProps(link ? { ...r, color: r.color ?? LINK_COLOUR, underline: r.underline ?? true } : r);
    return `{${props}${props ? ' ' : ''}${rtfText(r.text)}}`;
  }

  /** Text with a link as a HYPERLINK field (RTF 1.9.1, Fields): a place in this file as \l's bookmark. */
  private hyperlink(link: string, rs: TextRun[], para: readonly TextRun[]): string {
    const quoted = (v: string) => rtfText(v.split('"').join('%22'));
    const inst = link.startsWith('#') ? `HYPERLINK \\\\l "${quoted(link.slice(1))}"` : `HYPERLINK "${quoted(link)}"`;
    return `{\\field{\\*\\fldinst{${inst}}}{\\fldrslt{${rs.map((x) => this.run(x, para, true)).join('')}}}}`;
  }

  private async object(r: TextRun): Promise<string> {
    const id = r.obj!;
    const o = this.t.objects[id];
    if (!o) return '';
    const shown = this.fields.get(id);
    if (shown !== undefined && o.kind !== 'note') return this.run({ ...r, obj: undefined, text: shown });
    // a bibliography: each entry on a line of its own (a plain newline is nothing in RTF), its number or label before it, its text as the style prints it
    if (o.kind === 'bib') return bibliography(this.t).map((e) => this.run({ ...r, obj: undefined, text: `${e.label}\t` }) +
      e.pieces.map((p) => this.run({ ...r, obj: undefined, bold: p.bold, italic: p.italic, underline: p.underline, sup: p.sup, sub: p.sub, text: p.text })).join('')).join('\\line ');
    if (o.kind === 'note') {
      // (a note's own pictures and citations are in it, as the text they show; another note or a text box can't be)
      if (this.nested) return '';
      this.nested++;
      let inner = '';
      try {
        const paras = splitParagraphs(o.runs);
        for (let k = 0; k < paras.length; k++) inner += (k ? '\\par ' : '') + await this.runs(paras[k]);
      } finally { this.nested--; }
      return `{${this.runProps({ ...r, sup: true, obj: undefined, text: '' })}\\chftn}{\\footnote${o.end ? '\\ftnalt' : ''}\\pard\\plain{\\super\\chftn} ${inner}}`;
    }
    if (o.kind === 'textbox') return await this.textBox(o);
    if (o.kind === 'picture') return await this.picture(o.src, o.w * (o.scale ?? 1), o.h * (o.scale ?? 1), o.px, o.crop);
    if (o.kind === 'drawing' && this.deps.picture) {
      const pic = await this.deps.picture(o.contents, this.t.drawingStyle, o.frame);
      if (pic) return this.pictureBytes(pic.png, 'png', pic.w * (o.scale ?? 1), pic.h * (o.scale ?? 1));
    }
    if (o.kind === 'math') return this.run({ ...r, obj: undefined, text: o.tex });
    return '';
  }

  /** A picture: PNG and JPEG as they are, others (GIF, BMP, WebP, SVG) as PNG when they can be made one. */
  private async picture(src: string, w: number, h: number, px?: { w: number; h: number }, crop?: { l: number; t: number; r: number; b: number }): Promise<string> {
    let got: { mime: string; bytes: Uint8Array };
    try { got = fromDataUrl(src); } catch { this.deps.warn?.(RTF_PICTURE_NOTE); return ''; }
    const mime = got.mime.toLowerCase();
    // cropped: only the part shown goes in the file (\piccrop would keep the rest in it, to be uncropped by anyone)
    if (cuts(crop)) {
      const part = await croppedPart(got.bytes, mime, crop, w, h, this.deps);
      if (!part) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
      return this.pictureBytes(part, 'png', w, h, px && { w: Math.max(1, Math.round(px.w * (1 - crop.l - crop.r))), h: Math.max(1, Math.round(px.h * (1 - crop.t - crop.b))) });
    }
    if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/jpg') return this.pictureBytes(got.bytes, mime === 'image/png' ? 'png' : 'jpeg', w, h, px);
    let png: Uint8Array | null = null;
    try {
      if (mime === 'image/svg+xml') {
        const k = 300 / 72;
        png = this.deps.svgToPng ? await this.deps.svgToPng(new TextDecoder().decode(got.bytes), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))) : null;
        px = undefined;
      } else png = this.deps.pictureToPng ? await this.deps.pictureToPng(got.bytes, mime) : null;
    } catch {
      png = null;
    }
    if (!png) { this.deps.warn?.(RTF_PICTURE_NOTE); return ''; }
    return this.pictureBytes(png, 'png', w, h, px);
  }

  private pictureBytes(bytes: Uint8Array, kind: 'png' | 'jpeg', w: number, h: number, px?: { w: number; h: number }): string {
    // two hex digits a byte, 64 bytes a line, joined once
    const lines: string[] = [];
    for (let i = 0; i < bytes.length; i += 64) {
      const end = Math.min(bytes.length, i + 64);
      let line = '';
      for (let k = i; k < end; k++) line += HEX2[bytes[k]];
      lines.push(line);
    }
    const hex = lines.join('\n') + (bytes.length % 64 === 0 && bytes.length ? '\n' : '');
    const pw = px?.w ?? Math.round(w / 0.75), ph = px?.h ?? Math.round(h / 0.75);
    return `{\\pict\\${kind}blip\\picw${pw}\\pich${ph}\\picwgoal${twip(w)}\\pichgoal${twip(h)}\n${hex}}`;
  }

  /** A text box as a shape with its text (RTF 1.9.1, Drawing Object Properties: \shp, \shpinst, \shptxt). */
  private async textBox(o: Extract<DocObject, { kind: 'textbox' }>): Promise<string> {
    if (this.nested) return '';
    this.nested++;
    let body = '';
    try {
      const paras = splitParagraphs(o.runs);
      const ps = fitParas(o.paras ?? [], paras.length);
      for (let k = 0; k < paras.length; k++) body += this.paraProps(ps[k]) + await this.runs(paras[k]) + '\\par\n';
    } finally { this.nested--; }
    const f = o.float;
    const x = twip(f.x), y = twip(f.y);
    // (a box with no height of its own is as tall as its lines)
    const h = o.h ?? Math.round(splitParagraphs(o.runs).length * (o.runs.find((r) => r.size)?.size ?? 12) * 1.4 + 7.2);
    const wr = f.wrap === 'topBottom' ? 1 : f.wrap === 'square' ? 2 : 3;
    this.boxes++;
    return `{\\shp{\\*\\shpinst\\shpleft${x}\\shptop${y}\\shpright${x + twip(o.w)}\\shpbottom${y + twip(h)}\\shpfhdr0\\shpbx${f.xFrom === 'page' ? 'page' : 'margin'}\\shpby${f.yFrom === 'page' ? 'page' : f.yFrom === 'margin' ? 'margin' : 'para'}\\shpwr${wr}\\shpwrk0\\shpfblwtxt${f.wrap === 'behind' ? 1 : 0}\\shpz0\\shplid${1024 + this.boxes}{\\sp{\\sn shapeType}{\\sv 202}}{\\sp{\\sn fFilled}{\\sv 0}}{\\shptxt ${body}}}}`;
  }

  private async runs(rs: TextRun[]): Promise<string> {
    let out = '';
    for (let i = 0; i < rs.length;) {
      const r = rs[i];
      if (r.obj !== undefined) { out += await this.object(r); i++; continue; }
      if (r.link) {
        // the text of one link, together
        let j = i + 1;
        while (j < rs.length && rs[j].obj === undefined && rs[j].link === r.link) j++;
        out += this.hyperlink(r.link, rs.slice(i, j), rs);
        i = j;
        continue;
      }
      out += this.run(r, rs);
      i++;
    }
    return out;
  }

  /** Text above or below a table (its title, its footnotes), as paragraphs of their own. */
  private async tableText(runs: TextRun[], k = 1, base = 12): Promise<string> {
    let out = '';
    // (a run with no size of its own is at RTF's default, 12 pt: \\fsN is 24 when not given, RTF 1.9.1)
    for (const rs of splitParagraphs(runs)) out += `\\pard\\plain\\ql ${await this.runs(k === 1 ? rs : rs.map((r) => ({ ...r, size: (r.size ?? base) * k })))}\\par\n`;
    return out;
  }

  private async table(tb: TableData): Promise<string> {
    // its title above it and its footnotes below it, as Word's writer saves them (at 0.8 of the size)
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
          if ((cell?.span ?? 1) > 1) merge += '\\clmgf';
          if ((cell?.rowSpan ?? 1) > 1) merge += '\\clvmgf';
        } else {
          if (o.c < c) merge += '\\clmrg';
          else if ((tb.rows[o.r]?.[o.c]?.span ?? 1) > 1) merge += '\\clmgf';
          if (o.r < r) merge += '\\clvmrg';
        }
        out += `${merge}\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx${twip(x)}`;
      });
      out += '\n';
      for (let c = 0; c < tb.cols.length; c++) {
        const cell = row[c] ?? { runs: [{ text: '' }] };
        const paras = splitParagraphs(cell.runs);
        const ps = fitParas(cell.paras, paras.length);
        for (let i = 0; i < paras.length; i++) out += this.paraProps(ps[i], true) + (await this.runs(paras[i])) + (i < paras.length - 1 ? '\\par ' : '');
        out += '\\cell ';
      }
      out += '\\row\n';
    }
    out += '\\pard\\plain ';
    if (tb.notes?.some((r) => r.text)) out += '\n' + await this.tableText(tb.notes, 0.8, tb.size ?? 12);
    return out;
  }

  async body(): Promise<string> {
    const t = this.t;
    const runsOf = splitParagraphs(t.runs);
    // a line after a line break (Shift+Enter) is a paragraph of its own here, with no space above it
    const paras = laidParas(fitParas(t.paras, paraCount(rt.plainText(t.runs))));
    let out = '';
    // each item's number or bullet as shown here (levels, Start At, restarts, numbering schemes)
    const markers = listMarkers(paras);
    for (let p = 0; p < paras.length; p++) {
      const rs = runsOf[p] ?? [];
      const ps = paras[p];
      // a table is a paragraph of its own
      const only = rs.filter((r) => r.text);
      const tb = only.length === 1 && only[0].obj !== undefined ? t.objects[only[0].obj] : undefined;
      if (tb?.kind === 'table') { out += await this.table(tb.table); continue; }
      let lead = '';
      const marker = markers[p];
      // a list item: in its list of the list table (RTF 1.9.1, \lsN and \ilvlN), with its number or bullet as text for programs that don't number
      const listNo = ps.list && marker !== null ? this.listOf(ps, marker) : 0;
      if (listNo) lead = `{\\listtext ${rtfText(marker!)}\\tab}`;
      const props = this.paraProps(ps.list ? { ...ps, indent: ps.indent ?? 18 * ((ps.level ?? 0) + 1), firstLine: ps.firstLine ?? -18 } : ps, false, listNo);
      out += `${props}${lead}${await this.runs(rs)}\\par\n`;
    }
    return out;
  }
}

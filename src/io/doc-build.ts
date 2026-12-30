// Building a document from another word processor's file (RTF, OpenDocument, old Word .doc):
// text added piece by piece in its look, paragraphs ended with their formatting, and objects
// (tables, pictures, notes) put in the text, then the whole made into a document.

import { outsideQuotes } from '../document/index-toa';
import * as rt from '../richtext';
import type { ParaStyle, TextRun } from '../model';
import { OBJECT_CHAR, fieldTexts, shortLabels, newDocument, styleOf, usedObjects, type DocObject, type DocText, type NamedStyle, type SectionBreak } from '../document/document';

/** The longest custom mark a note can have (Word takes ten characters at most). */
export const MAX_NOTE_MARK = 10;
/** A note's mark cut to the most characters one has here, none of them cut in half. */
export function shortMark(mark: string): string {
  let out = '';
  for (const ch of mark) { if (out.length + ch.length > MAX_NOTE_MARK) break; out += ch; }
  return out.trim();
}
/** Said when a note's mark was cut (shortMark). */
export const LONG_MARK_NOTE = `Note marks longer than ${MAX_NOTE_MARK} characters were shortened.`;

/** The fonts of signs rather than letters: a character of one is kept at U+F020 to U+F0FF, as Word keeps it. */
export const SIGN_FONT = /^(wingdings|webdings|marlett|(?:itc )?zapf ?dingbats|monotype sorts|mt extra|ms outlook|ms reference (?:specialty|[12]\b)|bookshelf symbol)(?!(?!(?:itc|bt|std|mt|ps|regular)+(?![a-z]))[a-z])/i;
/** The character at a Shift-JIS code of one or two bytes, or '' for none. */
function shiftJis(code: number): string {
  if (code > 0xffff) return '';
  // (a first byte that is a character by itself makes two of them)
  try { const got = new TextDecoder('shift_jis', { fatal: true }).decode(new Uint8Array(code > 0xff ? [code >> 8, code & 0xff] : [code])); return [...got].length === 1 ? got : ''; } catch { return ''; }
}
/** The largest size Word gives text, in points. */
const MOST_SIZE = 1638;
/** The longest SYMBOL field instruction read. */
const MOST_SIGN_CODE = 1000;
/** Whether a byte is the first of a character of two in Shift-JIS (JIS X 0208, Annex 1). */
const isLead = (b: number): boolean => (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc);

/**
 * The character a SYMBOL field's instruction gives (its code, decimal or 0x hex, in the font after \\f, else `font`, at the size after \\s; the
 * code is the font's own, Unicode with \\u, or Shift-JIS with \\j), as its font has it (one of the Symbol font by that font's code), or null for any other field.
 */
export function symbolSign(inst: string, font: string): { ch: string; font?: string; size?: number; sign: boolean } | null {
  // (no real one is near this long, and a reader asks again for each piece of a field's result: a
  // hostile file's long instruction is read as no SYMBOL field, without looking through it each time)
  if (inst.length > MOST_SIGN_CODE) return null;
  const m = /^\s*SYMBOL\s+(0x[0-9a-f]+|\d+)(?![0-9a-z])/i.exec(inst);
  if (!m) return null;
  let code = Number(m[1]);
  if (code < 0x20 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
  const f = /\\f\s*(?:"([^"]*)"|([^\s"\\]+))/i.exec(inst), size = Number(/\\s\s*(\d{1,4})/i.exec(inst)?.[1]);
  const named = (f?.[1] ?? f?.[2])?.trim() || undefined, used = named ?? font;
  // (a character of a font of signs can be given from U+F020 too, as Word keeps it)
  if (code >= 0xf020 && code <= 0xf0ff && (SIGN_FONT.test(used) || rt.isSymbolFont(used))) code -= 0xf000;
  const sign = SIGN_FONT.test(used) && code <= 0xff;
  const kana = code > 0x7f && !sign && !rt.isSymbolFont(used) && /\\j\b/i.test(outsideQuotes(inst)) ? shiftJis(code) || (code <= 0xffff && isLead(code >> 8) ? null : '') : '';
  // (two bytes of Shift-JIS that are no character there are not one by their number; 0x0141, which can't be two such bytes, is)
  if (kana === null) return null;
  if (kana) return { ch: kana, ...(named ? { font: named } : {}), ...(size > 0 ? { size: Math.min(MOST_SIZE, size) } : {}), sign: false };
  const own = code > 0xff || rt.isSymbolFont(used) || /\\u\b/i.test(inst);
  return { ch: sign ? String.fromCharCode(0xf000 + code) : own ? String.fromCodePoint(code) : fromCp1252(code), ...(named ? { font: named } : {}), ...(size > 0 ? { size: Math.min(MOST_SIZE, size) } : {}), sign };
}

/** Style ids for headings by level, and the title (as Word's and ours are). */
export const headingId = (level: number): string => `Heading${Math.max(1, Math.min(9, Math.round(level)))}`;

/** A style id from another program's style name ("heading 2", "Heading_20_2", "Title"), when it is one of ours. */
export function styleIdOf(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const n = name.replace(/_20_/g, ' ').trim().toLowerCase();
  const h = /^heading\s*(\d)$/.exec(n);
  if (h) return headingId(Number(h[1]));
  if (n === 'title') return 'Title';
  if (n === 'caption') return 'Caption';
  return undefined;
}

/** Take up to `count` characters off the end of `runs`, in place, stopping at an object or a paragraph's end; how many were. */
export function cutRunsEnd(runs: TextRun[], count: number): number {
  let left = count;
  while (left > 0 && runs.length) { // bounded: each pass takes at least one character, or the last run
    const last = runs[runs.length - 1];
    if (last.obj !== undefined || last.text.endsWith('\n')) break;
    const n = Math.min(left, last.text.length);
    if (n === last.text.length) runs.pop(); else runs[runs.length - 1] = { ...last, text: last.text.slice(0, -n) };
    left -= n;
  }
  return count - left;
}

/** The text a cross-reference shows, spaces of any kind and those round it apart. */
const refWords = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** What a cross-reference showed in the file. */
interface RefText { name: string; runs: TextRun[]; split?: boolean }

/** A list level of a .doc or .rtf file with no number (nfc 255) but with words or a sign in front of its items ("Part"): a numbered level whose text has no number of its own in it. Any other level as it is. */
export function wordsLevel(nfc: number, text: string, level: number): { nfc: number; text: string } {
  // (its own number shows nothing; those of the levels above do)
  const words = nfc === 255 ? text.replaceAll(`%${level + 1}`, '') : '';
  return /[^\s\p{Cc}\p{Cf}\p{Co}]/u.test(words) ? { nfc: 0, text: words } : { nfc, text };
}

/**
 * The cross-references to caption numbers met in an RTF or OpenDocument file. One can come before the caption it names, so each is
 * put in the text as an object, with the name it goes to and the text it showed, and settled once the whole text is read: a live
 * reference where the caption is there and a reference to its label and number shows that same text here; else the text it
 * showed (one to a whole caption, or to its page), as it was.
 */
export class CaptionRefs {
  private numbers = new Map<string, DocObject>();
  private refs = new Map<DocObject, RefText>();

  /** A caption number with a name references give (the first of a name counts, but for one the name ends right after: `last`). */
  number(name: string, seq: DocObject, last = false): void {
    if (last || !this.numbers.has(name)) this.numbers.set(name, seq);
  }

  /** A reference to a name: the object to put in the text for it, and where the text it shows is gathered, each piece in its own look. */
  add(name: string, runs: TextRun[]): { obj: DocObject; shown: RefText } {
    const obj: DocObject = { kind: 'ref', target: -1 }, shown: RefText = { name, runs };
    this.refs.set(obj, shown);
    return { obj, shown };
  }

  /** A copy of a reference, in a cell an .odt says to repeat, refers to the same name. */
  copied(from: DocObject, to: DocObject): void {
    const shown = this.refs.get(from);
    if (shown) this.refs.set(to, shown);
  }

  /** How many characters a reference's text takes, which each copy of it may be given: with their looks, where it is of several pieces. */
  weight(ref: DocObject): number {
    const runs = this.refs.get(ref)?.runs ?? [];
    return runs.length > 1 ? JSON.stringify(runs).length : runs[0]?.text.length ?? 0;
  }

  /** What a reference shows goes on past something that can't be in it: it stays the text it showed. */
  split(shown: { runs: TextRun[] }): void {
    (shown as RefText).split = true;
  }

  settle(doc: DocText): void {
    if (!this.refs.size) return;
    const seqIds = new Map<DocObject, number>();
    for (const [id, o] of Object.entries(doc.objects)) if (o.kind === 'seq') seqIds.set(o, Number(id));
    const mine: [number, RefText][] = [];
    for (const [id, o] of Object.entries(doc.objects)) {
      const ref = this.refs.get(o);
      if (!ref) continue;
      const seq = this.numbers.get(ref.name);
      doc.objects[Number(id)] = { kind: 'ref', target: (seq && seqIds.get(seq)) ?? -1 };
      mine.push([Number(id), ref]);
    }
    const now = fieldTexts(doc);
    // (a long caption's label is the one string for thousands of references to it: its words are found once)
    const found = new Map<string, string>();
    const nowWords = (label: string): string => {
      let w = found.get(label);
      if (w === undefined) found.set(label, (w = refWords(label)));
      return w;
    };
    // (past a limit a label is shown, and saved, cut short)
    let short: Map<number, string> | undefined;
    const says = (id: number, words: string): boolean => nowWords(now.get(id) ?? '') === words || ((short ??= shortLabels(doc)).has(id) && nowWords(short.get(id)!) === words);
    const plain = new Map<number, TextRun[]>();
    // the spaces a live one's text had round it in the file, kept as text before and after it
    const round = new Map<number, [string, string]>();
    for (const [id, ref] of mine) {
      const o = doc.objects[id];
      // (one with a tracked change in a part of it can't be one object)
      const whole = !ref.split && ref.runs.every((r) => r.rev === ref.runs[0].rev);
      if (whole && o.kind === 'ref' && o.target >= 0 && says(id, refWords(ref.runs.map((r) => r.text).join('')))) {
        const text = ref.runs.map((r) => r.text).join(''), a = text.length - text.trimStart().length, b = text.trimEnd().length;
        if (a || b < text.length) round.set(id, [text.slice(0, a), text.slice(b)]);
        continue;
      }
      plain.set(id, ref.runs);
      delete doc.objects[id];
    }
    if (!plain.size && !round.size) return;
    const words = (runs: TextRun[]): TextRun[] => (runs.some((r) => r.obj !== undefined && (plain.has(r.obj) || round.has(r.obj))) ? runs.flatMap((r) => {
      if (r.obj === undefined) return [r];
      // (the first piece in the object's own look, with its link)
      const { obj, ...look } = r;
      if (!plain.has(r.obj)) return (round.get(r.obj) ?? ['', '']).flatMap((s, i): TextRun[] => [...(s ? [{ ...look, text: s }] : []), ...(i ? [] : [r])]);
      return plain.get(obj!)!.map((x, i) => { const { link, ...rest } = i ? x : { ...look, ...x }; return link ? { ...rest, link } : rest; });
    }) : runs);
    doc.runs = words(doc.runs);
    for (const o of Object.values(doc.objects)) {
      if (o.kind === 'note' || o.kind === 'textbox') o.runs = words(o.runs);
      if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) c.runs = words(c.runs);
    }
    for (const hf of [doc.hf, ...doc.paras.map((p) => p.section?.hf)]) for (const b of Object.values(hf?.bodies ?? {})) if (b) b.runs = words(b.runs);
  }
}

export class DocBuilder {
  readonly doc: DocText = newDocument();
  private runs: TextRun[] = [];
  private paras: ParaStyle[] = [];
  readonly objects: Record<number, DocObject> = {};
  private nextId = 1;
  /** Text in the paragraph being read so far (nothing yet: an empty paragraph). */
  private open = false;
  /** Something before the next paragraph (a page break read before its text). */
  pendingBreak = false;
  /** The next paragraph starts a new column. */
  pendingColumn = false;
  /** The next paragraph starts this section. */
  pendingSection: SectionBreak | null = null;
  /** Characters put in so far (each paragraph's end and object counts one): where the next text starts. */
  length = 0;

  /** The look a style gives its text, so runs carry their own font and size as ours do. */
  styleLook(ps: ParaStyle): rt.RunStyle {
    const s: NamedStyle = styleOf(this.doc, ps);
    return rt.cleanStyle({ font: s.font, size: s.size, bold: s.bold || undefined, italic: s.italic || undefined, color: s.color });
  }

  text(text: string, look: rt.RunStyle): void {
    if (!text) return;
    const parts = text.split('\n');
    parts.forEach((p, i) => {
      if (i > 0) this.endPara({});
      if (p) { this.runs.push({ ...look, text: p }); this.open = true; this.length += p.length; }
    });
  }

  /** An object in the text at this place; its id. */
  object(o: DocObject, look: rt.RunStyle = {}): number {
    const id = this.nextId++;
    this.objects[id] = o;
    this.runs.push({ ...look, obj: id, text: OBJECT_CHAR });
    this.open = true;
    this.length += OBJECT_CHAR.length;
    return id;
  }

  /** Take characters off the end of the paragraph being read (a note's own mark, read as text before the note was). */
  cutEnd(count: number): void {
    this.length -= cutRunsEnd(this.runs, count);
  }

  /** The text runs read last. */
  get lastRuns(): readonly TextRun[] { return this.runs; }

  /** An object kept by id but not in the text yet (a note's text holds its own objects). */
  reserve(o: DocObject): number {
    const id = this.nextId++;
    this.objects[id] = o;
    return id;
  }

  /**
   * End the paragraph being read, with its formatting; `rev` is the tracked change in force at the
   * paragraph mark itself (an RTF \par inside \deleted), never the one of the text before it.
   */
  endPara(ps: ParaStyle, rev?: string): void {
    const p = { ...ps };
    if (this.pendingBreak) { p.pageBreak = true; this.pendingBreak = false; }
    if (this.pendingColumn) { p.colBreak = true; this.pendingColumn = false; }
    if (this.pendingSection) { p.section = this.pendingSection; this.pendingSection = null; }
    this.paras.push(p);
    // (the line break takes the look of the text before it, not its link, tracked change, comment,
    // content control or field: a paragraph mark after deleted text is not deleted with it)
    this.runs.push({ ...(this.runs.length ? rt.lookOnly(rt.styleOf(this.runs[this.runs.length - 1])) : {}), ...(rev ? { rev } : {}), text: '\n' });
    this.length++;
    this.open = false;
  }

  /** Take off the last paragraph, an empty one just ended (it only kept two tables apart). */
  dropPara(): void {
    if (this.open || this.runs[this.runs.length - 1]?.text !== '\n') return;
    this.runs.pop();
    this.paras.pop();
    this.length--;
  }

  /** Bookmarks on a paragraph already ended (the first line of a paragraph read as lines: a mark that starts in a later line is the paragraph's, not that line's). */
  addMarks(at: number, marks: string[]): void {
    const p = this.paras[at];
    if (p && marks.length) p.marks = [...(p.marks ?? []), ...marks];
  }

  /** Index entries and marked citations of `from` (ParaStyle.xe and ta) added to the paragraph at `at`. */
  addListed(at: number, from: ParaStyle): void {
    const p = this.paras[at];
    if (p && from.xe) p.xe = [...(p.xe ?? []), ...from.xe];
    if (p && from.ta) p.ta = [...(p.ta ?? []), ...from.ta];
  }

  /** A table as a paragraph of its own. */
  table(o: Extract<DocObject, { kind: 'table' }>, ps: ParaStyle = {}, look: rt.RunStyle = {}): number {
    if (this.open) this.endPara({});
    const id = this.object(o, look);
    this.endPara(ps);
    return id;
  }

  /** The paragraphs ended so far (a table counts as one): the place of the next. */
  get paraCount(): number {
    return this.paras.length;
  }

  get hasText(): boolean {
    return this.open;
  }

  /** The document read: its last paragraph ended, the empty one after it taken off. */
  finish(extra: Partial<DocText> = {}): DocText {
    if (this.open || !this.paras.length) this.endPara({});
    let runs = rt.normalizeRuns(this.runs.map((r) => rt.cleanStyle(r) as TextRun).map((r, i) => ({ ...r, text: this.runs[i].text })));
    // the last line break ends the last paragraph (the text has one fewer breaks than paragraphs)
    const text = rt.plainText(runs);
    if (text.endsWith('\n')) runs = rt.replaceRange(runs, text.length - 1, text.length, []);
    const t: DocText = { ...this.doc, ...extra, runs, paras: this.paras.map((p) => cleanParaStyle(p)), objects: this.objects };
    const used = usedObjects({ runs: t.runs, objects: t.objects, hf: t.hf, paras: t.paras });
    const objects: Record<number, DocObject> = {};
    for (const id of used) if (t.objects[id]) objects[id] = t.objects[id];
    return { ...t, objects };
  }
}

function cleanParaStyle(p: ParaStyle): ParaStyle {
  const out: ParaStyle = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== false && !(k === 'style' && v === 'Normal')) (out as Record<string, unknown>)[k] = v;
  return out;
}

/** Text in the Windows code page Word and RTF use for 8-bit characters (cp1252). */
const CP1252: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž',
  0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};
export const fromCp1252 = (b: number): string => CP1252[b] ?? String.fromCharCode(b);
const TO_CP1252 = new Map(Object.entries(CP1252).map(([k, v]) => [v, Number(k)]));
/** A character's cp1252 byte, or null when it has none (it is then written as Unicode). */
export function toCp1252(ch: string): number | null {
  const c = ch.charCodeAt(0);
  if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) return c;
  return TO_CP1252.get(ch) ?? null;
}

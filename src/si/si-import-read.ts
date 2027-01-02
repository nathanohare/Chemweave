// Reading an SI to import it (Chem SI Assistant's core/si_import_read.py, SPEC §13u.2): Word
// (.docx) or PDF, into paragraphs of formatted text in reading order.
//
// * Word: the paragraphs of word/document.xml (also inside content controls and table cells,
//   the latter marked as such), with bold, italic, superscript and subscript, and the heading
//   level of a paragraph styled as a heading. A line break inside a paragraph starts a new one.
// * PDF: the text pieces with their fonts, sizes and positions (as the manuscript check reads
//   them) are put together into lines (a smaller piece set higher or lower is a superscript or a
//   subscript) and the lines into paragraphs. Page headers and footers are left out, and pages
//   that are mostly a spectrum's axis and peak labels are set aside (`spectrumPages`).
//
// The file is only read, never changed. Readers never throw for a bad file: the result's `error`
// says what went wrong in plain words.

import { writeMarkup, type Run, type VAlign } from './markup';
import { docxProblem, errName, isWordPackage, lockedDoc, parseXml, partName, partNamed, pdfSpans, readingPdf, shownPage, unzipDocx } from './ms-read';
import type { Span } from './ms-parse';
import { cfbStreams } from '../io/cfb';
import { passwordKind } from '../io/ooxml';
import { WORD_MAX_COLS } from '../table';
import { isAlnum, isLower, median, rx, search, match, strip, rstrip, lstrip, sub } from './py';
import { pushAll } from '../io/min-max';
import { twoD } from './spectrum-2d';
import { withOverlaidText, withoutGuides } from '../io/phonetic';

/** progress(done, total): false stops reading (the result then says it was stopped). */
export type Progress = ((done: number, total: number) => boolean | void) | null;

/** An object anchored in a Word paragraph: a ChemDraw drawing, a MestReNova spectrum, a picture… */
export interface DocObject {
  kind: 'chemdraw' | 'mnova' | 'other' | 'picture';
  prog: string;
  name: string;
  picture: Uint8Array | null;
  picture_name: string;
  group: number;
  width_in: number | null;
  /** ChemDraw: the drawing's CDX data. */
  cdx?: Uint8Array;
}

/** One paragraph of the SI. */
export interface Para {
  runs: Run[];
  /** PDF: the page (1, 2, …); Word: 0. */
  page: number;
  /** Word: the level of a paragraph styled as a heading (1–3). */
  heading: number;
  /** PDF: the main font size of its text (pt). */
  size: number;
  /** Word: from a table's cell. */
  table: boolean;
  /** PDF: where its first line is on the page (pt from the top), and where its last line ends. */
  top: number;
  bottom: number;
  objects: DocObject[];
  /** Word, in a table: [table number, row, column, columns spanned, "restart" / "continue" / ""]. */
  cell: [number, number, number, number, string] | null;
  /** PDF: its left and right ends (pt); whether it is a table's row (wide gaps). */
  left: number;
  right: number;
  columnar: boolean;
}

export const newPara = (runs: Run[], extra: Partial<Para> = {}): Para => ({
  runs, page: 0, heading: 0, size: 0, table: false, top: 0, bottom: 0, objects: [], cell: null, left: 0, right: 0, columnar: false, ...extra,
});

/** The plain text, spaces evened out. */
export const paraText = (p: Para): string => cleanSpace(matchingText(p.runs));
const SUPER_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/**
 * A raised charge of two or more, its sign last, with a radical's dots before or after the number or the sign. A range of
 * citations, 2–3, is none, also with a space after its dash; a plus makes none: 2+ and then citation 3.
 */
const CHARGE = /^[•·]{0,2}\s?[2-9]\s?[•·]{0,2}\s?(?:[+⁺][•·]{0,2}|[\-−–⁻][•·]{0,2}(?!\s*\d))/;
/**
 * What stands after a neutral group's lowered count, [C60]₂ 1439.9995: a number, punctuation, "found" or the adduct; not
 * a letter that goes on with the formula or adds to it, ]₂Na+.
 */
export const NEUTRAL_END = String.raw`(?:$|\s*(?:[,:;=)\d]|\.(?![A-Za-z0-9]))|\s+(?:$|[Ff]ound|[Rr]equires|m\/z|[\[(]\s?\d?M(?![a-z])|M(?![A-Za-z0-9])))`;
/**
 * What follows a lowered count of a group: a charge right after, with a radical's dots (not a hyphen that joins a name, (OMe)₂-phenyl),
 * or NEUTRAL_END.
 */
const COUNT_NEXT = /^\s?[•·]{0,2}\s?(?:[2-9]\s?[•·]{0,2}\s?)?[+⁺\-−–⁻][•·+⁺\-−⁻]{0,3}(?![A-Za-z0-9([{])|^(?:$|\s*(?:[,:;=)\d]|\.(?![A-Za-z0-9]))|\s+(?:$|[Ff]ound|[Rr]equires|m\/z|[\[(]\s?\d?M(?![a-z])|M(?![A-Za-z0-9])))/;
/** What before a "calcd" says that it is an elemental analysis's: after any other the HRMS reader takes its formula. */
const ANALYSIS = /(?:\banal\.?|\belemental analysis)[\s:,]{0,3}$/i;
/** An optical rotation up to the end of its value, "[α]D20 = −12.5" (not its temperature, "[α]54620"). */
const ROTATION_BEFORE = /\[\s?[αa]\s?\]\s?(?:[^()[\]\s][^()[\]]{0,40}|[^()[\]]{0,24}\([^()]{1,84}\)[^()[\]]{0,12})[=:+\-−–\s]\s?\d{1,4}(?:[.,]\d{0,3})?\s?°?$|\[\s?[αa]\s?\]\s?[=:]?\s?[+\-−–]\s?\d{1,4}(?:[.,]\d{0,3})?\s?°?$/;
/**
 * The runs' text for matching. A superscript run of up to three digits set right after a letter,
 * digit or bracket and right before a capital letter (inside a formula, "C¹³CH5O2") keeps its
 * look as superscript digits, one character for each digit, so the formula readers can tell a
 * mass number from a count ("C¹³CH5O2" from "C13CH5O2"). Only the neighboring runs' last and
 * first characters are looked at. A charge of two or more after a formula ("C10H16N2²⁺") keeps its
 * superscript number in the same way, so it isn't read as part of the last count. After "calcd", a subscript count after a closing
 * bracket ([C60]₂⁺, [C60]₂) stays a subscript, so the HRMS reader counts the group out and doesn't read it as the charge;
 * elsewhere it is a plain digit like any other. A nucleus after a space ("¹H NMR") and what people see
 * (paraMarkup) are as they were.
 */
function matchingText(runs: Run[]): string {
  // (`last`, the character before a run, kept by itself: taking it from a text still being put together copies the whole each time)
  let out = '', charge = 0, last = '';
  // (the text made here has one character for each of the runs', so places in it are places in theirs)
  const whole = runs.some((r) => r.valign === 'sub') ? runs.map((r) => r.text).join('') : '';
  const calcds = [...whole.matchAll(/\bcalc/gi)].map((m) => m.index).filter((at) => !ANALYSIS.test(whole.slice(Math.max(0, at - 24), at)));
  // (only the ion's own, soon after "calcd" and before the mass found or the next data: the groups of a ¹H NMR after it have plain digits)
  let near = 0;
  const inIon = (at: number): boolean => { while (near < calcds.length && calcds[near] < at) near++; const from = calcds[near - 1]; return from !== undefined && at - from <= 160 && !/found|obs|meas|NMR|;/i.test(whole.slice(from, at)); };
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], t = r.text;
    // (and one raised after an adduct's sign, M+⁷Li)
    const mass = r.valign === 'super' && t.length <= 3 && /^\d+$/.test(t) && i > 0 && i + 1 < runs.length
      && (/[A-Za-z0-9)\]]$/.test(runs[i - 1].text) || (runs[i - 1].valign !== 'super' && /(?:^|[^A-Za-z])M[+\-−–]$/.test(out.slice(-3)))) && /^[A-Z]/.test(runs[i + 1].text);
    // (what is raised from here on, in however many runs: the sign, a radical's dot or a space may be bold, in a run of its own)
    if (r.valign === 'super' && i > 0 && runs[i - 1].valign !== 'super' && /[A-Za-z0-9)\]]$/.test(runs[i - 1].text)) {
      let raised = '';
      for (let k = i; k < runs.length && runs[k].valign === 'super' && raised.length < 40; k++) raised += runs[k].text;
      charge = CHARGE.exec(raised)?.[0].length ?? 0;
    } else if (r.valign !== 'super') charge = 0;
    let count = r.valign === 'sub' && /^\d{1,2}$/.test(t) && /[\])}]/.test(last) && inIon(out.length);
    if (count) {
      let next = '';
      for (let k = i + 1; k < runs.length && next.length < 12; k++) next += runs[k].text;
      count = COUNT_NEXT.test(next);
    }
    // (a reference's number after an optical rotation, −12.5¹⁴, is none of its digits)
    const cite = r.valign === 'super' && /^[([,.;:\s]{0,2}\d[^A-Za-z°+−⁻]{0,20}(?:[a-f][^A-Za-z°+−⁻]{0,8}){0,4}$/.test(t) && !/[–-]\s?$/.test(t) && /[\d°.]/.test(last) && ROTATION_BEFORE.test(out.slice(-160)) && !/[×x·∙⋅•*]\s?10$/.test(out.slice(-4));
    out += (cite ? t.replace(/[^\da-f\s–-]/g, ',').replace(/[a-f]/g, (l) => 'ᵃᵇᶜᵈᵉᶠ'['abcdef'.indexOf(l)]) : t).replace(/\d/g, (d, at: number) => (count ? '₀₁₂₃₄₅₆₇₈₉'[Number(d)] : mass || cite || at < charge ? SUPER_DIGITS[Number(d)] : d));
    charge = Math.max(0, charge - t.length);
    last = t.at(-1) ?? last;
  }
  return out;
}
/** The text in the program's stored form (bold, subscripts… kept). */
export const paraMarkup = (p: Para): string => runsMarkup(p.runs);
export const runsMarkup = (runs: Run[]): string => writeMarkup([{ runs: mergeRuns(runs) }]).trim();

/** How much of its letters and digits are bold (0–1). */
export function boldShare(p: Para): number {
  let total = 0, bold = 0;
  for (const r of p.runs) {
    const n = [...r.text].filter(isAlnum).length;
    total += n;
    if (r.bold) bold += n;
  }
  return total ? bold / total : 0;
}

export interface ReadResult {
  file_name: string;
  kind: string;
  paras: Para[];
  pages: number;
  spectrum_pages: number[];
  notes: string[];
  error: string;
  stopped: boolean;
  /** The file's bytes (for cutting pictures out of a PDF later). */
  data?: Uint8Array;
}

const newResult = (name: string, kind: string): ReadResult => ({ file_name: name, kind, paras: [], pages: 0, spectrum_pages: [], notes: [], error: '', stopped: false });

export function cleanSpace(text: string): string {
  return strip(sub(rx('\\s+'), ' ', text.replaceAll(' ', ' ').replaceAll(' ', ' ').replaceAll(' ', ' ')));
}

export const R = (text: string, bold = false, italic = false, valign: VAlign = 'normal', underline = false): Run =>
  ({ text, bold, italic, valign, ...(underline ? { underline } : {}) });
const va = (r: Run): VAlign => r.valign ?? 'normal';
const same = (a: Run, b: Run): boolean => !a.ref && !b.ref && !!a.bold === !!b.bold && !!a.italic === !!b.italic && va(a) === va(b) && !!a.underline === !!b.underline;
const withText = (r: Run, text: string): Run => R(text, !!r.bold, !!r.italic, va(r), !!r.underline);

/** Neighbouring runs with the same format joined, spaces evened out, ends trimmed. */
export function mergeRuns(runs: Run[]): Run[] {
  let out: Run[] = [];
  for (const r of runs) {
    const text = r.text.replace(/[ \t   ]+/g, ' ');
    if (!text) continue;
    if (out.length && same(out[out.length - 1], r)) out[out.length - 1] = withText(r, out[out.length - 1].text + text);
    else out.push(withText(r, text));
  }
  // no doubled spaces where two runs meet, no spaces at the ends
  for (let i = 1; i < out.length; i++) {
    if (out[i - 1].text.endsWith(' ') && out[i].text.startsWith(' ')) out[i] = withText(out[i], out[i].text.slice(1));
  }
  // A subscript never follows a space ("CDCl _{3}" from a PDF's estimated widths).
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1];
    if (va(out[i]) === 'sub' && prev.text.endsWith(' ') && isAlnum(rstrip(prev.text).slice(-1))) out[i - 1] = withText(prev, rstrip(prev.text));
  }
  out = out.filter((r) => r.text);
  if (out.length) {
    out[0] = withText(out[0], lstrip(out[0].text));
    const k = out.length - 1;
    out[k] = withText(out[k], rstrip(out[k].text));
  }
  return out.filter((r) => r.text);
}

const suffixOf = (name: string): string => { const m = /\.[^./\\]*$/.exec(name); return m ? m[0].toLowerCase() : ''; };

/** Read a .docx or .pdf SI (by its extension; a .doc by what it holds, as readFile does). */
export async function readSiFile(name: string, bytes: Uint8Array, progress: Progress = null): Promise<ReadResult> {
  const suffix = suffixOf(name);
  if (suffix === '.docx' || (suffix === '.doc' && isWordPackage(bytes))) return readSiDocxSteps(name, bytes, progress);
  if (suffix === '.pdf') return readSiPdf(name, bytes, progress);
  const res = newResult(name, suffix.replace(/^\./, ''));
  res.error = (suffix === '.doc' || suffix === '.dot') && passwordKind(bytes) ? lockedDoc(name) : `“${name}” is not a Word (.docx) or PDF file. Older Word files (.doc) can be saved as .docx from Word (File ▸ Save As).`;
  return res;
}

// ---------------------------------------------------------------------- Word (.docx)

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const O_NS = 'urn:schemas-microsoft-com:office:office';
const V_NS = 'urn:schemas-microsoft-com:vml';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

/** Characters of the Symbol font (Word's "Insert ▸ Symbol"), by their code's low byte. */
const SYMBOL: Record<number, string> = {
  0x61: 'α', 0x62: 'β', 0x63: 'χ', 0x64: 'δ', 0x44: 'Δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x47: 'Γ', 0x68: 'η', 0x6b: 'κ', 0x6c: 'λ', 0x6d: 'μ', 0x6e: 'ν',
  0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x53: 'Σ', 0x74: 'τ', 0x77: 'ω', 0x57: 'Ω', 0x78: 'ξ', 0x79: 'ψ', 0x7a: 'ζ', 0xa2: '′', 0xb2: '″', 0xa3: '≤',
  0xb3: '≥', 0xb0: '°', 0xb1: '±', 0xb4: '×', 0xae: '→', 0xac: '←', 0xab: '↔', 0xb7: '•', 0x2d: '−', 0xbb: '≈',
};

const is = (el: Element, ns: string, local: string): boolean => el.namespaceURI === ns && el.localName === local;
const kids = (el: Element): Element[] => Array.from(el.children);
const find = (el: Element | null, ns: string, local: string): Element | null => (el ? kids(el).find((c) => is(c, ns, local)) ?? null : null);
/** Every descendant with this name, in document order (ElementTree's iter, the element itself included). */
const iterOf = (el: Element, ns: string, local: string): Element[] => [...(is(el, ns, local) ? [el] : []), ...Array.from(el.getElementsByTagNameNS(ns, local))];
const wAttr = (el: Element, local: string): string | null => el.getAttributeNS(W, local);
const on = (el: Element | null): boolean => !!el && [null, '1', 'true', 'on'].includes(wAttr(el, 'val'));

/** Bold, italic, underline and raised or lowered, as a style or a run sets them (unset: not said). */
interface Look { bold?: boolean; italic?: boolean; underline?: boolean; valign?: VAlign }

/** The styles of word/styles.xml: each one's heading level (0 for none) and look, its basedOn chain followed. */
interface Styles { level: Map<string, number>; look: Map<string, Look>; defaultPara: string }

/** What a w:rPr sets (17.3.2.28): b, i, u, vertAlign, and w:position as raised or lowered. */
function lookOf(rpr: Element | null): Look {
  const out: Look = {};
  if (!rpr) return out;
  const b = find(rpr, W, 'b'), i = find(rpr, W, 'i'), u = find(rpr, W, 'u');
  if (b) out.bold = on(b);
  if (i) out.italic = on(i);
  if (u) out.underline = (wAttr(u, 'val') ?? 'single') !== 'none';
  const v = find(rpr, W, 'vertAlign'), pos = find(rpr, W, 'position');
  if (v) out.valign = ({ superscript: 'super', subscript: 'sub' } as Record<string, VAlign>)[wAttr(v, 'val') ?? ''] ?? 'normal';
  // (w:position in half-points: raised or lowered text from 2 pt, not a nudge of the baseline)
  else if (pos) { const n = Number(wAttr(pos, 'val') ?? 0); out.valign = n >= 4 ? 'super' : n <= -4 ? 'sub' : 'normal'; }
  return out;
}

const over = (a: Look, b: Look): Look => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
};

/** The styles of word/styles.xml: heading levels, and each style's look over those it is based on. */
function styleInfo(z: Record<string, Uint8Array>): Styles {
  const out: Styles = { level: new Map(), look: new Map(), defaultPara: '' };
  let root: Element;
  try {
    if (!z['word/styles.xml']) return out;
    root = parseXml(new TextDecoder().decode(z['word/styles.xml'])).documentElement;
  } catch { return out; }
  const own = new Map<string, { look: Look; base: string }>();
  for (const st of iterOf(root, W, 'style')) {
    const sid = wAttr(st, 'styleId') ?? '';
    const nameEl = find(st, W, 'name');
    const name = ((nameEl ? wAttr(nameEl, 'val') : sid) || '').toLowerCase();
    let level = 0;
    const m = /^heading\s*(\d)/.exec(name);
    if (m) level = Number(m[1]);
    else if (name === 'title') level = 1;
    out.level.set(sid, level);
    const based = find(st, W, 'basedOn');
    // (a link's underline, from Word's Hyperlink styles, is the link's look, not the text's: review F2-R13)
    const look = lookOf(find(st, W, 'rPr'));
    if (name === 'hyperlink' || name === 'followedhyperlink') delete look.underline;
    own.set(sid, { look, base: based ? wAttr(based, 'val') ?? '' : '' });
    if (wAttr(st, 'type') === 'paragraph' && ['1', 'true', 'on'].includes(wAttr(st, 'default') ?? '')) out.defaultPara = sid;
  }
  // Each style's look over the look of the style it is based on, and so on down the chain. The chain is
  // followed in a loop, not by a call for each link: a file can base thousands of styles each on the
  // next, which would run out of stack. It stops at a style already worked out, a missing one or one
  // seen before in the chain (a loop), and the looks are then laid over each other from its far end.
  const resolve = (id: string): void => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let under: Look = {};
    // bounded: each turn adds a new style to `seen`, so at most as many turns as there are styles
    // (a style's own id may be '': read like any other, as before; an empty basedOn is no base)
    for (let at: string | null = id; at !== null;) {
      const hit = out.look.get(at);
      if (hit) { under = hit; break; }
      const s = own.get(at);
      if (!s || seen.has(at)) break;
      seen.add(at);
      chain.push(at);
      at = s.base || null;
    }
    for (let k = chain.length - 1; k >= 0; k--) {
      under = over(under, own.get(chain[k])!.look);
      out.look.set(chain[k], under);
    }
  };
  for (const id of own.keys()) resolve(id);
  return out;
}

/** A run's look: its paragraph style's, its character style's, then its own. */
function runFormat(rpr: Element | null, para: Look, styles: Styles): [boolean, boolean, VAlign, boolean] {
  const rs = rpr ? find(rpr, W, 'rStyle') : null;
  const l = over(over(para, rs ? styles.look.get(wAttr(rs, 'val') ?? '') ?? {} : {}), lookOf(rpr));
  return [!!l.bold, !!l.italic, l.valign ?? 'normal', !!l.underline];
}

/** A file of the .docx named by a relationship's target (relative to word/). */
function member(z: Record<string, Uint8Array>, name: string): Uint8Array | null {
  if (!name || name.includes('://')) return null;
  // ("/word/media/image1.png" from the top, and "./media/image1.png" and "../word/media/image1.png" from word/; one from
  // the top that starts with no "/", "word/media/image1.png", too)
  const n = name.replace(/\\/g, '/').replace(/^\.?\/+/, ''), at = (part: string): Uint8Array | null => partNamed(z, part);
  return at(partName(name)) ?? at(partName(n.startsWith('word/') ? `/${n}` : n));
}

/** A VML shape's width on the page in inches ("width:123.4pt" in its style). */
function vmlWidth(shape: Element | null): number | null {
  if (!shape) return null;
  const m = /(?:^|;)\s*width\s*:\s*([\d.]+)\s*(pt|in|cm|mm|px)?/.exec(shape.getAttribute('style') ?? '');
  if (!m) return null;
  const value = parseFloat(m[1]);
  if (!Number.isFinite(value)) return null;
  return value / ({ pt: 72, in: 1, cm: 2.54, mm: 25.4, px: 96 } as Record<string, number>)[m[2] ?? 'pt'];
}

/** What Track Changes keeps of content deleted, or moved from here. */
const removed = (e: Element): boolean => is(e, W, 'del') || is(e, W, 'moveFrom');

class DocxReader {
  groups = 0;
  constructor(readonly z: Record<string, Uint8Array>, readonly rels: Map<string, string>) {}

  /** The embedded objects in a paragraph (SPEC §13u.7), then the paragraph's own pictures. */
  objects(p: Element): DocObject[] {
    const out: DocObject[] = [];
    for (const obj of Array.from(p.getElementsByTagNameNS(W, 'object'))) {
      // (deleted, or moved elsewhere, with Track Changes on: not in the document any more; or the
      // second copy, for older programs, of one in a text box)
      let gone = false;
      for (let a = obj.parentElement; a && a !== p && !gone; a = a.parentElement) {
        gone = removed(a) || (is(a, MC_NS, 'Fallback') && kids(a.parentElement!).some((x) => is(x, MC_NS, 'Choice') && x.getElementsByTagNameNS(W, 'object').length > 0));
      }
      if (gone) continue;
      // One object can be a group of several (a spectrum with its structure…): each
      // OLEObject names its shape, which holds its picture.
      this.groups++;
      const shapes = new Map<string | null, Element>();
      for (const s of Array.from(obj.getElementsByTagNameNS(V_NS, 'shape'))) shapes.set(s.getAttribute('id'), s);
      for (const ole of Array.from(obj.getElementsByTagNameNS(O_NS, 'OLEObject'))) {
        const entry = this.one(ole, shapes, obj);
        entry.group = this.groups;
        out.push(entry);
      }
    }
    pushAll(out, this.pictures(p));
    return out;
  }

  private pictures(p: Element): DocObject[] {
    const out: DocObject[] = [];
    const add = (rid: string | null, width: number | null): void => {
      const name = this.rels.get(rid ?? '') ?? '';
      const data = member(this.z, name);
      if (data && data.length) {
        this.groups++;
        out.push({ kind: 'picture', prog: '', name: '', picture: data, picture_name: name, group: this.groups, width_in: width });
      }
    };
    // (without calling itself: a hostile file nests thousands of content controls round a run)
    const stack = kids(p).reverse();
    while (stack.length) {
      const child = stack.pop()!;
      {
        // (the second copy, for older programs, of a picture the first has; of one it hasn't, the only one)
        if (is(child, MC_NS, 'Fallback') && kids(child.parentElement!).some((x) => is(x, MC_NS, 'Choice') && (x.getElementsByTagNameNS(A_NS, 'blip').length || x.getElementsByTagNameNS(V_NS, 'imagedata').length))) continue;
        if (is(child, W, 'object') || removed(child)) continue;
        if (is(child, W, 'drawing')) {
          const extent = child.getElementsByTagNameNS(WP_NS, 'extent')[0];
          const cx = extent ? Number(extent.getAttribute('cx')) : NaN;
          const width = extent && extent.getAttribute('cx') !== null && Number.isInteger(cx) ? cx / 914400 : null;
          for (const blip of Array.from(child.getElementsByTagNameNS(A_NS, 'blip'))) add(blip.getAttributeNS(R_NS, 'embed'), width);
        } else if (is(child, W, 'pict')) {
          const shape = child.getElementsByTagNameNS(V_NS, 'shape')[0] ?? null;
          for (const img of Array.from(child.getElementsByTagNameNS(V_NS, 'imagedata'))) add(img.getAttributeNS(R_NS, 'id'), vmlWidth(shape));
        } else for (let c = child.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
      }
    }
    return out;
  }

  private one(ole: Element, shapes: Map<string | null, Element>, obj: Element): DocObject {
    const prog = ole.getAttribute('ProgID') ?? '';
    const target = this.rels.get(ole.getAttributeNS(R_NS, 'id') ?? '') ?? '';
    const shape = shapes.get(ole.getAttribute('ShapeID') ?? '') ?? null;
    const img = (shape ?? obj).getElementsByTagNameNS(V_NS, 'imagedata')[0] ?? null;
    const pictureName = img ? this.rels.get(img.getAttributeNS(R_NS, 'id') ?? '') ?? '' : '';
    const entry: DocObject = {
      kind: 'other', prog, name: target, picture: member(this.z, pictureName), picture_name: pictureName, group: 0,
      width_in: vmlWidth(shape ?? obj.getElementsByTagNameNS(V_NS, 'shape')[0] ?? null),
    };
    if (prog.toLowerCase().startsWith('chemdraw')) {
      const data = member(this.z, target);
      let cdx: Uint8Array | undefined;
      try { cdx = data ? cfbStreams(data).get('CONTENTS') : undefined; } catch { cdx = undefined; }
      if (cdx) { entry.kind = 'chemdraw'; entry.cdx = cdx; }
    } else if (prog.toLowerCase().includes('mestrenova')) entry.kind = 'mnova';
    return entry;
  }
}

const SKIP = new Set(['del', 'moveFrom', 'pPr', 'rPr', 'fldChar', 'instrText', 'txbxContent', 'drawing', 'pict', 'object', 'footnoteReference', 'endnoteReference']);

/** A w:p as one or more [runs, heading level]: split at its line and page breaks. */
function docxParagraph(p: Element, styles: Styles): [Run[], number][] {
  const ppr = find(p, W, 'pPr');
  let level = 0;
  const ps = ppr ? find(ppr, W, 'pStyle') : null;
  const pid = ps ? wAttr(ps, 'val') ?? '' : styles.defaultPara;
  const para = styles.look.get(pid) ?? {};
  if (ppr) {
    if (ps) level = styles.level.get(pid) ?? 0;
    const ol = find(ppr, W, 'outlineLvl');
    if (ol && !level) {
      // (levels 0 to 8 are Heading 1 to 9; 9, Word's Body Text, or none is no heading)
      const v = wAttr(ol, 'val') || '9';
      const n = /^\s*[-+]?\d+\s*$/.test(v) ? parseInt(v, 10) : NaN;
      if (n >= 0 && n <= 8) level = Math.min(3, n + 1);
    }
  }
  const pieces: Run[][] = [[]];
  const run = (r: Element): void => {
    const [bold, italic, valign, underline] = runFormat(find(r, W, 'rPr'), para, styles);
    for (const child of kids(r)) {
      if (child.namespaceURI !== W) continue;
      let text: string;
      switch (child.localName) {
        case 't': text = child.textContent ?? ''; break;
        case 'tab': text = ' '; break;
        case 'br': case 'cr': pieces.push([]); continue;
        case 'noBreakHyphen': text = '-'; break;
        case 'sym': {
          const code = wAttr(child, 'char') || '0';
          if (!/^\s*[0-9a-fA-F]+\s*$/.test(code)) continue;
          text = SYMBOL[parseInt(code, 16) & 0xff] ?? '';
          break;
        }
        default: continue;
      }
      if (text) pieces[pieces.length - 1].push(R(text, bold, italic, valign, underline));
    }
  };
  // (without calling itself: a hostile file nests thousands of content controls round a run)
  const stack = kids(p).reverse();
  while (stack.length) {
    const child = stack.pop()!;
    if (child.namespaceURI === W && SKIP.has(child.localName)) continue;
    if (is(child, W, 'r')) run(child);
    else for (let c = child.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
  }
  return pieces.map((runs) => mergeRuns(runs)).filter((runs) => runs.length).map((runs) => [runs, level]);
}

/** `el`'s children with `local`, also inside content controls (not in nested tables). */
function own(el: Element, local: string): Element[] {
  const out: Element[] = [];
  // (without calling itself: a hostile file nests thousands of content controls)
  const stack = kids(el).reverse();
  while (stack.length) {
    const child = stack.pop()!;
    if (is(child, W, local)) out.push(child);
    else if (is(child, W, 'sdt') || is(child, W, 'sdtContent') || is(child, W, 'customXml')) for (let c = child.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
  }
  return out;
}

/** A .docx opened: the result so far (with its `error` when it can't be read), the parts of its body, and what reads one of them. */
function openDocx(name: string, bytes: Uint8Array): { res: ReadResult; parts: Element[]; take: (child: Element) => void } {
  const res = newResult(name, 'docx');
  const none = { res, parts: [], take: (): void => {} };
  let z: Record<string, Uint8Array>;
  let doc: Document;
  try {
    z = unzipDocx(bytes);
    if (!z['word/document.xml']) { const e = new Error('word/document.xml'); e.name = 'KeyError'; throw e; }
    doc = parseXml(new TextDecoder().decode(z['word/document.xml']));
    withoutGuides(doc);
    withOverlaidText(doc);
  } catch (e) {
    res.error = docxProblem(name, e, 'It may be damaged, or still open and locked: save it again from Word.');
    return none;
  }
  const styles = styleInfo(z);
  const body = find(doc.documentElement, W, 'body');
  if (!body) { res.error = `“${name}” has no text.`; return none; }
  const rels = new Map<string, string>();
  try {
    const relXml = z['word/_rels/document.xml.rels'];
    if (relXml) for (const r of kids(parseXml(new TextDecoder().decode(relXml)).documentElement)) rels.set(r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '');
  } catch { /* no relationships */ }
  const reader = new DocxReader(z, rels);
  let tables = 0;
  // (without calling itself: a hostile file nests thousands of content controls or tables; what is
  // inside a thing is put on the stack last first, so it is read in document order before what follows)
  const take = (first: Element): void => {
    const stack: [Element, Para['cell']][] = [[first, null]];
    const within = (els: [Element, Para['cell']][]) => { for (let i = els.length - 1; i >= 0; i--) stack.push(els[i]); };
    while (stack.length) {
      const [child, cell] = stack.pop()!;
      if (is(child, W, 'p')) {
        const objects = reader.objects(child);
        let pieces = docxParagraph(child, styles);
        if (!pieces.length && (objects.length || cell)) pieces = [[[], 0]];   // (only a drawing; or an empty table cell)
        pieces.forEach(([runs, level], i) => {
          res.paras.push(newPara(runs, { heading: level, table: !!cell, objects: i === 0 ? objects : [], cell }));
        });
      } else if (is(child, W, 'tbl')) {
        const inside: [Element, Para['cell']][] = [];
        if (cell) {          // (a table in a table: its cells' text only; a table in one of them is read once, through its cell)
          for (const tr of own(child, 'tr')) for (const tc of own(tr, 'tc')) for (const k of kids(tc)) inside.push([k, cell]);
          within(inside);
          continue;
        }
        tables++;
        let r = 0;
        for (const tr of own(child, 'tr')) {
          let col = 0;
          for (const tc of own(tr, 'tc')) {
            // (held to the columns a Word table can have, over the whole row: a damaged span would make rows of billions of cells)
            let span = 1, merge = '';
            const tcpr = find(tc, W, 'tcPr');
            if (tcpr) {
              const gs = find(tcpr, W, 'gridSpan');
              const v = gs ? wAttr(gs, 'val') || '1' : '1';
              span = /^\s*[-+]?\d+\s*$/.test(v) ? Math.max(1, Math.min(WORD_MAX_COLS - col, parseInt(v, 10))) : 1;
              const vm = find(tcpr, W, 'vMerge');
              if (vm) merge = wAttr(vm, 'val') === 'restart' ? 'restart' : 'continue';
            }
            const at: Para['cell'] = [tables, r, col, span, merge];
            for (const k of kids(tc)) inside.push([k, at]);
            col += span;
          }
          r++;
        }
        within(inside);
      } else if (['sdt', 'sdtContent', 'customXml', 'ins', 'smartTag'].some((t) => is(child, W, t))) within(kids(child).map((k): [Element, Para['cell']] => [k, cell]));
    }
  };
  return { res, parts: kids(body), take: (child) => take(child) };
}

export function readSiDocx(name: string, bytes: Uint8Array, progress: Progress = null): ReadResult {
  const { res, parts, take } = openDocx(name, bytes);
  if (res.error) return res;
  for (const child of parts) take(child);
  progress?.(1, 1);
  if (!res.paras.length) res.error = `No text was found in “${name}”.`;
  return res;
}

/**
 * readSiDocx in pieces, for a window that must stay alive: after every 40 ms of reading the
 * progress is told (false stops the reading) and the window gets its turn.
 */
export async function readSiDocxSteps(name: string, bytes: Uint8Array, progress: Progress = null): Promise<ReadResult> {
  const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  if (progress && progress(0, 1) === false) { const r = newResult(name, 'docx'); r.stopped = true; return r; }
  await turn();        // (what the caller shows first is drawn before the file is unpacked)
  const { res, parts, take } = openDocx(name, bytes);
  if (res.error) return res;
  let last = Date.now();
  for (let k = 0; k < parts.length; k++) {
    take(parts[k]);
    if (Date.now() - last < 40) continue;
    if (progress && progress(k + 1, parts.length) === false) {
      res.stopped = true;
      res.notes.push('Reading was stopped before the end of the file.');
      break;
    }
    await turn();
    last = Date.now();
  }
  if (!res.stopped) progress?.(parts.length || 1, parts.length || 1);
  if (!res.paras.length && !res.stopped) res.error = `No text was found in “${name}”.`;
  return res;
}

// ---------------------------------------------------------------------- PDF

export interface Line { spans: Span[]; base: number; size: number }

const lx0 = (L: Line): number => Math.min(...L.spans.map((s) => s.x0));
const lx1 = (L: Line): number => Math.max(...L.spans.map((s) => s.x1));

function lineRuns(L: Line): Run[] {
  const out: Run[] = [];
  let prev: Span | null = null;
  for (const s of [...L.spans].sort((a, b) => a.x0 - b.x0)) {
    let valign: VAlign = 'normal';
    if (s.size < 0.85 * L.size) {
      const shift = (s.y1 - 0.2 * s.size) - L.base;      // its baseline vs the line's
      if (shift < -0.08 * L.size) valign = 'super';
      else if (shift > 0.05 * L.size) valign = 'sub';
    }
    let text = s.text.replaceAll('­', '');
    if (valign !== 'normal') text = strip(text);
    if (prev) {
      const gap = s.x0 - prev.x1;
      const joined = prev.text.endsWith(' ') || text.startsWith(' ');
      // (Widths are estimates: next to a sub- or superscript only a clear gap is a space.)
      const scripts = valign !== 'normal' || (out.length > 0 && va(out[out.length - 1]) !== 'normal');
      const need = scripts ? 0.45 * L.size : 0.15 * Math.min(L.size, Math.max(s.size, 1.0));
      if (!joined && gap > need) out.push(R(' '));
    }
    out.push(R(text, !!s.bold, !!s.italic, valign));
    prev = s;
  }
  return out;
}

export const linePlain = (L: Line): string => cleanSpace(lineRuns(L).map((r) => r.text).join(''));
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** The most common key (the first seen on a tie, as Counter.most_common). */
function mostCommon<K>(counts: Map<K, number>): K | undefined {
  let best: K | undefined, n = -Infinity;
  for (const [k, v] of counts) if (v > n) { best = k; n = v; }
  return best;
}


// (shownPage is shared by the manuscript, SI and HRMS report PDF readers)
export { shownPage } from './ms-read';
/** Text pieces into lines: pieces whose baselines are within about half a line of each other make one line. */
export function toLines(spans: Span[]): Line[] {
  const lines: Line[] = [];
  const sorted = [...spans].sort((a, b) => (a.y1 - 0.2 * a.size) - (b.y1 - 0.2 * b.size) || a.x0 - b.x0);
  for (const s of sorted) {
    const base = s.y1 - 0.2 * s.size;
    let line: Line | null = null;
    for (const cand of lines.slice(-4).reverse()) {
      if (Math.abs(base - cand.base) < 0.55 * Math.max(cand.size, s.size)) { line = cand; break; }
    }
    if (!line) { lines.push({ spans: [s], base, size: s.size }); continue; }
    line.spans.push(s);
    if (s.size > 1.15 * line.size) { line.base = base; line.size = s.size; }  // a superscript started the line
  }
  for (const line of lines) {   // the main size: the size most of its characters have
    const sizes = new Map<number, number>();
    for (const s of line.spans) sizes.set(r1(s.size), (sizes.get(r1(s.size)) ?? 0) + strip(s.text).length);
    const main = mostCommon(sizes) ?? line.size;
    const mains = line.spans.filter((s) => Math.abs(s.size - main) < 0.3);
    if (mains.length) {
      line.size = main;
      line.base = median(mains.map((s) => s.y1 - 0.2 * s.size));
    }
  }
  lines.sort((a, b) => a.base - b.base);
  return lines;
}

export const PAGE_NUMBER = rx('^(?:page\\s*)?S?\\s?-?\\d{1,4}(?:\\s*(?:of|/)\\s*\\d+)?$', 'i');
export const TOP_BAND = 0.12;     // running heads are in the top 12% of a page (bottom: 8%)
const NUMBERISH = /^[-−–+]?\d+(?:[.,]\d+)?$/;
export const stripDigits = (text: string): string => text.toLowerCase().replace(/\d+/g, '#');

/** The numbers of a line that is nothing else (an axis's tick labels, perhaps with the axis's name beside them: "f1 (ppm)", "δ"), in order; none for any other line. */
export function numberLine(text: string): number[] {
  const words = text.split(/\s+/).filter((w) => w && !/^(?:[([]?(?:ppm|min)[)\]]?|f[12]|δ|\/)$/i.test(w));
  return words.length && words.every((w) => NUMBERISH.test(w)) ? words.map((w) => Number(w.replace(/[−–]/g, '-').replace(',', '.'))) : [];
}

/** Whether a line is a spectrum's axis: four numbers or more, evenly spaced (a tick label or two can be missing); but not 1 2 3 4, which heads a table's columns. */
export function isAxis(text: string): boolean {
  const n = numberLine(text);
  if (n.length < 4 || (n[0] > 0 && n[1] - n[0] === 1)) return false;
  const steps = n.slice(1).map((x, i) => x - n[i]);
  const step = steps.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  return step !== 0 && steps.every((s) => { const k = s / step; return k > 0.9 && k < 4.1 && Math.abs(k - Math.round(k)) < 0.1; });
}

const TABLE_CAPTION = rx('^(?:(?:Supplementary|Supporting)\\s+)?Table\\s+S?\\d', 'i');
// a compound's data as text: a peak list after δ, in "7.26 (d, J = …" or with commas ("198.1, 137.1, 133.1"), a mass
// found and calculated, an elemental analysis, an IR list, a melting point, a rotation
const DATA_TEXT = rx('δ\\s?[HCFPN]?\\s?:?\\s?[-−–]?\\d+\\.\\d|\\bJ\\s?=\\s?\\d|\\(\\s?(?:br\\s)?(?:s|d|t|q|m|dd|dt|td|ddd)\\s?,[^()]{0,40}\\d\\s?[HFPBC]\\b'
  + '|\\d\\.\\d{1,2},\\s[-−–]?\\d{1,3}\\.\\d{1,2},\\s[-−–]?\\d{1,3}\\.\\d|\\bcalc(?:ulate)?d\\b|\\bfound:?,?\\s(?:m/z\\s)?\\d'
  + '|\\bIR\\s?\\([^()]{1,40}\\)\\D{0,12}\\d{3,4}\\b|\\bmp:?\\s[<>≥≤]?\\s?\\d|\\[α\\]', 'i');
// a chromatogram's page, which can have a long table of its peaks
const CHROMATOGRAM = rx('\\bHPLC\\b|\\bSFC\\b|\\bGC\\b|chromatogram|retention\\s+time|\\bpeak\\s+(?:area|table)|\\barea\\s*%', 'i');

/** A table's page: its caption (but that of the peak table under a chromatogram `drawn` on the page), or rows of numbers in the same number of columns (which a spectrum, with an `axis` or drawn on the page, or a chromatogram, can have as its list of peaks). */
function isTablePage(lines: Line[], axis: boolean, drawn: boolean): boolean {
  const chromatogram = lines.some((L) => search(CHROMATOGRAM, linePlain(L)));
  if (!(drawn && chromatogram) && lines.some((L) => match(TABLE_CAPTION, linePlain(L)))) return true;
  if (axis || drawn || chromatogram) return false;
  const rows = new Map<number, number>();
  for (const L of lines) {
    const words = linePlain(L).split(/\s+/).filter(Boolean);
    if (words.filter((w) => NUMBERISH.test(strip(w, '()[],;'))).length < 3 || !columnar(L)) continue;
    rows.set(words.length, (rows.get(words.length) ?? 0) + 1);
  }
  return Math.max(0, ...rows.values()) >= 8;
}

/**
 * Mostly numbers (an axis and peak labels), with a ppm axis or an NMR header; or hardly any text besides a spectrum's header. A table of shifts, and a few lines of a compound's data, are text.
 * `all`: the page's lines before running heads and feet were taken off, for its axis (which is at the foot of a full-page spectrum); `drawn`: whether it has a picture or curve of a spectrum's size.
 */
export function isSpectrumPage(lines: Line[], { all = lines, drawn = false }: { all?: Line[]; drawn?: boolean } = {}): boolean {
  const words = lines.flatMap((L) => linePlain(L).split(/\s+/).filter(Boolean));
  if (!words.length) return false;
  const numbers = words.filter((w) => NUMBERISH.test(strip(w, '()[],;'))).length;
  const text = lines.map(linePlain).join(' ');
  const axis = all.some((L) => isAxis(linePlain(L)));
  if (isTablePage(lines, axis, drawn) || (!axis && !drawn && search(DATA_TEXT, text))) return false;
  // (a page with lines of body text is text, whatever it mentions)
  const bodyLines = lines.filter((L) => linePlain(L).length > 90).length;
  const header = search(rx('\\bNMR\\b|\\bHPLC\\b|\\bSFC\\b|chromatogram|\\bIR\\s+spectr|\\bCOSY\\b|\\bHSQC\\b|\\bHMBC\\b|\\bNOESY\\b|\\bHOESY\\b', 'i'), text)
    // (the other 2-D experiments, gHSQC, DOSY, HETCOR…, by the list the titles are read with; "inadequate" in a sentence is none)
    ?? (twoD(text.replace(/\binadequate\b/g, ' ')) || null);
  if (numbers >= 0.5 * words.length && words.length >= 12 && bodyLines <= 1 && (header || search(rx('\\bppm\\b|\\bf1\\b'), text)
    // (its axis can be taken off as a running foot, the same on each full-page spectrum)
    || (axis && all.some((L) => search(rx('\\bppm\\b|\\bf1\\b'), linePlain(L)))))) return true;
  return lines.length <= 8 && !!header && bodyLines === 0;
}

/**
 * Whether a PDF page draws something of a spectrum's size: a curve of many points (a structure's lines have a few
 * dozen), or a picture on a quarter of the page or more.
 */
function drawsSpectrum(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, view: number[]): boolean {
  const CURVE = 1000;      // (numbers in one path: about 300 points)
  const page = Math.abs((view[2] - view[0]) * (view[3] - view[1])) || 1;
  // (the area scale of the page's units, through the transforms around each picture, which fills a unit square)
  let scale = 1;
  const saved: number[] = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i], args = list.argsArray[i] as ArrayLike<number> & unknown[];
    if (op === OPS.save) saved.push(scale);
    else if (op === OPS.restore) scale = saved.pop() ?? 1;
    else if (op === OPS.transform) scale *= Math.abs(args[0] * args[3] - args[1] * args[2]);
    else if (op === OPS.paintFormXObjectBegin) {
      saved.push(scale);
      const m = args[0] as unknown as ArrayLike<number> | null;
      if (m) scale *= Math.abs(m[0] * m[3] - m[1] * m[2]);
    } else if (op === OPS.paintFormXObjectEnd) scale = saved.pop() ?? 1;
    else if (op === OPS.constructPath) { if (((args[1] as unknown as ArrayLike<ArrayLike<number>>)?.[0]?.length ?? 0) >= CURVE) return true; }
    else if ((op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintImageMaskXObject) && scale >= page / 4) return true;
  }
  return false;
}

export async function readSiPdf(name: string, bytes: Uint8Array, progress: Progress = null): Promise<ReadResult> {
  const res = newResult(name, 'pdf');
  res.data = bytes;
  const { pdfjs, task } = await readingPdf(bytes);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let doc: any;
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy();
    res.error = errName(e) === 'PasswordException'
      ? `“${name}” is password-protected. Save a copy without a password (e.g. print it to PDF) and import that.`
      : `“${name}” could not be opened as a PDF (${errName(e)}). It may be damaged.`;
    return res;
  }
  const pageLines: [number, number, Line[], boolean][] = [];
  try {
    res.pages = doc.numPages;
    for (let n = 1; n <= doc.numPages; n++) {
      if (progress && progress(n - 1, doc.numPages) === false) {
        res.stopped = true;
        res.notes.push(`Reading was stopped at page ${n} of ${doc.numPages}.`);
        break;
      }
      try {
        const page = await doc.getPage(n);
        const content = await page.getTextContent();
        let drawn = false;
        try { drawn = drawsSpectrum(await page.getOperatorList(), pdfjs.OPS, page.view); } catch { /* font names unknown: no bold */ }
        const fontOf = (id: string): string => { try { return String(page.commonObjs.get(id)?.name ?? ''); } catch { return ''; } };
        const shown = shownPage(page, (content.items as { str?: string }[]).filter((i) => 'str' in i) as Parameters<typeof pdfSpans>[0]);
        const { frames } = pdfSpans(shown.items, shown.top, fontOf);
        const height = shown.height;
        page.cleanup();
        pageLines.push([n, height, toLines(frames[0] ?? []), drawn]);
      } catch {
        res.notes.push(`Page ${n} could not be read and was skipped.`);
      }
    }
    if (progress && !res.stopped) progress(doc.numPages, doc.numPages);
  } finally {
    void task.destroy();
  }
  // Headers and footers: in the top 12% or bottom 8% of a page, a page number or a text (digits
  // aside) that is on at least a quarter of the pages there.
  const edge = new Map<string, number>();
  for (const [, height, lines] of pageLines) {
    for (const L of lines) {
      if (L.base < TOP_BAND * height || L.base > 0.92 * height) { const t = stripDigits(linePlain(L)); edge.set(t, (edge.get(t) ?? 0) + 1); }
    }
  }
  const repeated = new Set([...edge].filter(([, k]) => k >= Math.max(3, pageLines.length / 4)).map(([t]) => t));
  const sizes = new Map<number, number>();
  for (const [, , lines] of pageLines) for (const L of lines) sizes.set(r1(L.size), (sizes.get(r1(L.size)) ?? 0) + linePlain(L).length);
  const bodySize = mostCommon(sizes) ?? 10.0;
  for (const [n, height, lines, drawn] of pageLines) {
    const kept: Line[] = [];
    for (const L of lines) {
      const text = linePlain(L);
      if (!text) continue;
      const atEdge = L.base < TOP_BAND * height || L.base > 0.92 * height;
      // (a page number only in the outer 10%: a heading "1." can sit in the band)
      const number = !!search(PAGE_NUMBER, text) && (L.base < 0.1 * height || L.base > 0.92 * height);
      if (atEdge && (number || repeated.has(stripDigits(text)))) continue;
      kept.push(L);
    }
    if (isSpectrumPage(kept, { all: lines, drawn })) { res.spectrum_pages.push(n); continue; }
    pushAll(res.paras, paragraphs(kept, n, bodySize));
  }
  res.paras = joinAcrossPages(res.paras);
  if (!res.paras.length && !res.error) res.error = `No text could be read from “${name}”. If it is a scan (pictures of pages), its text can't be imported.`;
  return res;
}

/**
 * A paragraph cut in two is joined again: by a page break when the first part does not end a
 * sentence and the next page's text goes on in lower case or with a number; on the same page too
 * when the first part plainly stops in the middle (a comma, an opening parenthesis, "J =", a dash).
 */
export function joinAcrossPages(paras: Para[]): Para[] {
  const out: Para[] = [];
  for (const p of paras) {
    if (out.length) {
      const prev = out[out.length - 1];
      const text = paraText(p), prevText = paraText(prev);
      const c0 = text.slice(0, 1);
      const goesOn = isLower(c0) || (c0 !== '' && '0123456789(=,–-'.includes(c0) && !match(rx('\\d+\\.\\s+[A-Z]'), text));
      // (never onto a heading: headings are bold, and may start with a digit)
      const plainText = boldShare(prev) < 0.5 && boldShare(p) < 0.5 && !(prev.columnar || p.columnar);
      const cutShort = !!search(rx('(?:[,(–=-]|\\bJ\\s?=?)$'), prevText) && plainText;
      const across = p.page > prev.page && goesOn && plainText
        && !search(rx('[.!?:;\\]]$'), prevText)
        && !(prevText.endsWith(')') && !isLower(c0) && !(prevText.endsWith('H)') || prevText.endsWith('Hz)')));
      const samePage = p.page === prev.page && cutShort && (goesOn || ['Hz', 'J ', 'J='].includes(text.slice(0, 2)));
      if ((across || samePage || (p.page > prev.page && cutShort)) && Math.abs((prev.size || 0) - (p.size || 0)) < 0.9) {
        const hyphen = prevText.endsWith('-') && isAlnum(prevText.slice(-2, -1));
        const runs = [...prev.runs, ...(hyphen ? [] : [R(' ')]), ...p.runs];
        out[out.length - 1] = newPara(mergeRuns(runs), { page: prev.page, size: prev.size, top: prev.top, bottom: p.bottom, left: prev.left, right: Math.max(prev.right, p.right) });
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** A row of a table: at least three gaps wider than 0.9 em between its pieces. */
function columnar(L: Line): boolean {
  const spans = [...L.spans].sort((a, b) => a.x0 - b.x0);
  const em = L.size;
  const gap = (a: Span, b: Span): number => {
    const lead = (b.text.length - lstrip(b.text).length) * 0.25 * em;
    const trail = (a.text.length - rstrip(a.text).length) * 0.25 * em;
    return (b.x0 + lead) - (a.x1 - trail);
  };
  let wide = 0;
  for (let i = 0; i + 1 < spans.length; i++) if (gap(spans[i], spans[i + 1]) > 0.9 * em) wide++;
  return wide >= 3;
}

function allBold(L: Line): boolean {
  const n = (t: string): number => [...t].filter(isAlnum).length;
  const letters = L.spans.reduce((s, x) => s + n(x.text), 0);
  const bold = L.spans.filter((x) => x.bold).reduce((s, x) => s + n(x.text), 0);
  return letters > 0 && bold >= 0.9 * letters;
}

/**
 * Lines into paragraphs: a new one after a larger gap than usual, at an indented line, after a
 * line that ends well before the right margin, where the text turns bold or stops being bold
 * and where the size changes.
 */
function paragraphs(lines: Line[], page: number, bodySize: number): Para[] {
  if (!lines.length) return [];
  const left = Math.min(...lines.map(lx0));
  const ends = lines.map(lx1).sort((a, b) => a - b);
  const right = ends[Math.trunc(0.75 * (ends.length - 1))];
  const short = left + 0.72 * (right - left);
  const gaps: number[] = [];
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i + 1].base > lines[i].base) gaps.push(lines[i + 1].base - lines[i].base);
  const usual = gaps.length ? median(gaps) : 1.2 * bodySize;
  const out: Para[] = [];
  const current: Line[] = [];
  const flush = (): void => {
    if (!current.length) return;
    const runs: Run[] = [];
    current.forEach((L, i) => {
      const lr = lineRuns(L);
      if (i && runs.length) {
        const prev = rstrip(runs[runs.length - 1].text);
        // A line ending in a hyphen (a chemical name broken at its hyphen) is joined without a space.
        if (!(prev.endsWith('-') && prev.length > 1 && isAlnum(prev[prev.length - 2]))) runs.push(R(' '));
      }
      pushAll(runs, lr);
    });
    out.push(newPara(mergeRuns(runs), {
      page, size: median(current.map((L) => L.size)),
      top: current[0].base - current[0].size, bottom: current[current.length - 1].base + 0.25 * current[current.length - 1].size,
      left: Math.min(...current.map(lx0)), right: Math.max(...current.map(lx1)), columnar: current.every(columnar),
    }));
    current.length = 0;
  };
  for (const L of lines) {
    if (current.length) {
      const prev = current[current.length - 1];
      const gap = L.base - prev.base;
      const fresh = gap > Math.max(1.45 * usual, 1.6 * prev.size)
        || (lx0(L) > left + 1.2 * L.size && lx0(L) > lx0(prev) + 0.8 * L.size)
        || lx1(prev) < short
        || allBold(prev) !== allBold(L)
        || Math.abs(L.size - prev.size) > 0.9
        || columnar(prev) || columnar(L);      // (each table row on its own)
      if (fresh) flush();
    }
    current.push(L);
  }
  flush();
  return out;
}

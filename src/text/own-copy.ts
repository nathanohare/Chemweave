// Our own copy of styled text as it comes back from the clipboard, checked before it is used. Any
// program can write it: the HTML attribute Chemweave puts on copied text (read as `html`), and a
// document's own clipboard type (`own`), which another program or a page can write too. Each run
// and paragraph setting must be of the kind the program writes (a wrong type or shape and the copy
// is not used); a number out of its range is brought into it. Settings that only mean something in
// the document the text was copied from, or that are written into a Word file as they are, are
// left out.

import type { ParaStyle, TextRun } from '../model';
import { BLANK_START, blankEnd } from './invisible';

/** Where the copy came from: HTML (any program's) or a document's own clipboard type. */
export type OwnFrom = 'html' | 'own';

/** The most a copy may hold: runs, paragraphs, characters of text, characters in one setting, entries in one list. */
const MAX = { runs: 200_000, paras: 200_000, text: 10_000_000, str: 100_000, list: 1_000 };

// (hide is only ever set on runs being laid out, never on a copy: one that has it is left out)
const RUN_BOOL = ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'strike', 'smallCaps', 'allCaps', 'noKern', 'noFill', 'shadow', 'dstrike', 'noProof', 'symbolFont'] as const;
const RUN_STR = ['font', 'color', 'highlight', 'lang', 'outline', 'ukind', 'ucolor', 'field'] as const;
/**
 * Marks that point at the document's own items (tracked changes, content controls, citations,
 * character styles): kept only from a document's own clipboard, never from HTML, where they would
 * name the items of the document pasted into. (Comments never: a copy is made without them, so
 * one that has them is made up, and they would put the text under the comments pasted into.)
 */
const RUN_IDS = ['rev', 'cc', 'cite', 'cstyle'] as const;
/**
 * Number settings of a run, with the range each is brought into: points (Word's largest font size
 * is 1638 pt; ECMA-376 Part 1, 17.3.2.38, sz in half-points), or 0 to 1 for transparency.
 */
const RUN_NUM: Record<string, [number, number]> = { size: [0.5, 4000], spacing: [-1000, 1000], kernAt: [0, 4000], transparency: [0, 1], outlineW: [0, 1000], raise: [-4000, 4000] };
// (wrx, wfx and pfx, Word's and PowerPoint's own properties as the file had them, are written into
// a saved file as they are: they never come from a clipboard)

const PARA_BOOL = ['cont', 'soft', 'pageBreak', 'colBreak', 'keepNext', 'keepLines', 'clear', 'noWidow', 'rtl', 'noLineNumbers', 'noHyphen', 'restart'] as const;
const PARA_STR = ['style', 'scheme', 'bullet', 'numType', 'shade'] as const;
/**
 * Number settings of a paragraph and their ranges: points, a line spacing multiple up to Word's
 * largest, 132 (Word's Paragraph box), and a list's start.
 */
const PARA_NUM: Record<string, [number, number]> = { spaceBefore: [-10_000, 10_000], spaceAfter: [-10_000, 10_000], indent: [-10_000, 10_000], firstLine: [-10_000, 10_000], indentRight: [-10_000, 10_000], line: [0.06, 132], linePt: [0, 10_000], startAt: [0, 2_147_483_647] };
const PARA_ENUM: Record<string, readonly string[]> = { list: ['bullet', 'number'], align: ['left', 'center', 'right', 'justify'], lineRule: ['exact', 'atLeast'] };
// (wpx and ppx are Word's and PowerPoint's own paragraph properties, as wrx above; a section break,
// with its page setup, headers and footers, isn't carried by a pasted copy)

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX.str;
const isEnum = (v: unknown, of: readonly string[]): v is string => typeof v === 'string' && of.includes(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);
const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
/** The places a link may go, as for links in other programs' HTML. */
const LINK = /^(https?|ftp|mailto|file):/i;
/** Any other scheme (javascript:, data:...): not a link here. A drive letter (C:\, C:/) is a path. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i, DRIVE = /^[a-z]:[\\/]/i;
/** A color as #RRGGBB, or #RRGGBBAA with its opacity (as Word export takes it). */
const HEX6 = /^#?[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;

/** Whether a link address is safe to keep (web, mail, file path, or, when allowed, an in-document `#place`). */
export function allowedLink(link: string, allowAnchor = false): boolean {
  if (!isStr(link)) return false;
  // (read as a browser reads an address: spaces and control characters at its ends, and tabs and
  // line breaks anywhere in it, don't count, so " javascript:" or "java\tscript:" is that scheme;
  // and as a link is followed here (links-ui.ts followLink): any other space, format character or
  // character that shows as nothing (invisible.ts BLANK_START: "\u200b", a Hangul filler, a
  // variation selector, a braille blank) at its ends doesn't either, so "\u200bjavascript:" is
  // that scheme too. The end is trimmed by a loop (invisible.ts blankEnd), a character at a time,
  // as the start is: a regular expression for it would try again from every character of a long
  // run inside.)
  const l = link.slice(0, blankEnd(link)).replace(BLANK_START, '').replace(/[\t\n\r]/g, '');
  const place = l.startsWith('#');
  return place ? allowAnchor : LINK.test(l) || DRIVE.test(l) || !SCHEME.test(l);
}

/** Copy the keys of `v` among `keys` that are set into `out`, each made by `make` (undefined: the wrong kind, and the copy is not used). */
function take(v: Record<string, unknown>, out: Record<string, unknown>, keys: readonly string[], make: (x: unknown, k: string) => unknown): boolean {
  for (const k of keys) {
    if (v[k] === undefined || v[k] === null) continue;
    const x = make(v[k], k);
    if (x === undefined) return false;
    out[k] = x;
  }
  return true;
}
const bool = (x: unknown) => (typeof x === 'boolean' ? x : undefined);
const str = (x: unknown) => (isStr(x) ? x : undefined);
const num = (range: [number, number]) => (x: unknown) => (isNum(x) ? clamp(x, range) : undefined);
const int = (range: [number, number]) => (x: unknown) => (isNum(x) ? clamp(Math.round(x), range) : undefined);
const oneOf = (of: readonly string[]) => (x: unknown) => (isEnum(x, of) ? x : undefined);

/** A list of at most MAX.list objects, each made by `one` (null: not one). */
function listOf<T>(v: unknown, one: (x: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > MAX.list) return null;
  const out: T[] = [];
  for (const x of v) { const t = isObj(x) ? one(x) : null; if (!t) return null; out.push(t); }
  return out;
}

/** A run's look (no text), checked: null when a setting is the wrong kind. */
function runLook(v: Record<string, unknown>, from: OwnFrom): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  const ok = take(v, out, RUN_BOOL, bool)
    && take(v, out, RUN_STR, str)
    && take(v, out, Object.keys(RUN_NUM), (x, k) => num(RUN_NUM[k])(x))
    && (from === 'html' || take(v, out, RUN_IDS, str));
  if (!ok) return null;
  // a link goes only where other programs' links may, or to a file by its path (links.ts linkKind),
  // or, from a document's own clipboard, to a place in the document
  if (v.link != null) {
    if (!isStr(v.link)) return null;
    if (allowedLink(v.link, from === 'own')) out.link = v.link;
  }
  return out;
}

/**
 * A tracked formatting change ("author|date|{look before}", document/revisions.ts), its look
 * checked as a run's; undefined when it doesn't read so.
 */
function fmtMark(x: unknown): string | undefined {
  if (!isStr(x)) return undefined;
  const a = x.indexOf('|'), b = x.indexOf('|', a + 1);
  if (a < 0 || b < 0) return undefined;
  let old: unknown;
  try { old = JSON.parse(x.slice(b + 1)); } catch { return undefined; }
  const look = isObj(old) ? runLook(old, 'html') : null;
  return look ? `${x.slice(0, a)}|${x.slice(a + 1, b)}|${JSON.stringify(look)}` : undefined;
}

function ownRun(v: unknown, from: OwnFrom): TextRun | null {
  if (!isObj(v) || typeof v.text !== 'string' || v.text.length > MAX.text) return null;
  const look = runLook(v, from);
  if (!look) return null;
  // (HTML brings no figures or fields: the character that stands for one goes with it)
  const out: Record<string, unknown> = { text: from === 'html' ? v.text.replace(/\uFFFC/g, '') : v.text, ...look };
  // a document's figures and fields, and its tracked formatting, only from its own clipboard
  if (from === 'own' && !take(v, out, ['obj'], (x) => (Number.isSafeInteger(x) && (x as number) >= 0 ? x : undefined))) return null;
  if (from === 'own' && !take(v, out, ['fmt'], fmtMark)) return null;
  return out as unknown as TextRun;
}

const borderLine = (x: Record<string, unknown>) => {
  if (!isEnum(x.style, ['none', 'single', 'double', 'dotted', 'dashed']) || !isNum(x.w) || !isStr(x.color) || !HEX6.test(x.color) || (x.word != null && !isStr(x.word))) return null;
  return { style: x.style, w: clamp(x.w, [0, 1000]), color: x.color, ...(x.word != null ? { word: x.word } : {}) };
};

function ownPara(v: unknown, from: OwnFrom): ParaStyle | null {
  if (!isObj(v)) return null;
  const out: Record<string, unknown> = {};
  const ok = take(v, out, PARA_BOOL, bool)
    && take(v, out, PARA_STR, str)
    && take(v, out, Object.keys(PARA_NUM), (x, k) => (k === 'startAt' ? int(PARA_NUM[k]) : num(PARA_NUM[k]))(x))
    && take(v, out, Object.keys(PARA_ENUM), (x, k) => oneOf(PARA_ENUM[k])(x))
    && take(v, out, ['level'], int([0, 8]))
    && (from === 'html' || take(v, out, ['cc'], str))
    // (bookmarks and index and table-of-authorities entries belong to the document copied from: not from HTML)
    && (from === 'html' || take(v, out, ['marks'], (x) => (Array.isArray(x) && x.length <= MAX.list && x.every(isStr) ? [...x] : undefined)))
    && take(v, out, ['numLook'], (x) => {
      if (!isObj(x)) return undefined;
      const o: Record<string, unknown> = {};
      return take(x, o, ['bold', 'italic'], bool) ? o : undefined;
    })
    && take(v, out, ['frame'], (x) => (isObj(x) && isNum(x.w) && isNum(x.gap) && isEnum(x.align, ['left', 'center', 'right']) && isEnum(x.wrap, ['square', 'topBottom'])
      ? { w: clamp(x.w, [0, 100_000]), gap: clamp(x.gap, [0, 100_000]), align: x.align, wrap: x.wrap } : undefined))
    && take(v, out, ['tabs'], (x) => listOf(x, (t) => (isNum(t.pos) && isEnum(t.kind, ['left', 'center', 'right', 'decimal']) && (t.leader == null || isEnum(t.leader, ['dot', 'hyphen', 'underscore']))
      ? { pos: clamp(t.pos, [-100_000, 100_000]), kind: t.kind, ...(t.leader != null ? { leader: t.leader } : {}) } : null)) ?? undefined)
    && take(v, out, ['border'], (x) => {
      if (!isObj(x)) return undefined;
      const o: Record<string, unknown> = {};
      for (const side of ['top', 'bottom', 'left', 'right', 'between']) {
        if (x[side] == null) continue;
        const l = isObj(x[side]) ? borderLine(x[side] as Record<string, unknown>) : null;
        if (!l) return undefined;
        o[side] = l;
      }
      return o;
    })
    && (from === 'html' || take(v, out, ['xe'], (x) => listOf(x, (m) => {
      const o: Record<string, unknown> = {};
      return isStr(m.main) && take(m, o, ['main', 'sub', 'see'], str) && take(m, o, ['bold', 'italic'], bool) ? o : null;
    }) ?? undefined))
    && (from === 'html' || take(v, out, ['ta'], (x) => listOf(x, (m) => {
      const o: Record<string, unknown> = {};
      return isStr(m.short) && take(m, o, ['short', 'long'], str) && take(m, o, ['cat'], int([0, 1000])) ? o : null;
    }) ?? undefined));
  return ok ? (out as ParaStyle) : null;
}

/**
 * The runs and paragraph styles of a copy from the clipboard, checked (see the top of this file).
 * Null when any of it is not of the kind the program writes, or it is too big: the clipboard's
 * HTML or text is then read instead.
 */
export function ownCopy(v: unknown, from: OwnFrom): { runs: TextRun[]; paras: ParaStyle[] } | null {
  if (!isObj(v) || !Array.isArray(v.runs) || v.runs.length > MAX.runs) return null;
  if (v.paras != null && (!Array.isArray(v.paras) || v.paras.length > MAX.paras)) return null;
  const runs: TextRun[] = [];
  let chars = 0, lines = 0;
  for (const r of v.runs) {
    const run = ownRun(r, from);
    if (!run || (chars += run.text.length) > MAX.text) return null;
    // (each line becomes a run and a paragraph of its own: as many as paragraphs may be)
    for (let at = run.text.indexOf('\n'); at >= 0; at = run.text.indexOf('\n', at + 1)) if (++lines > MAX.paras) return null;
    // (a run that was only a figure's place, in HTML)
    if (run.text || from === 'own') runs.push(run);
  }
  const paras: ParaStyle[] = [];
  for (const p of (v.paras as unknown[] | null | undefined) ?? []) {
    const para = ownPara(p, from);
    if (!para) return null;
    paras.push(para);
  }
  return { runs, paras };
}

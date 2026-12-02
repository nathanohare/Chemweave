// Styled text on the clipboard as HTML, the form Word, PowerPoint, Outlook and web pages all
// read and write. Copying gives HTML with bold, italic, subscripts, sizes, colours, alignment
// and lists, plus an exact copy of our own runs for pasting back here. Pasting reads HTML from
// Word (including its own way of writing lists) and from other programs and web pages.

import type { Justify, ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { cssFamily } from '../render/css-string';
import { fitParas, formatNumber, listInfo, listMarkers, paraCount, splitParagraphs, type NumFormat } from './paragraphs';

/** The attribute that carries our own copy of the text. */
const OWN_ATTR = 'data-chem-illustrator-text';

export interface ClipText {
  runs: TextRun[];
  paras: ParaStyle[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/**
 * How runs are written as HTML. `font` and `defaultSize` are for runs that set none (null: left
 * out, for text whose box already says them, such as a spreadsheet cell's <td>); `objectHtml` gives
 * the HTML of an object sitting in the text (a document's table), or null to leave it out.
 */
export interface RunHtmlOpts {
  font?: string | null;
  defaultSize?: number | null;
}

/**
 * One piece of a run as an HTML span, carrying every look Word, PowerPoint and Excel read from
 * pasted HTML: font, size, bold, italic, underline, strikethrough, colour, highlight, small and all
 * capitals, character spacing and raised or lowered text (as Word's own HTML writes them:
 * position:relative with mso-text-raise), then sub- or superscript and a link.
 */
/**
 * The CSS line style for an underline kind, by Word's names (ECMA-376 part 1, 17.18.99) or Excel's
 * (18.18.85); solid for those CSS has no drawing of (thick, words...).
 */
function underlineStyle(kind: string | undefined): 'solid' | 'double' | 'wavy' | 'dotted' | 'dashed' {
  if (!kind) return 'solid';
  if (/^double/i.test(kind)) return 'double';
  if (/^wav/i.test(kind)) return 'wavy';
  if (/^(dotted|dottedHeavy)$/i.test(kind)) return 'dotted';
  if (/dash/i.test(kind)) return 'dashed';
  return 'solid';
}

function runSpan(r: TextRun, t: string, pos: rt.Part['pos'], opts: RunHtmlOpts): string {
  const css: string[] = [];
  // (a name with a quote, a backslash or a line break in it stays inside its quotes: CSS's own escapes)
  const font = r.font ? cssFamily(r.font) : opts.font === null ? null : opts.font ?? 'Arial';
  if (font) css.push(`font-family:${font}`);
  const size = r.size ?? (opts.defaultSize === null ? null : opts.defaultSize ?? 10);
  if (size) css.push(`font-size:${fmt(size)}pt`);
  // (false: plain inside bold or italic text round it, as a word left plain in a bold spreadsheet cell)
  if (r.bold !== undefined) css.push(`font-weight:${r.bold ? 'bold' : 'normal'}`);
  if (r.italic !== undefined) css.push(`font-style:${r.italic ? 'italic' : 'normal'}`);
  // the underline's and strikethrough's kinds: one element's lines share one style in CSS, so
  // two lines of different kinds go on two spans (the strikethrough's on the inner one)
  const uStyle = r.underline ? underlineStyle(r.ukind) : 'solid', sStyle = r.strike && r.dstrike ? 'double' : 'solid';
  const apart = !!r.underline && !!r.strike && (uStyle !== sStyle || !!r.ucolor);
  const lines = [...(r.underline ? ['underline'] : []), ...(r.strike && !apart ? ['line-through'] : [])];
  if (lines.length) css.push(`text-decoration:${lines.join(' ')}`);
  const style = r.underline ? uStyle : sStyle;
  if (lines.length && style !== 'solid') css.push(`text-decoration-style:${style}`);
  // (Word's own HTML names a double underline so)
  if (r.underline && uStyle === 'double') css.push('text-underline:double');
  if (r.underline && r.ucolor) css.push(`text-decoration-color:${r.ucolor}`);
  if (r.color) css.push(`color:${r.color}`);
  if (r.highlight) css.push(`background:${r.highlight}`);
  if (r.smallCaps) css.push('font-variant:small-caps');
  if (r.allCaps) css.push('text-transform:uppercase');
  if (r.spacing) css.push(`letter-spacing:${fmt(r.spacing)}pt`);
  if (r.raise) css.push(`position:relative;top:${fmt(-r.raise)}pt;mso-text-raise:${fmt(r.raise)}pt`);
  // (a tab as Word's own HTML writes one, mso-tab-count, and kept as a tab where white space shows as written: a bare tab shows as one space)
  let body = esc(t).replace(/ {2}/g, ' &nbsp;').replace(/\n/g, '<br>').replace(/\t/g, '<span style="mso-tab-count:1;white-space:pre">&#9;</span>');
  if (apart) body = `<span style="text-decoration:line-through${sStyle !== 'solid' ? `;text-decoration-style:${sStyle}` : ''}">${body}</span>`;
  const inner = css.length ? `<span style="${esc(css.join(';'))}">${body}</span>` : body;
  const shown = pos === 'sub' ? `<sub>${inner}</sub>` : pos === 'sup' ? `<sup>${inner}</sup>` : inner;
  // a link other programs can follow (places in this file mean nothing there)
  return r.link && !r.link.startsWith('#') ? `<a href="${esc(r.link)}">${shown}</a>` : shown;
}

/**
 * Runs (one paragraph's, or a table cell's) as HTML. A run in formula style shows its digits
 * lowered and its charges raised as the drawing does (rt.formulaRunParts, reading across the runs
 * round it), so "2H2O" stays 2H₂O and "SO42-" SO₄²⁻.
 */
export function runsHtml(runs: readonly TextRun[], opts: RunHtmlOpts = {}): string {
  let out = '';
  for (const [k, r] of runs.entries()) {
    if (r.formula && !r.sub && !r.sup) for (const p of rt.formulaRunParts(runs, k)) out += runSpan(r, p.text, p.pos, opts);
    else out += runSpan(r, r.text, r.sub ? 'sub' : r.sup ? 'sup' : 'base', opts);
  }
  return out;
}

/**
 * The type attribute of an ordered list, from the first item's own label: A. or A) gives "A", I.
 * "I", i. "i", a. or (a) "a". The item's number settles whether a lone i, c or d is a letter or a
 * roman number (a list's ninth item i. is a letter, its first is a roman number).
 */
function olType(marker: string | null, n: number | undefined): string {
  const core = (marker ?? '').replace(/^\(|[.)]$|\)$/g, '');
  if (!core || n === undefined) return '';
  const types: [NumFormat, string][] = [['lowerLetter', 'a'], ['upperLetter', 'A'], ['lowerRoman', 'i'], ['upperRoman', 'I']];
  const hit = types.find(([f]) => formatNumber(n, f) === core);
  return hit ? ` type="${hit[1]}"` : '';
}

/** HTML for a styled text, for Word and other programs (and for pasting back here exactly). */
export function richToHtml(text: ClipText, opts: { justify?: Justify; defaultSize?: number; font?: string; objectHtml?: (r: TextRun) => string | null } = {}): string {
  const defaultSize = opts.defaultSize ?? 10;
  const n = paraCount(rt.plainText(text.runs));
  const paras = fitParas(text.paras, n);
  const infos = listInfo(paras);
  const look: RunHtmlOpts = { defaultSize, font: opts.font ?? 'Arial' };
  const paraHtml = (runs: TextRun[]): string => runsHtml(runs, look) || '&nbsp;';
  // an object in the text that goes as a block of its own (a document's table): the paragraph is
  // split round it
  const objectBlocks = (runs: TextRun[], style: string): string | null => {
    if (!opts.objectHtml || !runs.some((r) => r.obj !== undefined)) return null;
    let html = '', part: TextRun[] = [], any = false;
    const flush = () => { if (part.some((r) => r.text)) html += `<p style="${style}">${paraHtml(part)}</p>`; part = []; };
    for (const r of runs) {
      const block = r.obj !== undefined ? opts.objectHtml(r) : null;
      if (block === null) { part.push(r); continue; }
      flush();
      html += block;
      any = true;
    }
    flush();
    return any ? html : null;
  };
  const blocks = splitParagraphs(text.runs);
  let html = '';
  // open lists, innermost last: [kind, level]
  const open: ['ul' | 'ol', number][] = [];
  const closeTo = (level: number) => { while (open.length && open[open.length - 1][1] >= level) html += `</li></${open.pop()![0]}>`; };
  blocks.forEach((runs, i) => {
    const p = paras[i];
    const align = p.align ?? opts.justify ?? 'left';
    const style = [`margin:0`, ...(align !== 'left' ? [`text-align:${align}`] : []),
      ...(p.spaceBefore ? [`margin-top:${fmt(p.spaceBefore)}pt`] : []), ...(p.spaceAfter ? [`margin-bottom:${fmt(p.spaceAfter)}pt`] : []),
      ...(p.indent ? [`margin-left:${fmt(p.indent)}pt`] : [])].join(';');
    if (!p.list) {
      closeTo(0);
      html += objectBlocks(runs, style) ?? `<p style="${style}">${paraHtml(runs)}</p>`;
      return;
    }
    const level = p.level ?? 0;
    const kind = p.list === 'bullet' ? 'ul' : 'ol';
    if (p.cont && open.length && open[open.length - 1][1] === level) {
      html += objectBlocks(runs, style) ?? `<p style="${style}">${paraHtml(runs)}</p>`;
      return;
    }
    // close deeper lists, and a list of another kind at this level
    while (open.length && (open[open.length - 1][1] > level || (open[open.length - 1][1] === level && open[open.length - 1][0] !== kind))) html += `</li></${open.pop()![0]}>`;
    if (open.length && open[open.length - 1][1] === level) html += '</li>';
    else {
      const type = kind === 'ol' ? olType(infos[i].marker, infos[i].n) : '';
      html += `<${kind}${type} style="margin-top:0;margin-bottom:0">`;
      open.push([kind, level]);
    }
    // (a table in a list item goes in the item, after its text: review F2-R07)
    html += `<li>${objectBlocks(runs, style) ?? `<p style="${style}">${paraHtml(runs)}</p>`}`;
  });
  closeTo(0);
  // (an object written as a block is not in our own copy, as before: the document pastes its objects from its own clipboard)
  const ownRuns = opts.objectHtml ? text.runs.map((r) => (r.obj !== undefined && opts.objectHtml!(r) !== null ? { ...r, obj: undefined, text: '' } : r)) : text.runs;
  const own = esc(JSON.stringify({ runs: ownRuns, paras: fitParas(text.paras, n) }));
  return `<div ${OWN_ATTR}="${own}">${html}</div>`;
}

/** Plain text for programs that take nothing else: list items start with their bullet or number. */
export function richToPlain(text: ClipText): string {
  const n = paraCount(rt.plainText(text.runs));
  const paras = fitParas(text.paras, n);
  const markers = listMarkers(paras);
  return splitParagraphs(text.runs)
    .map((runs, i) => {
      const p = paras[i];
      const body = runs.map((r) => r.text).join('');
      if (!p.list) return body;
      const pad = '\t'.repeat(p.level ?? 0);
      return markers[i] ? `${pad}${markers[i]}\t${body}` : `${pad}\t${body}`;
    })
    .join('\n');
}

// ------------------------------------------------------------------ pasting HTML

interface Ctx extends rt.RunStyle { pos?: 'sub' | 'sup'; /** Inside <pre> (or text styled white-space:pre): spaces and line breaks stay. */ pre?: boolean }

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'BLOCKQUOTE', 'PRE', 'TABLE', 'UL', 'OL', 'DL', 'DT', 'DD', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER']);
const SKIP = new Set(['STYLE', 'SCRIPT', 'HEAD', 'TITLE', 'META', 'LINK', 'XML', 'O:P', 'TEMPLATE', 'NOSCRIPT']);

/** CSS colour → #rrggbb (or null for black and anything unreadable). */
function cssColor(v: string): string | null {
  v = v.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) v = '#' + [...m[1]].map((c) => c + c).join('');
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v);
  if (m) v = '#' + [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('');
  const named: Record<string, string> = { red: '#ff0000', blue: '#0000ff', green: '#008000', black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', windowtext: '#000000' };
  if (named[v]) v = named[v];
  if (!/^#[0-9a-f]{6}$/.test(v)) return null;
  return v === '#000000' ? null : v;
}

/** Text size from CSS, in points. */
function cssSize(v: string): number | null {
  const m = /^([\d.]+)\s*(pt|px|em|%)?$/.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0)) return null;
  return m[2] === 'px' ? n * 0.75 : m[2] === 'em' || m[2] === '%' ? null : n;
}

function styleDecl(el: Element, prop: string): string | null {
  const s = el.getAttribute('style');
  if (!s) return null;
  for (const part of s.split(';')) {
    const i = part.indexOf(':');
    if (i > 0 && part.slice(0, i).trim().toLowerCase() === prop) return part.slice(i + 1).trim();
  }
  return null;
}

// ------------------------------------------------------------------ our own copy, checked

/** The most an own copy may hold: runs, paragraphs, characters of text, characters in one setting. */
const OWN_MAX = { runs: 200_000, paras: 200_000, text: 10_000_000, str: 100_000, list: 1_000 };
const RUN_BOOL = ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'strike', 'hide', 'smallCaps', 'allCaps', 'noKern', 'noFill', 'shadow', 'dstrike', 'noProof', 'symbolFont'] as const;
const RUN_STR = ['font', 'color', 'highlight', 'rev', 'fmt', 'cmt', 'link', 'field', 'cite', 'lang', 'cstyle', 'cc', 'outline', 'wfx', 'ukind', 'wrx', 'ucolor', 'pfx'] as const;
/** Number settings of a run, with the range each may take (points, or 0 to 1 for transparency). */
const RUN_NUM: Record<string, [number, number]> = { size: [0.5, 4000], spacing: [-1000, 1000], kernAt: [0, 4000], transparency: [0, 1], outlineW: [0, 1000], raise: [-4000, 4000] };
const PARA_BOOL = ['cont', 'soft', 'pageBreak', 'colBreak', 'keepNext', 'keepLines', 'clear', 'noWidow', 'rtl', 'noLineNumbers', 'noHyphen', 'restart'] as const;
const PARA_STR = ['wpx', 'style', 'ppx', 'scheme', 'bullet', 'numType', 'shade', 'cc'] as const;
const PARA_NUM: Record<string, [number, number]> = { spaceBefore: [-10_000, 10_000], spaceAfter: [-10_000, 10_000], indent: [-10_000, 10_000], firstLine: [-10_000, 10_000], indentRight: [-10_000, 10_000], line: [0, 100], linePt: [0, 10_000], startAt: [0, 1_000_000] };
const PARA_ENUM: Record<string, readonly string[]> = { list: ['bullet', 'number'], align: ['left', 'center', 'right', 'justify'], lineRule: ['exact', 'atLeast'] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max = OWN_MAX.str): v is string => typeof v === 'string' && v.length <= max;
const inRange = (v: unknown, [lo, hi]: [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isEnum = (v: unknown, of: readonly string[]): boolean => typeof v === 'string' && of.includes(v);
/** Every key of `v` among `keys`, each passing `ok`; false when one that is set doesn't. */
const pick = (v: Record<string, unknown>, out: Record<string, unknown>, keys: readonly string[], ok: (x: unknown, k: string) => boolean): boolean => {
  for (const k of keys) {
    if (v[k] === undefined || v[k] === null) continue;
    if (!ok(v[k], k)) return false;
    out[k] = v[k];
  }
  return true;
};
/** A list of at most OWN_MAX.list objects, each checked by `one` (null: not one). */
const listOf = <T>(v: unknown, one: (x: Record<string, unknown>) => T | null): T[] | null => {
  if (!Array.isArray(v) || v.length > OWN_MAX.list) return null;
  const out: T[] = [];
  for (const x of v) { const t = isObj(x) ? one(x) : null; if (!t) return null; out.push(t); }
  return out;
};

function ownRun(v: unknown): TextRun | null {
  if (!isObj(v) || !isStr(v.text, OWN_MAX.text)) return null;
  const out: Record<string, unknown> = { text: v.text };
  const ok = pick(v, out, RUN_BOOL, (x) => typeof x === 'boolean')
    && pick(v, out, RUN_STR, (x) => isStr(x))
    && pick(v, out, Object.keys(RUN_NUM), (x, k) => inRange(x, RUN_NUM[k]))
    && pick(v, out, ['obj'], (x) => Number.isSafeInteger(x) && (x as number) >= 0);
  return ok ? (out as unknown as TextRun) : null;
}

function ownPara(v: unknown): ParaStyle | null {
  if (!isObj(v)) return null;
  const out: Record<string, unknown> = {};
  const line = (x: Record<string, unknown>) => (isEnum(x.style, ['none', 'single', 'double', 'dotted', 'dashed']) && inRange(x.w, [0, 1000]) && isStr(x.color) && (x.word === undefined || isStr(x.word)) ? { style: x.style, w: x.w, color: x.color, ...(x.word !== undefined ? { word: x.word } : {}) } : null);
  const ok = pick(v, out, PARA_BOOL, (x) => typeof x === 'boolean')
    && pick(v, out, PARA_STR, (x) => isStr(x))
    && pick(v, out, Object.keys(PARA_NUM), (x, k) => inRange(x, PARA_NUM[k]))
    && pick(v, out, Object.keys(PARA_ENUM), (x, k) => isEnum(x, PARA_ENUM[k]))
    && pick(v, out, ['level'], (x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 8)
    && pick(v, out, ['marks'], (x) => Array.isArray(x) && x.length <= OWN_MAX.list && x.every((m) => isStr(m)))
    && pick(v, out, ['numLook'], (x) => isObj(x) && [x.bold, x.italic].every((b) => b === undefined || typeof b === 'boolean'))
    && pick(v, out, ['frame'], (x) => isObj(x) && inRange(x.w, [0, 100_000]) && inRange(x.gap, [0, 100_000]) && isEnum(x.align, ['left', 'center', 'right']) && isEnum(x.wrap, ['square', 'topBottom']));
  if (!ok) return null;
  // (lists of objects are rebuilt from their checked fields)
  if (v.tabs != null) {
    const tabs = listOf(v.tabs, (t) => (inRange(t.pos, [-100_000, 100_000]) && isEnum(t.kind, ['left', 'center', 'right', 'decimal']) && (t.leader === undefined || isEnum(t.leader, ['dot', 'hyphen', 'underscore'])) ? { pos: t.pos, kind: t.kind, ...(t.leader !== undefined ? { leader: t.leader } : {}) } : null));
    if (!tabs) return null;
    out.tabs = tabs;
  }
  if (v.border != null) {
    if (!isObj(v.border)) return null;
    const border: Record<string, unknown> = {};
    for (const side of ['top', 'bottom', 'left', 'right', 'between']) {
      if (v.border[side] == null) continue;
      const l = isObj(v.border[side]) ? line(v.border[side] as Record<string, unknown>) : null;
      if (!l) return null;
      border[side] = l;
    }
    out.border = border;
  }
  if (v.xe != null) {
    const xe = listOf(v.xe, (m) => {
      const o: Record<string, unknown> = {};
      return isStr(m.main) && pick(m, o, ['main', 'sub', 'see'], (x) => isStr(x)) && pick(m, o, ['bold', 'italic'], (x) => typeof x === 'boolean') ? o : null;
    });
    if (!xe) return null;
    out.xe = xe;
  }
  if (v.ta != null) {
    const ta = listOf(v.ta, (m) => {
      const o: Record<string, unknown> = {};
      return isStr(m.short) && pick(m, o, ['short', 'long'], (x) => isStr(x)) && pick(m, o, ['cat'], (x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1000) ? o : null;
    });
    if (!ta) return null;
    out.ta = ta;
  }
  // (a section break, with its page setup, headers and footers, comes only with the document's own
  // clipboard, never from HTML)
  return out as ParaStyle;
}

/**
 * Our own copy of the text as read from the clipboard's HTML, checked: runs of text with each
 * setting of the kind and size the program writes, and paragraph styles likewise (settings it
 * doesn't know are left out). Null when any of it doesn't read so, or it is too big: the HTML is
 * then read as another program's.
 */
export function ownCopy(v: unknown): ClipText | null {
  if (!isObj(v) || !Array.isArray(v.runs) || v.runs.length > OWN_MAX.runs) return null;
  if (v.paras !== undefined && (!Array.isArray(v.paras) || v.paras.length > OWN_MAX.paras)) return null;
  const runs: TextRun[] = [];
  let chars = 0;
  for (const r of v.runs) {
    const run = ownRun(r);
    if (!run || (chars += run.text.length) > OWN_MAX.text) return null;
    runs.push(run);
  }
  const paras: ParaStyle[] = [];
  for (const p of (v.paras as unknown[] | undefined) ?? []) {
    const para = ownPara(p);
    if (!para) return null;
    paras.push(para);
  }
  return { runs, paras };
}

/**
 * Read styled text from HTML. Bold, italic, underline, subscripts, superscripts and colours
 * come with the text; with `keepFonts` its fonts and sizes do too (otherwise the text takes
 * those of the text it is pasted into). Lists come as lists, and alignment with each paragraph.
 */
export function htmlToRich(html: string, opts: { keepFonts?: boolean } = {}): ClipText | null {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const own = dom.querySelector(`[${OWN_ATTR}]`);
  if (own) {
    try {
      // (anything on the clipboard can carry the attribute: an own copy that doesn't read as one is
      // left out, and the HTML is read as any other program's)
      const v = ownCopy(JSON.parse(own.getAttribute(OWN_ATTR)!));
      if (v) return { runs: rt.normalizeRuns(v.runs), paras: fitParas(v.paras, paraCount(rt.plainText(v.runs))) };
    } catch { /* read it as HTML */ }
  }
  const runs: TextRun[] = [];
  const paras: ParaStyle[] = [{}];
  let started = false;
  // the text so far ends a paragraph: the next text starts a new one, in `nextStyle`
  let breakWanted = false;
  let nextStyle: ParaStyle = {};
  let skipping = false;
  // a table's next cell in its row: its text starts after a tab (not a new paragraph)
  let cellTab = false;
  const listStack: ('bullet' | 'number')[] = [];
  // a line break has just been made, and no text has come since: the source's own line break
  // and indent after a <br> are not text (the next text starts at its first letter)
  let justBroke = false;

  const ensurePara = () => {
    if (!started) { paras[0] = nextStyle; started = true; }
    else if (breakWanted) { runs.push({ text: '\n' }); paras.push(nextStyle); }
    breakWanted = false;
    nextStyle = {};
  };
  const addText = (t: string, c: Ctx) => {
    if (!t) return;
    ensurePara();
    justBroke = false;
    if (cellTab) { runs.push({ text: '\t' }); cellTab = false; }
    const r: TextRun = { text: t };
    if (c.bold) r.bold = true;
    if (c.italic) r.italic = true;
    if (c.underline) r.underline = true;
    if (c.color) r.color = c.color;
    if (c.pos === 'sub') r.sub = true;
    if (c.pos === 'sup') r.sup = true;
    if (c.link) r.link = c.link;
    if (opts.keepFonts) {
      if (c.size) r.size = c.size;
      if (c.font && !rt.isSymbolFont(c.font)) r.font = c.font;
    }
    runs.push(r);
  };

  /** A new paragraph that carries on the one above (a <br>, a line of preformatted text). */
  const lineBreak = () => {
    const prev = started ? paras[paras.length - 1] : {};
    ensurePara();
    runs.push({ text: '\n' });
    paras.push(cleanList({ ...prev, cont: prev.list ? true : undefined }));
    justBroke = true;
  };

  const styleOf = (el: Element, c: Ctx): Ctx => {
    const n: Ctx = { ...c };
    const tag = el.tagName.toUpperCase();
    if (tag === 'PRE') n.pre = true;
    const ws = styleDecl(el, 'white-space');
    if (ws) n.pre = /^pre(-wrap)?$/i.test(ws);
    if (tag === 'B' || tag === 'STRONG') n.bold = true;
    if (tag === 'I' || tag === 'EM') n.italic = true;
    if (tag === 'U' || tag === 'INS') n.underline = true;
    if (tag === 'SUB') n.pos = 'sub';
    if (tag === 'SUP') n.pos = 'sup';
    // links to web pages, e-mail and files (never scripts)
    const href = tag === 'A' ? el.getAttribute('href')?.trim() : null;
    if (href && /^(https?|ftp|mailto|file):/i.test(href)) n.link = href;
    if (/^H[1-6]$/.test(tag)) n.bold = true;
    const fw = styleDecl(el, 'font-weight');
    if (fw) n.bold = fw === 'bold' || fw === 'bolder' || Number(fw) >= 600;
    const fs = styleDecl(el, 'font-style');
    if (fs) n.italic = fs === 'italic' || fs === 'oblique';
    const td = styleDecl(el, 'text-decoration') ?? styleDecl(el, 'text-decoration-line') ?? styleDecl(el, 'text-underline');
    if (td) n.underline = /underline|single/.test(td);
    const va = styleDecl(el, 'vertical-align');
    if (va) n.pos = va === 'sub' ? 'sub' : va === 'super' ? 'sup' : va === 'baseline' ? undefined : n.pos;
    const col = styleDecl(el, 'color') ?? (tag === 'FONT' ? el.getAttribute('color') : null);
    if (col) { const v = cssColor(col); if (v) n.color = v; else delete n.color; }
    const size = styleDecl(el, 'font-size');
    if (size) { const v = cssSize(size); if (v) n.size = v; }
    const face = styleDecl(el, 'font-family') ?? (tag === 'FONT' ? el.getAttribute('face') : null);
    if (face) n.font = face.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    return n;
  };

  const blockPara = (el: Element, tag: string): ParaStyle => {
    const p: ParaStyle = {};
    const align = (styleDecl(el, 'text-align') ?? el.getAttribute('align') ?? '').toLowerCase();
    if (align === 'center' || align === 'right' || align === 'justify') p.align = align as Justify;
    const before = cssSize(styleDecl(el, 'margin-top') ?? '');
    const after = cssSize(styleDecl(el, 'margin-bottom') ?? '');
    if (before && before < 100) p.spaceBefore = before;
    if (after && after < 100) p.spaceAfter = after;
    const msoList = /mso-list\s*:\s*l\d+\s+level(\d+)/i.exec(el.getAttribute('style') ?? '');
    if (tag === 'LI' && listStack.length) {
      p.list = listStack[listStack.length - 1];
      if (listStack.length > 1) p.level = listStack.length - 1;
    } else if (msoList) {
      // a Word list item: its level is in the style, its kind in the number or bullet in front
      const marker = wordMarker(el);
      p.list = marker !== null && /^\(?[0-9a-zA-Z]{1,6}[.)]/.test(marker) ? 'number' : 'bullet';
      const level = Number(msoList[1]) - 1;
      if (level > 0) p.level = level;
    } else if (tag === 'LI') p.list = 'bullet';
    return p;
  };

  /** Is there text after this node in its block (a line break at the very end of a paragraph shows nothing)? */
  const textAfter = (n: Node): boolean => {
    for (let s = n.nextSibling; s; s = s.nextSibling) if ((s.textContent ?? '').trim() || s.nodeName === 'BR') return true;
    const up = n.parentElement;
    return !!up && !BLOCKS.has(up.tagName.toUpperCase()) && textAfter(up);
  };

  const walk = (node: Node, c: Ctx) => {
    for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
      if (ch.nodeType === 8) {
        // Word wraps the bullet or number of a list item in [if !supportLists] … [endif]
        const d = (ch as Comment).data;
        if (/\[if !supportLists\]/i.test(d)) skipping = true;
        else if (/\[endif\]/i.test(d)) skipping = false;
        continue;
      }
      if (ch.nodeType === 3) {
        if (skipping) continue;
        if (c.pre) {
          // preformatted text: its spaces and tabs stay as written, each line is a paragraph
          // (the line break just before the end of the block shows nothing)
          let raw = (ch as Text).data.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
          // (and the line breaks between blocks inside it, "\n<p>one</p>\n<p>two</p>\n", are only the source's layout)
          const block = (n: Node | null) => !!n && n.nodeType === 1 && BLOCKS.has((n as Element).tagName.toUpperCase());
          const beside = block(ch.previousSibling) || block(ch.nextSibling);
          if (beside && !raw.trim() && raw.includes('\n')) continue;
          if (!ch.nextSibling || block(ch.nextSibling)) raw = raw.replace(/\n$/, '');
          if (block(ch.previousSibling)) raw = raw.replace(/^\n/, '');
          if (c.font && rt.isSymbolFont(c.font)) raw = rt.fromSymbolFont(raw);
          raw.split('\n').forEach((line, i) => { if (i > 0) lineBreak(); addText(line, c); });
          continue;
        }
        let t = (ch as Text).data.replace(/[\r\n\t ]+/g, ' ').replace(/\u00a0/g, ' ');
        // (spaces between a table's tags aren't text, nor are those that start a cell)
        if (/^(TABLE|TBODY|THEAD|TFOOT|TR)$/.test(node.nodeName.toUpperCase()) && !t.trim()) continue;
        if (!started || breakWanted || cellTab || justBroke) t = t.replace(/^ +/, '');
        if (c.font && rt.isSymbolFont(c.font)) t = rt.fromSymbolFont(t);
        addText(t, c);
        continue;
      }
      if (ch.nodeType !== 1) continue;
      const el = ch as Element;
      const tag = el.tagName.toUpperCase();
      if (SKIP.has(tag) && tag !== 'O:P') continue;
      if (/mso-list\s*:\s*ignore/i.test(el.getAttribute('style') ?? '')) continue;
      if (tag === 'BR') {
        if (!textAfter(el)) continue;
        lineBreak();
        continue;
      }
      // a tab as Word writes it (the spaces inside it are only for programs that don't know it)
      const tabs = /mso-tab-count\s*:\s*(\d+)/i.exec(el.getAttribute('style') ?? '');
      if (tabs) { addText('\t'.repeat(Math.max(1, Math.min(Number(tabs[1]), 50))), c); continue; }
      const cc = styleOf(el, c);
      if ((tag === 'TD' || tag === 'TH') && el.previousElementSibling) {
        // an empty cell before this one still takes its tab
        if (cellTab) { ensurePara(); runs.push({ text: '\t' }); }
        cellTab = started;
        breakWanted = false;
        walk(el, cc);
        continue;
      }
      if (tag === 'UL' || tag === 'OL') {
        listStack.push(tag === 'UL' ? 'bullet' : 'number');
        breakWanted = started;
        walk(el, cc);
        listStack.pop();
        breakWanted = started;
        continue;
      }
      if (BLOCKS.has(tag)) {
        const p = blockPara(el, tag);
        if (tag === 'TR') cellTab = false;
        // (a paragraph that starts a table's cell carries on the row's line)
        breakWanted = started && !cellTab;
        nextStyle = p;
        const before = runs.length;
        walk(el, cc);
        // an empty paragraph (Word writes a blank line as a paragraph holding a space) stays
        if (runs.length === before && (tag === 'P' || /^H[1-6]$/.test(tag)) && (el.textContent !== '' || el.querySelector('br'))) {
          nextStyle = p;
          ensurePara();
          started = true;
        }
        breakWanted = started;
        continue;
      }
      walk(el, cc);
    }
  };
  walk(dom.body ?? dom.documentElement, {});
  const clean = trimParagraphEnds(runs);
  if (!rt.plainText(clean).replace(/\n/g, '')) return null;
  return { runs: clean, paras: fitParas(paras, paraCount(rt.plainText(clean))) };
}

const cleanList = (p: ParaStyle): ParaStyle => {
  const o: ParaStyle = { ...p };
  for (const k of Object.keys(o) as (keyof ParaStyle)[]) if (o[k] === undefined) delete o[k];
  return o;
};

/** The bullet or number Word writes in front of a list item (null if it has none). */
function wordMarker(el: Element): string | null {
  const ign = el.querySelector('[style*="mso-list:Ignore" i], [style*="mso-list: Ignore" i]');
  if (ign) return (ign.textContent ?? '').replace(/ /g, ' ').trim();
  // older Word: the marker sits between the supportLists comments
  let inside = false, out = '';
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 8) {
        const d = (c as Comment).data;
        if (/\[if !supportLists\]/i.test(d)) inside = true;
        else if (/\[endif\]/i.test(d)) inside = false;
      } else if (c.nodeType === 3 && inside) out += (c as Text).data;
      else walk(c);
    }
  };
  walk(el);
  out = out.replace(/ /g, ' ').trim();
  return out || null;
}

/** Take spaces off the ends of each paragraph. */
function trimParagraphEnds(runs: TextRun[]): TextRun[] {
  const out = runs.map((r) => ({ ...r }));
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    const next = out[i + 1];
    if (!next || next.text.startsWith('\n')) r.text = r.text.replace(/ +$/, '');
    r.text = r.text.replace(/ +\n/g, '\n');
  }
  return rt.normalizeRuns(out);
}

// Styled text on the clipboard as HTML, the form Word, PowerPoint, Outlook and web pages all
// read and write. Copying gives HTML with bold, italic, subscripts, sizes, colours, alignment
// and lists, plus an exact copy of our own runs for pasting back here. Pasting reads HTML from
// Word (including its own way of writing lists) and from other programs and web pages.

import type { Justify, ParaStyle, TextRun } from '../model';
import { pageOf } from './html-classes';
import * as rt from '../richtext';
import { colorChannels, isCssColor } from '../render/css-color';
import { cssFamily, safeColor } from '../render/css-string';
import { allowedLink, ownCopy } from './own-copy';
import { bulletIn, defaultBullet, fitParas, formatNumber, lineGroups, listInfo, listMarkers, LIST_SCHEMES, ownSchemeId, paraCount, splitParagraphs, type NumFormat, type SchemeLevel } from './paragraphs';
import { trimEndSpaces } from './space-runs';

/** The attribute that carries our own copy of the text. */
const OWN_ATTR = 'data-chem-illustrator-text';
/** On text copied from a document: what in it the copy can't hold for another place to paste ("1 structure, 2 equations"). */
const LEFT_OUT_ATTR = 'data-cw-left-out';

/** What a copy of text from a document leaves out, of each kind. */
export interface LeftOutCounts { structure: number; equation: number; picture: number }

/** Copied HTML with a mark of what was in the text and couldn't be copied with it (as it is when nothing was). */
export function markLeftOut(html: string, n: LeftOutCounts): string {
  const said = (['structure', 'equation', 'picture'] as const).filter((k) => n[k]).map((k) => `${n[k]} ${k}${n[k] > 1 ? 's' : ''}`);
  return said.length ? `<div ${LEFT_OUT_ATTR}="${said.join(', ')}">${html}</div>` : html;
}

/** A line saying what the copied text held that is not pasted with it, or '' (read from its HTML: markLeftOut). */
export function leftOutNote(html: string | null | undefined): string {
  // (only what markLeftOut writes: a page's own words never show in the message)
  const m = /data-cw-left-out="(\d{1,6} (?:structure|equation|picture)s?(?:, \d{1,6} (?:structure|equation|picture)s?){0,2})"/.exec(html ?? '');
  if (!m) return '';
  const parts = m[1].split(', '), one = parts.length === 1 && parts[0].startsWith('1 ');
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `Not pasted: ${list} in the copied text. In the document, click ${one ? 'it' : 'each'}, copy it on its own, and paste it here.`;
}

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
  // (a file's colors only when they are colors: one with a quote or ';' would end the style or add a rule; coordinators #808, from #742)
  const ucolor = r.underline ? safeColor(r.ucolor) : null, color = safeColor(r.color), highlight = safeColor(r.highlight);
  if (ucolor) css.push(`text-decoration-color:${ucolor}`);
  if (color) css.push(`color:${color}`);
  if (highlight) css.push(`background:${highlight}`);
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
  return r.link && allowedLink(r.link) ? `<a href="${esc(r.link)}">${shown}</a>` : shown;
}

/**
 * Runs (one paragraph's, or a table cell's) as HTML. A run in formula style shows its digits
 * lowered and its charges raised as the drawing does (rt.formulaReader, reading across the runs
 * round it), so "2H2O" stays 2H₂O and "SO42-" SO₄²⁻.
 */
export function runsHtml(runs: readonly TextRun[], opts: RunHtmlOpts = {}): string {
  let out = '';
  const partsOf = rt.formulaReader(runs);
  for (const [k, r] of runs.entries()) {
    if (r.formula && !r.sub && !r.sup) for (const p of partsOf(k)) out += runSpan(r, p.text, p.pos, opts);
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

interface ParasHtmlOpts { justify?: Justify; defaultSize?: number | null; font?: string | null; objectHtml?: (r: TextRun) => string | null }

/** Whether pasted HTML holds the text as copied here, which htmlToRich reads in place of the rest (without its tables). */
export const hasOwnText = (html: string): boolean => html.includes(`${OWN_ATTR}=`);

/** HTML for a styled text, for Word and other programs (and for pasting back here exactly). */
export function richToHtml(text: ClipText, opts: { justify?: Justify; defaultSize?: number; font?: string; objectHtml?: (r: TextRun) => string | null; ownParas?: ParaStyle[]; looks?: rt.RunStyle[] } = {}): string {
  const html = parasHtml(text, opts);
  // (an object written as a block is not in our own copy, as before: the document pastes its objects from its own clipboard)
  const ownRuns = opts.objectHtml ? text.runs.map((r) => (r.obj !== undefined && opts.objectHtml!(r) !== null ? { ...r, obj: undefined, text: '' } : r)) : text.runs;
  // (`ownParas`: the paragraphs as Chemweave keeps them, when the numbers written for other programs differ)
  // (`looks`: what the runs of each paragraph, or of all, are shown in where they name nothing else, for a paste that keeps it)
  const looks = opts.looks?.every((l) => JSON.stringify(l) === JSON.stringify(opts.looks![0])) ? opts.looks.slice(0, 1) : opts.looks;
  const own = esc(JSON.stringify({ runs: ownRuns, paras: fitParas(opts.ownParas ?? text.paras, paraCount(rt.plainText(text.runs))), ...(looks?.length ? { looks } : {}) }));
  return `<div ${OWN_ATTR}="${own}">${html}</div>`;
}

/** A text's paragraphs and lists as HTML, without our own copy round them (a table cell's text too). */
export function parasHtml(text: ClipText, opts: ParasHtmlOpts = {}): string {
  const defaultSize = opts.defaultSize === null ? null : opts.defaultSize ?? 10;
  const n = paraCount(rt.plainText(text.runs));
  const paras = fitParas(text.paras, n);
  const infos = listInfo(paras);
  const look: RunHtmlOpts = { defaultSize, font: opts.font === null ? null : opts.font ?? 'Arial' };
  const lineHtml = (runs: TextRun[]): string => runsHtml(runs, look) || '&nbsp;';
  // an object in the text that goes as a block of its own (a document's table): the paragraph is
  // split round it
  const objectBlocks = (runs: TextRun[], style: string): string | null => {
    if (!opts.objectHtml || !runs.some((r) => r.obj !== undefined)) return null;
    let html = '', part: TextRun[] = [], any = false;
    const flush = () => { if (part.some((r) => r.text)) html += `<p style="${style}">${lineHtml(part)}</p>`; part = []; };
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
  const lines = splitParagraphs(text.runs);
  // a line after a line break (Shift+Enter, `soft`) goes in the paragraph above it, after a <br>
  // (not one beside an object written as a block of its own)
  const isBlock = (i: number) => !!opts.objectHtml && lines[i].some((r) => r.obj !== undefined && opts.objectHtml!(r) !== null);
  const groups = lineGroups(paras, isBlock);
  let html = '';
  // open lists, innermost last: [kind, level]
  const open: ['ul' | 'ol', number][] = [];
  // each level's last number written, for an item that doesn't follow on from it
  const lastN: number[] = [];
  const closeTo = (level: number) => { while (open.length && open[open.length - 1][1] >= level) html += `</li></${open.pop()![0]}>`; };
  groups.forEach((group) => {
    const i = group[0];
    const p = paras[i];
    const runs = lines[i];
    const paraHtml = (first: TextRun[]): string => [first, ...group.slice(1).map((k) => lines[k])].map(lineHtml).join('<br>');
    const align = [p.align, opts.justify].find((a) => a === 'left' || a === 'center' || a === 'right' || a === 'justify') ?? 'left';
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
    const n = kind === 'ol' ? infos[i].n : undefined;
    let value = '';
    if (open.length && open[open.length - 1][1] === level) {
      html += '</li>';
      // (an item that starts the numbering again, or doesn't follow on, carries its own number)
      if (n !== undefined && n !== (lastN[level] ?? 0) + 1) value = ` value="${n}"`;
    } else {
      const type = kind === 'ol' ? olType(infos[i].marker, n) : '';
      // (a list that starts above 1, its own start or copied from partway down, keeps its first number)
      const from = n !== undefined && n !== 1 ? ` start="${n}"` : '';
      html += `<${kind}${type}${from} style="margin-top:0;margin-bottom:0">`;
      open.push([kind, level]);
    }
    if (n !== undefined) lastN[level] = n;
    // (a table in a list item goes in the item, after its text: review F2-R07)
    html += `<li${value}>${objectBlocks(runs, style) ?? `<p style="${style}">${paraHtml(runs)}</p>`}`;
  });
  closeTo(0);
  return html;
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

interface Ctx extends rt.RunStyle { pos?: 'sub' | 'sup'; /** Inside <pre> (or text styled white-space:pre): spaces and line breaks stay. */ pre?: boolean; /** The nearest fill behind the text. */ behind?: 'dark' | 'pale' }

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'BLOCKQUOTE', 'PRE', 'TABLE', 'UL', 'OL', 'DL', 'DT', 'DD', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER']);
/** Elements whose text is never pasted: styles, scripts, the page's head and title, a phonetic guide's small text (rt, rtc, rp), and an SVG's description, metadata and definitions. */
export const NOT_TEXT: ReadonlySet<string> = new Set(['STYLE', 'SCRIPT', 'HEAD', 'TITLE', 'RT', 'RTC', 'RP', 'DESC', 'METADATA', 'DEFS']);
const SKIP = new Set([...NOT_TEXT, 'META', 'LINK', 'XML', 'O:P', 'TEMPLATE', 'NOSCRIPT']);

/** CSS colour → #rrggbb (or null for black and anything unreadable), read as CSS reads one (css-color.ts colorChannels). */
export function cssColor(v: string): string | null {
  // (windowtext, which Word's HTML writes, is the system's text colour: black)
  const k = colorChannels(v);
  if (!k) return null;
  const hex = '#' + k.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  return hex === '#000000' ? null : hex;
}

/** Text size from CSS, in points. */
function cssSize(v: string): number | null {
  const m = /^([\d.]+)\s*(pt|px|em|%)?$/.exec(v.trim().toLowerCase());
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0)) return null;
  return m[2] === 'px' ? n * 0.75 : m[2] === 'em' || m[2] === '%' ? null : n;
}

/** Values that CSS takes for any property (CSS Cascade 5 §7.3). */
const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i;
/** The ones of them that leave a property of the text as it is around the element. */
export const AS_AROUND = /^(?:inherit|unset|revert|revert-layer)$/i;
const LENGTH = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:%|r?em|ex|ch|cap|ic|r?lh|px|pt|pc|in|cm|mm|q|(?:[sld]?v|cq)(?:w|h|i|b|min|max))?$|^(?:calc|min|max|clamp|var)\(/i;
/** The values each property can have, as far as pasted text uses them: a browser passes over any other. */
const CSS_VALUES: Record<string, RegExp> = {
  'font-weight': /^(?:normal|bold|bolder|lighter|\d{1,4}(?:\.\d+)?)$/i,
  'font-style': /^(?:normal|italic|oblique(?:\s.*)?)$/i,
  'text-decoration': /(?:^|\s)(?:none|underline|overline|line-through|blink)(?:\s|$)/i,
  'text-decoration-line': /^(?:none|(?:(?:underline|overline|line-through|blink)\s*)+)$/i,
  'text-transform': /^(?:none|capitalize|uppercase|lowercase|full-width|full-size-kana|math-auto)(?:\s.*)?$/i,
  'white-space': /^(?:normal|nowrap|pre|pre-wrap|pre-line|break-spaces|collapse|preserve)(?:\s.*)?$/i,
  'text-align': /^(?:left|right|center|justify|start|end|match-parent|justify-all|-webkit-[a-z]+|-moz-[a-z]+)$/i,
};
/** The words font-variant and its longhand for capitals take (CSS Fonts 4 §6.11 and §6.6), those with a list in brackets by their name. */
const VARIANT = /^(?:normal|none|unicase|(?:all-)?(?:small|petite)-caps|titling-caps|(?:no-)?(?:common|discretionary|historical)-ligatures|(?:no-)?contextual|historical-forms|(?:lining|oldstyle|proportional|tabular)-nums|(?:diagonal|stacked)-fractions|ordinal|slashed-zero|jis(?:78|83|90|04)|simplified|traditional|full-width|proportional-width|ruby|sub|super|text|emoji|unicode|(?:stylistic|styleset|character-variant|swash|ornaments|annotation)\(.*\))$/i;
/** The values display has in one word (CSS Display 3 §2), and the older ones browsers still take. */
const DISPLAY = /^(?:none|contents|block|inline|run-in|flow|flow-root|table|flex|grid|grid-lanes|ruby|math|list-item|inline-(?:block|table|flex|grid|grid-lanes)|table-(?:row|header|footer|column)-group|table-(?:row|cell|column|caption)|ruby-(?:base|text)(?:-container)?|-webkit-(?:inline-)?(?:box|flex))$/i;
/** Whether display can have a value: one of its words, or one for the outside and one for the inside, and list-item beside them. */
function displayTakes(v: string): boolean {
  if (DISPLAY.test(v)) return true;
  const words = v.toLowerCase().split(/\s+/), rest = words.filter((w) => w !== 'list-item'), listed = words.length - rest.length;
  const inside = rest.filter((w) => !/^(?:block|inline|run-in)$/.test(w));
  return listed < 2 && words.length > 1 && rest.length - inside.length < 2 && inside.length < 2
    && inside.every((w) => (listed ? /^flow(?:-root)?$/ : /^(?:flow|flow-root|table|flex|grid|grid-lanes|ruby|math)$/).test(w));
}
/** A property's name or a word it has as value with its escapes as the characters they stand for (CSS Syntax 3 §4.3.7: \69 is an i); one with a string or a function is left. */
const plainWord = (v: string): string => (!v.includes('\\') || /["'(]/.test(v) ? v : v.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|([^\n]))/gi, (_m, hex: string | undefined, c: string | undefined) => {
  if (hex === undefined) return c!;
  const n = parseInt(hex, 16);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '\ufffd';
}));
const VERTICAL = /^(?:baseline|sub|super|top|text-top|middle|bottom|text-bottom)$/i;
const SIZE_WORD = /^(?:(?:xx?-|xxx-)?(?:small|large)|medium|larger|smaller)$/i;

/** A background with a picture, a function's color or one of its keywords, or a length. */
const BACKGROUND = /\(|(?:^|[\s,/])(?:none|(?:no-)?repeat(?:-[xy])?|space|round|scroll|fixed|local|left|right|top|bottom|center|cover|contain|auto|(?:border|padding|content)-box|[-+]?[\d.]+(?:%|[a-z]{1,4})?)(?=$|[\s,/])/i;

/** Whether a property can have a value (true for a property not known here). */
function cssTakes(prop: string, v: string): boolean {
  if (!v) return false;
  if (CSS_WIDE.test(v) || /^var\(/i.test(v)) return true;
  if (prop === 'color' || prop === 'background-color') return isCssColor(v);
  if (prop === 'display') return displayTakes(v);
  if (prop === 'font-variant' || prop === 'font-variant-caps') return v.length < 1000 && cssWords(v).every((w) => VARIANT.test(w));
  if (prop === 'vertical-align') return VERTICAL.test(v) || LENGTH.test(v);
  if (prop === 'font-size') return SIZE_WORD.test(v) || (LENGTH.test(v) && !v.startsWith('-'));
  if (prop === 'margin-top' || prop === 'margin-bottom') return v.toLowerCase() === 'auto' || LENGTH.test(v);
  // (the shorthand: something in it that a background can have)
  if (prop === 'background') return BACKGROUND.test(v) || v.slice(0, 500).split(/[\s,/]+/).some((w) => isCssColor(w)) || isCssColor(v);
  return CSS_VALUES[prop]?.test(v) ?? true;
}

/** Whether the next sign from `at` on, past white space, is a quote mark. */
function quoteNext(style: string, at: number): boolean {
  const next = /\s*["']/y;
  next.lastIndex = at;
  return next.test(style);
}

/** A style's declarations: parted at each ";" that is in no quotes and no brackets, a comment read as a space (CSS Syntax 3 §4 and §5). */
function declarations(style: string): string[] {
  const out: string[] = [];
  let said = '', from = 0, quote = '', deep = 0, address = 0;
  for (let i = 0; i < style.length; i++) {
    const c = style[i];
    if (c === '\\') i++;
    // (a quote mark in it is a sign of the address)
    else if (address && (c === '"' || c === "'")) continue;
    else if (quote) { if (c === quote || c === '\n') quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    // (an address in url() without quotes can have the two characters of a comment)
    else if (c === '/' && style[i + 1] === '*' && !address) {
      const end = style.indexOf('*/', i + 2);
      said += `${style.slice(from, i)} `;
      from = end < 0 ? style.length : end + 2;
      i = from - 1;
    } else if (c === '(') { deep++; if (!address && /(?:^|[^\w\-\u0080-\uffff])url$/i.test(style.slice(Math.max(0, i - 4), i)) && !quoteNext(style, i + 1)) address = deep; }
    else if (c === ')') { if (address === deep) address = 0; deep = Math.max(0, deep - 1); }
    else if (c === ';' && !deep) { out.push(said + style.slice(from, i)); said = ''; from = i + 1; }
  }
  out.push(said + style.slice(from));
  return out;
}

/** The properties `font` sets with the rest of the text's font (CSS Fonts 4 §2.7). */
const FONT_PARTS = new Set(['font-style', 'font-variant', 'font-variant-caps', 'font-weight', 'font-size', 'font-family']);

/** The words of a value, one with spaces inside its brackets, calc(1em + 2px), a single word. */
function cssWords(v: string): string[] {
  const out: string[] = [];
  let deep = 0, word = '';
  for (const c of v) {
    if (c === '(') deep++; else if (c === ')') deep = Math.max(0, deep - 1);
    if (/\s/.test(c) && !deep) { if (word) out.push(word); word = ''; } else word += c;
  }
  return word ? [...out, word] : out;
}

/** What `font: <v>` says of one of its parts ("italic small-caps bold 12pt/1.2 'Times New Roman', serif"); null where it can't be read, or is a system font's name. */
function fontPart(v: string, prop: string): string | null {
  if (CSS_WIDE.test(v)) return v;
  const isSize = (w: string): boolean => { const s = w.split('/')[0]; return SIZE_WORD.test(s) || (LENGTH.test(s) && /[^\d.+]/.test(s)); };
  const words = cssWords(v.slice(0, 1000)), at = words.findIndex(isSize);
  // (a size below nothing can't be one; nor is a variable with a size after it: what it stands for isn't known)
  if (at < 0 || words[at].startsWith('-') || (/^var\(/i.test(words[at]) && words.slice(at + 1).some(isSize))) return null;
  const [size, ...high] = words[at].split('/');
  // (the line height, with spaces about its slash or none: "12pt / 1.2 Arial")
  let from = at + 1;
  if (high.length ? !high[0] : words[from]?.startsWith('/')) from += !high.length && words[from] === '/' ? 2 : 1;
  const family = words.slice(from).join(' ');
  if (!family) return null;
  if (prop === 'font-size') return size;
  if (prop === 'font-family') return family.includes('(') ? null : family;
  const front = words.slice(0, at);
  if (prop === 'font-weight') return front.find((w) => w.toLowerCase() !== 'normal' && CSS_VALUES['font-weight'].test(w)) ?? 'normal';
  if (prop === 'font-style') return front.find((w) => /^(?:italic|oblique)$/i.test(w)) ?? 'normal';
  return front.find((w) => /^small-caps$/i.test(w)) ?? 'normal';
}

/**
 * One property of a tag's own style, without an "!important" at its end (CSS Cascade 4 §8.1: it is
 * no part of the value). Of two, the later one, or the one marked important (§6.1); one the
 * property can't have is passed over, as CSS passes over a declaration it can't read. Several `props`: the one of them that
 * counts, where one sets another's value too (background sets background-color). A part of the font is read from `font` too.
 */
export function styleDecl(el: Element, ...props: string[]): string | null {
  const s = el.getAttribute('style');
  if (!s) return null;
  let got: string | null = null, strong = false;
  const isFont = FONT_PARTS.has(props[0]);
  for (const part of declarations(s)) {
    const i = part.indexOf(':');
    const prop = i > 0 ? plainWord(part.slice(0, i).trim()).toLowerCase() : '';
    if (prop && (props.includes(prop) || (isFont && prop === 'font'))) {
      const v = part.slice(i + 1).trim();
      const mark = v.lastIndexOf('!');
      const important = mark >= 0 && v.slice(mark + 1).trim().toLowerCase() === 'important';
      const said = important ? v.slice(0, mark).trim() : v, one = isFont && prop === 'font' ? fontPart(said, props[0]) : said;
      const value = one === null ? null : plainWord(one);
      if (value === null || (strong && !important) || !cssTakes(isFont ? props[0] : prop, value)) continue;
      got = value;
      strong = important;
    }
  }
  return got;
}

/** Text pale enough to be lost on white. */
const pale = ([r, g, b]: readonly number[]): boolean => 0.299 * r + 0.587 * g + 0.114 * b > 200;
export const paleColor = (c: string): boolean => pale(colorChannels(c) ?? [0, 0, 0]);

/** The fill something has of its own, dark or pale; null for none, a see-through one, or one whose color can't be read (a picture). */
export function fillOf(e: Element): 'dark' | 'pale' | null {
  const old = e.getAttribute('bgcolor')?.trim();
  // (bgcolor's color may be written without its #)
  const image = styleDecl(e, 'background-image'), color = styleDecl(e, 'background-color', 'background') ?? (old && /^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(old) ? `#${old}` : old);
  // (a gradient lies over the color, and each is read on its own, so a long gradient can't cut off the color under it)
  return fillIn([image ?? '', color ?? '']);
}

/** `s` with what stands inside brackets blanked, the length kept: a share of the mixture is told from a percentage of a color's own (hsl(), rgb()). */
function outsideBrackets(s: string): string {
  let deep = 0, out = '';
  // bounded: one pass over the value
  for (const ch of s) {
    if (ch === ')' && deep) { deep--; out += ' '; continue; }
    out += deep || ch === '(' ? ' ' : ch;
    if (ch === '(') deep++;
  }
  return out;
}

/** A color mixed in the style (color-mix(), light-dark()) as its colors mixed by their shares; null where none of it can be read. */
function mixedColor(word: string): [number, number, number, number] | null {
  const inside = word.slice(word.indexOf('(') + 1).replace(/\)$/, '').replace(/^\s*in\s+[^,]{1,40},?/i, '');
  const parts: { c: [number, number, number, number]; share: number | null }[] = [];
  // bounded: one pass for each part of the value, which is cut to 500 characters
  for (const part of inside.split(/,(?![^()]*\))/)) {
    const share = /(\d{1,3}(?:\.\d+)?)%/.exec(outsideBrackets(part));
    const text = share ? part.slice(0, share.index) + part.slice(share.index + share[0].length) : part;
    const c = colorChannels(text.trim());
    if (c) parts.push({ c, share: share ? Number(share[1]) : null });
  }
  if (!parts.length) return null;
  // (what is left over goes evenly to the colors given no share of their own, as CSS has it; light-dark()'s two,
  // which are a theme's choice rather than a mixture, then stand for the middle of the two)
  const named = parts.reduce((t, p) => t + (p.share ?? 0), 0), rest = parts.filter((p) => p.share === null).length;
  const each = rest ? Math.max(0, 100 - named) / rest : 0;
  const shares = parts.map((p) => p.share ?? each);
  const whole = shares.reduce((t, x) => t + x, 0);
  const at = (i: number): number => (whole ? parts.reduce((t, p, k) => t + p.c[i] * shares[k], 0) / whole
    : parts.reduce((t, p) => t + p.c[i], 0) / parts.length);
  return [at(0), at(1), at(2), at(3)];
}

/** A background's layers: the parts of the value at its own level, each cut to 500 characters, up to fifty of them. */
function layers(value: string): string[] {
  // (a layer cut in the middle of a gradient is closed again, so that what it cannot read doesn't swallow the layers after it)
  const cut = (s: string): string => {
    const t = s.slice(0, 500);
    let open = 0;
    // bounded: one pass over the cut layer
    for (const ch of t) open += ch === '(' ? 1 : ch === ')' && open ? -1 : 0;
    return t + ')'.repeat(open);
  };
  const out: string[] = [];
  let deep = 0, now = '';
  // bounded: one pass over the value
  for (const ch of value) {
    if (ch === ',' && !deep) { out.push(cut(now)); now = ''; if (out.length >= 50) return out; continue; }
    deep += ch === '(' ? 1 : ch === ')' && deep ? -1 : 0;
    if (now.length < 600) now += ch;
  }
  out.push(cut(now));
  return out;
}

/** An address in a CSS value, in quotes or not. */
const ADDRESS = /url\(\s*(?:"[^"\\]*(?:\\[\s\S][^"\\]*)*"|'[^'\\]*(?:\\[\s\S][^'\\]*)*'|[^)"']*)[^)]*\)?/gi;

/**
 * Whether a CSS background is dark or pale; null with no color, or a see-through one. A gradient lies over the color: it is
 * dark where any of its colors is, and pale where all of them are; where one is see-through, the color under it says.
 */
function fillIn(background: readonly string[]): 'dark' | 'pale' | null {
  // (a picture written in the style, however long, is no color; each layer is cut on its own, so a long gradient
  // can't cut off the color under it)
  const css = background.flatMap((part) => layers(part.replace(ADDRESS, ' '))).join(', ');
  const blend: ('dark' | 'pale' | null)[] = [];
  let under: 'dark' | 'pale' | null | undefined, inBlend = 0;
  const words = /[a-z-]{0,40}\(|\)|[^\s,()/]+/gi;
  // bounded: each pass takes at least one character of css, each part of which is cut to 500
  for (let m = words.exec(css); m; m = words.exec(css)) {
    let word = m[0];
    if (word === ')') { if (inBlend) inBlend--; continue; }
    if (/gradient\($/i.test(word)) { inBlend++; continue; }
    if (word.endsWith('(')) {
      // (any other function is one word up to its own closing bracket: rgb(0 0 0 / 50%), color-mix(in srgb, white, rgb(0, 0, 0)))
      let deep = 1, end = words.lastIndex;
      // bounded: to the end of css
      for (; end < css.length && deep; end++) deep += css[end] === '(' ? 1 : css[end] === ')' ? -1 : 0;
      word = css.slice(m.index, end);
      words.lastIndex = end;
    }
    // (a color mixed in the style, which colorChannels can't read: the one most of the mixture is)
    const c = colorChannels(word) ?? (/^(?:color-mix|light-dark)\(/i.test(word) ? mixedColor(word) : null);
    if (!c) continue;
    // (one more see-through than not leaves what is behind it to go by)
    const got = c[3] < 0.5 ? null : pale(c) ? 'pale' : 'dark';
    if (inBlend) blend.push(got);
    else if (under === undefined) under = got;
  }
  if (blend.includes('dark')) return 'dark';
  return blend.length && !blend.includes(null) ? 'pale' : under ?? null;
}

/**
 * A <sup> or <sub> put on the baseline and moved from there by a length, as many web pages' style sheets have it
 * (normalize.css: vertical-align: baseline; position: relative; top: -0.5em): raised or lowered all the same.
 */
const movedByTop = (el: Element, tag: string): boolean => (tag === 'SUP' || tag === 'SUB') && styleDecl(el, 'position')?.toLowerCase() === 'relative'
  && ['top', 'bottom'].some((side) => /[1-9]/.test(styleDecl(el, side) ?? ''));

/** How many tags deep htmlToRich follows a page's tags. */
const MAX_DEPTH = 200;

/** Preformatted text's space, tab and new line as plainTextOf gives them: characters Unicode keeps out of texts (noncharacters, U+FDD0 on). */
const KEPT = { ' ': '\ufdd0', '\t': '\ufdd1', '\n': '\ufdd2' } as const;
const kept = (s: string): string => s.replace(/[\ufdd0-\ufdd2]/g, '').replace(/\r\n?/g, '\n').replace(/[ \t\n]/g, (ch) => KEPT[ch as keyof typeof KEPT]);
const unkept = (s: string): string => s.replace(/\ufdd0/g, ' ').replace(/\ufdd1/g, '\t');

/** An element its page or Word hides (display: none, or Word's mso-hide: all, in its own style; the hidden attribute): nobody saw its text when it was copied. */
const notShown = (el: Element, word: boolean): boolean => {
  const style = el.getAttribute('style') ?? '';
  const display = /display|\\/i.test(style) ? styleDecl(el, 'display') : null;
  if (display ? /^none$/i.test(display) : el.hasAttribute('hidden')) return true;
  // (beside a display that shows it, only in Word's own HTML: an e-mail's button has the two so that Outlook alone leaves it out)
  return (word || !display) && (/mso-hide|\\/i.test(style) && /^all$/i.test(styleDecl(el, 'mso-hide') ?? ''));
};
/** Take what isn't shown out of pasted HTML, before any of it is read. A table's hidden rows and cells stay, as Excel pastes those of the cells copied, so its columns stay in line. */
export function dropHidden(dom: Document): void {
  // (Word says so itself: an e-mail made for Outlook has Word's namespace too, for its buttons, and one sent on from Outlook has Word's name with "(filtered medium)")
  const made = [...dom.querySelectorAll('meta[name]')].filter((m) => /^(?:progid|generator)$/i.test(m.getAttribute('name')!)).map((m) => m.getAttribute('content') ?? '').filter((s) => /^\s*(?:Word\.Document|Microsoft Word)\b/i.test(s));
  const word = made.length > 0 && !made.some((s) => /\(filtered\s+medium\)/i.test(s));
  for (const el of dom.querySelectorAll('[style], [hidden]')) if (!/^(?:HTML|BODY|TBODY|THEAD|TFOOT|TR|TD|TH|COL|COLGROUP)$/i.test(el.tagName) && notShown(el, word)) el.remove();
}

/**
 * The text under a node, by a walk of its own (no recursion): style and script text, and Word's list markers (the text
 * between [if !supportLists] and [endif] comments, and "mso-list: ignore" spans), are left out. A line break (BR) and the
 * start and end of each block are a "\n"; the spaces in the text itself are as they were read (a new line in
 * the source of a text is one space). Preformatted text's own spaces, tabs and new lines are put out as KEPT's, to be
 * told from those that are run together.
 */
function plainTextOf(root: Node, pre = false): string {
  let out = '';
  let skipping = false;
  // (what is still to be walked: a node, or the text its closing puts out)
  const todo: (Node | string | { pre: boolean })[] = [root];
  while (todo.length) {
    const n = todo.pop()!;
    if (typeof n === 'string') { out += n; continue; }
    // (the end of a preformatted element: the text after it is as it was before)
    if ('pre' in n) { pre = n.pre; continue; }
    if (n.nodeType === 8) {
      const d = (n as Comment).data;
      if (/\[if !supportLists\]/i.test(d)) skipping = true;
      else if (/\[endif\]/i.test(d)) skipping = false;
      continue;
    }
    // (a new line in the source of a text is a space, as in the tags' own reading, unless it is preformatted; only a BR and a block's edges break)
    if (n.nodeType === 3) { if (!skipping) out += pre ? kept((n as Text).data) : (n as Text).data.replace(/[\r\n\ufdd0-\ufdd2]+/g, ' '); continue; }
    if (n.nodeType !== 1 && n !== root) continue;
    if (n.nodeType === 1 && n !== root) {
      const el = n as Element;
      const tag = el.tagName.toUpperCase();
      if (SKIP.has(tag) && tag !== 'O:P') continue;
      if (/mso-list\s*:\s*ignore/i.test(el.getAttribute('style') ?? '')) continue;
      if (tag === 'BR') { out += '\n'; continue; }
      if (BLOCKS.has(tag)) { out += '\n'; todo.push('\n'); }
      // (<pre> and text styled white-space:pre keep their new lines, as the walk of the tags keeps them)
      const ws = /white-space\s*:\s*([a-z-]+)/i.exec(el.getAttribute('style') ?? '')?.[1];
      const now = ws ? /^pre(-wrap)?$/i.test(ws) : tag === 'PRE' || pre;
      if (now !== pre) { todo.push({ pre }); pre = now; }
    }
    for (let c = n.lastChild; c; c = c.previousSibling) todo.push(c);
  }
  return out;
}

/** The mark of a style a browser writes on what it copies from a page: all the computed properties at once, this one among them. */
const COPIED = '-webkit-text-stroke-width';

/**
 * Whether an element's style is only what a browser writes on any text copied from a page (COPIED), or is
 * inside one with such a style (inCopied), here with nothing bold, slanted, underlined, raised
 * highlighted or colored. The font, size and shade of gray are the page's own,
 * and so are the colors a page gives the parts of its code (`isCode`).
 */
function asCopiedByBrowser(el: Element, isCode: boolean): boolean {
  const st = new Map((el.getAttribute('style') ?? '').split(';').map((d) => { const k = d.indexOf(':'); return [d.slice(0, Math.max(0, k)).trim().toLowerCase(), d.slice(k + 1).replace(/!important/i, '').trim().toLowerCase()]; }));
  const font = st.get('font'), isBold = (v: string): boolean => Number(v) >= 600 || /^bold/.test(v);
  const said = (k: string, ...plain: string[]) => { const v = st.get(k)?.split(' ')[0]; return v !== undefined && v !== '' && !['initial', 'inherit', 'unset', 'revert', 'revert-layer', 'none', 'normal', ...plain].includes(v); };
  // (Chrome gives a color as the page wrote it where that is oklch, its second number the chroma; a color in another form is one)
  const colored = (k: string) => {
    const v = st.get(k) ?? '', n = v.slice(v.indexOf('(') + 1).split(/[\s,/)]+/).map(Number);
    if (!v || v === 'transparent' || v === 'currentcolor' || CSS_WIDE.test(v) || (v.startsWith('oklch(') && n[1] < 0.06)) return false;
    return !/^rgba?\(/.test(v) || Math.max(n[0], n[1], n[2]) - Math.min(n[0], n[1], n[2]) > 48;
  };
  return !said('font-style') && !said('text-decoration') && !said('text-decoration-line') && !said('vertical-align', 'baseline') && !said('text-transform') && !said('font-variant-caps') && !said('font-variant') 
    && !isBold(st.get('font-weight') ?? '') && (!font || ['font-style', 'font-variant', 'font-weight'].every((k) => { const v = fontPart(font, k); return !v || CSS_WIDE.test(v) || v === 'normal' || (k === 'font-weight' && !isBold(v)); }))
    && (isCode || (!colored('color') && !colored('background-color')));
}

/** The elements a browser copied from a page with their computed style, and those inside one: each with whether it is in the page's code (<pre>, <code>). */
function inCopied(dom: Document): Map<Element, boolean> {
  const out = new Map<Element, boolean>();
  // (in the order of the page: what an element is in comes before it)
  for (const el of dom.body.querySelectorAll('*')) {
    const over = el.parentElement ? out.get(el.parentElement) : undefined;
    if (over !== undefined || (el.getAttribute('style') ?? '').toLowerCase().includes(COPIED)) out.set(el, over || el.tagName === 'PRE' || el.tagName === 'CODE');
  }
  return out;
}

/**
 * Whether copied HTML has any formatting of its own: a tag that isn't only a wrapper (b, li, td), or a style, class or alignment on one
 * (not the style a browser writes on all it copies: asCopiedByBrowser, nor the classes, <pre> and <code> of the page the text stood in).
 */
export function hasFormatting(html: string): boolean {
  const dom = new DOMParser().parseFromString(html, 'text/html'), copied = inCopied(dom);
  // (a browser marks the line break and the spaces it adds with a class of its own)
  return !!dom.querySelector('style, body *:not(span):not(p):not(div):not(br):not(meta):not(pre):not(code), [color], [face], [size], [align], [bgcolor]')
    || [...dom.querySelectorAll('pre, code, [class]:not(.Apple-interchange-newline):not(.Apple-converted-space)')].some((el) => !copied.has(el)) || [...dom.querySelectorAll('[style]')].some((el) => { const isCode = copied.get(el); return isCode === undefined || !asCopiedByBrowser(el, isCode); });
}

/**
 * Read styled text from HTML. Bold, italic, underline, subscripts, superscripts and colours
 * come with the text; with `keepFonts` its fonts and sizes do too (otherwise the text takes
 * those of the text it is pasted into). Lists come as lists, and alignment with each paragraph.
 * What isn't shown is left out, unless `hidden` keeps it (HTML a file holds, whose text must not be lost).
 */
export function htmlToRich(html: string, opts: { keepFonts?: boolean; hidden?: boolean } = {}): ClipText | null {
  const dom = pageOf(html);
  const own = dom.querySelector(`[${OWN_ATTR}]`);
  if (own) {
    try {
      // (anything on the clipboard can carry the attribute: an own copy that doesn't read as one is
      // left out, and the HTML is read as any other program's)
      const raw: unknown = JSON.parse(own.getAttribute(OWN_ATTR)!);
      const v = ownCopy(raw, 'html');
      if (v && opts.keepFonts) {
        // (read as runs are, so a size or font that isn't one is left out)
        // (one for each paragraph: no more of them are read than there are paragraphs, so that a
        // hostile list can't be expanded into memory before it is checked)
        const all = (raw as { looks?: unknown }).looks;
        const given = Array.isArray(all) ? all.slice(0, Math.min(200_000, paraCount(rt.plainText(v.runs)))) : null;
        // (only an object is spread: a long string would become a key for each character)
        const looks = given ? ownCopy({ runs: given.map((l: unknown) => ({ ...(typeof l === 'object' && l && !Array.isArray(l) ? l : {}), text: 'x' })) }, 'html')?.runs.map(({ text: _t, ...l }) => l) : undefined;
        if (looks?.length) {
          let p = 0;
          v.runs = v.runs.flatMap((r) => (r.text.match(/[^\n]*\n|[^\n]+/g) ?? []).map((text) => {
            const run = { ...looks[Math.min(p, looks.length - 1)], ...r, text };
            if (text.endsWith('\n')) p++;
            return run;
          }));
        }
      }
      if (v) return { runs: rt.normalizeRuns(v.runs), paras: fitParas(v.paras, paraCount(rt.plainText(v.runs))) };
    } catch { /* read it as HTML */ }
  }
  if (!opts.hidden) dropHidden(dom);
  const runs: TextRun[] = [];
  const paras: ParaStyle[] = [{}];
  let started = false;
  // the text so far ends a paragraph: the next text starts a new one, in `nextStyle`
  let breakWanted = false;
  let nextStyle: ParaStyle = {};
  let skipping = false;
  // a table's next cell in its row: its text starts after a tab (not a new paragraph)
  let cellTab = false;
  // how many paragraphs there were when the table row being read began: more, and its own has begun
  let rowFrom = 0;
  const listStack: ('bullet' | 'number')[] = [];
  // a list item whose text hasn't started (<li><p>…</p></li>): the paragraph that starts it is the item
  let pendingItem: ParaStyle | null = null;
  // the list items being read, innermost last: a block after an item's first paragraph carries that item on
  const openItems: ParaStyle[] = [];
  // the number of a Word list's last item at each level (Word's HTML: paragraphs with the number in front)
  const wordNums: ({ n: number; of: (SchemeLevel | undefined)[] } | undefined)[] = [];
  // how each Word list numbers the levels met in it (by its mso-list ids), and the list each item is in
  const wordLists = new Map<string, (SchemeLevel | undefined)[]>();
  const wordListOf = new Map<ParaStyle, (SchemeLevel | undefined)[]>();
  // the Start At each <ol>'s last item had (undefined: none)
  const itemAt = new WeakMap<Element, number | undefined>();
  // the number the next item of an <ol reversed> has
  const countdown = new WeakMap<Element, number>();
  // how deep the walk is in the page's tags (past the limit a tag's text is read as plain text)
  let depth = 0;
  // a line break has just been made, and no text has come since: the source's own line break
  // and indent after a <br> are not text (the next text starts at its first letter)
  let justBroke = false;

  const ensurePara = () => {
    if (!started) { paras[0] = nextStyle; started = true; }
    else if (breakWanted) {
      // (text of a list item after a block in it, <li><p>One</p>more</li>: it carries on the item, as a later paragraph of it does)
      const item = openItems[openItems.length - 1];
      if (item && !nextStyle.list) nextStyle = { ...nextStyle, list: item.list, ...(item.level !== undefined ? { level: item.level } : {}), cont: true };
      runs.push({ text: '\n' });
      paras.push(nextStyle);
    }
    breakWanted = false;
    nextStyle = {};
    pendingItem = null;
  };
  const addText = (t: string, c: Ctx) => {
    if (!t) return;
    ensurePara();
    justBroke = false;
    if (cellTab) { runs.push({ text: '\t' }); cellTab = false; }
    const r: TextRun = { text: t };
    if (c.bold) r.bold = true;
    if (c.allCaps) r.allCaps = true;
    if (c.smallCaps) r.smallCaps = true;
    if (c.italic) r.italic = true;
    if (c.underline) r.underline = true;
    if (c.strike) { r.strike = true; if (c.dstrike) r.dstrike = true; }
    // (pale text on a dark fill, a table's heading or a dark box: the fill is not pasted, and the text would not show without it)
    if (c.color && !(c.behind === 'dark' && paleColor(c.color))) r.color = c.color;
    if (c.pos === 'sub') r.sub = true;
    if (c.pos === 'sup') r.sup = true;
    if (c.link) r.link = c.link;
    if (opts.keepFonts) {
      if (c.size) r.size = Math.min(4000, Math.max(0.5, c.size));
      if (c.font && !rt.isSymbolFont(c.font)) r.font = c.font;
    }
    runs.push(r);
  };

  /**
   * A new paragraph that carries on the one above (a <br>, a line of preformatted text). A <br>'s
   * is a line break in that paragraph (Shift+Enter, `soft`), as Word reads one, so it is saved
   * back as one and copied out again as a <br>.
   */
  const lineBreak = (soft = false) => {
    const prev = started ? paras[paras.length - 1] : {};
    ensurePara();
    runs.push({ text: '\n' });
    paras.push(cleanList({ ...prev, cont: prev.list ? true : undefined, soft: soft || undefined }));
    justBroke = true;
  };

  const styleOf = (el: Element, c: Ctx): Ctx => {
    const n: Ctx = { ...c };
    const tag = el.tagName.toUpperCase();
    // (a table with a dark column counts as dark: pale text in its other columns shows on nothing else either)
    const fill = (tag === 'TABLE' && [...el.children].some((x) => (x.tagName === 'COL' || x.tagName === 'COLGROUP') && [x, ...x.children].some((y) => fillOf(y) === 'dark')) ? 'dark' : fillOf(el));
    if (fill) n.behind = fill;
    if (tag === 'PRE') n.pre = true;
    const ws = styleDecl(el, 'white-space');
    if (ws) n.pre = /^pre(-wrap)?$/i.test(ws);
    if (tag === 'B' || tag === 'STRONG') n.bold = true;
    if (tag === 'I' || tag === 'EM') n.italic = true;
    if (tag === 'U' || tag === 'INS') n.underline = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') n.strike = true;
    if (tag === 'SUB') n.pos = 'sub';
    if (tag === 'SUP') n.pos = 'sup';
    // links to web pages, e-mail and files (never scripts)
    const href = tag === 'A' ? el.getAttribute('href')?.trim() : null;
    if (href && /^(https?|ftp|mailto|file):/i.test(href)) n.link = href;
    if (/^H[1-6]$/.test(tag)) n.bold = true;
    // (CSS's words are the same in capitals)
    // (inherit and the like: as the text around it is)
    const said = (...props: string[]): string | null => { const v = styleDecl(el, ...props); return v && AS_AROUND.test(v) ? null : v; };
    // (inherit and unset take a tag's own bold or italic away again; revert leaves it)
    const asAround = (prop: string): boolean => /^(?:inherit|unset)$/i.test(styleDecl(el, prop) ?? '');
    if (asAround('font-weight')) n.bold = c.bold;
    if (asAround('font-style')) n.italic = c.italic;
    const fw = said('font-weight')?.toLowerCase();
    if (fw) n.bold = fw === 'bold' || fw === 'bolder' || Number(fw) >= 600;
    const fs = said('font-style')?.toLowerCase();
    if (fs) n.italic = fs === 'italic' || fs === 'oblique';
    // (letters shown as capitals: their own case stays in the text)
    const tt = said('text-transform')?.toLowerCase(), fv = said('font-variant', 'font-variant-caps')?.toLowerCase();
    if (tt) n.allCaps = /\buppercase\b/.test(tt) || undefined;
    if (fv) n.smallCaps = /\bsmall-caps\b/.test(fv) || undefined;
    const td = styleDecl(el, 'text-decoration') ?? styleDecl(el, 'text-decoration-line') ?? styleDecl(el, 'text-underline');
    // (a line drawn by what the text is in goes through it whatever it says itself, CSS Text Decoration 3 §2; an underline ends at "none", as programs write it)
    if (td) { n.underline = /underline|single/i.test(td) || (c.underline && !/none/i.test(td)); n.strike = /line-through/i.test(td) || c.strike; }
    // (Word's own name for a strikethrough's kind, and a double one as CSS says it)
    const through = styleDecl(el, 'text-line-through')?.toLowerCase();
    if (through && through !== 'none' && !AS_AROUND.test(through)) n.strike = true;
    if (through === 'double' || (((td && /line-through/i.test(td)) || (n.strike && !c.strike)) && /\bdouble\b/i.test(styleDecl(el, 'text-decoration-style') ?? td ?? ''))) n.dstrike = true;
    const va = styleDecl(el, 'vertical-align')?.toLowerCase();
    if (va) n.pos = va === 'sub' ? 'sub' : va === 'super' ? 'sup' : va === 'baseline' && !movedByTop(el, tag) ? undefined : n.pos;
    const col = styleDecl(el, 'color') ?? (tag === 'FONT' ? el.getAttribute('color') : null);
    // (a value CSS can't read, or one that says the text around it, leaves the color it has)
    if (col && isCssColor(col.trim()) && !/^(?:inherit|unset|revert|currentcolor|none)$/i.test(col.trim())) { const v = cssColor(col); if (v) n.color = v; else delete n.color; }
    const size = styleDecl(el, 'font-size');
    if (size) { const v = cssSize(size); if (v) n.size = v; }
    const face = said('font-family') ?? (tag === 'FONT' ? el.getAttribute('face') : null);
    if (face && !/^initial$/i.test(face)) n.font = face.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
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
      // (a level is 0 to 8, as a list has nine)
      if (listStack.length > 1) p.level = Math.min(8, listStack.length - 1);
      // (an item with its own number, <li value="7">, or the first of a list that starts above 1,
      // <ol start="3">, keeps that number; read as a browser reads them, digits only)
      if (p.list === 'number') {
        const ol = el.parentElement;
        const value = listNumber(el.getAttribute('value'));
        const start = value === null && ol?.tagName === 'OL' ? listNumber(ol.getAttribute('start')) : null;
        let first = false;
        if (ol?.tagName === 'OL') { let c = ol.firstElementChild; while (c && c.tagName !== 'LI') c = c.nextElementSibling; first = c === el; }
        // (a list numbered down, <ol reversed>: from its start, or from how many items it has, to 1; not below 0, which a list here can't show)
        const down = ol?.tagName === 'OL' && ol.hasAttribute('reversed') ? Math.max(0, value ?? (countdown.has(ol) ? countdown.get(ol)! - 1 : start ?? [...ol.children].filter((x) => x.tagName === 'LI').length)) : null;
        if (down !== null) countdown.set(ol!, down);
        const n = down ?? value ?? (first ? start : null);
        const at = n !== null && (value !== null || down !== null || n !== 1) ? n : undefined;
        if (at !== undefined) p.startAt = at;
        // (a list that comes right after another numbered list is a list of its own, as a browser shows it: it begins again, at its own number)
        // (the last item at this level or above: a nested bullet at the end of the list above doesn't hide it)
        let last: ParaStyle | undefined;
        if (started) for (let i = paras.length - 1; i >= 0; i--) if ((paras[i].level ?? 0) <= (p.level ?? 0)) { last = paras[i]; break; }
        // (not the first list inside an item of another: there the item above already starts it)
        const nested = !ol?.previousElementSibling && ol?.parentElement?.tagName === 'LI';
        if (first && last?.list === 'number' && !nested) p.restart = true;
        // (an item with its own number begins again at the number the item before had: <li value=3> twice is 3, 3; one that only goes on, 3 then 4, needs no restart)
        else if (at !== undefined && (value !== null || down !== null) && ol && itemAt.get(ol) === at) p.restart = true;
        if (ol) itemAt.set(ol, at);
      }
    } else if (msoList) {
      // a Word list item: its level is in the style, its kind in the number or bullet in front
      const mark = wordMarker(el), marker = mark?.text ?? null;
      p.list = marker !== null && /^(?:\(?[0-9a-zA-Z]{1,15}[.)]|\[(?:\d{1,5}|[a-zA-Z]|[ivxlc]{1,15}|[IVXLC]{1,15})\]$)/.test(marker) ? 'number' : 'bullet';
      // (a level is 0 to 8, as a list has nine: a long run of digits is no length to size the counts by)
      const level = Math.min(8, Number(msoList[1]) - 1);
      if (level > 0) p.level = level;
      const at = Math.max(0, level);
      // (its own bullet, in the font Word gives it, when it isn't the level's usual one)
      const sign = p.list === 'bullet' && mark ? wordBullet(el, mark) : undefined;
      if (sign && sign !== defaultBullet(at)) p.bullet = sign;
      const before = wordNums[at];
      const key = (styleDecl(el, 'mso-list') ?? '').toLowerCase().replace(/\blevel\d+/, '').replace(/\s+/g, ' ');
      const got = p.list === 'number' ? wordNumber(marker ?? '', at, wordLists.get(key)?.[at]) : null;
      // (letters in square brackets that are no Roman number, [lvx]: a mark, not a number)
      if (!got && marker?.startsWith('[')) p.list = 'bullet';
      if (got) {
        // (its look, A. or c) say, is its list's at that level; a list is one until a level of it is numbered another way)
        let of = wordLists.get(key);
        if (!of || (of[at] && got.look && !sameLook(of[at]!, got.look))) wordLists.set(key, of = []);
        if (got.look) of[at] = got.look;
        wordListOf.set(p, of);
        // (a number other than the one after the item before, "3." first: the list starts or starts again there)
        if (got.n !== (before ? before.n + 1 : 1) || (before && before.of !== of)) {
          p.startAt = got.n;
          // (the same number again, "3." after "3.": the list begins again there)
          if (before !== undefined) p.restart = true;
        }
        wordNums[at] = { n: got.n, of };
        wordNums.length = at + 1;
      } else wordNums.length = at;
    } else if (tag === 'LI') p.list = 'bullet';
    return p;
  };

  /** The first of a node and those after it beside it that is a line break or has text, kept for each node passed: thousands of empty tags in a row are gone through once. */
  const firstWith = (kept: WeakMap<Node, { at: Node | null }>, comments: boolean) => (n: Node | null): Node | null => {
    const passed: Node[] = [];
    let s = n, got: { at: Node | null } | undefined;
    for (; s; s = s.nextSibling) {
      got = kept.get(s);
      if (got) break;
      passed.push(s);
      if (s.nodeName === 'BR' || ((comments || s.nodeType !== 8) && (s.textContent ?? '').trim())) { got = { at: s }; break; }
    }
    got ??= { at: null };
    for (const x of passed) kept.set(x, got);
    return got.at;
  };
  const withText = firstWith(new WeakMap(), true), shownText = firstWith(new WeakMap(), false);
  /** Is there text after this node in its block (a line break at the very end of a paragraph shows nothing)? */
  const textAfter = (n: Node): boolean => {
    if (withText(n.nextSibling)) return true;
    const up = n.parentElement;
    return !!up && !BLOCKS.has(up.tagName.toUpperCase()) && textAfter(up);
  };

  /** Whether an element keeps its text's spaces and line breaks (<pre>, or white-space: pre on it or round it). */
  const keepsSpaces = (el: Element | null): boolean => {
    for (let e = el; e; e = e.parentElement) {
      const ws = styleDecl(e, 'white-space');
      if (ws) return /^pre(-wrap)?$/i.test(ws);
      if (e.tagName.toUpperCase() === 'PRE') return true;
    }
    return false;
  };
  const isBlock = (n: Node | null): boolean => !!n && n.nodeType === 1 && BLOCKS.has((n as Element).tagName.toUpperCase());
  /** Whether a text stands right before or after a block. */
  const besideBlock = (n: Node): boolean => isBlock(n.previousSibling) || isBlock(n.nextSibling);
  /**
   * A comment, spaces, what isn't shown (a style), or tags with nothing else in them, but not a picture, a line break or a tab that is kept as text.
   * `left`: how many more nodes are read (a tag round more than that is taken to hold something).
   */
  const nothing = (n: Node, left: { n: number }): boolean => {
    const todo = [n];
    for (let x = todo.pop(); x; x = todo.pop()) {
      if (--left.n < 0) return false;
      const tag = x.nodeName.toUpperCase(), text = x.nodeType === 3 ? x.nodeValue ?? '' : '';
      // (a line break kept as text in a tag of its own is a line; one beside a block, or right in the preformatted block after its last tag, is only the source's layout)
      if (text.trim() || (/[\t\r\n]/.test(text) && keepsSpaces(x.parentElement) && (/^[^\r\n]*\t/.test(text) || !(besideBlock(x) || isBlock(x.parentElement))))) return false;
      if (x.nodeType !== 1 || (SKIP.has(tag) && tag !== 'O:P')) continue;
      if (/mso-tab-count\s*:/i.test((x as Element).getAttribute('style') ?? '')) return false;
      if (BLOCKS.has(tag) || /^(TD|TH|BR|HR|IMG|SVG|INPUT|CANVAS|OBJECT|EMBED|VIDEO|IFRAME)$/.test(tag)) return false;
      for (let c = x.firstChild, m = 0; c && m <= left.n; c = c.nextSibling, m++) todo.push(c);
    }
    return true;
  };

  /** Does the block this node is in end right after it, or another block start there? */
  const blockEnds = (n: Node): boolean => {
    const block = (x: Node | null) => x?.nodeType === 1 && (BLOCKS.has(x.nodeName.toUpperCase()) || /^(TD|TH|BODY)$/i.test(x.nodeName));
    const left = { n: 200 };
    for (let at: Node | null = n; at; at = at.parentNode) {
      if (at !== n && block(at)) return true;
      let s = at.nextSibling;
      // (past spaces, a comment, as the clipboard's EndFragment, and tags with nothing in them; not past more than a page has, as a made-up one could)
      while (s && nothing(s, left)) s = s.nextSibling; // bounded: `left` runs out
      if (s) return block(s);
    }
    return true;
  };

  /** Is a block (a paragraph, a list) the next thing with something in it after this node, or does the block it is in end there? */
  const blockNext = (n: Node): boolean => {
    for (let at: Node | null = n; at; at = at.parentNode) {
      if (at !== n && at.nodeType === 1 && BLOCKS.has((at as Element).tagName.toUpperCase())) return true;
      const s = shownText(at.nextSibling);
      if (!s) continue;
      if (s.nodeName === 'BR') return false;
      // (a tag that starts with a block)
      let k: Node | null = s;
      while (k && k.nodeType === 1 && !BLOCKS.has((k as Element).tagName.toUpperCase())) k = shownText(k.firstChild);
      return k?.nodeType === 1;
    }
    return true;
  };

  const walk = (node: Node, c: Ctx) => {
    if (depth >= MAX_DEPTH) {
      // (a page nested thousands deep: its text is read without its tags, not by a recursion that would run out of stack)
      // (each line, from a break or a block's start or end, as a line of its own)
      if (skipping) return;
      let first = true, pending = false, emitted = false;
      // (preformatted text's new lines are lines, blank ones too)
      const add = (t: string) => t.split(KEPT['\n']).forEach((x, i) => { if (i > 0) lineBreak(); if (x) addText(unkept(x), c); });
      const lines = plainTextOf(node, c.pre).split('\n');
      for (const [i, line] of lines.entries()) {
        // (preformatted text's last new line ends its line, and starts none where a block ends or nothing follows)
        const own = line.endsWith(KEPT['\n']) && (i < lines.length - 1 || !textAfter(node)) ? line.slice(0, -1) : line;
        const t = own.replace(/[\r\t ]+/g, ' ').replace(/\u00a0/g, ' ');
        if (!first) pending = true;
        first = false;
        if (!t.trim()) continue;
        // (a break at the start, or between empty lines, still breaks the line: "One<span><br>Two</span>" is two lines)
        if (pending) { if (started && !breakWanted) lineBreak(); add(t.replace(/^ +/, '')); } else add(started && !breakWanted ? t : t.replace(/^ +/, ''));
        pending = false;
        emitted = true;
      }
      // (a break or the end of a block after the last line, or a tag with nothing but one: the next text starts a line of its own, in the same list item)
      if (pending && started && !breakWanted) { if (blockNext(node)) breakWanted = emitted || breakWanted; else if ((emitted || !cellTab) && textAfter(node)) lineBreak(); }
      return;
    }
    depth++;
    try { walkIn(node, c); } finally { depth--; }
  };
  const walkIn = (node: Node, c: Ctx) => {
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
          if (besideBlock(ch) && !raw.trim() && raw.includes('\n')) continue;
          // (the end of the text's own tag is not: <pre><span>a\n</span><span>b</span></pre>, as colored code is)
          if (raw.endsWith('\n') && blockEnds(ch)) raw = raw.replace(/\n$/, '');
          if (isBlock(ch.previousSibling)) raw = raw.replace(/^\n/, '');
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
        lineBreak(true);
        continue;
      }
      // a tab as Word writes it (the spaces inside it are only for programs that don't know it)
      const tabs = /mso-tab-count\s*:\s*(\d+)/i.exec(el.getAttribute('style') ?? '');
      if (tabs) { addText('\t'.repeat(Math.max(1, Math.min(Number(tabs[1]), 50))), c); continue; }
      const cc = styleOf(el, c);
      if ((tag === 'TD' || tag === 'TH') && el.previousElementSibling) {
        // an empty cell before this one still takes its tab, and the first one the row's own line
        if (cellTab) { ensurePara(); runs.push({ text: '\t' }); }
        else if (!started || paras.length === rowFrom) ensurePara();
        cellTab = true;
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
        // (a paragraph outside any list ends a Word list: the next one counts from 1 again)
        if (!p.list && !pendingItem && /^(P|DIV|H[1-6])$/.test(tag)) wordNums.length = 0;
        // (a paragraph that starts a list item, <li><p>…</p></li>, is that item)
        if (tag !== 'LI' && pendingItem) {
          const item = pendingItem;
          if (!p.list) { p.list = item.list; if (item.level !== undefined) p.level = item.level; if (item.startAt !== undefined) p.startAt = item.startAt; if (item.restart) p.restart = true; }
        } else if (tag !== 'LI' && !p.list && openItems.length) {
          // (a later paragraph of the same item, <li><p>One</p><p>more</p></li>: it carries on the item, with no number of its own, as a
          // browser shows it, so the next item goes on counting rather than starting again)
          const item = openItems[openItems.length - 1];
          p.list = item.list;
          if (item.level !== undefined) p.level = item.level;
          p.cont = true;
        }
        if (tag === 'LI') pendingItem = p.list ? p : null;
        if (tag === 'LI' && p.list) openItems.push(p);
        const outerRow = rowFrom;
        if (tag === 'TR') { cellTab = false; rowFrom = started ? paras.length : 0; }
        // (a paragraph that starts a table's cell carries on the row's line)
        breakWanted = started && !cellTab;
        nextStyle = p;
        const before = runs.length;
        try { walk(el, cc); } finally { if (tag === 'LI' && p.list) openItems.pop(); if (tag === 'TR') rowFrom = outerRow; }
        if (tag === 'LI') pendingItem = null;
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
  const page = dom.body ? fillOf(dom.body) ?? fillOf(dom.documentElement) : null;
  walk(dom.body ?? dom.documentElement, page ? { behind: page } : {});
  // (once every level of a list is met: its items get the scheme that numbers them so)
  let scheme: string | undefined;
  for (const p of paras) {
    const of = wordListOf.get(p);
    if (of) scheme = wordScheme(of);
    if (scheme && p.list === 'number' && (of || p.cont)) p.scheme = scheme;
  }
  const clean = trimParagraphEnds(runs);
  // (nothing but the line breaks and tabs between empty cells)
  if (!/[^\n\t]/.test(rt.plainText(clean))) return null;
  return { runs: clean, paras: fitParas(paras, paraCount(rt.plainText(clean))) };
}

const cleanList = (p: ParaStyle): ParaStyle => {
  const o: ParaStyle = { ...p };
  for (const k of Object.keys(o) as (keyof ParaStyle)[]) if (o[k] === undefined) delete o[k];
  return o;
};

const sameLook = (a: SchemeLevel, b: SchemeLevel): boolean => a.fmt === b.fmt && a.text === b.text;

/**
 * The number in front of a Word list item (3., c), (iv)) and how its level (0 to 8) is numbered; null when it is none. A letter that is a roman number too
 * (i, v, c) is what the list has at that level; else i, ii and iii are Roman (few lists start at their ninth letter), at any level; else it is what the
 * usual 1. a. i. has at that level; else a letter, but for those of two letters or more. `look` is null for a number with more after it (1.1.), which is counted by its first number only.
 */
function wordNumber(marker: string, level: number, was: SchemeLevel | undefined): { n: number; look: SchemeLevel | null } | null {
  const m = /^([([]?)(\d{1,5}|[a-z]{1,15}|[A-Z]{1,15})([.)\]])(.*)$/s.exec(marker);
  if (!m || (m[1] === '[') !== (m[3] === ']')) return null;
  const [, open, s, close, rest] = m;
  const look = (fmt: NumFormat): SchemeLevel | null => (rest.trim() || (open === '(' && close !== ')') ? null : { fmt, text: `${open}%${level + 1}${close}` });
  if (/^\d/.test(s)) return { n: Number(s), look: look('decimal') };
  const low = s.toLowerCase(), upper = s !== low;
  const kinds: { n: number; fmt: NumFormat }[] = [];
  // (a, b … z, then aa, bb … as Word goes on)
  if ([...low].every((c) => c === low[0])) kinds.push({ n: 26 * (low.length - 1) + low.charCodeAt(0) - 96, fmt: upper ? 'upperLetter' : 'lowerLetter' });
  const r = romanValue(low);
  if (r) kinds.push({ n: r, fmt: upper ? 'upperRoman' : 'lowerRoman' });
  if (!kinds.length) return null;
  const usual = LIST_SCHEMES[0].levels[level].fmt;
  const pick = kinds.find((k) => k.fmt === was?.fmt) ?? (/^i+$/.test(low) && r ? kinds[kinds.length - 1] : undefined) ?? kinds.find((k) => k.fmt === usual) ?? (low === 'i' || low.length > 1 ? kinds[kinds.length - 1] : kinds[0]);
  return { n: pick.n, look: look(pick.fmt) };
}

/** A roman number in small letters, as numbered lists write them; 0 for anything else. */
function romanValue(s: string): number {
  const of: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const v = of[s[i]];
    if (!v) return 0;
    n += v < (of[s[i + 1]] ?? 0) ? -v : v;
  }
  return n > 0 && formatNumber(n, 'lowerRoman') === s ? n : 0;
}

/** The numbering scheme of a Word list with these levels: the usual 1. a. i. (undefined), one of the library's, or its own. */
function wordScheme(levels: (SchemeLevel | undefined)[]): string | undefined {
  const fits = LIST_SCHEMES.find((s) => levels.every((l, i) => !l || sameLook(l, s.levels[i])));
  return (fits ? fits.id : ownSchemeId(LIST_SCHEMES[0].levels.map((_l, i) => levels[i]))) || undefined;
}

/** The bullet or number Word writes in front of a list item (null if it has none). */
/** A list's number as HTML reads one (an optional sign and digits; anything else is no number), within what Word can keep. */
function listNumber(v: string | null): number | null {
  const m = /^\s*([+-]?\d{1,9})/.exec(v ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 32767 ? n : null;
}

/** The font of the number or bullet in front of a Word list item, from the element that says it: what is said nearest to it. */
function markerFont(el: Element, at: Element | null): string | undefined {
  for (let e = at; e && e !== el.parentElement; e = e.parentElement) { // bounded: up to the item
    const font = styleDecl(e, 'font-family');
    if (font) return font;
  }
  return undefined;
}

/** The bullet of a Word list item, from its mark: one sign, never a letter or digit (the start of a number that isn't read, Step 1 or 1:), nor a sign that is a font's letter when no font is said. */
function wordBullet(el: Element, { text, at }: { text: string; at: Element | null }): string | undefined {
  if ([...text].length !== 1) return undefined;
  const font = markerFont(el, at), sign = bulletIn(text, font);
  return !sign || /[\p{L}\p{N}]/u.test(sign) || (!font && /[·§]/.test(sign)) ? undefined : sign;
}

function wordMarker(el: Element): { text: string; at: Element | null } | null {
  const ign = el.querySelector('[style*="mso-list:Ignore" i], [style*="mso-list: Ignore" i]');
  if (ign) return { text: (ign.textContent ?? '').replace(/ /g, ' ').trim(), at: ign };
  // older Word: the marker sits between the supportLists comments
  let inside = false, out = '', at: Element | null = null;
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 8) {
        const d = (c as Comment).data;
        if (/\[if !supportLists\]/i.test(d)) inside = true;
        else if (/\[endif\]/i.test(d)) inside = false;
      } else if (c.nodeType === 3 && inside) {
        if (!at && (c as Text).data.trim()) at = c.parentElement;
        out += (c as Text).data;
      }
      else walk(c);
    }
  };
  walk(el);
  out = out.replace(/ /g, ' ').trim();
  return out ? { text: out, at } : null;
}

/** Take spaces off the ends of each paragraph. */
function trimParagraphEnds(runs: TextRun[]): TextRun[] {
  const out = runs.map((r) => ({ ...r }));
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    const next = out[i + 1];
    if (!next || next.text.startsWith('\n')) r.text = trimEndSpaces(r.text);
    // (a run of spaces is matched whole and dropped when a line break follows it: ` +\n` would retry from each space of a long run)
    r.text = r.text.replace(/ +/g, (run: string, at: number, all: string) => (all[at + run.length] === '\n' ? '' : run));
  }
  return rt.normalizeRuns(out);
}

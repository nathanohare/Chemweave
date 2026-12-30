// Links in text: to web pages, DOIs, e-mail addresses, files, and places in the same file. A
// link is a run attribute (TextRun.link) holding where it goes, so it is cut, pasted, undone
// and saved with the text like any other formatting; a sheet's cell has its own (Cell.link).
//
// Where a link goes, as kept:
//   https://…, http://…, ftp://…   a web page (a DOI is kept as https://doi.org/…)
//   mailto:…                       an e-mail address
//   file:///… or a plain path      a file on this computer (or a path next to the file)
//   #name                          a bookmark in this document
//   #slide=7, #next, #prev, #first, #last, #return, #end   a slide in this deck (by its id), or one of the show's own jumps
//   #grid, #look, #key=3           the slide picker, looking round a Canvas slide, a look at one of its keyframes
//   #Sheet1!A1                     a cell in this workbook
// Pure functions: no screen, no files, so every rule can be tested on its own.

import type { TextRun } from './model';
import { BLANK_START } from './text/invisible';
import * as rt from './richtext';
import { quoteSheet } from './sheet/refs';
import { parseFormula, type Node } from './sheet/formula';
import { caretPos, offsetAt, type TextLayout } from './text/layout';

/** The colour Word, PowerPoint and Excel give links (their Hyperlink style). */
export const LINK_COLOUR = '#0563c1';

export type LinkKind = 'web' | 'doi' | 'mail' | 'file' | 'place';

const DOI_HOST = /^https?:\/\/(dx\.)?doi\.org\//i;
/** A DOI on its own: 10., a registrant code, a slash, then anything but spaces. */
const BARE_DOI = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;

export function linkKind(link: string): LinkKind {
  if (link.startsWith('#')) return 'place';
  if (DOI_HOST.test(link)) return 'doi';
  if (/^mailto:/i.test(link)) return 'mail';
  if (/^(https?|ftp):\/\//i.test(link)) return 'web';
  return 'file';
}

/** The DOI a link goes to, if it is one (10.1021/…). */
export function doiOf(link: string): string | null {
  const m = BARE_DOI.exec(link.trim());
  return m ? m[1] : null;
}

/**
 * File name endings that are never the end of a web address, so handout.pdf typed on its own is a
 * file. An ending that is also a domain (a top-level domain in IANA's Root Zone Database) is
 * ambiguous:
 * - a country's (.md, .pl, .py, .rs, .sh, .ai, .ps) and .xyz are left out, as whole web sites are
 *   typed bare under them; such a file can be given with ./ before it, or with its folder;
 * - .zip and .mov are in: far more files are named so than web sites, and one of those can be
 *   given with https:// before it. So are Word's old templates' .dot and OpenDocument's .ott,
 *   which almost no site uses; .pub and .one are left out, as many sites do.
 */
const FILE_ENDINGS = new Set((
  'pdf doc docx docm dot dotx dotm rtf odt ott pages txt csv tsv xls xlsx xlsm xlsb xlt xltx xltm ods numbers dat mdb accdb '
  + 'ppt pptx pptm pps ppsx ppsm pot potx potm odp key vsd vsdx msg eml htm html xhtml mht mhtml xml json yaml yml log tex bib ris enl epub '
  + 'png jpg jpeg gif bmp tif tiff webp svg emf wmf eps heic ico psd indd mp4 m4v mov avi wmv webm mkv mpg mpeg mp3 m4a wav wma flac ogg aac '
  + 'zip 7z rar gz tar tgz bz2 iso dmg exe msi bat cmd lnk '
  + 'cdx cdxml cds mol sdf rxn rdf mrv ket cml smi cif pdb jdx dx jcamp mnova fid mzml hkl raw wiff gjf fchk opj opju pzfx chemsi ipynb').split(' '));

/** Is this a plain file name (handout.pdf), not a web site's? One with a folder or site before it is not looked at. */
const plainFileName = (s: string): boolean => {
  const dot = s.lastIndexOf('.');
  return dot > 0 && !s.includes('/') && FILE_ENDINGS.has(s.slice(dot + 1).toLowerCase());
};

/** A web address typed without https:// or www.: example.org, example.org/page. */
const BARE_SITE = /^[\w-]+(\.[\w-]+)+(\/\S*)?$/;
/** Whether what is before the first slash can be a site's name: its last part has letters only (or is xn--…), or it is an IP address. (results.v2/handout.pdf is a folder's.) */
const siteName = (s: string): boolean => {
  const name = s.split('/')[0], last = name.slice(name.lastIndexOf('.') + 1);
  return /^([a-z]{2,}|xn--[a-z0-9-]+)$/i.test(last) || /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
};

/**
 * Where a link goes, from what was typed in the link window or found in the text: a DOI in any
 * of its usual forms becomes its https://doi.org/ address, www.… gets https://, an e-mail
 * address gets mailto:, and a Windows or Unix path, or a file's name (handout.pdf), stays a path.
 * Picked as a web page (`kind`), it is one whatever its ending. Null for nothing usable.
 */
export function normalizeLink(typed: string, kind?: LinkKind): string | null {
  let s = typed.trim();
  if (!s) return null;
  if (kind === 'place') return s.startsWith('#') ? s : `#${s}`;
  // (a file's name may start with a space, kept as typed: only the end is trimmed; a path in
  // quotes, as Copy as Path gives it, is what is inside them, with spaces around them dropped)
  if (kind === 'file') {
    const q = /^"(.*)"$/.exec(s);
    if (q) return q[1].trim() ? q[1] : null;
    // (nothing but characters that show as nothing is no file: the set followLink reads past,
    // invisible.ts BLANK_START)
    if (!s.replace(BLANK_START, '')) return null;
    // (the plain spaces typed right before it: a tab or line break before them is no part of a name)
    // (counted back from the name, not found with / *$/, which tries every start in a long run of
    // spaces that ends in a tab)
    const before = typed.slice(0, typed.indexOf(s));
    let i = before.length;
    while (i > 0 && before[i - 1] === ' ') i--;
    return before.slice(i) + s;
  }
  const doi = doiOf(s);
  if (doi) return `https://doi.org/${doi}`;
  if (kind === 'doi') return /^10\./.test(s) ? `https://doi.org/${s}` : null;
  if (kind === 'mail' || (!/^\w+:/.test(s) && mailLike(s))) return /^mailto:/i.test(s) ? s : `mailto:${s}`;
  if (s.startsWith('#')) return s;
  if (/^www\./i.test(s)) return `https://${s}`;
  if (/^[a-z][\w+.-]*:\/\//i.test(s) || /^mailto:/i.test(s)) return s;
  // a path: C:\…, \\server\…, /…, ~/…, ./… or ../…
  if (/^([a-z]:[\\/]|\\\\|\/|~\/|\.\.?[\\/])/i.test(s)) return s;
  if (kind === 'web' || (BARE_SITE.test(s) && siteName(s) && !plainFileName(s))) return `https://${s}`;
  return s;
}

/**
 * Where a link goes, from a box for a web page or a file (Action Settings) that showed `was`: left
 * as it is when the box wasn't changed (a file's link read from PowerPoint), else what was typed. A
 * file's name changed to another with the same ending is still a file's (not example.org/notes.md, a site's), and a path in quotes, as
 * Copy as Path gives it, is what is inside them.
 */
export function retypedLink(typed: string, was: string): string | null {
  const s = typed.trim();
  if (was && s === was.trim()) return was;
  if (/^".*"$/.test(s)) return normalizeLink(s, 'file');
  const ending = (x: string) => (x.includes('.') ? x.slice(x.lastIndexOf('.') + 1).toLowerCase() : '');
  if (was && linkKind(was) === 'file' && ending(s) && ending(s) === ending(was.trim()) && BARE_SITE.test(s) && !(s.includes('/') && siteName(s)) && !/^www\./i.test(s) && !doiOf(s)) return s;
  return normalizeLink(typed);
}

/** A link as people read it: the DOI, the address without mailto:, the file's path. */
export function describeLink(link: string, places?: (place: string) => string | null): string {
  const doi = doiOf(link);
  if (doi) return `DOI ${doi}`;
  if (/^mailto:/i.test(link)) return link.slice(7);
  if (link.startsWith('#')) return places?.(link) ?? link.slice(1);
  if (/^file:/i.test(link)) return filePath(link);
  const { file, place } = splitPlace(link);
  return place ? `${file}#${place}` : file;
}

/**
 * A file link's path on this computer: file:///C:/x.pdf and file:/C:/x.pdf → C:/x.pdf;
 * file:/home/x.pdf, with one slash, → /home/x.pdf; file://server/share/x.pdf (a host other than
 * localhost) → //server/share/x.pdf, a network path; file:\\server\share and file:/\\server\share
 * → \\server\share; file:C:/x.pdf → C:/x.pdf; file:x.pdf, with no slash, → x.pdf, beside the file.
 */
export function filePath(link: string): string {
  if (!/^file:/i.test(link)) return link;
  let p = link.slice(5);
  if (p.startsWith('//')) {
    // file://host/path: no host (file:///…) or localhost is this computer; another is a network path
    const rest = p.slice(2);
    const host = /^[^/\\]*/.exec(rest)![0];
    if (!host || /^localhost$/i.test(host)) p = rest.slice(host.length);
    // (file://C:/x.pdf, as some programs write it: the "host" is the drive)
    else if (/^[a-z]:$/i.test(host)) p = rest;
    else p = `//${rest}`;
  }
  try { p = decodeURIComponent(p); } catch { /* left as written */ }
  // file:///C:/… is C:/… on Windows; file:/\\server\share is \\server\share
  if (/^\/([a-z]:|\\\\)/i.test(p)) p = p.slice(1);
  return p;
}

/**
 * Whether text is written as an e-mail address: one @, text before it, and after it a name with a
 * point inside it, none of them spaces or slashes. (Read by hand: the regular expression for it,
 * /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/, tries every point of a long run of them before it fails.)
 */
function mailLike(s: string): boolean {
  const at = s.indexOf('@');
  if (at <= 0 || s.indexOf('@', at + 1) >= 0 || /[\s/]/.test(s)) return false;
  const host = s.slice(at + 1);
  return host.length >= 3 && host.slice(1, -1).includes('.');
}

/**
 * `word` without the punctuation after it (a full stop ends the sentence, not the link), counted back from its end.
 * A closing bracket with its opening one before it in the word is part of the address (…/wiki/Mercury_(element)).
 */
function withoutTrailingPunctuation(word: string): string {
  const open = { ')': 0, ']': 0 };
  /** Where the closing brackets with an opening one before them are. */
  const paired = new Set<number>();
  for (let k = 0; k < word.length; k++) {
    const c = word[k];
    if (c === '(') open[')']++;
    else if (c === '[') open[']']++;
    else if ((c === ')' || c === ']') && open[c] > 0) { open[c]--; paired.add(k); }
  }
  let i = word.length;
  while (i > 0 && '.,;:!?)]>\'"’”）］｝＞」』〉》'.includes(word[i - 1]) && !paired.has(i - 1)) i--;
  return word.slice(0, i);
}

/** Text that a word processor turns into a link once it is typed (Word's AutoFormat as You Type). */
export function typedLink(word: string): string | null {
  const w = withoutTrailingPunctuation(word);
  if (w.length < 4) return null;
  if (/^(https?|ftp):\/\/[^\s/$.?#].\S*$/i.test(w)) return w;
  if (/^www\.[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(w)) return `https://${w}`;
  if (/^doi:10\.\d{4,9}\/\S+$/i.test(w)) return `https://doi.org/${doiOf(w)}`;
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(w) && !/^\d/.test(w)) return `mailto:${w}`;
  return null;
}

/** The length of a typed link's text, without the punctuation after it (a full stop ends the sentence, not the link). */
export function typedLinkLength(word: string): number {
  return withoutTrailingPunctuation(word).length;
}

// ------------------------------------------------------------------ links in runs

export interface LinkSpan { start: number; end: number; link: string }

/** A place in the file a link can go to, as the link window lists it. */
export interface LinkPlace {
  /** The link that goes there (#name, #slide=3, #Sheet1!A1); empty for a heading of the list. */
  link: string;
  label: string;
  /** Indent in the list (levels of headings). */
  depth?: number;
}

/** Every link in the runs, each stretch of text with one link as one span. */
export function linkSpans(runs: TextRun[]): LinkSpan[] {
  const out: LinkSpan[] = [];
  let at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    if (r.link) {
      const last = out[out.length - 1];
      if (last && last.end === at && last.link === r.link) last.end = end;
      else out.push({ start: at, end, link: r.link });
    }
    at = end;
  }
  return out;
}

/**
 * The link at a place in the text: under the selection's first character, or with nothing
 * selected, the link the caret is inside or next to (just after a link counts, as in Word).
 */
export function linkAt(runs: TextRun[], start: number, end = start): LinkSpan | null {
  const spans = linkSpans(runs);
  if (end > start) return spans.find((s) => s.start <= start && s.end > start) ?? spans.find((s) => s.start < end && s.end > start) ?? null;
  return spans.find((s) => s.start < start && s.end > start) ?? spans.find((s) => s.end === start) ?? spans.find((s) => s.start === start) ?? null;
}

/** The link of the character at an offset (not the caret's neighbour: the character itself). */
export function linkOfChar(runs: TextRun[], i: number): string | undefined {
  let at = 0;
  for (const r of runs) {
    if (i < at + r.text.length) return r.link;
    at += r.text.length;
  }
  return undefined;
}

/** The look a link takes (Word's Hyperlink style: blue, underlined). */
export const LINK_LOOK: Partial<rt.RunStyle> = { color: LINK_COLOUR, underline: true };

/**
 * Make the text between two offsets a link, in the link look; `text` replaces it first (the
 * link window's "Text to display"), keeping the look of the text it replaces.
 */
export function setLink(runs: TextRun[], start: number, end: number, link: string, text?: string): { runs: TextRun[]; end: number } {
  let out = runs;
  if (text !== undefined && text !== rt.plainText(runs).slice(start, end)) {
    const style = rt.typingStyle(runs, start, end, {});
    out = rt.replaceRange(out, start, end, text ? [{ ...style, text }] : []);
    end = start + text.length;
  }
  return { runs: rt.applyStyle(out, start, end, { link, ...LINK_LOOK }), end };
}

/** Take the links off the text between two offsets, with their blue and underline. */
export function removeLink(runs: TextRun[], start: number, end: number): TextRun[] {
  const n = rt.plainText(runs).length;
  [start, end] = rt.wholeFields(runs, start, end);
  const mid = rt.sliceRuns(runs, start, end).map((r) => (r.link ? plainLook({ ...r }) : r));
  return rt.normalizeRuns([...rt.sliceRuns(runs, 0, start), ...mid, ...rt.sliceRuns(runs, end, n)]);
}

/** A run without its link, and without the link look when it has Word's own. */
export function plainLook<T extends Partial<TextRun>>(r: T): T {
  const o = { ...r };
  delete o.link;
  // (Word's link style, with the look it gave; or Word's own link blue)
  if (o.cstyle && rt.LINK_STYLES.has(o.cstyle)) { delete o.cstyle; delete o.color; delete o.underline; }
  else if (o.color?.toLowerCase() === LINK_COLOUR) { delete o.color; delete o.underline; }
  return o;
}

/** Point every link in some runs somewhere else (a slide's id after slides are read), or drop it (null). */
export function mapLinks(runs: TextRun[], f: (link: string) => string | null): TextRun[] {
  if (!runs.some((r) => r.link)) return runs;
  return rt.normalizeRuns(runs.map((r) => {
    if (!r.link) return r;
    const to = f(r.link);
    return to === r.link ? r : to ? { ...r, link: to } : plainLook(r);
  }));
}

// ------------------------------------------------------------------ places

/** A slide link's slide id (#slide=7). */
export function slideOfLink(link: string): number | null {
  const m = /^#slide=(\d+)$/.exec(link);
  return m ? Number(m[1]) : null;
}

/** Links to slides by their place (as read from a file) made into links to their ids here. */
export function slideIdLinks<T>(contents: T, ids: number[]): T {
  return relinkValues(contents, (v) => {
    const i = /^#slide-n=(\d+)$/.exec(v)?.[1];
    return i !== undefined && ids[Number(i)] !== undefined ? `#slide=${ids[Number(i)]}` : null;
  }) as T;
}

/**
 * A value with each link in it that `fix` changes changed, copied only where something changed.
 * Only links are looked at (a `link`, and a zoom's `to`): text that happens to read "#slide=3"
 * stays as it was typed.
 */
export function relinkValues(v: unknown, fix: (link: string) => string | null, key = ''): unknown {
  if (typeof v === 'string') return (key === 'link' || key === 'to') && v.startsWith('#slide') ? fix(v) ?? v : v;
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    let out: unknown[] | null = null;
    v.forEach((x, i) => { const y = relinkValues(x, fix); if (y !== x) (out ??= v.slice())[i] = y; });
    return out ?? v;
  }
  let out: Record<string, unknown> | null = null;
  for (const [k, x] of Object.entries(v)) { const y = relinkValues(x, fix, k); if (y !== x) (out ??= { ...(v as Record<string, unknown>) })[k] = y; }
  return out ?? v;
}

/** The slide-show jumps PowerPoint has without naming a slide. */
export const SHOW_JUMPS: Record<string, string> = { '#first': 'First slide', '#last': 'Last slide', '#next': 'Next slide', '#prev': 'Previous slide', '#return': 'Last slide viewed', '#end': 'End show' };

/**
 * The slide a show jump leads to when the show isn't playing (index of `count` slides, `at` showing),
 * or null for the jumps that only mean something in a show: #end has no show to end, and #return
 * has no slides viewed before to go back to.
 */
export function jumpOutsideShow(place: string, at: number, count: number): number | null {
  if (!(place in SHOW_JUMPS) || place === '#end' || place === '#return') return null;
  const i = place === '#first' ? 0 : place === '#last' ? count - 1 : place === '#next' ? at + 1 : at - 1;
  return Math.max(0, Math.min(count - 1, i));
}

/**
 * The show's own places that PowerPoint has no action for: every slide as pictures to pick
 * (#grid), and on a Canvas slide, looking round freely (#look) or a look at one of its keyframes
 * (#key=<keyframe id>), the show going on from where it was afterwards.
 */
export const SHOW_TOOLS: Record<string, string> = { '#grid': 'Slide picker (every slide)', '#look': 'Look around freely (Canvas slides)' };

/** The keyframe a #key= link looks at, or null. */
export function keyOfLink(link: string): number | null {
  const m = /^#key=(\d+)$/.exec(link);
  return m ? Number(m[1]) : null;
}

/** A link to a cell (#Sheet1!B4 or #'My sheet'!B4): the sheet's name and the cell. */
export function cellOfLink(link: string): { sheet: string | null; cell: string } | null {
  const m = /^#(?:(?:'((?:[^']|'')+)'|([^!'#]+))!)?\$?([A-Za-z]{1,3})\$?(\d{1,7})(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?$/.exec(link);
  if (!m) return null;
  const sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2] ?? null;
  return { sheet: sheet === '' ? null : sheet, cell: `${m[3].toUpperCase()}${m[4]}` };
}

/** A cell link written as Excel writes a place (Sheet1!A1, quoted when the name needs it). */
export function cellLink(sheet: string, cell: string): string {
  return `#${quoteSheet(sheet)}!${cell}`;
}

/** A bookmark name Word accepts: a letter first, then letters, digits and underscores, up to 40. */
export function bookmarkName(typed: string): string {
  let s = typed.trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+/, '');
  if (!/^\p{L}/u.test(s)) s = `B_${s}`;
  return s.slice(0, 40);
}

/**
 * The link under a point of laid-out text (x and y from the text's origin), or null when the
 * point isn't on linked text.
 */
export function linkAtPoint(lay: TextLayout, runs: TextRun[], x: number, y: number): LinkSpan | null {
  if (!runs.some((r) => r.link)) return null;
  for (const l of lay.lines) {
    if (y < l.y - l.ascent || y > l.y + l.descent) continue;
    for (const g of l.pieces) {
      if (x < g.x || x > g.x + g.w || g.decor) continue;
      const off = offsetAt(lay, x, y);
      const end = g.start + g.text.length;
      // the character the point is on: before the nearest caret place when that is right of the point
      let i = off > g.start && caretPos(lay, off).x > x ? off - 1 : off;
      i = Math.max(g.start, Math.min(end - 1, i));
      const link = linkOfChar(runs, i);
      if (!link) return null;
      return linkSpans(runs).find((s) => s.start <= i && s.end > i) ?? null;
    }
  }
  return null;
}

/** Whether a point is on a character of laid-out text, not past the end of its line. */
export const onText = (lay: TextLayout, x: number, y: number): boolean => lay.lines.some((l) => y >= l.y - l.ascent && y <= l.y + l.descent && l.pieces.some((g) => !g.decor && x >= g.x && x <= g.x + g.w));

/** The link of shown text that is not in the text under a point (a contents line), or null. */
export function shownLinkAt(lay: TextLayout, x: number, y: number): string | null {
  for (const l of lay.lines) {
    if (y < l.y - l.ascent || y > l.y + l.descent) continue;
    // (a contents line: its heading's text, the dots and the page number all go there)
    const linked = l.pieces.filter((g) => g.link);
    if (linked.length && x >= Math.min(...linked.map((g) => g.x)) && x <= Math.max(...linked.map((g) => g.x + g.w))) return linked[0].link!;
  }
  return null;
}

/** The complete first argument of HYPERLINK. Calculated addresses need the cell's workbook. */
export function linkOfFormula(input: string | undefined, calculate?: (address: Node) => unknown): string | null {
  if (!input || !/^=\s*HYPERLINK\s*\(/i.test(input)) return null;
  try {
    const tree = parseFormula(input);
    if (tree.t !== 'fn' || tree.name !== 'HYPERLINK' || !tree.args.length || tree.args.length > 2) return null;
    const address = tree.args[0];
    const value = address.t === 'str' ? address.v : calculate?.(address);
    if (typeof value !== 'string') return null;
    // (as Excel follows it: with no https:// or www., Budget.xlsx or example.org is a file beside the workbook)
    const s = value.trim();
    return BARE_SITE.test(s) && !/^www\./i.test(s) && !doiOf(s) ? s : normalizeLink(value);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ links in Office files

/** The text with each lone surrogate half (one with no partner) made U+FFFD, so it can be encoded. */
export function wellFormed(text: string): string {
  let out = '', from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { i++; continue; }
    } else if (c < 0xdc00 || c > 0xdfff) continue;
    out += text.slice(from, i) + '\uFFFD';
    from = i + 1;
  }
  return from === 0 ? text : out + text.slice(from);
}

/** Endings after a # that say it is part of a file's name (notes.old#2.docx), not the start of a place in the file. */
const NAME_END = /\.(?:doc[xm]?|xls[xmb]?|ppt[xm]?|od[tsp]|rtf|pdf|csv|txt|md|html?|xml|json|zip|png|jpe?g|gif|tiff?|svg|cdxml?|mol|sdf|mnova|cif)$/i;

/** The kinds of file that have places to link to: documents, workbooks, slides, PDF and web pages. Any other file's # is part of its name (1.0eq#2.spc, v2.1a#3). */
const HAS_PLACES = /\.(?:do[ct][xm]?|rtf|od[tspg]|ot[tsp]|xl[st][xmb]?|p[po][ts][xm]?|vsd[xm]?|pdf|x?html?|mhtml?|mht|md|epub|chemsi|cdxml)$/i;

/** Where the place starts in a file link with one (Book2.xlsx#Sheet1!A1): the # after the file's name, or -1. */
function placeAt(path: string): number {
  // (from the last #: a name may have one too. A name with a great many is no real one: the last few are enough)
  for (let at = path.lastIndexOf('#'), tries = 0; at > 0 && tries < 16; at = path.lastIndexOf('#', at - 1), tries++) {
    const after = path.slice(at + 1);
    if (!after || /[\\/]/.test(after)) return -1;
    // (Sheet1!A1 is a place whatever the file is called)
    if (cellOfLink(`#${after}`)?.sheet) return at;
    if (NAME_END.test(after)) continue;
    if (HAS_PLACES.test(path.slice(Math.max(0, at - 12), at))) return at;
  }
  return -1;
}

const HASH_ESCAPES = /%23/gi;

/** An address with a scheme (file:, zotero:, onenote:), of two letters or more: one letter is a drive (C:). */
const OTHER_SCHEME = /^[a-z][\w+.-]+:/i;

/**
 * The file a file link goes to and the place in it: Book2.xlsx#Sheet1!A1, report.docx#Results. The
 * place starts at the # after the ending of a kind of file that has places (HAS_PLACES); any other #
 * is part of the file's name (run #4.pdf, a#b.docx, 1.0eq#2.spc). A name whose own # would be read as the start of a place has it as %23 (joinPlace).
 * Any other link is all in `file`.
 */
export function splitPlace(link: string): { file: string; place: string } {
  // (another program's address, zotero: or onenote:, is all its own)
  if (linkKind(link) !== 'file' || (OTHER_SCHEME.test(link) && !/^file:/i.test(link))) return { file: link, place: '' };
  if (/^file:/i.test(link)) {
    // (a # typed in the name itself, file:///C:/a#b.pdf, is the name's)
    const at = placeAt(link);
    if (at < 0) return { file: link, place: '' };
    const place = link.slice(at + 1);
    try { return { file: link.slice(0, at), place: decodeURIComponent(place) }; } catch { return { file: link.slice(0, at), place }; }
  }
  const at = placeAt(link);
  const part = at < 0 ? link : link.slice(0, at), place = at < 0 ? '' : link.slice(at + 1);
  // (%23 is a # only where joinPlace needed it: a file may really be called run%234.pdf)
  const file = part.replace(HASH_ESCAPES, '#');
  return { file: file !== part && placeAt(file) >= 0 ? file : part, place };
}

/** A link to a place in a file (splitPlace gives the two back); to the file alone with no place. */
export function joinPlace(file: string, place: string): string {
  if (!file) return place ? `#${place}` : '';
  const whole = place ? `${file}#${place}` : file;
  if (linkKind(file) !== 'file' || /^file:/i.test(file) || !file.includes('#')) return whole;
  const right = (link: string) => { const got = splitPlace(link); return got.file === file && got.place === place; };
  const kept = file.replace(/#/g, '%23') + (place ? `#${place}` : '');
  // (neither for a place in a file whose name has a # and no ending: no way to tell the two apart)
  return right(whole) || !right(kept) ? whole : kept;
}

/**
 * A link's address and the place in it as Office files keep them apart (Excel's location, Word's
 * w:anchor, a HYPERLINK field's \\l): the address as a relationship target, web and e-mail addresses
 * as they are and with their place, a file as a file: address (a path on its own stays relative to
 * the file, with forward slashes).
 */
export function officeLink(link: string): { target: string; place: string } {
  // (a web or e-mail address as the file gives it back: the characters XML can't hold are left out when it is written, and a tab or line break in an attribute is read as a space)
  if (linkKind(link) !== 'file') return { target: asReadBack(link), place: '' };
  const { file, place } = splitPlace(link);
  // (another program's address, zotero: or onenote:, too: linkFromTarget gives it back as written, so encoding it here would encode it again at every save; one letter is a drive.
  // A space, which no address has, as one is written)
  if (OTHER_SCHEME.test(file)) return { target: asReadBack(file).replace(/ /g, '%20'), place: asReadBack(place) };
  const path = encoded(file.replace(/\\/g, '/'));
  const target = /^[a-z]:[\\/]/i.test(file) ? `file:///${path}` : /^\\\\/.test(file) ? `file:${path}` : file.startsWith('/') ? `file://${path}` : path;
  return { target, place: asReadBack(place) };
}

/** Text in an address: spaces and the like, and #, as %20 and so on. */
// (a lone surrogate half, from a damaged file, has no UTF-8 form: encodeURI throws on it, so it is read as the replacement character)
const encoded = (text: string): string => encodeURI(wellFormed(text)).replace(/#/g, '%23');

/** A link as one relationship target, a place in a file after a # (officeLink keeps the two apart). */
export function officeTarget(link: string): string {
  const { target, place } = officeLink(link);
  return place ? `${target}#${encoded(place)}` : target;
}

/** Text as an XML attribute gives it back after it is written: no lone surrogate halves (the zip's text has the replacement character), none of the characters XML can't hold, and a tab or line break a space. */
function asReadBack(text: string): string {
  return wellFormed(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/\r\n?|[\n\t]/g, ' ');
}

/**
 * A link from an Office file's relationship target (the other way from officeTarget), with the place the file gives apart
 * from it (Excel's location, Word's w:anchor). `whole`: any %23 in it is known to be of the file's own name.
 */
export function linkFromTarget(target: string, place = '', whole = false): string {
  const t = target.trim();
  const url = OTHER_SCHEME.test(t);
  if (url && !/^file:/i.test(t)) return place ? `${t}#${place}` : t;
  const at = t.indexOf('#');
  const inside = at < 0 ? '' : decodedHash(t.slice(at + 1));
  const file = at < 0 ? t : t.slice(0, at);
  const to = [inside, place].filter((x) => x).join('#');
  // (a file: address is kept as it is written, with only its %23 read)
  const name = url ? file.replace(HASH_ESCAPES, '#') : decodedHash(file);
  // (a link as earlier versions saved it, its # taken for part of the name: Book2.xlsx%23Sheet1!A1,
  // report.docx%23Results. A file really called that is far rarer)
  const lost = to || whole ? -1 : placeAt(name);
  if (lost >= 0) {
    const was = name.slice(lost + 1);
    if (cellOfLink(`#${was}`)?.sheet || !endsAsFile(was)) return joinPlace(url ? name.slice(0, lost).replace(/#/g, '%23') : name.slice(0, lost), url ? decodedHash(was) : was);
  }
  return joinPlace(url ? file : name, to);
}

/** Whether text ends as a file's name does: a point, then up to eight letters and digits with a letter among them. */
function endsAsFile(text: string): boolean {
  const end = /\.([a-z\d]{1,8})$/i.exec(text)?.[1];
  return !!end && /[a-z]/i.test(end);
}

/** Text of an address decoded, %23 too (which decodeURI leaves); as it is when it can't be. */
function decodedHash(text: string): string {
  try { return text.split(HASH_ESCAPES).map((x) => decodeURI(x)).join('#'); } catch { return text; }
}

/**
 * How a link saved before places in files were kept apart comes back from the file: with its place
 * as part of the file's name (Book2.docx%23Results); undefined for a link that was saved right.
 */
export function linkOnceSaved(link: string): string | undefined {
  const { file, place } = splitPlace(link);
  if (!place || /^file:/i.test(link)) return undefined;
  const { target } = officeLink(file);
  return linkFromTarget(`${target}%23${encoded(place)}`);
}

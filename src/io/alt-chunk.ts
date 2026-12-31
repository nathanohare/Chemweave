// Content embedded in a Word file as a part of another format (w:altChunk, ECMA-376 part 1,
// 17.17.2.1): HTML, a web page saved as one file (MHTML, as HTML-to-Word tools write it), Rich
// Text, another Word file or plain text, read as text to put in its place.

import type { DocObject, DocText } from '../document/document';
import { fieldTexts, withoutListWpx } from '../document/document';
import { builtInStyle } from '../document/table-styles';
import type { ParaStyle, TextRun } from '../model';
import { htmlToRich } from '../text/html';
import { fitParas, paraCount } from '../text/paragraphs';
import { plainText } from '../richtext';
import { chunkKey } from './docx-base';
import { isRtf, readRtf } from './rtf';

/** Embedded text, with what its fields need to show their text (a citation's references and style). */
export type ChunkText = Pick<DocText, 'runs' | 'paras' | 'objects'> & Partial<DocText>;

const ELEMENTS = new Set('html head body title meta style p div span br hr h1 h2 h3 h4 h5 h6 a b i u s em strong strike big tt del ins mark sub sup small font center abbr cite q kbd samp var code pre label ul ol li dl dt dd table caption colgroup col thead tbody tfoot tr td th img svg picture figure figcaption blockquote address section article aside main nav header footer details summary form'.split(' '));
/** The elements whose start tag alone, with nothing in it, says a web page. */
const BARE = new Set('html body div br hr li td tr'.split(' '));
/** A paragraph's start tag needs no end tag, but <P> can be a value or a placeholder in plain text (<P> = 0.03): in a part that doesn't say what it is, it says a web page where it begins a line and no comparison follows. */
const PARA = /^[ \t]{0,99}<p\s{0,9}\/?>(?!\s{0,9}[=<>\u2264\u2265\u2248:])/im;
/** Any tag of a web page. */
const TAG = /<(?:!doctype|\/?[a-z][a-z0-9]{0,11})(?=[\s/>])/i;
/** What an embedded part's file says it is: a web page, plain text, or neither (its name and type can be wrong, so what only a web page has counts first). */
export type ChunkSays = 'web' | 'text' | undefined;
export const chunkSays = (path: string, type: string | undefined): ChunkSays => (/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type ?? '') || /\.x?html?$/i.test(path) ? 'web' : /^text\/plain\b/i.test(type ?? '') || /\.txt$/i.test(path) ? 'text' : undefined);
/**
 * What only a web page has: a DOCTYPE or a comment, an end tag, a tag that needs none, or a tag with an attribute given
 * a value. Plain text can have other things in angle brackets (a placeholder such as <name>, an address, a comparison,
 * "press <b> for bold"), which are its text.
 */
function hasHtml(text: string, says?: ChunkSays): boolean {
  if (says === 'web' && TAG.test(text)) return true;
  if (/<!doctype\s+html|<!--/i.test(text)) return true;
  for (const m of text.matchAll(/<(\/?)([a-z][a-z0-9]{0,11})(?:\s{0,9}\/?>|(\s{1,9}[\w:-]{1,60}\s{0,9}=)[^<>]{0,2000}>)/gi)) {
    const name = m[2].toLowerCase();
    if (m[1] ? ELEMENTS.has(name) && !m[3] : (m[3] ? ELEMENTS : BARE).has(name)) return true;
  }
  return says !== 'text' && PARA.test(text);
}

/** The most tags an embedded web page is read with (some 5 MB of markup). */
const MAX_TAGS = 500_000;

/** Whether an embedded part is a package (a zip file, by the four bytes one starts with), and not text that starts as one does. */
export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

/** An embedded part's text by what it holds (its name and stated type are often wrong), or null for a format not read here. */
export function chunkText(bytes: Uint8Array, docx: (b: Uint8Array) => DocText, warn: (w: string) => void, partial?: (what: 'pictures' | 'tables') => void, says?: ChunkSays): ChunkText | null {
  if (isZip(bytes)) return docx(bytes);
  const head = byteText(bytes.subarray(0, 2048)).replace(/^\u00ef\u00bb\u00bf/, '').trimStart();
  if (isRtf(bytes)) {
    const got = readRtf(bytes);
    for (const w of got.warnings) warn(w);
    return got.doc;
  }
  let text: string | null, web = false;
  if (/^(?:mime-version|content-type|from|date|subject|x-[\w-]{1,40}):/i.test(head) && /content-type:/i.test(head)) {
    text = webArchiveHtml(byteText(bytes), 0);
    if (text === null) return null;
    web = true;
  } else text = decoded(bytes);
  if (text.includes('\u0000')) return null;
  if (!web && !hasHtml(text, says)) {
    const runs = [{ text: text.replace(/\r\n?/g, '\n') }];
    return { runs, paras: fitParas(undefined, paraCount(runs[0].text)), objects: {} };
  }
  // (more markup than could be put in: not read at all, as reading it is what takes long)
  let tags = 0;
  for (let i = text.indexOf('<'); i >= 0; i = text.indexOf('<', i + 1)) if (++tags > MAX_TAGS) return null;
  if (/<(?:img|svg)[\s/>]/i.test(text)) partial?.('pictures');
  if (/<table[\s/>]/i.test(text)) partial?.('tables');
  const rich = htmlToRich(text, { keepFonts: true, hidden: true });
  return rich ? { runs: rich.runs, paras: fitParas(rich.paras, paraCount(plainText(rich.runs))), objects: {} } : { runs: [], paras: [], objects: {} };
}

/** Bytes as a string, one character for each. */
function byteText(b: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 8192) out.push(String.fromCharCode(...b.subarray(i, i + 8192)));
  return out.join('');
}

/** Text in the character set named (by its header, its byte order mark or its own meta tag), else UTF-8, else Windows'. */
function decoded(bytes: Uint8Array, charset?: string): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf-8' : undefined;
  const meta = /<meta\s[^>]{0,200}charset=["']?([\w-]{1,40})/i.exec(byteText(bytes.subarray(0, 2048)))?.[1];
  // (a meta tag read as single bytes can't be in UTF-16, whatever it says)
  for (const name of [mark, charset, meta && !/^utf-?16/i.test(meta) ? meta : undefined]) {
    if (name) try { return new TextDecoder(name).decode(bytes); } catch { /* not a character set known here */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** What stands after each boundary of a multipart body, to the next: a boundary is a line of its own (RFC 2046, 5.1.1), the same letters inside a line are text. The last starts with its "--". */
function partsOf(body: string, mark: string): string[] {
  const parts: string[][] = [];
  for (const line of body.split('\n')) {
    const end = line.trimEnd();
    if (end === mark || end === `${mark}--`) parts.push([line.slice(mark.length)]);
    else parts[parts.length - 1]?.push(line);
  }
  return parts.map((lines) => lines.join('\n'));
}

/** The HTML of a web page saved as one file (MHTML: RFC 2557, its parts and encodings RFC 2045 and 2046), or null when it has none. */
function webArchiveHtml(text: string, depth: number): string | null {
  // (blank lines before the headers, as after a part's boundary)
  const from = /^(?:\r?\n)?/.exec(text)![0].length;
  const crlf = text.indexOf('\r\n\r\n', from), lf = text.indexOf('\n\n', from);
  const end = crlf < 0 ? lf : lf < 0 ? crlf : Math.min(crlf, lf);
  if (end < 0) return null;
  const head = text.slice(from, Math.min(end, from + 16384)).replace(/\r?\n[ \t]/g, ' ');
  const field = (name: string) => head.split(/\r?\n/).find((l) => l.toLowerCase().startsWith(`${name}:`))?.slice(name.length + 1).trim() ?? '';
  const type = field('content-type');
  const body = text.slice(end + (end === crlf ? 4 : 2));
  if (/^multipart\//i.test(type)) {
    const m = /boundary=(?:"([^"]{1,200})"|([^\s;]{1,200}))/i.exec(type);
    if (!m || depth >= 4) return null;
    for (const part of partsOf(body, `--${m[1] ?? m[2]}`)) {
      const got = part.startsWith('--') ? null : webArchiveHtml(part, depth + 1);
      if (got !== null) return got;
    }
    return null;
  }
  if (!/^(?:text\/html|application\/xhtml\+xml)/i.test(type)) return null;
  const how = field('content-transfer-encoding').toLowerCase();
  let raw = body;
  if (how === 'quoted-printable') raw = body.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  else if (how === 'base64') { try { raw = atob(body.replace(/[^a-z0-9+/]/gi, '')); } catch { return null; } }
  return decoded(Uint8Array.from(raw, (c) => c.charCodeAt(0)), /charset="?([\w-]{1,40})/i.exec(type)?.[1]);
}

/** How many pieces embedded text is made of: its runs, paragraphs and cells, and those of its objects. Each costs the reader, the page and a save far more than its letters do. */
export function chunkPieces(t: ChunkText): number {
  // (a paragraph counts twice: a line of its own to lay out, as well as its style)
  let n = t.paras.length;
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    n++;
    for (const x of Object.values(v)) walk(x);
  };
  walk(t.runs);
  walk(t.paras);
  for (const o of Object.values(t.objects)) walk(o);
  return n;
}

/** The objects that come with embedded text, with the stand-ins of parts embedded in it in turn; any other (a contents list) comes as the text it shows, and a cross-reference too when its caption doesn't come with it. */
const KEPT = new Set<DocObject['kind']>(['drawing', 'picture', 'table', 'textbox', 'note', 'math', 'seq', 'form']);
/** What refers to the embedded file's own parts (its comments, content controls, bookmarks, sections, character styles, groups of figures). */
const OWN = new Set(['cmt', 'cc', 'cstyle', 'marks', 'section', 'c4w', 'si', 'group', 'z']);

/**
 * A copy of embedded text for a document whose next free object number is `base`, its objects
 * numbered from there, with what it costs (about its size), so one part embedded many times is bounded.
 */
export function chunkCopy(t: ChunkText, base: number): { runs: TextRun[]; paras: ParaStyle[]; objects: Record<number, DocObject>; next: number; cost: number } {
  const shown = Object.keys(t.objects).length ? fieldTexts(t) : new Map<number, string>();
  const ids = new Map<number, number>();
  for (const [k, o] of Object.entries(t.objects)) if (KEPT.has(o.kind) || chunkKey(o)) ids.set(Number(k), base + ids.size);
  // (a reference to a caption stays one: the caption can get another number here)
  for (const [k, o] of Object.entries(t.objects)) if (o.kind === 'ref' && ids.has(o.target) && t.objects[o.target].kind === 'seq' && !shown.get(Number(k))?.startsWith('Error!')) ids.set(Number(k), base + ids.size);
  let cost = 0;
  // (a drawing's own contents are copied as they are)
  const copy = (v: unknown, raw: boolean): unknown => {
    cost++;
    if (typeof v === 'string') { cost += v.length; return v; }
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
    if (Array.isArray(v)) return v.map((x) => copy(x, raw));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (raw || !OWN.has(k)) out[k] = copy(x, raw || k === 'contents');
    if (raw) return out;
    if (typeof out.obj === 'number') {
      const id = ids.get(out.obj);
      if (id !== undefined) out.obj = id; else { out.text = shown.get(out.obj) ?? ''; delete out.obj; }
    }
    if (typeof out.link === 'string' && out.link.startsWith('#')) delete out.link;
    // (which of its own file's lists a paragraph was in: the numbers mean other lists here)
    if (typeof out.wpx === 'string') { const rest = withoutListWpx(out.wpx); if (rest) out.wpx = rest; else delete out.wpx; }
    // (only the styles every document has)
    // (a line's style is its kind, not a paragraph style: BorderLine)
    if (typeof out.style === 'string' && !(typeof out.w === 'number' && typeof out.color === 'string') && !/^(?:Title|Caption|Heading[1-9])$/.test(out.style) && !builtInStyle(out.style)) delete out.style;
    return out;
  };
  const objects: Record<number, DocObject> = {};
  for (const [k, o] of Object.entries(t.objects)) { const id = ids.get(Number(k)); if (id !== undefined) objects[id] = o.kind === 'ref' ? { kind: 'ref', target: ids.get(o.target)! } : copy(o, false) as DocObject; }
  return { runs: copy(t.runs, false) as TextRun[], paras: copy(t.paras, false) as ParaStyle[], objects, next: base + ids.size, cost };
}

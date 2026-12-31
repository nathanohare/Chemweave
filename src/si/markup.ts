// The small text format Chem SI Assistant keeps formatted text in (core/markup.py), so a
// procedure typed here reads the same there, and the files stay readable in any editor:
//
//   # Heading 1   ## Heading 2          (a line starting so)
//   **bold**  *italic*  __underline__  ^{superscript}  _{subscript}
//   @{c-7f3a2c91}                      a mention: printed as the compound's ID (**3g**),
//                                      or a figure's, table's or scheme's label
//   @cite{r-1a2b3c,r-4d5e6f}           citations of references.json entries
//   @struct{s-1a2b3c}                  a small structure in a scheme's conditions
//   !figure{f-…} Caption   !table{t-…} Caption   !image{images/x.png} Caption
//   !align{center} …                   a paragraph's alignment, when not the default (any
//                                      number of spaces before a figure's, table's or picture's marker)
//
// Characters that would be read as markers are escaped with a backslash: \* \^ \_ \} \# \\

export type VAlign = 'normal' | 'super' | 'sub';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  valign?: VAlign;
  /** A link instead of text: "c:<id>" (mention), "cite:<id>,<id>" (citations) or "struct:<id>". */
  ref?: string;
  /** Compiling only: where the text links to in the compiled SI ("#si_…", a bookmark), as a document's links (links.ts). Never stored. */
  link?: string;
  /** Compiling only: where the text came from (source-map.ts), for the Live Preview. Never stored. */
  src?: string;
}

export interface Paragraph {
  runs: Run[];
  /** 0 = text, 1 or 2 = a heading. */
  heading?: number;
  /** A figure, table or (older) picture paragraph: its id or path (the runs are its caption). */
  figure?: string;
  table?: string;
  image?: string;
  /** '' = the default (text justified; figures and tables centered). */
  align?: string;
}

export const MENTION = 'c:';
export const CITE = 'cite:';
export const STRUCT = 'struct:';
const MAX_HEADING = 2;

const vOf = (r: Run): VAlign => r.valign ?? 'normal';
const sameFormat = (a: Run, b: Run): boolean => !a.ref && !b.ref && !!a.bold === !!b.bold && !!a.italic === !!b.italic && vOf(a) === vOf(b) && !!a.underline === !!b.underline;

const isObject = (p: Paragraph): boolean => !!(p.image || p.figure || p.table);

/** The alignment written for a paragraph ('' when it is the default for its kind). */
export function storedAlign(align: string | undefined, object: boolean): string {
  const ok = object ? ['left', 'center', 'right'] : ['left', 'center', 'right', 'justify'];
  const v = align && ok.includes(align) ? align : object ? 'center' : 'justify';
  return v === (object ? 'center' : 'justify') ? '' : v;
}

function append(runs: Run[], run: Run): void {
  if (!run.text && !run.ref) return;
  const last = runs[runs.length - 1];
  if (last && sameFormat(last, run)) runs[runs.length - 1] = { ...last, text: last.text + run.text };
  else runs.push(run);
}

const LINK = /@(cite|struct)?\{([^{}]*)\}/y;
const OBJECT = /^!(image|figure|table)\{([^{}]*)\}\s?/;
const ALIGN = /^!align\{\s*(left|center|centre|right|justify|justified)\s*\}\s?/i;
const OBJECT_STARTS = ['!image{', '!figure{', '!table{', '!align{'];

/**
 * A line's alignment as typed, and how many characters it takes with the spaces after it: one before
 * text (more are the text's own), any number before a figure's, table's or picture's marker
 * (maintainer, 2026-12-21: nobody means to print the marker).
 */
function alignOf(line: string): { name: string; length: number } | null {
  const m = ALIGN.exec(line);
  if (!m) return null;
  const marker = line.slice(m[0].length).trimStart();
  return { name: m[1].toLowerCase(), length: OBJECT.test(marker) ? line.length - marker.length : m[0].length };
}

function parseLine(line: string): Paragraph {
  const p: Paragraph = { runs: [] };
  const a = alignOf(line);
  if (a) {
    p.align = a.name === 'centre' ? 'center' : a.name === 'justified' ? 'justify' : a.name;
    line = line.slice(a.length);
  }
  const m = OBJECT.exec(line);
  if (m) {
    p[m[1] as 'image' | 'figure' | 'table'] = m[2].trim();
    line = line.slice(m[0].length);
  } else {
    for (let level = MAX_HEADING; level > 0; level--) {
      const prefix = '#'.repeat(level) + ' ';
      if (line.startsWith(prefix)) { p.heading = level; line = line.slice(prefix.length); break; }
    }
  }
  // (most lines have no marker in them)
  if (!/[\\@_*^]/.test(line)) { append(p.runs, { text: line }); return p; }
  let buf = '';
  let bold = false, italic = false, underline = false;
  let valign: VAlign = 'normal';
  const fmt = (): Omit<Run, 'text'> => ({ ...(bold ? { bold } : {}), ...(italic ? { italic } : {}), ...(underline ? { underline } : {}), ...(valign !== 'normal' ? { valign } : {}) });
  const flush = (): void => { if (buf) { append(p.runs, { text: buf, ...fmt() }); buf = ''; } };
  const n = line.length;
  let i = 0;
  while (i < n) {
    const ch = line[i], nxt = line[i + 1] ?? '';
    if (ch === '\\' && nxt) { buf += nxt; i += 2; continue; }
    if (ch === '@') {
      LINK.lastIndex = i;
      const link = LINK.exec(line);
      if (link) {
        flush();
        let ref: string;
        if (link[1] === 'struct') ref = STRUCT + link[2].trim();
        else if (link[1]) ref = CITE + link[2].split(',').map((x) => x.trim()).filter(Boolean).join(',');
        else ref = MENTION + link[2].trim();
        p.runs.push({ text: '', ...fmt(), ref });
        i = LINK.lastIndex;
        continue;
      }
    }
    if (ch === '_' && nxt === '_') { flush(); underline = !underline; i += 2; }
    else if (ch === '*' && nxt === '*') { flush(); bold = !bold; i += 2; }
    else if (ch === '*') { flush(); italic = !italic; i += 1; }
    else if ((ch === '^' || ch === '_') && nxt === '{' && valign === 'normal') { flush(); valign = ch === '^' ? 'super' : 'sub'; i += 2; }
    else if (ch === '}' && valign !== 'normal') { flush(); valign = 'normal'; i += 1; }
    else { buf += ch; i += 1; }
  }
  flush();
  return p;
}

/** An object's marker however it is typed ("!Figure{f1}", "!figure {f1}"), and what may be typed before it (an alignment that isn't read, a heading's #). */
const LOOSE_OBJECT = /^!\s?(image|figure|table)\s{0,5}\{([^{}]*)\}/i;
const BEFORE_OBJECT = /^(?:#+|!\s?align\s{0,5}\{[^{}]*\})/i;

/**
 * The lines of a text that were meant to place a figure, table or picture but print as text: its
 * marker comes after spaces or a heading's #, after an alignment that isn't read ("!align{middle}
 * !figure{f1}"), or isn't written as it is read ("!Figure{f1}",
 * "!figure {f1}").
 */
export function misplacedObjects(text: string): { line: string; kind: 'image' | 'figure' | 'table'; id: string }[] {
  const out: { line: string; kind: 'image' | 'figure' | 'table'; id: string }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line[0] !== '!' && line[0] !== '#') continue;
    let rest = line;
    for (let i = 0; i < 3; i++) {
      const m = BEFORE_OBJECT.exec(rest);
      if (!m) break;
      rest = rest.slice(m[0].length).trimStart();
    }
    const m = LOOSE_OBJECT.exec(rest);
    if (!m) continue;
    const p = parseLine(raw);
    if (p.image === undefined && p.figure === undefined && p.table === undefined) out.push({ line: line.slice(0, line.length - rest.length + m[0].length), kind: m[1].toLowerCase() as 'image' | 'figure' | 'table', id: m[2].trim() });
  }
  return out;
}

/** How many characters a paragraph's heading, object or alignment marker takes at its start ("# ", "!figure{f1} "), as parseLine reads it; 0 when it has none. */
export function markerLength(line: string): number {
  const i = alignOf(line)?.length ?? 0;
  const rest = line.slice(i);
  const o = OBJECT.exec(rest);
  if (o) return i + o[0].length;
  for (let level = MAX_HEADING; level > 0; level--) { const prefix = '#'.repeat(level) + ' '; if (rest.startsWith(prefix)) return i + prefix.length; }
  return i;
}

/** Whether a paragraph's stored text is a figure's, table's or picture's line (with any alignment before it). */
export function isObjectLine(line: string): boolean {
  return OBJECT.test(line.slice(alignOf(line)?.length ?? 0));
}

/**
 * The text of stored markup with its markers taken out, and where each of its characters is in
 * the stored text (`at[i]`: the place of `plain[i]`; an escaped character is at its own place,
 * after its backslash). A mention or citation stays as written, as the text of its own. It reads
 * as parseLine does (keep the two in step), in one pass.
 */
export function plainWithPlaces(text: string): { plain: string; at: number[] } {
  const at: number[] = [];
  let plain = '';
  const put = (ch: string, i: number): void => { plain += ch; at.push(i); };
  let base = 0;
  const lines = text.split('\n');
  for (const [li, rawLine] of lines.entries()) {
    // (a "\r" before a line's end is not part of the text, as parseMarkup reads it; one at the very end is)
    const line = li < lines.length - 1 && rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (base) put('\n', base - 1);
    let i = markerLength(line);
    let valign = false;
    const n = line.length;
    while (i < n) {
      const ch = line[i], nxt = line[i + 1] ?? '';
      if (ch === '\\' && nxt) { put(nxt, base + i + 1); i += 2; continue; }
      if (ch === '@') {
        LINK.lastIndex = i;
        const link = LINK.exec(line);
        if (link) { for (; i < LINK.lastIndex; i++) put(line[i], base + i); continue; }
      }
      if ((ch === '_' && nxt === '_') || (ch === '*' && nxt === '*')) i += 2;
      else if (ch === '*') i += 1;
      else if ((ch === '^' || ch === '_') && nxt === '{' && !valign) { valign = true; i += 2; }
      else if (ch === '}' && valign) { valign = false; i += 1; }
      else { put(ch, base + i); i += 1; }
    }
    base += rawLine.length + 1;
  }
  return { plain, at };
}

/** Where the pictures named in the older picture paragraphs ("!image{images/x.png} Caption") are in stored text: the names' starts and ends, in order. */
export function imagePlaces(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let base = 0;
  for (const line of text.split('\n')) {
    const from = alignOf(line)?.length ?? 0;
    const m = OBJECT.exec(line.slice(from));
    if (m?.[1] === 'image') {
      const start = base + from + '!image{'.length + (m[2].length - m[2].trimStart().length);
      out.push({ start, end: start + m[2].trim().length });
    }
    base += line.length + 1;
  }
  return out;
}

/** Stored text as paragraphs, one per line. */
export function parseMarkup(text: string): Paragraph[] {
  return text.replace(/\r\n/g, '\n').split('\n').map(parseLine);
}

/** Text with the characters that would be read as markers escaped (as typed into a field, to keep as it reads). */
export function escapeMarkup(text: string): string {
  return escape(text);
}

/**
 * escapeMarkup for text that may start paragraphs: a "#" (a heading) or "!image{" and the like
 * (an object) at the start of a paragraph is escaped too, as writeMarkup does, so it stays text.
 * `atStart`: the text goes at the start of a paragraph (each line after a "\n" in it always does).
 */
export function escapeMarkupLines(text: string, atStart: boolean): string {
  return escape(text).split('\n').map((line, i) => ((i > 0 || atStart) && startsMarker(line) ? '\\' + line : line)).join('\n');
}

/** Whether a paragraph's stored text starts with a heading's or an object's marker. */
export function startsMarker(line: string): boolean {
  return line.startsWith('#') || OBJECT_STARTS.some((s) => line.startsWith(s));
}

function escape(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ('\\*^_}'.includes(ch) || (ch === '@' && (text.startsWith('{', i + 1) || text.startsWith('cite{', i + 1) || text.startsWith('struct{', i + 1)))) out += '\\';
    out += ch;
  }
  return out;
}

/**
 * Whether a link's id can be written in SI text: a mention's, a citation's or an inline structure's
 * ends at its brace and is on one line, so an id with a brace, a line break or another control character in it (pasted from a
 * page that isn't an SI text) would end the link early and put lines of its own in the text. One
 * with no id, or of another kind, is no link at all.
 */
export const isWritableRef = (ref: string): boolean => /^(?:c:|struct:|cite:)[\s,]*[^\s,]/.test(ref) && !/[{}\\\p{Cc}\u2028\u2029]/u.test(ref);

const mentionOf = (r: Run): string => (r.ref?.startsWith(MENTION) ? r.ref.slice(MENTION.length) : '');
const structOf = (r: Run): string => (r.ref?.startsWith(STRUCT) ? r.ref.slice(STRUCT.length) : '');
/** The reference ids a run cites. */
export const citationsOf = (r: Run): string[] => (r.ref?.startsWith(CITE) ? r.ref.slice(CITE.length).split(',').map((x) => x.trim()).filter(Boolean) : []);

function linkText(r: Run): string {
  // (a link typed by hand with nothing in it stays what it is, @{} or @struct{})
  if (r.ref?.startsWith(MENTION)) return `@{${mentionOf(r)}}`;
  if (r.ref?.startsWith(STRUCT)) return `@struct{${structOf(r)}}`;
  return `@cite{${citationsOf(r).join(',')}}`;
}

function writeParagraph(p: Paragraph): string {
  const merged: Run[] = [];
  for (const r of p.runs) append(merged, r);
  const out: string[] = [];
  const obj = isObject(p);
  const align = storedAlign(p.align, obj);
  if (align) out.push(`!align{${align}}` + (merged.length || obj || p.heading ? ' ' : ''));
  const kind = (['figure', 'table', 'image'] as const).find((k) => p[k]);
  if (kind) out.push(`!${kind}{` + p[kind]!.replace(/[{}]/g, '') + (merged.length ? '} ' : '}'));
  else if (p.heading) out.push('#'.repeat(Math.min(p.heading, MAX_HEADING)) + ' ');
  let bold = false, italic = false, underline = false;
  let valign: VAlign = 'normal';
  merged.forEach((r, k) => {
    let text = r.ref ? linkText(r) : escape(r.text);
    if (k === 0 && !p.heading && !obj && !r.ref && (text.startsWith('#') || OBJECT_STARTS.some((s) => text.startsWith(s)))) text = '\\' + text;
    // (after an alignment, spaces before a figure's marker are read over)
    else if (k === 0 && align && !p.heading && !obj && !r.ref && OBJECT_STARTS.some((s) => text.trimStart().startsWith(s))) text = text.replace('!', '\\!');
    // close a superscript or subscript first (braces nest: it is opened again after what changes inside it), then bold and italic
    if (valign !== 'normal' && (valign !== vOf(r) || bold !== !!r.bold || italic !== !!r.italic || underline !== !!r.underline)) { out.push('}'); valign = 'normal'; }
    if (bold !== !!r.bold) { out.push('**'); bold = !!r.bold; }
    if (italic !== !!r.italic) { out.push('*'); italic = !!r.italic; }
    if (underline !== !!r.underline) { out.push('__'); underline = !!r.underline; }
    if (valign !== vOf(r)) { out.push(vOf(r) === 'super' ? '^{' : '_{'); valign = vOf(r); }
    out.push(text);
  });
  if (valign !== 'normal') out.push('}');
  if (underline) out.push('__');
  if (italic) out.push('*');
  if (bold) out.push('**');
  return out.join('');
}

/** Paragraphs as stored text. */
export function writeMarkup(paragraphs: readonly Paragraph[]): string {
  return paragraphs.map(writeParagraph).join('\n');
}

/** Every mentioned id, in order (repeats included). */
export const mentionsIn = (ps: readonly Paragraph[]): string[] => ps.flatMap((p) => p.runs.map(mentionOf).filter(Boolean));

/** Every cited reference id, in order. */
export const citationsIn = (ps: readonly Paragraph[]): string[] => ps.flatMap((p) => p.runs.flatMap(citationsOf));

/** The text with the markers taken out (mentions and citations as given by `label`). */
export function plainMarkup(text: string, label: (ref: string) => string = () => ''): string {
  return parseMarkup(text).map((p) => p.runs.map((r) => (r.ref ? label(r.ref) : r.text)).join('')).join('\n');
}

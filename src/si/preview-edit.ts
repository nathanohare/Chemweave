// Typing in the Live Preview: what an edit of the compiled document is (a change to a field's
// value, text of the person's own between the fields, or a change to text the program makes,
// which is refused), and the field's new stored value it makes.
//
// The text a field prints is its stored value, formatted: subscripts and superscripts, en
// dashes in ranges, markup taken out, words the program adds around it. The two are lined up
// character by character (a diff, of the stored value with its markers taken out), so a change
// to the printed text is made at the same place in the stored value; a change that touches only
// what the program added is refused.

import { escapeMarkupLines, isObjectLine, markerLength, parseMarkup, plainWithPlaces, startsMarker } from './markup';
import { captionSrc, editableSrc, parseSrc, type SourceSpan } from './source-map';
// (a name's printed characters and its italic asterisks, as nameRuns reads them: the stereo asterisk of
// (1R*) prints, also beside typed italics; coordinators #1162, from #1125)
import { isStereoStar, nameItalicStars, namePlainWithPlaces, typedItalics } from './chem-names';

/** What an edit of the preview's text at [start, end) is. */
export type EditKind =
  | { kind: 'field'; src: string }
  | { kind: 'custom'; at: number }
  | { kind: 'locked'; src: string }
  /** It runs over more than one source (a field and the text after it): refused. */
  | { kind: 'across' };

/** Sources whose stored value is the markup text format (escaped when typed into). Not a compound's name, whose only markup is its italics (markupOf). */
export function markupSrc(src: string): boolean {
  const s = parseSrc(src);
  if (!s) return false;
  return s.path === '@text' || s.path.startsWith('values.') || (s.owner === 's' && s.field === 'caption') || (s.owner === 'c' && (s.field === 'nmr' || s.field === 'references'));
}

/**
 * How a source's stored value is lined up with its printed text: as markup (true), as plain text
 * (false), or as a compound name ('name'), which is markup only for its italics (*…*, and \* for an
 * asterisk): its _, __ and the asterisk of (1R*) print as they are (chem-names.ts nameRuns).
 */
export type Markup = boolean | 'name';
export function markupOf(src: string): Markup {
  const s = parseSrc(src);
  return s?.owner === 'c' && s.field === 'name' ? 'name' : markupSrc(src);
}

/**
 * Text typed into a name, with each asterisk escaped (\*) so it prints. A backslash isn't escaped: a name
 * has no escape for one (chem-names.ts nameRuns prints a backslash as it is unless an asterisk follows), and
 * one before a typed asterisk still reads right (\\* prints a backslash and then the asterisk).
 */
function escapeNameStars(typed: string): string {
  return typed.split('*').join('\\*');
}

/**
 * A compound name with its stored [ra, rb) replaced by `typed`. A name is markup only for its
 * italics, so nothing but an asterisk is escaped, and only where it would turn italics on or off;
 * the italic asterisks in what is taken out stay (an emptied *…* goes).
 */
function nameEdit(raw: string, ra: number, rb: number, typed: string): string {
  const insert = rb <= ra;
  // (an escaped asterisk is taken out, or typed before, with its backslash)
  if (raw[ra] === '*' && raw[ra - 1] === '\\') ra--;
  if (insert) rb = ra;
  const toggles = typedItalics(raw);
  // (the italic asterisks in what is taken out, not an escaped one or a stereo asterisk, which go with it)
  const stars = toggles ? nameItalicStars(raw) : new Set<number>();
  let kept = '';
  for (let i = ra; i < rb; i++) if (stars.has(i)) kept += '*';
  let put = typed;
  if (toggles || typedItalics(raw.slice(0, ra) + typed + kept + raw.slice(rb))) put = escapeNameStars(typed);
  let head = raw.slice(0, ra) + put;
  let tail = kept + raw.slice(rb);
  let dropped = 0;
  // (a name has no escape for a backslash: one typed, or left by what was taken out, just before an italic
  // asterisk would turn that asterisk into a printed one; it goes after the asterisks instead, which prints
  // the same letters with only the backslash's own italics changed)
  if (toggles && head.endsWith('\\')) {
    let n = kept.length;
    for (let i = rb; raw[i] === '*' && stars.has(i); i++) n++;
    if (n) {
      head = head.slice(0, -1);
      tail = tail.slice(0, n) + '\\' + tail.slice(n);
      // (italics left with nothing in them go: "*tert*-butyl" with "tert" replaced by a backslash is "\-butyl"; only
      // when the asterisk before is an italic one of the name, not the stereo asterisk of (1R*) left just before it)
      if (head.length <= ra && stars.has(head.length - 1)) { head = head.slice(0, -1); tail = tail.slice(1); dropped = 2; }
    }
  }
  let out = head + tail;
  // (a name with italics typed: a stereo asterisk of (1R*) outside the edit whose ")" or "," the edit took
  // out, or whose letter it changed, would turn italics on; it stays an asterisk, escaped, as it was shown)
  if (toggles) {
    const shift = put.length + kept.length - (rb - ra) - dropped;
    const was: number[] = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === '*' && raw[i - 1] !== '\\' && !stars.has(i) && (i < ra || i >= rb)) was.push(i < ra ? i : i + shift);
    }
    for (const j of was.reverse()) if (out[j] === '*' && !isStereoStar(out, j)) out = out.slice(0, j) + '\\' + out.slice(j);
  }
  // (italics left with nothing in them go: "*tert*-butyl" with "tert" taken out is "-butyl", and with ")-*tert*" of
  // "(1R*)-*tert*-butyl" replaced by a backslash, "(1R\*\-butyl". Only two italic asterisks of the name side by side,
  // near the edit, that the edit brought together: not an escaped one or a stereo asterisk, and not an empty ** typed to
  // turn automatic italics off, which was side by side already, before the edit or after it)
  if (toggles) {
    const own = [...stars], gone = dropped ? 1 : 0;
    const before = own.filter((i) => i < ra).length - gone, after = own.filter((i) => i >= rb).length - (kept ? 0 : gone);
    for (let i = Math.max(0, ra - 2); i <= ra + put.length + kept.length + 2 && i < out.length - 1;) {
      const st = out[i] === '*' && out[i + 1] === '*' ? [...nameItalicStars(out)] : [];
      const k = st.indexOf(i);
      if (k >= 0 && st[k + 1] === i + 1 && k + 1 >= before && k < st.length - after) { out = out.slice(0, i) + out.slice(i + 2); i = Math.max(0, i - 1); } else i++;
    }
  }
  // (a name with no italics typed: taking out the ")" or "," after the stereo asterisk of (1R*) would make
  // that asterisk turn italics on; it stays an asterisk, escaped, as it was shown)
  if (!toggles && typedItalics(out)) {
    let esc = '';
    for (let i = 0; i < out.length; i++) {
      if (out[i] === '\\' && out[i + 1] === '*') { esc += '\\*'; i++; } else esc += out[i] === '*' ? '\\*' : out[i];
    }
    out = esc;
  }
  // (a name with nothing left to print is empty: no lone ** stays behind)
  return namePlainWithPlaces(out).plain ? out : '';
}

/** Whether a source's value can hold more than one paragraph (a text kept in its own file). */
export const manyParagraphs = (src: string): boolean => parseSrc(src)?.path === '@text';

/** Whether a source is a figure's or table's caption (captionSrc). */
const isCaption = (src: string): boolean => parseSrc(src)?.field === 'caption';

const CUSTOM = 'custom:';
/** Custom text (the person's own, typed between fields) is a source of its own: "custom:<item id>". */
export const customSrc = (id: string): string => CUSTOM + id;
export const isCustomSrc = (src: string): boolean => src.startsWith(CUSTOM);
export const customIdOf = (src: string): string => src.slice(CUSTOM.length);

/**
 * What an edit replacing [start, end) of the preview's text (`text`) with `typed` is. Typing at
 * the edge of a field goes into it (after the yield's "91" types more of the yield), except at a
 * field's start just after a space no field holds (the start of a sentence: a new sentence typed
 * there is the person's own); text typed outside every field is the person's own (custom text).
 */
export function editKind(spans: readonly SourceSpan[], start: number, end: number, typed: string, text = ''): EditKind {
  const writable = (src: string): boolean => editableSrc(src) || isCustomSrc(src);
  const lineOk = (src: string): boolean => !typed.includes('\n') || manyParagraphs(src) || isCustomSrc(src);
  if (end > start) {
    const over = spans.filter((s) => s.start < end && s.end > start);
    const srcs = [...new Set(over.map((s) => s.src))];
    if (!over.length) {
      // (a paragraph's end between two paragraphs of one field: joins them; else words Chemweave writes, a heading or the layout)
      const a = spans.find((x) => x.end === start), b = spans.find((x) => x.start === end);
      if (!typed && end === start + 1 && text[start] === '\n' && a && b && a.src === b.src && manyParagraphs(a.src) && editableSrc(a.src)) return { kind: 'field', src: a.src };
      return { kind: 'locked', src: '' };
    }
    if (srcs.length > 1) {
      const locked = over.find((s) => !writable(s.src));
      return locked ? { kind: 'locked', src: locked.src } : { kind: 'across' };
    }
    const src = srcs[0];
    // (part of it in a field and part outside every field: across)
    const inside = over.every((s) => s.start <= start && end <= s.end) || (start >= Math.min(...over.map((s) => s.start)) && end <= Math.max(...over.map((s) => s.end)) && !gapIn(spans, start, end, manyParagraphs(src) && editableSrc(src) ? { text, src } : undefined));
    if (!inside) return writable(src) ? { kind: 'across' } : { kind: 'locked', src };
    if (!writable(src)) return { kind: 'locked', src };
    return lineOk(src) ? { kind: 'field', src } : { kind: 'locked', src };
  }
  const at = start;
  const within = spans.find((s) => s.start < at && at < s.end);
  if (within) {
    if (!writable(within.src)) return { kind: 'locked', src: within.src };
    return lineOk(within.src) ? { kind: 'field', src: within.src } : { kind: 'locked', src: within.src };
  }
  // (a stretch of custom text emptied by the person, still there until the preview is drawn again: typing
  // there goes back into it, not into a field that ends or starts at the same place)
  const emptied = spans.find((s) => s.start === at && s.end === at && isCustomSrc(s.src));
  if (emptied) return { kind: 'field', src: emptied.src };
  const before = spans.find((s) => s.end === at);
  const after = spans.find((s) => s.start === at);
  if (before && writable(before.src) && lineOk(before.src)) return { kind: 'field', src: before.src };
  const sentenceStart = !before && at > 0 && /\s/.test(text[at - 1] ?? '') && text[at - 1] !== '\n';
  if (after && !sentenceStart && writable(after.src) && lineOk(after.src)) return { kind: 'field', src: after.src };
  // (a new paragraph right after a mention or a citation in the middle of a field that holds one: the field can't be split by the person's own text)
  // (between two mentions too, and after one a caption starts with: the words before a caption, "Figure S1. ", end in a space)
  if (typed.includes('\n') && !before) {
    const next = after ?? spans.find((s) => s.start > at);
    if (next && !lineOk(next.src) && writable(next.src) && !text.slice(at, next.start).includes('\n')
      && ((after && isCaption(next.src) && at > 0 && /\S/.test(text[at - 1] ?? '')) || spans.some((s) => s.src === next.src && s.end < at && !text.slice(s.end, at).includes('\n')))) return { kind: 'locked', src: next.src };
  }
  return { kind: 'custom', at };
}

/** Is any character of [start, end) outside every span? (`joins`: the paragraph mark between two of that field's stretches doesn't count) */
function gapIn(spans: readonly SourceSpan[], start: number, end: number, joins?: { text: string; src: string }): boolean {
  for (let i = start; i < end; i++) {
    if (spans.some((s) => s.start <= i && i < s.end)) continue;
    if (joins && joins.text[i] === '\n' && spans.some((s) => s.src === joins.src && s.end === i) && spans.some((s) => s.src === joins.src && s.start === i + 1)) continue;
    return true;
  }
  return false;
}

/** The most changes (characters taken out and put in) in the middle of a text that are lined up one by one. */
const LINE_UP_MOST = 2000;

/**
 * A diff of `a` and `b` (Myers, O((n+m)·d)): for each character of `b`, the character of `a` it
 * is (-1 for one only in `b`). A run of characters taken out of `a` next to a run put in `b` is
 * read as those characters changed one for one (a hyphen printed as an en dash, a lower-case
 * letter capitalized), so they still line up.
 */
export function lineUp(a: string, b: string): number[] {
  return lineUpMiddle(a, b).map;
}

/** `lineUp`, and, when the middle was too different to line up, the stretch [from, to) of `b` that was left. */
function lineUpMiddle(a: string, b: string): { map: number[]; gaveUp: [number, number] | null } {
  const out = new Array<number>(b.length).fill(-1);
  // (what is the same at both ends lines up as it is: the diff is of the middle)
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) { out[pre] = pre; pre++; }
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) { out[b.length - 1 - suf] = a.length - 1 - suf; suf++; }
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
  const n = A.length, m = B.length;
  if (!n || !m) return { map: out, gaveUp: null };
  const max = n + m, off = max + 1;
  const V = new Int32Array(2 * max + 3);
  V[off + 1] = 0;
  // each round's values before it (only the diagonals it can reach), to walk back
  const trace: { lo: number; v: Int32Array }[] = [];
  let D = -1;
  // (an edit past LINE_UP_MOST changes is a rewrite of the middle: it is not lined up, rather than held in memory round by round)
  for (let d = 0; d <= Math.min(max, LINE_UP_MOST) && D < 0; d++) {
    trace.push({ lo: -d - 1, v: V.slice(off - d - 1, off + d + 2) });
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) { x++; y++; }
      V[off + k] = x;
      if (x >= n && y >= m) { D = d; break; }
    }
  }
  if (D < 0) return { map: out, gaveUp: [pre, b.length - suf] };
  type Step = 0 | 1 | 2; // same, taken out of A, put in B
  const steps: Step[] = [];
  let x = n, y = m;
  for (let d = D; d >= 0; d--) {
    const t = trace[d];
    const get = (k: number): number => t.v[k - t.lo];
    const k = x - y;
    const down = k === -d || (k !== d && get(k - 1) < get(k + 1));
    const pk = down ? k + 1 : k - 1;
    const px = d === 0 ? 0 : get(pk), py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) { steps.push(0); x--; y--; }
    if (d > 0) { steps.push(down ? 2 : 1); if (down) y--; else x--; }
  }
  steps.reverse();
  let i = 0, j = 0, s = 0;
  while (s < steps.length) {
    if (steps[s] === 0) { out[pre + j] = pre + i; i++; j++; s++; continue; }
    // a block of taken-out and put-in characters: changed characters, paired in order
    const dels: number[] = [], ins: number[] = [];
    while (s < steps.length && steps[s] !== 0) { if (steps[s] === 1) dels.push(i++); else ins.push(j++); s++; }
    for (let q = 0; q < ins.length && q < dels.length; q++) out[pre + ins[q]] = pre + dels[q];
  }
  return { map: out, gaveUp: null };
}

/**
 * For each character of a field's `printed` text, the character of the stored value `raw` it is
 * (-1: one the program added). A markup value is lined up without its markers (found in one
 * pass), so a long field with a great deal of formatting is lined up as one without; `gaveUp`
 * is the stretch of `printed` that was too different from the stored text to be lined up, and
 * `hidden` the figures' and tables' lines that print nothing of the field.
 */
function lineUpStored(raw: string, printed: string, markup: Markup, kept?: KeptCaptions): { map: number[]; gaveUp: [number, number] | null; hidden: StoredLine[] } {
  if (!markup) return { ...lineUpMiddle(raw, printed), hidden: [] };
  const all = markup === 'name' ? namePlainWithPlaces(raw) : withoutLinks(raw, plainWithPlaces(raw));
  const hidden = markup === 'name' ? [] : hiddenObjects(raw, printed, kept);
  const { plain, at } = hidden.length ? withoutLines(all, hidden, raw.length) : all;
  const { map, gaveUp } = lineUpMiddle(plain, printed);
  return { map: map.map((j) => (j < 0 ? -1 : at[j])), gaveUp, hidden };
}

/** `plainWithPlaces` without the mentions' and citations' links: the program prints their labels, so no printed letter is one of an id's. */
function withoutLinks(raw: string, all: { plain: string; at: number[] }): { plain: string; at: number[] } {
  const links = linksIn(raw);
  if (!links.length) return all;
  const at: number[] = [];
  let plain = '', k = 0;
  for (let i = 0; i < all.at.length; i++) {
    const p = all.at[i];
    while (k < links.length && links[k][1] <= p) k++;
    if (k < links.length && p >= links[k][0]) continue;
    plain += all.plain[i];
    at.push(p);
  }
  return { plain, at };
}

/** A line of a stored text: its place, up to its line break. */
interface StoredLine { start: number; end: number; /** which line of the text it is */ line: number }

/** What a stored line prints as text of its own: its markers taken out, and a mention or citation, whose label the program writes. */
const ownText = (line: string): string => parseMarkup(line)[0].runs.map((r) => (r.ref ? '' : r.text)).join('');

/** Whether a figure or table (by its id) printed the caption kept with it, not the words on its line in the text. */
export type KeptCaptions = (kind: 'figure' | 'table', id: string) => boolean;

/** Whether an object's line is one whose figure or table printed its own caption. */
function keptByObject(line: string, kept: KeptCaptions): boolean {
  const p = parseMarkup(line)[0];
  return p.figure ? kept('figure', p.figure) : p.table ? kept('table', p.table) : false;
}

/** The captions a source's text has kept with its figures and tables, from the ones the compiled SI printed (compile-doc.ts ownCaptions). */
export function keptCaptionsOf(src: string, own: ReadonlySet<string> | undefined): KeptCaptions | undefined {
  const p = own?.size ? parseSrc(src) : null;
  const owner = p?.owner === 's' && p.field === 'content' ? p.id : p?.owner === 'f' && p.field === 'general' ? 'general' : null;
  return owner === null ? undefined : (kind, id) => own!.has(captionSrc(owner, kind, id));
}

/** A text's letters and digits, for telling whether a stored line is a printed paragraph. */
const lettersOf = (s: string): string => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

/**
 * The figure, table and picture lines of a section's text that print none of its text: one with no
 * caption on its line, or whose caption is kept with the figure itself (object-captions.ts), so the
 * words left on the line print nowhere. What is typed beside one must not be lined up with it.
 * `kept` says which figures and tables printed a caption kept with them, where the SI was compiled
 * here: two lines that read the same can't be told apart by what is printed.
 */
export function hiddenObjects(raw: string, printed: string, kept?: KeptCaptions): StoredLine[] {
  if (!raw.includes('!')) return [];
  const objects: (StoredLine & { text: string; own: boolean })[] = [], order: { text: string; object: boolean }[] = [];
  let start = 0, others = 0;
  for (const [i, line] of raw.split('\n').entries()) {
    const object = isObjectLine(line), text = ownText(line).trim();
    const own = object && !!text && !!kept && keptByObject(line, kept);
    if (object) objects.push({ start, end: start + line.length, line: i, text, own });
    else if (text) others++;
    if (text && !own) order.push({ text, object });
    start += line.length + 1;
  }
  const captioned = objects.filter((o) => o.text && !o.own).length;
  if (!objects.length) return [];
  const paras = printed.split('\n').filter((p) => p.trim());
  // (as many printed paragraphs as lines with text of their own tell it without reading them)
  if (!captioned || paras.length === others) return objects;
  if (paras.length === others + captioned) return objects.filter((o) => !o.text || o.own);
  // (each text's printed paragraphs, in order: the next one after the last found, without reading them all for each line)
  const shown = new Map<string, number[]>();
  paras.forEach((p, i) => { const l = lettersOf(p), at = shown.get(l); if (at) at.push(i); else shown.set(l, [i]); });
  const looked = new Map<string, number>();
  const found: boolean[] = [];
  let from = 0;
  for (const line of order) {
    const l = lettersOf(line.text), at = shown.get(l) ?? [];
    let k = looked.get(l) ?? 0;
    while (k < at.length && at[k] < from) k++;
    looked.set(l, k);
    if (k < at.length) from = at[k] + 1;
    if (line.object) found.push(k < at.length);
  }
  let k = 0;
  return objects.filter((o) => !(o.text && !o.own && found[k++]));
}

/** `plainWithPlaces` without the given lines, each with the line break after it (the last of the text: the one before it). */
function withoutLines(all: { plain: string; at: number[] }, lines: readonly StoredLine[], length: number): { plain: string; at: number[] } {
  const at: number[] = [];
  let plain = '', k = 0;
  for (let i = 0; i < all.at.length; i++) {
    const p = all.at[i];
    while (k < lines.length && lines[k].end < p) k++;
    if (k < lines.length && p >= lines[k].start) continue;
    plain += all.plain[i];
    at.push(p);
  }
  const last = lines[lines.length - 1], end = at.length - 1;
  if (last.end >= length && plain[end] === '\n' && lines.some((l) => l.start === at[end] + 1)) return { plain: plain.slice(0, -1), at: at.slice(0, -1) };
  return { plain, at };
}

/**
 * A paragraph's end between two of a source's spans, in printedOf's `marked`. A line break typed since
 * the document was compiled is in a span, so the two are told apart: Enter at the end of the paragraph
 * before a figure and typing at the start of the one after it come out as the same text otherwise.
 */
const PARA_END = '\uffff';
/**
 * Words the program writes between two of a source's spans in one paragraph (a mention's or citation's
 * label), in printedOf's `marked`. The words themselves aren't in the printed text, so what is typed just
 * before a label and what is typed just after it come out as the same text otherwise.
 */
const LABEL = '\ufffe';
const unlabelled = (s: string): string => s.split(LABEL).join('');
const unmarked = (s: string): string => unlabelled(s).split(PARA_END).join('\n');
/** Printed text with the marks' own characters, which a paste can hold, read as the replacement character (as long, so places stay). */
const noMarks = (s: string): string => s.replace(/[\ufffe\uffff]/g, '\ufffd');

/**
 * The printed text of a source: its spans' text in order, a paragraph's end between spans of different
 * paragraphs. `marked`: the same with those ends, and the labels between spans, marked, for applyPrintedChange.
 */
export function printedOf(text: string, spans: readonly SourceSpan[], src: string): { printed: string; marked: string; at: (docPos: number) => number } {
  const mine = spans.filter((s) => s.src === src).sort((a, b) => a.start - b.start);
  let marked = '', length = 0;
  const starts: { doc: number; at: number; end: number }[] = [];
  mine.forEach((s, i) => {
    const between = i ? text.slice(mine[i - 1].end, s.start) : '';
    // (a label that ends its paragraph is there too, so what is typed on its two sides is told apart)
    if (between.includes('\n')) { marked += between.startsWith('\n') ? PARA_END : LABEL + PARA_END; length++; }
    if (between && !between.endsWith('\n')) marked += LABEL;
    starts.push({ doc: s.start, at: length, end: s.end });
    marked += noMarks(text.slice(s.start, s.end));
    length += s.end - s.start;
  });
  const at = (docPos: number): number => {
    let best = starts[0];
    for (const x of starts) if (x.doc <= docPos) best = x;
    return best ? best.at + Math.min(docPos, best.end) - best.doc : 0;
  };
  return { printed: unmarked(marked), marked, at };
}

/**
 * The stored value after the printed text [pa, pb) of a field (whose stored value is `raw` and
 * printed text is `printed`) is replaced with `typed`; null when the change is to characters the
 * program added (they aren't in the stored value). `afterLabel`: typing at a place just after a mention's
 * or citation's label, whose link in the stored text it goes after. `ownKept`: see `kept` of hiddenObjects.
 */
export function applyToRaw(raw: string, printed: string, pa: number, pb: number, typed: string, markup: Markup, afterLabel = false, ownKept?: KeptCaptions): string | null {
  const { map, gaveUp } = lineUpStored(raw, printed, markup, ownKept);
  // every printed character changed must be one of the stored value's
  for (let i = pa; i < pb; i++) if (map[i] < 0) return null;
  // (a place in text that is mostly rewritten is not known: refused, rather than put somewhere near it)
  // (at the stretch's far end the character after is known: it goes before that one, not after the character before)
  const atFarEnd = pb <= pa && !!gaveUp && gaveUp[0] < pa && pa === gaveUp[1];
  if (pb <= pa && gaveUp && gaveUp[0] < pa && pa < gaveUp[1]) return null;
  if (atFarEnd && !(pa < printed.length && map[pa] >= 0)) return null;
  let ra: number;
  // (typing at a paragraph's start: where that paragraph starts in the stored text; -1 otherwise)
  let paraStart = -1;
  if (pb > pa) ra = map[pa];
  else if (atFarEnd) ra = map[pa];
  else {
    // typing at a place: after the stored character before it, or before the one after it
    let i = pa - 1;
    while (i >= 0 && map[i] < 0) i--;
    let k = pa;
    while (k < printed.length && map[k] < 0) k++;
    // (at a printed paragraph's start, the start of the stored line that holds the next printed character: between
    // it and the paragraph printed before there can be stored lines of which nothing is printed here, an empty one,
    // or a figure's or table's whose caption is its own, and text put in one of those is lost or a paragraph apart)
    const next = k < printed.length ? map[k] : -1;
    const lineStart = next > 0 ? raw.lastIndexOf('\n', next - 1) + 1 : 0;
    if (next >= 0 && lineStart > (i >= 0 ? map[i] : -1) && (i < 0 || printed[pa - 1] === '\n' || raw[map[i]] === '\n')) {
      paraStart = lineStart;
      ra = i >= 0 ? lineStart : next;
    } else if (i >= 0) {
      ra = map[i] + 1;
      if (raw[map[i]] === '\n') paraStart = ra;
    } else {
      paraStart = 0;
      ra = next >= 0 ? next : raw.length;
    }
    const linkEnd = afterLabel && markup && markup !== 'name' ? afterLinks(raw, i >= 0 ? map[i] + 1 : 0, next) : -1;
    if (linkEnd >= 0) { ra = linkEnd; paraStart = -1; }
  }
  let rb = pb > pa ? map[pb - 1] + 1 : ra;
  if (markup === 'name') return nameEdit(raw, ra, rb, typed);
  if (markup && pb > pa) {
    const lineOf = (i: number): number => (i > 0 ? raw.lastIndexOf('\n', i - 1) + 1 : 0);
    const linkGoes = (): boolean => linksIn(raw).some(([a, b]) => a >= ra && b <= rb);
    // the last paragraph taken out with the paragraph's end before it, over a figure's or table's line (or it is
    // that line's caption), or over a paragraph that is only a mention or citation: only its own words go, as the line stays
    if (!typed && pb - pa > 1 && printed[pa] === '\n' && (pb === printed.length || printed[pb] === '\n') && (objectStartsIn(raw, ra, rb) || linkGoes())) {
      const line = lineOf(map[pa + 1]);
      ra = map[pa + 1];
      const text = line + markerLength(raw.slice(line, rb));
      // (a heading's or alignment's marker goes with its words)
      if (!isObjectLine(raw.slice(line, rb)) && /^[*_^{]*$/.test(raw.slice(text, ra))) ra = line;
    }
    // (a figure or table between two paragraphs isn't deleted with them)
    if (objectStartsIn(raw, ra, rb)) return null;
    // (nor a mention or citation: its label can't be selected, so one here is between the words taken out, not one of them)
    if (linkGoes()) return null;
    // a paragraph's end taken out: with it the empty lines after it, which print nothing, and a heading's marker
    if (printed[pb - 1] === '\n' && !typed.endsWith('\n')) {
      const from = lineOf(ra);
      const alone = ra === 0 || from + markerLength(raw.slice(from, ra)) >= ra;
      // (a figure's or table's caption printed from its line: the line stays, with its own line break, without the caption)
      if (!typed && (pa === 0 || printed[pa - 1] === '\n') && isObjectLine(raw.slice(from, ra))) rb = map[pb - 1];
      else if (alone && !typed) ra = from; // (a whole paragraph: the one after it stays as it is)
      else {
        // (the paragraph after it has no text yet, or only spaces: its own line break stays)
        const joins = pb < printed.length && printed[pb] !== '\n';
        let end = raw.indexOf('\n', rb);
        while (joins && end >= 0 && !raw.slice(rb, end).trim() && !(map[pb] >= rb && map[pb] < end)) { rb = end + 1; end = raw.indexOf('\n', rb); }
        const line = raw.slice(rb, end < 0 ? raw.length : end);
        if (isObjectLine(line)) return null;
        if (joins) rb += markerLength(line);
      }
    }
  }
  // (a change that would land inside a mention or citation: its printed label was matched to letters of its id)
  if (markup && insideLink(raw, ra, rb)) return null;
  // (an escaped character starts with its backslash: what is typed before it goes before that)
  if (markup) {
    const insert = rb <= ra;
    if (ra > 0 && raw[ra - 1] === '\\' && !escapedAt(raw, ra - 1)) ra--;
    if (insert) rb = ra;
    else if (rb - 1 > ra && raw[rb - 1] === '\\' && !escapedAt(raw, rb - 1)) rb--;
  }
  // Typing at the start of a heading's or a captioned object's text (its "# " or "!figure{…} " is
  // not printed) goes after its marker, before the character after the place, as at the first
  // paragraph; what is typed up to a paragraph mark goes before the marker, so Enter there leaves
  // the heading a heading.
  if (markup && paraStart >= 0 && rb <= ra) {
    const end = raw.indexOf('\n', paraStart);
    const line = raw.slice(paraStart, end < 0 ? raw.length : end);
    const len = markerLength(line);
    if (len > 0 && ra <= paraStart + line.length) {
      let k = pa;
      while (k < printed.length && map[k] < 0) k++;
      let into = k < printed.length && map[k] >= paraStart + len && map[k] <= paraStart + line.length ? map[k] : paraStart + len;
      if (into > paraStart + len && raw[into - 1] === '\\' && !escapedAt(raw, into - 1)) into--;
      const nl = typed.lastIndexOf('\n');
      const head = nl >= 0 ? escapeMarkupLines(typed.slice(0, nl + 1), true) : '';
      return raw.slice(0, paraStart) + head + raw.slice(paraStart, into) + escapeMarkupLines(typed.slice(nl + 1), false) + raw.slice(into);
    }
  }
  // (a "#" or "!figure{" typed at a paragraph's start stays text, not a heading or an object; so
  // does one already after the place that the typed text's last paragraph mark puts at a paragraph
  // start, unless it was at one already: Enter at a heading's start leaves it a heading)
  let put = markup ? escapeMarkupLines(typed, ra === 0 || raw[ra - 1] === '\n') : typed;
  const nl = put.lastIndexOf('\n');
  const wasStart = rb === 0 || raw[rb - 1] === '\n';
  if (markup && nl >= 0 && !startsMarker(put.slice(nl + 1)) && startsMarker(put.slice(nl + 1) + raw.slice(rb)) && !(nl === put.length - 1 && wasStart)) put = put.slice(0, nl + 1) + '\\' + put.slice(nl + 1);
  if (!markup) return raw.slice(0, ra) + put + raw.slice(rb);
  if (rb <= ra) return keepParagraphText(raw, raw.slice(0, ra) + put + raw.slice(rb), ra, rb);
  // the markers in what is taken out stay (a selection from inside a subscript to after it
  // leaves the subscript closed); the typed text goes before them, in the look of the first
  // character taken out; formatting left empty goes
  let kept = markersIn(raw, ra, rb);
  let [a, b] = [ra, rb];
  const joined = joinToggles(raw, ra, rb, put === '');
  if (joined) [a, b, kept] = joined;
  let out = raw.slice(0, a) + put + kept + raw.slice(b);
  const lo = Math.max(0, a - 3);
  let hi = a + put.length + kept.length + 3;
  for (let again = true; again;) {
    again = false;
    for (const e of EMPTY) {
      const i = out.indexOf(e, lo);
      if (i >= 0 && i + e.length <= hi && !escapedAt(out, i)) { out = out.slice(0, i) + out.slice(i + e.length); hi -= e.length; again = true; }
    }
  }
  return keepParagraphText(raw, out, ra, rb);
}

/** Whether a figure's, table's or picture's line of the stored text starts in [ra, rb). */
function objectStartsIn(raw: string, ra: number, rb: number): boolean {
  let at = ra === 0 || raw[ra - 1] === '\n' ? ra : raw.indexOf('\n', ra) + 1;
  while (at < rb && (at > 0 || ra === 0)) {
    const end = raw.indexOf('\n', at);
    if (isObjectLine(raw.slice(at, end < 0 ? raw.length : end))) return true;
    if (end < 0) return false;
    at = end + 1;
  }
  return false;
}

/**
 * An edit at `ra` that makes its paragraph start like a heading or an object ("#", "!figure{"),
 * which it didn't before (the "{" of "!image{" typed after a pause, or the text before a "#"
 * taken out): the paragraph's start escaped, so it stays the text it reads as.
 */
function keepParagraphText(raw: string, out: string, ra: number, rb: number): string {
  const ps = ra > 0 ? raw.lastIndexOf('\n', ra - 1) + 1 : 0;
  if (!startsMarker(out.slice(ps)) || startsMarker(raw.slice(ps))) return out;
  // (a heading or object of the stored text's own, after a paragraph taken out whole, stays one)
  const rest = raw.slice(rb);
  if ((rb === 0 || raw[rb - 1] === '\n') && startsMarker(rest) && out.slice(ps) === rest) return out;
  return out.slice(0, ps) + '\\' + out.slice(ps);
}

const LINKS = /@(?:cite|struct)?\{[^{}]*\}/g;
/** Where the mentions, citations and structure links of a stored text are, in order. */
const linksIn = (raw: string): [number, number][] => [...raw.matchAll(LINKS)].filter((m) => !escapedAt(raw, m.index)).map((m) => [m.index, m.index + m[0].length]);
/** Whether ra or rb falls strictly inside a mention, citation or structure link of the stored text. */
function insideLink(raw: string, ra: number, rb: number): boolean {
  return linksIn(raw).some(([a, b]) => (a < ra && ra < b) || (a < rb && rb < b));
}

/**
 * Where text typed after the last mention or citation of the stored text [from, to) goes (`to` -1: up to the
 * end of its line; only a link of the line `to` is on counts): after the link, and after the superscript or
 * subscript that ends with it, or the bold, italics or underline of the link alone; -1 with no link there.
 */
function afterLinks(raw: string, from: number, to: number): number {
  const lineEnd = raw.indexOf('\n', from);
  const most = to >= 0 ? to : lineEnd < 0 ? raw.length : lineEnd;
  const least = Math.max(from, most > 0 ? raw.lastIndexOf('\n', most - 1) + 1 : 0);
  const last = linksIn(raw).filter(([a, b]) => a >= least && b <= most).pop();
  if (!last) return -1;
  const toks = markerTokens(raw);
  // the looks turned on just before the link (an odd one of its kind on the line), with nothing but other links between
  const line = toks.filter((t) => t.end <= last[0] && t.start >= raw.lastIndexOf('\n', last[0]) + 1);
  const own = new Set<Marker['kind']>();
  for (let i = line.length - 1, at = last[0]; i >= 0 && line[i].end === at && (line[i].kind !== 'other' || raw[line[i].start] === '@'); at = line[i--].start) {
    const { kind } = line[i];
    if (kind === 'other') continue;
    if (line.filter((t) => t.kind === kind).length % 2) own.add(kind);
  }
  let end = last[1];
  for (const t of toks) {
    if (t.start < end) continue;
    if (t.start > end || t.end > most || !(raw[end] === '}' || own.delete(t.kind))) break;
    end = t.end;
  }
  return end;
}

/** A bold, italic or underline marker (each turns its look on or off), or another (a superscript's, a link), of stored markup: where it is. */
type Marker = { start: number; end: number; kind: '**' | '*' | '__' | 'other' };

/** The markers of stored markup as parseLine reads them (a paragraph's own marker and escaped characters aside). */
function markerTokens(raw: string): Marker[] {
  const out: Marker[] = [];
  let base = 0;
  for (const line of raw.split('\n')) {
    let i = markerLength(line), valign = false;
    while (i < line.length) {
      const ch = line[i], nxt = line[i + 1] ?? '';
      const at = base + i;
      if (ch === '\\' && nxt) { i += 2; continue; }
      if (ch === '@') {
        LINK_AT.lastIndex = i;
        const m = LINK_AT.exec(line);
        if (m) { out.push({ start: at, end: at + m[0].length, kind: 'other' }); i += m[0].length; continue; }
      }
      if ((ch === '_' && nxt === '_') || (ch === '*' && nxt === '*')) { out.push({ start: at, end: at + 2, kind: ch === '*' ? '**' : '__' }); i += 2; }
      else if (ch === '*') { out.push({ start: at, end: at + 1, kind: '*' }); i += 1; }
      else if ((ch === '^' || ch === '_') && nxt === '{' && !valign) { out.push({ start: at, end: at + 2, kind: 'other' }); valign = true; i += 2; }
      else if (ch === '}' && valign) { out.push({ start: at, end: at + 1, kind: 'other' }); valign = false; i += 1; }
      else i += 1;
    }
    base += line.length + 1;
  }
  return out;
}

/**
 * Bold, italic and underline markers that an edit taking out [ra, rb) would put side by side
 * with two of one kind among them ("The *quick* fox" without "quick" leaves "**", read as bold;
 * "*a* *b*" without the space, "*a**b*"): [from, to) of the stored text replaced and the markers
 * that take their place, each kind once if it was there an odd number of times (turning a look
 * on and off again is nothing). The markers before the place count only when nothing is typed
 * there. Null when there are no two of a kind, or a superscript's or subscript's marker is among
 * them (left to the edit as it is).
 */
function joinToggles(raw: string, ra: number, rb: number, withBefore: boolean): [number, number, string] | null {
  const toks = markerTokens(raw);
  let from = ra, to = rb;
  const count = { '**': 0, '*': 0, '__': 0 };
  for (const t of toks) {
    if (t.start >= ra && t.end <= rb) {
      if (t.kind === 'other') { if (!raw.startsWith('@', t.start)) return null; }     // (a link taken out goes with the text)
      else count[t.kind]++;
    }
  }
  if (withBefore) {
    for (let j = toks.length - 1; j >= 0; j--) {
      const t = toks[j];
      if (t.end > from) continue;
      if (t.end < from || t.kind === 'other') break;
      count[t.kind]++;
      from = t.start;
    }
  }
  for (const t of toks) {
    if (t.start < to) continue;
    if (t.start > to || t.kind === 'other') break;
    count[t.kind]++;
    to = t.end;
  }
  if (count['**'] < 2 && count['*'] < 2 && count['__'] < 2) return null;
  return [from, to, (count['**'] % 2 ? '**' : '') + (count['*'] % 2 ? '*' : '') + (count['__'] % 2 ? '__' : '')];
}

/** Formatting with nothing in it, taken out after an edit. */
const EMPTY = ['^{}', '_{}', '****', '____'];

/** Is the character at `i` escaped (an odd number of backslashes before it)? */
function escapedAt(s: string, i: number): boolean {
  let n = 0;
  while (i - 1 - n >= 0 && s[i - 1 - n] === '\\') n++;
  return n % 2 === 1;
}

const LINK_AT = /@(?:cite|struct)?\{[^{}]*\}/y;
/** The formatting markers of [ra, rb) of stored markup, in order (its characters left out, and a paragraph's own marker: the "}" of an "!align{right} " is no formatting). */
export function markersIn(raw: string, ra = 0, rb = raw.length): string {
  return markerTokens(raw).filter((t) => t.start >= ra && t.end <= rb && raw[t.start] !== '@').map((t) => raw.slice(t.start, t.end)).join('');
}

/**
 * Where an edit of the text is, from the text before and after it and the selection before it:
 * the stretch [start, end) of `before` replaced, and what by. A change can often be put in more
 * than one place (a space typed before a space); the one at the selection is taken.
 */
export function locateEdit(before: string, after: string, selStart: number, selEnd: number): { start: number; end: number; typed: string } {
  let pre = 0;
  while (pre < before.length && pre < after.length && before[pre] === after[pre]) pre++;
  let suf = 0;
  while (suf < before.length - pre && suf < after.length - pre && before[before.length - 1 - suf] === after[after.length - 1 - suf]) suf++;
  const removed = before.length - pre - suf, added = after.length - pre - suf;
  // the leftmost place the same change could be
  let suf2 = 0;
  while (suf2 < before.length && suf2 < after.length && before[before.length - 1 - suf2] === after[after.length - 1 - suf2]) suf2++;
  let pre2 = 0;
  while (pre2 < before.length - suf2 && pre2 < after.length - suf2 && before[pre2] === after[pre2]) pre2++;
  const fits = (s: number): boolean => before.slice(0, s) === after.slice(0, s) && before.slice(s + removed) === after.slice(s + added);
  const at = (s: number) => ({ start: s, end: s + removed, typed: after.slice(s, s + added) });
  const lo = Math.min(pre2, pre);
  if (lo < pre) {
    const collapsed = selStart === selEnd;
    const wants: ((s: number) => boolean)[] = [
      (s) => s === selStart && (!collapsed || removed === 0),
      (s) => collapsed && s + removed === selStart,
      (s) => collapsed && s === selStart,
    ];
    for (const w of wants) for (let s = lo; s <= pre; s++) if (w(s) && fits(s)) return at(s);
  }
  return at(pre);
}

/**
 * The fields' stretches after an edit of [start, end) of the text by `delta` characters (`into`:
 * the field edited, which grows or shrinks; null for custom text, whose own stretch is added by
 * the caller). A field's stretch ending at `start` is the one edited only when text is put in at
 * its end (start === end); taking out what follows it (the paragraph mark joining it to the
 * field's next paragraph) leaves it as it is.
 */
export function shiftSpans(spans: readonly SourceSpan[], start: number, end: number, delta: number, into: string | null): SourceSpan[] {
  const out: SourceSpan[] = [];
  // (the text put in, [start, start + put) after the edit, goes in the first of the field's stretches reaching the edit)
  const put = end - start + delta;
  let given = false;
  for (const s of spans) {
    // an empty span right at the insertion point (a custom text whose characters were all deleted)
    // is the one edited when it is `into`, and otherwise stays before or moves after the text put in
    if (start === end && s.start === start && s.end === start) {
      if (into && s.src === into && !given && !spans.some((x) => x.src === into && x.start < start && start < x.end)) {
        given = true;
        out.push({ ...s, start, end: start + Math.max(0, put) });
      } else out.push(given ? { ...s, start: s.start + delta, end: s.end + delta } : s);
      continue;
    }
    if (s.end <= start && !(into && s.src === into && s.end === start && start === end && !spans.some((x) => x.src === into && x.start < start && start < x.end))) { out.push(s); continue; }
    // (an empty stretch of custom text typed at is the one edited: it takes the text in, not moved past it)
    if (s.start >= end && !(into && s.src === into && s.start === end && s.end > end && start === end && !spans.some((x) => x !== s && x.src === into && x.end === start))) {
      out.push({ ...s, start: s.start + delta, end: s.end + delta });
      continue;
    }
    // a stretch of the field edited: what of it the edit takes out goes (a selection over the
    // paragraph mark between two of its stretches shortens both), and the text put in is in it
    if (into && s.src === into) {
      let ns = s.start < start ? s.start : s.start >= end ? s.start + delta : start;
      let ne = s.end <= start ? s.end : s.end >= end ? s.end + delta : start;
      if (put > 0) {
        if (!given) { given = true; ns = Math.min(ns, start); ne = Math.max(ne, start + put); }
        else { ns = Math.max(ns, start + put); ne = Math.max(ne, ns); }
      }
      out.push({ ...s, start: ns, end: ne });
    }
    // the stretch edited (or one the edit reaches into)
    else if (s.start >= start) out.push({ ...s, start: s.start + delta, end: s.end + delta });
    else out.push({ ...s, end: Math.max(s.start, s.end + (s.end >= end ? delta : 0)) });
  }
  return out.filter((s) => s.end > s.start || isCustomSrc(s.src));
}

/**
 * The changes from one printed text of a field to another, each on its own ([pa, pb) of `before`
 * replaced by `typed`), in order. Two edits far apart in one field (made before it was saved) are
 * two changes, so what is between them is left as it is stored, formatting and all.
 */
export function printedHunks(before: string, now: string): { pa: number; pb: number; typed: string }[] {
  const map = lineUp(before, now);
  const out: { pa: number; pb: number; typed: string }[] = [];
  let prev = -1;
  let open: number | null = null;
  for (let i = 0; i <= now.length; i++) {
    const m = i < now.length ? map[i] : before.length;
    const same = i === now.length || (m > prev && before[m] === now[i]);
    if (!same) { if (open === null) open = i; continue; }
    const from = open ?? i;
    if (m > prev + 1 || i > from) out.push({ pa: prev + 1, pb: m, typed: now.slice(from, i) });
    open = null;
    prev = m;
  }
  return out;
}

/** How many characters of one text or the other differ between their same start and their same end. */
function differing(a: string, b: string): number {
  let pre = 0, suf = 0;
  const most = Math.min(a.length, b.length);
  while (pre < most && a[pre] === b[pre]) pre++;
  while (suf < most - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  return Math.max(a.length, b.length) - pre - suf;
}

/** The most texts between labels, times those taken out, that are told apart when some are taken out whole. */
const MAX_EMPTIED = 20000;

/**
 * The texts `now` of a field between its labels, with '' put in for each of `was` taken out whole (the labels
 * on its two sides are then one stretch): those that leave the least changed. Null when there are more than before.
 */
function withEmptied(was: readonly string[], now: readonly string[]): string[] | null {
  const gone = was.length - now.length;
  if (gone <= 0) return gone ? null : [...now];
  if (gone * was.length > MAX_EMPTIED) return null;
  // least[i][g]: the least changed in was[i..] when g of them are taken out
  const least = Array.from({ length: was.length + 1 }, () => new Array<number>(gone + 1).fill(Infinity));
  least[was.length][0] = 0;
  const keep = (i: number, g: number): number => { const j = i - (gone - g); return j >= 0 && j < now.length && least[i + 1][g] < Infinity ? differing(was[i], now[j]) + least[i + 1][g] : Infinity; };
  const drop = (i: number, g: number): number => (g > 0 ? was[i].length + least[i + 1][g - 1] : Infinity);
  for (let i = was.length - 1; i >= 0; i--) for (let g = 0; g <= gone; g++) least[i][g] = Math.min(keep(i, g), drop(i, g));
  const out: string[] = [];
  for (let i = 0, g = gone; i < was.length; i++) {
    if (keep(i, g) <= drop(i, g)) out.push(now[i - (gone - g)]);
    else { out.push(''); g--; }
  }
  return out;
}

/**
 * printedHunks of two of printedOf's `marked` texts, with their places in the text without the labels. The
 * text on each side of a label is compared on its own, so a change beside a label is on the side it was made.
 */
function markedHunks(before: string, now: string): { pa: number; pb: number; typed: string; afterLabel?: boolean }[] {
  const was = before.split(LABEL), parts = now.split(LABEL);
  // (a paragraph between two others whose words are all gone, its label alone left: nothing marks it, and the texts on
  // its two sides are one with one paragraph's end. They are told apart again)
  for (let k = 0; k + 1 < was.length && parts.length < was.length; k++) {
    const head = was[k].slice(0, was[k].lastIndexOf(PARA_END) + 1);
    if (!head || head === was[k] || !was[k + 1].startsWith(PARA_END)) continue;
    const one = parts.indexOf(head + was[k + 1].slice(1));
    if (one >= 0) parts.splice(one, 1, head, was[k + 1]);
  }
  const is = withEmptied(was, parts);
  if (!is) return printedHunks(unlabelled(before), unlabelled(now));
  // (a paragraph whose typed text is all gone but that holds a label is still there: only its text was deleted, not the
  // paragraph's end, which nothing marks once there is no text on its one side)
  const texts = is.map((x, k) => {
    const w = was[k];
    if (w.startsWith(PARA_END) && k > 0 && was[k - 1] && !is[k - 1] && !x.startsWith(PARA_END)) return PARA_END + x;
    if (w.endsWith(PARA_END) && k + 1 < was.length && was[k + 1] && !is[k + 1] && !x.endsWith(PARA_END)) return x + PARA_END;
    return x;
  });
  let at = 0;
  return was.flatMap((w, k) => {
    const from = at, x = texts[k];
    at += w.length;
    if (w === x) return [];
    // (typing just after the label, also when the letter typed is the one that was there)
    if (k > 0 && x.length > w.length && x.endsWith(w)) return [{ pa: from, pb: from, typed: x.slice(0, x.length - w.length), afterLabel: true }];
    return printedHunks(w, x).map((h) => ({ pa: from + h.pa, pb: from + h.pb, typed: h.typed, afterLabel: k > 0 && h.pa === 0 }));
  });
}

/** Whether a label is inside a stretch of a `marked` text (its places are those without the labels). */
function labelInside(marked: string, { start, end }: TakenOut): boolean {
  let at = 0;
  return marked.split(LABEL).slice(0, -1).some((part) => { at += part.length; return at > start && at < end; });
}

/** More changes than this in one write are taken as one rewrite of the field. */
const MAX_HUNKS = 40;

/** What deleting alone has taken out of a field's printed text: [start, end) of the text it began from. */
export interface TakenOut { start: number; end: number }

/**
 * What was taken out of a printed text once [start, end) of it as it is now is deleted too (`had`: what
 * was before, undefined for nothing yet): one stretch while each deletion touches the last, else null.
 */
export function takeOut(had: TakenOut | undefined, start: number, end: number): TakenOut | null {
  if (!had) return { start, end };
  return start <= had.start && had.start <= end ? { start, end: had.end + (end - had.start) } : null;
}

/** The one change that is the deletion of `took` (with the paragraph's end beside it, gone with a paragraph's last letter), or null when `now` isn't that. */
function deletionOf(marked: string, now: string, took: TakenOut): { pa: number; pb: number; typed: string } | null {
  const { start: a, end: b } = took, before = unlabelled(marked);
  for (const [pa, pb] of [[a, b], [a, b + 1], [a - 1, b]]) {
    if (pa < 0 || pb > before.length || pb <= pa || before.length - (pb - pa) !== now.length) continue;
    if ((pb > b && before[b] !== PARA_END) || (pa < a && before[pa] !== PARA_END)) continue;
    if (before.slice(0, pa) + before.slice(pb) !== now) continue;
    // (a paragraph that holds a label too is still there: only its words go)
    return pb - pa > b - a && labelInside(marked, { start: a - 1, end: b + 1 }) ? { pa: a, pb: b, typed: '' } : { pa, pb, typed: '' };
  }
  return null;
}

/**
 * The stored value after its printed text went from `before` to `now` (printedOf's `marked`, or its
 * `printed` where there is only that): each change put in on its own (null: one touches words the
 * program writes). `took`: what was deleted, when the change is that alone; of two paragraphs that read
 * the same, the texts don't say which. `kept`: see hiddenObjects.
 */
export function applyPrintedChange(raw: string, markedBefore: string, markedNow: string, markup: Markup, took?: TakenOut | null, kept?: KeptCaptions): string | null {
  const before = unlabelled(markedBefore), now = unlabelled(markedNow);
  // (a label that starts or ends the field has nothing of the field's on its other side: only the stored text says it is there)
  if (markup && markup !== 'name') {
    const links = linksIn(raw), first = links[0], last = links[links.length - 1];
    const lead = first && /^[*_^{]*$/.test(raw.slice(Math.min(first[0], markerLength(raw.split('\n', 1)[0])), first[0])) ? LABEL : '';
    const tail = last && /^[*_}]*$/.test(raw.slice(last[1])) ? LABEL : '';
    markedBefore = lead + markedBefore + tail;
    markedNow = lead + markedNow + tail;
  }
  // (text taken out on both sides of a label is two deletions: the label is still there)
  const known = took && !labelInside(markedBefore, took) ? deletionOf(markedBefore, now, took) : null;
  let hunks: ReturnType<typeof markedHunks> = known ? [known] : markedHunks(markedBefore, markedNow);
  // (many changes, as a field retyped, aren't separate edits but one rewrite: one change, as before)
  if (hunks.length > MAX_HUNKS) {
    let pre = 0;
    while (pre < before.length && pre < now.length && before[pre] === now[pre]) pre++;
    let suf = 0;
    while (suf < before.length - pre && suf < now.length - pre && before[before.length - 1 - suf] === now[now.length - 1 - suf]) suf++;
    hunks = [{ pa: pre, pb: before.length - suf, typed: now.slice(pre, now.length - suf) }];
  }
  const wasEnd = (i: number): boolean => i < 0 || before[i] === '\n' || before[i] === PARA_END;
  let out = raw, printed = unmarked(before);
  // (from the last change back: the places of the ones before it don't move)
  hunks.reverse();
  for (const [i, h] of hunks.entries()) {
    let { pa, pb } = h;
    // (a change isn't moved back over the one before it)
    const least = hunks[i + 1]?.pb ?? 0;
    const typed = unmarked(h.typed);
    if (printed.slice(pa, pb) === typed) continue;
    // (a whole paragraph deleted whose first letters are the next one's too, when what was deleted isn't known: read as that paragraph and its
    // end, not as from its middle to the middle of the next, which takes in what is between the two)
    if (!typed && !known && before.slice(pa, pb).match(/[\n\uffff]/)) {
      let k = 0;
      while (pa - k > least && before[pa - k - 1] === before[pb - k - 1] && !wasEnd(pa - k - 1)) k++;
      if (wasEnd(pa - k - 1) && wasEnd(pb - k - 1)) { pa -= k; pb -= k; }
    }
    const next = applyToRaw(out, printed, pa, pb, typed, markup, h.afterLabel, kept);
    if (next === null) return null;
    out = next;
    printed = printed.slice(0, pa) + typed + printed.slice(pb);
  }
  return out;
}

/** One edit made to a field since it was last written: its text after it (printedOf's `marked`), and what was taken out when it is a deletion alone. */
interface EditStep { now: string; took: TakenOut | null; /** What was selected when the text typed went in. */ over?: TakenOut; /** The characters taken out. */ gone?: string }
/** Digit, letter or other sign; '' for a space or a line's end. */
const sortOf = (c: string): string => (/^\p{Nd}$/u.test(c) ? 'digit' : /^\p{L}$/u.test(c) ? 'letter' : /^[^\s\uffff]$/u.test(c) ? 'sign' : '');
/** The edits made to a field since it was last written, in order, from the text `from`. */
export interface FieldEdits { from: string; steps: EditStep[] }

/**
 * The edits typed in the preview since the last write, field by field. One write often holds several, and the text
 * before and after them doesn't always say which they were (words deleted before a citation and in the next paragraph,
 * a space on each side of a mention): each is put in the stored text on its own, as when each is written at once.
 * Letters typed one after another, and characters deleted one after another, are one edit.
 */
export class EditLog {
  private readonly edits = new Map<string, FieldEdits>();
  /** The last edit, and where its text went in (or was taken out) in the preview's text, while the next one can go on from there. */
  private last: { src: string; typed: boolean; start: number; end: number } | null = null;

  /** An edit of something else (custom text), which moves the places after it. */
  other(): void { this.last = null; }

  /** Edits whose write failed, before the ones made since. */
  putBack(src: string, was: FieldEdits | undefined): void {
    if (!was) return;
    const e = this.edits.get(src);
    if (e) { e.from = was.from; e.steps = [...was.steps, ...e.steps]; } else this.edits.set(src, was);
  }

  /** The text of `src` as the edits kept leave it; undefined with none. */
  now(src: string): string | undefined { return this.edits.get(src)?.steps.at(-1)?.now; }

  /**
   * [start, end) of the preview's text replaced by `typed`, in `src`: its printed text `before` and `now`, and where
   * what is taken out is in `before` (`took`).
   */
  add(src: string, { start, end, typed }: { start: number; end: number; typed: string }, before: string, now: string, took: TakenOut): void {
    let e = this.edits.get(src);
    if (!e) this.edits.set(src, (e = { from: before, steps: [] }));
    const last = this.last?.src === src ? this.last : null, step = e.steps.at(-1);
    if (last && step) {
      if (last.typed && start === end && start === last.end) { step.now = now; last.end += typed.length; return; }
      // (taken back while typing)
      if (last.typed && !typed && start >= last.start && end <= last.end) {
        step.now = now;
        last.end -= end - start;
        if (last.end === last.start) {
          this.last = null;
          if (now === (e.steps.at(-2)?.now ?? e.from)) e.steps.pop();
          // (the deletion alone again: typing here types over what was selected)
          else if (step.over) { step.took = step.over; this.last = { src, typed: false, start: last.start, end: last.start }; }
        }
        return;
      }
      const whole = !last.typed && !typed && start <= last.start && last.start <= end && step.took ? takeOut(step.took, took.start, took.end) : null;
      if (whole) { step.now = now; step.took = whole; step.gone = undefined; last.start = last.end = start; return; }
      // (one character typed where one of its sort was just deleted: one change, typed over it, so a
      // raised or lowered digit typed again stays so; other typing there takes the look around it)
      if (!last.typed && typed && start === end && start === last.start && step.took && step.took.end - step.took.start === 1
        && typed.length === 1 && sortOf(typed) && sortOf(typed) === sortOf(step.gone ?? '')) {
        step.over = step.took; step.took = null; step.now = now;
        // (what is typed next is an edit of its own)
        this.last = null;
        return;
      }
    }
    e.steps.push({ now, took: typed ? null : took, ...(typed && end > start ? { over: took } : {}), gone: unlabelled(before).slice(took.start, took.end) });
    this.last = { src, typed: !!typed, start, end: start + typed.length };
  }

  of(src: string): FieldEdits | undefined { return this.edits.get(src); }
}

/** Whether the stored value `raw` is the one a field's text `marked` was printed from, as far as its letters and digits say: read later than it was shown, it may be another program's by now. */
export function printedFrom(raw: string, marked: string, markup: Markup, kept?: KeptCaptions): boolean {
  const printed = unmarked(marked);
  if (!markup) return lettersOf(raw) === lettersOf(printed);
  const all = markup === 'name' ? namePlainWithPlaces(raw) : withoutLinks(raw, plainWithPlaces(raw));
  const hidden = markup === 'name' ? [] : hiddenObjects(raw, printed, kept);
  return lettersOf((hidden.length ? withoutLines(all, hidden, raw.length) : all).plain) === lettersOf(printed);
}

/** The stored value after `edits` took its printed text from `before` to `now`: each edit put in in turn (else, as when they aren't known from `before` on, the change they make together). */
export function applyEdits(raw: string, before: string, now: string, markup: Markup, edits: FieldEdits | undefined, kept?: KeptCaptions): string | null {
  if (before === now) return raw;
  const steps = edits?.from === before && edits.steps.at(-1)?.now === now ? edits.steps : [];
  let out: string | null = raw, was = before;
  for (const s of steps) {
    out = applyPrintedChange(out, was, s.now, markup, s.took, kept);
    if (out === null) break;
    was = s.now;
  }
  // (an edit of words the program writes, put back by a later one, is none)
  if (out !== null && steps.length) return out;
  return steps.length === 1 ? null : applyPrintedChange(raw, before, now, markup, null, kept);
}

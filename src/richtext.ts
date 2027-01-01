// Styled text for captions and labels: pure functions on runs of text, shared by the drawing
// code, the file readers and writers, and the caption editor. Offsets count characters of the
// plain text, with each line break counting as one.

import { charBefore } from './regex-behind';
import type { TextRun } from './model';
import { rNumberDigits, rNumberPrefs } from './chem/r-numbers';

/** The colour Office gives links (kept here too, as links.ts builds on these functions). */
const LINK_COLOUR = '#0563c1';
/** Word's character styles for links (their look is the link's blue and underline). */
export const LINK_STYLES: ReadonlySet<string> = new Set(['Hyperlink', 'FollowedHyperlink']);

export type RunStyle = Omit<TextRun, 'text'>;
export type Toggle = 'bold' | 'italic' | 'underline' | 'sub' | 'sup' | 'formula' | 'strike' | 'smallCaps' | 'allCaps';

const KEYS = ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'size', 'font', 'color', 'highlight', 'obj', 'strike', 'rev', 'cmt', 'link', 'smallCaps', 'allCaps', 'cstyle', 'spacing', 'fmt', 'hide', 'cc', 'noKern', 'kernAt', 'noFill', 'transparency', 'outline', 'outlineW', 'shadow', 'wfx', 'pfx', 'ukind', 'ucolor', 'dstrike', 'wrx', 'lang', 'field', 'noProof', 'raise', 'cite', 'symbolFont'] as const;
/** Subscript, superscript and formula style change where characters sit, so only one applies. */
const POSITION: Toggle[] = ['sub', 'sup', 'formula'];

/** Whether a style's value says anything (symbolFont false does: a sign kept in an ordinary font). */
const isSet = (k: (typeof KEYS)[number], v: unknown): boolean => v !== undefined && v !== null && (v !== false || k === 'symbolFont');

/** A style with nothing switched off or unset, so two styles compare simply. */
export function cleanStyle(s: RunStyle): RunStyle {
  const o: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = s[k];
    if (isSet(k, v)) o[k] = v;
  }
  return o as RunStyle;
}

export function styleOf(r: TextRun): RunStyle {
  const { text: _, ...s } = r;
  return cleanStyle(s);
}

/**
 * A run's look alone, for text the program adds next to it (a line break, a tab, a separator):
 * not its figure, tracked change, formatting change, comment, link, content control, field or
 * citation, which belong to that run's own text and would be copied (or duplicated) otherwise.
 */
export function lookOnly(s: RunStyle): RunStyle {
  const { obj: _o, rev: _r, fmt: _f, cmt: _c, link: _l, cc: _cc, field: _fi, cite: _ci, ...plain } = s;
  return cleanStyle(plain);
}

export function sameStyle(a: RunStyle, b: RunStyle): boolean {
  // (as cleanStyle leaves them, without making the copies: this is asked for every two runs of a long text)
  for (const k of KEYS) {
    const x = a[k], y = b[k];
    if (x !== y && (isSet(k, x) || isSet(k, y))) return false;
  }
  return true;
}

/** Join neighbouring runs that look the same and drop empty ones. */
export function normalizeRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  const add = (r: TextRun) => {
    const last = out[out.length - 1];
    // an object stands alone, one placeholder to a run
    if (last && r.obj === undefined && last.obj === undefined && sameStyle(last, r)) last.text += r.text;
    else out.push({ ...styleOf(r), text: r.text });
  };
  for (const r of runs) {
    if (!r.text) continue;
    if (r.obj === undefined || r.text === '\uFFFC') { add(r); continue; }
    // text that took an object's style (a line break typed after it): only the placeholder is the
    // object (laptop bench: a cover page's break joined its date field, and a cross-reference then
    // counted its paragraphs wrong)
    const { obj: _o, ...plain } = r;
    for (const piece of r.text.split(/(\uFFFC)/)) if (piece) add(piece === '\uFFFC' ? { ...r, text: piece } : { ...plain, text: piece });
  }
  return out;
}

/** A run raised, or put back on the line, made as normalizeRuns makes one, so the same run is always written the same. */
export function raisedRun(r: TextRun, sup: true | undefined): TextRun {
  return { ...styleOf({ ...r, sup, sub: undefined }), text: r.text };
}

export const plainText = (runs: TextRun[]): string => runs.map((r) => r.text).join('');

/** The part of the runs between two offsets. */
export function sliceRuns(runs: TextRun[], start: number, end: number): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const r of runs) {
    const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
    if (b > a) out.push({ ...r, text: r.text.slice(a - at, b - at) });
    at += r.text.length;
  }
  return out;
}

/** Put new runs in place of the text between two offsets. */
export function replaceRange(runs: TextRun[], start: number, end: number, insert: TextRun[]): TextRun[] {
  const n = plainText(runs).length;
  return normalizeRuns([...sliceRuns(runs, 0, start), ...insert, ...sliceRuns(runs, end, n)]);
}

export function insertText(runs: TextRun[], at: number, text: string, style: RunStyle): TextRun[] {
  return replaceRange(runs, at, at, [{ ...style, text }]);
}

export function deleteRange(runs: TextRun[], start: number, end: number): TextRun[] {
  return replaceRange(runs, start, end, []);
}

/** Whether place `i` of a text is in the middle of a character of two units (an emoji, most of them). */
const inPair = (s: string, i: number): boolean => /[\uD800-\uDBFF]/.test(s.charAt(i - 1)) && /[\uDC00-\uDFFF]/.test(s.charAt(i));

/** What changed from one text to another: `start` to `end` of the old one, with `tail` characters the same after it in both. A character of two units is changed whole. */
export function changedRange(was: string, now: string): { start: number; end: number; tail: number } {
  const max = Math.min(was.length, now.length);
  let start = 0, tail = 0;
  while (start < max && was[start] === now[start]) start++;
  if (inPair(was, start) || inPair(now, start)) start--;
  while (tail < max - start && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  if (tail && (inPair(was, was.length - tail) || inPair(now, now.length - tail))) tail--;
  return { start, end: was.length - tail, tail };
}

/**
 * The runs with their text changed to `text` (typed in a plain box, such as the Outline View):
 * the characters that stayed keep their look (the italic n of n-BuLi), and new ones take the look
 * of the character before them.
 */
export function retextRuns(runs: TextRun[], text: string, fallback: RunStyle = {}): TextRun[] {
  const was = plainText(runs);
  if (was === text) return runs;
  if (!text) return [];
  const { start: p, tail: q } = changedRange(was, text);
  const like = charStyle(runs, p - 1) ?? charStyle(runs, was.length - q) ?? (runs[0] ? styleOf(runs[0]) : fallback);
  // (not part of a citation before it, whose text is put back as its number, nor of a field, a
  // tracked change or a link or comment that ends there: as typed on the slide)
  // (read as a caret at the first changed character, whose link or comment, if any, the new text stays in)
  const plain = typedLook(runs, p, p, like);
  const end = was.length - q;
  if (text.length === p + q) return replaceRange(runs, p, end, []);
  const [from, to] = typedRange(runs, p, end);
  // (a citation or field changed by hand is ordinary text as a whole, as it reads now)
  const typed = p === end ? text.slice(p, text.length - q) : text.slice(from, text.length - (was.length - to));
  return replaceRange(runs, from, to, [{ ...plain, text: typed }]);
}

/**
 * Where text typed over start..end goes. A citation or a slide's field (a date, a slide number) is
 * one thing, its text filled in by the program: text typed inside one goes after it, and typing over
 * part of one replaces it all, as in Office. Otherwise it would be cut in two, each half then filled
 * in with the whole number.
 */
export function typedRange(runs: TextRun[], start: number, end: number): [number, number] {
  const length = plainText(runs).length;
  const unit = (i: number) => {
    const s = i >= 0 && i < length ? charStyle(runs, i) : null;
    return s && fieldOf(s);
  };
  /** Is the place before character i inside a citation or field, not at an end of one? */
  const inside = (i: number) => { const u = unit(i); return u !== null && u === unit(i - 1); };
  let from = start, to = end;
  while (inside(to)) to++;
  if (start === end) return [to, to];
  while (inside(from)) from--;
  return [from, to];
}

/**
 * Text typed inside a citation or field that retextRuns puts after it: `count` characters typed at
 * `from` that go to `to` (where they start in the new text). Null when all of it stays where it was typed.
 * `head`: where it was typed, when known: the text alone can't tell a 2 typed before a 2 from one typed after it.
 */
export function movedText(runs: TextRun[], text: string, head?: number): { from: number; to: number; count: number } | null {
  const was = plainText(runs), count = text.length - was.length;
  const { start, end } = changedRange(was, text);
  if (start !== end || count <= 0) return null;
  const from = head !== undefined && head >= 0 && head < start && text.slice(0, head) + text.slice(head + count) === was ? head : start;
  const [to] = typedRange(runs, from, from);
  return to > from ? { from, to, count } : null;
}

/** The citation or field a run is, as text to compare; null for ordinary text. */
export const fieldOf = (r: RunStyle): string | null => (r.cite !== undefined ? `cite ${r.cite}` : r.field !== undefined ? `field ${r.field}` : null);

/** Style of the character at an offset, or null past the end. */
function charStyle(runs: TextRun[], i: number): RunStyle | null {
  let at = 0;
  for (const r of runs) {
    if (i < at + r.text.length) return styleOf(r);
    at += r.text.length;
  }
  return null;
}

/**
 * The style new typing takes: that of the first selected character, or with nothing selected,
 * of the character before the caret (as in a word processor), else the one after it.
 */
export function typingStyle(runs: TextRun[], start: number, end: number, fallback: RunStyle): RunStyle {
  const text = plainText(runs);
  let s: RunStyle;
  if (end > start) s = charStyle(runs, start) ?? fallback;
  else if (start > 0 && text[start - 1] !== '\n') s = charStyle(runs, start - 1) ?? fallback;
  else s = charStyle(runs, start) ?? (start > 0 ? charStyle(runs, start - 1) : null) ?? fallback;
  return typedLook(runs, start, end, s);
}

/** The style `s` of the character next to a caret (or the first one selected) as text typed there takes it: its look, not what that character is part of. */
function typedLook(runs: TextRun[], start: number, end: number, s: RunStyle): RunStyle {
  const length = plainText(runs).length;
  // typing next to a figure or field types text, not another of them, and typing next to a
  // tracked change isn't part of that change (tracking marks it as its own)
  // typing just after a comment's words isn't part of it (inside them it is, as in Word)
  if (s.cmt !== undefined && end === start) {
    const after = start < length ? charStyle(runs, start)?.cmt : undefined;
    const keep = s.cmt.split(',').filter((id) => after?.split(',').includes(id));
    s = { ...s, cmt: keep.length ? keep.join(',') : undefined };
  }
  // typing just after a link isn't part of it (inside it, it is), as in Word
  if (s.link !== undefined && end === start && (start >= length || charStyle(runs, start)?.link !== s.link)) {
    const { link: _l, ...rest } = s;
    // (in Word's link style: out of it, and its look)
    s = rest.cstyle && LINK_STYLES.has(rest.cstyle) ? { ...rest, cstyle: undefined, color: undefined, underline: undefined }
      : rest.color?.toLowerCase() === LINK_COLOUR ? { ...rest, color: undefined, underline: undefined } : rest;
  }
  // typing next to a citation (slides) is ordinary text, not more of its number
  if (s.cite !== undefined) {
    const { cite: _c, sup: _s, ...rest } = s;
    s = rest;
  }
  if (s.obj === undefined && s.rev === undefined && s.fmt === undefined && s.field === undefined) return cleanStyle(s);
  const { obj: _, rev: _r, fmt: _f, field: _d, ...rest } = s;
  return cleanStyle(rest);
}

/** What every character between two offsets has in common (for showing which buttons are on). */
export function commonStyle(runs: TextRun[], start: number, end: number): RunStyle {
  const parts = sliceRuns(runs, start, end).filter((r) => r.text.replace(/\n/g, ''));
  if (!parts.length) return {};
  const o: Record<string, unknown> = { ...styleOf(parts[0]) };
  for (const p of parts.slice(1)) {
    const s = styleOf(p);
    for (const k of KEYS) if (o[k] !== s[k]) delete o[k];
  }
  return o as RunStyle;
}

/**
 * A stretch widened to hold whole any slide citation or field it is partly on: each piece of one
 * would be filled in again as all of it, so its number would show twice.
 */
export function wholeFields(runs: readonly TextRun[], start: number, end: number): [number, number] {
  let at = 0, [a, b] = [start, end];
  for (const r of runs) {
    const to = at + r.text.length;
    if ((r.cite !== undefined || r.field !== undefined) && at < end && to > start) { a = Math.min(a, at); b = Math.max(b, to); }
    at = to;
  }
  return [a, b];
}

/** Change the style of the text between two offsets. A value of undefined or false removes it. */
export function applyStyle(runs: TextRun[], start: number, end: number, patch: Partial<RunStyle>): TextRun[] {
  if (end <= start) return normalizeRuns(runs.map((r) => ({ ...r })));
  [start, end] = wholeFields(runs, start, end);
  const n = plainText(runs).length;
  const mid = sliceRuns(runs, start, end).map((r) => ({ ...cleanStyle({ ...styleOf(r), ...patch }), text: r.text }));
  return normalizeRuns([...sliceRuns(runs, 0, start), ...mid, ...sliceRuns(runs, end, n)]);
}

/**
 * applyStyle for many stretches at once, in order (the same runs as applying each in turn): the
 * runs are cut at every stretch's ends once, so many stretches cost one pass, not one each.
 */
export function applyStyles(runs: TextRun[], edits: readonly { start: number; end: number; patch: Partial<RunStyle> }[]): TextRun[] {
  const fields = runs.some((r) => r.cite !== undefined || r.field !== undefined);
  const todo = edits.filter((e) => e.end > e.start).map((e) => { if (!fields) return e; const [start, end] = wholeFields(runs, e.start, e.end); return { ...e, start, end }; });
  if (!todo.length) return runs;
  const cuts = [...new Set(todo.flatMap((e) => [e.start, e.end]))].sort((x, y) => x - y);
  const segs: TextRun[] = [];
  const starts: number[] = [];
  let pos = 0, k = 0;
  for (const r of runs) {
    const len = r.text.length;
    while (k < cuts.length && cuts[k] <= pos) k++;
    let a = 0;
    for (let j = k; j < cuts.length && cuts[j] < pos + len; j++) {
      const c = cuts[j] - pos;
      for (const piece of sliceRuns([r], a, c)) { starts.push(pos + a); segs.push(piece); }
      a = c;
    }
    for (const piece of sliceRuns([r], a, len)) { starts.push(pos + a); segs.push(piece); }
    pos += len;
  }
  for (const e of todo) {
    // (the first piece at or after the stretch's start: the cuts make one start there)
    let lo = 0, hi = starts.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m] < e.start) lo = m + 1; else hi = m; }
    for (let i = lo; i < segs.length && starts[i] < e.end; i++) segs[i] = { ...cleanStyle({ ...styleOf(segs[i]), ...e.patch }), text: segs[i].text } as TextRun;
  }
  return normalizeRuns(segs);
}

/** The change a button makes: off if every character already has it, otherwise on. */
export function togglePatch(current: RunStyle, key: Toggle, base: RunStyle = {}): Partial<RunStyle> {
  const on = !current[key];
  // (an underline's kind and color, and a double strikethrough, go with the line: put on again, it is a plain one)
  if (!on && key === 'underline') return { underline: undefined, ukind: undefined, ucolor: undefined };
  if (!on && key === 'strike') return { strike: undefined, dstrike: undefined };
  // turning a subscript or superscript off goes back to formula style if that is the default
  if (!on) return key !== 'formula' && POSITION.includes(key) && base.formula ? { [key]: undefined, formula: true } : { [key]: undefined };
  // (put on over text of which a part has a double line: one plain line under all of it, as Word's Underline)
  const patch: Partial<RunStyle> = { [key]: true, ...(key === 'underline' ? { ukind: undefined } : {}), ...(key === 'strike' ? { dstrike: undefined } : {}) };
  if (POSITION.includes(key)) for (const k of POSITION) if (k !== key) patch[k] = undefined;
  return patch;
}

export function toggleStyle(runs: TextRun[], start: number, end: number, key: Toggle, base: RunStyle = {}): TextRun[] {
  return applyStyle(runs, start, end, togglePatch(commonStyle(runs, start, end), key, base));
}

/** What of a run is its look, not its words, figures, links, comments or tracked changes: what Format Painter paints, and Clear Formatting takes off with the looks kept from Word and PowerPoint. */
// duplicate-ok: KEYS above is every field of a run; which of them are look is said only here
export const RUN_LOOK_KEYS = ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'size', 'font', 'color', 'highlight', 'strike', 'spacing', 'smallCaps', 'allCaps', 'cstyle', 'noKern', 'kernAt', 'noFill', 'transparency', 'outline', 'outlineW', 'shadow', 'ukind', 'ucolor', 'dstrike', 'raise'] as const;

/**
 * The character formatting Clear Formatting takes off (links, comments and tracked changes stay):
 * the Font box's text effects too, and the Word and PowerPoint looks kept with the text.
 */
export const CLEARED: (keyof RunStyle)[] = [...RUN_LOOK_KEYS, 'wfx', 'wrx', 'pfx'];

/** Clear Formatting: the text between two offsets back to plain text in the text's own font and size. */
export function clearFormatting(runs: TextRun[], start: number, end: number): TextRun[] {
  if (end <= start) return normalizeRuns(runs.map((r) => ({ ...r })));
  [start, end] = wholeFields(runs, start, end);
  const mid = sliceRuns(runs, start, end).map((r) => ({ ...r, ...clearPatch(r) }));
  return normalizeRuns([...sliceRuns(runs, 0, start), ...mid, ...sliceRuns(runs, end, plainText(runs).length)]);
}

/** The change Clear Formatting makes to text of this style. */
export function clearPatch(s: RunStyle): Partial<RunStyle> {
  return { ...Object.fromEntries(CLEARED.map((k) => [k, undefined])), ...keptNotLook(s) };
}

/** JSON kept with a run, as an object ({} when there is none or it can't be read). */
function readKept(json: string | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  } catch { return {}; }
}

const pickKept = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** The part of a run's look kept as Word and PowerPoint wrote it: its effects, borders and fills, without what keptNotLook says is not look. */
export function keptLook(s: RunStyle): Pick<RunStyle, 'wfx' | 'wrx' | 'pfx'> {
  const out: Pick<RunStyle, 'wfx' | 'wrx' | 'pfx'> = {};
  if (s.wfx) out.wfx = s.wfx;
  const p = readKept(s.pfx), w = readKept(s.wrx);
  for (const k of ['a', 'end']) delete p[k];
  if (['kern', 'bl', 'fill', 'fx', 'ul', 'lat', 'cs', 'ea', 'sym', 'pl'].some((k) => p[k] !== undefined)) out.pfx = JSON.stringify(p);
  // (c, b and f: hidden on the web, the page's grid, and a width this text alone is fitted to)
  for (const k of ['b', 'c', 'f']) delete w[k];
  if (typeof w.g === 'string') w.g = (w.g.match(/<w:em\b[^>]*>/g) ?? []).join('');
  if (typeof w.h === 'string') w.h = (w.h.match(/<w:eastAsianLayout\b[^>]*>/g) ?? []).join('');
  const word = Object.fromEntries(Object.entries(w).filter(([, v]) => v));
  if (Object.keys(word).length) out.wrx = JSON.stringify(word);
  return out;
}

/** A run's kept properties with their look taken from `look` (keptLook of other text), and what is not look its own. */
export function relookKept(s: RunStyle, look: Pick<RunStyle, 'wfx' | 'wrx' | 'pfx'>): Pick<RunStyle, 'wfx' | 'wrx' | 'pfx'> {
  const own = keptNotLook(s), out: Pick<RunStyle, 'wfx' | 'wrx' | 'pfx'> = look.wfx ? { wfx: look.wfx } : {};
  const pfx = { ...readKept(look.pfx), ...readKept(own.pfx) };
  if (Object.keys(pfx).length) out.pfx = JSON.stringify(pfx);
  // (by their place in w:rPr, in its order; in place g the direction comes before the emphasis mark, in h the layout before the separator)
  const a = readKept(look.wrx), b = { ...readKept(own.wrx), ...pickKept(readKept(s.wrx), ['b', 'f']) };
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  // (the look's other keys are its theme color, theme font and shading pattern, which go as they are)
  const wrx = { ...a, ...Object.fromEntries([...'abcdefgh'].map((k) => [k, k === 'g' ? text(b[k]) + text(a[k]) : text(a[k]) + text(b[k])])) };
  for (const k of Object.keys(wrx)) if (!wrx[k]) delete wrx[k];
  if (Object.keys(wrx).length) out.wrx = JSON.stringify(wrx);
  return out;
}

/**
 * What of a run's properties kept from Word (wrx, by place: io/docx-read.ts KEPT_RPR) and PowerPoint
 * (pfx, io/pptx-keep.ts RunKept) is not its look: its other language, no proofing, its direction
 * (right to left, complex script) and what hides it (on the web, or as a style separator). Clear Formatting keeps these.
 */
export function keptNotLook(s: RunStyle): Partial<RunStyle> {
  const out: Partial<RunStyle> = {};
  const p = readKept(s.pfx), w = readKept(s.wrx);
  const pptx = Object.fromEntries((['a', 'end'] as const).filter((k) => typeof p[k] === 'string').map((k) => [k, p[k]]));
  if (Object.keys(pptx).length) out.pfx = JSON.stringify(pptx);
  // (its place g also holds the emphasis mark, a look, and h two lines set in one)
  const g = typeof w.g === 'string' ? (w.g.match(/<w:(?:rtl|cs)\b[^>]*>/g) ?? []).join('') : '';
  const h = typeof w.h === 'string' ? (w.h.match(/<w:specVanish\b[^>]*>/g) ?? []).join('') : '';
  const word = { ...(typeof w.c === 'string' ? { c: w.c } : {}), ...(g ? { g } : {}), ...(h ? { h } : {}) };
  if (Object.keys(word).length) out.wrx = JSON.stringify(word);
  return out;
}

/** A style from ChemDraw's face bits. */
export function styleFromFace(face: number): RunStyle {
  const s: RunStyle = {};
  if (face & 1) s.bold = true;
  if (face & 2) s.italic = true;
  if (face & 4) s.underline = true;
  if ((face & 96) === 96) s.formula = true;
  else if (face & 32) s.sub = true;
  else if (face & 64) s.sup = true;
  return s;
}

export function faceFromStyle(r: RunStyle): number {
  return (r.bold ? 1 : 0) | (r.italic ? 2 : 0) | (r.underline ? 4 : 0) | (r.formula ? 96 : r.sub ? 32 : r.sup ? 64 : 0);
}

// ------------------------------------------------------------------ formula style

export type Part = { text: string; pos: 'base' | 'sub' | 'sup' };

/** What a count or a charge can't follow in formula style: nothing, a space, an opening bracket or , . : ; */
const FORMULA_NO_MARK = /[\s(\[{,.:;]/;
/** What a count can't follow: those, and a hydrate's dot (CuSO4·5H2O). A sign after a dot still goes up: a radical ion's (O2•-, [M]•+). */
const COUNT_NO_MARK = /[\s(\[{,.:;·⋅•]/;

/**
 * How formula style shows a piece of text, as measured from ChemDraw:
 * - Numbers go down unless they follow what COUNT_NO_MARK lists or a sign (CH3, Pd(PPh3)4, not 80 °C or 1,4).
 * - A range of counts goes down whole (C8-12), unless it reads as a charge: a one-digit end no
 *   more than the last digit before it (C2-1).
 * - A sign goes up with the numbers after it (K+, TfO-, Fe2+, a-1), unless it follows what
 *   FORMULA_NO_MARK lists or is the start of the text. Before a letter it stays on the line, as a
 *   hyphen does (Red-Al), but a - goes up there when a + comes later in the text (CO2-Na+).
 * - Two or more hyphens are names, not charges, and none goes up (Me-Al-).
 * - A charge's own number is lowered with the counts (Fe3+ is Fe₃⁺, SO42- SO₄₂⁻), as ChemDraw does:
 *   text alone can't tell a count from a charge (N3- is azide N₃⁻, C60- is C₆₀⁻). To raise it, set
 *   those digits in superscript by hand (a run's own sub or sup is kept as it is).
 * - An R group's number goes up when Settings ▸ Drawing says so (R¹, CO₂R¹; not the 2 of NR2).
 * `before` and `after` are the rest of the text, in other runs: ChemDraw reads across them.
 */
export function formulaParts(text: string, before = '', after = ''): Part[] {
  return partsBetween(text, formulaPositions(before + text + after), before.length);
}

/** Where formula style puts each character of a paragraph's whole text (formulaParts). */
function formulaPositions(whole: string): Part['pos'][] {
  const pos: Part['pos'][] = new Array<Part['pos']>(whole.length).fill('base');
  const counts = new Set<number>();
  for (const m of whole.matchAll(/\d+(?:-\d+)+/g)) {
    const prev = whole[m.index - 1];
    if (prev === undefined || COUNT_NO_MARK.test(prev) || /[-+]/.test(prev)) continue;
    const [from, to] = m[0].split('-');
    if (to.length === 1 && Number(to) <= Number(from) % 10) continue;
    for (let k = 0; k < m[0].length; k++) { pos[m.index + k] = 'sub'; counts.add(m.index + k); }
  }
  let hyphens = 0;
  for (let i = 0; i < whole.length; i++) if (whole[i] === '-' && !counts.has(i)) hyphens++;
  const lastPlus = whole.lastIndexOf('+');
  let raised = false;
  for (let i = 0; i < whole.length; i++) {
    if (counts.has(i)) { raised = false; continue; }
    const c = whole[i], prev = whole[i - 1];
    if (c === '+' || c === '-') {
      const letter = /[A-Za-z]/.test(whole[i + 1] ?? '');
      raised = prev !== undefined && !FORMULA_NO_MARK.test(prev) && (c === '+' ? !letter : hyphens < 2 && (!letter || lastPlus > i));
      if (raised) pos[i] = 'sup';
    } else if (c >= '0' && c <= '9') {
      if (raised) pos[i] = 'sup';
      else if (prev >= '0' && prev <= '9' ? pos[i - 1] === 'sub' : prev !== undefined && !COUNT_NO_MARK.test(prev) && prev !== '+' && prev !== '-') pos[i] = 'sub';
    } else raised = false;
  }
  // R groups' numbers go up by Settings ▸ Drawing (CO₂R¹), not down as counts
  if (rNumberPrefs.superscriptR) for (const i of rNumberDigits(whole, true)) pos[i] = 'sup';
  return pos;
}

/** A text as parts, each of the characters in one position after another: `pos` has them, the text's own from `at`. */
function partsBetween(text: string, pos: readonly Part['pos'][], at: number): Part[] {
  const out: Part[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.pos === pos[at + i]) last.text += text[i];
    else out.push({ text: text[i], pos: pos[at + i] });
  }
  return out;
}

/**
 * Formula style for one of a text's runs: the parts it shows, reading across the runs around it
 * in its own paragraph. Every place that shows or writes formula text goes through here (the
 * drawing, Documents, Word, PowerPoint, RTF, ODT, copied HTML), so all of them agree; a writer
 * that has a paragraph's runs gets the same answer as the editor that has the whole text.
 * For run after run of the same text, formulaReader.
 */
export function formulaRunParts(runs: readonly TextRun[], k: number): Part[] {
  return formulaReader(runs)(k);
}

/**
 * formulaRunParts for any of the runs, with each paragraph read once however many of its runs are asked about: a text can
 * have thousands in one paragraph. For the runs as they are now; ask for another reader when they change.
 */
export function formulaReader(runs: readonly TextRun[]): (k: number) => Part[] {
  let text = '', starts: number[] | null = null;
  // (each paragraph's start, and the positions in it once a run of it was asked about; a line break is on the line)
  const paras: number[] = [], known: Part['pos'][][] = [];
  return (k) => {
    if (!starts) {
      starts = [];
      const all: string[] = [];
      let at = 0;
      for (const r of runs) { starts.push(at); all.push(r.text); at += r.text.length; }
      text = all.join('');
      for (let i = 0; i >= 0; i = text.indexOf('\n', i) + 1 || -1) paras.push(i);
    }
    const from = starts[k], to = from + runs[k].text.length, pos: Part['pos'][] = [];
    let lo = 0, hi = paras.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (paras[mid] <= from) lo = mid; else hi = mid - 1; }
    // (a run over several paragraphs, a caption set whole in formula style: each read on its own, as the writers read the run's pieces, review F2c-R02)
    for (let p = lo; p < paras.length && paras[p] < to; p++) {
      const start = paras[p], end = p + 1 < paras.length ? paras[p + 1] - 1 : text.length;
      const of = (known[p] ??= formulaPositions(text.slice(start, end)));
      for (let i = Math.max(from, start); i < Math.min(to, end); i++) pos.push(of[i - start]);
      if (end < to) pos.push('base');
    }
    return partsBetween(runs[k].text, pos, 0);
  };
}

/** formulaRunParts for run `r` among `runs` (its paragraph's, or more); r alone when it isn't among them. For more than one run, formulaPartsOf. */
export function formulaPartsIn(runs: readonly TextRun[] | undefined, r: TextRun): Part[] {
  const k = runs ? runs.indexOf(r) : -1;
  return k >= 0 ? formulaRunParts(runs!, k) : formulaParts(r.text);
}

/**
 * What gives the parts of run `r` among `runs` (its paragraph's, or more), and of r alone when it isn't among them. For
 * one writing of a file, whose texts don't change meanwhile: each list of runs is gone through once.
 */
export function formulaPartsOf(): (runs: readonly TextRun[] | undefined, r: TextRun) => Part[] {
  const known = new WeakMap<readonly TextRun[], { at: Map<TextRun, number>; partsOf: (k: number) => Part[] }>();
  return (runs, r) => {
    if (!runs) return formulaParts(r.text);
    let of = known.get(runs);
    if (!of) {
      known.set(runs, of = { at: new Map(), partsOf: formulaReader(runs) });
      for (const [k, x] of runs.entries()) if (!of.at.has(x)) of.at.set(x, k);
    }
    const k = of.at.get(r);
    return k === undefined ? formulaParts(r.text) : of.partsOf(k);
  };
}

// ------------------------------------------------------------------ the Symbol font

// ChemDraw writes Greek letters and some signs in the Symbol font, which puts them in place of
// ordinary letters (a for α, ® for →). This is the published Adobe Symbol encoding.
const SYMBOL_UPPER = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
const SYMBOL_LOWER = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
const SYMBOL_HIGH: Record<number, string> = {
  0xa0: '€', 0xa1: 'ϒ', 0xa2: '′', 0xa3: '≤', 0xa4: '⁄', 0xa5: '∞', 0xa6: 'ƒ', 0xa7: '♣', 0xa8: '♦', 0xa9: '♥', 0xaa: '♠',
  0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥', 0xb4: '×',
  0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xbf: '↵', 0xc0: 'ℵ', 0xc1: 'ℑ', 0xc2: 'ℜ', 0xc3: '℘', 0xc4: '⊗',
  0xc5: '⊕', 0xc6: '∅', 0xc7: '∩', 0xc8: '∪', 0xc9: '⊃', 0xca: '⊇', 0xcb: '⊄', 0xcc: '⊂', 0xcd: '⊆', 0xce: '∈', 0xcf: '∉', 0xd0: '∠', 0xd1: '∇', 0xd2: '®', 0xd3: '©', 0xd4: '™', 0xd5: '∏', 0xd6: '√',
  0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨', 0xdb: '⇔', 0xdc: '⇐', 0xdd: '⇑', 0xde: '⇒', 0xdf: '⇓', 0xe0: '◊', 0xe1: '⟨', 0xe5: '∑', 0xf1: '⟩', 0xf2: '∫',
  // (the pieces tall brackets and integral signs are put together from, and the lines that lengthen an arrow)
  0xbd: '⏐', 0xbe: '⎯', 0xe6: '⎛', 0xe7: '⎜', 0xe8: '⎝', 0xe9: '⎡', 0xea: '⎢', 0xeb: '⎣', 0xec: '⎧', 0xed: '⎨', 0xee: '⎩', 0xef: '⎪',
  0xf3: '⌠', 0xf4: '⎮', 0xf5: '⌡', 0xf6: '⎞', 0xf7: '⎟', 0xf8: '⎠', 0xf9: '⎤', 0xfa: '⎥', 0xfb: '⎦', 0xfc: '⎫', 0xfd: '⎬', 0xfe: '⎭',
  // (the same three signs again, without serifs)
  0xe2: '®', 0xe3: '©', 0xe4: '™',
  0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2a: '∗', 0x2d: '−', 0x40: '≅', 0x5c: '∴', 0x5e: '⊥', 0x7e: '∼',
};
const FROM_SYMBOL = new Map<string, string>();
const TO_SYMBOL = new Map<string, string>();
for (let i = 0; i < 26; i++) {
  FROM_SYMBOL.set(String.fromCharCode(65 + i), SYMBOL_UPPER[i]);
  FROM_SYMBOL.set(String.fromCharCode(97 + i), SYMBOL_LOWER[i]);
}
for (const [k, v] of Object.entries(SYMBOL_HIGH)) FROM_SYMBOL.set(String.fromCharCode(Number(k)), v);
for (const [k, v] of FROM_SYMBOL) if (!TO_SYMBOL.has(v)) TO_SYMBOL.set(v, k);

export const isSymbolFont = (font: string | undefined): boolean => !!font && /^symbol$/i.test(font.trim());

/** Whether the Symbol font has a sign, or a letter, for this character's code (some, ° and ±, are the character itself). */
export const hasSymbolSign = (ch: string): boolean => FROM_SYMBOL.has(ch);

/** Text written in the Symbol font, as the characters it shows. */
export function fromSymbolFont(text: string): string {
  let out = '';
  for (const ch of text) out += FROM_SYMBOL.get(ch) ?? ch;
  return out;
}

// Characters ChemDraw stores in an ordinary font: Latin-1 plus the extra Windows characters
// (curly quotes, dashes, bullet, dagger and so on).
const WIN_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const plainFontChar = (ch: string) => ch.charCodeAt(0) < 0x100 || WIN_EXTRA.has(ch);

/** Does text read from the Symbol font hold a sign an ordinary font has too (•, °, ±), which would otherwise be saved in that font? */
export const symbolOnlyByChoice = (text: string): boolean => [...text].some((ch) => plainFontChar(ch) && TO_SYMBOL.has(ch) && ch !== ' ');

/** Does text read from an ordinary font hold a sign that would otherwise be saved in the Symbol font (−)? */
export const plainByChoice = (text: string): boolean => [...text].some((ch) => !plainFontChar(ch) && TO_SYMBOL.has(ch));
/**
 * Whether a run's symbolFont is what reading it back from ChemDraw works out anyway (cdxml.ts
 * captionOf): a run written all in the Symbol font with a sign Arial has too, or written in an
 * ordinary font with a sign Arial lacks. Only other runs need it kept in a tag.
 */
export const symbolFontShown = (text: string, symbolFont: boolean): boolean =>
  symbolFont ? [...text].every((ch) => TO_SYMBOL.has(ch)) && symbolOnlyByChoice(text) : plainByChoice(text);

/** Compatibility characters whose two-character plain-font form ChemDraw can save and show. */
const PLAIN_EQUIV: Record<string, string> = { '\u2103': '°C', '\u2109': '°F' };

/** Replace compatibility characters (℃, ℉) with their ChemDraw-savable plain-font forms (°C, °F). */
export const chemDrawSafeText = (text: string): string => (/[\u2103\u2109]/.test(text) ? text.replace(/[\u2103\u2109]/g, (ch) => PLAIN_EQUIV[ch]) : text);

/** Can this character be saved for ChemDraw (directly, through its plain-font equivalent, or through the Symbol font)? */
export const savableChar = (ch: string): boolean => plainFontChar(ch) || TO_SYMBOL.has(ch) || ch in PLAIN_EQUIV;

/** What to say about text ChemDraw may not show where a drawing is saved for it ('' for text it can). */
export const unsavableNote = (text: string): string =>
  [...text].every(savableChar) ? '' : 'ChemDraw may not show this character in a ChemDraw file (it isn\'t in its usual fonts or the Symbol font).';

/**
 * Split text for saving: characters an ordinary font can't hold but the Symbol font can
 * (Greek letters, arrows, ≤ and so on) come out as Symbol-font pieces.
 */
export function toSymbolPieces(text: string, symbolFont?: boolean): { text: string; symbol: boolean }[] {
  const out: { text: string; symbol: boolean }[] = [];
  for (const ch of chemDrawSafeText(text)) {
    // (a run read from ChemDraw's Symbol font keeps signs such as • in it, though Arial has them too;
    // one read from an ordinary font keeps its − there)
    const sym = symbolFont !== false && (symbolFont || !plainFontChar(ch)) && TO_SYMBOL.has(ch);
    const t = sym ? TO_SYMBOL.get(ch)! : ch;
    const last = out[out.length - 1];
    if (last && last.symbol === sym) last.text += t;
    else out.push({ text: t, symbol: sym });
  }
  // spaces ending the text after a Symbol piece stay in it, as ChemDraw keeps them in that font
  // (a space in Arial is wider, which moves a centred line)
  const n = out.length;
  if (n >= 2 && out[n - 2].symbol && /^ +$/.test(out[n - 1].text)) out[n - 2].text += out.pop()!.text;
  return out;
}

// ------------------------------------------------------------------ change case

/** Word's Change Case: Sentence case., lowercase, UPPERCASE, Capitalize Each Word, tOGGLE cASE. */
export type CaseMode = 'sentence' | 'lower' | 'upper' | 'title' | 'toggle';

const caseChar = (ch: string, up: boolean): string => {
  // the micro sign (µL, µmol) is a unit's prefix, not a Greek letter: its capital would be Greek capital Mu
  if (ch === '\u00b5') return ch;
  const c = up ? ch.toUpperCase() : ch.toLowerCase();
  // a letter whose other case is longer (ß) stays, so the text keeps its length
  return c.length === ch.length ? c : ch;
};

/**
 * The text between two offsets in another case. Chemical formulas (formula style), figures and
 * fields keep theirs: NaCl and CH2Cl2 stay as they are written.
 */
export function changeCase(runs: TextRun[], start: number, end: number, mode: CaseMode): TextRun[] {
  const text = plainText(runs);
  // where a sentence or a word starts (looking back before the selection, so a word half selected isn't capitalised in the middle)
  const isLetter = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
  // (the character before an offset, past accents typed as characters of their own and characters that don't show, as joiners and soft hyphens, but no zero-width space, where a word ends (Unicode Standard Annex #29, rule WB4): at most 32, so a long run of them is read once)
  const startOf = (g: number): number => {
    let k = g;
    for (let n = 0, ch = charBefore(text, k); n < 32 && ch !== '\u200b' && /[\p{M}\p{Cf}]/u.test(ch); n++, ch = charBefore(text, k)) k -= ch.length;
    return k;
  };
  const before = (g: number): string => charBefore(text, startOf(g));
  // inside a word: after a letter, or after an apostrophe that follows a letter (don't), but not after an opening quote ('hello')
  const inWord = (g: number): boolean => isLetter(before(g)) || (/['’]/.test(before(g)) && isLetter(before(startOf(g) - 1)));
  const sentenceStart = (i: number): boolean => {
    let k = i - 1;
    while (k >= 0 && /[ \t"“'‘(\u00ad\u200b-\u200d\u2060\ufeff]/.test(text[k])) k--;
    return k < 0 || text[k] === '\n' || (/[.!?]/.test(text[k]) && k < i - 1);
  };
  // (Greek letters that are no Greek word are symbols, λmax, α-pinene or αβ-unsaturated: as a word's first letter one stays as it is)
  const symbol = (ch: string, i: number): boolean => /\p{Script=Greek}/u.test(ch) && /^(?:\p{Script=Greek}{0,3}[-\u2010\u2011\p{Script=Latin}\p{N}]|(?![\p{L}\p{M}\p{Cf}])(?!\s{1,3}\p{Script=Greek}))/u.test(text.slice(i + ch.length, i + ch.length + 8));
  let at = 0;
  const out: TextRun[] = [];
  for (const r of runs) {
    const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
    if (b <= a || r.obj !== undefined || r.formula) { out.push(r); at += r.text.length; continue; }
    let t = '';
    let g = at;
    // (by whole characters: 𝑥 is two code units)
    for (const ch of r.text) {
      const here = g;
      g += ch.length;
      if (here < a || g > b) { t += ch; continue; }
      switch (mode) {
        case 'lower': t += caseChar(ch, false); break;
        case 'upper': t += caseChar(ch, true); break;
        case 'toggle': t += caseChar(ch, ch === ch.toLowerCase()); break;
        case 'title': t += !inWord(here) && symbol(ch, here) ? ch : caseChar(ch, !inWord(here)); break;
        case 'sentence': {
          // the first letter of a sentence is a capital; the rest are as they were but lower case
          const first = isLetter(ch) && !inWord(here) && sentenceStart(here);
          t += first && symbol(ch, here) ? ch : caseChar(ch, first);
          break;
        }
      }
    }
    out.push({ ...r, text: t });
    at += r.text.length;
  }
  return normalizeRuns(out);
}

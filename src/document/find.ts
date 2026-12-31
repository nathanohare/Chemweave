// Find and replace in a document's text. Finding works on the letters alone (CH2Cl2 is found
// however its 2s are formatted, and CH₂Cl₂ typed with subscript characters finds it too); a
// replacement can also change how the text looks, such as making every CH2Cl2 a formula.

import type { TextRun } from '../model';
import * as rt from '../richtext';
import { OBJECT_CHAR } from './document';
import { parseRev, revText, trackedReplace, type Revisable } from './revisions';
import { fitParas, lastStart, paraCount } from '../text/paragraphs';
import { UNSEEN } from '../text/graphemes';
import { letterPlace, scriptsRegExp } from '../text/plain-scripts';

export interface FindOptions {
  /** Capitals and small letters must match. */
  matchCase?: boolean;
  /** Only whole words (or formulas): "Me" doesn't find the "me" in "method". */
  wholeWord?: boolean;
  /** Keep places that overlap one found before (findIn drops them itself, after its own checks). */
  overlapping?: boolean;
}

/** How replaced text looks. `plain` first takes off bold, italic, underline, subscript, superscript and formula. */
export interface ReplaceLook {
  plain?: boolean;
  formula?: boolean;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  sub?: boolean;
  sup?: boolean;
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** What is looked for, with subscript and superscript characters as the plain ones the text keeps. */
export function plainQuery(q: string): string {
  return q.replace(/[₀-₉⁰¹²³⁴-⁹⁺⁻₊₋]/g, (c) => {
    const i = SUBS.indexOf(c), j = SUPS.indexOf(c);
    if (i >= 0) return String(i);
    if (j >= 0) return String(j);
    return c === '⁺' || c === '₊' ? '+' : '-';
  });
}

/** The character before `i`, whole (an astral letter is two code units). */
const charBefore = (text: string, i: number): string | undefined => {
  if (i <= 0) return undefined;
  const pair = i > 1 ? text.codePointAt(i - 2)! : 0;
  return pair > 0xffff ? String.fromCodePoint(pair) : text[i - 1];
};
const charAt = (text: string, i: number): string | undefined => (i < text.length ? String.fromCodePoint(text.codePointAt(i)!) : undefined);

// (an accent typed as a character of its own is part of its letter; the marks that make an emoji or a keycap are not)
const wordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}\p{Mn}\p{Mc}_]/u.test(c) && !/[\ufe00-\ufe0f]/.test(c);
/** Whether a letter or digit is right before, and right after, a place, past characters that aren't seen: a run of those is gone over once, however many places are in it. */
function wordsBeside(text: string): { before: (i: number) => boolean; after: (i: number) => boolean } {
  let from = -1, to = -1, start = -1, end = -1;
  return {
    before: (i) => {
      let k = i;
      while (k > 0 && UNSEEN.test(text[k - 1])) { if (k > from && k <= to) { k = from; break; } k--; }
      from = k; to = i;
      return wordChar(charBefore(text, k));
    },
    after: (i) => {
      let k = i;
      while (k < text.length && UNSEEN.test(text[k])) { if (k >= start && k < end) { k = end; break; } k++; }
      start = i; end = k;
      return wordChar(charAt(text, k));
    },
  };
}

/** The most characters of a search in one pattern. */
const FIND_PART = 2000;

/** Every place the words are found, in order (never across a paragraph's end, a figure or a field). */
export function findAll(text: string, query: string, opts: FindOptions = {}): [number, number][] {
  if (!query) return [];
  // (each character of the search becomes one pattern that finds one character of the text, so places stay)
  // (a long search in parts, each found right after the one before: one pattern of it all is more than the engine makes)
  const chars = [...query], flags = opts.matchCase ? 'u' : 'iu';
  const re = scriptsRegExp(chars.slice(0, FIND_PART).join(''), `g${flags}`);
  if (!re) return [];
  const rest: RegExp[] = [];
  // bounded: one part for each FIND_PART characters of the search
  for (let i = FIND_PART; i < chars.length; i += FIND_PART) {
    const part = scriptsRegExp(chars.slice(i, i + FIND_PART).join(''), `y${flags}`);
    if (!part) return [];
    rest.push(part);
  }
  const out: [number, number][] = [];
  const hay = text, beside = wordsBeside(text);
  for (let m = re.exec(hay); m; m = re.exec(hay)) {
    const a = m.index;
    let b = a + m[0].length;
    // on to the next character (both halves of an emoji's or another astral character's pair: with
    // the 'u' flag a search from inside one starts at the same character, the same match for ever)
    re.lastIndex = a + ((hay.codePointAt(a) ?? 0) > 0xffff ? 2 : 1);
    if (!rest.every((part) => { part.lastIndex = b; const on = part.test(hay); b = part.lastIndex; return on; })) continue;
    const found = rest.length ? hay.slice(a, b) : m[0];
    if (found.includes('\n') || found.includes(OBJECT_CHAR)) continue;
    if (opts.wholeWord && (beside.before(a) || beside.after(b))) continue;
    out.push([a, b]);
    // (on from its end, so no place is searched again)
    if (!opts.overlapping) re.lastIndex = Math.max(re.lastIndex, b);
  }
  return out;
}

type Place = 'base' | 'sub' | 'sup';

/** The runs with those that go over the end of a paragraph cut there, so each is in one paragraph (for placesOf). */
const byParagraph = (runs: readonly TextRun[]): readonly TextRun[] =>
  runs.some((r) => r.raise) ? runs.flatMap((r) => (r.text.includes('\n') ? (r.text.match(/[^\n]*\n|[^\n]+/g) ?? []).map((text) => ({ ...r, text })) : r)) : runs;

/**
 * Where each run is set by hand: subscript or superscript, or lowered or raised (Word's Position) by a point
 * or more from where most of its paragraph's text is (a whole line moved to line up with something is on its
 * own line still); null for neither.
 */
function placesOf(runs: readonly TextRun[]): (Place | null)[] {
  const line: number[] = [];
  if (runs.some((r) => r.raise)) {
    // how much of the paragraph's text is at each height, and the runs in it
    let heights = new Map<number, number>(), from = 0;
    const end = (to: number): void => {
      let most = 0, base = 0;
      for (const [h, n] of heights) if (n > most || (n === most && Math.abs(h) < Math.abs(base))) { most = n; base = h; }
      // (text on the line itself: what is raised or lowered there is so from it, however little that is, as the O of O²⁻)
      if (heights.has(0)) base = 0;
      while (from < to) line[from++] = base; // bounded: from goes up to `to`, one run at a time
      heights = new Map();
    };
    runs.forEach((r, i) => {
      const n = r.text.trim().length, h = r.raise ?? 0;
      if (n) heights.set(h, (heights.get(h) ?? 0) + n);
      if (r.text.endsWith('\n')) end(i + 1);
    });
    end(runs.length);
  }
  return runs.map((r, i) => {
    const up = (r.raise ?? 0) - (line[i] ?? 0);
    return r.sub ? 'sub' : r.sup ? 'sup' : up <= -1 ? 'sub' : up >= 1 ? 'sup' : null;
  });
}

/**
 * The places whose characters sit where the search's own subscript and superscript characters
 * say. findAll sees letters alone, so O²⁻ also finds an O2- whose 2 is set in subscript or
 * formula style (superoxide, as it is usually written); this drops those. A search with no
 * subscript or superscript character is left alone: CH2Cl2 is found however its 2s look.
 */
export function matchingScripts(text: readonly TextRun[], query: string, hits: [number, number][]): [number, number][] {
  const qs = [...query];
  const want = qs.map((c): Place | null => (SUPS.includes(c) || c === '⁺' || c === '⁻' ? 'sup' : SUBS.includes(c) || c === '₊' || c === '₋' ? 'sub' : letterPlace(c)));
  if (!want.some(Boolean) || !hits.length) return hits;
  const runs = byParagraph(text), full = runs.map((r) => r.text).join('');
  const starts: number[] = [], places = placesOf(runs);
  let at = 0;
  for (const r of runs) { starts.push(at); at += r.text.length; }
  // formula style reads a whole paragraph: worked out once for each, however many runs it has
  let para: { from: number; to: number; places: Place[] } | null = null;
  const formulaPlace = (i: number): Place => {
    if (!para || i < para.from || i >= para.to) {
      const from = full.lastIndexOf('\n', i - 1) + 1, end = full.indexOf('\n', i);
      const to = end < 0 ? full.length : end;
      const places: Place[] = [];
      for (const p of rt.formulaParts(full.slice(from, to))) for (let k = 0; k < p.text.length; k++) places.push(p.pos);
      para = { from, to, places };
    }
    return para.places[i - para.from];
  };
  const runAt = (i: number): number => lastStart(starts, i);
  // where a character is shown: its own sub or sup, else formula style's place, else on the line
  const placeOf = (i: number): Place => {
    const k = runAt(i);
    return places[k] ?? (runs[k].formula ? formulaPlace(i) : 'base');
  };
  return hits.filter(([a]) => {
    let t = a, digitOnLine = false;
    for (let j = 0; j < qs.length; t += qs[j].length, j++) {
      const w = want[j];
      if (!w) { digitOnLine = false; continue; }
      const c = full[t] ?? '', letter = /[a-z]/iu.test(c), sign = /[+\-−\u2010\u2011–⁺⁻₊₋]/.test(c);
      // (a subscript or superscript character in the text is already the right one: findAll saw to that)
      const place = letter || /[0-9+\-−\u2010\u2011–]/.test(c) ? placeOf(t) : w;
      if (place !== 'base' && place !== w) return false;
      // (plain digits and signs are found, as O2- typed on a keyboard is; a plain letter would be found in
      // every word, and an en dash on the line is a range)
      if (place === 'base' && (letter || c === '–')) return false;
      // a raised sign after a digit left on the line: the digit is a count, not the charge's (O2⁻ isn't O²⁻)
      if (sign && place === 'sup' && digitOnLine) return false;
      digitOnLine = w === 'sup' && !sign && !letter && place === 'base';
    }
    return true;
  });
}

/** The change a look makes to a run's formatting (null: none). */
export function lookPatch(look: ReplaceLook): Partial<rt.RunStyle> | null {
  const p: Partial<rt.RunStyle> = {};
  if (look.plain) Object.assign(p, { bold: undefined, italic: undefined, underline: undefined, ukind: undefined, ucolor: undefined, sub: undefined, sup: undefined, formula: undefined });
  if (look.bold) p.bold = true;
  if (look.italic) p.italic = true;
  // (a plain line, as the Underline button gives)
  if (look.underline) Object.assign(p, { underline: true, ukind: undefined });
  // formula, subscript and superscript each set where characters sit, so the last one chosen wins
  if (look.formula) Object.assign(p, { formula: true, sub: undefined, sup: undefined });
  if (look.sub) Object.assign(p, { sub: true, sup: undefined, formula: undefined });
  if (look.sup) Object.assign(p, { sup: true, sub: undefined, formula: undefined });
  return Object.keys(p).length ? p : null;
}

/**
 * Put the replacement in place of each found range (from the last, so earlier offsets hold).
 * The new text takes the formatting of the first found character, then the look. With no
 * replacement text but a look, the found text stays and only its look changes; with neither,
 * the found text goes.
 */
export function replaceRanges(runs: TextRun[], hits: [number, number][], replacement: string, look: ReplaceLook = {}, fallback: rt.RunStyle = {}, skip?: Skip): TextRun[] {
  const patch = lookPatch(look);
  const keep = !replacement && patch !== null;
  const sorted = [...hits].sort((x, y) => x[0] - y[0]);
  if (keep) return rt.applyStyles(runs, sorted.map(([a, b]) => ({ start: a, end: b, patch: patch! })));
  if (!separate(sorted)) {
    // (places that overlap or are empty: one at a time, from the last)
    let out = runs;
    for (const [a, b] of [...sorted].reverse()) {
      const style = rt.typingStyle(out, a, b, fallback);
      out = rt.replaceRange(out, a, b, replacement ? [{ ...style, text: replacement }] : []);
      if (patch && replacement) out = rt.applyStyle(out, a, a + replacement.length, patch);
    }
    return out;
  }
  // one walk over the runs, the replacement put in at each place (the same runs as one at a time)
  const out: TextRun[] = [];
  walkHits(runs, sorted, (r, inside) => { if (!inside || skip?.(r)) out.push(r); }, (style) => {
    if (!replacement) return;
    const one = { ...style(fallback), text: replacement };
    out.push(patch ? { ...rt.cleanStyle({ ...rt.styleOf(one), ...patch }), text: replacement } : one);
  });
  return rt.normalizeRuns(out);
}

/** Places in order, none empty and none overlapping the next (they may touch: "a" found twice in "aa"). */
function separate(sorted: [number, number][]): boolean {
  return sorted.every(([a, b], i) => b > a && (i === 0 || sorted[i - 1][1] <= a));
}

/**
 * Walk the runs once over places in order (separate): `text` gets each piece of a run outside
 * them (`inside` true for a piece inside one), and `at` is called after each place's pieces with
 * the style typing over it takes (that of its first character).
 */
function walkHits(runs: TextRun[], sorted: [number, number][], text: (r: TextRun, inside: boolean) => void, at: (style: (fallback: rt.RunStyle) => rt.RunStyle, hit: number) => void): void {
  let pos = 0, h = 0, first: TextRun | null = null;
  const close = () => {
    const r = first;
    at((fb) => (r ? rt.typingStyle([r], 0, 1, fb) : fb), h);
    first = null;
    h++;
  };
  for (const r of runs) {
    const len = r.text.length;
    let a = 0;
    while (a < len) {
      // past the place now open: closed
      while (h < sorted.length && sorted[h][1] <= pos + a) close();
      const hit = sorted[h];
      if (!hit || hit[0] >= pos + len) { text({ ...r, text: r.text.slice(a) }, false); a = len; break; }
      if (hit[0] > pos + a) { text({ ...r, text: r.text.slice(a, hit[0] - pos) }, false); a = hit[0] - pos; continue; }
      // inside the place
      const b = Math.min(len, hit[1] - pos);
      const piece = { ...r, text: r.text.slice(a, b) };
      first ??= piece;
      text(piece, true);
      a = b;
    }
    pos += len;
  }
  // places reaching the end of the text (or past it)
  while (h < sorted.length) close();
}

/**
 * Replace the found places while changes are tracked: each one is marked deleted, with the
 * replacement after it marked inserted. Returns the text and where the caret goes after the
 * last place replaced (the first in the text).
 */
export function trackedReplaceRanges<T extends Revisable>(t: T, hits: [number, number][], replacement: string, look: ReplaceLook, fallback: rt.RunStyle, who: { author: string; date: string }, skip?: Skip): { t: T; caret: number } {
  const patch = lookPatch(look);
  const sorted = [...hits].sort((x, y) => x[0] - y[0]);
  const text = rt.plainText(t.runs);
  if (!separate(sorted) || replacement.includes('\n') || sorted.some(([a, b]) => { const nl = text.indexOf('\n', a); return nl >= 0 && nl < b; })) {
    // (places that overlap, or line breaks: one at a time, from the last)
    let caret = 0;
    for (const [a, b] of [...sorted].reverse()) {
      const style = rt.typingStyle(t.runs, a, b, fallback);
      const got = trackedReplace(t, a, b, replacement ? [{ ...style, text: replacement }] : [], undefined, who);
      t = got.t;
      caret = got.caret;
      if (patch && replacement) t = { ...t, runs: rt.applyStyle(t.runs, got.caret - replacement.length, got.caret, patch) };
    }
    return { t, caret };
  }
  // one walk over the runs, as trackedReplace at each place (the places hold no line break, so
  // the paragraphs stay as they are): text inserted while tracking goes for real, the rest is
  // marked deleted (keeping earlier deletions' marks), and the replacement follows, marked inserted
  const del = revText({ kind: 'del', ...who }), ins = revText({ kind: 'ins', ...who });
  const out: TextRun[] = [];
  let caret = 0, kept = 0;
  walkHits(t.runs, sorted, (r, inside) => {
    if (!inside) { out.push(r); return; }
    if (skip?.(r)) { kept += r.text.length; out.push(r); return; }
    const kind = parseRev(r.rev)?.kind;
    if (kind === 'ins') return;
    kept += r.text.length;
    out.push(kind === 'del' ? r : { ...r, rev: del });
  }, (style, h) => {
    const a = sorted[h][0];
    let added = 0;
    if (replacement) {
      const one: TextRun = { ...style(fallback), text: replacement, rev: ins };
      out.push(patch ? { ...rt.cleanStyle({ ...rt.styleOf(one), ...patch }), text: replacement } as TextRun : one);
      added = replacement.length;
    }
    if (h === 0) caret = a + kept + added;
    kept = 0;
  });
  return { t: { ...t, runs: rt.normalizeRuns(out), paras: fitParas(t.paras, paraCount(text)) }, caret };
}

/** A run that is no part of the text (an anchor of ink on the page): found across, and left when what is round it is replaced. */
export type Skip = ((r: TextRun) => boolean) | null;

/**
 * Every place the words are found in these runs: by letters, then where the search's subscript and
 * superscript characters say, then not in deleted text, and only then one place for each stretch of
 * text, so a place the checks drop never hides the one that overlaps it (²² in 222).
 */
export function findIn(runs: TextRun[], text: string, query: string, opts: FindOptions = {}, skip?: Skip): [number, number][] {
  return across(runs, text, skip, (r, t) => apart(foundIn(r, t, query, opts)));
}

/** What `find` finds in the runs without those that are no part of the text, as places in all of them. */
function across(runs: TextRun[], text: string, skip: Skip | undefined, find: (runs: TextRun[], text: string) => [number, number][]): [number, number][] {
  if (!skip || !runs.some(skip)) return find(runs, text);
  const at: number[] = [];
  let pos = 0;
  for (const r of runs) { if (!skip(r)) for (let i = 0; i < r.text.length; i++) at.push(pos + i); pos += r.text.length; }
  const left = runs.filter((r) => !skip(r));
  return find(left, rt.plainText(left)).map(([a, b]) => [at[a], at[b - 1] + 1]);
}

const foundIn = (runs: TextRun[], text: string, query: string, opts: FindOptions): [number, number][] =>
  withoutDeleted(runs, matchingScripts(runs, query, findAll(text, query, { ...opts, overlapping: true })));

/** The places in order, each one that overlaps the one kept before it left out. */
function apart(hits: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const h of hits) if (!out.length || h[0] >= out[out.length - 1][1]) out.push(h);
  return out;
}

/**
 * The found places Replace All changes: not those where a plain letter of the search found a raised
 * or lowered character (a search for "a" finds the footnote marker of 98ᵃ, which replacing every a
 * must not take away); nor, for a search of one letter, a letter set in superscript or subscript.
 */
export function replaceable(all: readonly TextRun[], text: string, query: string, hits: [number, number][]): [number, number][] {
  const plain = [...query].map((c) => !letterPlace(c));
  const kept = hits.filter(([a, b]) => ![...text.slice(a, b)].some((c, i) => plain[i] && letterPlace(c) !== null));
  if (!plain[0] || !/^\p{L}$/u.test(query)) return kept;
  // (both in text order: the runs are passed once)
  const runs = byParagraph(all), places = placesOf(runs);
  let k = 0, end = runs[0]?.text.length ?? 0;
  return kept.filter(([a]) => {
    while (k < runs.length - 1 && end <= a) end += runs[++k].text.length; // bounded: k goes up to the last run
    return !runs[k] || places[k] === null;
  });
}

/** The places Replace All changes: every one it may (replaceable), one place for each stretch of text, so one left as it is never hides another it overlaps. */
export function findToReplace(runs: TextRun[], text: string, query: string, opts: FindOptions = {}, skip?: Skip): [number, number][] {
  return across(runs, text, skip, (r, t) => apart(replaceable(r, t, query, foundIn(r, t, query, opts))));
}

/** Leave out places in text deleted while tracking changes (still there, struck through, but gone from what the text says). */
export function withoutDeleted(runs: TextRun[], hits: [number, number][]): [number, number][] {
  const del: [number, number][] = [];
  let at = 0;
  for (const r of runs) {
    if (parseRev(r.rev)?.kind === 'del') del.push([at, at + r.text.length]);
    at += r.text.length;
  }
  if (!del.length) return hits;
  // (both in text order: the deletions before each place are passed once)
  let k = 0, last = -Infinity;
  return hits.filter(([a, b]) => {
    if (a < last) k = 0;
    last = a;
    while (k < del.length && del[k][1] <= a) k++;
    // (the first deletion ending after the place's start: it overlaps unless it starts after its end)
    return !(k < del.length && del[k][0] < b);
  });
}

/** Where a found range ends up after the ranges before it were replaced (for keeping the selection on the next one). */
export function shiftAfter(hits: [number, number][], replacement: string, keep: boolean, at: number): number {
  if (keep) return at;
  let d = 0;
  for (const [a, b] of hits) if (b <= at) d += replacement.length - (b - a);
  return at + d;
}

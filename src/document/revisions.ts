// Tracked changes (Review > Track Changes, as in Word). While tracking is on, text typed or
// pasted is kept marked as inserted, and text deleted stays in place marked as deleted (shown
// struck through) until someone accepts or rejects the change. Each mark says who made the
// change and when. The marks are saved as Word's own (w:ins and w:del), so Word shows them as
// tracked changes too, and Word's come back here the same way.
//
// A mark is stored on the text run as a short string, "ins|Robin|2026-10-14T21:00:00Z", so runs
// with the same mark join up and compare simply.

import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { copiedEntries, cleanPara, editParas, fitParas, paraAfterDeleted, saysOf, withMarksOf, withoutMarks, marksOf, paraAt, paraCount, type HeldMarks } from '../text/paragraphs';
import { pushAll } from '../io/min-max';

export type RevKind = 'ins' | 'del';

export interface Revision {
  kind: RevKind;
  author: string;
  /** When, as an ISO date and time (Word's w:date). */
  date: string;
  /**
   * Text moved: the move's name (Word's w:name on its move ranges), the same on the deletion where
   * it was (moved from) and the insertion where it went (moved to), so Word shows them as one move.
   */
  move?: string;
  /** Deleted text that was itself put in with changes tracked, by someone else: who put it in, and when. Rejecting the deletion leaves it put in; rejecting every change takes it away. */
  over?: { author: string; date: string };
}

/** The name put on changes made here (Edit ▸ Settings, or asked the first time tracking is turned on). */
let author = '';
export const reviewAuthor = (): string => author;
export function setReviewAuthor(name: string): void {
  author = name.trim();
}

/** Whether formatting changes are tracked too (Review > Track Changes options; on, as in Word). */
let formatting = true;
export const trackingFormatting = (): boolean => formatting;
export function setTrackFormatting(on: boolean): void {
  formatting = on;
}

/** Now, as Word writes it on a change (to the second, in UTC). */
export const revisionDate = (d = new Date()): string => d.toISOString().replace(/\.\d+Z$/, 'Z');

/** A revision as stored on a run. */
export function revText(r: Revision): string {
  const safe = (s: string) => s.replace(/\|/g, '/');
  return `${r.kind}|${safe(r.author)}|${safe(r.date)}${r.move || r.over ? `|${safe(r.move ?? '')}` : ''}${r.over ? `|${safe(r.over.author)}|${safe(r.over.date)}` : ''}`;
}

/** A run's revision, or null. */
export function parseRev(s: string | undefined): Revision | null {
  if (!s) return null;
  const [kind, author = '', date = '', move, putBy, putAt = ''] = s.split('|');
  return kind === 'ins' || kind === 'del' ? { kind, author, date, ...(move ? { move } : {}), ...(kind === 'del' && putBy !== undefined ? { over: { author: putBy, date: putAt } } : {}) } : null;
}

/** The deletion a paragraph went with as a whole, its text (`runs`) and its mark (`end`: its tracked change); undefined for any other paragraph. */
export const goneWith = (runs: readonly TextRun[], end: string | undefined): string | undefined =>
  (parseRev(end)?.kind === 'del' && runs.every((r) => !r.text || parseRev(r.rev)?.kind === 'del') ? end : undefined);

/**
 * The change index entries and citations of a paragraph are in: its own, where it is deleted (goneWith) or put in whole. One put in
 * has its text and its end put in, or some text and the end of the paragraph before it (`before`), as when it is typed after that one: then
 * the change is its text's. An empty paragraph after one put in can be an old one.
 */
export const markedWith = (runs: readonly TextRun[], end: string | undefined, before?: string): string | undefined => {
  const gone = goneWith(runs, end), isIn = (x: string | undefined) => parseRev(x)?.kind === 'ins';
  if (gone || !runs.every((r) => !r.text || isIn(r.rev))) return gone;
  return isIn(end) ? end : isIn(before) ? runs.find((r) => r.text)?.rev : undefined;
};

/** Something with text in runs and a style for each paragraph (a document, or a part of one). */
export interface Revisable { runs: TextRun[]; paras: ParaStyle[] }

/**
 * The runs a spelling or grammar check reads: without the text tracked as deleted (it is not
 * part of the text any more, so a word replaced reads as the new word alone). `at` is the
 * place in the full text of each character kept, then the full text's length (null: nothing
 * is left out, so places are the same). `skip`: other runs that are no part of the text (ink's anchors).
 */
export function proofedRuns(runs: TextRun[], skip?: ((r: TextRun) => boolean) | null): { runs: TextRun[]; at: number[] | null } {
  const out = (r: TextRun) => (r.rev !== undefined && parseRev(r.rev)?.kind === 'del') || !!skip?.(r);
  if (!runs.some(out)) return { runs, at: null };
  const kept: TextRun[] = [];
  const at: number[] = [];
  let pos = 0;
  for (const r of runs) {
    if (!out(r)) {
      kept.push(r);
      for (let i = 0; i < r.text.length; i++) at.push(pos + i);
    }
    pos += r.text.length;
  }
  at.push(pos);
  return { runs: kept, at };
}

/** A place [start, end) in the text `proofedRuns` made, as a place in the full text. */
export function proofedPlace(at: number[] | null, start: number, end: number): [number, number] {
  return at ? [at[start], end > start ? at[end - 1] + 1 : at[start]] : [start, end];
}

/** The text between two places as it reads: without the text tracked as deleted (or ink's anchors, `isAnchor`). */
export function readsAs(runs: TextRun[], start: number, end: number, isAnchor?: Parameters<typeof proofedRuns>[1]): string {
  return rt.plainText(proofedRuns(rt.sliceRuns(runs, start, end), isAnchor).runs);
}

/**
 * A replacement of [start, end) by `text` that leaves the text tracked as deleted in it as it is: the
 * kept stretches round it are replaced, the first by `text` and the others by nothing (a grammar fix
 * found in the text as it reads, `proofedRuns`, over a word deleted with changes tracked). One edit,
 * as given, when nothing in it is deleted.
 */
export function editsAroundDeleted(runs: TextRun[], start: number, end: number, text: string): { start: number; end: number; text: string }[] {
  const kept: [number, number][] = [];
  let at = 0, deleted = false;
  for (const r of runs) {
    const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
    at += r.text.length;
    if (b <= a) continue;
    if (parseRev(r.rev)?.kind === 'del') { deleted = true; continue; }
    const last = kept[kept.length - 1];
    if (last && last[1] === a) last[1] = b;
    else kept.push([a, b]);
  }
  if (!deleted) return [{ start, end, text }];
  // (all of it deleted: the new text goes in before it)
  if (!kept.length) return [{ start, end: start, text }];
  return kept.map(([a, b], i) => ({ start: a, end: b, text: i === 0 ? text : '' }));
}

/**
 * The edits, with text tracked as deleted inside one left as it is (a fix is found in the text as it
 * reads, without it): only the text round it is replaced, so the deletion stays tracked. Edits with
 * no text (a change of look only) are as given.
 */
export function keepDeleted<E extends { start: number; end: number; text?: string }>(runs: TextRun[], edits: E[]): (E | { start: number; end: number; text: string })[] {
  // (the deleted stretches found once: Change All makes thousands of edits, few of them with one inside)
  const deleted: [number, number][] = [];
  let pos = 0;
  for (const r of runs) { if (r.text && parseRev(r.rev)?.kind === 'del') deleted.push([pos, pos + r.text.length]); pos += r.text.length; }
  const cut = (a: number, b: number): boolean => {
    let lo = 0, hi = deleted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (deleted[mid][1] <= a) lo = mid + 1; else hi = mid; }
    return lo < deleted.length && deleted[lo][0] < b;
  };
  return edits.flatMap((e): (E | { start: number; end: number; text: string })[] => (e.text === undefined || !cut(e.start, e.end) ? [e] : editsAroundDeleted(runs, e.start, e.end, e.text).map((x, i) => (i === 0 ? { ...e, ...x } : x))));
}

/** Every change, in order: where it is, what kind, who and when, and its text. Neighbouring runs with the same mark are one change. */
export interface Change { kind: RevKind | 'fmt'; author: string; date: string; start: number; end: number; text: string }

/** What a change is, as a menu or message names it. */
export const changeName = (kind: Change['kind']): string => (kind === 'ins' ? 'Insertion' : kind === 'del' ? 'Deletion' : 'Formatting change');

export function changesIn(runs: TextRun[]): Change[] {
  const out: Change[] = [];
  let at = 0;
  for (const r of runs) {
    const f = parseFmt(r.fmt);
    const v: Omit<Change, 'start' | 'end' | 'text'> | null = parseRev(r.rev) ?? (f ? { kind: 'fmt', author: f.author, date: f.date } : null);
    const end = at + r.text.length;
    if (v) {
      const last = out[out.length - 1];
      if (last && last.end === at && last.kind === v.kind && last.author === v.author) { last.end = end; last.text += r.text; }
      else out.push({ ...v, start: at, end, text: r.text });
    }
    at = end;
  }
  return out;
}

/** Delete text between two places for real, keeping the paragraphs' styles in step. */
function cut<T extends Revisable>(t: T, start: number, end: number): T {
  if (end <= start) return t;
  const text = rt.plainText(t.runs);
  return { ...t, runs: rt.replaceRange(t.runs, start, end, []), paras: editParas(t.paras, text, start, end, '') };
}

/**
 * Takes out text put in with Track Changes. The paragraph the rest joins gets the marks of that rest (editParas), but not
 * those another paragraph still has when its start goes (the text was moved here with Track Changes, and its marks are also where it was moved from)
 * or that came with a copy. Text moved to the end of the first paragraph gave it its marks: they go too.
 */
function cutInserted<T extends Revisable>(t: T, start: number, end: number): T {
  const text = rt.plainText(t.runs), a = paraAt(text, start), out = cut(t, start, end), paras = out.paras ?? [];
  if (!paras[a] || !marksIn(paras[a]).length) return out;
  const elsewhere = marksOf(paras.filter((_p, i) => i !== a)), own = marksOf([t.paras?.[a]]), gave = new Set<string | object>();
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', end), put = (x: number, y: number): boolean => rt.sliceRuns(t.runs, x, y).some((r) => parseRev(r.rev)?.kind === 'ins');
  // (not when only text typed before the moved text goes)
  if (start > from && !put(from, start) && (text.slice(start, end).includes('\n') || !put(end, nl < 0 ? text.length : nl))) {
    const heads = ownHeads(out.runs);
    paras.forEach((p, i) => { if (i !== a && heads[i] === 'del') for (const x of marksIn(p)) gave.add(x); });
  }
  const starts = text[end - 1] !== '\n';
  // (what is left after it is part of the copy, and so is what is before it: its entries stay)
  const inCopy = put(end, end + 1) && (start === from || paraHeads(out.runs)[a] === 'ins');
  const goes = marksIn(paras[a]).filter((x) => gave.has(x) || (starts && (typeof x === 'string' ? elsewhere.names.has(x) && !own.names.has(x) : (elsewhere.entries.has(x) || (!inCopy && copiedEntries.has(x))) && !own.entries.has(x))));
  return goes.length ? { ...out, paras: paras.map((p, i) => (i === a ? withoutMarks(p, heldOf(goes)) : p)) } : out;
}

/** Put runs in at a place for real. */
function put<T extends Revisable>(t: T, at: number, runs: TextRun[], paras?: ParaStyle[]): T {
  const text = rt.plainText(t.runs);
  return { ...t, runs: rt.replaceRange(t.runs, at, at, runs), paras: editParas(t.paras, text, at, at, rt.plainText(runs), paras) };
}

/** What each paragraph's start is (its first character, or its line break when it is empty), where its marks are: put in or deleted with Track Changes, or neither. */
export function paraHeads(runs: TextRun[]): ('ins' | 'del' | null)[] {
  const heads: ('ins' | 'del' | null)[] = [null];
  let fresh = true;
  for (const r of runs) {
    if (!r.text) continue;
    const kind = parseRev(r.rev)?.kind ?? null;
    if (fresh) heads[heads.length - 1] = kind;
    fresh = false;
    for (let nl = r.text.indexOf('\n'); nl >= 0; nl = r.text.indexOf('\n', nl + 1)) {
      heads.push(nl + 1 < r.text.length ? kind : null);
      fresh = nl + 1 >= r.text.length;
    }
  }
  return heads;
}

/** The paragraphs with text put in with Track Changes. */
function insertedIn(runs: TextRun[]): Set<number> {
  const put = new Set<number>();
  let para = 0;
  for (const r of runs) {
    const ins = parseRev(r.rev)?.kind === 'ins';
    r.text.split('\n').forEach((s, k, all) => { if (k) para++; if (ins && (s || k < all.length - 1)) put.add(para); });
  }
  return put;
}

/** What a decision on every change goes by to leave each mark once (marksOnOne): what each paragraph's start and the start of its own text are, and which have text put in. */
type Decided = { heads: ReturnType<typeof paraHeads>; own: ReturnType<typeof ownHeads>; put: ReadonlySet<number>; accept: boolean };

/** What the start of each paragraph's own text is, past any put in before it with Track Changes: 'ins' for a paragraph all put in. */
export function ownHeads(runs: TextRun[]): ('ins' | 'del' | null)[] {
  const heads: ('ins' | 'del' | null)[] = ['ins'];
  let found = false;
  for (const r of runs) {
    const kind = parseRev(r.rev)?.kind ?? null;
    r.text.split('\n').forEach((s, k, all) => {
      // (its line break is the last of it)
      if (!found && kind !== 'ins' && (s || k < all.length - 1)) { heads[heads.length - 1] = kind; found = true; }
      if (k < all.length - 1) { heads.push('ins'); found = false; }
    });
  }
  // (the last paragraph, empty: it has no break of its own, and goes with the one before it)
  const end = runs.filter((r) => r.text).at(-1);
  if (!found && (!end || end.text.endsWith('\n'))) heads[heads.length - 1] = end && parseRev(end.rev)?.kind === 'del' ? 'del' : null;
  return heads;
}

/** The pieces of the text between two places, each with its offset. */
function pieces(runs: TextRun[], start: number, end: number): { start: number; end: number; rev: Revision | null }[] {
  const out: { start: number; end: number; rev: Revision | null }[] = [];
  let at = 0;
  for (const r of runs) {
    const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
    if (b > a) out.push({ start: a, end: b, rev: parseRev(r.rev) });
    at += r.text.length;
  }
  return out;
}

/**
 * An edit made while changes are tracked: the text between `start` and `end` is marked deleted
 * (text already inserted while tracking just goes, and text already deleted stays as it was),
 * and `runs` go in after it, marked inserted. Returns the new text, where the caret goes (after
 * what was put in), and how much of the range stayed (as deleted text).
 */
export function trackedReplace<T extends Revisable>(t: T, start: number, end: number, runs: TextRun[], paras: ParaStyle[] | undefined, who: { author: string; date: string }): { t: T; caret: number; kept: number } {
  t = { ...t, paras: fitParas(t.paras, paraCount(rt.plainText(t.runs))) };
  const ps = pieces(t.runs, start, end);
  // inserted text goes for real (from the end back, so earlier places stay put; runs side by side as one)
  for (let i = ps.length - 1; i >= 0; i--) {
    if (ps[i].rev?.kind !== 'ins') continue;
    const to = ps[i].end;
    while (i > 0 && ps[i - 1].rev?.kind === 'ins') i--;
    t = cutInserted(t, ps[i].start, to);
  }
  const kept = ps.filter((p) => p.rev?.kind !== 'ins').reduce((a, p) => a + p.end - p.start, 0);
  // the rest is marked deleted, keeping the marks of text deleted before
  if (kept) {
    const del = revText({ kind: 'del', ...who });
    const n = rt.plainText(t.runs).length;
    const mid = rt.sliceRuns(t.runs, start, start + kept).map((r) => (parseRev(r.rev)?.kind === 'del' ? r : { ...r, rev: del }));
    t = { ...t, runs: rt.normalizeRuns([...rt.sliceRuns(t.runs, 0, start), ...mid, ...rt.sliceRuns(t.runs, start + kept, n)]) };
  }
  const at = start + kept;
  const insert = runs.filter((r) => r.text).map((r) => ({ ...r, rev: revText({ kind: 'ins', ...who }) }));
  if (insert.length) t = put(t, at, insert, paras);
  return { t, caret: at + rt.plainText(insert).length, kept };
}

/**
 * trackedReplace for many places at once (sorted, apart, none empty, with no paragraph mark taken out
 * or put in, so the paragraphs stay as they are), in one pass over the text. `text` gives the runs to
 * put in from the ones there. `carets`: for each, trackedReplace's caret.
 */
export function trackedReplaceAll(runs: TextRun[], places: readonly { start: number; end: number; text: (was: TextRun[]) => TextRun[] }[], who: { author: string; date: string }): { runs: TextRun[]; carets: number[] } {
  const out: TextRun[] = [];
  const carets: number[] = [];
  let i = 0, at = 0, grown = 0;
  // (the runs up to `end`, the one it falls in cut there)
  let rest: TextRun | undefined;
  const upTo = (end: number): TextRun[] => {
    const got: TextRun[] = [];
    // bounded: each pass finishes a run (the runs run out) or reaches `end`
    while (at < end) {
      const r = rest ?? runs[i];
      if (!r) break;
      const n = Math.min(r.text.length, end - at);
      got.push(n === r.text.length ? r : { ...r, text: r.text.slice(0, n) });
      if (n === r.text.length) { rest = undefined; i++; } else rest = { ...r, text: r.text.slice(n) };
      at += n;
    }
    return got;
  };
  for (const p of places) {
    for (const r of upTo(p.start)) out.push(r);
    const was = upTo(p.end);
    const got = trackedReplace({ runs: was, paras: [{}] }, 0, p.end - p.start, p.text(was), undefined, who);
    for (const r of got.t.runs) out.push(r);
    carets.push(p.start + grown + got.caret);
    grown += got.t.runs.reduce((n, r) => n + r.text.length, 0) - (p.end - p.start);
  }
  for (const r of upTo(Infinity)) out.push(r);
  return { runs: rt.normalizeRuns(out), carets };
}

/**
 * Accept (or reject) the changes between two places (all of them when not given): accepting
 * keeps inserted text and takes deleted text away; rejecting does the opposite. A change only
 * partly inside the range is decided for the part inside.
 */
export function decide<T extends Revisable>(t: T, accept: boolean, start = 0, end = Infinity): T { return decideAt(t, accept, [[start, end]]); }

/** The runs cut where the places (in order, apart) start and end, each with whether it is in one, and what of it `f` makes. */
function atPlaces(runs: readonly TextRun[], places: readonly (readonly [number, number])[], f: (r: TextRun, isIn: boolean, start: number, end: number) => void): void {
  let at = 0, i = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    if (end === at) f(r, false, at, end);
    for (let from = at; from < end;) {
      while (i < places.length && places[i][1] <= from) i++;
      const next = places[i], isIn = !!next && next[0] <= from, to = Math.min(end, !next ? end : isIn ? next[1] : next[0]);
      f(from === at && to === end ? r : { ...r, text: r.text.slice(from - at, to - at) }, isIn, from, to);
      from = to;
    }
    at = end;
  }
}

/** `decide` for many places at once ([start, end) in the text as it is, in order and apart), in one walk over it and not one for each. */
export function decideAt<T extends Revisable>(t: T, accept: boolean, places: readonly (readonly [number, number])[]): T {
  if (!places.length) return t;
  const text = rt.plainText(t.runs);
  let paras = fitParas(t.paras, paraCount(text));
  // formatting changes first (they don't move the text)
  let runs = t.runs;
  if (runs.some((r) => r.fmt)) {
    const plain: TextRun[] = [];
    atPlaces(runs, places, (r, isIn) => { if (isIn) for (const x of decideFormatting([r], accept)) plain.push(x); else plain.push(r); });
    runs = rt.normalizeRuns(plain);
  }
  if (!runs.some((r) => r.rev)) return { ...t, runs, paras };
  // one walk over the runs: a change kept loses its mark, one decided against goes (deleted text
  // when accepting, inserted text when rejecting); a change only partly inside is cut at the edge
  const all = places.length === 1 && places[0][0] <= 0 && places[0][1] === Infinity;
  const out: TextRun[] = [];
  const gone: Cut[] = [];
  let cuts = 0;
  atPlaces(runs, places, (r, isIn, a, b) => {
    const rev = isIn ? parseRev(r.rev) : null;
    if (!rev) { out.push(r); return; }
    cuts++;
    // (deleted text that was itself put in: gone too once every change is rejected, and put in again when only its deletion is)
    const over = accept ? undefined : rev.over;
    if ((rev.kind === 'del') === accept || (over && all)) gone.push([a, b, !accept]);
    else if (over) out.push({ ...r, rev: revText({ kind: 'ins', ...over }) });
    else { const { rev: _r, ...rest } = r; out.push(rest); }
  });
  const decided = !out.some((r) => r.rev);
  const heads = paraHeads(runs);
  // (once all of a cell's cut text is gone, its marks go with it, whatever was typed there since; with any of it back, it is as if it was never cut)
  const back = !accept && gone.length < cuts;
  if (back || (accept && !out.some((r) => parseRev(r.rev)?.kind === 'del'))) paras = paras.map((p) => markLists(p, (l) => (!cutLists.has(l) ? l : accept ? undefined : [...l])));
  // (the paragraphs are asked about in order)
  let k = 0;
  const isIn = (at: number): boolean => { while (k < places.length && places[k][1] <= at) k++; return k < places.length && places[k][0] <= at; };
  if (accept) paras = copiesKept(paras, text, (i, at) => decided || (heads[i] === 'ins' && isIn(at)));
  return { ...t, runs: rt.normalizeRuns(out), paras: joinCutParas(paras, text, gone, heads, decided ? { heads, own: ownHeads(runs), put: insertedIn(runs), accept } : undefined) };
}

export function noteCopied(paras: ParaStyle[]): ParaStyle[] {
  for (const x of marksOf(paras).entries) copiedEntries.add(x);
  return paras;
}

/** A paragraph's style with `f` of its lists of marks (bookmarks, index entries, marked citations) in their place. */
function markLists(p: ParaStyle, f: <X>(list: X[]) => X[] | undefined): ParaStyle {
  if (!p.marks && !p.xe && !p.ta) return p;
  return cleanPara({ ...p, marks: p.marks && f(p.marks), xe: p.xe && f(p.xe), ta: p.ta && f(p.ta) });
}
/** The lists of marks of table cells whose text was cut with Track Changes on: they go once that is accepted, though the cell stays. */
const cutLists = new WeakSet<object>();
export function noteCut(paras: ParaStyle[]): ParaStyle[] {
  return paras.map((p) => markLists(p, (l) => { const own = [...l]; cutLists.add(own); return own; }));
}

/** The words of each paragraph put in, deleted and neither. `led`: those deleted at its start, before any other. `was`, `now`: the paragraph with every change rejected, and accepted. */
function changedLines(runs: TextRun[]): { ins: string; del: string; stays: string; led: string; was: string; now: string }[] {
  const lines = [{ ins: '', del: '', stays: '', led: '', was: '', now: '' }];
  for (const r of runs) {
    const kind = parseRev(r.rev)?.kind ?? 'stays';
    r.text.split('\n').forEach((part, k) => {
      if (k) lines.push({ ins: '', del: '', stays: '', led: '', was: '', now: '' });
      const line = lines[lines.length - 1];
      if (kind === 'del' && !line.ins && !line.stays) line.led += part;
      line[kind] += part;
      if (kind !== 'ins') line.was += part;
      if (kind !== 'del') line.now += part;
    });
  }
  return lines;
}

/** At most this many paragraphs with the same entry are compared for a part of their words. */
const MOST_ALIKE = 200;
/** Enough words to know a part of a text by. */
const enough = (s: string): boolean => s.trim().length >= 12 && /\s/.test(s.trim());

/**
 * A document just opened, with what its tracked changes mean for index entries and marked citations known again as when they were
 * made. A file has each entry where it is, but not that the one on text put in is the one on text deleted elsewhere (a move, which
 * leaves it once) or came with a copy of text that is still there (it goes when the copy is rejected). They are told by the text:
 * a paragraph put in whole and one deleted whole with the same words, or enough of them, and an entry that says the same. Anything less
 * sure is left as it is in the file, since an entry there twice is better than one lost (Mark All gives many paragraphs the same entry). Table cells whose text was cut, and is in a table put in,
 * are known as cut too (noteCut). `ends`: whether the file says that a paragraph's end was deleted (one saved as RTF by an older version
 * doesn't: a paragraph deleted whole is then the start of the next one).
 */
export function relinkMoved<T extends WithObjects>(t: T, ends = true): T {
  if (!hasChangesAnywhere(t)) return t;
  type Place = { x: object; at: ParaStyle; del: string; stays: string; was: string; now: string; whole: boolean; /** Other words were put in where these were: they can have the entry, so only a bookmark says that it went with these. */ replaced: boolean; used: boolean };
  type Put = { x: object; at: ParaStyle; says: string; ins: string; whole: boolean };
  const from = new Map<string, Place[]>(), put: Put[] = [], tablesPut = new Set<number>();
  for (const { runs, paras } of allTexts(t)) {
    for (const r of runs) if (r.obj !== undefined && parseRev(r.rev)?.kind === 'ins') tablesPut.add(r.obj);
    if (!paras?.some((p) => p?.xe || p?.ta)) continue;
    const lines = changedLines(runs);
    paras.forEach((p, i) => {
      const line = lines[i];
      if (!line) return;
      for (const x of [...(p?.xe ?? []), ...(p?.ta ?? [])]) {
        const says = saysOf(x);
        const whole = !line.del && !line.stays;
        // (one put in in front of other text is told only by its bookmark)
        if (line.ins.trim() && (whole || p?.marks)) put.push({ x, at: p, says, ins: line.ins, whole });
        // (cut and pasted next to where it was, in one paragraph: it is there still)
        const here = !!line.del && line.ins.includes(line.del);
        if (line.del.trim() || line.stays.trim()) mapPush(from, says, { x, at: p, del: here ? '' : line.del, stays: here ? line.stays + line.del : line.stays, was: line.was, now: line.now, whole: !line.stays.trim() || (!ends && line.led === line.del), replaced: !!line.ins.trim() && !here, used: false });
      }
    });
  }
  const same = new Map<object, object>();
  const moved = (d: Put, s: Place | undefined): boolean => { if (s) { s.used = true; same.set(d.x, s.x); } return !!s; };
  // the same words first
  const byWords = new Map<string, Place[]>();
  // (and by a bookmark of theirs, for those that only one can tell: not every place with the words is compared then)
  const byMark = new Map<string, Place[]>(), bookmarksOf = new Map<ParaStyle, Set<string>>();
  // (a paragraph has few: a hostile file's thousands, with as many entries, aren't all paired)
  const marksOn = (p: ParaStyle) => { let got = bookmarksOf.get(p); if (!got) bookmarksOf.set(p, (got = new Set((p.marks ?? []).slice(0, 50).map((m) => m.toLowerCase())))); return got; };
  for (const [says, places] of from) for (const p of places) {
    if (!p.del.trim() || !p.whole) continue;
    if (!p.replaced) mapPush(byWords, `${says}\n${p.del}`, p);
    for (const m of marksOn(p.at)) mapPush(byMark, `${says}\n${p.del}\n${m}`, p);
  }
  // (a bookmark that is on both says that it is the same text, whatever was typed in it since: a copy has none)
  const allMarks = new Map<ParaStyle, Set<string>>();
  const everyMark = (p: ParaStyle) => { let got = allMarks.get(p); if (!got) allMarks.set(p, (got = new Set(p.marks?.map((m) => m.toLowerCase())))); return got; };
  const named = (a: ParaStyle, b: ParaStyle) => { const has = everyMark(a); return has.size > 0 && [...everyMark(b)].some((m) => has.has(m)); };
  const next = (got: Place[] | undefined, d: Put): Place | undefined => { while (got?.length && got[0].used) got.shift(); return got?.find((p) => !p.used && p.at !== d.at); };
  const left = put.filter((d) => {
    let s: Place | undefined;
    for (const m of marksOn(d.at)) if ((s = next(byMark.get(`${d.says}\n${d.ins}\n${m}`), d))) break;
    return !moved(d, s ?? (d.whole ? next(byWords.get(`${d.says}\n${d.ins}`), d) : undefined));
  });
  // then a part of them (some deleted before, or typed since), and whole paragraphs copied
  const alike = (a: string, b: string) => enough(a) && enough(b) && (a.includes(b) || b.includes(a));
  // (two paragraphs are compared once, however many entries they have: a small file can have hundreds, and as many bookmarks)
  let fitsTo: ParaStyle | undefined;
  const fits = new Map<ParaStyle, { moved: boolean; copied: boolean }>();
  const fit = (p: Place, d: Put): { moved: boolean; copied: boolean } => {
    if (fitsTo !== d.at) { fits.clear(); fitsTo = d.at; }
    let got = fits.get(p.at);
    if (!got) fits.set(p.at, (got = { moved: !p.stays.trim() && (named(p.at, d.at) || (d.whole && !p.replaced && alike(p.del, d.ins))), copied: p.was === d.ins || p.now === d.ins }));
    return got;
  };
  for (const d of left) {
    const places = (from.get(d.says) ?? []).slice(0, MOST_ALIKE).filter((p) => p.at !== d.at);
    if (!moved(d, places.find((p) => !p.used && fit(p, d).moved)) && d.whole && places.some((p) => fit(p, d).copied)) copiedEntries.add(d.x);
  }
  // the cells cut: the same text and marks are in a table put in
  const marked = (p: ParaStyle | undefined) => !!(p?.marks || p?.xe || p?.ta);
  const says = (c: InnerText) => JSON.stringify([rt.plainText(c.runs), (c.paras ?? []).map((p) => marksIn(p).map((x) => (typeof x === 'string' ? x : saysOf(x))))]);
  const cellsPut = new Set<string>();
  const cameIn = (c: InnerText): boolean => c.runs.some((r) => r.text) && c.runs.every((r) => !r.text || parseRev(r.rev)?.kind === 'ins');
  // (a table put in, or cells put into one that was there)
  for (const [id, o] of Object.entries(t.objects)) for (const row of o?.table?.rows ?? []) for (const c of row) if (c.paras?.some(marked) && (tablesPut.has(Number(id)) || cameIn(c))) cellsPut.add(says(c));
  // (or pasted as paragraphs: each marked one of the cell is a paragraph put in, with the same words and marks)
  const linesPut = new Set<string>(), lineSays = (words: string, p: ParaStyle | undefined) => JSON.stringify([words, marksIn(p).map((x) => (typeof x === 'string' ? x : saysOf(x)))]);
  for (const { runs, paras } of allTexts(t)) {
    if (!paras?.some(marked)) continue;
    const lines = changedLines(runs);
    paras.forEach((p, i) => { const l = lines[i]; if (l?.ins.trim() && !l.del && marked(p)) linesPut.add(lineSays(l.ins, p)); });
  }
  const linesCut = (c: InnerText): boolean => { const words = rt.plainText(c.runs).split('\n'); return linesPut.size > 0 && (c.paras ?? []).every((p, i) => !marked(p) || linesPut.has(lineSays(words[i] ?? '', p))); };
  if (!same.size && !cellsPut.size && !linesPut.size) return t;
  const own = <X extends object>(x: X): X => (same.get(x) as X | undefined) ?? x;
  const relink = (p: ParaStyle): ParaStyle => (p?.xe?.some((x) => same.has(x)) || p?.ta?.some((x) => same.has(x)) ? markLists(p, (l) => l.map((x) => (typeof x === 'object' ? own(x as object) : x) as typeof x)) : p);
  const cut = (c: InnerText): boolean => (cellsPut.size > 0 || linesPut.size > 0) && !!c.paras?.some(marked) && c.runs.some((r) => r.text) && c.runs.every((r) => !r.text || parseRev(r.rev)?.kind === 'del') && (cellsPut.has(says(c)) || linesCut(c));
  const out = innerMapped(t, (x, cell) => {
    if (!x.paras?.some(marked)) return x;
    const paras = x.paras.map(relink);
    return { ...x, paras: cell && cut(x) ? noteCut(paras) : paras };
  });
  return { ...out, paras: out.paras?.map(relink) };
}

/** The bookmarks (in lower case) of text moved with Track Changes on from one text of the document to another, as into a table cell: on words put in or deleted, and somewhere else too. */
export function movedBetween(t: WithObjects): Set<string> {
  const count = new Map<string, number>(), changed = new Set<string>();
  for (const { runs, paras } of allTexts(t)) {
    if (!paras?.some((p) => p?.marks)) continue;
    const heads = paraHeads(runs);
    paras.forEach((p, i) => { for (const m of p?.marks ?? []) { const k = m.toLowerCase(); count.set(k, (count.get(k) ?? 0) + 1); if (heads[i]) changed.add(k); } });
  }
  return new Set([...changed].filter((k) => count.get(k)! > 1));
}

/** Whether a deleted paragraph end is marked anywhere in a document. */
export const saysEndsDeleted = (t: WithObjects): boolean => allTexts(t).some((x) => x.runs.some((r) => r.rev && r.text.includes('\n') && parseRev(r.rev)?.kind === 'del'));

const mapPush = <K, V>(m: Map<K, V[]>, k: K, v: V): void => { const got = m.get(k); if (got) got.push(v); else m.set(k, [v]); };

/** A cut cell's bookmarks, index entries or citations after one is added or taken away: still those of a cut cell. */
export function stillCut<L extends object>(was: ParaStyle | undefined, marks: L): L {
  if ([was?.marks, was?.xe, was?.ta].some((l) => l && cutLists.has(l))) cutLists.add(marks);
  return marks;
}
/** Whether a paragraph is of a cell cut so: its bookmarks are the pasted copy's now. */
export const isCutCell = (p: ParaStyle): boolean => !!p?.marks && cutLists.has(p.marks);

/** The paragraphs with the entries of copied text the document's own once that text is accepted (Undo has them as they were). `kept`: whether a paragraph, by its number and where it starts, is accepted. */
function copiesKept(paras: ParaStyle[], text: string, kept: (i: number, at: number) => boolean): ParaStyle[] {
  if (![...marksOf(paras).entries].some((x) => copiedEntries.has(x))) return paras;
  const made = new Map<object, object>();
  let at = 0;
  paras.forEach((p, i) => {
    if (kept(i, at)) for (const x of marksOf([p]).entries) if (copiedEntries.has(x)) made.set(x, { ...x });
    const nl = text.indexOf('\n', at);
    at = nl < 0 ? text.length : nl + 1;
  });
  // (an entry moved since is on both places, the same one)
  const own = <X extends object>(x: X): X => (made.get(x) as X | undefined) ?? x;
  return paras.map((p) => (p?.xe?.some((x) => made.has(x)) || p?.ta?.some((x) => made.has(x)) ? { ...p, ...(p.xe ? { xe: p.xe.map(own) } : {}), ...(p.ta ? { ta: p.ta.map(own) } : {}) } : p));
}

/** A paragraph's style without the entries that came with copied text. */
function withoutCopied(p: ParaStyle): ParaStyle {
  const came = [...(p.xe ?? []), ...(p.ta ?? [])].filter((x) => copiedEntries.has(x));
  return came.length ? withoutMarks(p, { names: new Set(), entries: new Set(came) }) : p;
}

/** A stretch of text taken away, and whether it was put in with Track Changes (not text the document had). */
type Cut = [from: number, to: number, put: boolean];

/**
 * The paragraphs' styles once the text in each of `gone` (in order, not overlapping) is taken
 * away, as cutting each from the end back does (text/paragraphs.ts editParas): paragraphs that a
 * cut joins take the style of the first, which also takes the index entries and marked citations
 * of the last; one left whole after paragraphs cut whole keeps its own, with the marks of those that
 * were empty or put in (text typed before a marked paragraph, and Enter, leave its marks on the text typed),
 * but not those a paragraph that stays has too (a marked paragraph cut and pasted, then rejected).
 */
function joinCutParas(paras: ParaStyle[], text: string, gone: Cut[], heads: ReturnType<typeof paraHeads>, all?: Decided): ParaStyle[] {
  // (text accepted where it was put in, after its cut was rejected: it is at both places, its bookmark at one)
  if (!gone.length) return all ? namesOnce(paras, text, all) : paras;
  // (runs side by side, a line and its line break in another look, are one cut)
  gone = gone.reduce<Cut[]>((out, [a, b, put]) => {
    const last = out[out.length - 1];
    if (last && last[1] === a) { last[1] = b; last[2] &&= put; } else out.push([a, b, put]);
    return out;
  }, []);
  // each cut's first and last paragraph, in one walk over the line breaks
  const ends: [number, number][] = [];
  let para = 0, nl = text.indexOf('\n');
  const paraOf = (x: number) => { while (nl >= 0 && nl < x) { para++; nl = text.indexOf('\n', nl + 1); } return para; };
  for (const [a, b] of gone) { const pa = paraOf(a); ends.push([pa, paraOf(b)]); }
  const ps: (ParaStyle | null)[] = [...paras];
  // the paragraphs with marks that no cut takes away
  let staying: HeldMarks | null = null;
  const stay = (): HeldMarks => {
    if (staying) return staying;
    const out = new Set<number>();
    gone.forEach(([a], i) => { const [x, y] = ends[i], from = a === 0 || text[a - 1] === '\n' ? x : x + 1; for (let q = from; q < y; q++) out.add(q); });
    return (staying = marksOf(paras.filter((_p, q) => !out.has(q))));
  };
  // the marks of the paragraphs after the cut being made, which are as they will be (the start of a paragraph cut and pasted further on has left its marks to that copy)
  const later = marksOf([]);
  let from = ps.length - 1;
  for (let i = ends.length - 1; i >= 0; i--) {
    const [a, b] = ends[i];
    if (b <= a) continue;
    // (one still marked deleted, below text pasted above it, may go: its marks count nowhere yet)
    for (; from > b; from--) if (all || heads[from] !== 'del') marksOf([ps[from]], later);
    // (what came with a copy put in with Track Changes goes with it)
    const [x, y, put] = gone[i];
    // (but not from a copy it is in the middle of, which is still there)
    const within = !all && heads[a] === 'ins' && x > 0 && text[x - 1] !== '\n';
    const bare = (p: ParaStyle | null): ParaStyle | null => (put && p && !within ? withoutCopied(p) : p);
    // (one whose start is still marked deleted keeps them, for when that is rejected)
    const waits = !all && heads[b] === 'del' && text[y - 1] === '\n';
    const base = bare(ps[a])!, after = ps[b] && (waits ? ps[b] : withoutMarks(ps[b], later));
    // (a paragraph after it, whose own start stays, keeps its entries)
    const last = text[y - 1] === '\n' ? after : bare(after);
    const whole = last && (x === 0 || text[x - 1] === '\n') && text[y - 1] === '\n';
    const marked = whole && (put || b - a === y - x) ? ps.slice(a, b).map(bare).flatMap((p) => (p && (p.marks || p.xe || p.ta) ? [withoutMarks(p, stay())] : [])) : [];
    // (the marks of paragraphs of a cut cell are of a cut one still when a step of the cut joins them)
    const lists = ps.slice(a, b + 1).flatMap((p) => [p?.marks, p?.xe, p?.ta].filter((l) => !!l));
    const one = whole ? withMarksOf(paraAfterDeleted(base, last), ...marked) : withMarksOf(base, last);
    ps[a] = lists.length && lists.every((l) => cutLists.has(l!)) ? noteCut([one])[0] : one;
    for (let q = a + 1; q <= b; q++) ps[q] = null;
  }
  if (all) {
    marksOnOne(ps, paras, all);
    // (with everything rejected no copy is left)
    return ps.flatMap((p) => (p ? [all.accept ? p : withoutCopied(p)] : []));
  }
  // text put in after other text gave that paragraph its first one's marks (editParas), and what is left of the paragraphs
  // a cut goes partway into has the marks of both: they stay there only when they are nowhere else, as they are where a
  // tracked cut that is rejected too left them, or where the text cut was pasted
  const hosts = gone.flatMap(([at, to, put], i) => (ends[i][1] > ends[i][0] && ps[ends[i][0]] && (put && at > 0 && text[at - 1] !== '\n' || text[to - 1] !== '\n') ? [ends[i][0]] : []));
  if (hosts.length) {
    const has = new Map<string | object, number>();
    for (const p of ps) for (const x of marksIn(p)) has.set(x, (has.get(x) ?? 0) + 1);
    for (const h of new Set(hosts)) {
      const twice = marksIn(ps[h]).filter((x) => has.get(x)! > 1);
      if (!twice.length) continue;
      for (const x of twice) has.set(x, has.get(x)! - 1);
      ps[h] = withoutMarks(ps[h]!, heldOf(twice));
    }
  }
  return ps.filter((p): p is ParaStyle => p !== null);
}

const marksIn = (p: ParaStyle | null | undefined): (string | object)[] => [...(p?.marks ?? []).map((m) => m.toLowerCase()), ...(p?.xe ?? []), ...(p?.ta ?? [])];
const heldOf = (marks: (string | object)[]): HeldMarks => ({ names: new Set(marks.filter((x): x is string => typeof x === 'string')), entries: new Set(marks.filter((x): x is object => typeof x === 'object')) });

/**
 * With every change decided, leaves each mark on one paragraph only. `ps`: the paragraphs left, each in the place of the
 * first of those it is made of (`was`), the others null. Text moved with Track Changes has its marks where it was cut and
 * where it was pasted: accepted, they stay on the paragraph whose start was put in, and rejected, on the one whose start was deleted
 * (of two such, on the one with text put in, or on the one without).
 */
function marksOnOne(ps: (ParaStyle | null)[], was: ParaStyle[], { heads, own, put, accept }: Decided, only: (x: string | object) => boolean = () => true): void {
  const on = new Map<string | object, number[]>();
  ps.forEach((p, i) => { for (const x of marksIn(p)) { const at = on.get(x); if (!at) on.set(x, [i]); else if (at[at.length - 1] !== i) at.push(i); } });
  const drop = new Map<number, (string | object)[]>(), sets = new Map<number, Set<string | object>>();
  /** Whether a paragraph had a mark before the decision (its marks looked at once, not for each of them). */
  const had = (q: number, x: string | object): boolean => { let s = sets.get(q); if (!s) sets.set(q, (s = new Set(marksIn(was[q])))); return s.has(x); };
  for (const [x, at] of on) {
    if (at.length < 2 || !only(x)) continue;
    const rank = (i: number): number => {
      let best = 0;
      for (let q = i; q < was.length && (q === i || !ps[q]); q++) if (had(q, x)) best = Math.max(best, (accept ? { ins: 4, del: 0, no: 2 }[heads[q] ?? 'no'] : { ins: 0, del: 4, no: 2 }[own[q] ?? 'no']) + (put.has(q) === accept ? 1 : 0));
      return best;
    };
    const ranks = at.map(rank), stays = at[ranks.indexOf(ranks.reduce((a, b) => Math.max(a, b)))];
    for (const i of at) if (i !== stays) { const list = drop.get(i); if (list) list.push(x); else drop.set(i, [x]); }
  }
  for (const [i, marks] of drop) ps[i] = withoutMarks(ps[i]!, heldOf(marks));
}

/** The paragraphs with every change decided and no text taken away, each bookmark on one of them (index entries and citations stay with each copy of their text). */
function namesOnce(paras: ParaStyle[], text: string, all: Decided): ParaStyle[] {
  const names = paras.flatMap((p) => p?.marks ?? []);
  if (new Set(names.map((m) => m.toLowerCase())).size === names.length) return paras;
  // (a name a file has twice, on other words with no change, is left)
  const words = text.split('\n'), first = new Map<string, string>(), moved = new Set<string | object>();
  paras.forEach((p, i) => { for (const name of p?.marks ?? []) { const m = name.toLowerCase(); if (all.heads[i] || all.own[i] || first.get(m) === words[i]) moved.add(m); if (!first.has(m)) first.set(m, words[i]); } });
  const ps: (ParaStyle | null)[] = [...paras];
  marksOnOne(ps, paras, all, (x) => typeof x === 'string' && moved.has(x));
  return ps as ParaStyle[];
}

/** Text inside a document's objects: text boxes and table cells. */
type InnerText = { runs: TextRun[]; paras?: ParaStyle[] };
type WithObjects = Revisable & { objects: Record<number, { kind: string; runs?: TextRun[]; paras?: ParaStyle[]; table?: { rows: InnerText[][] } }>; hf?: HfWithBodies };
/** A header and footer set: the bodies (formatted headers and footers) are text that is tracked like the rest. */
type HfWithBodies = { bodies?: Partial<Record<string, InnerText>> };

/** The formatted headers' and footers' text: the document's own and each section's (as layout shows them, with their marks). */
function hfTexts(t: WithObjects): InnerText[] {
  const out: InnerText[] = [];
  const add = (hf: HfWithBodies | undefined) => { for (const b of Object.values(hf?.bodies ?? {})) if (b) out.push(b); };
  add(t.hf);
  for (const p of t.paras ?? []) add(p?.section?.hf as HfWithBodies | undefined);
  return out;
}

/** Every piece of text in a document's objects: each text box's, footnote's and endnote's, and table cell's. */
function innerTexts(t: WithObjects): InnerText[] {
  const out: InnerText[] = [];
  for (const o of Object.values(t.objects)) {
    // (footnotes and endnotes are tracked like the text: editNote)
    if ((o.kind === 'textbox' || o.kind === 'note') && o.runs) out.push(o as InnerText);
    else if (o.kind === 'table' && o.table) for (const row of o.table.rows) pushAll(out, row);
  }
  return out;
}

/** How many changes the document has, with those in text boxes, notes, table cells, headers and footers. */
export function countChanges(t: WithObjects): number {
  return changesIn(t.runs).length + [...innerTexts(t), ...hfTexts(t)].reduce((n, x) => n + changesIn(x.runs).length, 0);
}

/** Accept (or reject) every change in the document, in text boxes, notes, table cells, headers and footers too. */
export function decideEverywhere<T extends WithObjects>(t: T, accept: boolean): T {
  return movedApart(t, everywhere(t, (x) => decide(x, accept)), accept);
}

/** Every text of a document: its own, those in its objects and its headers and footers. */
export const allTexts = (t: WithObjects): InnerText[] => [t as InnerText, ...innerTexts(t), ...hfTexts(t)];

/**
 * `out` (`t` with every change decided) with the marks of text moved from one of its texts to another (from a paragraph into a table
 * cell) in one place, as each text was decided on its own: accepted, where it was put in, and rejected, where it was cut.
 */
function movedApart<T extends WithObjects>(t: T, out: T, accept: boolean): T {
  const texts = allTexts(t);
  if (texts.filter((x) => x.paras?.some((p) => p?.marks || p?.xe || p?.ta)).length < 2) return out;
  // each mark's texts: 1 where it is on words put in, 2 where it is on words deleted, 3 where it is on both or neither
  const on = new Map<string | object, Map<number, number>>();
  // (and those on a paragraph some of whose words are neither: it stays, whatever was cut from it)
  const kept = new Map<string | object, Set<number>>();
  texts.forEach(({ runs, paras }, k) => {
    if (!paras?.some((p) => p?.marks || p?.xe || p?.ta)) return;
    const lines = changedLines(runs);
    paras.forEach((p, i) => {
      const { ins, del, stays: left } = lines[i] ?? { ins: '', del: '', stays: '' }, kind = !!ins === !!del ? 3 : ins ? 1 : 2;
      for (const x of marksIn(p)) { let at = on.get(x); if (!at) on.set(x, (at = new Map())); at.set(k, (at.get(k) ?? 0) | kind); if (left.trim()) { let there = kept.get(x); if (!there) kept.set(x, (there = new Set())); there.add(k); } }
    });
  });
  const stays = accept ? 1 : 2, goes = accept ? 2 : 1;
  const after = allTexts(out).map((x) => marksOf(x.paras ?? []));
  const has = (k: number, x: string | object) => (typeof x === 'string' ? after[k]?.names.has(x) : after[k]?.entries.has(x));
  const drop = new Map<InnerText, (string | object)[]>(), now = allTexts(out);
  const headers = hfTexts(t).length, known = now.length === texts.length ? texts.length : texts.length - headers;
  for (const [x, at] of on) {
    // (a section break decided away takes its headers along, and those after it have another place then)
    if ([...at.keys()].some((k) => k >= known)) continue;
    // (text pasted in a header or footer is not marked as put in: it stays there when its cut is rejected, without the bookmark, and has it when the cut is accepted)
    const inHf = (k: number) => k >= texts.length - headers;
    const marked = [...at].some(([k, kind]) => kind === stays && has(k, x));
    if (at.size < 2 || (!marked && !(accept && typeof x === 'string' && [...at].some(([k, kind]) => kind === 3 && inHf(k) && has(k, x))))) continue;
    for (const [k, kind] of at) if ((marked || !kept.get(x)?.has(k)) && ((kind === goes || (!accept && kind === 3 && typeof x === 'string' && inHf(k))) && has(k, x))) mapPush(drop, now[k], x);
  }
  if (!drop.size) return out;
  const bared = <X extends InnerText>(x: X): X => { const marks = drop.get(x), held = marks && heldOf(marks); return held ? { ...x, paras: x.paras!.map((p) => withoutMarks(p, held)) } : x; };
  const own = drop.get(out as InnerText), held = own && heldOf(own), next = innerMapped(out, bared);
  return held ? { ...next, paras: next.paras!.map((p) => withoutMarks(p, held)) } : next;
}

/** At most this many changes are decided one by one: each takes a walk over the text. */
const MOST_BY_ONE = 200;
/** Whether two paragraphs have the same bookmark, index entry or marked citation. */
function isMarkedTwice(paras: readonly ParaStyle[] | undefined): boolean {
  const had = new Set<string | object>();
  return !!paras?.some((p) => { const l = new Set(marksIn(p)); if ([...l].some((x) => had.has(x))) return true; for (const x of l) had.add(x); return false; });
}

/**
 * Accept the changes a file can't mark, everywhere (as decideEverywhere), and keep the rest as they
 * are: every formatting change, and each inserted or deleted character that `kept(run, character, its
 * place, its text)` says can't be written (an object in RTF, or a paragraph mark beside a table).
 * `accepted` says whether any was.
 */
export function acceptUnkept<T extends WithObjects>(t: T, kept: (r: TextRun, ch: string, at: number, x: Revisable) => boolean): { t: T; accepted: boolean } {
  let accepted = false;
  const out = everywhere(t, (x) => {
    let y = x;
    if (y.runs.some((r) => r.fmt)) { y = { ...y, runs: decideFormatting(y.runs, true) }; accepted = true; }
    // the places that can't be written, as ranges
    const ranges: [number, number][] = [];
    let at = 0;
    for (const r of y.runs) {
      if (r.rev) {
        for (let k = 0; k < r.text.length; k++) {
          if (kept(r, r.text[k], at + k, y)) continue;
          const last = ranges[ranges.length - 1];
          if (last && last[1] === at + k) last[1]++;
          else ranges.push([at + k, at + k + 1]);
        }
      }
      at += r.text.length;
    }
    // (a bookmark or entry on two paragraphs, as after a tracked move, stays where deciding one by one leaves it: from the end back, so those before stay where they are)
    if (ranges.length <= MOST_BY_ONE && isMarkedTwice(y.paras)) for (let i = ranges.length - 1; i >= 0; i--) y = decide(y, true, ranges[i][0], ranges[i][1]);
    else y = decideAt(y, true, ranges);
    if (ranges.length) accepted = true;
    return y;
  });
  return { t: out, accepted };
}

/**
 * For each paragraph once the deleted text (each deleted character that `kept` doesn't say stays) is taken away, which one it was
 * before: the one its first character left was in, so what is known by the old paragraphs (the page each starts on) can still be
 * found. Undefined when no paragraph goes.
 */
export function parasAfterCuts(runs: readonly TextRun[], kept: (r: TextRun, ch: string, at: number) => boolean = () => false): number[] | undefined {
  const from: number[] = [];
  let p = 0, start = -1, cut = false, at = 0;
  for (const r of runs) {
    const del = !!r.rev && parseRev(r.rev)?.kind === 'del';
    for (const ch of r.text) {
      const goes = del && !kept(r, ch, at);
      at += ch.length;
      if (!goes && start < 0) start = p;
      if (ch !== '\n') continue;
      if (goes) cut = true;
      else { from.push(start); start = -1; }
      p++;
    }
  }
  from.push(start < 0 ? p : start);
  return cut ? from : undefined;
}

/** The document with `f` made of each of its texts that has changes (its text boxes', notes', table cells', headers' and footers'), and of its own text. */
function everywhere<T extends WithObjects>(t: T, f: (x: Revisable) => Revisable): T {
  return f(innerMapped(t, (x) => {
    if (!changesIn(x.runs).length) return x;
    const d = f({ runs: x.runs, paras: x.paras ?? [] });
    return { ...x, runs: d.runs, ...(x.paras ? { paras: d.paras } : {}) };
  })) as T;
}

/** The document with `inner` made of each of its texts but its own: its text boxes', notes', table cells' (`cell`), headers' and footers'. */
export function innerMapped<T extends WithObjects>(t: T, inner: <X extends InnerText>(x: X, cell?: boolean) => X): T {
  const objects: WithObjects['objects'] = {};
  for (const [k, o] of Object.entries(t.objects)) {
    if ((o.kind === 'textbox' || o.kind === 'note') && o.runs) objects[+k] = inner(o as typeof o & InnerText);
    else if (o.kind === 'table' && o.table) objects[+k] = { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map((c) => inner(c, true))) } };
    else objects[+k] = o;
  }
  // headers and footers: the document's own and each section's
  const hfOf = <H extends HfWithBodies | undefined>(hf: H): H => {
    if (!hf?.bodies) return hf;
    let changed = false;
    const bodies: Partial<Record<string, InnerText>> = {};
    for (const [k, b] of Object.entries(hf.bodies)) {
      const nb = b ? inner(b) : b;
      if (nb !== b) changed = true;
      bodies[k] = nb;
    }
    return changed ? { ...hf, bodies } : hf;
  };
  const hf = hfOf(t.hf);
  const paras = t.paras?.some((p) => (p?.section?.hf as HfWithBodies | undefined)?.bodies)
    ? t.paras.map((p) => {
      const sec = p?.section;
      const h = sec?.hf as HfWithBodies | undefined;
      const nh = hfOf(h);
      return nh === h || !sec ? p : { ...p, section: { ...sec, hf: nh as typeof sec.hf } };
    })
    : t.paras;
  return { ...t, objects, ...(t.hf ? { hf } : {}), paras };
}

/** Does the document have tracked changes anywhere: its text, text boxes, notes, tables, headers or footers? */
export function hasChangesAnywhere<T extends WithObjects>(t: T): boolean {
  // (asked at each layout: it stops at the first one, and makes nothing)
  if (hasChanges(t.runs) && changesIn(t.runs).length) return true;
  for (const texts of [innerTexts, hfTexts]) for (const x of texts(t)) if (hasChanges(x.runs) && changesIn(x.runs).length) return true;
  return false;
}

/** The text with every change accepted (as it will read). */
export const accepted = <T extends Revisable>(t: T): T => decide(t, true);

/** Does the text have tracked changes? */
export const hasChanges = (runs: TextRun[]): boolean => runs.some((r) => r.rev || r.fmt);

/** Colours for each person's changes (Word's order: the first person red, then blue, green…). */
export const REVIEW_COLOURS = ['#c00000', '#1f5fbf', '#2e7d32', '#8e24aa', '#ef6c00', '#00838f', '#ad1457', '#5d4037'];

/** Each author's colour, in the order they first appear in the text. */
export function authorColours(runs: TextRun[], out = new Map<string, string>()): Map<string, string> {
  for (const r of runs) {
    for (const who of [parseRev(r.rev)?.author, parseFmt(r.fmt)?.author]) {
      if (who !== undefined && !out.has(who)) out.set(who, REVIEW_COLOURS[out.size % REVIEW_COLOURS.length]);
    }
  }
  return out;
}

/** Each author's colour in a whole document: those in its text first, then those only in its text boxes, notes, table cells, headers and footers, so a person has one colour everywhere. */
export function documentColours(t: WithObjects): Map<string, string> {
  const out = authorColours(t.runs);
  for (const x of [...innerTexts(t), ...hfTexts(t)]) if (hasChanges(x.runs)) authorColours(x.runs, out);
  return out;
}

/** The runs as shown with changes marked: inserted text underlined, deleted text struck through, each in its author's colour. */
export function markedRuns(runs: TextRun[], colours = authorColours(runs)): TextRun[] {
  return runs.map((r) => {
    const v = parseRev(r.rev);
    if (!v) {
      // a formatting change: the text in its author's colour
      const f = parseFmt(r.fmt);
      return f && r.obj === undefined ? { ...r, color: colours.get(f.author) ?? REVIEW_COLOURS[0] } : r;
    }
    const color = colours.get(v.author) ?? REVIEW_COLOURS[0];
    // a figure keeps its own look; its line still shows the change
    if (r.obj !== undefined) return r;
    return v.kind === 'ins' ? { ...r, color, underline: true } : { ...r, color, strike: true };
  });
}

// ------------------------------------------------------------------ formatting changes

/** A formatting change: who made it, when, and how the text looked before (its run style). */
export interface FormatChange { author: string; date: string; old: rt.RunStyle }

/** The style keys a formatting change records (the look, not the text's marks: changes, comments, links, figures, controls). */
const lookOf = (s: rt.RunStyle): rt.RunStyle => {
  const { rev: _r, fmt: _f, cmt: _c, link: _l, obj: _o, hide: _h, cc: _cc, field: _fi, cite: _ci, ...rest } = s;
  return rt.cleanStyle(rest);
};

/**
 * A run's old look from a formatting change, keeping its marks (changes, comments, links, figures,
 * controls, fields, citations). Language and proofing are part of the look the change recorded, so
 * they go back to what they were, and away when the text had none.
 */
const revertFmt = (r: TextRun, old: rt.RunStyle): TextRun => {
  const marks: rt.RunStyle = { rev: r.rev, cmt: r.cmt, link: r.link, obj: r.obj, cc: r.cc, field: r.field, cite: r.cite };
  return { ...rt.cleanStyle({ ...lookOf(old), ...marks }), text: r.text } as TextRun;
};

export function fmtText(f: FormatChange): string {
  return `${f.author.replace(/\|/g, '/')}|${f.date.replace(/\|/g, '/')}|${JSON.stringify(lookOf(f.old))}`;
}

export function parseFmt(s: string | undefined): FormatChange | null {
  if (!s) return null;
  const a = s.indexOf('|'), b = s.indexOf('|', a + 1);
  if (a < 0 || b < 0) return null;
  let old: rt.RunStyle = {};
  try { old = JSON.parse(s.slice(b + 1)) as rt.RunStyle; } catch { /* an unreadable mark: no look before */ }
  return { author: s.slice(0, a), date: s.slice(a + 1, b), old };
}

/**
 * Formatting changed while changes are tracked: the text between `start` and `end` of `after`
 * whose look differs from `before` is marked with who changed it and how it looked (the look
 * before the first change, when it was changed again; no mark when it is back as it was). Text
 * inserted while tracking needs no mark (rejecting takes it away anyway).
 */
export function trackFormatting(before: TextRun[], after: TextRun[], start: number, end: number, who: { author: string; date: string }): TextRun[] {
  return trackFormattingIn(before, after, [[start, end]], who);
}

/** The same for several places (sorted and apart, as Find gives them), in one pass over the text, not one for each. */
export function trackFormattingIn(before: TextRun[], after: TextRun[], places: readonly (readonly [number, number])[], who: { author: string; date: string }): TextRun[] {
  const cuts = new Set<number>([0]);
  for (const [s, e] of places) { cuts.add(s); cuts.add(e); }
  let at = 0;
  for (const r of before) { at += r.text.length; cuts.add(at); }
  at = 0;
  for (const r of after) { at += r.text.length; cuts.add(at); }
  const n = at;
  const marks = [...cuts].filter((x) => x >= 0 && x <= n).sort((x, y) => x - y);
  const out: TextRun[] = [];
  // each stretch between two cuts lies in one run of each, and in one place or none: walk them all once
  let bi = 0, bAt = 0, ai = 0, aAt = 0, pi = 0;
  for (let i = 0; i + 1 < marks.length; i++) {
    const a = marks[i], b = marks[i + 1];
    while (bi < before.length && bAt + before[bi].text.length <= a) bAt += before[bi++].text.length;
    while (ai < after.length && aAt + after[ai].text.length <= a) aAt += after[ai++].text.length;
    while (pi < places.length && places[pi][1] <= a) pi++;
    const inside = pi < places.length && places[pi][0] <= a && b <= places[pi][1];
    const was = bi < before.length ? before[bi] : undefined;
    const here = ai < after.length ? [{ ...after[ai], text: after[ai].text.slice(a - aAt, b - aAt) }] : [];
    for (const r of here) {
      if (!inside || !was || r.obj !== undefined || parseRev(r.rev)?.kind === 'ins') { out.push(r); continue; }
      const { fmt: _f, ...rest } = r;
      const look = lookOf(rt.styleOf(r)), before = lookOf(rt.styleOf(was));
      // (nothing changed here: a change tracked on it before stays its author's)
      if (rt.sameStyle(before, look)) { out.push(was.fmt ? { ...rest, fmt: was.fmt } : rest); continue; }
      const first = parseFmt(was.fmt)?.old ?? before;
      const same = rt.sameStyle(first, look);
      out.push(same ? rest : { ...rest, fmt: fmtText({ ...who, old: first }) });
    }
  }
  return rt.normalizeRuns(out);
}

/** Where characters sit: at most one of these applies. */
const POSITION = ['sub', 'sup', 'formula'] as const;

/**
 * A run of one copy of a text with the tracked formatting change a reviewer made to the same run of
 * another copy (Combine): what they changed, on the look it has here, which is what rejecting puts
 * back. A run holds one formatting change: when it has one already, theirs joins it (rejecting puts
 * back the look before both). The run as it is when theirs changes nothing here.
 */
export function withFormatChange(run: TextRun, theirs: TextRun): TextRun {
  const f = parseFmt(theirs.fmt), own = parseFmt(run.fmt);
  if (!f || parseRev(run.rev)?.kind === 'ins') return run;
  const here = lookOf(rt.styleOf(run)) as Record<string, unknown>;
  const now = lookOf(rt.styleOf(theirs)) as Record<string, unknown>, was = lookOf(f.old) as Record<string, unknown>;
  const look = { ...here };
  for (const k of new Set([...Object.keys(now), ...Object.keys(was)])) if (now[k] !== was[k]) look[k] = now[k];
  // (lowered, raised or a formula: only one of them applies, so the one they set takes the place of ours)
  if (POSITION.some((k) => now[k] && now[k] !== was[k])) for (const k of POSITION) look[k] = now[k];
  if (rt.sameStyle(rt.cleanStyle(look), rt.cleanStyle(here))) return run;
  const out = revertFmt(run, look);
  // (theirs undoes ours: as it was before both, so nothing is left to decide)
  if (own && rt.sameStyle(lookOf(own.old), lookOf(rt.styleOf(out)))) return out;
  return { ...out, fmt: own ? run.fmt : fmtText({ ...f, old: here }) };
}

/** Accept (keep the new look) or reject (put back the old look) the formatting changes between two places. */
export function decideFormatting(runs: TextRun[], accept: boolean, start = 0, end = Infinity): TextRun[] {
  if (!runs.some((r) => r.fmt)) return runs;
  const n = rt.plainText(runs).length;
  const a = Math.max(0, start), b = Math.min(n, end);
  const mid = rt.sliceRuns(runs, a, b).map((r) => {
    const f = parseFmt(r.fmt);
    if (!f) return r;
    const { fmt: _f, ...rest } = r;
    if (accept) return rest;
    // the marks stay (changes, comments, links, controls, language); the look goes back
    return revertFmt(r, f.old);
  });
  return rt.normalizeRuns([...rt.sliceRuns(runs, 0, a), ...mid, ...rt.sliceRuns(runs, b, n)]);
}

// ------------------------------------------------------------------ markup views

/**
 * How tracked changes show (Review > Display for Review, as in Word): All Markup marks every
 * change in its author's colour; Simple Markup shows the text as it will read with a bar in the
 * margin by each changed line; No Markup shows it as it will read; Original shows it as it was.
 * Reviewers can be hidden: their changes show as in Simple Markup.
 */
export type MarkupView = 'all' | 'simple' | 'none' | 'original';

export interface ReviewView {
  mode: MarkupView;
  /** Reviewers whose changes aren't marked. */
  hidden?: string[];
  /** Show insertions and deletions, and formatting changes (Show Markup). */
  insDel?: boolean;
  formatting?: boolean;
}

export const ALL_MARKUP: ReviewView = { mode: 'all' };

/** Whether a view leaves a run out: text deleted (or, in Original, inserted) that is not shown marked. */
export function goneInView(r: TextRun, view: ReviewView): boolean {
  const v = parseRev(r.rev);
  if (!v) return false;
  const marked = view.mode === 'all' && view.insDel !== false && !view.hidden?.includes(v.author);
  return !marked && (view.mode === 'original' ? v.kind === 'ins' || !!v.over : v.kind === 'del');
}

/** The runs as a markup view shows them: changes marked, hidden (laid out with no width) or plain. */
export function showChanges(runs: TextRun[], view: ReviewView = ALL_MARKUP, colours = authorColours(runs)): TextRun[] {
  if (view.mode === 'all' && !view.hidden?.length && view.insDel !== false && view.formatting !== false) return markedRuns(runs, colours);
  return runs.map((r) => {
    const v = parseRev(r.rev);
    const f = parseFmt(r.fmt);
    if (!v && !f) return r;
    let out: TextRun = r;
    if (view.mode === 'original' && f) out = revertFmt(r, f.old);
    if (v) {
      const marked = view.mode === 'all' && view.insDel !== false && !view.hidden?.includes(v.author);
      // the text as it will read (deleted text hidden), or as it was (inserted text hidden)
      const gone = view.mode === 'original' ? v.kind === 'ins' || !!v.over : v.kind === 'del';
      if (marked) out = markedRuns([out], colours)[0];
      else if (gone) out = { ...out, hide: true };
    }
    if (f && view.mode === 'all' && view.formatting !== false && !view.hidden?.includes(f.author) && !out.hide) out = { ...out, color: colours.get(f.author) ?? REVIEW_COLOURS[0] };
    return out;
  });
}

/** Every reviewer with changes in the document (its table cells, text boxes, notes, headers and footers too), those in its text first. */
export const reviewers = (t: WithObjects): string[] => [...documentColours(t).keys()];

/**
 * The text as a markup view shows it (for copying it to other programs): what the view hides
 * taken out, and the paragraphs a hidden paragraph mark joins taking the first one's style, as
 * cutting that text would; in Original, with the look each word had before its formatting was changed.
 */
export function shownOnly<T extends Revisable>(t: T, view: ReviewView): T {
  if (view.mode === 'original' && t.runs.some((r) => r.fmt)) t = { ...t, runs: rt.normalizeRuns(t.runs.map((r) => { const f = parseFmt(r.fmt); return f ? revertFmt(r, f.old) : r; })) };
  return cutGone(t, (r) => goneInView(r, view));
}

/** The same with every text in it (text boxes, notes, table cells, headers and footers), without what the view leaves out (`gone`). */
export const withoutGone = <T extends WithObjects>(t: T, gone: (r: TextRun) => boolean): T => everywhere(t, (x) => cutGone(x, gone));

function cutGone<T extends Revisable>(t: T, left: (r: TextRun) => boolean): T {
  if (!t.runs.some((r) => r.rev)) return t;
  const text = rt.plainText(t.runs);
  const out: TextRun[] = [];
  const gone: Cut[] = [];
  let at = 0;
  for (const r of t.runs) {
    const len = r.text.length;
    if (r.rev && left(r)) gone.push([at, at + len, parseRev(r.rev)?.kind === 'ins']);
    else out.push(r);
    at += len;
  }
  if (!gone.length) return t;
  return { ...t, runs: rt.normalizeRuns(out), paras: joinCutParas(fitParas(t.paras, paraCount(text)), text, gone, paraHeads(t.runs)) };
}

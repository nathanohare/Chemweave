// Comments, as in Word (Review > New Comment): a note on a stretch of the text, with who wrote it
// and when, replies under it, and a Resolved mark. The text a comment is on keeps the comment's
// id on its runs ("cmt", ids joined by commas, as overlapping comments share text), so the
// comment stays on its words however the text around them changes; the comments themselves are
// kept with the document by id. A comment whose words have all been deleted is not shown, and is
// left out of saved files, but comes back with Undo.
//
// Slides use the same notes (CommentNote, a thread with replies), pinned to a point on the slide.

import type { TextRun } from '../model';
import * as rt from '../richtext';
import type { DocObject } from './document';
import { UNSEEN, charactersOf } from '../text/graphemes';

/** One note: who wrote it, when (an ISO date and time) and what it says (plain text, lines split by \n). */
export interface CommentNote {
  author: string;
  date: string;
  text: string;
  /**
   * From a Word file: the note's paragraphs as Word wrote them (with their formatting), written
   * back while `text` is still what they said (`text` here), with the addresses of the links in
   * them (`links`, which the paragraphs' w:hyperlink r:id="link:0"... stand for); its lasting id
   * (w16cid:durableId); and the initials Word shows on it (w:initials). `texts`: each paragraph's
   * own text, so that when the note is changed here the paragraphs still as they were are written
   * as Word wrote them, and only the changed ones afresh; `runs`: its words' looks as Word had
   * them, so that a look changed here counts as a change.
   */
  word?: { paras?: string[]; text?: string; texts?: string[]; runs?: NoteRun[]; links?: string[]; id?: string; initials?: string };
  /**
   * Its words' looks (bold, italic, underline, strikethrough, sub- and superscript), as pieces of
   * its text, while they say what `text` says: set on its card here, or read from a Word comment
   * or a PowerPoint 365 one.
   */
  runs?: NoteRun[];
  /**
   * From a PowerPoint file whose list of comment authors names two people the same: the id the
   * file gave this note's author, so that they are written back as two people, not merged into one.
   */
  pptAuthor?: string;
}

/** A piece of a note's text with its look. */
export interface NoteRun { text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sub?: boolean; sup?: boolean }

const NOTE_LOOKS = ['bold', 'italic', 'underline', 'strike', 'sub', 'sup'] as const;

/** A note's pieces with their looks, or null when it has none (or they no longer say what its text says). */
export function noteRuns(n: Pick<CommentNote, 'text' | 'runs'>): NoteRun[] | null {
  return n.runs?.length && n.runs.map((r) => r.text).join('') === n.text ? n.runs : null;
}

/** Pieces with only the looks a note keeps, those next to each other with the same look joined, and null when none has a look. */
export function cleanNoteRuns(runs: NoteRun[]): NoteRun[] | null {
  const out: NoteRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const c: NoteRun = { text: r.text };
    for (const k of NOTE_LOOKS) if (r[k]) c[k] = true;
    if (c.sub && c.sup) delete c.sup;
    const last = out[out.length - 1];
    if (last && NOTE_LOOKS.every((k) => !!last[k] === !!c[k])) last.text += c.text;
    else out.push(c);
  }
  return out.some((r) => NOTE_LOOKS.some((k) => r[k])) ? out : null;
}

/**
 * A note with new text and its words' looks, as set on its card: the note itself when neither
 * changed (so that nothing is made an undo step). Looks taken off are kept as an empty list (its
 * looks are known: none), and a note that had none and was given none is left without.
 */
export function withNoteRuns<T extends CommentNote>(n: T, text: string, runs?: NoteRun[] | null): T {
  const got = runs ? cleanNoteRuns(runs) : null;
  const r = got && got.map((x) => x.text).join('') === text ? got : null;
  if (n.text === text && JSON.stringify(noteRuns(n)) === JSON.stringify(r)) return n;
  const { runs: had, ...rest } = n;
  return { ...rest, text, ...(r ? { runs: r } : had !== undefined ? { runs: [] } : {}) } as T;
}

/** The pieces of a note's text from `from` to `to` (a line of it). */
export function sliceNoteRuns(runs: NoteRun[], from: number, to: number): NoteRun[] {
  const out: NoteRun[] = [];
  let at = 0;
  for (const r of runs) {
    const a = Math.max(from, at), b = Math.min(to, at + r.text.length);
    if (b > a) out.push({ ...r, text: r.text.slice(a - at, b - at) });
    at += r.text.length;
  }
  return out;
}

/** A comment: its first note, the replies under it, and whether it has been resolved. */
export interface CommentThread extends CommentNote {
  replies?: CommentNote[];
  done?: boolean;
  /**
   * A comment Word had on a point, with no text in its range: it marks one character here, and the
   * point is just before (`before`) or after (`after`) it. Saved back to Word as a point there while
   * the comment still marks one character; otherwise saved as an ordinary comment on its text.
   */
  point?: 'before' | 'after';
}

/** An object as a copy of it has it: with no comment's marks on the text in it (a comment stays with the words it is on, and a mark copied along would be another comment's, whose number is given out again). */
export function withoutCommentMarks(o: DocObject): DocObject {
  const bare = <X extends { runs: TextRun[] }>(x: X): X => (x.runs.some((r) => r.cmt) ? { ...x, runs: x.runs.map((r) => { if (!r.cmt) return r; const { cmt: _, ...rest } = r; return rest; }) } : x);
  if (o.kind === 'textbox' || o.kind === 'note') return bare(o);
  if (o.kind !== 'table' || !o.table.rows.some((row) => row.some((c) => c.runs.some((r) => r.cmt)))) return o;
  return { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map(bare)) } };
}

/** The ids of the comments on a run. */
export function cmtIds(s: string | undefined): number[] {
  if (!s) return [];
  return s.split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0);
}

/** Ids as kept on a run (sorted, so runs with the same comments join up), or undefined for none. */
export function cmtString(ids: Iterable<number>): string | undefined {
  const list = [...new Set(ids)].sort((a, b) => a - b);
  return list.length ? list.join(',') : undefined;
}

/** Where each comment is in the text: from its first marked character to the end of its last. */
export function commentRanges(runs: TextRun[]): Map<number, { start: number; end: number }> {
  const out = new Map<number, { start: number; end: number }>();
  let at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    for (const id of cmtIds(r.cmt)) {
      const got = out.get(id);
      if (got) got.end = end;
      else out.set(id, { start: at, end });
    }
    at = end;
  }
  return out;
}

/** Mark a stretch of text with a comment's id (on top of any comments already there). */
export function markComment(runs: TextRun[], start: number, end: number, id: number): TextRun[] {
  return mapRange(runs, start, end, (r) => ({ ...r, cmt: cmtString([...cmtIds(r.cmt), id]) }));
}

/**
 * Mark many ranges at once, the same as `markComment` for each in turn but in one pass over the
 * runs (a long SI with hundreds of comments took seconds one at a time).
 */
export function markComments(runs: TextRun[], marks: readonly { start: number; end: number; id: number }[]): TextRun[] {
  const live = marks.filter((m) => m.end > m.start);
  if (!live.length) return rt.normalizeRuns(runs);
  const total = runs.reduce((n, r) => n + r.text.length, 0);
  const starts = [...live].sort((a, b) => a.start - b.start);
  const cuts = [...new Set(live.flatMap((m) => [m.start, m.end]).filter((x) => x > 0 && x < total))].sort((a, b) => a - b);
  const out: TextRun[] = [];
  let active: { end: number; id: number }[] = [];
  let next = 0, cut = 0, at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    let from = at;
    while (from < end) {
      while (cut < cuts.length && cuts[cut] <= from) cut++;
      const to = cut < cuts.length && cuts[cut] < end ? cuts[cut] : end;
      while (next < starts.length && starts[next].start <= from) { active.push(starts[next]); next++; }
      active = active.filter((m) => m.end > from);
      const piece = from === at && to === end ? r : { ...r, text: r.text.slice(from - at, to - at) };
      const covered = active.length ? cmtString([...cmtIds(r.cmt), ...active.map((m) => m.id)]) : undefined;
      out.push(active.length ? { ...piece, cmt: covered } : piece);
      from = to;
    }
    at = end;
  }
  return rt.normalizeRuns(out);
}

/** Take a comment's id off the text wherever it is. */
export function unmarkComment(runs: TextRun[], id: number): TextRun[] {
  return rt.normalizeRuns(runs.map((r) => {
    if (!r.cmt) return r;
    const ids = cmtIds(r.cmt).filter((x) => x !== id);
    const { cmt: _, ...rest } = r;
    return ids.length ? { ...rest, cmt: cmtString(ids) } : rest;
  }));
}

/** Change the runs between two offsets, splitting the runs at the ends. */
function mapRange(runs: TextRun[], start: number, end: number, fn: (r: TextRun) => TextRun): TextRun[] {
  const before = rt.sliceRuns(runs, 0, start);
  const mid = rt.sliceRuns(runs, start, end).map(fn);
  const total = runs.reduce((n, r) => n + r.text.length, 0);
  const after = rt.sliceRuns(runs, end, total);
  return rt.normalizeRuns([...before, ...mid, ...after]);
}

/** The next free id for a comment. */
export function nextCommentId(comments: Record<number, CommentThread> | undefined): number {
  let n = 0;
  for (const k of Object.keys(comments ?? {})) n = Math.max(n, Number(k) + 1);
  return n;
}

/** Comments that are on some text, in the order of the text, with where they are. */
export function placedComments(runs: TextRun[], comments: Record<number, CommentThread> | undefined): { id: number; start: number; end: number; c: CommentThread }[] {
  if (!comments) return [];
  const out: { id: number; start: number; end: number; c: CommentThread }[] = [];
  for (const [id, r] of commentRanges(runs)) {
    const c = comments[id];
    if (c) out.push({ id, ...r, c });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.id - b.id);
}

/**
 * What a new comment goes on: the selection, or with nothing selected the word at the caret (as
 * Word does), else the character before it (or, at the start of a paragraph, after it), a whole one,
 * also one of several code points: an emoji, a math italic letter, a letter with its accent. Null when there is no text to put it on.
 */
export function commentSpan(text: string, start: number, end: number): [number, number] | null {
  if (end > start) return [start, end];
  // the characters of the caret's paragraph, each with where it starts; `at` is the first one after the caret
  const from = text.lastIndexOf('\n', start - 1) + 1, nl = text.indexOf('\n', start);
  const chars = charactersOf(text.slice(from, nl < 0 ? text.length : nl));
  const starts = [from];
  for (const ch of chars) starts.push(starts[starts.length - 1] + ch.length);
  const found = starts.findIndex((x) => x >= start), at = found < 0 ? chars.length : found;
  const isWord = (k: number): boolean => { for (let i = 0; i < 32 && k > 0 && UNSEEN.test(chars[k] ?? ''); i++) k--; return /^[\p{L}\p{N}_'’-]/u.test(chars[k] ?? ''); };
  let a = at, b = at;
  while (isWord(a - 1)) a--;
  while (isWord(b)) b++;
  if (b === a) { if (at > 0) a--; else if (chars.length) b++; else return null; }
  return [starts[a], starts[b]];
}

/** Initials for a name, as Word shows on a comment (Robin Ortiz → RO). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : parts.map((p) => p[0]).join('').slice(0, 3).toUpperCase();
}

/** "14 Oct, 21:05" for a date and time (today's show the time only). */
export function shortDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  const day = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `${day}, ${time}`;
}

/** A comment on a slide: pinned to a point (in points from the slide's top left), as PowerPoint's are. */
export interface PinnedComment extends CommentThread {
  id: number;
  x: number;
  y: number;
}

/** Places to a point in PowerPoint's comment positions (its old "master units"). */
export const COMMENT_UNITS = 8;

/** A pinned comment's coordinate as closely as a PowerPoint file keeps it (COMMENT_UNITS). */
export const commentPlace = (v: number): number => Math.round(v * COMMENT_UNITS) / COMMENT_UNITS;

/** A slide's comments, copied (for duplicates and the undo history). */
export function copyPinned(list: PinnedComment[] | undefined): PinnedComment[] {
  return (list ?? []).map((c) => ({ ...c, ...(c.replies ? { replies: c.replies.map((r) => ({ ...r })) } : {}) }));
}

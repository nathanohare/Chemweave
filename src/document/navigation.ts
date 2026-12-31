// The Navigation pane (View > Navigation Pane, as in Word): the document's headings, to jump to
// and to drag into another order (each heading taking the text and lower headings under it),
// and the places a search finds, each shown with the words round it.

import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { fitParas, lineGroups, paraCount, splitParagraphs } from '../text/paragraphs';
import { coveringCell } from '../table';
import { cellHolding, fieldTexts, objectOffsets, ownParagraph, type DocText } from './document';
import { fieldsShown } from './toc';
import { levelsOf, subtreeEnd } from './doc-views';
import { sectionsInPlace } from './sections';
import { isInkObject } from './ink-objects';
import { findIn, type FindOptions } from './find';
import { placesInText } from './goto';
import { parseRev } from './revisions';
import { pushAll } from '../io/min-max';

export interface NavHeading {
  /** The heading's paragraph. */
  para: number;
  /** 1 for Heading 1, and so on. */
  level: number;
  text: string;
  /** Its text without its fields, when it has some: what they show changes as numbers do. */
  words?: string;
}

function allParas(t: Pick<DocText, 'runs' | 'paras'>): ParaStyle[] {
  return fitParas(t.paras, paraCount(rt.plainText(t.runs)));
}

/** Every heading, in order, as plain text, with what its fields show (figures, note marks and raised citations left out, as in the contents; an empty heading as Word shows it). */
export function headingsOf(t: DocText, /** What its fields show, page numbers as laid out; without it a page number shows 1. */ fields: () => Map<number, string> = () => fieldTexts(t)): NavHeading[] {
  const parts = splitParagraphs(t.runs);
  const linesAt = new Map(lineGroups(allParas(t), ownParagraph(t)).map((g) => [g[0], g]));
  const out: NavHeading[] = [];
  let shown: Map<number, string> | undefined;
  levelsOf(t).forEach((level, p) => {
    if (!level) return;
    const lines = (linesAt.get(p) ?? [p]).flatMap((q, i): TextRun[] => [...(i ? [{ text: ' ' }] : []), ...(parts[q] ?? [])]);
    const kept = lines.filter((r) => !r.rev?.startsWith('del'));
    const said = (field: (r: TextRun) => string) => kept.map((r) => (r.obj === undefined ? r.text : field(r))).join('').replace(/\s+/g, ' ').trim();
    const text = said((r) => fieldsShown(t, r, shown ??= fields())), words = said(() => '');
    out.push({ para: p, level, text, ...(words !== text ? { words } : {}) });
  });
  return out;
}

/** The heading the caret is under (the last heading at or before its paragraph), or null. */
export function headingAt(heads: NavHeading[], para: number): number | null {
  let got: number | null = null;
  for (const h of heads) { if (h.para <= para) got = h.para; else break; }
  return got;
}

/** Which headings have headings under them (to show a fold arrow). */
export function hasChildren(heads: NavHeading[], i: number): boolean {
  return i + 1 < heads.length && heads[i + 1].level > heads[i].level;
}

/** The headings shown when some are folded: none of those under a folded one. */
export function shownHeadings(heads: NavHeading[], folded: Set<number>): NavHeading[] {
  const out: NavHeading[] = [];
  let hideBelow = Infinity;
  for (const h of heads) {
    if (h.level > hideBelow) continue;
    hideBelow = Infinity;
    out.push(h);
    if (folded.has(h.para)) hideBelow = h.level;
  }
  return out;
}

/**
 * Move a heading with everything under it (its text and lower headings) to just before
 * paragraph `to` (the number of paragraphs for the end). Null when it would land inside itself
 * or not move. Gives the new text and where the heading now is.
 */
export function moveHeading(t: DocText, from: number, to: number): { t: DocText; para: number; moved: (p: number) => number } | null {
  const levels = levelsOf(t);
  const n = levels.length;
  const end = subtreeEnd(levels, from);
  if (to >= from && to <= end) return null;
  const paras = allParas(t);
  // each paragraph's runs, and the break after it (the last has none), in one walk over the runs
  const bodies: TextRun[][] = [[]];
  const breaks: TextRun[] = [];
  for (const r of t.runs) {
    r.text.split('\n').forEach((piece, i) => {
      if (i > 0) { breaks.push({ ...r, text: '\n' }); bodies.push([]); }
      if (piece) bodies[bodies.length - 1].push({ ...r, text: piece });
    });
  }
  const body = (p: number): TextRun[] => bodies[p] ?? [];
  const brk = (p: number): TextRun => {
    if (breaks[p]) return breaks[p];
    const b = body(p);
    // (the look only: not a figure, tracked change, comment, link or inline content control of the text it follows)
    return { ...(b.length ? rt.lookOnly(rt.styleOf(b[b.length - 1])) : {}), text: '\n' };
  };
  const order: number[] = [];
  for (let p = 0; p < n; p++) {
    if (p === to) for (let q = from; q < end; q++) order.push(q);
    if (p >= from && p < end) continue;
    order.push(p);
  }
  if (to >= n) for (let q = from; q < end; q++) order.push(q);
  const runs: TextRun[] = [];
  order.forEach((p, i) => {
    pushAll(runs, body(p));
    if (i < order.length - 1) runs.push(brk(p));
  });
  // (section breaks stay at their places: one moved to the top would be lost)
  const where = new Map(order.map((old, i) => [old, i]));
  return { t: { ...t, runs: rt.normalizeRuns(runs), paras: sectionsInPlace(paras, order, ownParagraph(t)) }, para: where.get(from)!, moved: (p) => where.get(p) ?? p };
}

/** Where a search found something: in the text, a table cell, a text box, a footnote or an endnote. */
export interface NavHit {
  /** In the text (`cell` and `box` left out), or in this cell of this table. */
  cell?: { id: number; r: number; c: number };
  /** In this text box, footnote or endnote. */
  box?: { id: number; kind: 'textbox' | 'footnote' | 'endnote' };
  start: number;
  end: number;
  /** Words before the find, the find itself and words after it (to show in the list). */
  before: string;
  match: string;
  after: string;
}

const AROUND = 28;

function snip(text: string, a: number, b: number): Pick<NavHit, 'before' | 'match' | 'after'> {
  // (only the characters shown are looked at, and one more each side: a long paragraph with many finds isn't read again for each)
  const from = Math.max(0, a - AROUND - 1), to = Math.min(text.length, b + AROUND + 1);
  const nl = text.slice(from, a).lastIndexOf('\n'), end = text.slice(b, to).indexOf('\n');
  const lineStart = nl >= 0 ? from + nl + 1 : from, lineEnd = end >= 0 ? b + end : to;
  let s = Math.max(lineStart, a - AROUND), e = Math.min(lineEnd, b + AROUND);
  // start and end on a word
  if (s > lineStart) { const sp = text.slice(s, a).indexOf(' '); if (sp >= 0) s += sp + 1; }
  if (e < lineEnd) { const sp = text.slice(b, e + 1).lastIndexOf(' '); if (sp > 0) e = b + sp; }
  const clean = (x: string) => x.replace(/￼/g, '').replace(/\s+/g, ' ');
  return { before: (s > lineStart ? '…' : '') + clean(text.slice(s, a)), match: clean(text.slice(a, b)), after: clean(text.slice(b, e)) + (e < lineEnd ? '…' : '') };
}

/** The objects deleted with changes tracked, and those inside them. */
function inDeleted(t: Pick<DocText, 'runs' | 'objects'>): Set<number> {
  const out = new Set<number>(), live = new Set<number>(), seen = new Set<string>();
  const stack: { runs: readonly TextRun[]; gone: boolean }[] = [{ runs: t.runs, gone: false }];
  while (stack.length) {
    const { runs, gone } = stack.pop()!;
    for (const r of runs) {
      if (r.obj === undefined) continue;
      const off = gone || parseRev(r.rev)?.kind === 'del', o = t.objects[r.obj];
      if (seen.has(`${r.obj}:${off}`)) continue;
      seen.add(`${r.obj}:${off}`);
      (off ? out : live).add(r.obj);
      if (o?.kind === 'textbox' || o?.kind === 'note') stack.push({ runs: o.runs, gone: off });
      else if (o?.kind === 'table') for (const row of o.table.rows) for (const cell of row) stack.push({ runs: cell.runs, gone: off });
    }
  }
  // (one deleted and put back with changes tracked, as a citation changed beside it does, is still there)
  for (const id of live) out.delete(id);
  return out;
}

/** Every place the words are found, in the text, its tables' cells, its text boxes and its notes, in the order they come. */
export function searchDocument(t: DocText, query: string, opts: FindOptions = {}): NavHit[] {
  if (!query.trim()) return [];
  const text = rt.plainText(t.runs);
  const offs = objectOffsets(t.runs);
  const keyed: { key: number; sub: number; hit: NavHit }[] = [];
  for (const [a, b] of findIn(t.runs, text, query, opts, (r) => r.obj !== undefined && isInkObject(t.objects[r.obj]))) keyed.push({ key: a, sub: 0, hit: { start: a, end: b, ...snip(text, a, b) } });
  // a cell's finds come where its table is in the text (a table in a cell, where the outer one is)
  const placeOf = (id: number, seen = new Set<number>()): number => {
    const at = offs.get(id);
    if (at !== undefined) return at;
    if (seen.has(id)) return Infinity;
    seen.add(id);
    const holder = cellHolding(t, id);
    return holder ? placeOf(holder.id, seen) : Infinity;
  };
  let sub = 0;
  // (a text box's or note's, where that is, also one in a table's cell)
  const places = placesInText(t);
  const deleted = inDeleted(t);
  for (const [k, o] of Object.entries(t.objects)) {
    const id = Number(k), at = places.get(id);
    // (what is in a table, text box or note deleted with changes tracked is deleted too, as deleted words are)
    if (deleted.has(id)) continue;
    if ((o.kind === 'textbox' || o.kind === 'note') && at !== undefined) {
      const kind = o.kind === 'textbox' ? 'textbox' : o.end ? 'endnote' : 'footnote';
      const bt = rt.plainText(o.runs);
      for (const [a, b] of findIn(o.runs, bt, query, opts)) keyed.push({ key: at, sub: ++sub, hit: { box: { id, kind }, start: a, end: b, ...snip(bt, a, b) } });
    }
    if (o.kind !== 'table') continue;
    const key = placeOf(id);
    if (key === Infinity) continue;
    o.table.rows.forEach((row, r) => row.forEach((cell, c) => {
      const own = coveringCell(o.table, r, c);
      if (own.r !== r || own.c !== c) return;
      const ct = rt.plainText(cell.runs);
      for (const [a, b] of findIn(cell.runs, ct, query, opts)) keyed.push({ key, sub: ++sub, hit: { cell: { id, r, c }, start: a, end: b, ...snip(ct, a, b) } });
    }));
  }
  keyed.sort((x, y) => x.key - y.key || x.sub - y.sub);
  return keyed.map((x) => x.hit);
}

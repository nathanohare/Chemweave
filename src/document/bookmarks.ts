// Bookmarks (Insert > Document > Bookmark, as in Word): named places in a document that links go to. Each is
// kept on its paragraph (ParaStyle.marks). A link to a heading puts a hidden bookmark on the
// heading (its name starts with an underscore, as Word's own do), so the link still finds the
// heading after its words change. Word's "_top" is the start of the document.

import type { ParaStyle } from '../model';
import * as rt from '../richtext';
import { fitParas, paraCount } from '../text/paragraphs';
import type { LinkPlace } from '../links';
import { innerObjects, objectParas, type DocText } from './document';
import { tocEntries, tocMarkPara } from './toc';

/** Word's built-in bookmark for the start of the document. */
export const TOP = '_top';
/** The start of a hidden bookmark put on a heading for a link. */
const HEADING_MARK = '_Heading';

export interface Bookmark { name: string; para: number }

/** What the bookmark search needs: the paragraphs, and (to look in table cells) the runs and objects. */
type Marked = Pick<DocText, 'paras'> & Partial<Pick<DocText, 'runs' | 'objects'>>;

/** The bookmarks on paragraphs inside table cells, text boxes and notes, as last found for these runs and objects (a link is looked up often: see bookmarkPara). */
const cellMarked = new WeakMap<object, { runs: unknown; found: Bookmark[]; first: Map<string, number> }>();

/** The bookmarks on paragraphs inside table cells, text boxes and notes (a table's own, as .doc and OpenDocument files keep them, also in a table inside a cell), each at the paragraph the table is in. */
function cellBookmarks(t: Marked): Bookmark[] {
  if (!t.runs || !t.objects) return [];
  const kept = cellMarked.get(t.objects);
  if (kept && kept.runs === t.runs) return kept.found;
  const at = objectParas({ runs: t.runs, objects: t.objects });
  // (a table inside a cell is at the same paragraph as the table round it)
  const todo = [...at.keys()];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    for (const inner of innerObjects(t.objects[id])) if (!at.has(inner)) { at.set(inner, at.get(id)!); todo.push(inner); }
  }
  const out: Bookmark[] = [];
  for (const [id, o] of Object.entries(t.objects)) {
    if (o?.kind !== 'table' && o?.kind !== 'textbox' && o?.kind !== 'note') continue;
    const para = at.get(Number(id));
    if (para === undefined) continue;
    // (a text box's or a note's paragraphs too: a link to one goes to the paragraph the box or the note's mark is in)
    if (o.kind !== 'table') { for (const p of o.paras ?? []) for (const name of p?.marks ?? []) out.push({ name, para }); continue; }
    for (const row of o.table.rows) for (const cell of row) for (const p of cell.paras ?? []) for (const name of p?.marks ?? []) out.push({ name, para });
  }
  const first = new Map<string, number>();
  for (const b of out) { const k = b.name.toLowerCase(); if (!first.has(k)) first.set(k, b.para); }
  cellMarked.set(t.objects, { runs: t.runs, found: out, first });
  return out;
}

/** Every bookmark, in the order of the text (one on a paragraph in a table's cell is at the table's paragraph). */
export function bookmarksOf(t: Marked): Bookmark[] {
  const out: Bookmark[] = [];
  t.paras.forEach((p, i) => { for (const name of p?.marks ?? []) out.push({ name, para: i }); });
  const inCells = cellBookmarks(t);
  if (!inCells.length) return out;
  return [...out, ...inCells].map((b, k) => ({ b, k })).sort((x, y) => x.b.para - y.b.para || x.k - y.k).map((x) => x.b);
}

/** Each paragraph's bookmark names (lower case) and the first paragraph each is on, as last found for these paragraphs (a text's paragraphs are replaced, not changed, by an edit; a link is looked up often). */
const markedAt = new WeakMap<object, { length: number; first: Map<string, number> }>();

function firstMarks(paras: Marked['paras']): Map<string, number> {
  const kept = markedAt.get(paras);
  if (kept && kept.length === paras.length) return kept.first;
  const first = new Map<string, number>();
  paras.forEach((p, i) => { for (const m of p?.marks ?? []) { const k = m.toLowerCase(); if (!first.has(k)) first.set(k, i); } });
  markedAt.set(paras, { length: paras.length, first });
  return first;
}

/** The paragraph a bookmark is on (0 for _top; for one in a table's cell, the table's paragraph), or -1 if there is no such bookmark. */
export function bookmarkPara(t: Marked, name: string): number {
  if (name.toLowerCase() === TOP) return 0;
  const low = name.toLowerCase();
  const at = firstMarks(t.paras).get(low);
  if (at !== undefined) return at;
  // a contents line's link to its heading (made from the heading's paragraph, see tocMark); looked for before the cells, which cost a walk of the text
  const head = tocMarkPara(name);
  if (head >= 0 && head < t.paras.length) return head;
  // (by the index made with the list, not a search of it)
  cellBookmarks(t);
  // (an index made for other runs, or with no runs given, is not this text's)
  const kept = t.objects ? cellMarked.get(t.objects) : undefined;
  return (t.runs && kept && kept.runs === t.runs ? kept.first.get(low) : undefined) ?? -1;
}

/** The paragraphs with one bookmark more or fewer. */
function withMarks(t: DocText, para: number, f: (marks: string[]) => string[]): ParaStyle[] {
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  const p = { ...paras[para] };
  const marks = f(p.marks ?? []);
  if (marks.length) p.marks = marks; else delete p.marks;
  paras[para] = p;
  return paras;
}

/** Add a bookmark to a paragraph (one of the same name elsewhere moves here, as in Word). */
export function addBookmark(t: DocText, para: number, name: string): DocText {
  const t2 = removeBookmark(t, name);
  return { ...t2, paras: withMarks(t2, para, (m) => [...m, name]) };
}

export function removeBookmark(t: DocText, name: string): DocText {
  const low = name.toLowerCase();
  const has = (p: ParaStyle | undefined) => !!p?.marks?.some((m) => m.toLowerCase() === low);
  const without = (p: ParaStyle): ParaStyle => {
    const marks = p.marks!.filter((m) => m.toLowerCase() !== low);
    const { marks: _m, ...rest } = p;
    return marks.length ? { ...rest, marks } : rest;
  };
  let out = t;
  if (t.paras.some(has)) out = { ...out, paras: t.paras.map((p) => (has(p) ? without(p) : p)) };
  // (one on a paragraph in a table's cell goes too, so a name is on one place only)
  let objects = out.objects;
  for (const [id, o] of Object.entries(t.objects)) {
    // (and one in a text box or a note, which the bookmark list shows too)
    if ((o?.kind === 'textbox' || o?.kind === 'note') && o.paras?.some(has)) {
      objects = { ...objects, [Number(id)]: { ...o, paras: o.paras.map((p) => (has(p) ? without(p) : p)) } };
      continue;
    }
    if (o?.kind !== 'table' || !o.table.rows.some((row) => row.some((c) => c.paras?.some(has)))) continue;
    const rows = o.table.rows.map((row) => row.map((c) => (c.paras?.some(has) ? { ...c, paras: c.paras.map((p) => (has(p) ? without(p) : p)) } : c)));
    objects = { ...objects, [Number(id)]: { ...o, table: { ...o.table, rows } } };
  }
  return objects === out.objects ? out : { ...out, objects };
}

/** The places in a document a link can go to: the top, the headings, and the bookmarks you named. */
export function docPlaces(t: DocText): LinkPlace[] {
  const out: LinkPlace[] = [{ link: `#${TOP}`, label: 'Top of the document' }];
  const heads = tocEntries(t, 3);
  if (heads.length) {
    out.push({ link: '', label: 'Headings' });
    for (const h of heads) {
      const hidden = t.paras[h.para]?.marks?.find((m) => m.startsWith(HEADING_MARK));
      out.push({ link: hidden ? `#${hidden}` : `#heading:${h.para}`, label: h.text.length > 70 ? `${h.text.slice(0, 68)}…` : h.text, depth: h.level });
    }
  }
  const named = bookmarksOf(t).filter((b) => !b.name.startsWith('_'));
  if (named.length) {
    out.push({ link: '', label: 'Bookmarks' });
    for (const b of named) out.push({ link: `#${b.name}`, label: b.name, depth: 1 });
  }
  return out;
}

/**
 * A place picked in the link window, as a link to keep: a heading gets its hidden bookmark
 * (the document comes back with it when one was added).
 */
export function placeLink(t: DocText, picked: string): { link: string; t: DocText } {
  const m = /^#heading:(\d+)$/.exec(picked);
  if (!m) return { link: picked, t };
  const para = Number(m[1]);
  const used = new Set(bookmarksOf(t).map((b) => b.name));
  let n = 1;
  while (used.has(`${HEADING_MARK}${n}`)) n++;
  const name = `${HEADING_MARK}${n}`;
  return { link: `#${name}`, t: addBookmark(t, para, name) };
}

/** A place's name for tooltips: the heading's words, or the bookmark's name. */
export function placeName(t: DocText, link: string): string | null {
  const name = link.slice(1);
  if (name.toLowerCase() === TOP) return 'Top of the document';
  const para = bookmarkPara(t, name);
  if (para < 0) return null;
  if (!name.startsWith('_')) return `Bookmark ${name}`;
  const h = tocEntries(t, 9).find((e) => e.para === para);
  return h ? `Heading “${h.text}”` : name;
}

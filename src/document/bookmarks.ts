// Bookmarks (Insert > Document > Bookmark, as in Word): named places in a document that links go to. Each is
// kept on its paragraph (ParaStyle.marks). A link to a heading puts a hidden bookmark on the
// heading (its name starts with an underscore, as Word's own do), so the link still finds the
// heading after its words change. Word's "_top" is the start of the document.

import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { cleanPara, fitParas, marksOf, paraCount, withoutMarks } from '../text/paragraphs';
import { allTexts, innerMapped, isCutCell, movedBetween, stillCut, noteCopied, ownHeads } from './revisions';
import type { LinkPlace } from '../links';
import type { DocObject, DocText, HeaderFooter, HfKey } from './document';
import { innerMarks, type InnerPlace } from './inner-objects';
import { entryMarkPlace, tocEntries, tocMarkPara } from './toc';

/** Word's built-in bookmark for the start of the document. */
export const TOP = '_top';
/** The start of a hidden bookmark put on a heading for a link. */
const HEADING_MARK = '_Heading';

export interface Bookmark {
  name: string; para: number;
  /** One in a table's cell, a text box or a note in the text: the place in it. */
  inner?: InnerPlace;
  /** One in a header or footer, which is at the start of its section. */
  hf?: boolean;
}

/** What the bookmark search needs: the paragraphs, and (to look in table cells) the runs and objects. */
type Marked = Pick<DocText, 'paras'> & Partial<Pick<DocText, 'runs' | 'objects' | 'hf'>>;

/** The bookmarks on paragraphs inside table cells, text boxes and notes, as last found for these runs and objects, and for this text where a cut cell's depend on it (a link is looked up often: see bookmarkPara). */
const cellMarked = new WeakMap<object, { runs: unknown; paras: unknown; hf: unknown; found: Bookmark[] }>();

/** The bookmarks on paragraphs inside table cells, text boxes and notes (a table's own, as .doc and OpenDocument files keep them, also in a table inside a cell), each at the paragraph the table is in. */
function cellBookmarks(t: Marked): Bookmark[] {
  if (!t.runs || !t.objects) return [];
  const kept = cellMarked.get(t.objects);
  if (kept && kept.runs === t.runs && (kept.paras === undefined || (kept.paras === t.paras && kept.hf === t.hf))) return kept.found;
  // (a text box's or a note's paragraphs too: a link to one goes to the paragraph the box or the note's mark is in)
  const marks = innerMarks({ runs: t.runs, objects: t.objects });
  // (a cell cut with Track Changes on and pasted: the bookmark is where it was pasted)
  const cut = marks.map(({ at }) => { const o = t.objects![at.id]; return o?.kind === 'table' && !!at.cell && isCutCell(o.table.rows[at.cell.r][at.cell.c].paras?.[at.para] ?? {}); });
  const some = cut.includes(true);
  const live = new Set(some ? [...marks.filter((_m, i) => !cut[i]).map((m) => m.name), ...t.paras.flatMap((p) => p?.marks ?? []), ...hfBookmarks(t).map((b) => b.name)].map((n) => n.toLowerCase()) : []);
  const out: Bookmark[] = marks.filter((m, i) => !cut[i] || !live.has(m.name.toLowerCase())).map((m) => ({ name: m.name, para: m.para, inner: m.at }));
  cellMarked.set(t.objects, { runs: t.runs, paras: some ? t.paras : undefined, hf: t.hf, found: out });
  return out;
}

/** The bookmarks in headers and footers (also in their tables, text boxes and cells), as last found for these paragraphs. */
const hfMarked = new WeakMap<object, { hf: unknown; objects: unknown; length: number; found: Bookmark[] }>();

/** The bookmarks in the headers and footers of the document and of its later sections, each at the paragraph its section starts at. */
function hfBookmarks(t: Marked): Bookmark[] {
  const kept = hfMarked.get(t.paras);
  if (kept && kept.hf === t.hf && kept.objects === t.objects && kept.length === t.paras.length) return kept.found;
  const found: Bookmark[] = [];
  const take = (hf: HeaderFooter | undefined, para: number) => {
    for (const b of Object.values(hf?.bodies ?? {})) {
      for (const p of b?.paras ?? []) for (const name of p?.marks ?? []) found.push({ name, para, hf: true });
      if (b && t.objects) for (const m of innerMarks({ runs: b.runs, objects: t.objects })) found.push({ name: m.name, para, hf: true });
    }
  };
  take(t.hf, 0);
  t.paras.forEach((p, i) => take(p?.section?.hf, i));
  hfMarked.set(t.paras, { hf: t.hf, objects: t.objects, length: t.paras.length, found });
  return found;
}

/** The first paragraph of each lower-case name among the cell bookmarks found (kept for that list: a link is looked up by name, not by a walk of every bookmark). */
const cellNames = new WeakMap<Bookmark[], Map<string, number>>();

function cellFirst(found: Bookmark[]): Map<string, number> {
  let m = cellNames.get(found);
  if (!m) {
    m = new Map();
    for (const b of found) { const k = b.name.toLowerCase(); if (!m.has(k)) m.set(k, b.para); }
    cellNames.set(found, m);
  }
  return m;
}

/** Every bookmark, in the order of the text, each name once, where a link to it goes: it can be on two places, as cells pasted whose cut was rejected (one on a paragraph in a table's cell is at the table's paragraph, one in a header or footer at the start of its section). */
export function bookmarksOf(t: Marked): Bookmark[] {
  const out: Bookmark[] = [];
  const met = new Set<string>();
  const first = (b: Bookmark): boolean => !met.has(b.name) && !!met.add(b.name);
  t.paras.forEach((p, i) => { for (const name of p?.marks ?? []) { const b = { name, para: i }; if (first(b)) out.push(b); } });
  const inCells = [...cellBookmarks(t), ...hfBookmarks(t)].filter(first);
  if (!inCells.length) return out;
  return [...out, ...inCells].map((b, k) => ({ b, k })).sort((x, y) => x.b.para - y.b.para || x.k - y.k).map((x) => x.b);
}

/**
 * The document with each bookmark on one paragraph only, where a link to it goes (bookmarksOf), for a file, which holds a name once.
 * One of text moved with Track Changes on stays at both places, as either can be the one left.
 */
export function marksOnce(t: DocText): DocText {
  const names = (p: ParaStyle | undefined): Set<string> => new Set((p?.marks ?? []).map((m) => m.toLowerCase()));
  const count = new Map<string, number>(), waits = movedBetween(t);
  for (const { paras } of allTexts(t)) for (const p of paras ?? []) for (const k of names(p)) { count.set(k, (count.get(k) ?? 0) + 1); if (isCutCell(p)) waits.add(k); }
  const twice = new Set([...count].filter(([k, n]) => n > 1 && !waits.has(k)).map(([k]) => k));
  if (!twice.size) return t;
  /** The text and the paragraph in it that each keeps its name on. */
  const stays = new Map<string, { of: unknown; para: number }>();
  const placeOf = (at: InnerPlace) => {
    const o = t.objects[at.id];
    return o ? { of: at.cell && o.kind === 'table' ? o.table.rows[at.cell.r][at.cell.c] : o as unknown, para: at.para } : undefined;
  };
  // (those in tables, text boxes and notes found once, and only when one is on no paragraph of the text)
  let inner: Map<string, InnerPlace> | undefined;
  const innerAt = (k: string): InnerPlace | undefined => {
    if (!inner) { inner = new Map(); for (const m of innerMarks(t)) { const name = m.name.toLowerCase(); if (!inner.has(name)) inner.set(name, m.at); } }
    return inner.get(k);
  };
  for (const k of twice) {
    const para = firstMarks(t.paras).get(k), at = para === undefined ? innerAt(k) : undefined;
    const own = at && placeOf(at);
    if (para !== undefined) stays.set(k, { of: t, para });
    else if (own) stays.set(k, own);
  }
  // (one in headers and footers only: the first there, a paragraph's own before those in the tables and text boxes of its text, as hfBookmarks has them)
  const seed = (name: string, at: { of: unknown; para: number } | undefined) => { const k = name.toLowerCase(); if (at && twice.has(k) && !stays.has(k)) stays.set(k, at); };
  for (const hf of [t.hf, ...t.paras.map((p) => p?.section?.hf)]) {
    if (stays.size === twice.size) break;
    for (const b of Object.values(hf?.bodies ?? {})) {
      if (!b) continue;
      b.paras?.forEach((p, para) => { for (const name of p?.marks ?? []) seed(name, { of: b, para }); });
      for (const m of innerMarks({ runs: b.runs, objects: t.objects })) seed(m.name, placeOf(m.at));
    }
  }
  const once = (of: unknown, paras: ParaStyle[]): ParaStyle[] => {
    const ps = paras.map((p, i) => {
      const drop = new Set<string>();
      for (const k of names(p)) {
        if (!twice.has(k)) continue;
        // (one in no text a reader comes to: the first found)
        if (!stays.has(k)) stays.set(k, { of, para: i });
        const at = stays.get(k)!;
        if (at.of !== of || at.para !== i) drop.add(k);
      }
      return drop.size ? withoutMarks(p, { names: drop, entries: new Set() }) : p;
    });
    return ps.some((p, i) => p !== paras[i]) ? ps : paras;
  };
  const out = innerMapped(t, (x) => { const paras = x.paras && once(x, x.paras); return paras === x.paras ? x : { ...x, paras }; });
  // (the sections' headers are already changed on the paragraphs, so those are told by their place)
  return { ...out, paras: once(t, out.paras) };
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

/** The paragraph a bookmark is on (0 for _top; for one in a table's cell, the table's paragraph; for one in a header or footer, its section's first), or -1 if there is no such bookmark. */
export function bookmarkPara(t: Marked, name: string): number {
  if (name.toLowerCase() === TOP) return 0;
  const low = name.toLowerCase();
  const at = firstMarks(t.paras).get(low);
  if (at !== undefined) return at;
  // a contents line's link to its heading (made from the heading's paragraph, see tocMark); looked for before the cells, which cost a walk of the text
  const head = tocMarkPara(name);
  if (head >= 0 && head < t.paras.length) return head;
  // (a line's of a table of figures to a caption in a table, made from its place: after the bookmarks that are there)
  const listed = entryMarkPlace(name);
  return cellFirst(cellBookmarks(t)).get(low) ?? cellFirst(hfBookmarks(t)).get(low) ?? (listed && listed.para < t.paras.length ? listed.para : -1);
}

/** Where inside a table's cell, a text box or a note a bookmark is; null for one on a paragraph of the text itself, in a header or footer, or none. */
export function bookmarkInner(t: Marked, name: string): InnerPlace | null {
  const low = name.toLowerCase();
  if (firstMarks(t.paras).has(low)) return null;
  return cellBookmarks(t).find((b) => b.name.toLowerCase() === low)?.inner ?? entryMarkPlace(name)?.inner ?? null;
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

/** Add a bookmark to a paragraph inside a table's cell or a text box (one of the same name elsewhere moves here). */
export function addInnerBookmark(t: DocText, at: InnerPlace, name: string): DocText {
  const t2 = removeBookmark(t, name), o = t2.objects[at.id];
  const marked = (b: { runs: TextRun[]; paras?: ParaStyle[] }): ParaStyle[] => fitParas(b.paras, paraCount(rt.plainText(b.runs))).map((p, i) => (i === at.para ? { ...p, marks: stillCut(p, [...(p.marks ?? []), name]) } : p));
  let made: DocObject;
  if (o?.kind === 'textbox') made = { ...o, paras: marked(o) };
  else if (o?.kind === 'table' && at.cell) made = { ...o, table: { ...o.table, rows: o.table.rows.map((row, r) => (r === at.cell!.r ? row.map((cell, c) => (c === at.cell!.c ? { ...cell, paras: marked(cell) } : cell)) : row)) } };
  else return t;
  return { ...t2, objects: { ...t2.objects, [at.id]: made } };
}

export function removeBookmark(t: DocText, name: string): DocText {
  const low = name.toLowerCase();
  const has = (p: ParaStyle | undefined) => !!p?.marks?.some((m) => m.toLowerCase() === low);
  const without = (p: ParaStyle): ParaStyle => {
    const marks = p.marks!.filter((m) => m.toLowerCase() !== low);
    const { marks: _m, ...rest } = p;
    return marks.length ? { ...rest, marks: stillCut(p, marks) } : rest;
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
  if (objects !== out.objects) out = { ...out, objects };
  // (and one in a header or footer)
  const clear = (hf: HeaderFooter): HeaderFooter => {
    let bodies = hf.bodies;
    for (const [k, b] of Object.entries(hf.bodies ?? {})) if (b?.paras?.some(has)) bodies = { ...bodies, [k as HfKey]: { ...b, paras: b.paras.map((p) => (has(p) ? without(p) : p)) } };
    return bodies === hf.bodies ? hf : { ...hf, bodies };
  };
  if (out.hf && clear(out.hf) !== out.hf) out = { ...out, hf: clear(out.hf) };
  const cleared = (p: ParaStyle): ParaStyle => { const hf = p?.section?.hf; return hf && clear(hf) !== hf ? { ...p, section: { ...p.section!, hf: clear(hf) } } : p; };
  if (out.paras.some((p) => cleared(p) !== p)) out = { ...out, paras: out.paras.map(cleared) };
  return out;
}

/** A document's objects with the paragraphs in table cells, text boxes and notes put through `f` (with its number and the text it is in); the same objects where it changes none. */
function innerParas(objects: DocText['objects'], f: (p: ParaStyle, i: number, runs: TextRun[]) => ParaStyle, only?: ReadonlySet<number>): DocText['objects'] {
  const all = (ps: ParaStyle[] | undefined, runs: TextRun[]): ParaStyle[] | undefined => { const out = ps?.map((p, i) => (p ? f(p, i, runs) : p)); return out?.some((p, i) => p !== ps![i]) ? out : ps; };
  let out = objects;
  for (const [k, o] of Object.entries(objects)) {
    const id = Number(k);
    if (only && !only.has(id)) continue;
    let made: DocObject = o;
    if (o?.kind === 'textbox' || o?.kind === 'note') { const paras = all(o.paras, o.runs); if (paras !== o.paras) made = { ...o, paras: paras! }; }
    if (o?.kind === 'table') {
      const rows = o.table.rows.map((row) => { const cells = row.map((c) => { const paras = all(c.paras, c.runs); return paras === c.paras ? c : { ...c, paras }; }); return cells.some((c, x) => c !== row[x]) ? cells : row; });
      if (rows.some((r, x) => r !== o.table.rows[x])) made = { ...o, table: { ...o.table, rows } };
    }
    if (made !== o) { if (out === objects) out = { ...objects }; out[id] = made; }
  }
  return out;
}

/** A paragraph's style without what is marked at its start: its bookmarks, index entries and citations. */
export const bareMarks = (p: ParaStyle): ParaStyle => (p && (p.marks || p.xe || p.ta) ? cleanPara({ ...p, marks: undefined, xe: undefined, ta: undefined }) : p);

/**
 * The paragraph styles of a selection as they are kept for pasting: a bookmark, index entry or marked citation is at its paragraph's start,
 * so a paragraph taken from partway on leaves its own behind, and so does the one after a last line break, which is not taken.
 */
export function takenParas(paras: ParaStyle[], text: string, start: number, end: number): ParaStyle[] {
  const inside = start > 0 && text[start - 1] !== '\n', after = paras.length > 1 && text[end - 1] === '\n';
  return inside || after ? paras.map((p, i) => ((inside && !i) || (after && i === paras.length - 1) ? bareMarks(p) : p)) : paras;
}

/** A paragraph's style with index entries and marked citations of its own in place of those in `shared`. */
export function ownEntries(p: ParaStyle, shared: ReadonlySet<object>): ParaStyle {
  if (!p?.xe?.some((x) => shared.has(x)) && !p?.ta?.some((x) => shared.has(x))) return p;
  return { ...p, ...(p.xe ? { xe: p.xe.map((x) => ({ ...x })) } : {}), ...(p.ta ? { ta: p.ta.map((x) => ({ ...x })) } : {}) };
}

/** The document without the marks that text cut from it left on the paragraph the rest became (cutting across two paragraphs leaves it the marks of both): that text is pasted now, and brings them. A paragraph whose own start is deleted with Track Changes keeps its marks, in a cell, text box or note too, for when that is rejected. */
export function withoutTaken(t: DocText, taken: ParaStyle[]): DocText {
  const held = marksOf(taken);
  if (!held.names.size && !held.entries.size) return t;
  const known = new Map<TextRun[], ReturnType<typeof ownHeads>>();
  const heads = (runs: TextRun[]) => { let h = known.get(runs); if (!h) known.set(runs, (h = ownHeads(runs))); return h; };
  const f = (p: ParaStyle, i: number, runs: TextRun[]): ParaStyle => { const left = p ? withoutMarks(p, held) : p; return left !== p && heads(runs)[i] === 'del' ? p : left; };
  // (the headers and footers too: text moved from one into the other)
  const { hf, paras: own } = innerMapped({ ...t, objects: {} }, (x) => {
    const ps = x.paras?.map((p, i) => f(p, i, x.runs));
    return ps?.some((p, i) => p !== x.paras![i]) ? { ...x, paras: ps } : x;
  });
  const paras = own.map((p, i) => f(p, i, t.runs)), objects = innerParas(t.objects, f);
  return hf !== t.hf || paras.some((p, i) => p !== t.paras[i]) || objects !== t.objects ? { ...t, hf, paras, objects } : t;
}

/**
 * The styles of paragraphs copied, about to be pasted over `start` to `end` of `into` (the document's own text, or a table
 * cell's or text box's): without the bookmarks the document `t` has already, as a name is on one place only and stays
 * with the text it was on, as in Word, and with index entries and marked citations of their own. A bookmark on text deleted
 * with Track Changes doesn't count, nor does one on a paragraph this paste replaces whole.
 * With Track Changes on, a copy that starts partway into a paragraph brings none for its first one: that paragraph would
 * keep them when the copy is rejected.
 */
export function pastedMarks(paras: ParaStyle[], t: DocText, into: { runs: TextRun[]; paras?: ParaStyle[] }, start: number, end: number): ParaStyle[] {
  if (!paras.some((p) => p?.marks || p?.xe || p?.ta)) return paras;
  const have = new Set<string>();
  if (into.paras !== t.paras) { const live = liveParas(t.runs); t.paras.forEach((p, i) => { if (live.has(i)) for (const m of p?.marks ?? []) have.add(m.toLowerCase()); }); }
  const own = new Set((into.paras ?? []).flatMap((p) => p?.marks ?? []).map((m) => m.toLowerCase()));
  for (const b of [...cellBookmarks({ ...t, objects: withoutCut(t.objects) }), ...hfBookmarks(t)]) if (into.paras === t.paras || !own.has(b.name.toLowerCase())) have.add(b.name.toLowerCase());
  const live = liveParas(into.runs);
  let at = 0;
  rt.plainText(into.runs).split('\n').forEach((line, i) => {
    // (the paragraphs the paste begins and ends in keep theirs: editParas)
    if (live.has(i) && !(start < at && end > at + line.length)) for (const m of into.paras?.[i]?.marks ?? []) have.add(m.toLowerCase());
    at += line.length + 1;
  });
  const partway = !!t.track && start > 0 && rt.plainText(into.runs)[start - 1] !== '\n';
  const copied = paras.map((p, i) => (partway && !i ? bareMarks(p) : copiedPara(p, have)));
  return t.track ? noteCopied(copied) : copied;
}

/** The document's objects without the bookmarks of cells, and of paragraphs in them, cut with Track Changes on. */
function withoutCut(objects: DocText['objects']): DocText['objects'] {
  const known = new Map<TextRun[], ReadonlySet<number>>();
  const live = (runs: TextRun[]) => { let l = known.get(runs); if (!l) known.set(runs, (l = liveParas(runs))); return l; };
  return innerParas(objects, (p, i, runs) => (p?.marks && (isCutCell(p) || !live(runs).has(i)) ? bareMarks(p) : p));
}

/** The objects a copy brought (`ids`), their paragraphs as pastedMarks has the text's. A bookmark in an object that the paste replaces (in `over`, the text it goes over) doesn't count. */
export function pastedInnerMarks(t: DocText, objects: DocText['objects'], ids: ReadonlySet<number>, over: TextRun[] = []): DocText['objects'] {
  const left = { ...t.objects };
  const drop = (runs: TextRun[]): void => {
    for (const { obj } of runs) {
      const o = obj === undefined ? undefined : left[obj];
      if (!o) continue;
      delete left[obj!];
      if (o.kind === 'textbox' || o.kind === 'note') drop(o.runs);
      if (o.kind === 'table') for (const row of o.table.rows) for (const c of row) drop(c.runs);
    }
  };
  drop(over);
  const have = new Set(bookmarksOf({ ...t, objects: withoutCut(left) }).map((b) => b.name.toLowerCase()));
  return innerParas(objects, (p) => copiedPara(p, have), ids);
}

function copiedPara(p: ParaStyle, have: ReadonlySet<string>): ParaStyle {
  if (!p || (!p.marks && !p.xe && !p.ta)) return p;
  return cleanPara({ ...p, marks: p.marks?.filter((m) => !have.has(m.toLowerCase())), xe: p.xe?.map((x) => ({ ...x })), ta: p.ta?.map((x) => ({ ...x })) });
}

/** The paragraphs with text of their own, or none at all: not those whose text and line break are all deleted with Track Changes. */
export function liveParas(runs: TextRun[]): Set<number> {
  const live = new Set<number>();
  let para = 0, gone = false;
  for (const r of runs) {
    const del = !!r.rev?.startsWith('del|');
    r.text.split('\n').forEach((s, k) => {
      if (k) { if (!del) live.add(para); para++; gone = false; }
      if (s) { if (del) gone = true; else live.add(para); }
    });
  }
  if (!gone) live.add(para);
  return live;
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

/** The name a caption's cross-reference bookmark is given: `_Ref` and a number from its id, with a count before the number when a bookmark of the document's own has the name (`kept`: names in lower case). */
export function captionRefName(id: number, kept: Set<string>): string {
  let name = `_Ref${100000000 + id}`;
  for (let k = 1; kept.has(name.toLowerCase()); k++) name = `_Ref${k}${100000000 + id}`;
  return name;
}

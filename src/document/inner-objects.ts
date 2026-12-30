// The objects inside other objects (a table's cells, a text box's or a note's text), and the bookmarks on their
// paragraphs: one walk, in the order of the text, shared by links (bookmarks.ts) and fields (fields.ts), so both find the same place.

import type { ParaStyle, TextRun } from '../model';
import { paraCount } from '../text/paragraphs';
import type { DocObject } from './document';
import type { PageText } from './pages-left';
import { pushAll } from '../io/min-max';

/** Ids of the objects in the text, in order. */
export function objectsInText(runs: TextRun[]): number[] {
  const out: number[] = [];
  for (const r of runs) if (r.obj !== undefined) for (let i = 0; i < r.text.length; i++) out.push(r.obj);
  return out;
}

/** The objects directly inside an object: a table's cells' (also a table in a cell), a text box's or a note's text. */
export function innerObjects(o: DocObject | undefined): number[] {
  if (o?.kind === 'table') return o.table.rows.flatMap((row) => row.flatMap((c) => objectsInText(c.runs)));
  if (o?.kind === 'note' || o?.kind === 'textbox') return objectsInText(o.runs);
  return [];
}

/**
 * The objects hidden in Word's Selection Pane, and all those inside one (a figure in a hidden text box is not shown either).
 * `onScreen`: only those not shown here (an in-line object Word hides is shown here: its `wordPr`).
 */
export function hiddenObjects(objects: Record<number, DocObject>, onScreen = false): Set<number> {
  const out = new Set<number>();
  const stack = Object.entries(objects).filter(([, o]) => (o as { float?: { hidden?: boolean } })?.float?.hidden || (!onScreen && (o as { wordPr?: { hidden?: boolean } })?.wordPr?.hidden)).map(([k]) => Number(k));
  // (without calling itself, each object once: a damaged file's table can hold itself)
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    pushAll(stack, innerObjects(objects[id]));
  }
  return out;
}

/** The longest a paragraph's words get before what its objects show is left out of them: thousands of fields that each show a long text would make more than fits in memory. */
export const MOST_WORDS = 100_000;
/** The objects whose shown text is part of the words of the paragraph they are in. */
const IN_WORDS: ReadonlySet<string | undefined> = new Set<DocObject['kind']>(['seq', 'ref', 'form', 'cite', 'si', 'field']);
/** What an object adds to the words of a paragraph it is in: the text a caption number, cross-reference, form field, citation, SI number or other field shows; nothing for any other. */
export function shownInText(o: DocObject | undefined, shown: string | undefined): string {
  if (!shown || !IN_WORDS.has(o?.kind)) return '';
  // (a caption number shown as nothing is one invisible character, which is no word)
  return shown.split('\u200b').join('');
}

/** A bookmark on a paragraph inside an object, with the paragraph it is shown at (the one holding the outermost object) and that paragraph's words. */
export interface InnerMark { name: string; para: number; text: string; at: InnerPlace }

/** Where inside an object a paragraph is: the object holding it (a table inside a cell is the inner table), its cell in a table, and which of the paragraphs there it is. */
export interface InnerPlace { id: number; cell?: { r: number; c: number }; para: number; /** For an object inside another, the outermost one and its cell: the one laid out on the pages. */ outer?: InnerPlace; /** The endnote it is in, for an object in one: it is on the note's page, not where the note's mark is. */ note?: number }

/** The page a paragraph of the text is on, or (`at`) the place inside an object in it: a table's row or a text box can be on a later page than its paragraph starts on. */
export interface PageOf {
  (para: number, at?: InnerPlace): string;
  /** Which page of the document that is, counted from its first (a page number can start again or be a Roman one); undefined when not known. */
  sheet?(para: number, at?: InnerPlace): number | undefined;
}
/** The page of each row of the tables and of each text box as laid out, by innerPageKey. */
export interface InnerPages extends ReadonlyMap<string, string> {
  /** Which page of the document each of them is on, counted from its first, and each paragraph of the text; and the text on each page. */
  sheets?: { inner: ReadonlyMap<string, number>; paras: readonly number[]; text?: PageText };
}
/** The same pages for a text with other paragraph numbers, `f` giving a list by the old ones as one by the new. */
export const withParas = (inner: InnerPages, f: (paras: readonly number[]) => number[]): InnerPages =>
  (inner.sheets ? Object.assign(new Map(inner), { sheets: { inner: inner.sheets.inner, paras: f(inner.sheets.paras) } }) : inner);
export const innerPageKey = (id: number, row?: number): string => (row === undefined ? String(id) : `${id}:${row}`);
/** An endnote's own page, at the end of the text: its key among them (one of its own, as a table in the note has its rows' pages). */
export const endnotePageKey = (id: number): string => `end:${id}`;
/** PageOf from each paragraph's page and the pages inside objects. */
export const pageOfPlace = (pages: readonly string[], inner?: InnerPages): PageOf => {
  // (a footnote has no page there: a table in one has its own; an endnote's is not that of the table its mark is in)
  const of = <T>(known: ReadonlyMap<string, T> | undefined, at?: InnerPlace): T | undefined => {
    const on = (x?: InnerPlace) => x && known?.get(innerPageKey(x.id, x.cell?.r));
    if (at?.note !== undefined) return on(at) ?? known?.get(endnotePageKey(at.note));
    return (at && !at.cell ? known?.get(endnotePageKey(at.id)) : undefined) ?? on(at?.outer) ?? on(at);
  };
  const sheets = inner?.sheets;
  return Object.assign((p: number, at?: InnerPlace) => of(inner, at) ?? pages[p] ?? '', { sheet: (p: number, at?: InnerPlace) => of(sheets?.inner, at) ?? sheets?.paras[p] });
};

/** The paragraph of a table's cell or a text box that an object is in (the innermost), or null for one in the text itself or a note. */
export function placeInside(objects: Record<number, DocObject>, id: number): InnerPlace | null {
  const paraOf = (runs: TextRun[]): number => {
    let para = 0;
    for (const r of runs) { if (r.obj === id) return para; para += paraCount(r.text) - 1; }
    return -1;
  };
  for (const [k, o] of Object.entries(objects)) {
    if (o?.kind === 'textbox') { const para = paraOf(o.runs); if (para >= 0) return { id: Number(k), para }; }
    if (o?.kind !== 'table') continue;
    for (const [r, row] of o.table.rows.entries()) for (const [c, cell] of row.entries()) { const para = paraOf(cell.runs); if (para >= 0) return { id: Number(k), cell: { r, c }, para }; }
  }
  return null;
}

/** Where each object inside another is, as its page is found (pageOfPlace): its table's cell, its text box or its note, and the outermost object round it. One in the text itself has none. */
export function innerPlaces(t: { runs: TextRun[]; objects: Record<number, DocObject> }): Map<number, InnerPlace> {
  const out = new Map<number, InnerPlace>(), seen = new Set<number>();
  // (without calling itself, each object once: a damaged file's table can hold itself)
  const stack: { id: number; outer?: InnerPlace; note?: number }[] = t.runs.flatMap((r) => (r.obj !== undefined ? [{ id: r.obj }] : []));
  while (stack.length) {
    const { id, outer, note } = stack.pop()!;
    const o = t.objects[id];
    if (seen.has(id) || (o?.kind !== 'table' && o?.kind !== 'textbox' && o?.kind !== 'note')) continue;
    seen.add(id);
    const inNote = o.kind === 'note' && o.end ? id : note;
    const body = (runs: TextRun[], cell?: { r: number; c: number }) => {
      const here: InnerPlace = { id, ...(cell ? { cell } : {}), para: 0, ...(outer ? { outer } : {}), ...(inNote !== undefined && inNote !== id ? { note: inNote } : {}) };
      for (const r of runs) if (r.obj !== undefined && !out.has(r.obj)) { out.set(r.obj, here); stack.push({ id: r.obj, outer: outer ?? here, note: inNote }); }
    };
    if (o.kind === 'table') o.table.rows.forEach((row, r) => row.forEach((cell, c) => body(cell.runs, { r, c })));
    else body(o.runs);
  }
  return out;
}

/** The bookmarks on paragraphs in table cells, text boxes and notes (also inside each other), in the order of the text. `gone` leaves out of their words the text a view doesn't show, and `shown` is what the objects in them show (a caption number's, a reference's). */
export function innerMarks(t: { runs: TextRun[]; objects: Record<number, DocObject> }, gone?: (r: TextRun) => boolean, shown?: Map<number, string>): InnerMark[] {
  const out: InnerMark[] = [];
  const seen = new Set<number>();
  const body = (runs: TextRun[], paras: (ParaStyle | undefined)[] | undefined, at: number, id: number, outer: InnerPlace | undefined, note: number | undefined, off: boolean, cell?: { r: number; c: number }) => {
    const here: InnerPlace = { id, ...(cell ? { cell } : {}), para: 0, ...(outer ? { outer } : {}), ...(note !== undefined && note !== id ? { note } : {}) };
    // (each paragraph's words, worked out only for a cell with marks; its marks as the walk reaches each paragraph, with any object in it after them)
    let texts: string[] | undefined;
    const words = (): string[] => {
      // (none in a table, text box or note that is left out itself)
      if (texts || off) return texts ?? [];
      texts = [''];
      for (const r of runs) {
        if (r.obj !== undefined) { if (!gone?.(r) && texts[texts.length - 1].length < MOST_WORDS) texts[texts.length - 1] += shownInText(t.objects[r.obj], shown?.get(r.obj)); continue; }
        const parts = r.text.split('\n');
        // (text a markup view leaves out, as deleted text in No Markup, is not part of the words; its paragraph breaks still count)
        texts[texts.length - 1] += gone?.(r) ? '' : parts[0];
        for (let i = 1; i < parts.length; i++) texts.push(gone?.(r) ? '' : parts[i]);
      }
      return texts;
    };
    const marks = (k: number) => { for (const name of paras?.[k]?.marks ?? []) out.push({ name, para: at, text: words()[k] ?? '', at: { ...here, para: k } }); };
    let k = 0;
    marks(0);
    for (const r of runs) {
      if (r.obj !== undefined) { visit(r.obj, at, off || !!gone?.(r), outer ?? { ...here, para: k }, note); continue; }
      for (let n = paraCount(r.text); n > 1; n--) marks(++k);
    }
    for (let i = k + 1; i < (paras?.length ?? 0); i++) marks(i);
  };
  const visit = (id: number, at: number, off: boolean, outer?: InnerPlace, note?: number) => {
    const o = t.objects[id];
    if (seen.has(id) || (o?.kind !== 'table' && o?.kind !== 'textbox' && o?.kind !== 'note')) return;
    seen.add(id);
    if (o.kind === 'table') o.table.rows.forEach((row, r) => row.forEach((cell, c) => body(cell.runs, cell.paras, at, id, outer, note, off, { r, c })));
    else body(o.runs, o.paras, at, id, outer, o.kind === 'note' && o.end ? id : note, off);
  };
  let para = 0;
  for (const r of t.runs) {
    if (r.obj !== undefined) visit(r.obj, para, !!gone?.(r));
    else para += paraCount(r.text) - 1;
  }
  return out;
}

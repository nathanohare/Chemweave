// A table is one character of its paragraph's text here, so text can stand beside it in the same
// paragraph (Backspace at the start of the line after a table joins them). Word, OpenDocument and
// RTF have tables only between paragraphs, so their writers work on a copy with such paragraphs
// split: the text before the table, the table, the text after it, as they are drawn here.

import type { ParaStyle, TextRun } from '../model';
import { fitParas, splitParagraphs } from '../text/paragraphs';
import { headingLinkPara } from './toc';
import { innerMapped } from './revisions';
import { markedInside } from './fields';
import { fieldTexts, styleOf, type DocObject, type DocText, type HeaderFooter, type HfBody } from './document';

type Objects = Record<number, DocObject | undefined>;
interface Split { runs: TextRun[]; paras: ParaStyle[]; /** Each paragraph's number before the split. */ from: number[]; /** Where the text (or the only table) of each paragraph is now, by its number before. */ at: Map<number, number> }

/** What a paragraph has once, at its start: it stays with the first part only. */
const AT_START = ['pageBreak', 'colBreak', 'section', 'clear', 'soft', 'marks', 'spaceBefore'] as const;
/** And what goes with its first text: the list number or bullet, the first line's indent and the marked entries. */
const AT_TEXT = ['xe', 'ta', 'wpx', 'startAt', 'restart', 'firstLine'] as const;

const without = (ps: ParaStyle, keys: readonly (keyof ParaStyle)[]): ParaStyle => {
  const out = { ...ps };
  for (const k of keys) delete out[k];
  return out;
};

/** The page or column break of a paragraph that starts with a table, in a paragraph 1 point high before it: a table has no break of its own in these files. */
function breakPara(ps: ParaStyle): ParaStyle {
  const { pageBreak, colBreak, section, cc } = ps;
  return { ...(pageBreak ? { pageBreak } : {}), ...(colBreak ? { colBreak } : {}), ...(section ? { section } : {}), ...(cc ? { cc } : {}), lineRule: 'exact', linePt: 1, spaceBefore: 0, spaceAfter: 0 };
}

/** Text with each table in a paragraph of its own; null when each is already. `body`: the document's own text, which has page and column breaks. */
function splitText(runs: TextRun[], paras: ParaStyle[] | undefined, objects: Objects, styles?: DocText['styles']): Split | null {
  const body = !!styles;
  const isTable = (r: TextRun) => r.obj !== undefined && objects[r.obj]?.kind === 'table';
  if (!runs.some(isTable)) return null;
  const lines = splitParagraphs(runs);
  // (one run can hold a table's character more than once)
  if (!lines.some((l) => l.some(isTable) && (l.length > 1 || l[0].text.length > 1))) return null;
  // each paragraph's own break, as it was
  const breaks: TextRun[] = [];
  for (const r of runs) for (let i = r.text.indexOf('\n'); i >= 0; i = r.text.indexOf('\n', i + 1)) breaks.push({ ...r, text: '\n' });
  const given = fitParas(paras, lines.length);
  const out: Split = { runs: [], paras: [], from: [], at: new Map() };
  lines.forEach((line, p) => {
    const parts: { runs: TextRun[]; table: boolean }[] = [];
    for (const r of line) {
      if (isTable(r)) for (const ch of r.text) parts.push({ runs: [{ ...r, text: ch }], table: true });
      else if (parts.length && !parts[parts.length - 1].table) parts[parts.length - 1].runs.push(r);
      else parts.push({ runs: [r], table: false });
    }
    if (!parts.length) parts.push({ runs: [], table: false });
    const ps = given[p];
    const firstText = parts.findIndex((x) => !x.table);
    // (a heading is its first text: the rest looks like it, but isn't another heading of its own, which the contents would list)
    const head = styles && parts.length > 1 && firstText >= 0 ? styleOf({ styles }, ps) : undefined;
    const broken = body && p > 0 && parts.length > 1 && parts[0].table && !!(ps.pageBreak || ps.colBreak);
    if (broken) { out.runs.push({ text: '\n' }); out.paras.push(breakPara(ps)); out.from.push(p); }
    parts.forEach((part, i) => {
      if (i > 0) {
        // (inserted or deleted with what is on both sides of it, so accepting or rejecting the change leaves no empty line)
        const a = parts[i - 1].runs[parts[i - 1].runs.length - 1], b = part.runs[0];
        // (and in the content control both are in)
        out.runs.push({ text: '\n', ...(a.rev && a.rev === b.rev ? { rev: a.rev } : {}), ...(a.cc && a.cc === b.cc ? { cc: a.cc } : {}) });
      }
      const rest = head?.outline && i > firstText ? head : undefined;
      for (const r of part.runs) out.runs.push(rest && !isTable(r) ? { ...r, font: r.font ?? rest.font, size: r.size ?? rest.size, color: r.color ?? rest.color } : r);
      let style = parts.length === 1 ? ps : i === 0 ? (broken ? without(ps, ['pageBreak', 'colBreak', 'section']) : { ...ps }) : without(ps, AT_START);
      if (parts.length > 1) {
        // (in a list the rest carries on the item, a table too, so the items after it count on)
        // (the first text is the item; with tables only, the first of them, so the items after it are still counted from it)
        if (i !== Math.max(0, firstText)) style = { ...without(style, AT_TEXT), ...(ps.list ? { cont: true } : {}) };
        if (i < parts.length - 1) delete style.spaceAfter;
      }
      if (i === Math.max(0, firstText)) out.at.set(p, out.paras.length);
      if (rest) style = without(style, ['style']);
      out.paras.push(style);
      out.from.push(p);
    });
    if (p < lines.length - 1) out.runs.push(breaks[p]);
  });
  return out;
}

/**
 * The document with every table in a paragraph of its own: in the text, headers and footers, and
 * (`inner`) table cells and text boxes, for a format whose writer puts tables in those. The document itself when there is nothing to split. `from` gives each
 * paragraph's number in the document given, for what is known by those (its page); `refs`: what each Reference field to a bookmark on
 * a paragraph split says, the whole paragraph's words, which are in several now, from `texts` (what the fields say in the document given, by the writer's pages and hidden text).
 */
export function tablesApart(t: DocText, inner: boolean, texts: () => Map<number, string> = () => fieldTexts(t)): { t: DocText; from?: number[]; refs?: Map<number, string> } {
  let changed = false;
  const body = <B extends { runs: TextRun[]; paras?: ParaStyle[] }>(b: B): B => {
    const s = splitText(b.runs, b.paras, t.objects);
    if (!s) return b;
    changed = true;
    return { ...b, runs: s.runs, paras: s.paras };
  };
  const hfOf = (hf: HeaderFooter): HeaderFooter => {
    if (!hf.bodies) return hf;
    const bodies = Object.entries(hf.bodies).map(([k, b]) => [k, b && body(b)] as [string, HfBody | undefined]);
    return bodies.some(([k, b]) => b !== hf.bodies![k as keyof typeof hf.bodies]) ? { ...hf, bodies: Object.fromEntries(bodies) } : hf;
  };
  const objects: Record<number, DocObject> = {};
  for (const [k, o] of Object.entries(t.objects)) {
    if (!inner) { objects[Number(k)] = o; continue; }
    if (o?.kind === 'textbox') objects[Number(k)] = body(o);
    else if (o?.kind === 'table') {
      const rows = o.table.rows.map((row) => { const cells = row.map(body); return cells.some((c, i) => c !== row[i]) ? cells : row; });
      objects[Number(k)] = rows.some((r, i) => r !== o.table.rows[i]) ? { ...o, table: { ...o.table, rows } } : o;
    } else objects[Number(k)] = o;
  }
  const hf = hfOf(t.hf);
  const s = splitText(t.runs, t.paras, t.objects, t.styles);
  const paras = (s?.paras ?? t.paras).map((p) => {
    const own = p.section?.hf && hfOf(p.section.hf);
    return own && own !== p.section!.hf ? { ...p, section: { ...p.section!, hf: own } } : p;
  });
  if (!s && !changed) return { t };
  const out = { ...t, runs: s?.runs ?? t.runs, paras, objects, hf };
  return { t: s ? headingLinksMoved(out, s.at) : out, ...(s ? { from: s.from, refs: refsToSplit(t, s.from, texts) } : {}) };
}

/** The document with its links to a heading by its place (#heading:N) going to where that heading's text is now (`at`, by its place before). */
function headingLinksMoved(t: DocText, at: ReadonlyMap<number, number>): DocText {
  const moved = (runs: TextRun[]): TextRun[] => (runs.some((r) => r.link?.startsWith('#heading:')) ? runs.map((r) => { const to = at.get(headingLinkPara(r.link)); return to === undefined ? r : { ...r, link: `#heading:${to}` }; }) : runs);
  const out = innerMapped(t, (x) => { const runs = moved(x.runs); return runs === x.runs ? x : { ...x, runs }; });
  const objects = Object.fromEntries(Object.entries(out.objects).map(([k, o]) => [k, o?.kind === 'table' && (o.table.title || o.table.notes) ? { ...o, table: { ...o.table, ...(o.table.title ? { title: moved(o.table.title) } : {}), ...(o.table.notes ? { notes: moved(o.table.notes) } : {}) } } : o]));
  return { ...out, runs: moved(out.runs), objects };
}

/** What each Reference field to a bookmark on a paragraph now in several (`from`) says in the document given. */
function refsToSplit(t: DocText, from: number[], texts: () => Map<number, string>): Map<number, string> {
  const marks = new Set<string>(), out = new Map<number, string>();
  from.forEach((p, i) => { if (i && p === from[i - 1]) for (const m of t.paras[p]?.marks ?? []) marks.add(m.toLowerCase()); });
  if (!marks.size) return out;
  const refs = new Map<string, number[]>();
  for (const [k, o] of Object.entries(t.objects)) if (o?.kind === 'field' && o.code === 'ref') { const m = (o.target ?? '').toLowerCase(), list = refs.get(m); if (list) list.push(Number(k)); else refs.set(m, [Number(k)]); }
  if (![...marks].some((m) => refs.has(m))) return out;
  // (and one to words that hold such a reference, however deep: the bookmarks whose paragraph each reference is in)
  // (the paragraph's bookmarks are one list for all the fields in it, gone through once: a paragraph can have tens of thousands of both)
  const around = new Map<number, (readonly string[])[]>(), seen = new Set<string>();
  const holds = (names: readonly string[] | undefined, runs: () => TextRun[]): void => {
    const own = (names ?? []).map((m) => m.toLowerCase()).filter((m) => refs.has(m) && !seen.has(m));
    if (!own.length) return;
    for (const m of own) seen.add(m);
    for (const r of runs()) if (r.obj !== undefined) { const at = around.get(r.obj); if (at) at.push(own); else around.set(r.obj, [own]); }
  };
  let lines: TextRun[][] | undefined;
  t.paras.forEach((p, i) => holds(p?.marks, () => (lines ??= splitParagraphs(t.runs))[i] ?? []));
  for (const m of markedInside(t)) holds([m.mark], () => m.runs);
  const ids: number[] = [], todo = [...marks], found = new Set(todo), through = new Set<readonly string[]>();
  for (let m = todo.pop(); m !== undefined; m = todo.pop()) for (const id of refs.get(m) ?? []) {
    ids.push(id);
    for (const own of around.get(id) ?? []) if (!through.has(own)) { through.add(own); for (const up of own) if (!found.has(up)) { found.add(up); todo.push(up); } }
  }
  const shown = texts();
  for (const id of ids) { const s = shown.get(id); if (s !== undefined) out.set(id, s); }
  return out;
}

/** Each paragraph's page after tablesApart. */
export const pagesApart = (pages: string[] | undefined, from: number[] | undefined): string[] | undefined => (pages && from ? from.map((p) => pages[p] ?? '') : pages);

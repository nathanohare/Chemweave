// Headers and footers as Word has them: a different first page (a title page's), different odd
// and even pages (the page number on the outside edge of a bound thesis), and headers with
// more than plain text: a logo, a table, formatted text and fields (from Word, or a picture
// added here). Plain headers stay three pieces of text (left, centre, right) and a page number;
// one with pictures or tables is kept as Word's paragraphs (a "body"), laid out and drawn on
// each page and saved back as it was.

import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import { maxOf } from '../io/min-max';
import { fieldText, pageNumberAs, type FieldObj } from './fields';
import { parseRev } from './revisions';
import type { PageOf } from './inner-objects';
import { styleOf, withHfFields, type DocObject, type DocText, type HeaderFooter, type HfBody, type HfKey, type HfZones, type NumberPlace } from './document';

export const HF_KEYS: HfKey[] = ['header', 'footer', 'firstHeader', 'firstFooter', 'evenHeader', 'evenFooter'];

const EMPTY: [string, string, string] = ['', '', ''];

/** Which header or footer a page shows: the first page's, an even page's, or the usual one. */
export function hfKeyFor(hf: HeaderFooter, kind: 'header' | 'footer', starts: boolean, n: number): HfKey {
  if (hf.firstPage && starts) return kind === 'header' ? 'firstHeader' : 'firstFooter';
  if (hf.oddEven && n % 2 === 0) return kind === 'header' ? 'evenHeader' : 'evenFooter';
  return kind;
}

/** Which header or footer a page shows: which of its section's, and the section it belongs to (a section linked to the one before shows that one's). */
export function hfOnPage(secs: readonly { linked?: boolean }[], p: { index: number; section: number; hf: HeaderFooter; starts?: boolean; n?: number }, kind: 'header' | 'footer'): { section: number; key: HfKey } {
  let section = p.section;
  while (section > 0 && secs[section]?.linked) section--;
  return { section, key: hfKeyFor(p.hf, kind, !!p.starts, p.n ?? p.index + 1) };
}

/**
 * A header or footer body without its page number fields: the other pages' one on a first page
 * that is only without its number (Number the First Page off), as such a page shows it here.
 */
export function withoutPageFields(body: HfBody, objects: Record<number, DocObject | undefined>): HfBody {
  return { ...body, runs: noPageRuns(body.runs, objects) };
}

/**
 * Whether a header or footer `first` read from a file is the other pages' one, `body`, without its page number:
 * a first page only without its number (Number the First Page off), as such a page is written, not one of its own.
 */
export function onlyWithoutNumber(first: HfBody, body: HfBody, objects: Record<number, DocObject | undefined>): boolean {
  // (one with a page number, in its text or in a table or text box in it, is not without it)
  if (noPageRuns(first.runs, objects).length !== first.runs.length || boxesWithoutPageFields({ objects } as Pick<DocText, 'objects'>, first).objects !== objects) return false;
  const text = (b: HfBody): string => { const paras = b.paras ?? []; return JSON.stringify(rt.plainText(rt.normalizeRuns(noPageRuns(b.runs, objects))).split('\n').map((_l, i) => paras[i] ?? {})); };
  const { paras: _a, ...x } = first, { paras: _b, ...y } = body;
  return text(first) === text(body) && contentKey(x, objects, true) === contentKey(y, objects, true);
}

/**
 * Text (a header, a table, anything with runs) as one string to compare it by, with what its objects are in
 * place of their numbers: each part of a file is read by itself, so the same picture or field in two of them
 * has a number of its own in each. `noPages`: without its page number fields. An object met again is
 * told by when it was first met, so the string is no longer than what the text holds.
 */
export function contentKey(x: unknown, objects: Record<number, DocObject | undefined>, noPages = false): string {
  const seen = new Map<number, number>();
  return JSON.stringify(x, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || !Array.isArray((v as { runs?: unknown }).runs)) return v;
    const all = (v as { runs: TextRun[] }).runs;
    // (the replacer goes on into the objects put in here, and so into the text of their cells and boxes)
    return { ...v, runs: rt.normalizeRuns(noPages ? noPageRuns(all, objects) : all).map((r) => {
      if (r.obj === undefined) return r;
      const at = seen.get(r.obj);
      if (at !== undefined) return { ...r, obj: at };
      seen.set(r.obj, seen.size);
      return { ...r, obj: objects[r.obj] ?? null };
    }) };
  }) ?? '';
}

const noPageRuns = (runs: TextRun[], objects: Record<number, DocObject | undefined>): TextRun[] =>
  runs.filter((r) => { const o = r.obj !== undefined ? objects[r.obj] : undefined; return !(o?.kind === 'field' && o.code === 'page'); });

/**
 * The document with the page number fields taken out of the tables and text boxes of a header or footer
 * `body` too (and of those inside them), for a file writer to write that first page's from; the same
 * document when they have none.
 */
export function boxesWithoutPageFields<T extends Pick<DocText, 'objects'>>(t: T, body: HfBody): T {
  let objects: DocText['objects'] | null = null;
  const seen = new Set<number>();
  const todo: number[] = [];
  const cut = <X extends { runs: TextRun[] }>(x: X): X => {
    for (const r of x.runs) if (r.obj !== undefined) todo.push(r.obj);
    const runs = noPageRuns(x.runs, t.objects);
    return runs.length === x.runs.length ? x : { ...x, runs };
  };
  cut(body);
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    const o = t.objects[id];
    if (seen.has(id) || (o?.kind !== 'table' && o?.kind !== 'textbox')) continue;
    seen.add(id);
    let now: DocObject = o;
    if (o.kind === 'textbox') now = cut(o);
    else {
      const rows = o.table.rows.map((row) => row.map(cut));
      if (rows.some((row, r) => row.some((c, i) => c !== o.table.rows[r][i]))) now = { ...o, table: { ...o.table, rows } };
    }
    if (now !== o) (objects ??= { ...t.objects })[id] = now;
  }
  return objects ? { ...t, objects } : t;
}

/** Header or footer, whichever page it is for. */
export const kindOf = (key: HfKey): 'header' | 'footer' => (/footer/i.test(key) ? 'footer' : 'header');

/** The plain text (left, centre, right) of a header or footer. */
export function zonesFor(hf: HeaderFooter, key: HfKey): [string, string, string] {
  const kind = kindOf(key);
  const set: HfZones | undefined = key.startsWith('first') ? hf.first : key.startsWith('even') ? hf.even : undefined;
  if (key === kind) return hf[kind];
  return set?.[kind] ?? EMPTY;
}

/** Where the page number goes on a page with this header or footer: the usual place, or on the other side on even pages. */
export function numbersFor(hf: HeaderFooter, key: HfKey): NumberPlace {
  if (!key.startsWith('even') || hf.numbers === 'none') return hf.numbers;
  return hf.numbers.endsWith('left') ? hf.numbers.replace('left', 'right') as NumberPlace : hf.numbers.endsWith('right') ? hf.numbers.replace('right', 'left') as NumberPlace : hf.numbers;
}

/** Every header and footer of a document: its own and each section's. */
export function allHf(t: Pick<DocText, 'hf'> & Partial<Pick<DocText, 'paras'>>): HeaderFooter[] {
  const out = [t.hf];
  for (const p of t.paras ?? []) if (p?.section?.hf) out.push(p.section.hf);
  return out;
}

/** The objects (pictures, tables, fields) the headers and footers hold. */
export function hfObjectIds(hfs: (HeaderFooter | undefined)[], objects: Record<number, DocObject>): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (runs: TextRun[]) => {
    for (const r of runs) {
      if (r.obj === undefined) continue;
      out.push(r.obj);
      if (seen.has(r.obj)) continue;
      seen.add(r.obj);
      const o = objects[r.obj];
      if (o?.kind === 'table') for (const row of o.table.rows) for (const c of row) add(c.runs);
    }
  };
  for (const hf of hfs) for (const b of Object.values(hf?.bodies ?? {})) if (b) add(b.runs);
  return out;
}

/**
 * What a field in a header or footer shows on a page: `num` is the page's number, `pages` how
 * many there are. `pageOf` gives the page a paragraph of the text is on (a bookmark's page, for
 * PAGEREF); `cache` holds what is worked out from the whole text, for every page of one layout;
 * `para` is the first paragraph of the page's text.
 */
/**
 * How many pages a document has as laid out: `pageCount` when given, else counted from where `pages` (each
 * paragraph's page label) changes, or a plain number's own value where a paragraph spans pages and so skips some,
 * whichever is more. Undefined when nothing says (not laid out). The page numbers are labels ("iii", "S-3"), so a
 * label that is no number counts only where it changes.
 */
export function pageTotalOf(pages: string[] | undefined, pageCount: number | undefined): number | undefined {
  if (pageCount !== undefined && Number.isFinite(pageCount)) return Math.max(1, pageCount);
  if (!pages) return undefined;
  return Math.max(1, pages.filter((x, i) => i === 0 || x !== pages[i - 1]).length, pages.length ? maxOf(pages.map((x) => Number(x) || 0)) : 0);
}

/**
 * The total (pageTotalOf) of a document less the paragraphs taken out of it on saving: `pages`, each paragraph's page
 * label with them there, and `from` and `held`, which of the paragraphs are left and which have text left (parasAfterCuts: one
 * whose text is joined to the paragraph before it is still on its page, but where a break in `paras` that is gone with the join, its own or another joined paragraph's, started that page). A page that none of them starts on is not counted. A label comes up again in a
 * section that starts its numbers over, so the pages are told apart by where the label changes.
 */
export function pagesLeft(pages: string[] | undefined, from: number[] | undefined, pageCount: number | undefined, held?: ReadonlySet<number>, paras?: readonly ParaStyle[]): number | undefined {
  const all = pageTotalOf(pages, pageCount);
  if (all === undefined || !pages || !from) return all;
  const left = new Set(from), kept = new Set<number>();
  // (`first`: the paragraph the page starts at; `run`: the last one left, which those after it that are not are joined to)
  let page = 0, first = 0, run = -1;
  const breaks = (p: ParaStyle | undefined) => !!p && (!!p.pageBreak || !!p.colBreak || (!!p.section && p.section.kind !== 'continuous'));
  pages.forEach((x, p) => {
    if (p && x !== pages[p - 1]) { page++; first = p; }
    if (left.has(p)) run = p;
    if (left.has(p) || (held?.has(p) && !(first > run && breaks(paras?.[first])))) kept.add(page);
  });
  return Math.max(1, all - (page + 1 - kept.size));
}

export function hfFieldText(o: FieldObj, t: Pick<DocText, 'runs' | 'paras' | 'props'> & Partial<Pick<DocText, 'objects' | 'hf'>>, num: string, pages: number, pageOf?: PageOf, cache?: { marks?: Map<string, number>; texts?: string[]; cells?: Map<string, string>; shown?: Map<number, string> }, para = 0, shown?: Map<number, string>, gone?: (r: TextRun) => boolean): string {
  if (o.code === 'page') return pageNumberAs(o, num);
  if (o.code === 'numpages') return pageNumberAs(o, String(Number.isFinite(pages) ? Math.max(1, pages) : 1));
  const doc = { runs: t.runs, paras: t.paras, objects: t.objects, hf: t.hf, props: t.props, shown, gone }, at = pageOf ?? (() => num);
  // (one that points at a bookmark: the words of one in a header or footer are what the fields there show too)
  if (o.target !== undefined && t.hf && t.objects) { const all = cache?.shown ?? withHfFields(doc, at, pages, true); if (cache) cache.shown = all; doc.shown = all; }
  // (`para`: the first paragraph on the page, which the header stands above, for "above" or "below")
  return fieldText(o, doc, para, at, pages, cache);
}

/**
 * A plain header or footer as a body: one paragraph with its left, centre and right text at a
 * centre and a right tab stop, and the page number (a PAGE field after `prefix`) in its place.
 */
export function bodyFromZones(zones: [string, string, string], numberAt: number, prefix: string, look: rt.RunStyle, width: number, pageField: () => number): HfBody {
  const runs: TextRun[] = [];
  for (let i = 0; i < 3; i++) {
    if (i > 0) runs.push({ ...look, text: '\t' });
    if (zones[i]) runs.push({ ...look, text: zones[i] });
    if (i === numberAt) {
      const lead = (zones[i] ? ' ' : '') + prefix;
      if (lead) runs.push({ ...look, text: lead });
      runs.push({ ...look, obj: pageField(), text: '￼' });
    }
  }
  const ps: ParaStyle = { spaceBefore: 0, spaceAfter: 0, tabs: [{ pos: width / 2, kind: 'center' }, { pos: width, kind: 'right' }] };
  return { runs: rt.normalizeRuns(runs.length ? runs : [{ ...look, text: '' }]), paras: [ps] };
}

/** Is there nothing in a body: no text, picture or table, nor a bookmark (one that starts with _ is a program's own, which nothing shows)? */
export const bodyEmpty = (b: HfBody | undefined): boolean => !b || !(b.runs.some((r) => r.obj !== undefined || r.text.trim()) || b.paras?.some((p) => p?.marks?.some((m) => !m.startsWith('_'))));

/**
 * A body with a run (a picture) put in at the start of its first line's left, centre or right
 * part (the text after its first or second tab), adding tabs to reach it.
 */
export function insertInZone(body: HfBody, zone: number, run: TextRun): HfBody {
  let runs = body.runs;
  let text = rt.plainText(runs);
  let end = text.indexOf('\n');
  if (end < 0) end = text.length;
  const tabs = [...text.slice(0, end)].filter((c) => c === '\t').length;
  if (tabs < zone) {
    // (the look only: not a figure, tracked change, comment, link or inline content control of the text it follows)
    const plain = runs.length ? rt.lookOnly(rt.styleOf(runs[runs.length - 1])) : {};
    runs = [...rt.sliceRuns(runs, 0, end), { ...plain, text: '\t'.repeat(zone - tabs) }, ...rt.sliceRuns(runs, end, text.length)];
    text = rt.plainText(runs);
  }
  let at = 0;
  for (let k = 0; k < zone; k++) at = text.indexOf('\t', at) + 1;
  return { ...body, runs: rt.normalizeRuns([...rt.sliceRuns(runs, 0, at), run, ...rt.sliceRuns(runs, at, text.length)]) };
}

/** The size a plain header or footer's text has with Normal at `normal` points: 10 pt at most, unless a file has it at Normal's own (`fullSize`). */
export const plainSize = (normal: number, hf?: Pick<HeaderFooter, 'fullSize'>): number => (hf?.fullSize ? normal : Math.min(10, normal));

/**
 * Whether text of `size` points in a file's header or footer is at Normal's own size (true) or at the
 * 10 pt plain ones have here (false); null when it is neither, undefined when the two are the same.
 */
export function sizeKind(size: number, normal: number): boolean | null | undefined {
  const near = (n: number) => Math.abs(size - n) <= 0.25;
  const small = plainSize(normal);
  return near(small) ? (Math.abs(normal - small) <= 0.25 ? undefined : false) : near(normal) ? true : null;
}

/**
 * The headers and footers of a section share one size (HeaderFooter.fullSize): takes that of each plain one
 * read, in turn, and says whether it agrees with those before it (one that doesn't keeps its paragraphs).
 */
export class OneSize {
  constructor(public full?: boolean) {}
  takes(full: boolean | undefined): boolean {
    this.full ??= full;
    return full === undefined || full === this.full;
  }
}

/** The look of a plain header or footer's text: the Normal style's font, at plainSize (as drawHeaderFooter draws it). */
export function plainLook(t: Pick<DocText, 'styles'>, hf?: Pick<HeaderFooter, 'fullSize'>): rt.RunStyle {
  const N = styleOf(t, undefined);
  return { font: N.font, size: plainSize(N.size, hf) };
}

/** Where a plain header or footer puts the page number (0 left, 1 centre, 2 right), or -1 when it shows none. */
export function numberZone(hf: HeaderFooter, key: HfKey): number {
  const kind = kindOf(key);
  const numbers = numbersFor(hf, key);
  if (numbers === 'none' || !numbers.startsWith(kind)) return -1;
  // a first page of its own shows its number only when the first page is numbered
  if (key.startsWith('first') && !hf.onFirst) return -1;
  return ['left', 'center', 'right'].indexOf(numbers.split('-')[1]);
}

/**
 * A plain header or footer as Word's paragraphs, to type into on the page: its left, centre and
 * right text at the tab stops and its page number (a PAGE field `newField` makes) in its place.
 */
export function zonesAsBody(t: Pick<DocText, 'styles'>, hf: HeaderFooter, key: HfKey, textW: number, newField: () => number): HfBody {
  return bodyFromZones(zonesFor(hf, key), numberZone(hf, key), hf.prefix ?? '', plainLook(t, hf), textW, newField);
}

/**
 * A header or footer typed into on the page, back as plain text (left, centre and right, and the
 * page number's place) when that is all it is: one line in the plain look, at most two tabs, and
 * at most one page number, at the end of its part after the page numbers' prefix. Null when it
 * holds more (formatting, pictures, more lines) and stays as Word's paragraphs.
 */
export function bodyAsZones(body: HfBody, t: Pick<DocText, 'styles' | 'objects'>, hf: HeaderFooter, key: HfKey, textW: number): HeaderFooter | null {
  const look = plainLook(t, hf);
  const text = rt.plainText(body.runs);
  if (text.includes('\n')) return null;
  // the paragraph as a plain one is: no spacing, a centre and a right tab stop
  const plain = bodyFromZones(['', '', ''], -1, '', look, textW, () => 0).paras?.[0];
  // (tabs without the plain header's tab stops line up elsewhere)
  if (!body.paras?.length && text.includes('\t')) return null;
  if (body.paras?.length) {
    const { tabs, spaceBefore, spaceAfter, ...rest } = body.paras[0];
    if (spaceBefore || spaceAfter || Object.values(rest).some((v) => v !== undefined)) return null;
    if (JSON.stringify(tabs ?? []) !== JSON.stringify(plain?.tabs ?? [])) return null;
  }
  for (const r of body.runs) {
    const { text: _x, obj: _o, ...style } = r;
    if (JSON.stringify(Object.entries(style).filter(([, v]) => v !== undefined).sort()) !== JSON.stringify(Object.entries(look).sort())) return null;
  }
  const parts: string[] = ['', '', ''];
  let zone = 0, field = -1;
  for (const r of body.runs) {
    if (r.obj !== undefined) {
      const o = t.objects[r.obj];
      // (a page number with a format of its own, PAGE \* roman: a plain header's has the document's)
      if (o?.kind !== 'field' || o.code !== 'page' || o.instr || field >= 0) return null;
      field = zone;
      continue;
    }
    for (const ch of r.text) {
      if (ch === '\t') { zone++; if (zone > 2) return null; continue; }
      // text after the page number in its part
      if (field === zone) return null;
      parts[zone] += ch;
    }
  }
  const prefix = hf.prefix ?? '';
  if (field >= 0) {
    const p = parts[field];
    if (!p.endsWith(prefix)) return null;
    const before = p.slice(0, p.length - prefix.length);
    // "Title S" + page: the part's own text, a space, then the prefix
    if (before && !before.endsWith(' ')) return null;
    parts[field] = before.replace(/ $/, '');
  }
  const kind = kindOf(key);
  const zones = parts as [string, string, string];
  const out: HeaderFooter = { ...hf };
  if (key === kind) {
    out[kind] = zones;
    if (field !== numberZone(hf, key)) {
      // the page number moved, came or went: only where the other part (header or footer) doesn't show it
      if (field >= 0) {
        if (hf.numbers !== 'none' && !hf.numbers.startsWith(kind)) return null;
        out.numbers = `${kind}-${['left', 'center', 'right'][field]}` as NumberPlace;
      } else out.numbers = 'none';
    }
  } else {
    if (field !== numberZone(hf, key)) return null;
    const set = key.startsWith('first') ? 'first' : 'even';
    const z: HfZones = hf[set] ?? { header: ['', '', ''], footer: ['', '', ''] };
    out[set] = { ...z, [kind]: zones };
  }
  const bodies = { ...hf.bodies };
  delete bodies[key];
  if (Object.keys(bodies).length) out.bodies = bodies; else delete out.bodies;
  return out;
}

/**
 * Fields whose text stays as it is while the document is worked on (its properties, the day it
 * was made), so plain text may show it. Every other one changes (with the day, the save, the
 * pages, the place on the page, the bookmarked text, the file's name; a Word field kept as Word's,
 * such as a running title's STYLEREF or SECTIONPAGES): as plain text it would stop changing.
 */
const STAYS = new Set(['createdate', 'author', 'title', 'subject', 'keywords', 'company', 'hidden']);

/** Which part (0 left, 1 center, 2 right) a body's text starts in. */
function firstZone(body: HfBody): number {
  // (one paragraph centered or right-aligned with no tabs: its text is the center or right part)
  const align = body.paras?.[0]?.align;
  // (a tab deleted with Track Changes on is not one of its tabs)
  const tabbed = body.runs.some((r) => r.obj === undefined && r.text.includes('\t') && !(r.rev && parseRev(r.rev)?.kind === 'del'));
  return tabbed ? 0 : align === 'center' ? 1 : align === 'right' ? 2 : 0;
}

/** Which part of a body its (first) page number is in, or -1 for none, as plainHf reads it. */
function fieldZone(body: HfBody, objects: Record<number, DocObject>): number {
  let zone = firstZone(body);
  for (const r of body.runs) {
    if (r.rev && parseRev(r.rev)?.kind === 'del') continue;
    const o = r.obj !== undefined ? objects[r.obj] : undefined;
    if (o?.kind === 'field' && o.code === 'page') return zone;
    if (r.obj === undefined) zone = Math.min(2, zone + r.text.split('\t').length - 1);
  }
  return -1;
}

/**
 * The settings of `hf` whose page number place (one for the whole section, and whether the first
 * page has its number) puts each header's and footer's number where it shows now, worked out from
 * all of them together. Null when no one setting does: a page would lose its number, gain one or
 * have it moved.
 */
function numbersPlaced(hf: HeaderFooter, t: Pick<DocText, 'objects'>): HeaderFooter | null {
  // the headers and footers pages show, and any other that is to be made plain
  const keys = HF_KEYS.filter((k) => hf.bodies?.[k] || (k.startsWith('first') ? hf.firstPage : k.startsWith('even') ? hf.oddEven : true));
  const now = new Map(keys.map((k) => { const b = hf.bodies?.[k]; return [k, b ? fieldZone(b, t.objects) : numberZone(hf, k)] as const; }));
  const fits = (h: HeaderFooter) => keys.every((k) => numberZone(h, k) === now.get(k));
  const places: NumberPlace[] = [hf.numbers, 'none', ...(['header', 'footer'] as const).flatMap((k) => (['left', 'center', 'right'] as const).map((z) => `${k}-${z}` as NumberPlace))];
  for (const numbers of places) {
    // (the first page's own number is turned on or off only where it has a header and footer of its own)
    for (const onFirst of hf.firstPage ? [hf.onFirst, !hf.onFirst] : [hf.onFirst]) {
      const h = { ...hf, numbers, onFirst };
      if (fits(h)) return h;
    }
  }
  return null;
}

/**
 * Header & Footer ▸ Plain Text: every header and footer of `hf` as plain left, centre and right
 * text, its pictures, tables and formatting taken out but its text kept (also text typed into a
 * header that holds a picture, which is kept only in its body), a field such as the title or
 * author as the text it shows, and its page number where it was. Text a tracked change deleted is
 * left out. Null when plain text can't keep what one of them shows: a field whose text changes
 * (a date, the number of pages, "above" or "below", a bookmark's text, the file's name), text
 * after the page number in its part, two page numbers, a second line (or text after a third tab:
 * plain text has one line of three parts), or page numbers in places that no one setting gives
 * (numbersPlaced).
 */
export function plainHf(hf: HeaderFooter, t: Pick<DocText, 'styles' | 'objects' | 'runs' | 'paras' | 'props'>, textW: number): HeaderFooter | null {
  const placed = numbersPlaced(hf, t);
  if (!placed) return null;
  let out: HeaderFooter = placed;
  for (const key of HF_KEYS) {
    const body = out.bodies?.[key];
    if (!body) continue;
    // as it is, when it is plain already (the page number may have moved)
    const exact = bodyAsZones(body, t, out, key, textW);
    if (exact) { out = exact; continue; }
    const parts = ['', '', ''];
    let zone = firstZone(body), field = -1;
    // (past the one line of three parts: a new paragraph, or a tab after the right part)
    let past = false;
    const prefix = out.prefix ?? '';
    for (const r of body.runs) {
      // (text deleted with Track Changes on isn't the header's text)
      if (r.rev && parseRev(r.rev)?.kind === 'del') continue;
      if (r.obj !== undefined) {
        const o = t.objects[r.obj];
        // (pictures, structures and the like are what is taken out)
        if (o?.kind !== 'field') continue;
        if (past) return null;
        if (o.code === 'page') {
          if (field >= 0) return null;
          field = zone;
          // (the text put before a page number goes with it: the prefix at the start or after a space,
          // not the end of a word, "JACS" before a page number with the prefix S)
          const p = parts[zone];
          const cut = prefix && p.endsWith(prefix) && (p.length === prefix.length || /\s$/.test(p.slice(0, p.length - prefix.length)));
          parts[zone] = (cut ? p.slice(0, p.length - prefix.length) : p).replace(/ $/, '');
          continue;
        }
        if (!STAYS.has(o.code)) return null;
        if (field === zone) return null;
        parts[zone] += hfFieldText(o, t, '1', 1);
        continue;
      }
      for (const ch of r.text) {
        if (ch === '\t' && zone < 2) { zone++; continue; }
        if (ch === '\n' || ch === '\t') { past = true; continue; }
        if (past && ch.trim()) return null;
        // (text after the page number in its part: the plain header puts the number last)
        if (field === zone && ch.trim()) return null;
        parts[zone] += ch;
      }
    }
    const zones = parts.map((x) => x.replace(/\s+/g, ' ').trim()) as [string, string, string];
    const kind = kindOf(key);
    if (key === kind) {
      out = { ...out, [kind]: zones };
    } else {
      const set = key.startsWith('first') ? 'first' : 'even';
      const z: HfZones = out[set] ?? { header: ['', '', ''], footer: ['', '', ''] };
      out = { ...out, [set]: { ...z, [kind]: zones } };
    }
    const bodies = { ...out.bodies };
    delete bodies[key];
    if (Object.keys(bodies).length) out.bodies = bodies; else delete out.bodies;
  }
  delete out.bodies;
  return out;
}

/** A ready-made header or footer (Header ▾ and Footer ▾): its left, centre and right text ({title} and {author} from Insert ▸ Quick Parts ▸ Document Properties…) and where the page number goes (-1: none). */
export interface HfPreset { kind: 'header' | 'footer'; name: string; zones: [string, string, string]; number: number; prefix?: string }

export const HF_PRESETS: HfPreset[] = [
  { kind: 'header', name: 'Blank', zones: ['', '', ''], number: -1 },
  { kind: 'header', name: 'Three Columns', zones: ['[Type here]', '[Type here]', '[Type here]'], number: -1 },
  { kind: 'header', name: 'Title and Author', zones: ['{title}', '', '{author}'], number: -1 },
  { kind: 'header', name: 'Title and Page Number', zones: ['{title}', '', ''], number: 2 },
  { kind: 'header', name: 'Supporting Information', zones: ['{author}', '', 'Supporting Information'], number: -1 },
  { kind: 'footer', name: 'Blank', zones: ['', '', ''], number: -1 },
  { kind: 'footer', name: 'Three Columns', zones: ['[Type here]', '[Type here]', '[Type here]'], number: -1 },
  { kind: 'footer', name: 'Page Number', zones: ['', '', ''], number: 1, prefix: '' },
  { kind: 'footer', name: 'Page Number, Right', zones: ['', '', ''], number: 2, prefix: '' },
  { kind: 'footer', name: 'Supporting Information Pages (S1, S2…)', zones: ['', '', ''], number: 1, prefix: 'S' },
];

/** A small picture of a ready-made header or footer for its menu: a page's top or bottom, with grey bars where its text goes and the number in the accent color. */
export function hfPresetPicture(pr: HfPreset): string {
  const W = 46, H = 20, y = pr.kind === 'header' ? 5 : 14;
  const bars = pr.zones.map((z, i) => {
    const num = pr.number === i;
    if (!z && !num) return '';
    const w = num ? (pr.prefix ? 7 : 4) : z.startsWith('[') ? 9 : 11;
    const x = i === 0 ? 5 : i === 1 ? W / 2 - w / 2 : W - 5 - w;
    return `<rect x="${x}" y="${y - 1.25}" width="${w}" height="2.5" rx="1" fill="${num ? 'currentColor' : '#9aa0aa'}"/>`;
  }).join('');
  const page = pr.kind === 'header' ? `<path d="M1.5 ${H} V2.5 a1 1 0 0 1 1-1 H${W - 2.5} a1 1 0 0 1 1 1 V${H}" fill="#fff" stroke="#9aa0aa"/>` : `<path d="M1.5 0 V${H - 2.5} a1 1 0 0 0 1 1 H${W - 2.5} a1 1 0 0 0 1-1 V0" fill="#fff" stroke="#9aa0aa"/>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${page}${bars}</svg>`;
}

// References in a presentation: the deck's own reference list (kept in its PowerPoint file, as a
// document keeps its list in its Word file), the reference lines the app writes at the foot of
// the slides that show them (ticked slide by slide, like the slide number and footer), and the
// References slide, which lists them all and keeps itself up to date.
//
// Slide lines use a short form by default, as chemistry talks print them: the journal, year,
// volume and first page in the journal style's own look ("J. Am. Chem. Soc. 2020, 142, 1234."),
// with the first author in front, or the style's full entry, as the person picks.

import { citeFormat, preferredStyle, type CiteFormat } from '../document/cite-styles';
import { bibLabel, cleanRef, findDuplicate, formatReference, newRefId, normaliseDoi, type CiteStyle, type Piece, type Reference } from '../document/references';
import { widePieces } from '../text/layout';

/** How each reference is written on a slide: the short form, the first author and the short form, or the style's full entry. */
export type RefForm = 'short' | 'author' | 'full';
/** Numbers in front of the lines: none, 1, 2… on each slide, or each reference's number in the deck (as the References slide numbers it). */
export type RefNumbering = 'none' | 'slide' | 'deck';
/** Where on the slide the lines go. */
export type RefPlace = 'bottom-left' | 'bottom-centre' | 'bottom-right' | 'top-right';

export interface RefLook {
  form: RefForm;
  numbering: RefNumbering;
  place: RefPlace;
  /** Size of the lines, in points (made smaller when they would take too much of the slide). */
  size: number;
  /** Their colour; the master's footer colour when not set. */
  color?: string;
}

export const REF_FORMS: Record<RefForm, string> = {
  short: 'Journal, year, volume, page',
  author: 'First author, then journal, year, volume, page',
  full: 'Full reference (the citation style\'s entry)',
};
export const REF_NUMBERINGS: Record<RefNumbering, string> = {
  none: 'No numbers',
  slide: 'Numbered on each slide (1, 2, 3…)',
  deck: 'Numbered through the presentation (as on the References slide)',
};
export const REF_PLACES: Record<RefPlace, string> = {
  'bottom-left': 'Bottom left', 'bottom-centre': 'Bottom center', 'bottom-right': 'Bottom right', 'top-right': 'Top right',
};

export const defaultRefLook = (): RefLook => ({ form: 'short', numbering: 'none', place: 'bottom-left', size: 10 });

/** A presentation's references: the list, its citation style (with any details changed), and how the slide lines look. */
export interface DeckRefs {
  list: Reference[];
  style?: CiteStyle;
  options?: Partial<CiteFormat>;
  look?: Partial<RefLook>;
  /** Zotero's preferences for the presentation (citing with Zotero, zotero-deck.ts): its style and settings. */
  zoteroPrefs?: string;
}

/**
 * What Zotero last set on a slide's references (citing with Zotero): its citation's id and code,
 * the citation's text and each item's details (page and so on), kept while the slide shows the
 * references it did then (`for`, their ids joined by spaces).
 */
export interface SlideZotero { id?: string; code?: string; text?: string; for?: string; items?: Record<string, Record<string, unknown>> }

/** Zotero's bibliography on the References slide: its code, and its entries while they are for the references listed (`for`). */
export interface ListZotero { code: string; entries?: { label: string; pieces: Piece[] }[]; for?: string }

/** What the References slide lists: the references shown on slides (in the order they first appear) or every reference in the list. */
export interface RefListSpec { which: 'shown' | 'all'; /** Zotero's bibliography, when Zotero keeps it. */ zotero?: ListZotero }

/** What a slide says about references: which it shows, its own look (Apply rather than Apply to All), whether it is the References slide, and Zotero's citation. */
export interface SlideRefs { refs?: string[]; refLook?: Partial<RefLook>; refList?: RefListSpec; zotero?: SlideZotero }

/** The look of the lines on a slide: the deck's, with the slide's own changes. */
export function refLook(d: DeckRefs | undefined, own?: Partial<RefLook>): RefLook {
  return cleanLook({ ...defaultRefLook(), ...(d?.look ?? {}), ...(own ?? {}) });
}

/** The citation style the deck's references are written in (the person's own style until one is chosen). */
export function deckFormat(d: DeckRefs | undefined): CiteFormat {
  if (d?.style) return citeFormat(d.style, d.options);
  const p = preferredStyle();
  return citeFormat(p.style, p.options);
}

const FORMS = new Set<RefForm>(['short', 'author', 'full']);
const NUMBERINGS = new Set<RefNumbering>(['none', 'slide', 'deck']);
const PLACES = new Set<RefPlace>(['bottom-left', 'bottom-centre', 'bottom-right', 'top-right']);

/** A look with every value of the right kind (anything wrong from a damaged file falls back to the default). */
export function cleanLook(l: Partial<Record<keyof RefLook, unknown>>): RefLook {
  const d = defaultRefLook();
  const size = Number(l.size);
  return {
    form: FORMS.has(l.form as RefForm) ? (l.form as RefForm) : d.form,
    numbering: NUMBERINGS.has(l.numbering as RefNumbering) ? (l.numbering as RefNumbering) : d.numbering,
    place: PLACES.has(l.place as RefPlace) ? (l.place as RefPlace) : d.place,
    size: Number.isFinite(size) && size >= 4 && size <= 72 ? size : d.size,
    ...(typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color) ? { color: l.color } : {}),
  };
}

/** The changes from the default look only (what is saved). */
export function lookChanges(l: Partial<RefLook>): Partial<RefLook> {
  const d = defaultRefLook() as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.entries(cleanLook(l)).filter(([k, v]) => k in l && d[k] !== v)) as Partial<RefLook>;
}

/**
 * A slide's own look read from a file: every value it names that is of the right kind, kept even
 * when it is the default (the slide's look is its differences from the presentation's, and the
 * presentation's may not be the default). `color: ''` is the slide saying "no color" over the
 * presentation's (written by slideRefsTag, as a missing value does not survive a file).
 */
export function slideLookChanges(l: Partial<Record<keyof RefLook, unknown>>): Partial<RefLook> {
  const clean = cleanLook(l) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ['form', 'numbering', 'place', 'size', 'color'] as const) {
    if (!(k in l)) continue;
    if (k === 'color') { if (l.color === '' || l.color === null || l.color === undefined) out.color = undefined; else if (clean.color === l.color) out.color = l.color; continue; }
    if (clean[k] === (k === 'size' ? Number(l[k]) : l[k])) out[k] = clean[k];
  }
  return out as Partial<RefLook>;
}

/** A deck's references read from a file: every reference tidied, ids made unique. */
export function cleanDeckRefs(raw: unknown): DeckRefs | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const list = (Array.isArray(r.list) ? r.list : []).filter((x) => x && typeof x === 'object').map((x) => cleanRef(x as Partial<Record<keyof Reference, unknown>>))
    .filter((x) => !seen.has(x.id) && !!seen.add(x.id));
  const out: DeckRefs = { list };
  if (typeof r.style === 'string') out.style = r.style;
  if (r.options && typeof r.options === 'object') out.options = r.options as Partial<CiteFormat>;
  if (r.look && typeof r.look === 'object') {
    const look = lookChanges(r.look as Partial<RefLook>);
    if (Object.keys(look).length) out.look = look;
  }
  if (typeof r.zoteroPrefs === 'string' && r.zoteroPrefs) out.zoteroPrefs = r.zoteroPrefs;
  return out;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Zotero's say on a slide, read from a file (strings and plain objects only). */
function cleanZotero(raw: unknown): SlideZotero | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: SlideZotero = {};
  for (const k of ['id', 'code', 'text', 'for'] as const) { const v = str(r[k]); if (v !== undefined) out[k] = v; }
  if (r.items && typeof r.items === 'object' && !Array.isArray(r.items)) out.items = r.items as Record<string, Record<string, unknown>>;
  return Object.keys(out).length ? out : undefined;
}

/** Zotero's bibliography on the References slide, read from a file. */
function cleanListZotero(raw: unknown): ListZotero | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const code = str(r.code);
  if (!code) return undefined;
  const entries = Array.isArray(r.entries) ? r.entries.filter((e) => e && typeof e === 'object').map((e) => {
    const x = e as Record<string, unknown>;
    const pieces = (Array.isArray(x.pieces) ? x.pieces : []).filter((p) => p && typeof p === 'object' && typeof (p as Piece).text === 'string')
      .map((p) => { const q = p as Piece; return { text: q.text, ...(q.italic ? { italic: true } : {}), ...(q.bold ? { bold: true } : {}) }; });
    return { label: str(x.label) ?? '', pieces };
  }) : undefined;
  return { code, ...(entries ? { entries } : {}), ...(str(r.for) !== undefined ? { for: str(r.for) } : {}) };
}

/** A slide's references read from a file (ids only of strings, a look of the right kind). */
export function cleanSlideRefs(raw: unknown): SlideRefs {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: SlideRefs = {};
  const ids = Array.isArray(r.refs) ? [...new Set(r.refs.filter((x): x is string => typeof x === 'string'))] : [];
  if (ids.length) out.refs = ids;
  if (r.refLook && typeof r.refLook === 'object') {
    const look = slideLookChanges(r.refLook as Partial<RefLook>);
    if (Object.keys(look).length) out.refLook = look;
  }
  if (r.refList && typeof r.refList === 'object') {
    const l = r.refList as { which?: unknown; zotero?: unknown };
    const z = cleanListZotero(l.zotero);
    out.refList = { which: l.which === 'all' ? 'all' : 'shown', ...(z ? { zotero: z } : {}) };
  }
  const z = cleanZotero(r.zotero);
  if (z) out.zotero = z;
  return out;
}

/** The slide's own say as saved in its tag, or null when it has none. */
export function slideRefsTag(s: SlideRefs): string | null {
  const out: SlideRefs = {};
  if (s.refs?.length) out.refs = s.refs;
  // (no color of its own over the presentation's color is written as an empty one: nothing survives as a missing value)
  if (s.refLook && Object.keys(s.refLook).length) out.refLook = 'color' in s.refLook && !s.refLook.color ? { ...s.refLook, color: '' } : s.refLook;
  if (s.refList) out.refList = { which: s.refList.which, ...(s.refList.zotero ? { zotero: s.refList.zotero } : {}) };
  if (s.zotero && Object.keys(s.zotero).length) out.zotero = s.zotero;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

/**
 * A reference as a slide line writes it. The short form is the style's own entry with the
 * authors and title left out and the first page only ("J. Am. Chem. Soc. 2020, 142, 1234.");
 * `author` puts the first author (and et al.) in front, as the style writes names; `full` is the
 * style's whole entry (or its typed-over text).
 */
export function slideRefPieces(r: Reference, form: RefForm, f: CiteFormat): Piece[] {
  if (form === 'full') return r.typed !== undefined ? [{ text: r.typed }] : formatReference(r, f);
  const short: CiteFormat = { ...f, title: false, firstPageOnly: true, issue: false, doi: f.doi === 'never' ? 'never' : 'no-pages' };
  if (form === 'author') return formatReference(r, { ...short, etAlOver: 1, etAlShow: 1 });
  // a book or thesis has no journal: its title stays
  return formatReference({ ...r, authors: [], note: '' }, short);
}

/** A line of the reference block: its number as the style labels it (or none) and its text. */
export interface RefEntry { id: string; label: string; pieces: Piece[] }

/** What a slide draws: its lines (or the References slide's list), in a look. */
export interface RefBlock { entries: RefEntry[]; look: RefLook; /** The References slide: its list, in the body of the slide. */ list?: true }

interface SlideLike extends SlideRefs { hidden?: boolean }

/**
 * Each reference's number through the presentation: in the order the slides first show them
 * (hidden slides too, as the References slide lists what the file holds), then, when `all`,
 * the rest in list order. References no longer in the list are left out.
 */
export function deckNumbers(d: DeckRefs | undefined, slides: SlideLike[], all = false): Map<string, number> {
  const known = new Set((d?.list ?? []).map((r) => r.id));
  const out = new Map<string, number>();
  for (const s of slides) for (const id of s.refs ?? []) if (known.has(id) && !out.has(id)) out.set(id, out.size + 1);
  if (all) for (const r of d?.list ?? []) if (!out.has(r.id)) out.set(r.id, out.size + 1);
  return out;
}

/**
 * Each reference's number on slide `i`, as its lines number them (1, 2… on the slide, or the
 * number through the presentation), for citations in its text; empty when the lines aren't numbered.
 */
export function slideCiteNumbers(d: DeckRefs | undefined, slides: SlideLike[], i: number): Map<string, number> {
  const s = slides[i];
  const out = new Map<string, number>();
  if (!s?.refs?.length || !d?.list.length) return out;
  const look = refLook(d, s.refLook);
  if (look.numbering === 'none') return out;
  const known = new Set(d.list.map((r) => r.id));
  const nums = look.numbering === 'deck' ? deckNumbers(d, slides) : null;
  for (const id of s.refs) {
    if (!known.has(id)) continue;
    const n = nums ? nums.get(id) : out.size + 1;
    if (n !== undefined) out.set(id, n);
  }
  return out;
}

/** The lines slide `i` shows, or null when it shows none. */
export function slideRefBlock(d: DeckRefs | undefined, slides: SlideLike[], i: number): RefBlock | null {
  const s = slides[i];
  if (!s || !d?.list.length) return null;
  if (s.refList) return refsSlideBlock(d, slides, s.refList);
  if (!s.refs?.length) return null;
  const byId = new Map(d.list.map((r) => [r.id, r]));
  const look = refLook(d, s.refLook);
  const f = deckFormat(d);
  const nums = look.numbering === 'deck' ? deckNumbers(d, slides) : null;
  const entries: RefEntry[] = [];
  for (const id of s.refs) {
    const r = byId.get(id);
    if (!r) continue;
    const n = look.numbering === 'slide' ? entries.length + 1 : nums?.get(id);
    entries.push({ id, label: n !== undefined && look.numbering !== 'none' ? bibLabel(n, f) : '', pieces: slideRefPieces(r, look.form, f) });
  }
  return entries.length ? { entries, look } : null;
}

/**
 * The References slide's list: every reference shown on the slides, in the order they first
 * appear (or every reference in the list), each the style's full entry, numbered as the slide
 * lines are when they are numbered through the presentation.
 */
export function refsSlideBlock(d: DeckRefs | undefined, slides: SlideLike[], spec: RefListSpec): RefBlock | null {
  if (!d) return null;
  const look = refLook(d);
  const f = deckFormat(d);
  const nums = deckNumbers(d, slides, spec.which === 'all');
  const byId = new Map(d.list.map((r) => [r.id, r]));
  // Zotero's bibliography, while it lists what the slide lists
  const order = [...nums.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const z = spec.zotero;
  if (z?.entries && z.for === order.join(' ')) {
    return { entries: z.entries.map((e, i) => ({ id: order[i] ?? `zotero-${i}`, label: e.label, pieces: e.pieces })), look: { ...look, size: 16 }, list: true };
  }
  const entries = [...nums.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]): RefEntry => {
    const r = byId.get(id)!;
    return { id, label: look.numbering === 'none' ? '' : bibLabel(n, f), pieces: slideRefPieces(r, 'full', f) };
  });
  return { entries, look: { ...look, size: 16 }, list: true };
}

/** A piece of a laid-out line: its text, look and where it starts (from the line's left end). */
export interface LaidPiece { text: string; italic?: boolean; bold?: boolean; x: number }
/** A laid-out line; `first`: the first line of its reference. */
export interface LaidLine { pieces: LaidPiece[]; width: number; first?: true }

/** The width of text in the lines' font, italic or bold. */
export type Measure = (text: string, size: number, italic: boolean, bold: boolean) => number;

/**
 * The entries broken into lines no wider than `width` (at word boundaries; a word longer than
 * the width gets a line of its own; a word can run on through pieces of different looks, as a bold
 * year and the comma after it do). Each entry starts a new line, after its label and a space;
 * the lines after an entry's first are indented to line up with its text.
 */
export function layoutEntries(entries: RefEntry[], width: number, size: number, measure: Measure): LaidLine[] {
  const lines: LaidLine[] = [];
  for (const e of entries) {
    const label = e.label ? e.label + ' ' : '';
    const indent = label ? measure(label, size, false, false) : 0;
    let cur: LaidLine = { pieces: label ? [{ text: label, x: 0 }] : [], width: indent, first: true };
    const push = (word: Piece[]) => {
      const widths = word.map((p) => measure(p.text, size, !!p.italic, !!p.bold));
      const w = widths.reduce((sum, x) => sum + x, 0);
      const blank = word.every((p) => !p.text.trim());
      if (!blank && cur.width + w > width && cur.pieces.some((p) => p.text.trim()) && cur.width > indent) {
        lines.push(trimLine(cur, size, measure));
        cur = { pieces: [], width: indent };
      }
      if (blank && cur.width <= indent) return; // no space at the start of a line
      word.forEach((p, k) => {
        const last = cur.pieces[cur.pieces.length - 1];
        if (last && !!last.italic === !!p.italic && !!last.bold === !!p.bold) last.text += p.text;
        else cur.pieces.push({ text: p.text, ...(p.italic ? { italic: true } : {}), ...(p.bold ? { bold: true } : {}), x: cur.width });
        cur.width += widths[k];
      });
    };
    let word: Piece[] = [];
    for (const p of e.pieces) for (const text of p.text.split(/(\s+)/)) {
      if (!text) continue;
      if (text.trim()) {
        // (Chinese and Japanese text breaks between its characters too)
        widePieces(text).forEach((t, k) => { if (k) { push(word); word = []; } word.push({ ...p, text: t }); });
        continue;
      }
      if (word.length) push(word);
      word = [];
      push([{ ...p, text }]);
    }
    if (word.length) push(word);
    lines.push(trimLine(cur, size, measure));
  }
  return lines;
}

/** A line without the space at its end (and so no wider than its words, for lining it up at the right or in the middle). */
function trimLine(l: LaidLine, size: number, measure: Measure): LaidLine {
  const last = l.pieces[l.pieces.length - 1];
  if (last && /\s$/.test(last.text)) {
    last.text = last.text.trimEnd();
    l.width = last.x + measure(last.text, size, !!last.italic, !!last.bold);
  }
  return l;
}

/** The space the lines may take: across the slide (`x`, `w`) above `bottom`, or below `top` at the top right. */
export interface RefArea { x: number; w: number; top: number; bottom: number; align: 'left' | 'center' | 'right'; fromTop: boolean }

/**
 * Where the reference lines go on a slide `w` × `h` points: in from the edges as the footer is,
 * above the row of slide number, footer and date (`rowTop`, their top) when the slide shows
 * any of them, else near the bottom edge.
 */
export function refArea(place: RefPlace, w: number, h: number, rowTop: number | null): RefArea {
  const mx = 0.05 * w;
  const bottom = rowTop ?? h - 0.03 * h;
  switch (place) {
    case 'bottom-centre': return { x: 0.1 * w, w: 0.8 * w, top: 0.6 * h, bottom, align: 'center', fromTop: false };
    case 'bottom-right': return { x: 0.35 * w, w: 0.6 * w, top: 0.6 * h, bottom, align: 'right', fromTop: false };
    case 'top-right': return { x: 0.5 * w, w: 0.5 * w - mx, top: 0.03 * h, bottom: 0.4 * h, align: 'right', fromTop: true };
    default: return { x: mx, w: 0.75 * w, top: 0.6 * h, bottom, align: 'left', fromTop: false };
  }
}

/** Line height for a size of text. */
export const lineGap = (size: number): number => size * 1.2;

/**
 * The lines laid out to fit `height`: at the look's size, or smaller (not below 6 points, or
 * 8 on the References slide) until they fit.
 */
export function fitEntries(entries: RefEntry[], width: number, height: number, size: number, measure: Measure, min = 6): { lines: LaidLine[]; size: number } {
  let s = size;
  let lines = layoutEntries(entries, width, s, measure);
  while (lines.length * lineGap(s) > height && s > min) {
    s = Math.max(min, s - 0.5);
    lines = layoutEntries(entries, width, s, measure);
  }
  return { lines, size: s };
}

// ---------------------------------------------------------------- copying between files

/** Whether two references with no title or DOI (one id in two versions of a file) are one work, a detail of it corrected: by the same authors in the same journal, with at most one of year, volume and pages changed. */
function untitledKin(x: Reference, r: Reference): boolean {
  const key = (t: string) => t.trim().toLowerCase(), who = (y: Reference) => key(y.authors.join('; '));
  return !!who(x) && !!key(x.journal) && who(x) === who(r) && key(x.journal) === key(r.journal) && (['year', 'volume', 'pages'] as const).filter((k) => key(x[k]) !== key(r[k])).length <= 1;
}

/**
 * References copied into a list (independent copies): those already in it (the same DOI, or the
 * same title and year) are not added again, and each new one gets an id the list doesn't use.
 * `ids` maps each copied reference's id to its id in the list (the one already there or the new copy).
 * With `update` (another version of the same file: Compare's Accept), one already there (or one
 * under the same id with the same DOI or title, its year or DOI corrected, or all the same with neither) takes the
 * copied one's details (a corrected year, say), keeping its id and its link to a library item; those
 * are in `updated`. `theirs`: every reference of that version, when `from` is only some of them (one slide's at a time).
 */
export function mergeReferences(into: Reference[], from: Reference[], update = false, theirs: Reference[] = from): { list: Reference[]; added: Reference[]; ids: Map<string, string>; updated: Reference[] } {
  const list = into.slice();
  const added: Reference[] = [];
  const updated: Reference[] = [];
  const ids = new Map<string, string>();
  const matched = new Set<string>();
  const taken = new Set(list.map((r) => r.id));
  const details = (x: Reference) => { const { id: _id, live: _live, ...rest } = x; return JSON.stringify(rest, Object.keys(rest).sort()); };
  for (const raw of from) {
    const r = cleanRef(structuredClone(raw));
    // (another version of the same file: a reference under the same id with the same DOI or title
    // is the same one, its year or DOI corrected)
    const sameId = update ? list.find((x) => x.id === r.id) : undefined;
    const kin = (x: Reference) => (!!x.doi && !!r.doi && normaliseDoi(x.doi).toLowerCase() === normaliseDoi(r.doi).toLowerCase())
      || (!!r.title.trim() && x.title.trim().toLowerCase() === r.title.trim().toLowerCase())
      || (!x.doi && !r.doi && !x.title.trim() && !r.title.trim() && untitledKin(x, r));
    const same = findDuplicate(list, r) ?? (sameId && (kin(sameId) || details(cleanRef(structuredClone(sameId))) === details(r)) ? sameId : null)
      // (one with no title or DOI that an earlier slide of that version brought in under another id)
      ?? (update && !r.doi && !r.title.trim() ? list.find((x) => !x.doi && !x.title.trim() && details(cleanRef(structuredClone(x))) === details(r)) ?? null : null);
    if (same) {
      ids.set(raw.id, same.id);
      // (two of the other version's that are one reference here: the one under its own id corrects it, else the first)
      const second = raw.id !== same.id && (matched.has(same.id) || theirs.some((x) => x.id === same.id && !!findDuplicate([x], r)));
      matched.add(same.id);
      if (update && !second && details(cleanRef(structuredClone(same))) !== details(r)) {
        const { live: _live, ...mine } = r;
        const now: Reference = { ...mine, id: same.id, ...(same.live ? { live: same.live } : {}) };
        list[list.indexOf(same)] = now;
        const was = updated.findIndex((x) => x.id === now.id);
        if (was >= 0) updated[was] = now; else updated.push(now);
      }
      continue;
    }
    if (taken.has(r.id)) r.id = newRefId(taken);
    taken.add(r.id);
    list.push(r);
    added.push(r);
    matched.add(r.id);
    ids.set(raw.id, r.id);
  }
  return { list, added, ids, updated };
}

// ---------------------------------------------------------------- formatted references as text

/**
 * References as text runs (Insert > Reference on a canvas or slide): each written in the form
 * picked, with the style's italics and bold, one per line, numbered when asked (in the style's
 * labels: (1), [1], 1.).
 */
export function referenceRuns(refs: Reference[], form: RefForm, f: CiteFormat, numbered: boolean): { text: string; italic?: true; bold?: true }[] {
  const out: { text: string; italic?: true; bold?: true }[] = [];
  refs.forEach((r, k) => {
    if (k) out.push({ text: '\n' });
    if (numbered) out.push({ text: `${bibLabel(k + 1, f)} ` });
    for (const p of slideRefPieces(r, form, f)) out.push({ text: p.text, ...(p.italic ? { italic: true as const } : {}), ...(p.bold ? { bold: true as const } : {}) });
  });
  return out;
}

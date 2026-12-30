// A document's sections, as in Word: a section break before a paragraph starts a new section,
// on a new page (Next Page, or the next even or odd page) or on the same page (Continuous).
// Each section has its own paper, margins and columns, its own header and footer (or the one
// before's: Link to Previous), its own page numbering (carried on, or started again, in 1, 2, 3
// or i, ii, iii) and its own line numbers. The first section's settings are the document's own
// (its page, header and footer); each later one's are kept on the paragraph that starts it, so
// they move with the text as it is edited.

import type { ParaStyle } from '../model';
import * as rt from '../richtext';
import { continuesLine, fitParas, paraCount, reorderedParas } from '../text/paragraphs';
import { HF_KEYS, contentKey } from './hf-bodies';
import { noteLabel, type BreakKind, type DocObject, type DocText, type HeaderFooter, type HfBody, type HfZones, type LineNumbers, type PageBorder, type PageNumFormat, type PageSetup, type SectionBreak } from './document';

/** A section as laid out: its paragraphs and its settings, with those it takes from the section before filled in. */
export interface Section {
  index: number;
  /** Its first paragraph, and the one after its last. */
  first: number;
  end: number;
  /** How it starts (the first section: on the first page). */
  kind: BreakKind;
  page: PageSetup;
  hf: HeaderFooter;
  /** Its header and footer are the section before's (Word's Link to Previous). */
  linked: boolean;
  /** A linked section's own Different First Page (see SectionBreak.titlePg). */
  titlePg?: boolean;
  /** A linked section's own Number the First Page (see SectionBreak.firstNumber). */
  firstNumber?: boolean;
  /** Its own page border, or null for none, where it isn't the document's (see SectionBreak.pageBorder). */
  ownBorder?: PageBorder | null;
  /** The border round its pages: its own, or the document's. */
  border: PageBorder | null;
  /** Its first page's number when numbering starts again here (always for the first section). */
  restart?: number;
  format: PageNumFormat;
  lines?: LineNumbers;
}

/** The names of the section breaks, as Word's Layout > Breaks lists them. */
export const BREAK_NAMES: Record<BreakKind, string> = { nextPage: 'Next Page', continuous: 'Continuous', evenPage: 'Even Page', oddPage: 'Odd Page' };

/** The document's sections, in order (always at least one). */
export function sectionsOf(t: Pick<DocText, 'runs' | 'paras' | 'page' | 'hf'> & Partial<Pick<DocText, 'numFormat' | 'lineNumbers' | 'pageBorder'>>): Section[] {
  const n = paraCount(rt.plainText(t.runs));
  const out: Section[] = [{
    index: 0, first: 0, end: n, kind: 'nextPage', page: t.page, hf: t.hf, linked: false,
    restart: t.hf.start ?? 1, format: t.numFormat ?? 'decimal', lines: t.lineNumbers, border: t.pageBorder ?? null,
  }];
  // the header and footer linked sections show: the last section's with its own (Word links each to the one before, through to it)
  let owner = t.hf;
  for (let p = 1; p < n; p++) {
    const s = t.paras[p]?.section;
    if (!s) continue;
    const prev = out[out.length - 1];
    if (s.hf) owner = s.hf;
    prev.end = p;
    const titlePg = !s.hf ? s.titlePg : undefined, firstNumber = !s.hf ? s.firstNumber : undefined;
    out.push({
      index: out.length, first: p, end: n, kind: s.kind, page: s.page ?? prev.page, hf: s.hf ?? linkedHf(owner, titlePg, firstNumber), linked: !s.hf,
      restart: s.restart, format: s.format ?? 'decimal', lines: s.lines,
      ...(titlePg !== undefined ? { titlePg } : {}),
      ...(firstNumber !== undefined ? { firstNumber } : {}),
      ...(s.pageBorder !== undefined ? { ownBorder: s.pageBorder } : {}),
      border: s.pageBorder !== undefined ? s.pageBorder : t.pageBorder ?? null,
    });
  }
  return out;
}

/**
 * Paragraph settings after paragraphs were moved (`order` gives each one's old place), with the
 * section breaks left where they were: a section starts at the same paragraph place as before, as
 * Word keeps a section's start where it is (and as Sort does). Without this a break moved to the
 * first paragraph would be lost (the first section's settings are the document's).
 * `alone`: the old places of paragraphs no line goes on from or into (ownParagraph).
 */
export function sectionsInPlace(was: ParaStyle[], order: number[], alone: (p: number) => boolean = () => false): ParaStyle[] {
  const moved = reorderedParas(was, order);
  // (a section never starts inside a paragraph: a break that would come at one of its lines after a line
  // break goes before the paragraph, or after it where it is the first or another section starts there.
  // There are at least as many places as breaks, so none is lost)
  const inside = (k: number) => order[k - 1] === order[k] - 1 && !alone(order[k]) && !alone(order[k] - 1) && continuesLine(was[order[k] - 1], was[order[k]]);
  const places: number[] = [];
  for (let k = 1; k < order.length; k++) if (!inside(k)) places.push(k);
  const breaks: number[] = [];
  for (let i = 1; i < was.length; i++) if (was[i]?.section) breaks.push(i);
  const at = new Map<number, ParaStyle['section']>();
  let next = 0;
  breaks.forEach((i, j) => {
    const left = breaks.length - j;
    while (next + left < places.length && places[next + 1] <= i) next++;
    at.set(places[next++] ?? i, was[i].section);
  });
  return moved.map((p, i) => {
    const s = at.get(i);
    if (p?.section === s) return p;
    const { section: _s, ...rest } = p ?? {};
    return s ? { ...rest, section: s } : rest;
  });
}

/** Whether a header and footer give the section's first page its own (Word's titlePg): Different First Page, or a first page without its number. */
export function hasTitlePg(hf: HeaderFooter): boolean {
  return !!hf.firstPage || (hf.numbers !== 'none' && !hf.onFirst);
}

/**
 * The header and footer of a section linked to the ones before, `owner` the header and footer of
 * the last of them with its own, with its own Different First Page (`titlePg`, left out: the
 * owner's). Without it, its first page shows the usual header and footer, page number and all;
 * with it, the owner's first page header and footer (which Word keeps even where the owner has no
 * first page of its own), or none where there are none. `firstNumber`: the section's own Number
 * the First Page, over what that gives.
 */
export function linkedHf(owner: HeaderFooter, titlePg?: boolean, firstNumber?: boolean): HeaderFooter {
  const hf = linkedFirstPage(owner, titlePg);
  return firstNumber === undefined || firstNumber === hf.onFirst ? hf : { ...hf, onFirst: firstNumber };
}

function linkedFirstPage(owner: HeaderFooter, titlePg?: boolean): HeaderFooter {
  if (titlePg === undefined) return owner;
  if (!titlePg) {
    if (!hasTitlePg(owner)) return owner;
    const { firstPage: _f, ...rest } = owner;
    return { ...rest, onFirst: true };
  }
  // (an owner whose first page only leaves off its number has no first page header of its own: the linked section's first page shows the owner's kept one, or none)
  if (owner.firstPage) return owner;
  return { ...owner, firstPage: true, first: owner.first ?? { header: ['', '', ''], footer: ['', '', ''] }, onFirst: false };
}

/** Do two headers and footers show the same (a setting left out and one that is off are the same)? With `objects`, the same picture or field read twice from a file is the same too. */
export function sameHf(a: HeaderFooter, b: HeaderFooter, objects?: Record<number, DocObject | undefined>): boolean {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof HeaderFooter>;
  return [...keys].every((k) => a[k] === b[k] || (!a[k] && !b[k]) || (k === 'bodies' ? sameBodies(a.bodies, b.bodies, objects) : JSON.stringify(a[k]) === JSON.stringify(b[k])));
}

/** The bodies compared one by one: thousands of sections of a file go on with the same long header, which is not gone through for each. */
function sameBodies(a: HeaderFooter['bodies'], b: HeaderFooter['bodies'], objects?: Record<number, DocObject | undefined>): boolean {
  if (!a || !b) return false;
  return HF_KEYS.every((k) => {
    const x = a[k], y = b[k];
    if (x === y) return true;
    if (!x || !y) return false;
    // (the two of a file are asked about many times over, for each section and each way that it may go on with the other)
    const met = objects && compared.get(x)?.get(y);
    if (met && met.objects === objects) return met.same;
    const same = textLength(x) === textLength(y) && (JSON.stringify(x) === JSON.stringify(y) || (!!objects && contentKey(x, objects) === contentKey(y, objects)));
    if (objects) {
      let to = compared.get(x);
      if (!to) compared.set(x, to = new WeakMap());
      to.set(y, { objects, same });
    }
    return same;
  });
}
/** What each body read from a file was compared with. */
const compared = new WeakMap<HfBody, WeakMap<HfBody, { objects: Record<number, DocObject | undefined>; same: boolean }>>();
const textLength = (b: HfBody): number => b.runs.reduce((n, r) => n + r.text.length, 0);

/** Whether a header and footer have text or anything else of their own for a first page (Word keeps it with Different First Page off too). */
export const hasFirst = (hf: HeaderFooter): boolean =>
  !!hf.bodies?.firstHeader || !!hf.bodies?.firstFooter || [...(hf.first?.header ?? []), ...(hf.first?.footer ?? [])].some(Boolean);

/** The first page settings of a section linked to the one before that shows its first page as `hf` does: with one of its own, or only without its number. */
export const firstPageOf = (hf: HeaderFooter): { titlePg: boolean; firstNumber?: boolean } =>
  ({ titlePg: !!hf.firstPage, ...(!hf.firstPage && hasTitlePg(hf) ? { firstNumber: false } : {}) });

/**
 * How a section linked to `owner` shows `hf`: the Different First Page and Number the First Page
 * that say so (the ones given first, when they do), or null where a linked section can't. `file`:
 * `hf` is as a Word or RTF file has it, which leaves out what the section doesn't show; its `objects`.
 */
export function asLinked(owner: HeaderFooter, hf: HeaderFooter, titlePg?: boolean, firstNumber?: boolean, file?: Record<number, DocObject | undefined>): { titlePg?: boolean; firstNumber?: boolean } | null {
  // (its first page's number is the section's, not its header and footer's; the owner's first page header and
  // footer, kept without Different First Page, are not something the section shows; nor is a number there is none of)
  const shown = (h: HeaderFooter): HeaderFooter => {
    const out = { ...h, start: owner.start, onFirst: h.numbers === 'none' || h.onFirst };
    if (h.firstPage || hasFirst(hf)) return out;
    delete out.first;
    if (out.bodies) {
      const { firstHeader: _h, firstFooter: _f, ...rest } = out.bodies;
      if (Object.keys(rest).length) out.bodies = rest; else delete out.bodies;
    }
    return out;
  };
  const tries: [boolean | undefined, boolean | undefined][] = [[titlePg, firstNumber]];
  // (from a file, one that says it has no first page of its own before one that says nothing: it stays without
  // when the section before is given one, as Word's does)
  for (const n of [undefined, true, false]) for (const t of file ? [titlePg, false, undefined, true] : [titlePg, undefined, true, false]) tries.push([t, n]);
  // (the one that says all of it first)
  const same = [(h: HeaderFooter) => sameHf(h, { ...hf, start: owner.start }, file), (h: HeaderFooter) => sameHf(shown(h), shown(hf), file)];
  for (const is of file ? same : same.slice(0, 1)) for (const [t, n] of tries) {
    if (is(linkedHf(owner, t, n))) return { ...(t !== undefined ? { titlePg: t } : {}), ...(n !== undefined ? { firstNumber: n } : {}) };
  }
  return null;
}

/**
 * A section of a Word or RTF file with no header or footer of its own, linked to `owner`: its first
 * page shows the last first page header and footer written before it, those of a section that looks
 * like `last` (the owner, or a linked one between them with only a first page of its own).
 */
export function linkedInFile(owner: HeaderFooter, last: HeaderFooter, titlePg: boolean, objects: Record<number, DocObject | undefined>): { titlePg?: boolean; firstNumber?: boolean } {
  return (titlePg && hasTitlePg(last) ? asLinked(owner, last, true, undefined, objects) : null) ?? { titlePg };
}

/**
 * The header and footer `owner` of a file's section whose first page goes only without its number, with the
 * first page header and footer that `hf`, a section after it with only those of its own, has: kept from
 * before, which the file has room for only where a section shows it. Null where `owner` can't have kept them.
 */
export function withKeptFirst(owner: HeaderFooter, hf: HeaderFooter): HeaderFooter | null {
  if (owner.firstPage || !hasTitlePg(owner) || hasFirst(owner) || !hf.firstPage || !hasFirst(hf)) return null;
  const { firstHeader, firstFooter } = hf.bodies ?? {};
  return { ...owner, ...(hf.first ? { first: hf.first } : {}), ...(firstHeader || firstFooter ? { bodies: { ...owner.bodies, ...(firstHeader ? { firstHeader } : {}), ...(firstFooter ? { firstFooter } : {}) } } : {}) };
}

/**
 * Whether a linked section's first page needs a header and footer written for it alone in a Word
 * or RTF file, which has no number on the first page to turn on or off apart from its text: where
 * the first page it is linked to (the owner's, or one written for a section between them) shows
 * something else there.
 */
export function ownFirstPage(secs: Section[], sec: Section): boolean {
  if (!sec.linked || !hasTitlePg(sec.hf)) return false;
  let own = false;
  const at = secs.slice(0, sec.index).reverse().find((s) => !s.linked)!;
  for (const s of secs.slice(at.index + 1, sec.index + 1)) {
    if (own || !hasTitlePg(s.hf)) continue;
    const a = at.hf, h = s.hf;
    own = a.firstPage ? !h.firstPage || (h.numbers !== 'none' && h.onFirst !== a.onFirst)
      : hasTitlePg(a) ? !!h.firstPage
        : !h.firstPage || (h.numbers !== 'none' && h.onFirst);
  }
  return own;
}

/** The section a paragraph is in. */
export function sectionAt(secs: Section[], para: number): Section {
  let at = secs[0];
  for (const s of secs) if (s.first <= para) at = s;
  return at;
}

/** Which section each paragraph is in (by index). */
export function sectionOfParas(secs: Section[]): number[] {
  const out: number[] = [];
  for (const s of secs) for (let p = s.first; p < s.end; p++) out[p] = s.index;
  return out;
}

/** What can be changed about a section (`restart: undefined` makes its numbers carry on from the section before). */
export type SectionPatch = Partial<Pick<Section, 'kind' | 'page' | 'hf' | 'linked' | 'restart' | 'format' | 'lines' | 'titlePg' | 'firstNumber' | 'ownBorder'>>;

/** The section break that gives a section (after the first) these settings. */
function breakOf(s: Section): SectionBreak {
  const out: SectionBreak = { kind: s.kind, page: s.page };
  if (!s.linked) out.hf = s.hf;
  else {
    if (s.titlePg !== undefined) out.titlePg = s.titlePg;
    if (s.firstNumber !== undefined) out.firstNumber = s.firstNumber;
  }
  if (s.ownBorder !== undefined) out.pageBorder = s.ownBorder;
  if (s.restart !== undefined) out.restart = s.restart;
  if (s.format !== 'decimal') out.format = s.format;
  if (s.lines) out.lines = s.lines;
  return out;
}

/** Different First Page turned on or off in a section: only there, and one linked to the section before stays linked, as in Word. */
export const differentFirstPage = (s: Section, on: boolean): SectionPatch =>
  s.linked ? { titlePg: on } : { hf: { ...s.hf, firstPage: on || undefined, first: s.hf.first ?? blankZones() } };

/** Number the First Page turned on or off in a section: only there, and one linked to the section before stays linked. */
export const numberFirstPage = (s: Section, on: boolean): SectionPatch => (s.linked ? { firstNumber: on } : { hf: { ...s.hf, onFirst: on } });

const blankZones = (): HfZones => ({ header: ['', '', ''], footer: ['', '', ''] });

/** Whether a document has Different Odd & Even Pages: one setting for every section, as in Word (on where any section has it). */
export const hasOddEven = (t: Pick<DocText, 'hf' | 'paras'>): boolean => !!t.hf.oddEven || t.paras.some((p) => !!p?.section?.hf?.oddEven);

/** Different Odd & Even Pages turned on or off in every section, as in Word (sections linked to the one before stay linked). */
export function setOddEven(t: DocText, on: boolean): DocText {
  let out = t;
  for (const s of sectionsOf(t)) if (!s.linked) out = changeSection(out, s.index, { hf: { ...s.hf, oddEven: on || undefined, even: s.hf.even ?? blankZones() } });
  return out;
}

/** A section changed. The first section's settings are the document's own page, header and footer. */
export function changeSection(t: DocText, index: number, patch: SectionPatch): DocText {
  const secs = sectionsOf(t);
  const s = secs[index];
  if (!s) return t;
  const next: Section = { ...s, ...patch };
  // a header or footer typed into while linked is the section's own from then on
  if (patch.hf && !('linked' in patch)) next.linked = false;
  if (index === 0) {
    const out: DocText = { ...t, page: next.page, hf: next.restart !== undefined ? { ...next.hf, start: next.restart } : next.hf };
    // (the first section's border is the document's)
    if ('ownBorder' in patch) { if (patch.ownBorder) out.pageBorder = patch.ownBorder; else delete out.pageBorder; }
    if (next.format !== 'decimal') out.numFormat = next.format; else delete out.numFormat;
    if (next.lines) out.lineNumbers = next.lines; else delete out.lineNumbers;
    return out;
  }
  const paras = fitParas(t.paras, paraCount(rt.plainText(t.runs)));
  paras[s.first] = { ...paras[s.first], section: breakOf(next) };
  return { ...t, paras };
}

/** Every section changed the same way (Page Setup's Apply to: Whole document). */
export function changeAllSections(t: DocText, patch: (s: Section) => SectionPatch): DocText {
  let out = t;
  for (const s of sectionsOf(t)) out = changeSection(out, s.index, patch(sectionsOf(out)[s.index]));
  return out;
}

/**
 * The section break a new section starts with, after the section `s`: the same page setup,
 * page number format and line numbers (as Word copies them), its header and footer linked to
 * the one before, first page and all, its numbers carrying on.
 */
export function newBreak(s: Section, kind: BreakKind): SectionBreak {
  const out: SectionBreak = {
    kind, page: s.page, ...firstPageOf(s.hf),
    ...(s.linked && s.titlePg !== undefined ? { titlePg: s.titlePg } : {}), ...(s.linked && s.firstNumber !== undefined ? { firstNumber: s.firstNumber } : {}),
  };
  if (s.ownBorder !== undefined) out.pageBorder = s.ownBorder;
  if (s.format !== 'decimal') out.format = s.format;
  if (s.lines) out.lines = s.lines;
  return out;
}

/** A page's number written in a format: 4, iv, IV, d, D. */
export function pageNumText(n: number, fmt: PageNumFormat): string {
  if (fmt === 'decimal' || n < 1) return String(n);
  return noteLabel(n, fmt);
}

/** The page sizes of two setups match (so a Continuous break can stay on the same page). */
export function samePaper(a: Pick<PageSetup, 'w' | 'h'>, b: Pick<PageSetup, 'w' | 'h'>): boolean {
  return Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

/** The paragraphs that start a section on a new page: every break but a Continuous one onto the same paper. */
export function sectionPageStarts(t: Pick<DocText, 'runs' | 'paras' | 'page' | 'hf'>): ReadonlySet<number> {
  const secs = sectionsOf(t);
  return new Set(secs.flatMap((s, i) => (i && (s.kind !== 'continuous' || !samePaper(s.page, secs[i - 1].page)) ? [s.first] : [])));
}

/** The document with each Continuous break that starts a page anyway, onto other paper, as a Next Page one, for a file that has no Continuous sections of its own. */
export function pagedSections<T extends Pick<DocText, 'runs' | 'paras' | 'page' | 'hf'>>(t: T): T {
  if (!t.paras.some((p) => p?.section?.kind === 'continuous' && p.section.page)) return t;
  const starts = sectionPageStarts(t);
  return { ...t, paras: t.paras.map((p, i) => (p?.section?.kind === 'continuous' && starts.has(i) ? { ...p, section: { ...p.section, kind: 'nextPage' as const } } : p)) };
}

/** The document with Start a New Column off where the paragraph starts a new page as well: it starts at the page's first column here, and a file's column break would take it to the second. */
export function atFirstColumn<T extends Pick<DocText, 'runs' | 'paras' | 'page' | 'hf'>>(t: T): T {
  if (!t.paras.some((p) => p?.colBreak)) return t;
  const starts = sectionPageStarts(t), both = (p: ParaStyle | undefined, i: number): boolean => !!p?.colBreak && (!!p.pageBreak || starts.has(i));
  return t.paras.some(both) ? { ...t, paras: t.paras.map((p, i) => (both(p, i) ? { ...p, colBreak: undefined } : p)) } : t;
}

/** A paragraph style with its section break taken off. */
export function withoutSection(ps: ParaStyle): ParaStyle {
  const { section: _s, ...rest } = ps;
  return rest;
}

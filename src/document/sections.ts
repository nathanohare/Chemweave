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
import { noteLabel, type BreakKind, type DocText, type HeaderFooter, type LineNumbers, type PageBorder, type PageNumFormat, type PageSetup, type SectionBreak } from './document';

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
    const titlePg = !s.hf ? s.titlePg : undefined;
    out.push({
      index: out.length, first: p, end: n, kind: s.kind, page: s.page ?? prev.page, hf: s.hf ?? linkedHf(owner, titlePg), linked: !s.hf,
      restart: s.restart, format: s.format ?? 'decimal', lines: s.lines,
      ...(titlePg !== undefined ? { titlePg } : {}),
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
 */
export function sectionsInPlace(was: ParaStyle[], order: number[]): ParaStyle[] {
  const moved = reorderedParas(was, order);
  // (a section never starts inside a paragraph: a break that would come at one of its lines after a line
  // break goes before the paragraph, or after it where it is the first or another section starts there.
  // There are at least as many places as breaks, so none is lost)
  const inside = (k: number) => order[k - 1] === order[k] - 1 && continuesLine(was[order[k] - 1], was[order[k]]);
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
 * first page of its own), or none where there are none.
 */
export function linkedHf(owner: HeaderFooter, titlePg?: boolean): HeaderFooter {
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
export type SectionPatch = Partial<Pick<Section, 'kind' | 'page' | 'hf' | 'linked' | 'restart' | 'format' | 'lines' | 'titlePg' | 'ownBorder'>>;

/** The section break that gives a section (after the first) these settings. */
function breakOf(s: Section): SectionBreak {
  const out: SectionBreak = { kind: s.kind, page: s.page };
  if (!s.linked) out.hf = s.hf;
  else if (s.titlePg !== undefined) out.titlePg = s.titlePg;
  if (s.ownBorder !== undefined) out.pageBorder = s.ownBorder;
  if (s.restart !== undefined) out.restart = s.restart;
  if (s.format !== 'decimal') out.format = s.format;
  if (s.lines) out.lines = s.lines;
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
 * the one before, its numbers carrying on.
 */
export function newBreak(s: Section, kind: BreakKind): SectionBreak {
  const out: SectionBreak = { kind, page: s.page, titlePg: hasTitlePg(s.hf) };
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
export function samePaper(a: PageSetup, b: PageSetup): boolean {
  return Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

/** A paragraph style with its section break taken off. */
export function withoutSection(ps: ParaStyle): ParaStyle {
  const { section: _s, ...rest } = ps;
  return rest;
}

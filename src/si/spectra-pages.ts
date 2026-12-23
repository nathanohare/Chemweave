// The page numbers of the Spectra pages' own live preview, which is a document of its own: they go on from the last page
// the SI prints before the Spectra section, and "of {pages}" is the whole SI's.

import type { DocText } from '../document/document';
import { compileSi, type CompileHost } from './compile-doc';
import type { SiProject } from './project';

/** A document laid out: its pages, each with its printed number and its lines (from `first` up to `end`), and each line's paragraph. */
export interface LaidDoc { pages: readonly { n?: number; first: number; end: number }[]; text: { lines: readonly { para?: number }[] } }
export type Laid = (doc: DocText) => Promise<LaidDoc>;

/** How many pages a document has, or, with `para`, how many up to the one that paragraph starts on. */
export function pagesTo(lay: LaidDoc, para?: number): number {
  const line = para === undefined ? -1 : lay.text.lines.findIndex((l) => l.para === para);
  const page = line < 0 ? -1 : lay.pages.findIndex((p) => line >= p.first && line < p.end);
  return page < 0 ? lay.pages.length : page + 1;
}

// (a figure or field in the text is a character of it; the page number's own field, in the footer, is no text)
const blank = (doc: DocText): boolean => !doc.runs.some((r) => r.text.trim());

/**
 * The number of the last page before the Spectra section (the sections after it and the references print after its
 * pages); one less than the first page's when nothing prints before it, as an empty document still has a page.
 */
export async function lastPageBeforeSpectra(p: SiProject, host: CompileHost, laid: Laid): Promise<number | null> {
  const { doc } = await compileSi(p, host, { kind: 'whole', beforeSpectra: true });
  const { pages } = await laid(doc);
  const last = blank(doc) ? pages[0] : pages[pages.length - 1];
  return last?.n === undefined ? null : last.n - (blank(doc) ? 1 : 0);
}

/** How many pages the whole SI prints, its Spectra section counted, not laid out. */
export async function siPageCount(p: SiProject, host: CompileHost, laid: Laid): Promise<number> {
  const { doc } = await compileSi(p, host, { kind: 'whole' });
  const left = doc.paras.reduce((n, x) => n + (x?.leftOut?.pages ?? 0), 0);
  // (nothing but the Spectra section: the page of an empty document isn't printed)
  return left + (blank(doc) ? 0 : (await laid(doc)).pages.length);
}

/** Whether a document's header or footer writes the number of pages. */
export const writesPageCount = (doc: DocText): boolean => Object.values(doc.objects).some((o) => o.kind === 'field' && o.code === 'numpages');

/** The document with the SI's other pages counted in its number of pages (`total` in all; `own`: the document's own pages). */
export function withPageCount(doc: DocText, total: number, own: number): DocText {
  const more = total - own, end = doc.paras.length - 1;
  if (more <= 0 || end < 0) return doc;
  return { ...doc, paras: doc.paras.map((x, i) => (i === end ? { ...x, leftOut: { pages: more, heads: [], after: true } } : x)) };
}

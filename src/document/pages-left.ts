// How many pages a document has once the text deleted with Track Changes is out of it, as an OpenDocument or Rich Text file
// is saved: what the number of pages in it says.

import type { TextRun } from '../model';
import type { DocText } from './document';
import { pageTotalOf } from './hf-bodies';
import { parseRev } from './revisions';
import { sectionPageStarts } from './sections';

/** The text on each page as laid out, as places in the document's text, each from the first up to the second. A page with a table's later rows has the table's character too; a blank one has none. */
export type PageText = readonly (readonly (readonly [number, number])[])[];

/** The text on each page as the paragraphs' page labels tell it, where the pages themselves aren't known: a page starts at each paragraph with another label than the one before it. */
function fromLabels(pages: readonly string[], starts: readonly number[], end: number): PageText {
  const at = pages.flatMap((x, p) => (p < starts.length && (!p || x !== pages[p - 1]) ? [starts[p]] : []));
  return at.map((from, i) => [[from, at[i + 1] ?? end] as const]);
}

/**
 * The total (pageTotalOf) of a document less the pages that have none of its text left when the deleted text is taken out (each deleted character
 * that `kept` doesn't say stays). `text` says what is on each page; without it `pages`, each paragraph's page label, does. Where a break that
 * started a page goes with its paragraph, the text left after it goes on on the page before.
 */
export function pagesLeft(t: DocText, pages: string[] | undefined, pageCount: number | undefined, text?: PageText, kept: (r: TextRun, ch: string, at: number) => boolean = () => false): number | undefined {
  const all = pageTotalOf(pages, pageCount);
  if (all === undefined || (!text && !pages)) return all;
  // (`left`: the places with text left, a paragraph's end only where nothing else of it is; `own`: the paragraphs whose settings stay, the first left of those joined)
  const starts = [0], left: number[] = [], own = new Set<number>();
  let at = 0, p = 0, open = false, cut = false;
  const stays = () => { left.push(at); if (!open) own.add(p); open = true; };
  for (const r of t.runs) {
    const del = !!r.rev && parseRev(r.rev)?.kind === 'del';
    for (const ch of r.text) {
      const goes = del && !kept(r, ch, at);
      if (goes) cut = true;
      else if (ch !== '\n' || !open) stays();
      at += ch.length;
      if (ch !== '\n') continue;
      if (!goes) open = false;
      p++;
      starts.push(at);
    }
  }
  if (!cut) return all;
  if (!open) stays();
  const on = text ?? fromLabels(pages!, starts, at + 1), sects = sectionPageStarts(t);
  /** Whether a paragraph that is the first on its page is there for a break of its own. */
  const breaks = (q: number): boolean => {
    const ps = t.paras[q];
    return q > 0 && (!!ps?.pageBreak || !!ps?.colBreak || sects.has(q));
  };
  const paraAt = new Map(starts.map((x, q) => [x, q]));
  let k = 0, lost = false, some = false, blank = 0, gone = 0;
  for (const page of on) {
    // (a blank page, before an odd one, goes with the page after it)
    if (!page.length) { blank++; continue; }
    const first = paraAt.get(page[0][0]);
    if (first !== undefined && breaks(first)) lost = !own.has(first);
    const has = page.some(([from, to]) => {
      while (k > 0 && left[k - 1] >= from) k--; // bounded: back to the page's first place
      while (k < left.length && left[k] < from) k++; // bounded: on through the places
      return k < left.length && left[k] < to;
    });
    if (has && !(lost && some)) some = true; else gone += 1 + blank;
    if (has) lost = false;
    blank = 0;
  }
  return Math.max(1, all - gone);
}

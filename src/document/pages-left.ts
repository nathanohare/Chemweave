// How many pages a document has once the text deleted with Track Changes is out of it, as an OpenDocument or Rich Text file
// is saved: what the number of pages in it says.

import type { TextRun } from '../model';
import type { DocText } from './document';
import { pageTotalOf } from './hf-bodies';
import { parseRev } from './revisions';
import { sectionPageStarts, sectionsOf } from './sections';

/** The text on each page as laid out, as places in the document's text, each from the first up to the second. A page with a table's later rows has the table's character too; a blank one has none. */
export type PageText = readonly (readonly (readonly [number, number])[])[];

/** The text on each page as the paragraphs' page labels tell it, where the pages themselves aren't known: a page starts at each paragraph with another label than the one before it. */
function fromLabels(pages: readonly string[], starts: readonly number[], end: number): PageText {
  const at = pages.flatMap((x, p) => (p < starts.length && (!p || x !== pages[p - 1]) ? [starts[p]] : []));
  return at.map((from, i) => [[from, at[i + 1] ?? end] as const]);
}

/** Whether the document has an endnote left when the deleted text is taken out, in the text or in what a table or text box there holds. */
function endnotesLeft(t: DocText, kept: (r: TextRun, ch: string, at: number) => boolean): boolean {
  const stack: number[] = [], seen = new Set<number>();
  let at = 0;
  for (const r of t.runs) {
    if (r.obj !== undefined && (parseRev(r.rev)?.kind !== 'del' || kept(r, r.text[0], at))) stack.push(r.obj);
    at += r.text.length;
  }
  // (each once: a damaged file's table can hold itself)
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    const o = t.objects[id];
    if (o?.kind === 'note' && o.end) return true;
    for (const runs of o?.kind === 'table' ? o.table.rows.flatMap((row) => row.map((c) => c.runs)) : o?.kind === 'textbox' ? [o.runs] : []) for (const r of runs) if (r.obj !== undefined && parseRev(r.rev)?.kind !== 'del') stack.push(r.obj);
  }
  return false;
}

/**
 * The total (pageTotalOf) of a document less the pages that have none of its text left when the deleted text is taken out (each deleted character
 * that `kept` doesn't say stays). `text` says what is on each page; without it `pages`, each paragraph's page label, does. Where a break that
 * started a page goes with its paragraph, the text left after it goes on on the page before.
 */
export function pagesLeft(t: DocText, pages: string[] | undefined, pageCount: number | undefined, text?: PageText, kept: (r: TextRun, ch: string, at: number) => boolean = () => false): number | undefined {
  const all = pageTotalOf(pages, pageCount);
  if (all === undefined || (!text && !pages) || !t.runs.some((r) => r.rev && parseRev(r.rev)?.kind === 'del')) return all;
  const sects = sectionPageStarts(t);
  /** Whether a paragraph that is the first on its page is there for a break of its own. */
  const breaks = (q: number): boolean => {
    const ps = t.paras[q];
    return q > 0 && (!!ps?.pageBreak || !!ps?.colBreak || sects.has(q));
  };
  // (`left`: the places with text left, or where a paragraph left empty starts; `own`: the paragraphs whose break stays. Of those joined to one these are
  // the first (`head`, also with all its text gone: paraAfterDeleted) and the one the text left starts in, where that is left from its start)
  const starts = [0], left: number[] = [], own = new Set<number>(), empty = new Set<number>();
  // (`lead`: the paragraph the text left starts in, whose own break is no longer one)
  let at = 0, p = 0, head = 0, open = false, cut = false, whole = true, lead = -1;
  const stays = (end = false) => {
    if (!open) {
      // (a section of the one the text left starts in takes the place of the first's, an odd page's say; the first's page or column break stays)
      if (!whole || p === head || !t.paras[p]?.section || t.paras[head]?.pageBreak || t.paras[head]?.colBreak) own.add(head);
      if (whole || (!end && breaks(head))) own.add(p);
      if (lead < 0) lead = own.has(p) ? p : head;
      const place = end && !(whole && breaks(p)) ? starts[head] : at;
      if (end) empty.add(place);
      left.push(place);
    } else left.push(at);
    open = true;
  };
  for (const r of t.runs) {
    const del = !!r.rev && parseRev(r.rev)?.kind === 'del';
    for (const ch of r.text) {
      const goes = del && !kept(r, ch, at);
      if (goes) { cut = true; if (ch !== '\n') whole = false; }
      else if (ch !== '\n' || !open) stays(ch === '\n');
      at += ch.length;
      if (ch !== '\n') continue;
      p++;
      whole = true;
      if (!goes) { open = false; head = p; }
      starts.push(at);
    }
  }
  if (!cut) return all;
  if (!open) stays(true);
  const on = text ?? fromLabels(pages!, starts, at + 1);
  const paraAt = new Map(starts.map((x, q) => [x, q]));
  // (`held`: a break that stays started a page with nothing left on it, so the text after it still starts one)
  const spent = new Set<number>();
  let k = 0, lost = false, held = false, some = false, blank = 0, gone = 0, was = -1;
  // (the page numbers as they will be, as an Even Page or Odd Page break leaves a blank page where the next would be the wrong one: one that did may not, and the other way round)
  const secs = sectionsOf(t), starting = new Map(secs.map((s) => [s.first, s]));
  // (sections that begin on a page rather than start one, whose own number the next page has)
  const within = secs.filter((s, i) => i > 0 && s.restart !== undefined && !sects.has(s.first) && own.has(s.first) && s.first !== lead);
  let w = 0, again: number | undefined;
  let num = (t.hf?.start ?? 1) - 1, begun: ReturnType<typeof sectionsOf>[number] | undefined;
  for (const page of on) {
    // (a blank page, before an odd one, goes with the page after it)
    if (!page.length) { blank++; continue; }
    const first = paraAt.get(page[0][0]);
    if (first !== undefined && first !== was && breaks(first)) { if (own.has(first)) { held = true; lost = false; begun = starting.get(first) ?? begun; } else lost = !held; }
    if (first !== undefined) was = first;
    let has = false;
    for (const [from, to] of page) {
      while (k > 0 && left[k - 1] >= from) k--; // bounded: back to the page's first place
      while (k < left.length && left[k] < from) k++; // bounded: on through the places
      // (a paragraph left empty is on one page, however many what was in it took)
      for (; k < left.length && left[k] < to; k++) {
        if (!empty.has(left[k])) has = true;
        else if (!spent.has(left[k])) { spent.add(left[k]); has = true; }
      }
    }
    if (has && !(lost && some)) {
      if (!some) { gone += blank; num++; } else {
        const next = begun?.restart ?? again ?? num + 1, wrong = (begun?.kind === 'evenPage' && next % 2 === 1) || (begun?.kind === 'oddPage' && next % 2 === 0);
        // (without the text on each page, blank ones aren't known)
        if (text && (begun?.kind === 'evenPage' || begun?.kind === 'oddPage')) gone += blank - (wrong ? 1 : 0);
        num = begun?.restart ?? (wrong ? (again ?? num + 1) + 1 : next);
      }
      again = undefined;
      some = true;
      blank = 0;
      begun = undefined;
    } else { gone++; if (!held) { gone += blank; blank = 0; } }
    if (has) lost = held = false;
    const end = page[0][1];
    for (; w < within.length && starts[within[w].first] < end; w++) again = within[w].restart; // bounded: on through the sections
  }
  // (the last pages with none of the text are the endnotes', which go once none is left)
  if (text && blank && !endnotesLeft(t, kept)) gone += blank;
  return Math.max(1, all - gone);
}

// Home > Find > Go To (Ctrl+G, F5) and Home > Select, as in Word. Go To finds a page, section, line,
// bookmark, comment, footnote, endnote, field, table, picture, equation or heading by its number
// (3), a step from where the caret is (+2, −1), or for a bookmark its name. Select Text with
// Similar Formatting finds every stretch of text that looks like the text at the caret.

import type { TextRun } from '../model';
import * as rt from '../richtext';
import { paraRange } from '../text/paragraphs';
import type { DocLayout } from './doc-layout';
import { flatRuns, innerObjects, objectOffsets, objectsInText, type DocText } from './document';
import { bookmarkPara } from './bookmarks';
import { commentRanges } from './comments';
import { sectionsOf } from './sections';
import { tocEntries } from './toc';

export type GoToKind = 'page' | 'section' | 'line' | 'bookmark' | 'comment' | 'footnote' | 'endnote' | 'field' | 'table' | 'graphic' | 'equation' | 'heading';

export const GO_TO_KINDS: [GoToKind, string][] = [
  ['page', 'Page'], ['section', 'Section'], ['line', 'Line'], ['bookmark', 'Bookmark'], ['comment', 'Comment'], ['footnote', 'Footnote'], ['endnote', 'Endnote'],
  ['field', 'Field'], ['table', 'Table'], ['graphic', 'Graphic'], ['equation', 'Equation'], ['heading', 'Heading'],
];

/** Where each object is in the text; one inside others (a table's cells, a text box, a note), where the outermost is. */
export function placesInText(t: Pick<DocText, 'runs' | 'objects'>): Map<number, number> {
  const out = new Map(objectOffsets(t.runs));
  const add = (ids: number[], at: number) => {
    for (const id of ids) if (!out.has(id)) { out.set(id, at); add(innerObjects(t.objects[id]), at); }
  };
  for (const [id, at] of [...out]) add(innerObjects(t.objects[id]), at);
  return out;
}

/** The places of one kind in the document, in order (offsets into the text). */
export function placesOf(kind: GoToKind, t: DocText, lay: DocLayout | null): number[] {
  const text = rt.plainText(t.runs);
  // (one in a table's cell, a text box or a note is where that is in the text, in the order the numbers count)
  const objs = (f: (o: DocText['objects'][number]) => boolean) => {
    const at = placesInText(t);
    return [...new Set(objectsInText(flatRuns(t)))].filter((id) => { const o = t.objects[id]; return !!o && f(o); }).map((id) => at.get(id)!).sort((a, b) => a - b);
  };
  switch (kind) {
    case 'page': return lay ? lay.pages.map((p) => lay.text.lines[p.first]?.start ?? text.length) : [0];
    case 'line': return lay ? lay.text.lines.map((l) => l.start) : [0];
    case 'section': return sectionsOf(t).map((s) => paraRange(text, s.first).start);
    case 'heading': return tocEntries(t, 9).map((h) => paraRange(text, h.para).start);
    // (one place for each comment, also where they share text)
    case 'comment': return [...commentRanges(t.runs).values()].map((r) => r.start).sort((a, b) => a - b);
    case 'footnote': return objs((o) => o.kind === 'note' && !o.end);
    case 'endnote': return objs((o) => o.kind === 'note' && !!o.end);
    // (hidden text kept from Word isn't a field to go to)
    case 'field': return objs((o) => ['field', 'seq', 'ref', 'cite', 'toc', 'tof', 'bib', 'form', 'index', 'toa', 'si'].includes(o.kind) && !(o.kind === 'field' && o.code === 'hidden'));
    case 'table': return objs((o) => o.kind === 'table');
    case 'graphic': return objs((o) => o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox');
    case 'equation': return objs((o) => o.kind === 'math');
    case 'bookmark': return [];
  }
}

/**
 * Where Go To goes: for a number, that one (from 1); for +n or −n, n on from the caret (the next or
 * the one before when just + or −); for a bookmark, the name. Null when there is no such place.
 */
export function goToOffset(kind: GoToKind, input: string, t: DocText, lay: DocLayout | null, caret: number): number | null {
  const s = input.trim();
  if (kind === 'bookmark') {
    const p = bookmarkPara(t, s);
    return p < 0 ? null : paraRange(rt.plainText(t.runs), p).start;
  }
  const places = placesOf(kind, t, lay);
  if (!places.length) return null;
  // the one the caret is in (or the last before it)
  let here = -1;
  for (let i = 0; i < places.length; i++) if (places[i] <= caret) here = i;
  const rel = /^([+\-−])\s*(\d*)$/.exec(s);
  let i: number;
  if (!s) i = kind === 'page' || kind === 'line' || kind === 'section' ? here : places.findIndex((p) => p > caret);
  else if (rel) {
    const n = rel[2] ? Number(rel[2]) : 1;
    // stepping back from inside one counts from the start of it
    i = rel[1] === '+' ? here + n : (here >= 0 && places[here] === caret ? here - n : here - n + (kind === 'page' || kind === 'line' || kind === 'section' ? 0 : 1));
  } else if (/^\d+$/.test(s)) i = Number(s) - 1;
  else return null;
  if (i < 0 || i >= places.length) return null;
  return places[i];
}

/** The look of text compared by Select Text with Similar Formatting. */
// duplicate-ok: the looks people see and pick by; richtext.ts RUN_LOOK_KEYS also has kerning, spacing and text effects, which would part text that looks alike
const LOOK = ['font', 'size', 'bold', 'italic', 'underline', 'color', 'highlight', 'strike', 'sub', 'sup', 'smallCaps', 'allCaps', 'cstyle', 'formula', 'ukind', 'ucolor', 'dstrike', 'raise'] as const;
/** A line's kind and color say nothing where the line itself is off (they are kept for when it comes back on). */
const OF_LINE: Partial<Record<(typeof LOOK)[number], 'underline' | 'strike'>> = { ukind: 'underline', ucolor: 'underline', dstrike: 'strike' };

function lookKey(r: Partial<TextRun>, base: { font?: string; size?: number }): string {
  return LOOK.map((k) => {
    const line = OF_LINE[k];
    if (line && !r[line]) return '';
    if (k === 'ukind' && r.ukind === 'single') return '';
    const v = r[k] ?? (k === 'font' ? base.font : k === 'size' ? base.size : undefined);
    return v === undefined || v === false ? '' : String(v);
  }).join('|');
}

/**
 * Home > Select > Select Text with Similar Formatting: the stretches of text (not figures or line
 * breaks) that look like the text at `at`, joined where they touch. `base` fills in what a run
 * leaves to its paragraph style. With text selected (`selected`, `at` its start) it is the first
 * character's look that counts; at a caret, that of the text before it.
 */
export function similarRanges(runs: TextRun[], at: number, base: (para: number) => { font?: string; size?: number }, selected = false): [number, number][] {
  let off = 0, para = 0;
  let want: string | null = null;
  const pieces: { a: number; b: number; key: string }[] = [];
  for (const r of runs) {
    for (const piece of r.text.split(/(\n)/)) {
      if (!piece) continue;
      if (piece === '\n') { off += 1; para++; continue; }
      const key = r.obj !== undefined ? '' : lookKey(r, base(para));
      if (key) pieces.push({ a: off, b: off + piece.length, key });
      if (want === null && at >= off && (selected ? at < off + piece.length : at <= off + piece.length) && key) want = key;
      off += piece.length;
    }
  }
  if (want === null) want = pieces.find((p) => p.a >= at)?.key ?? null;
  const out: [number, number][] = [];
  for (const p of pieces) {
    if (p.key !== want) continue;
    const last = out[out.length - 1];
    // (only where they touch: never across a different look, a paragraph break or a figure)
    if (last && last[1] === p.a) last[1] = p.b;
    else out.push([p.a, p.b]);
  }
  return out;
}

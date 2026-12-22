// Review > Word Count, as Word's: pages, words, characters (with and without spaces), paragraphs
// and lines, of the selection or the whole document, with or without what is in text boxes,
// footnotes and endnotes. Words are runs of letters or digits between spaces (so "CH2Cl2" and
// "2,4-dinitrophenyl" are one word each, as Word counts them).

import type { TextRun } from '../model';
import { OBJECT_CHAR, usedObjects, type DocText } from './document';
import { goneInView, type ReviewView } from './revisions';

export interface TextCounts {
  words: number;
  /** Characters without spaces, and with them. */
  chars: number;
  charsWithSpaces: number;
  /** Paragraphs with something in them. */
  paras: number;
}

export interface DocCounts extends TextCounts {
  pages: number;
  lines: number;
}

const WORD = /\p{L}|\p{N}/u;

/** The counts of a piece of plain text (figures and other objects left out). */
export function countText(text: string): TextCounts {
  const clean = text.split(OBJECT_CHAR).join('');
  // (a figure between two words parts them, as a space does)
  const words = text.split(/[\s\uFFFC]+/).filter((w) => WORD.test(w)).length;
  const lines = clean.split('\n');
  const body = lines.join('');
  return {
    words,
    chars: body.replace(/\s/g, '').length,
    charsWithSpaces: body.replace(/[\r\t]/g, ' ').length,
    paras: lines.filter((l) => l.trim()).length,
  };
}

export const addCounts = (a: TextCounts, b: TextCounts): TextCounts => ({ words: a.words + b.words, chars: a.chars + b.chars, charsWithSpaces: a.charsWithSpaces + b.charsWithSpaces, paras: a.paras + b.paras });


/**
 * The text as counted: figures and other objects left out, and each table cell's text (of
 * tables inside cells too) on lines of its own, so cells count as their own words and paragraphs.
 */
function countedText(runs: TextRun[], objects: DocText['objects'], view: ReviewView | undefined, seen = new Set<number>()): string {
  let out = '';
  for (const r of runs) {
    // (what the markup view hides, as text deleted in Simple Markup, isn't counted, as in Word)
    if (view && goneInView(r, view)) continue;
    if (r.obj === undefined) { out += r.text; continue; }
    const o = objects[r.obj];
    // (a figure is kept as its mark, which parts the words either side and counts as no character)
    if (o?.kind !== 'table' || seen.has(r.obj)) { out += OBJECT_CHAR; continue; }
    seen.add(r.obj);
    for (const row of o.table.rows) for (const c of row) out += `\n${countedText(c.runs, objects, view, seen)}\n`;
  }
  return out;
}

/** The document's text as Word Count counts it (tables' text on lines of their own, objects left out): for the status bar's count. */
export function countedDocText(t: Pick<DocText, 'runs' | 'objects'>, view?: ReviewView): string {
  return countedText(t.runs, t.objects, view);
}

/**
 * The counts of a document: its text and the text in its tables, with the text of its text boxes
 * and notes when `extras` is on. `range` counts only the selected text (from the text itself).
 * `view`: the markup view the document is shown in; text it hides (deleted text in Simple Markup
 * or No Markup, inserted text in Original) is left out, as Word's Word Count does.
 */
export function countDocument(t: Pick<DocText, 'runs' | 'objects'>, extras: boolean, range?: [number, number], view?: ReviewView): TextCounts {
  if (range) return countText(rangeText(t, range, view));
  return countText(documentText(t, extras, view));
}

/**
 * The text of a range of runs as counted: text the markup view hides left out, and a table in the
 * range counted with its cells' text, as Word's does. `t.objects`: the document's objects (a text
 * box's or cell's runs can hold tables too).
 */
export function rangeText(t: Pick<DocText, 'runs' | 'objects'>, range: [number, number], view?: ReviewView): string {
  return rangesText(t, [range], view);
}

/**
 * The text of several ranges, in order, as counted (Select Text with Similar Formatting): each parted
 * from the next as a figure parts words, or by a line break when they are in different paragraphs.
 */
export function rangesText(t: Pick<DocText, 'runs' | 'objects'>, ranges: readonly [number, number][], view?: ReviewView): string {
  const out: string[] = [];
  let picked: TextRun[] = [], at = 0, k = 0, parted = false;
  const take = () => { if (picked.length) out.push(countedText(picked, t.objects, view)); picked = []; };
  for (const r of t.runs) {
    const end = at + r.text.length;
    let from = at;
    while (k < ranges.length && ranges[k][0] < end) {
      const a = Math.max(ranges[k][0], from), b = Math.min(ranges[k][1], end);
      parted ||= r.text.slice(from - at, a - at).includes('\n');
      if (b > a) {
        if (!picked.length && out.length && (parted || ranges[k][0] >= from)) out.push(parted ? '\n' : OBJECT_CHAR);
        parted = false;
        picked.push(a === at && b === end ? r : { ...r, text: r.text.slice(a - at, b - at) });
      }
      from = Math.max(from, b);
      if (ranges[k][1] > end) break;
      take();
      k++;
    }
    if (k >= ranges.length) break;
    parted ||= !picked.length && r.text.slice(from - at).includes('\n');
    at = end;
  }
  take();
  return out.join('');
}

/** The text of a block of a table's cells as counted, each cell's on lines of its own. */
export function cellsText(rows: readonly (readonly { runs: TextRun[] }[])[], block: { r0: number; c0: number; r1: number; c1: number }, objects: DocText['objects'], view?: ReviewView): string {
  return rows.slice(block.r0, block.r1 + 1).flatMap((row) => row.slice(block.c0, block.c1 + 1).map((c) => countedText(c.runs, objects, view))).join('\n');
}

/**
 * The whole document's text as Word Count counts it: its text and its tables' (each cell on
 * lines of its own), with the text of its text boxes and notes (and their tables) when `extras`
 * is on, each on lines of its own.
 */
export function documentText(t: Pick<DocText, 'runs' | 'objects'>, extras: boolean, view?: ReviewView): string {
  let out = countedText(t.runs, t.objects, view);
  if (!extras) return out;
  // (those still in the document: one whose place was deleted is gone from it, though kept until saving)
  const hidden = new Set(view ? t.runs.filter((r) => r.obj !== undefined && goneInView(r, view)).map((r) => r.obj) : []);
  for (const id of usedObjects(t)) {
    if (hidden.has(id)) continue;
    const o = t.objects[id];
    if (o?.kind === 'textbox' || o?.kind === 'note') out += `\n${countedText(o.runs, t.objects, view)}\n`;
  }
  return out;
}

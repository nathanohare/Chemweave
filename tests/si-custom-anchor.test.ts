// Custom text (and equations) typed after a field that prints in pieces: a section's text with
// figure and table captions in it is one field printed around them (the caption's words are the
// field's; its label "Figure S1." is Chemweave's), and the text stays after the piece it was typed
// after when figures and tables are added, and when the field's text before it changes.

import { describe, expect, it } from 'vitest';
import { customAnchor, parseCustomText, customTextJson, placeCustomText, type CustomText } from '../src/si/custom-text';
import type { DocText } from '../src/document/document';
import type { SourceSpan } from '../src/si/source-map';
import * as rt from '../src/richtext';

const doc = (text: string): DocText => ({ runs: [{ text }], paras: [{}], objects: {} } as unknown as DocText);
const SRC = 's:s1|text';

/** A page whose field prints as these pieces, with Chemweave's own words (labels) between them. */
function page(parts: (string | { own: string })[]): { text: string; spans: SourceSpan[] } {
  let text = '';
  const spans: SourceSpan[] = [];
  for (const p of parts) {
    if (typeof p === 'string') { spans.push({ start: text.length, end: text.length + p.length, src: SRC }); text += p; }
    else text += p.own;
  }
  return { text, spans };
}
const place = (pg: { text: string; spans: SourceSpan[] }, item: CustomText) =>
  placeCustomText(doc(pg.text), pg.spans, [{ start: 0, end: pg.text.length, node: 'section:s1' }], [item]);
const typedAfter = (pg: { text: string; spans: SourceSpan[] }, piece: number): CustomText => {
  const at = pg.spans[piece].end;
  return { id: 'k-1', ...customAnchor(pg.text, pg.spans, [{ start: 0, end: pg.text.length, node: 'section:s1' }], at), text: ' [eq]' };
};

describe('custom text after a field printed in pieces', () => {
  it('stays after the piece it was typed after when a figure and a table are added below', () => {
    const item = typedAfter(page(['Some words. Name:']), 0);
    expect(item).toMatchObject({ after: SRC, gap: '', afterLen: 17, afterTail: 'ome words. Name:' });
    const now = page(['Some words. Name:', { own: '\nFigure S1. ' }, 'A caption.', { own: '\nTable S1. ' }, 'Its caption.']);
    const put = place(now, item);
    expect(rt.plainText(put.doc.runs)).toBe('Some words. Name: [eq]\nFigure S1. A caption.\nTable S1. Its caption.');
    expect(put.placed[0]).toMatchObject({ start: 17, anchored: true });
  });

  it('after a middle piece, stays there when more words are typed earlier in the field', () => {
    const pg = page(['First paragraph.', { own: '\nFigure S1. ' }, 'Middle caption.', { own: '\nFigure S2. ' }, 'Last caption.']);
    const item = typedAfter(pg, 1);
    // a long sentence typed into the first paragraph since: the lengths are off, the words aren't
    const grown = page(['First paragraph. And a much longer sentence typed in later on.', { own: '\nFigure S1. ' }, 'Middle caption.', { own: '\nFigure S2. ' }, 'Last caption.']);
    const put = place(grown, item);
    expect(rt.plainText(put.doc.runs)).toContain('Middle caption. [eq]\nFigure S2.');
  });

  it('when the words it was typed after changed too, goes after the piece ending nearest the place, not past a caption', () => {
    const pg = page(['Intro text.', { own: '\nFigure S1. ' }, 'A caption.', { own: '\n' }, 'More text.']);
    const item = typedAfter(pg, 0);
    const shortened = page(['Intro te.', { own: '\nFigure S1. ' }, 'A caption.', { own: '\n' }, 'More text.']);
    expect(rt.plainText(place(shortened, item).doc.runs)).toBe('Intro te. [eq]\nFigure S1. A caption.\nMore text.');
  });

  it('keeps its place in the file, and old files without it still go after the last piece', () => {
    const item: CustomText = { id: 'k-1', node: 'section:s1', after: SRC, gap: '', afterLen: 17, afterTail: 'Name:', text: 'x' };
    expect(parseCustomText(customTextJson([item]))).toEqual([item]);
    const { afterLen: _a, afterTail: _t, ...old } = item;
    const pg = page(['Some words. Name:', { own: '\nFigure S1. ' }, 'A caption.']);
    expect(place(pg, old).placed[0].start).toBe(pg.text.length);
  });
});

describe('custom text after a field printed in pieces, with what was between', () => {
  it('a citation between the field and the text still chooses the piece', () => {
    // typed after the first paragraph's citation [1]; both paragraphs end the same way
    const pg = page(['Done as before.', { own: ' [1]' }, { own: '\n' }, 'Done as before.']);
    const item: CustomText = { id: 'k-1', ...customAnchor(pg.text, pg.spans, [{ start: 0, end: pg.text.length, node: 'section:s1' }], 19), text: ' X' };
    expect(item.gap).toBe(' [1]');
    // the first paragraph grew since: length and tail both point elsewhere, the citation doesn't
    const grown = page(['Done as before, at 0 °C.', { own: ' [1]' }, { own: '\n' }, 'Done as before.']);
    expect(rt.plainText(place(grown, item).doc.runs)).toBe('Done as before, at 0 °C. [1] X\nDone as before.');
  });
});

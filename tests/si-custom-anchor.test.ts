// Custom text (and equations) typed after a field that prints in pieces: a section's text with
// figure and table captions in it is one field printed around them, and the text stays after the
// piece it was typed after when figures and tables are added later.

import { describe, expect, it } from 'vitest';
import { customAnchor, parseCustomText, customTextJson, placeCustomText, type CustomText } from '../src/si/custom-text';
import type { DocText } from '../src/document/document';
import * as rt from '../src/richtext';

const doc = (text: string): DocText => ({ runs: [{ text }], paras: [{}], objects: {} } as unknown as DocText);
const SRC = 's:s1|text';

describe('custom text after a field printed in pieces', () => {
  it('stays after the piece it was typed after, not the last caption', () => {
    // typed after "Name:" while the section had only its first line
    const before = 'Some words. Name:';
    const anchor = customAnchor(before, [{ start: 0, end: 17, src: SRC }], [{ start: 0, end: 17, node: 'section:s1' }], 17);
    expect(anchor).toMatchObject({ after: SRC, gap: '', afterLen: 17 });
    const item: CustomText = { id: 'k-1', ...anchor, text: ' [eq]' };
    // then a figure (its caption is the same field's text) was added after it
    const now = 'Some words. Name:\nFigure S1. Caption.';
    const spans = [{ start: 0, end: 17, src: SRC }, { start: 18, end: 37, src: SRC }];
    const put = placeCustomText(doc(now), spans, [{ start: 0, end: 37, node: 'section:s1' }], [item]);
    expect(rt.plainText(put.doc.runs)).toBe('Some words. Name: [eq]\nFigure S1. Caption.');
    expect(put.placed[0]).toMatchObject({ start: 17, anchored: true });
  });

  it('keeps the place in the file, and old files without it still go after the last piece', () => {
    const item: CustomText = { id: 'k-1', node: 'section:s1', after: SRC, gap: '', afterLen: 17, text: 'x' };
    expect(parseCustomText(customTextJson([item]))).toEqual([item]);
    const { afterLen: _a, ...old } = item;
    const spans = [{ start: 0, end: 17, src: SRC }, { start: 18, end: 37, src: SRC }];
    const put = placeCustomText(doc('Some words. Name:\nFigure S1. Caption.'), spans, [{ start: 0, end: 37, node: 'section:s1' }], [old]);
    expect(put.placed[0].start).toBe(37);
  });
});

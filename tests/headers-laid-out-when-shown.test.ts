// @vitest-environment jsdom
//
// A header or footer is one text that every page of its section, and of the sections linked to it (Word's Link to Previous,
// ECMA-376 Part 1, 17.10.5), shows. It is laid out on a page when that page's is asked for, not for every page at once.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { DocLayouter, type PlacedHf } from '../src/document/doc-layout';

const PAGES = 200, LINES = 60;
const layouter = () => new DocLayouter({ measure: (s: string, size: number) => s.length * size * 0.5, drawingSize: () => ({ w: 1, h: 1 }) });
/** A document of PAGES pages with a header of LINES bold lines, the page's number on the last; `sections`: each page a section linked to the one before. */
function long(sections = false, rev = false): DocText {
  const d = newDocument();
  const names = Array.from({ length: PAGES }, (_, i) => `Page ${i + 1}`);
  const body = { runs: [{ text: `${Array.from({ length: LINES - 1 }, (_, i) => `Line ${i + 1}`).join('\n')}\n`, bold: true, ...(rev ? { rev: 'ins|Researcher|2026-01-01T00:00:00Z' } : {}) }, objectRun(9, {})] };
  return {
    ...d, runs: [{ text: names.join('\n') }],
    paras: names.map((_, i) => (!i ? {} : sections ? { section: { kind: 'nextPage' as const } } : { pageBreak: true })),
    objects: { 9: { kind: 'field', code: 'page' } },
    hf: { ...d.hf, numbers: 'none', bodies: { header: body } },
  } as DocText;
}
const textOf = (h: PlacedHf) => h.texts.map((x) => x.lines.flatMap((l) => l.pieces.map((p) => p.shown ?? p.text)).join(''));

describe('a long header on a great many pages', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([['of one section', false], ['of sections linked to the one before', true]])('is laid out for the pages asked for only (%s)', (_name, sections) => {
    const t = long(sections), L = layouter(), spy = vi.spyOn(JSON, 'stringify');
    const lay = L.layout(t);
    expect(lay.pages).toHaveLength(PAGES);
    expect(lay.hfs).toHaveLength(PAGES);
    // (each line of a header laid out looks for its layout by its look, written out)
    expect(spy.mock.calls.length).toBeLessThan(PAGES * LINES / 4);
    // (each page's is still its own: its number, and its place on the page)
    for (const k of [0, 150, 3, 199]) {
      const h = lay.hfs[k], pg = lay.pages[k];
      expect([h.page, h.kind, h.key]).toEqual([k, 'header', 'header']);
      expect(textOf(h)).toHaveLength(LINES);
      expect(textOf(h)[LINES - 1]).toBe(String(k + 1));
      expect(h.whole.lines).toHaveLength(LINES);
      expect(h.whole.box.y1 - pg.top).toBeCloseTo(pg.setup.header);
    }
  });

  it('has the bars of its tracked changes on the pages asked for, and on all of them together', () => {
    const lay = layouter().layout(long(false, true));
    const spy = vi.spyOn(JSON, 'stringify');
    const on = lay.barsOn(120);
    expect(on).toHaveLength(1);
    expect(on[0].page).toBe(120);
    expect(on[0].y1).toBeGreaterThanOrEqual(lay.pages[120].top);
    expect(spy.mock.calls.length).toBeLessThan(LINES * 3);
    expect(lay.changeBars.map((b) => b.page)).toEqual(Array.from({ length: PAGES }, (_, i) => i));
  });

  it('is as its own layout made it, when the document was laid out another way since', () => {
    const L = layouter(), t = long(false, true);
    const lay = L.layout(t);
    L.review = { ...L.review, mode: 'original' };
    L.layout({ ...t, defaultTab: 72 });
    expect(textOf(lay.hfs[7])).toHaveLength(LINES);
    expect(textOf(lay.hfs[7])[0]).toBe('Line 1');
  });
});

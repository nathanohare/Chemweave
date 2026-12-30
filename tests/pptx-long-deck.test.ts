// @vitest-environment jsdom
//
// A presentation of more slides than the reader keeps the parts of at a time (tests/pptx-long-deck-memory.test.ts says how many it holds).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { PNG } from './powerpoint-deck';

const opts: PptxOptions = {
  async picture(d) { const box = d.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; },
  async svgToPng() { return PNG; },
};

describe('a presentation of hundreds of slides', () => {
  it('keeps each slide’s settings and links to slides far away', async () => {
    const d = Deck.blank(new Doc());
    while (d.slides.length < 130) d.addSlide('blank');
    d.editSlides('Link', d.slides.map((_, i) => i), (doc, i) => void doc.addCaption({ x: 100, y: 100, runs: [{ text: `Page ${i + 1}`, link: `#slide=${d.slides[129 - i].id}` }], justify: 'left' }));
    const back = readPptx(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: `Note ${i + 1}` })) } as never, opts));
    expect(back.warnings).toEqual([]);
    expect(back.slides.map((s) => s.notes)).toEqual(d.slides.map((_, i) => `Note ${i + 1}`));
    const links = back.slides.map((s) => s.contents.captions.find((c) => c.runs.some((r) => r.link))?.runs[0].link);
    expect(new Set(links).size).toBe(130);
    expect(links[0]).toMatch(/^#slide(?:-n)?=/);
  }, 60_000);
});

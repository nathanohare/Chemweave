// @vitest-environment jsdom
//
// PowerPoint reader: something in one slide that can't be read costs that slide's rest, never the
// whole deck. No damaged file is known to do it now, so the fault is made here: reading a slide's
// transition throws a TypeError for the slide whose text says so (as a mistake in the reader would).
// The deck is built and saved here in code.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

vi.mock('../src/deck/animation', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/deck/animation')>();
  return {
    ...real,
    readTransition: (root: Element, ...rest: unknown[]) => {
      if ((root.textContent ?? '').includes('Faulty slide')) throw new TypeError('a fault in the reader');
      return (real.readTransition as (...a: unknown[]) => unknown)(root, ...rest);
    },
  };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

describe('PowerPoint reader ▸ a slide that fails part way', () => {
  it('opens the deck with the other slides whole, that slide\'s text read so far, and a note', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    const texts = ['First slide', 'Faulty slide', 'Third slide'];
    texts.forEach((t, i) => {
      if (i) { d.addSlide('blank'); d.go(i); }
      host.edit('text', () => { host.addCaption({ x: 100, y: 100, runs: [{ text: t }], justify: 'left' }); });
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
    const got = readPptx(bytes);
    expect(got.slides).toHaveLength(3);
    const words = got.slides.map((s) => [...s.contents.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).join(' '));
    expect(words).toEqual(texts);
    expect(got.warnings).toContain('Part of slide 2 could not be read; the rest of it came in.');
  });
});

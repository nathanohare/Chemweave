// @vitest-environment jsdom
//
// PowerPoint reader: something in one slide that can't be read costs that slide's rest, never the
// whole deck. No damaged file is known to do it now, so the fault is made here: reading a slide's
// transition throws a TypeError for the slide whose text says "Faulty slide", and finding a frame's
// members does for one whose text says "Faulty frame" (as a mistake in the reader would).
// The decks are built and saved here in code.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions, type DeckData } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { READING_IDS } from '../src/io/remap-refs';
import { PartRefused } from '../src/io/xml';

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
vi.mock('../src/editor/frames', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/editor/frames')>();
  return {
    ...real,
    fillFrameMembers: (doc: Doc, ...rest: unknown[]) => {
      if ([...doc.captions.values()].some((c) => c.runs.some((r) => r.text === 'Faulty frame'))) throw new TypeError('a fault in the reader');
      if ([...doc.captions.values()].some((c) => c.runs.some((r) => r.text === 'Refused frame'))) throw new PartRefused('a part this reader refuses');
      return (real.fillFrameMembers as (...a: unknown[]) => unknown)(doc, ...rest);
    },
  };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

/** A deck of a slide for each text, each made by `more` too, saved here. */
async function deckOf(texts: string[], more: (i: number) => Partial<DeckData['slides'][number]> = () => ({})): Promise<Uint8Array> {
  const host = new Doc();
  const d = Deck.blank(host);
  const docs = texts.map((t) => {
    const x = new Doc();
    x.bulk(() => { x.addCaption({ x: 100, y: 100, runs: [{ text: t }], justify: 'left' }); });
    return x;
  });
  return writePptx({ size: d.size, master: d.master, slides: docs.map((doc, i) => ({ id: i + 1, layout: 'blank', doc, notes: '', ...more(i) })) }, opts);
}
const wordsOf = (got: ReturnType<typeof readPptx>) => got.slides.map((s) => [...s.contents.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).join(' '));

describe('PowerPoint reader ▸ a slide that fails part way', () => {
  it('opens the deck with the other slides whole, that slide\'s text read so far, and a note', async () => {
    const texts = ['First slide', 'Faulty slide', 'Third slide'];
    const got = readPptx(await deckOf(texts));
    expect(got.slides).toHaveLength(3);
    expect(wordsOf(got)).toEqual(texts);
    expect(got.warnings).toContain('Part of slide 2 could not be read; the rest of it came in, but not its transition.');
  });

  it('keeps that slide\'s layout, background, Hide Slide and transition where they could be read', async () => {
    const texts = ['First slide', 'Faulty frame', 'Third slide'];
    const own = { layout: 'title-only' as const, hidden: true, background: { kind: 'solid' as const, color: '#204080' }, transition: { kind: 'fade' as const, dur: 0.7 } };
    const got = readPptx(await deckOf(texts, (i) => (i === 1 ? own : {})));
    expect(wordsOf(got)).toEqual(texts);
    const s = got.slides[1];
    expect(s.layout).toBe('title-only');
    expect(s.hidden).toBe(true);
    expect(s.background).toEqual(own.background);
    expect(s.transition?.kind).toBe('fade');
    expect(got.warnings).toContain('Part of slide 2 could not be read; the rest of it came in.');
    // (a slide saved here: its things get back the ids they were saved with, not the ones they were read with)
    expect([...s.contents.captions.keys()].every((id) => id < READING_IDS)).toBe(true);
  });

  it('still refuses a file for one of the reader\'s own refusals', async () => {
    expect(() => readPptx(new Uint8Array(0))).toThrow();
    let refused: unknown;
    try { readPptx(await deckOf(['First slide', 'Refused frame'])); } catch (e) { refused = e; }
    expect(refused).toBeInstanceOf(PartRefused);
  });
});

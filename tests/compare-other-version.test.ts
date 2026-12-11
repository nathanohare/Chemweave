// @vitest-environment jsdom
// Compare Presentations: the other version, from a PowerPoint file or another open deck, keeps its
// sections and the references its slides cite, so Accept brings a slide in with its references.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck, defaultMaster, layoutDef, slideBackground } from '../src/deck/deck';
import { solid } from '../src/deck/background';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { blankRef } from '../src/document/references';
// Loaded inside the tests, so this file also runs on the code before the helpers existed.
const HELPERS = '../src/deck/other-version';
const helpers = (): Promise<typeof import('../src/deck/other-version')> => import(/* @vite-ignore */ HELPERS);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

/** Two slides in two sections, the second citing one reference. */
function cited(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addSlide('title-content');
  d.settings.refs = { list: [{ ...blankRef('article', 'r-a'), authors: ['Researcher, A.'], title: 'An example', journal: 'Example Journal', year: '2020', volume: '1', pages: '1' }] };
  d.slides[1].refs = ['r-a'];
  d.load(d.slides, d.size, d.master, [{ name: 'Intro', count: 1 }, { name: 'Results', count: 1 }], d.settings);
  return d;
}

describe('the other version in Compare Presentations', () => {
  it('read from a PowerPoint file, keeps its references and sections, and Accept brings the reference in', async () => {
    const d = cited();
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes, refs: s.refs })), sections: d.sectionCounts(), settings: d.settings }, opts);
    const theirs = (await helpers()).otherVersionOfFile(readPptx(bytes));
    expect(theirs.settings.refs?.list.map((r) => r.id)).toEqual(['r-a']);
    expect(theirs.sectionCounts()?.map((s) => s.name)).toEqual(['Intro', 'Results']);
    const mine = Deck.blank(new Doc());
    mine.addSlide('title-content');
    expect(mine.replaceSlide(1, { ...theirs.copySlides([1]), version: true })).toBe(true);
    expect(mine.settings.refs?.list.map((r) => r.id)).toEqual(['r-a']);
  });

  it('from another open deck, keeps its references and sections', async () => {
    const theirs = (await helpers()).otherVersionOfDeck(cited());
    expect(theirs.settings.refs?.list.map((r) => r.id)).toEqual(['r-a']);
    expect(theirs.sectionCounts()?.map((s) => s.name)).toEqual(['Intro', 'Results']);
    expect(theirs.copySlides([1]).refs?.map((r) => r.id)).toEqual(['r-a']);
  });
});

describe('pasting slides with a layout of their own', () => {
  /** A deck of one slide with its own layout u1, named `name`, with one title box at `y`. */
  const withLayout = (name: string, y: number): Deck => {
    const d = Deck.blank(new Doc());
    const master = { ...defaultMaster(), layouts: [{ id: 'u1', name, boxes: [{ ph: 'title' as const, x: 0.1, y, w: 0.8, h: 0.15, justify: 'center' as const }] }] };
    d.load([d.makeSlide('u1', undefined, '', {}, master)], d.size, master);
    return d;
  };

  it('keeps its own layout when this deck has another layout with the same id', () => {
    const here = withLayout('Quote', 0.1), there = withLayout('Big Number', 0.6);
    here.pasteSlides(there.copySlides([0]), false, 0);
    expect(here.slides.length).toBe(2);
    // this deck's own slide keeps its layout; the pasted one has the other deck's
    expect(layoutDef(here.master, here.slides[0].layout).name).toBe('Quote');
    expect(layoutDef(here.master, here.slides[1].layout).name).toBe('Big Number');
    expect(here.slides[1].layout).not.toBe('u1');
    // and the same layout pasted again (from the same deck) is not added twice
    here.pasteSlides(here.copySlides([1]), false, 1);
    expect(here.slides[2].layout).toBe(here.slides[1].layout);
    expect(here.master.layouts?.length).toBe(2);
    // one undo step each
    here.undo();
    here.undo();
    expect(here.slides.length).toBe(1);
    expect(here.master.layouts?.map((l) => l.name)).toEqual(['Quote']);
  });
});

describe('pasting slides with a layout of their own, again and from this deck', () => {
  const withLayout = (name: string, y: number): Deck => {
    const d = Deck.blank(new Doc());
    const master = { ...defaultMaster(), layouts: [{ id: 'u1', name, boxes: [{ ph: 'title' as const, x: 0.1, y, w: 0.8, h: 0.15, justify: 'center' as const }] }] };
    d.load([d.makeSlide('u1', undefined, '', {}, master)], d.size, master);
    return d;
  };

  it('pasted twice from the same other deck, its layout comes in once', () => {
    const here = withLayout('Quote', 0.1), there = withLayout('Big Number', 0.6);
    here.pasteSlides(there.copySlides([0]), false, 0);
    here.pasteSlides(there.copySlides([0]), false, 1);
    expect(here.master.layouts?.map((l) => l.name)).toEqual(['Quote', 'Big Number']);
    expect(here.slides[2].layout).toBe(here.slides[1].layout);
  });

  it('the same layout stored with its fields in another order is the same layout', () => {
    const here = withLayout('Quote', 0.1), there = withLayout('Big Number', 0.6);
    here.pasteSlides(there.copySlides([0]), false, 0);
    const copy = there.copySlides([0]);
    const l = copy.master.layouts![0];
    copy.master.layouts = [{ boxes: l.boxes, name: l.name, id: l.id }];
    here.pasteSlides(copy, false, 1);
    expect(here.master.layouts?.length).toBe(2);
  });

  it('copied in this deck, its layout edited in Slide Master, then pasted: the slide follows the edited layout', () => {
    const here = withLayout('Quote', 0.1);
    const copy = here.copySlides([0]);
    here.setLayouts([{ id: 'u1', name: 'Quote', boxes: [{ ph: 'title', x: 0.1, y: 0.4, w: 0.8, h: 0.15, justify: 'center' }] }]);
    here.pasteSlides(copy, false, 0);
    expect(here.slides[1].layout).toBe('u1');
    expect(here.master.layouts?.length).toBe(1);
    expect(layoutDef(here.master, here.slides[1].layout).boxes[0].y).toBe(0.4);
  });
});

describe('pasting slides with a layout of their own: Keep Source Formatting and template artwork', () => {
  /** A deck of one slide with its own layout u1 (a title look or not), on a master with these backgrounds. */
  const deckWith = (name: string, titleLook: boolean, background: string, titleBackground: string): Deck => {
    const d = Deck.blank(new Doc());
    const master = {
      ...defaultMaster(), background, titleSlide: { background: titleBackground, titleColor: '#000000', textColor: '#000000' },
      layouts: [{ id: 'u1', name, titleLook, boxes: [{ ph: 'title' as const, x: 0.1, y: 0.1, w: 0.8, h: 0.15, justify: 'center' as const }] }],
    };
    d.load([d.makeSlide('u1', undefined, '', {}, master)], d.size, master);
    return d;
  };

  it('Keep Source Formatting keeps the background it had, against the layout it comes in under', () => {
    // their u1 is not a title look: its slide shows their master's background; this deck's u1 is a
    // title look with that same color, and the layout the slide comes in under (u2) is not
    const there = deckWith('Plain', false, '#112233', '#445566');
    const here = deckWith('Section', true, '#ffffff', '#112233');
    here.pasteSlides(there.copySlides([0]), true, 0);
    const s = here.slides[1];
    expect(s.layout).not.toBe('u1');
    expect(slideBackground(here.master, s.layout, s.background)).toEqual(solid('#112233'));
  });

  it('a layout pasted under a new id brings its template artwork when this deck has the same template', () => {
    const art = (layer: boolean) => ({ size: { w: 960, h: 540 }, ...(layer ? { layouts: { u1: { contents: new Doc().contents(), xml: ['<p:sp/>'], rels: [] } } } : {}) });
    const there = deckWith('Banner', false, '#ffffff', '#ffffff');
    const here = deckWith('Quote', true, '#ffffff', '#ffffff');
    there.master.art = art(true);
    here.master.art = art(false);
    there.master.art.size = here.master.art.size = { ...here.size };
    here.pasteSlides(there.copySlides([0]), false, 0);
    const id = here.slides[1].layout;
    expect(id).not.toBe('u1');
    expect(here.master.art?.layouts?.[id]?.xml).toEqual(['<p:sp/>']);
    // (and this deck's own u1 has none)
    expect(here.master.art?.layouts?.u1).toBeUndefined();
  });
});

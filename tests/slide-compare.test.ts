// @vitest-environment jsdom
// Review > Compare for slides: matching two versions of a deck, listing what differs, and
// accepting changes into this deck (each one undo step).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { compareDecks, matchSlides, slideDifferences } from '../src/deck/compare';
import { SlideComparePane, viewsOf } from '../src/ui/slide-compare';
import { solid } from '../src/deck/background';

/** A deck of Title and Content slides with these titles (and body text, when given). */
function deckOf(slides: { title: string; body?: string; atoms?: number }[], attach = false): Deck {
  const d = Deck.blank(new Doc());
  if (attach) d.attach();
  for (let i = 1; i < slides.length; i++) d.addSlide('title-content');
  d.editSlides('Fill', slides.map((_, i) => i), (doc, i) => {
    for (const c of [...doc.captions.values()]) {
      if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: slides[i].title }] });
      else if (c.ph && slides[i].body) doc.updateCaption(c.id, { runs: [{ text: slides[i].body! }] });
    }
    let prev = 0;
    for (let k = 0; k < (slides[i].atoms ?? 0); k++) {
      const a = doc.addAtom(400 + k * 30, 300);
      if (k) doc.addBond(prev, a.id, 1);
      prev = a.id;
    }
  });
  return d;
}

const titles = (d: Deck) => viewsOf(d).map((v) => v.contents.captions.find((c) => c.ph === 'title')?.runs.map((r) => r.text).join('') ?? '');

describe('matching slides', () => {
  it('pairs slides by title, then by place, and finds inserted and deleted ones', () => {
    const a = viewsOf(deckOf([{ title: 'Intro' }, { title: 'Methods' }, { title: 'Old results' }, { title: 'Thanks' }]));
    const b = viewsOf(deckOf([{ title: 'Intro' }, { title: 'Scope' }, { title: 'Methods' }, { title: 'New results' }, { title: 'Thanks' }]));
    const m = matchSlides(a, b);
    expect(m.pairs).toEqual([[0, 0], [1, 2], [2, 3], [3, 4]]);
    expect(m.onlyTheirs).toEqual([{ theirs: 1, after: 0 }]);
    expect(m.onlyMine).toEqual([]);
  });
  it('lists text, structure and title changes, and nothing for the same slide', () => {
    const [x] = viewsOf(deckOf([{ title: 'Yields', body: '85% over two steps', atoms: 3 }]));
    const [y] = viewsOf(deckOf([{ title: 'Yields', body: '91% over two steps', atoms: 4 }]));
    const [z] = viewsOf(deckOf([{ title: 'Yields', body: '85% over two steps', atoms: 3 }]));
    expect(slideDifferences(x, z)).toEqual([]);
    const diff = slideDifferences(x, y);
    expect(diff.some((l) => l.startsWith('Text changed'))).toBe(true);
    expect(diff).toContain('Structure changed');
    const [t] = viewsOf(deckOf([{ title: 'Yield table', body: '85% over two steps', atoms: 3 }]));
    expect(slideDifferences(x, t)[0]).toMatch(/^Title changed: "Yields" → "Yield table"/);
  });
  it('compares decks in this deck\'s order', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B', body: 'one' }, { title: 'C' }]);
    const b = deckOf([{ title: 'A' }, { title: 'B', body: 'two' }, { title: 'D' }]);
    const c = compareDecks(viewsOf(a), viewsOf(b));
    expect(c.map((x) => x.kind)).toEqual(['changed', 'changed']);
    expect(c[1].details[0]).toMatch(/Title changed/);
  });
  it('finds deleted slides', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B' }, { title: 'C' }]);
    const b = deckOf([{ title: 'A' }, { title: 'C' }]);
    const c = compareDecks(viewsOf(a), viewsOf(b));
    expect(c).toEqual([expect.objectContaining({ kind: 'deleted', mine: 1, title: 'B' })]);
  });
});

describe('backgrounds', () => {
  it('lists a slide\'s own background and hidden background graphics as changes', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B' }]);
    const b = deckOf([{ title: 'A' }, { title: 'B' }]);
    b.setBackground(solid('#203040'), [1]);
    expect(compareDecks(viewsOf(a), viewsOf(b))).toEqual([expect.objectContaining({ kind: 'changed', mine: 1, details: ['Background changed'] })]);
    const c = deckOf([{ title: 'A' }, { title: 'B' }]);
    c.setBackground(undefined, [0], true);
    expect(slideDifferences(viewsOf(a)[0], viewsOf(c)[0])).toEqual(['Background graphics hidden']);
    expect(slideDifferences(viewsOf(c)[0], viewsOf(a)[0])).toEqual(['Background graphics shown']);
  });
});

describe('accepting changes', () => {
  it('replaces a slide as one undo step', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B', body: 'one' }], true);
    const b = deckOf([{ title: 'A' }, { title: 'B', body: 'two' }]);
    expect(a.replaceSlide(1, b.copySlides([1]))).toBe(true);
    expect(viewsOf(a)[1].contents.captions.some((c) => c.runs.some((r) => r.text === 'two'))).toBe(true);
    a.undo();
    expect(viewsOf(a)[1].contents.captions.some((c) => c.runs.some((r) => r.text === 'one'))).toBe(true);
    a.redo();
    expect(viewsOf(a)[1].contents.captions.some((c) => c.runs.some((r) => r.text === 'two'))).toBe(true);
  });
  it('Accept All brings this deck in line with the other version', () => {
    const a = deckOf([{ title: 'Intro' }, { title: 'Methods', body: 'old' }, { title: 'Dropped' }, { title: 'Thanks' }], true);
    const b = deckOf([{ title: 'Intro' }, { title: 'Scope' }, { title: 'More scope' }, { title: 'Methods', body: 'new' }, { title: 'Thanks' }, { title: 'Backup' }]);
    const flashes: string[] = [];
    const pane = new SlideComparePane({ deck: () => a, flash: (m) => flashes.push(m), changed: () => {} });
    expect(pane.start(a, b, 'Reviewer.pptx')).toBe(5);
    (document.querySelector('.sc-bar button') as HTMLButtonElement).click();
    expect(titles(a)).toEqual(titles(b));
    expect(viewsOf(a)[3].contents.captions.some((c) => c.runs.some((r) => r.text === 'new'))).toBe(true);
    expect(flashes.at(-1)).toBe('Accepted 5 changes.');
    pane.close();
  });
  it('Reject leaves the deck alone and Accept one change at a time', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B' }], true);
    const b = deckOf([{ title: 'A' }, { title: 'New' }, { title: 'B' }]);
    const pane = new SlideComparePane({ deck: () => a, flash: () => {}, changed: () => {} });
    pane.start(a, b, 'b.pptx');
    const box = document.querySelector('.sc-pane:not([hidden])')!;
    const reject = [...box.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Reject') as HTMLButtonElement;
    reject.click();
    expect(titles(a)).toEqual(['A', 'B']);
    expect(box.querySelector('.sc-summary')!.textContent).toMatch(/All 1 change reviewed/);
    pane.close();
    pane.start(a, b, 'b.pptx');
    const accept = [...box.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Accept') as HTMLButtonElement;
    accept.click();
    expect(titles(a)).toEqual(['A', 'New', 'B']);
    pane.close();
  });

  // laptop bench pp-compare-decks: after Accept and Ctrl+Z the card still said Accepted, and
  // Accept All skipped it
  it('opens a change again when Undo takes it back, and accepts it again with Accept All', () => {
    const a = deckOf([{ title: 'Intro' }, { title: 'Methods', body: 'old' }, { title: 'Thanks' }], true);
    const b = deckOf([{ title: 'Intro' }, { title: 'Methods', body: 'new' }, { title: 'Thanks' }, { title: 'Backup' }]);
    const flashes: string[] = [];
    const pane = new SlideComparePane({ deck: () => a, flash: (m) => flashes.push(m), changed: () => {} });
    expect(pane.start(a, b, 'Reviewer.pptx')).toBe(2);
    const box = document.querySelector('.sc-pane:not([hidden])')!;
    const accepts = () => [...box.querySelectorAll('.sc-act button')].filter((x) => x.textContent === 'Accept') as HTMLButtonElement[];
    const states = () => [...box.querySelectorAll('.sc-item')].map((x) => x.className.replace('sc-item sc-', ''));
    accepts()[0].click();
    accepts()[0].click();
    expect(states()).toEqual(['accepted', 'accepted']);
    // Undo takes back the inserted slide: that card is open again
    a.undo();
    pane.deckChanged(a);
    expect(states()).toEqual(['accepted', 'open']);
    // and the replaced slide
    a.undo();
    pane.deckChanged(a);
    expect(states()).toEqual(['open', 'open']);
    expect(viewsOf(a)[1].contents.captions.some((c) => c.runs.some((r) => r.text === 'old'))).toBe(true);
    // Redo puts it back: accepted again
    a.redo();
    pane.deckChanged(a);
    expect(states()).toEqual(['accepted', 'open']);
    (document.querySelector('.sc-pane:not([hidden]) .sc-bar button') as HTMLButtonElement).click();
    expect(flashes.at(-1)).toBe('Accepted 1 change.');
    expect(titles(a)).toEqual(titles(b));
    expect(states()).toEqual(['accepted', 'accepted']);
    pane.close();
  });
});

describe('layouts of a deck\'s own, and a slide\'s own header and footer', () => {
  /** A deck of one slide with its own layout u1, named `name`, its title box at `y`, and these notes. */
  const withLayout = (name: string, y: number, notes: string): Deck => {
    const d = Deck.blank(new Doc());
    d.attach();
    const master = { ...d.master, layouts: [{ id: 'u1', name, boxes: [{ ph: 'title' as const, x: 0.1, y, w: 0.8, h: 0.15, justify: 'center' as const }] }] };
    d.load([d.makeSlide('u1', undefined, notes, {}, master)], d.size, master);
    return d;
  };

  it('lists a layout of its own that differs under the same id, and finds nothing more once it is accepted', () => {
    const a = withLayout('Quote', 0.1, 'mine'), b = withLayout('Big Number', 0.6, 'theirs');
    const before = slideDifferences(viewsOf(a)[0], viewsOf(b)[0]);
    expect(before).toContain('Layout changed');
    expect(a.replaceSlide(0, { ...b.copySlides([0]), version: true })).toBe(true);
    // (the accepted slide is the other version's, layout and all: comparing again finds no change)
    expect(compareDecks(viewsOf(a), viewsOf(b))).toEqual([]);
  });

  it('finds nothing for two decks whose own layout is the same under the same id', () => {
    const a = withLayout('Quote', 0.1, 'n'), b = withLayout('Quote', 0.1, 'n');
    expect(compareDecks(viewsOf(a), viewsOf(b))).toEqual([]);
  });

  it('lists a slide\'s own header and footer (Apply in Header & Footer) as a change', () => {
    const a = deckOf([{ title: 'A' }, { title: 'B' }]);
    const b = deckOf([{ title: 'A' }, { title: 'B' }]);
    b.slides[1].hf = { number: true, date: true, dateFixed: '1 January 2020' };
    expect(compareDecks(viewsOf(a), viewsOf(b))).toEqual([expect.objectContaining({ kind: 'changed', mine: 1, details: ['Header & Footer changed'] })]);
  });
});

describe('comparing a deck with many slides on one layout of its own', () => {
  it('reads each layout of the deck\'s own once, not once a slide', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    // (a layout that counts how often it is read: a layout can hold large pictures, so its key is built once)
    let reads = 0;
    const def = { id: 'u1', boxes: [{ ph: 'title' as const, x: 0.1, y: 0.1, w: 0.8, h: 0.15, justify: 'center' as const }] } as { id: string; name: string; boxes: unknown[] };
    Object.defineProperty(def, 'name', { enumerable: true, get: () => { reads++; return 'Quote'; } });
    const master = { ...d.master, layouts: [def as never] };
    d.load([0, 1, 2, 3].map((i) => d.makeSlide('u1', undefined, `n${i}`, {}, master)), d.size, master);
    reads = 0;
    const views = viewsOf(d);
    expect(views).toHaveLength(4);
    expect(new Set(views.map((v) => v.layout)).size).toBe(1);
    expect(reads).toBe(1);
  });
});

describe('a layout pasted under the id of one deleted here', () => {
  it('does not show the deleted layout\'s template artwork', () => {
    // this deck once had its own layout u1 with template artwork; the layout is gone, its artwork left
    const a = Deck.blank(new Doc());
    a.attach();
    const stale = { contents: new Doc().contents(), xml: ['<p:sp>Old Logo</p:sp>'], rels: [] };
    const master = { ...a.master, art: { size: a.size, layouts: { u1: stale } } };
    a.load([a.makeSlide('title-content', undefined, '', {}, master)], a.size, master);
    // the other deck's own layout u1, with no artwork of its own
    const b = Deck.blank(new Doc());
    b.attach();
    const theirs = { ...b.master, layouts: [{ id: 'u1', name: 'Quote', boxes: [{ ph: 'title' as const, x: 0.1, y: 0.1, w: 0.8, h: 0.15, justify: 'center' as const }] }] };
    b.load([b.makeSlide('u1', undefined, '', {}, theirs)], b.size, theirs);
    expect(a.pasteSlides(b.copySlides([0]))).toBe(1);
    const id = a.slides[1].layout;
    expect(a.master.layouts?.some((l) => l.id === id)).toBe(true);
    expect(a.master.art?.layouts?.[id]).toBeUndefined();
  });
});

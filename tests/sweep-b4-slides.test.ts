// @vitest-environment jsdom
// Sweep batch 4, slides and animation: one block per bug found by reading the code.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';

function deck(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addSlide('title-content');
  return d;
}

describe('Change Slide Size scales freeform shapes and tables', () => {
  it('moves and scales a freeform shape\'s corners and a table\'s columns with Ensure Fit', () => {
    const d = deck();
    d.go(1);
    d.host.edit('Shape', () => {
      d.host.addShape({ kind: 'geo', geo: 'freeform', x1: 100, y1: 100, x2: 300, y2: 200, poly: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 200, y: 200 }], lineWidth: 4 } as never);
      d.host.addShape({
        kind: 'table', x1: 100, y1: 300, x2: 300, y2: 340,
        table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', lineW: 2, rowH: [{ h: 40 }] },
      } as never);
    });
    // 960x540 to 720x540 with Ensure Fit: k = 0.75 about the middle (as the master items test does)
    d.setSize({ w: 720, h: 540 }, 'fit');
    const shapes = [...d.docOf(d.index).shapes.values()];
    const free = shapes.find((s) => s.poly)!;
    expect(free.poly![0].x).toBeCloseTo(360 + (100 - 480) * 0.75, 6);
    expect(free.poly![0].y).toBeCloseTo(270 + (100 - 270) * 0.75, 6);
    expect(free.poly![0].x).toBeCloseTo(free.x1, 6);
    expect(free.lineWidth).toBeCloseTo(3, 6);
    const table = shapes.find((s) => s.table)!.table!;
    expect(table.cols).toEqual([75, 75]);
    expect(table.rowH![0]!.h).toBeCloseTo(30, 6);
    expect(table.lineW).toBeCloseTo(1.5, 6);
  });
  it('moves a freeform shape\'s corners with it when slides are centred (pasted from another size)', () => {
    const d = deck();
    d.go(1);
    d.host.edit('Shape', () => d.host.addShape({ kind: 'geo', geo: 'freeform', x1: 100, y1: 100, x2: 300, y2: 200, poly: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 200, y: 200 }] } as never));
    d.setSize({ w: 720, h: 540 }, 'centre');
    const free = [...d.docOf(d.index).shapes.values()].find((s) => s.poly)!;
    expect(free.x1).toBe(-20);
    expect(free.poly![0].x).toBe(-20);
  });
});

describe('Presentation Compare', () => {
  const caption = (d: Doc, text: string, bold: boolean, y: number) => d.edit('Add', () => d.addCaption({ x: 100, y, justify: 'left', runs: [{ text, ...(bold ? { bold: true } : {}) }] }));
  it('does not report slides as changed when two boxes share their words but differ in style', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const a = new Doc(), b = new Doc();
    caption(a, 'Yield', true, 100); caption(a, 'Yield', false, 200);
    // the same two boxes, found in the other order
    caption(b, 'Yield', false, 200); caption(b, 'Yield', true, 100);
    expect(slideDifferences({ layout: 'x', contents: a.contents(), notes: '' }, { layout: 'x', contents: b.contents(), notes: '' })).toEqual([]);
  });
  it('still reports a box whose style changed', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const a = new Doc(), b = new Doc();
    caption(a, 'Yield', true, 100);
    caption(b, 'Yield', false, 100);
    expect(slideDifferences({ layout: 'x', contents: a.contents(), notes: '' }, { layout: 'x', contents: b.contents(), notes: '' })).toEqual(['Text formatting changed (1 text box)']);
  });
  it('Accept Change brings the references the slide shows, and Undo takes them away', async () => {
    const { blankRef } = await import('../src/document/references');
    const ref = { ...blankRef('article', 'r-x'), authors: ['Smith, John'], title: 'Textbook Paper', journal: 'J. Am. Chem. Soc.', year: '2020', volume: '142', pages: '1-5', doi: '10.1000/example.1' };
    const mine = deck(), theirs = deck();
    theirs.setRefs({ list: [ref] });
    theirs.setSlideRefs([1], ['r-x']);
    expect(mine.references).toHaveLength(0);
    expect(mine.replaceSlide(1, theirs.copySlides([1]))).toBe(true);
    expect(mine.references.map((r) => r.doi)).toEqual(['10.1000/example.1']);
    expect(mine.slides[1].refs).toEqual([mine.references[0].id]);
    mine.undo();
    expect(mine.references).toHaveLength(0);
    mine.redo();
    expect(mine.references).toHaveLength(1);
  });
});

describe('Presentation Compare, structures and arrows', () => {
  const view = (d: Doc) => ({ layout: 'x', contents: d.contents(), notes: '' });
  /** CHFClBr drawn with a wedge to Br; `mirror` flips it left to right (the other enantiomer). */
  function centre(mirror: boolean): Doc {
    const d = new Doc();
    d.edit('Add', () => {
      const m = mirror ? -1 : 1;
      const c = d.addAtom(300, 300);
      const f = d.addAtom(300 + m * 30, 270, 0, { z: 9, label: 'F' } as never);
      const cl = d.addAtom(300 - m * 30, 270, 0, { z: 17, label: 'Cl' } as never);
      const br = d.addAtom(300 + m * 30, 330, 0, { z: 35, label: 'Br' } as never);
      const h = d.addAtom(300 - m * 30, 330, 0, { z: 1, label: 'H' } as never);
      d.addBond(c.id, f.id, 1); d.addBond(c.id, cl.id, 1); d.addBond(c.id, br.id, 1, 'wedge'); d.addBond(c.id, h.id, 1);
    });
    return d;
  }
  it('tells a wedged centre from its mirror image (the other enantiomer)', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    expect(slideDifferences(view(centre(false)), view(centre(false)))).toEqual([]);
    expect(slideDifferences(view(centre(false)), view(centre(true)))).toContain('Structure changed');
  });
  it('reports a reaction arrow turned round', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const make = (flip: boolean) => {
      const d = new Doc();
      d.edit('Add', () => d.addArrow(flip ? { tail: { x: 400, y: 200 }, head: { x: 300, y: 200 } } : { tail: { x: 300, y: 200 }, head: { x: 400, y: 200 } }));
      return d;
    };
    expect(slideDifferences(view(make(false)), view(make(false)))).toEqual([]);
    expect(slideDifferences(view(make(false)), view(make(true)))).toEqual(['Arrow changed']);
  });
  it('reports slides that differ only in transition, animations or hidden state', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const base = view(new Doc());
    const same = { ...base, show: { hidden: false } };
    expect(slideDifferences(same, { ...base, show: { hidden: false } })).toEqual([]);
    expect(slideDifferences(same, { ...base, show: { hidden: true } })).toEqual(['Slide hidden']);
    expect(slideDifferences(same, { ...base, show: { transition: { kind: 'fade', dur: 1 } } })).toEqual(['Transition changed']);
    expect(slideDifferences(same, { ...base, show: { anims: [{ target: { kind: 'caption', id: 1 }, effect: 'fade', start: 'click', dur: 1, delay: 0 } as never] } })).toEqual(['Animations changed']);
  });
});

describe('Compare, accepting inserted slides one by one', () => {
  function named(titles: string[]): Deck {
    const d = Deck.blank(new Doc());
    d.attach();
    for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
    d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
      for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
    });
    return d;
  }
  const order = (d: Deck) => d.slides.map((_, i) => [...d.docOf(i).captions.values()].find((c) => c.ph === 'title')!.runs.map((r) => r.text).join(''));
  it('keeps the other version\'s order when the later one is accepted first', async () => {
    const { SlideComparePane } = await import('../src/ui/slide-compare');
    const a = named(['A', 'D']);
    const b = named(['A', 'B', 'C', 'D']);
    const pane = new SlideComparePane({ deck: () => a, flash: () => {}, changed: () => {} });
    expect(pane.start(a, b, 'b.pptx')).toBe(2);
    const box = document.querySelector('.sc-pane:not([hidden])')!;
    const accepts = () => [...box.querySelectorAll('.sc-act button')].filter((x) => x.textContent === 'Accept') as HTMLButtonElement[];
    // C first, then B
    accepts()[1].click();
    accepts()[0].click();
    expect(order(a)).toEqual(['A', 'B', 'C', 'D']);
    pane.close();
  });
});

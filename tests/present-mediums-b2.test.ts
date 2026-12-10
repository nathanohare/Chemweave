// @vitest-environment jsdom
//
// Presentation fixes from outside reviews (second batch):
// - slides pasted from another presentation keep their citations pointing at their references;
// - Undo and Redo in a drawing box over a presentation take back the box's drawing, not the slide's,
//   and drawing in the box adds nothing to the slide's undo list.
// Values are the tests' own text and settings (no chemistry values).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { blankRef, type Reference } from '../src/document/references';

const ref = (id: string, extra: Partial<Reference> = {}): Reference => ({
  ...blankRef('article', id),
  authors: ['Smith, John'], title: 'Another', journal: 'J. Am. Chem. Soc.', year: '2020', volume: '142', pages: '1234–1240', doi: '10.1021/jacs.0c00001',
  ...extra,
});

function deck(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('title-content');
  return d;
}

describe('slides pasted from another presentation', () => {
  it('keep their citations pointing at the references they cite', () => {
    const a = deck(2);
    a.setRefs({ list: [ref('r-b')] });
    a.setSlideRefs([1], ['r-b']);
    a.go(1);
    a.host.edit('Text', () => a.host.addCaption({ x: 50, y: 200, justify: 'left', runs: [{ text: 'Yields' }, { text: '*', cite: 'r-b' }] }));
    const b = deck(1);
    // the same reference under its own id here
    b.setRefs({ list: [ref('r-own')] });
    a.detach();
    b.attach();
    b.pasteSlides(a.copySlides([1]));
    const runs = [...b.docOf(1).captions.values()].flatMap((c) => c.runs).filter((r) => r.cite);
    expect(runs.map((r) => r.cite)).toEqual(['r-own']);
    expect(runs[0].text).not.toBe('[?]');
  });

  it('follow a reference renamed because its id was taken here', () => {
    const a = deck(2);
    a.setRefs({ list: [ref('r-b')] });
    a.setSlideRefs([1], ['r-b']);
    a.go(1);
    a.host.edit('Text', () => a.host.addCaption({ x: 50, y: 200, justify: 'left', runs: [{ text: 'Yields' }, { text: '*', cite: 'r-b' }] }));
    const b = deck(1);
    // another paper under the same id here
    b.setRefs({ list: [ref('r-b', { title: 'A different paper', doi: '10.1000/example.1', year: '2001' })] });
    a.detach();
    b.attach();
    b.pasteSlides(a.copySlides([1]));
    const cite = [...b.docOf(1).captions.values()].flatMap((c) => c.runs).find((r) => r.cite)!.cite!;
    expect(cite).not.toBe('r-b');
    expect(b.references.find((r) => r.id === cite)?.title).toBe('Another');
    expect(b.slides[1].refs).toEqual([cite]);
  });
});

// main.ts runs the whole app when imported, so this reads its source
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (start: string) => { const at = main.indexOf(start); return main.slice(at, main.indexOf('\n}\n', at) + 2); };

describe('a drawing box over a presentation', () => {
  it('has Undo and Redo of its own', () => {
    for (const f of ['function undo(): void {', 'function redo(): void {', 'function historyStep(redo: boolean): string | null {']) expect(fn(f)).toContain('drawingOnTop() ? null : deckNow()');
  });
  it('lends the slide\'s edit hooks while it is open', () => {
    const open = fn('function editCellStructure(');
    const lend = open.indexOf('if (boxLendsTab({ area: !!area, deck: !!owner.deck, boxed })) {');
    expect(lend).toBeGreaterThan(0);
    expect(open.indexOf('doc.onCommit = doc.onAmend = doc.onDrop = null;', lend)).toBeLessThan(open.indexOf('if (area) {', lend));
    // and gives them back whatever the box was
    const close = fn('function finishCellStructure(keep: boolean): void {');
    expect(close).toMatch(/\n {2}if \(kbLent\) \{\n {4}doc\.onCommit = kbLent\.commit;/);
  });
});

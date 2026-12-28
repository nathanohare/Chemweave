// @vitest-environment jsdom
//
// A hidden structure is written with no alt text of its own on the picture, and keeps the text typed for it.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

describe('typed alt text on a hidden structure', () => {
  it('is still there when the presentation is opened again', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    const doc = d.docOf(0);
    doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100), b = doc.addAtom(114, 100);
      doc.addBond(a.id, b.id);
      doc.updateAtom(a.id, { alt: 'Ethane' });
      for (const x of [a, b]) doc.atoms.get(x.id)!.ole = { id: 1, hidden: true } as never;
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(1); } });
    expect(readPptx(bytes).slides[0].contents.atoms.map((a) => a.alt).filter(Boolean)).toEqual(['Ethane']);
  });
});

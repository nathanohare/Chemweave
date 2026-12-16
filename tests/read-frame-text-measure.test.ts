// @vitest-environment jsdom
//
// Opening a drawing or slide whose frame was saved without its members: the frame takes what lies
// inside it, and text counts as inside only when all of it is, measured as it is laid out, not by the
// point where it starts. A caption tied to a structure in a ChemDraw file without a saved box is tied
// by its whole box too (issue #573). Only the drawing's own geometry is checked (no chemistry values).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { plainMeasure } from '../src/chem/reaction';

const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };
const LONG = 'A long line of text past the edge';

/** A frame 0..200 square, saved with no members; short text well inside it, long text starting just inside its right edge. */
function framed(d: Doc): void {
  d.edit('t', () => {
    d.addCaption({ x: 20, y: 100, runs: [{ text: 'In' }], justify: 'left' });
    d.addCaption({ x: 190, y: 100, runs: [{ text: LONG }], justify: 'left' });
    d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 200, color: '#000000', frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: false } });
  });
}

/** The texts of the frame's members, and the long text's measured right edge. */
function membersOf(d: Doc): { texts: string[]; longRight: number } {
  const f = [...d.shapes.values()].find((s) => s.frame)!.frame!;
  const texts = f.captions.map((id) => d.captions.get(id)!.runs.map((r) => r.text).join(''));
  const long = [...d.captions.values()].find((c) => c.runs[0]?.text === LONG)!;
  return { texts, longRight: plainMeasure(d).captionBox(long).x2 };
}

describe('a frame read from a file without its members', () => {
  it('in a ChemDraw file takes text only when all of it is inside, measured as laid out', () => {
    const d = new Doc();
    framed(d);
    const back = readCdxml(writeCdxml(d)).doc;
    const { texts, longRight } = membersOf(back);
    expect(longRight).toBeGreaterThan(200);
    expect(texts).toEqual(['In']);
  });

  it('in a PowerPoint file takes text only when all of it is inside, measured as laid out', async () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    framed(deck.docOf(0));
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    const d = new Doc();
    d.restoreContents(readPptx(bytes).slides[0].contents);
    const { texts, longRight } = membersOf(d);
    expect(longRight).toBeGreaterThan(200);
    expect(texts).toEqual(['In']);
  });
});

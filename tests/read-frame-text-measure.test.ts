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
import { Deck, textStyles } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { plainMeasure } from '../src/chem/reaction';
import { fillFrameMembers } from '../src/editor/frames';
import { fillAttachments } from '../src/editor/attached';
import type { Measure } from '../src/editor/arrange';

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

/** plainMeasure, counting how many times each atom's label and each caption is measured. */
function counting(d: Doc): { m: Measure; atoms: () => number; caps: () => number } {
  const p = plainMeasure(d);
  let a = 0, c = 0;
  return { m: { atomBoxes: (x) => { a++; return p.atomBoxes(x); }, captionBox: (x) => { c++; return p.captionBox(x); } }, atoms: () => a, caps: () => c };
}

/** Three structures with labels (ethanol drawn C–C–O, three times), side by side. */
function threeStructures(d: Doc): number {
  let n = 0;
  d.edit('m', () => {
    for (let i = 0; i < 3; i++) {
      const c1 = d.addAtom(100 * i, 0, 6).id, c2 = d.addAtom(100 * i + 20, 0, 6).id, o = d.addAtom(100 * i + 30, 17, 8).id;
      d.addBond(c1, c2, 1); d.addBond(c2, o, 1);
      n += 3;
    }
  });
  return n;
}

describe('opening a file with many frames and tied captions', () => {
  it('measures each label and text once for all the empty frames, not again for each frame', () => {
    const d = new Doc();
    const atoms = threeStructures(d);
    d.edit('f', () => {
      d.addCaption({ x: 10, y: 40, runs: [{ text: 'Ethanol' }], justify: 'left' });
      for (let i = 0; i < 4; i++) d.addShape({ kind: 'rect', x1: 100 * i - 10, y1: -20, x2: 100 * i + 50, y2: 60, color: '#000000', frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: false } });
    });
    const k = counting(d);
    d.edit('fill', () => fillFrameMembers(d, k.m));
    // (four frames: each one measured everything again before)
    expect(k.atoms()).toBeLessThanOrEqual(atoms);
    expect(k.caps()).toBeLessThanOrEqual(1);
    // and each frame still took what lies inside it: the first frame its structure and the text
    const first = [...d.shapes.values()].find((s) => s.frame && s.x1 === -10)!.frame!;
    expect(first.atoms.length).toBe(3);
    expect(first.captions.length).toBe(1);
  });

  it('measures each structure once for all the tied captions without a saved place, not again for each caption', () => {
    const d = new Doc();
    const atoms = threeStructures(d);
    const caps: number[] = [];
    d.edit('c', () => {
      for (let i = 0; i < 3; i++) for (const dy of [30, 45]) caps.push(d.addCaption({ x: 100 * i, y: dy, runs: [{ text: 'Label' }], justify: 'left', attach: { atoms: [], side: 'below', gap: 4, shift: 0, role: 'caption' } }).id);
    });
    const k = counting(d);
    d.edit('tie', () => fillAttachments(d, k.m));
    // (six captions: each one measured every structure again before)
    expect(k.atoms()).toBeLessThanOrEqual(atoms);
    // and each is tied to the structure above it
    for (const [j, id] of caps.entries()) {
      const tied = d.captions.get(id)!.attach!.atoms;
      expect(tied.length).toBe(3);
      expect(d.atoms.get(tied[0])!.x).toBeGreaterThanOrEqual(100 * Math.floor(j / 2));
      expect(d.atoms.get(tied[0])!.x).toBeLessThan(100 * Math.floor(j / 2) + 100);
    }
  });
});

describe('a slide read from a PowerPoint file, its frame saved without its members', () => {
  it('measures placeholder text at its layout\'s size, not the drawing\'s text size, to find what lies inside', async () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const d0 = deck.docOf(0);
    // (title text, at 36 pt on the title layout, starting halfway across a frame 200 pt wide: wider than the half
    // left at that size; at the drawing's 20 pt it would fit)
    d0.edit('t', () => {
      d0.addCaption({ x: 100, y: 100, runs: [{ text: 'Title Text' }], justify: 'left', ph: 'title' });
      d0.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 200, color: '#000000', frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: false } });
    });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    const read = readPptx(bytes);
    const d = new Doc();
    d.restoreContents(read.slides[0].contents);
    d.textStyles = textStyles(read.master, read.slides[0].layout);
    const title = [...d.captions.values()].find((c) => c.runs[0]?.text === 'Title Text')!;
    expect(plainMeasure(d).captionBox(title).x2).toBeGreaterThan(200);
    expect([...d.shapes.values()].find((s) => s.frame)!.frame!.captions).not.toContain(title.id);
  });
});

describe('a centered or right-aligned text in a hand-made ChemDraw file with no box saved', () => {
  // (p is the text's middle or right end, as ChemDraw saves it and as a text box's p is read here)
  const page = (just: string) => '<?xml version="1.0" encoding="UTF-8"?><CDXML><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable>'
    + `<page id="1"><t id="5" p="200 100" Justification="${just}"><s font="3" size="10" face="0">A line of text</s></t></page></CDXML>`;
  const box = (just: string) => {
    const d = readCdxml(page(just)).doc;
    return plainMeasure(d).captionBox([...d.captions.values()][0]);
  };
  it('is laid out from p as its alignment says, not starting at p (outside review)', () => {
    const right = box('Right'), mid = box('Center'), left = box('Left');
    expect(left.x2 - left.x1).toBeGreaterThan(40);
    expect(left.x1).toBeCloseTo(200, 0);
    expect(right.x2).toBeCloseTo(200, 0);
    expect((mid.x1 + mid.x2) / 2).toBeCloseTo(200, 0);
  });
});

describe('a label centred on its atom', () => {
  it('is measured centred, as drawn, not running right from its first letter (outside review)', () => {
    const d = new Doc();
    const id = d.edit('m', () => {
      const c = d.addAtom(100, 100, 6).id, si = d.addAtom(130, 100, 14).id;
      d.addBond(c, si, 1);
      d.updateAtom(si, { label: 'SiMe3' });
      return si;
    });
    const mid = (a: Parameters<Measure['atomBoxes']>[0]) => {
      const bs = plainMeasure(d).atomBoxes(a);
      return (Math.min(...bs.map((b) => b.x1)) + Math.max(...bs.map((b) => b.x2))) / 2;
    };
    const plain = mid(d.atoms.get(id)!);
    d.edit('c', () => d.updateAtom(id, { centred: true }));
    const centred = mid(d.atoms.get(id)!);
    // (left as it was: the first letter on the atom, the rest running right)
    expect(plain).toBeGreaterThan(135);
    expect(centred).toBeCloseTo(130, 0);
  });
});

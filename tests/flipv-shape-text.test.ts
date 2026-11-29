// A vertically flipped shape's text is drawn upside down, as PowerPoint draws it (laptop bench
// run on 0.1.293: a callout with Flip Vertical, xfrm flipV="1" and a plain bodyPr, shows its
// text turned a half turn in PowerPoint). A horizontal flip leaves the text reading normally.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck, WIDE } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import type { Item } from '../src/render/vector';

type TextItem = Extract<Item, { kind: 'text' }>;

function textOf(flip: { flipH?: boolean; flipV?: boolean }): TextItem {
  const doc = new Doc();
  doc.bulk(() => { doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 300, y2: 200, text: { runs: [{ text: 'Callout' }] }, ...flip } as never); });
  const page = { size: WIDE, master: Deck.blank(new Doc()).master, layout: 'blank' as const, index: 0, view: { x1: 0, y1: 0, x2: WIDE.w, y2: WIDE.h } };
  const t = recordSlide(page, doc).find((it): it is TextItem => it.kind === 'text' && it.text.includes('Callout'));
  expect(t).toBeDefined();
  return t!;
}

const turn = (t: TextItem) => ((((t.angle ?? 0) % 360) + 360) % 360);

describe('text in a flipped shape', () => {
  it('reads normally in a shape that is not flipped, or flipped across', () => {
    expect(turn(textOf({}))).toBeCloseTo(0);
    expect(turn(textOf({ flipH: true }))).toBeCloseTo(0);
  });

  it('is turned upside down in a shape flipped vertically, about the shape\'s middle', () => {
    const plain = textOf({}), flipped = textOf({ flipV: true });
    expect(turn(flipped)).toBeCloseTo(180);
    // the half turn about the middle (200, 150) puts the text's start where the plain text ends
    expect(flipped.x).toBeCloseTo(400 - plain.x, 0);
    expect(flipped.y).toBeCloseTo(300 - plain.y, 0);
  });

  it('is upside down too when flipped both ways (a half turn)', () => {
    expect(turn(textOf({ flipH: true, flipV: true }))).toBeCloseTo(180);
  });
});

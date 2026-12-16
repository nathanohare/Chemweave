// @vitest-environment jsdom
//
// The Animations tab's motion path markers start from the middle of a text box, as the show moves
// it: the text box is measured as it is laid out, not as a point at its corner (the show's own
// boxes already were; this was the same mistake on the editing side). Only the drawing's own
// geometry is checked (no chemistry values).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { AnimationUI } from '../src/ui/animation-ui';
import { newAnim, type Anim } from '../src/deck/animation';
import { plainMeasure } from '../src/chem/reaction';

const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

/** A canvas that keeps the points of each path drawn (moveTo/lineTo) and ignores the rest. */
function recorder() {
  const moves: { x: number; y: number }[] = [];
  const ctx = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'moveTo' ? (x: number, y: number) => moves.push({ x, y }) : () => undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, moves };
}

describe('motion path markers on a text box', () => {
  it('start from the middle of the text as laid out, not from its corner', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A long line of text on the slide' }], justify: 'left' }));
    const anims: Anim[] = [{ ...newAnim({ kind: 'caption', id: c.id }, 'path'), path: 'M 0 0 L 0 0.1 E' }];
    const { ctx, moves } = recorder();
    const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    (AnimationUI.prototype as unknown as { drawMarkers(c: CanvasRenderingContext2D, s: number): void }).drawMarkers.call(fake, ctx, 1);
    const b = plainMeasure(doc).captionBox(doc.captions.get(c.id)!);
    // the text is far wider than tall: its middle is well to the right of where it starts
    expect(b.x2 - b.x1).toBeGreaterThan(60);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves[0].x).toBeCloseTo((b.x1 + b.x2) / 2, 3);
    expect(moves[0].y).toBeCloseTo((b.y1 + b.y2) / 2, 3);
  });
});

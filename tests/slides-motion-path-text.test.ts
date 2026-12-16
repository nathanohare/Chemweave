// @vitest-environment jsdom
//
// The Animations tab's motion path markers start from the middle of a text box, as the show moves
// it: the text box is measured as it is laid out, not as a point at its corner (the show's own
// boxes already were; this was the same mistake on the editing side). Only the drawing's own
// geometry is checked (no chemistry values).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { AnimationUI, markerBox } from '../src/ui/animation-ui';
import { commentAnchor, freeSpot } from '../src/ui/slide-comments';
import { newAnim, slideParts, type Anim } from '../src/deck/animation';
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

describe('the boxes the markers are drawn from', () => {
  it('are measured once and kept until the slide changes (the markers are drawn on every repaint)', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A long line of text on the slide' }], justify: 'left' }));
    const part = () => slideParts(doc).find((p) => p.sel.captions.has(c.id))!;
    const first = markerBox(doc, part());
    // (the same box, not measured again, for a part found afresh while nothing changed)
    expect(markerBox(doc, part())).toBe(first);
    expect(first).toEqual(plainMeasure(doc).captionBox(doc.captions.get(c.id)!));
    // changed: measured again
    doc.edit('Move', () => doc.updateCaption(c.id, { x: 150 }));
    const moved = markerBox(doc, part());
    expect(moved).not.toBe(first);
    expect(moved!.x1 - first!.x1).toBeCloseTo(50, 6);
  });

  it('are measured again after a step given up, whose version number comes round again (Doc.restoreVersion)', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A long line of text on the slide' }], justify: 'left' }));
    const part = () => slideParts(doc).find((p) => p.sel.captions.has(c.id))!;
    const version = doc.version;
    // (a step made only to write the file, as a save with the page grid makes, measured in between, then given up)
    doc.begin('Save');
    doc.updateCaption(c.id, { x: 300 });
    expect(markerBox(doc, part())!.x1).toBeGreaterThan(290);
    doc.abandon();
    doc.restoreVersion(version);
    // a real change after it reaches the same version number the given-up step had
    doc.edit('Move', () => doc.updateCaption(c.id, { x: 150 }));
    expect(markerBox(doc, part())).toEqual(plainMeasure(doc).captionBox(doc.captions.get(c.id)!));
  });
});

describe('a new slide comment beside the selection', () => {
  const sel = (captions: number[]) => ({ atoms: new Set<number>(), captions: new Set(captions), arrows: new Set<number>(), shapes: new Set<number>() });
  it('goes just right of the selection as drawn, level with its top', () => {
    expect(commentAnchor(sel([1]), () => ({ x1: 100, y1: 90, x2: 230.5, y2: 110 }))).toEqual({ x: 234.5, y: 90 });
  });
  it('goes just left of a selection at the slide\'s right edge, not over it (outside review)', () => {
    // (a 960-point slide, a 40-point marker at scale 1; kept on the slide, a marker on the right sat over the text)
    const b = { x1: 800, y1: 90, x2: 955, y2: 110 };
    const fit = { slideW: 960, markerW: 40 };
    const at = freeSpot(commentAnchor(sel([1]), () => b, fit)!, [], { w: 960, h: 540 }, 1);
    expect(at.x + fit.markerW).toBeLessThanOrEqual(b.x1);
    expect(at.y).toBe(90);
    // (with room on the right, still on the right)
    expect(commentAnchor(sel([1]), () => ({ x1: 100, y1: 90, x2: 230.5, y2: 110 }), fit)).toEqual({ x: 234.5, y: 90 });
    // (a selection across the whole slide: no room either side, so on the right as before)
    expect(commentAnchor(sel([1]), () => ({ x1: 10, y1: 90, x2: 955, y2: 110 }), fit)).toEqual({ x: 959, y: 90 });
  });
  it('goes in the corner with nothing selected, without measuring anything', () => {
    let asked = false;
    expect(commentAnchor(sel([]), () => { asked = true; return { x1: 0, y1: 0, x2: 1, y2: 1 }; })).toBeNull();
    expect(asked).toBe(false);
  });
});

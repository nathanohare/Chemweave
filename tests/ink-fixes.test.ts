// @vitest-environment jsdom
// Ink kept from a slide show, and the hand beside a stylus: what was wrong before the Draw tab too.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { flatten, inkOutline } from '../src/design/geo';
import { installPenAndTouch } from '../src/editor/touch';
import { stackItems } from '../src/editor/stacking';
import { writePptx } from '../src/io/pptx-write';
import { inkShape } from '../src/ui/show-ink';

describe('ink kept from a slide show', () => {
  it('is as wide at a sharp turn as along the line', () => {
    // an L, 24 wide: across its corner from inside to outside, it is 24 times the square root of 2
    // less what the round corner takes, 12 + 12 times the square root of 2
    const rings = flatten(inkOutline([{ x: 0, y: 0 }, { x: 0, y: 80 }, { x: 90, y: 80 }], 24));
    const out = Math.max(...rings.flat().map((p) => (p.y - p.x) / Math.SQRT2));
    // (the farthest the outline goes from the corner (0, 80), down and to the left: the pen's radius)
    expect(out - 80 / Math.SQRT2).toBeCloseTo(12, 1);
    // halfway down the first leg the outline is the pen's radius to either side
    const at40 = rings.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]] as const)).filter(([a, b]) => (a.y <= 40) !== (b.y <= 40)).map(([a, b]) => a.x + ((40 - a.y) / (b.y - a.y)) * (b.x - a.x));
    expect(Math.min(...at40)).toBeCloseTo(-12, 1);
    expect(Math.max(...at40)).toBeCloseTo(12, 1);
  });
  it('goes in front of the pictures, and into PowerPoint as a line with round ends', async () => {
    const doc = new Doc();
    doc.edit('Set', () => {
      doc.addShape(inkShape({ tool: 'pen', color: '#e53935', width: 3, pts: [{ x: 10, y: 10 }, { x: 60, y: 60 }] })!);
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 80, y2: 80 });
    });
    expect(stackItems(doc).map((it) => doc.shapes.get(it.ids[0])!.kind)).toEqual(['rect', 'geo']);
    const d = new Deck(new Doc());
    d.load([d.makeSlide('blank', doc.contents())], d.size, d.master);
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((x, i) => ({ layout: x.layout, doc: d.docOf(i), notes: x.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    expect(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml'])).toContain(`<a:ln w="${3 * 12700}" cap="rnd">`);
  });
});

describe('the hand on the screen while a stylus draws', () => {
  it('does not move the page', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const view = { ox: 0, oy: 0, scale: 1 };
    installPenAndTouch({ overlay: el, view, requestScene: () => {}, abandonPress: () => {} });
    const ev = (type: string, id: number, x: number, y: number, pointerType = 'touch') => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType, clientX: x, clientY: y, buttons: 1, bubbles: true, cancelable: true }));
    ev('pointerdown', 9, 50, 50, 'pen');
    ev('pointerdown', 1, 200, 300);
    ev('pointermove', 1, 200, 340);
    expect(view).toEqual({ ox: 0, oy: 0, scale: 1 });
    el.remove();
  });
});

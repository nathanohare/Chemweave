// A picture whose effects hide part of it (cut to a shape, its background removed, a color made see-through) is drawn
// from a decoded copy. When that copy can't be made (its image timed out or failed to decode, or there is no browser, as on
// the command line) a picture given to someone (Word, PowerPoint, Copy as SVG, a PDF) leaves it out, never the whole
// original with the hidden part in it (#1147 outside review, #1130). Run without a browser, so no effects are worked in.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { recordPicture, pictureSvgToShare } from '../src/render/picture';
import { newDocument, paraFromStyle, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { documentMeasure } from '../src/text/font-measure';
import type { TextRun } from '../src/model';

const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function drawingWith(fx: Record<string, unknown> | undefined): Doc {
  const d = new Doc();
  d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: SRC, px: { w: 1, h: 1 }, look: { line: 1 }, ...(fx ? { fx } : {}) } as never));
  return d;
}
const images = (items: { kind: string; src?: string }[]) => items.filter((i) => i.kind === 'image');

describe('a picture whose effects hide part of it, not worked in (#1147 outside review)', () => {
  it('is left out of a recorded picture (Word, PowerPoint, the command line) and counted as missed', () => {
    for (const fx of [{ bg: { keep: [], drop: [] } }, { clear: '#ffffff' }, { shape: 'ellipse' }]) {
      const pic = recordPicture(drawingWith(fx));
      expect(pic).not.toBeNull();
      expect(images(pic!.items).map((i) => i.src)).not.toContain(SRC);
      expect(pic?.missed ?? 0).toBe(1);
    }
  });

  it('counts it as missed in Copy as SVG, and the SVG does not hold the original', async () => {
    const pic = recordPicture(drawingWith({ clear: '#ffffff' }));
    // (the picture's frame is still drawn, so there is a picture to give)
    expect(pic).not.toBeNull();
    const got = await pictureSvgToShare(pic!);
    expect(got.missed).toBe(1);
    expect(got.svg).not.toContain(SRC);
  });

  it('still gives a picture whose effects hide nothing, or none at all', () => {
    for (const fx of [{ recolor: { kind: 'grey' } }, undefined]) {
      const pic = recordPicture(drawingWith(fx));
      expect(pic && images(pic.items).map((i) => i.src)).toEqual([SRC]);
      expect(pic?.missed ?? 0).toBe(0);
    }
  });

  it('is left out of a document\'s PDF pages', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    const look = { font: 'Calibri', size: 11 };
    const d = newDocument();
    const pic: DocObject = { kind: 'picture', src: SRC, w: 100, h: 50, px: { w: 1, h: 1 }, fx: { clear: '#ffffff' } } as DocObject;
    const runs: TextRun[] = [{ ...look, obj: 1, text: '￼' }, { ...look, text: 'A picture.' }];
    const t: DocText = { ...d, runs, paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: pic } };
    const pages = recordPages(t, new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t), () => null);
    expect(pages.flatMap((p) => images(p.items)).map((i) => i.src)).not.toContain(SRC);
    // (without effects it is printed)
    const plain: DocText = { ...t, objects: { 1: { ...pic, fx: undefined } as DocObject } };
    const again = recordPages(plain, new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout(plain), () => null);
    expect(again.flatMap((p) => images(p.items)).map((i) => i.src)).toContain(SRC);
  });
});

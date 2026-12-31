// @vitest-environment jsdom
//
// Copy as SVG of a picture cut to a shape or with its background removed (Picture Format): the
// copy holds the picture as shown, never the whole original, even when its effects picture could
// not be made (its image not decoded in time, or not decodable). Here no image decodes (jsdom), so
// the effects picture is never there; the wait for it is cut short.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../src/render/picture-fx', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/picture-fx')>();
  return { ...m, fxPicturesReady: vi.fn(async () => undefined) };
});
// (nor are a cropped picture's pixels read: its image doesn't decode either)
vi.mock('../src/render/images', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/images')>();
  return { ...m, imagePixels: vi.fn(async () => null) };
});

import { Doc } from '../src/model';
import { drawingSvgToShare, documentPictureSvgToShare, missedPicturesNote } from '../src/io/clipboard';
import { writeBatchItem } from '../src/io/batch-convert';
import { dropUnreadFx } from '../src/render/picture';
import { Deck, WIDE } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import { itemsToSvg } from '../src/render/svg';

// (a PNG's signature and header, ISO/IEC 15948, 4 x 1 pixels; the bytes after it mark it in the copy)
const ORIGINAL = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 1, 0x4f, 0x52, 0x49, 0x47));

describe('Copy as SVG of a picture whose effects could not be made', () => {
  it('leaves out a picture cut to a shape rather than copying the whole original', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } }));
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('leaves out a picture with its background removed rather than copying the whole original', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { bg: {} } }));
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('in a Document, copies a picture cut to a shape through its effects, not as the original', async () => {
    const got = await documentPictureSvgToShare({ kind: 'picture', src: ORIGINAL, w: 40, h: 10, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } });
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('in a Document, copies a picture with effects at the size it is placed, with no room round it', async () => {
    // (a brightened picture, drawn from its effects picture: 40 x 10 pt as placed, not 44 x 14)
    const got = await documentPictureSvgToShare({ kind: 'picture', src: ORIGINAL, w: 40, h: 10, px: { w: 4, h: 1 }, fx: { bright: 0.2 } });
    expect(got?.svg).toMatch(/<svg[^>]* width="40pt" height="10pt"/);
  });

  it('in a Document, still copies a picture with no effects as itself', async () => {
    const got = await documentPictureSvgToShare({ kind: 'picture', src: ORIGINAL, w: 40, h: 10 });
    expect(got?.svg).toContain(ORIGINAL);
    expect(got?.missed).toBe(0);
  });

  it('Batch Convert to SVG leaves out a picture cut to a shape rather than writing the whole original, and counts it', async () => {
    const d = new Doc();
    d.edit('pic', () => {
      d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } });
      d.addShape({ kind: 'rect', x1: 50, y1: 0, x2: 90, y2: 10 } as never);
    });
    let missed = 0;
    const svg = await writeBatchItem({ name: 'Example', doc: d }, 'svg', 300, false, (n) => { missed += n; });
    expect(typeof svg === 'string' ? svg : '').not.toContain(ORIGINAL.slice(22));
    expect(missed).toBe(1);
    // (the drawing converted is left as it was)
    expect(d.shapes.size).toBe(2);
  });

  it('takes the pictures whose effects are not there out of a copy (as Export Picture\'s SVG does)', () => {
    const d = new Doc();
    d.edit('pic', () => {
      d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { bg: {} } });
      d.addShape({ kind: 'picture', x1: 50, y1: 0, x2: 90, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 } });
    });
    expect(dropUnreadFx(d)).toBe(1);
    expect([...d.shapes.values()].map((s) => s.fx)).toEqual([undefined]);
  });

  it('Export Picture to SVG of a slide leaves out a picture cut to a shape rather than writing the whole original', () => {
    const slide = new Doc();
    slide.edit('pic', () => slide.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } }));
    const page = { size: WIDE, master: Deck.blank(new Doc()).master, layout: 'blank' as const, index: 0 };
    // (the slide as recorded holds the whole original until the picture is taken out)
    // (the renderer itself no longer draws it whole either, since #1147: a gray box in its place; the copy below also counts it)
    expect(itemsToSvg(recordSlide(page, slide), { x1: 0, y1: 0, x2: WIDE.w, y2: WIDE.h })).not.toContain(ORIGINAL.slice(22));
    // Export Picture's slide branch takes it out of its copy of the slide when the file is an SVG, EMF or EPS
    const main = readFileSync('src/main.ts', 'utf8');
    const from = main.indexOf('const slide = snapshotOf(at.doc);');
    expect(from).toBeGreaterThan(-1);
    const branch = main.slice(from, main.indexOf('} else {', from));
    // (an EMF or EPS too)
    expect(main).toContain('const vector = type === SVG || type === EMF || type === EPS;');
    expect(branch).toContain('unmade = vector ? dropUnreadFx(slide) : 0;');
    expect(dropUnreadFx(slide)).toBe(1);
    expect(itemsToSvg(recordSlide(page, slide), { x1: 0, y1: 0, x2: WIDE.w, y2: WIDE.h })).not.toContain(ORIGINAL.slice(22));
  });

  it('Export Picture to SVG of a slide leaves out such a picture on the slide master or layout too, and counts it', () => {
    const master = Deck.blank(new Doc()).master;
    const behind = new Doc();
    behind.edit('pic', () => behind.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { bg: {} } }));
    const page = { size: WIDE, master: { ...master, items: behind.contents() }, layout: 'blank' as const, index: 0 };
    const box = { x1: 0, y1: 0, x2: WIDE.w, y2: WIDE.h };
    // (the master's picture is not drawn whole behind the slide even when nothing is taken out: the renderer leaves it a gray box, since #1147)
    expect(itemsToSvg(recordSlide(page, new Doc()), box)).not.toContain(ORIGINAL.slice(22));
    let unmade = 0;
    const svg = itemsToSvg(recordSlide(page, new Doc(), (d) => { const c = new Doc(); c.loadFrom(d); unmade += dropUnreadFx(c); return c; }), box);
    expect(svg).not.toContain(ORIGINAL.slice(22));
    expect(unmade).toBe(1);
    // Export Picture's slide branch records the master's and layout's drawings that way when the file is an SVG, EMF or EPS
    const main = readFileSync('src/main.ts', 'utf8');
    const from = main.indexOf('const slide = snapshotOf(at.doc);');
    const branch = main.slice(from, main.indexOf('} else {', from));
    expect(branch).toContain('const layers = vector ? (d: Doc) => { const copy = snapshotOf(d); unmade += dropUnreadFx(copy); return copy; } : undefined;');
    expect(branch).toContain('recordSlide(page, slide, layers, ');
  });

  it('does not count a hidden picture whose effects are not there as one left out', async () => {
    const d = new Doc();
    d.edit('pic', () => {
      d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' }, hidden: true } as never);
      d.addShape({ kind: 'rect', x1: 50, y1: 0, x2: 90, y2: 10 } as never);
    });
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(0);
  });

  it('says the picture could not be read, not that nothing was selected, when only hidden things are left', async () => {
    const d = new Doc();
    d.edit('pic', () => {
      d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } });
      d.addShape({ kind: 'rect', x1: 50, y1: 0, x2: 90, y2: 10, hidden: true } as never);
    });
    expect(await drawingSvgToShare(d, null)).toEqual({ svg: '', cropped: true, missed: 1 });
  });

  it('copies nothing, and says the pictures could not be read, when the rest is a cropped picture that could not be read either', async () => {
    const d = new Doc();
    d.edit('pic', () => {
      d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } });
      d.addShape({ kind: 'picture', x1: 50, y1: 0, x2: 90, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, crop: { l: 0.25, t: 0, r: 0, b: 0 } });
    });
    // (an empty SVG would replace what is on the clipboard as if it were a copy: Copy as SVG says SVG_NOT_READ for svg '')
    expect(await drawingSvgToShare(d, null)).toEqual({ svg: '', cropped: true, missed: 2 });
  });

  it('says a picture left out without calling it cropped', () => {
    expect(missedPicturesNote(1)).toBe('One picture could not be read or have its effects applied, so it was left out.');
    expect(missedPicturesNote(2)).toBe('2 pictures could not be read or have their effects applied, so they were left out.');
    expect(missedPicturesNote(0)).toBe('');
  });

  it('every Copy as SVG says so when pictures were left out, and when nothing could be copied', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const command = (from: string) => { const at = main.indexOf(from); expect(at).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n  },', at)); };
    // the spreadsheet's (a structure in a cell) and the Document's
    for (const body of [command("'copy-svg': async () => {\n    const d = activeStructureDoc();"), command("'copy-svg': async () => {\n    const o = pickedFigure();")]) {
      expect(body).toContain('return copySvgToShare(');
    }
    // (both copy through this, which says it)
    const at = main.indexOf('function copySvgToShare('), shared = main.slice(at, main.indexOf('\n}\n', at));
    expect(at).toBeGreaterThan(-1);
    expect(shared).toContain('SVG_NOT_READ');
    expect(shared).toContain('missedPicturesNote(got.missed)');
    // (no message calls a picture left out for its effects a cropped one)
    expect(main).not.toMatch(/cropped picture'? : `\$\{got\.missed\} cropped pictures/);
  });
});

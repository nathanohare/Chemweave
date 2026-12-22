// @vitest-environment jsdom
//
// Where things on a drawing are taken to be: turned and enlarged text, shadows, ring fills' handles,
// and guides in a file saved with pages before the first. (Plumbing test: the sizes and places are
// invented.)

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { presetNamed } from '../src/drawing-styles';
import { paintedBox, shapeHandles } from '../src/objects';
import { recordPicture } from '../src/render/picture';
import { atFirstPage } from '../src/page-grid';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

const LONG = 'A long line of text that runs well past its start';

describe('where things are taken to be', () => {
  it.each([[90, 'down'], [270, 'up'], [180, 'back']] as const)('text turned %i degrees reaches %s, not to the right', (rot, way) => {
    const d = new Doc();
    const c = d.edit('make', () => d.addCaption({ x: 500, y: 700, runs: [{ text: LONG, size: 12 }], justify: 'left', rot }));
    const flat = d.captionExtent({ ...c, rot: undefined }), box = d.bounds()!;
    const long = flat.x2 - 500;
    expect(long).toBeGreaterThan(200);
    if (way === 'down') { expect(box.y2).toBeCloseTo(700 + long, 6); expect(box.x2).toBeLessThan(520); }
    if (way === 'up') { expect(box.y1).toBeCloseTo(700 - long, 6); expect(box.x2).toBeLessThan(520); }
    if (way === 'back') { expect(box.x1).toBeCloseTo(500 - long, 6); expect(box.x2).toBeCloseTo(500, 6); }
  });

  it('text enlarged since its width was stored is measured as wide as it is now', () => {
    const d = new Doc();
    const c = d.edit('make', () => d.addCaption({ x: 0, y: 0, runs: [{ text: LONG, size: 10 }], justify: 'left', width: 230 }));
    d.edit('bigger', () => d.updateCaption(c.id, { runs: [{ text: LONG, size: 20 }] }));
    const free = d.captionExtent({ ...c, width: undefined, runs: [{ text: LONG, size: 20 }] });
    expect(d.bounds()!.x2).toBeCloseTo(free.x2, 6);
    expect(free.x2).toBeGreaterThan(300);
    // a stored width past the text still counts
    d.edit('wide', () => d.updateCaption(c.id, { width: 900 }));
    expect(d.bounds()!.x2).toBe(900);
  });

  it.each(['rect', 'oval'] as const)('the whole shadow of a %s counts in a style with thick lines', (kind) => {
    const d = new Doc();
    d.style = { ...presetNamed('Slides (ACS 1996 × 2)')!.style };
    const s = d.edit('make', () => d.addShape({ kind, x1: 0, y1: 0, x2: 60, y2: 40, shadow: true, filled: true }));
    // four line widths of 1.2 pt
    expect(paintedBox(s, d.style.lineWidth)).toMatchObject({ x2: 64.8, y2: 44.8 });
    expect(d.bounds()!.x2).toBeCloseTo(64.8, 6);
    // and that is as far as it is drawn (an oval's picture is measured by its curves' handles, which reach a little further)
    if (kind === 'rect') expect(recordPicture(d, 0)!.box.x2).toBeCloseTo(64.8, 1);
    expect(paintedBox(s, ACS_1996.lineWidth).x2).toBeCloseTo(62.4, 6);
    d.edit('own', () => d.updateShape(s.id, { shadowSize: 1 }));
    expect(d.bounds()!.x2).toBe(61);
  });

  it('a ring’s fill shows no resize handles', () => {
    const poly = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 9 }];
    expect(shapeHandles({ id: 1, kind: 'ring', x1: 0, y1: 0, x2: 10, y2: 9, ring: [1, 2, 3], poly, filled: true })).toEqual([]);
    expect(shapeHandles({ id: 1, kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 9 })).toHaveLength(8);
  });

  it('guides move with the drawing when a save moves it to its first page, and are put back', () => {
    const d = new Doc();
    d.page = { w: 540, h: 720, grow: true, walls: {} };
    d.edit('make', () => { d.addAtom(-100, 50, 8); d.addAtom(300, 50, 7); });
    const guides = { list: [{ kind: 'v' as const, x: -100, y: 0 }, { kind: 'h' as const, x: 0, y: 50 }], grid: false, major: 72, minor: 18, snap: 'both' as const, shown: true };
    d.guides = guides;
    const back = readCdxml(atFirstPage(d, () => writeCdxml(d))).doc;
    const o = [...back.atoms.values()].find((a) => a.z === 8)!;
    expect(o.x).toBeCloseTo(-100 + d.page.w, 1);
    expect(back.guides!.list[0].x).toBeCloseTo(o.x, 1);
    expect(back.guides!.list[1].y).toBeCloseTo(o.y, 1);
    expect(d.guides).toBe(guides);
    expect(d.undoLabel).toBe('make');
  });
});

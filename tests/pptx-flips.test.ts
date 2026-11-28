// @vitest-environment jsdom
//
// Flipped shapes and pictures from PowerPoint. An a:xfrm's flipH and flipV (ECMA-376 Part 1
// §20.1.7.6, xsd:boolean) mirror the shape in its box, left for right and top for bottom, before
// it is turned by rot. Design shapes and pictures come in mirrored, are drawn mirrored, save with
// their flips, and Flip Horizontal and Flip Vertical mirror them here too (one Undo each).

import { describe, it, expect, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { flatten, moveSteps, shapeOutline, shapeTextArea } from '../src/design/geo';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { shapePolygons } from '../src/render/fills';
import { cropTo, dragCropHandle, shapeHit } from '../src/objects';
import { recordPicture } from '../src/render/picture';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

/** A slide with a right arrow flipped across and a picture flipped up and down. */
function deckWithFlips(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  doc.edit('Shapes', () => {
    doc.addShape({ kind: 'geo', geo: 'rightArrow', x1: 100, y1: 100, x2: 220, y2: 160, color: '#000000', filled: true, fillColor: '#4472c4', flipH: true });
    doc.addShape({ kind: 'picture', x1: 300, y1: 100, x2: 380, y2: 160, src: DOT, px: { w: 1, h: 1 }, flipV: true, rot: 30 });
  });
  return d;
}
const save = (d: Deck) => writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
const shapesOf = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents.shapes;
const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);

describe('a flipped design shape', () => {
  it('has its outline mirrored in its box', () => {
    // the right arrow's point is at the middle of its right side; flipped across, at the middle of its left
    const tips = (s: { geo: string; flipH?: boolean }) => flatten(shapeOutline(s, 120, 60).body).flat().filter((p) => Math.abs(p.y - 30) < 1e-6).map((p) => p.x);
    expect(Math.max(...tips({ geo: 'rightArrow' }))).toBeCloseTo(120);
    expect(Math.min(...tips({ geo: 'rightArrow', flipH: true }))).toBeCloseTo(0);
    expect(Math.max(...tips({ geo: 'rightArrow', flipH: true }))).toBeLessThan(120 - 1);
    // drawn, filled and picked up by the same outline
    const s = { id: 1, kind: 'geo', geo: 'rtTriangle', x1: 0, y1: 0, x2: 100, y2: 100, color: '#000', filled: true, flipH: true } as Shape;
    expect(flatten(moveSteps(shapeOutline(s, 100, 100).body, 0, 0))[0]).toEqual(shapePolygons(s)[0]);
    // the right triangle's square corner is bottom left; flipped, bottom right
    expect(shapeHit(s, { x: 95, y: 90 }, 0.5)).toBe(true);
    expect(shapeHit(s, { x: 5, y: 90 }, 0.5)).toBe(false);
  });
});

describe('PowerPoint flips', () => {
  it('writes the flips on a:xfrm and reads them back, saving the same again', async () => {
    const bytes = await save(deckWithFlips());
    const xml = slideXml(bytes);
    expect(xml).toMatch(/<a:xfrm flipH="1"><a:off[^>]*\/><a:ext[^>]*\/><\/a:xfrm><a:prstGeom prst="rightArrow">/);
    expect(xml).toMatch(/<p:pic>.*<a:xfrm rot="1800000" flipV="1">/);
    const back = shapesOf(bytes);
    const arrow = back.find((s) => s.kind === 'geo')!, pic = back.find((s) => s.kind === 'picture')!;
    expect(arrow.flipH).toBe(true);
    expect(arrow.flipV).toBeUndefined();
    expect(pic.flipV).toBe(true);
    expect(pic.flipH).toBeUndefined();
    expect(pic.rot).toBeCloseTo(30);
    expect(readPptx(bytes).warnings).not.toContain('Some flipped shapes and pictures came in unflipped.');
    // a second save writes the same slide
    const d2 = Deck.blank(new Doc());
    const r = readPptx(bytes);
    d2.load(r.slides.map((s) => d2.makeSlide(s.layout, s.contents, s.notes, s, r.master)), r.size, r.master, r.sections, r.settings);
    expect(slideXml(await save(d2))).toBe(xml);
  });

  it('takes the flip PowerPoint has now over the one saved here', async () => {
    const bytes = await save(deckWithFlips());
    const files = unzipSync(bytes);
    // unflipped in PowerPoint (the shape's tag still says flipped)
    files['ppt/slides/slide1.xml'] = strToU8(strFromU8(files['ppt/slides/slide1.xml']).replace('<a:xfrm flipH="1">', '<a:xfrm>'));
    const arrow = shapesOf(zipSync(files)).find((s) => s.kind === 'geo')!;
    expect(arrow.geo).toBe('rightArrow');
    expect(arrow.flipH).toBeUndefined();
  });

  it('shows a flipped picture flipped in pictures of the slide (SVG, PDF, EMF)', () => {
    const doc = new Doc();
    doc.edit('Pictures', () => {
      doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 80, y2: 60, src: DOT, px: { w: 1, h: 1 }, flipH: true });
      doc.addShape({ kind: 'picture', x1: 100, y1: 0, x2: 180, y2: 60, src: DOT, px: { w: 1, h: 1 }, flipV: true });
      doc.addShape({ kind: 'picture', x1: 200, y1: 0, x2: 280, y2: 60, src: DOT, px: { w: 1, h: 1 } });
    });
    const images = recordPicture(doc)!.items.filter((it) => it.kind === 'image');
    expect(images).toHaveLength(3);
    // flipped across: mirrored, not turned; flipped up and down: mirrored across and turned half round (the same picture)
    expect(images[0]).toMatchObject({ x: 0, y: 0, w: 80, h: 60, flipH: true });
    expect(images[0].rot).toBeUndefined();
    expect(images[1]).toMatchObject({ x: 100, w: 80, flipH: true });
    expect(Math.abs(images[1].rot!)).toBeCloseTo(180);
    expect(images[2].flipH).toBeUndefined();
  });
});

// ---------------------------------------------------------------- Flip Horizontal and Flip Vertical

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; });

describe('Flip Horizontal and Flip Vertical', () => {
  it('mirror a design shape and a picture, each undone in one step', () => {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc();
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    last = ed;
    ed.setTool('select');
    const [g, p] = doc.edit('Shapes', () => [
      doc.addShape({ kind: 'geo', geo: 'rightArrow', x1: 100, y1: 100, x2: 220, y2: 160, color: '#000000', rot: 20 }).id,
      doc.addShape({ kind: 'picture', x1: 300, y1: 100, x2: 380, y2: 160, src: DOT, px: { w: 1, h: 1 }, flipH: true }).id,
    ]);
    ed.selectAll();
    ed.flip('h');
    expect(doc.undoLabel).toBe('Flip Horizontal');
    expect(doc.shapes.get(g)!.flipH).toBe(true);
    // (a flip across a turned shape turns it the other way)
    expect(doc.shapes.get(g)!.rot).toBeCloseTo(-20);
    expect(doc.shapes.get(p)!.flipH).toBeFalsy();
    doc.undo();
    expect(doc.shapes.get(g)!.flipH).toBeFalsy();
    expect(doc.shapes.get(g)!.rot).toBeCloseTo(20);
    expect(doc.shapes.get(p)!.flipH).toBe(true);
    ed.selectAll();
    ed.flip('v');
    expect(doc.shapes.get(g)!.flipV).toBe(true);
    expect(doc.shapes.get(g)!.flipH).toBeFalsy();
    expect(doc.shapes.get(p)!.flipV).toBe(true);
    doc.undo();
    expect(doc.shapes.get(g)!.flipV).toBeFalsy();
  });
});

describe('Flip on the Canvas', () => {
  it('mirrors structures, glassware and a picture, moves an equation unmirrored, all undone in one step', () => {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc();
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    last = ed;
    ed.setTool('select');
    const ids = doc.edit('Build', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(130, 100).id;
      doc.addBond(a, b, 1);
      const flask = doc.addShape({ kind: 'geo', geo: 'labRbf3', x1: 200, y1: 80, x2: 272, y2: 152, color: '#000000' }).id;
      const pic = doc.addShape({ kind: 'picture', x1: 300, y1: 80, x2: 360, y2: 120, src: DOT, px: { w: 1, h: 1 } }).id;
      const eq = doc.addShape({ kind: 'picture', x1: 400, y1: 80, x2: 440, y2: 100, src: DOT, px: { w: 1, h: 1 }, math: { tex: 'x^2', size: 12 } }).id;
      return { a, flask, pic, eq };
    });
    const before = JSON.stringify([...doc.shapes.values()]);
    const ax = doc.atoms.get(ids.a)!.x;
    ed.selectAll();
    ed.flip('h');
    expect(doc.atoms.get(ids.a)!.x).not.toBeCloseTo(ax);
    expect(doc.shapes.get(ids.flask)!.flipH).toBe(true);
    expect(doc.shapes.get(ids.pic)!.flipH).toBe(true);
    // the equation goes to the other side, written the right way round
    const eq = doc.shapes.get(ids.eq)!;
    expect(eq.flipH).toBeFalsy();
    expect(eq.x1).toBeLessThan(400);
    doc.undo();
    expect(doc.atoms.get(ids.a)!.x).toBeCloseTo(ax);
    expect(JSON.stringify([...doc.shapes.values()])).toBe(before);
  });
});

describe('flipped shapes in ChemDraw files and with text', () => {
  it('saves a flipped design shape and picture to CDXML and reads them back flipped', () => {
    const doc = new Doc();
    doc.edit('Shapes', () => {
      doc.addShape({ kind: 'geo', geo: 'rtTriangle', x1: 100, y1: 100, x2: 160, y2: 160, color: '#000000', flipV: true });
      doc.addShape({ kind: 'picture', x1: 200, y1: 100, x2: 260, y2: 140, src: DOT, px: { w: 1, h: 1 }, flipH: true });
    });
    const back = [...readCdxml(writeCdxml(doc)).doc.shapes.values()];
    expect(back.find((s) => s.kind === 'geo')).toMatchObject({ geo: 'rtTriangle', flipV: true });
    expect(back.find((s) => s.kind === 'geo')!.flipH).toBeUndefined();
    expect(back.find((s) => s.kind === 'picture')).toMatchObject({ flipH: true });
    expect(back.find((s) => s.kind === 'picture')!.flipV).toBeUndefined();
  });

  it('puts a flipped shape\'s text in its flipped text area, the text upright', () => {
    // a right triangle's text sits over its square corner, bottom left; flipped across, bottom right
    const plain = shapeTextArea({ geo: 'rtTriangle' }, 0, 0, 100, 100);
    const flipped = shapeTextArea({ geo: 'rtTriangle', flipH: true }, 0, 0, 100, 100);
    expect(flipped.x1).toBeCloseTo(100 - plain.x2);
    expect(flipped.x2).toBeCloseTo(100 - plain.x1);
    expect([flipped.y1, flipped.y2]).toEqual([plain.y1, plain.y2]);
    expect(flipped.x1).toBeGreaterThan(40);
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const s = { id: 1, kind: 'geo', geo: 'rtTriangle', x1: 0, y1: 0, x2: 100, y2: 100, color: '#000', text: { runs: [{ text: 'A' }] }, flipH: true } as Shape;
    expect(r.geoText(s)!.area).toEqual(flipped);
  });

  it('crops the side of a flipped picture that is dragged', () => {
    const pic = { id: 1, kind: 'picture', x1: 0, y1: 0, x2: 100, y2: 50, src: DOT, flipH: true } as Shape;
    // the left handle dragged in 10: on a picture flipped across, that is the picture's right side
    const got = dragCropHandle(pic, 'w', { x: 10, y: 25 });
    expect(got.x1).toBeCloseTo(10);
    expect(got.crop).toEqual({ l: 0, t: 0, r: 0.1, b: 0 });
    // and Crop to a given cut: the picture's left side cut shows on the right
    const to = cropTo(pic, { l: 0.2, t: 0, r: 0, b: 0 });
    expect(to.x1).toBeCloseTo(0);
    expect(to.x2).toBeCloseTo(80);
  });
});

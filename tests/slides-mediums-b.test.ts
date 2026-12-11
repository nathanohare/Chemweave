// @vitest-environment jsdom
//
// Slides, pictures and export fixes from outside reviews (medium items of the coordination issues
// for slides and rendering):
// - Lock Layout Items takes off only the copies of the layout's items, not the slide's own picture
//   that has the same place (a full-slide photo over a full-slide background);
// - Unlock Layout Items gives a diagram's frame the copies of its members, not the master's ids;
// - Reverse Path Direction turns each selected motion path round on its own;
// - a compressed EMF+ bitmap whose width and height are left 0 (MS-EMFPLUS 2.2.2.2 says they are
//   undefined for compressed data) is drawn at its file's own size;
// - bitmap sizes from headers: JPEG fill bytes before a marker, and WebP;
// - Export and Print wait for a picture with effects that is still loading.
// Values are the test's own pictures and ids (no chemistry values).

import { describe, it, expect } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { AnimationUI } from '../src/ui/animation-ui';
import { newAnim, pathPoints, type Anim } from '../src/deck/animation';
import { emfToSvg } from '../src/render/emf-read';
import { imageSize } from '../src/render/images';
import { fxPicturesReady } from '../src/render/picture-fx';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { jpegInfo } from '../src/io/pdf';

const A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
const B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function deck(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  return d;
}
const none = () => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] });

describe('Lock Layout Items', () => {
  it('keeps the slide\'s own picture that has the same place as the master\'s', () => {
    const d = deck();
    const { w, h } = d.size;
    d.master.items = { ...none(), shapes: [{ id: 1, kind: 'picture', x1: 0, y1: 0, x2: w, y2: h, src: A, px: { w: 1, h: 1 } } as Shape] };
    const doc = d.docOf(0);
    doc.edit('Picture', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: w, y2: h, src: B, px: { w: 1, h: 1 } } as never));
    expect(d.setOwnItems([0], true)).toBe(1);
    expect(d.docOf(0).shapes.size).toBe(2);
    d.setOwnItems([0], false);
    const left = [...d.docOf(0).shapes.values()];
    expect(left).toHaveLength(1);
    expect(left[0].src).toBe(B);
  });

  it('still takes off a copy left where the layout has it', () => {
    const d = deck();
    d.master.items = { ...none(), shapes: [{ id: 1, kind: 'rect', x1: 10, y1: 10, x2: 60, y2: 40, filled: true } as Shape] };
    d.setOwnItems([0], true);
    expect(d.docOf(0).shapes.size).toBe(1);
    d.setOwnItems([0], false);
    expect(d.docOf(0).shapes.size).toBe(0);
  });
});

describe('Lock Layout Items after review', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  const save = (d: Deck) => writePptx(d.outOfView(() => ({ size: d.size, master: d.master, settings: d.settings, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, ownItems: s.ownItems })) })), opts);
  const reopen = (bytes: Uint8Array): Deck => {
    const got = readPptx(bytes);
    const d = new Deck(new Doc());
    d.load(got.slides.map((s) => d.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
    d.attach();
    return d;
  };

  it('takes off the copies after the file is saved and opened again', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    d.go(0);
    d.host.edit('Shapes', () => {
      d.host.addShape({ kind: 'rect', x1: 0, y1: 520, x2: 960, y2: 540, color: '#c05428', fill: '#c05428', width: 1 } as never);
      d.host.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 100, y2: 80, src: A, px: { w: 1, h: 1 } } as never);
      d.host.addShape({ kind: 'geo', geo: 'star5', x1: 200, y1: 200, x2: 300, y2: 280, text: { runs: [{ text: 'Hi' }] } } as never);
    });
    d.closeMasterView();
    d.setOwnItems([1], true);
    expect(d.docOf(1).shapes.size).toBe(3);
    const back = reopen(await save(d));
    expect(back.docOf(1).shapes.size).toBe(3);
    back.setOwnItems([1], false);
    expect(back.docOf(1).shapes.size).toBe(0);
  });

  it('takes off a pair of brackets and a copy that was recolored', () => {
    const d = deck();
    d.master.items = { ...none(), shapes: [
      { id: 1, kind: 'bracket', x1: 10, y1: 10, x2: 20, y2: 40, bracket: 'square', bracketPair: 3 } as Shape,
      { id: 2, kind: 'bracket', x1: 50, y1: 10, x2: 60, y2: 40, bracket: 'square', bracketPair: 3 } as Shape,
      { id: 4, kind: 'rect', x1: 100, y1: 10, x2: 160, y2: 40, color: '#000000' } as Shape,
    ] };
    d.setOwnItems([0], true);
    const doc = d.docOf(0);
    const box = [...doc.shapes.values()].find((s) => s.kind === 'rect')!;
    doc.edit('Color', () => doc.updateShape(box.id, { color: '#1e88e5' }));
    d.setOwnItems([0], false);
    expect(d.docOf(0).shapes.size).toBe(0);
  });

  it('keeps the slide\'s own atom with another label in the same place', () => {
    const d = deck();
    d.master.items = { ...none(), atoms: [{ id: 1, x: 50, y: 50, z: 6, label: 'Me', charge: 0, isotope: 0, just: 'auto' } as never] };
    const doc = d.docOf(0);
    doc.edit('Atom', () => doc.addAtom(50, 50, 6, { label: 'Et' } as never));
    d.setOwnItems([0], true);
    d.setOwnItems([0], false);
    expect([...d.docOf(0).atoms.values()].map((a) => a.label)).toEqual(['Et']);
  });
});

describe('Unlock Layout Items with a diagram on the master', () => {
  it('gives a scheme arrow\'s roles and a pinned shape the copies', () => {
    const d = deck();
    const doc = d.docOf(0);
    doc.edit('Text', () => { for (let i = 0; i < 6; i++) doc.addCaption({ x: 20, y: 300 + i * 20, runs: [{ text: `Own ${i}` }] } as never); });
    d.master.items = {
      ...none(),
      captions: [{ id: 2, x: 100, y: 100, runs: [{ text: 'Reactant' }] } as never, { id: 5, x: 300, y: 100, runs: [{ text: 'Product' }] } as never],
      arrows: [{ id: 6, tail: { x: 150, y: 100 }, head: { x: 280, y: 100 }, step: { reactants: ['c2'], products: ['c5'], above: [], below: [] } } as never],
    };
    d.setOwnItems([0], true);
    const after = d.docOf(0);
    const arrow = [...after.arrows.values()][0];
    const text = (r: string) => after.captions.get(Number(r.slice(1)))?.runs[0].text;
    expect(arrow.step!.reactants.map(text)).toEqual(['Reactant']);
    expect(arrow.step!.products.map(text)).toEqual(['Product']);
  });

  it('gives the copied frame the copies of its members', () => {
    const d = deck();
    const doc = d.docOf(0);
    // the slide's own text first, so the master's ids are ones the slide uses for its own
    doc.edit('Text', () => { for (let i = 0; i < 6; i++) doc.addCaption({ x: 20, y: 300 + i * 20, runs: [{ text: `Own ${i}` }] } as never); });
    d.master.items = {
      ...none(),
      captions: [{ id: 2, x: 100, y: 100, runs: [{ text: 'Master label' }] } as never],
      shapes: [
        { id: 3, kind: 'rect', x1: 90, y1: 80, x2: 200, y2: 120 } as Shape,
        { id: 4, kind: 'rect', x1: 80, y1: 70, x2: 210, y2: 130, frame: { atoms: [], captions: [2], arrows: [], shapes: [3], padX: 4, padY: 4, fit: true } } as Shape,
      ],
    };
    d.setOwnItems([0], true);
    const after = d.docOf(0);
    const framed = [...after.shapes.values()].find((s) => s.frame)!;
    expect(framed.frame!.captions).toHaveLength(1);
    expect(after.captions.get(framed.frame!.captions[0])!.runs[0].text).toBe('Master label');
    expect(framed.frame!.shapes).toHaveLength(1);
    const member = after.shapes.get(framed.frame!.shapes[0])!;
    expect(member.x1).toBe(90);
    expect(member.frame).toBeUndefined();
  });
});

describe('Reverse Path Direction', () => {
  it('turns each selected motion path round on its own', () => {
    const a: Anim = { ...newAnim({ kind: 'shape', id: 1 }, 'path'), path: 'M 0 0 L 100 0 E' };
    const b: Anim = { ...newAnim({ kind: 'shape', id: 2 }, 'path'), path: 'M 0 0 L 0 50 E' };
    const fade = newAnim({ kind: 'shape', id: 3 }, 'fade');
    let got: Anim[] = [];
    let label = '';
    const fake = { current: () => [0, 1, 2], anims: () => [a, b, fade], setAnims: (x: Anim[], l: string) => { got = x; label = l; } };
    (AnimationUI.prototype as unknown as { reversePaths(): void }).reversePaths.call(fake);
    expect(label).toBe('Reverse path direction');
    // each ends where it started: back by its own length, along its own direction
    const end = (x: Anim) => pathPoints(x.path!).at(-1)!;
    expect(end(got[0])).toMatchObject({ x: -100, y: 0 });
    expect(end(got[1])).toMatchObject({ x: 0, y: -50 });
    expect(got[2]).toBe(fade);
  });
});

// ---------------------------------------------------------------- EMF+ compressed bitmaps

function plusRec(type: number, flags: number, data: Uint8Array): Uint8Array {
  const pad = (4 - (data.length % 4)) % 4;
  const out = new Uint8Array(12 + data.length + pad);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, type, true); dv.setUint16(2, flags, true);
  dv.setUint32(4, out.length, true); dv.setUint32(8, data.length, true);
  out.set(data, 12);
  return out;
}
const le = (...vals: [('u32' | 'i32' | 'f32'), number][]) => {
  const b = new DataView(new ArrayBuffer(vals.length * 4));
  vals.forEach(([k, v], i) => (k === 'f32' ? b.setFloat32(i * 4, v, true) : k === 'i32' ? b.setInt32(i * 4, v, true) : b.setUint32(i * 4, v, true)));
  return new Uint8Array(b.buffer);
};
const cat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** A PNG's signature and header chunk: 40 × 30 pixels (PNG specification, 5.2 and 11.2.2). */
const PNG40x30 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, 8, 6, 0, 0, 0]);

/** An EMF whose only drawing is EMF+: a compressed PNG bitmap (width, height and stride 0) drawn by DrawImage. */
function compressedOnly(): Uint8Array {
  const image = cat(le(['u32', 0xdbc01002], ['u32', 1], ['i32', 0], ['i32', 0], ['i32', 0], ['u32', 0], ['u32', 1]), PNG40x30);
  const plus = cat(
    plusRec(0x4001, 1, le(['u32', 0xdbc01002], ['u32', 1], ['u32', 96], ['u32', 96])),
    plusRec(0x4008, 0x0500 | 1, image),
    plusRec(0x401a, 1, le(['u32', 0], ['i32', 2], ['f32', 0], ['f32', 0], ['f32', 40], ['f32', 30], ['f32', 100], ['f32', 50], ['f32', 400], ['f32', 300])),
    plusRec(0x4002, 0, new Uint8Array()),
  );
  const comment = cat(le(['u32', 70], ['u32', 16 + plus.length], ['u32', 4 + plus.length], ['u32', 0x2b464d45]), plus);
  const header = new DataView(new ArrayBuffer(108));
  [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000].forEach((v, i) => header.setInt32(i * 4, v | 0, true));
  return cat(new Uint8Array(header.buffer), comment, le(['u32', 14], ['u32', 20], ['u32', 0], ['u32', 16], ['u32', 20]));
}

describe('EMF+ compressed bitmaps', () => {
  it('are drawn at their file\'s own size when the record leaves it 0', () => {
    const got = emfToSvg(compressedOnly());
    expect(got).not.toBeNull();
    expect(got!.svg).toContain('<image width="40" height="30"');
    expect(got!.svg).toContain('href="data:image/png;base64,');
  });
});

describe('bitmap sizes from their headers', () => {
  it('skips JPEG fill bytes before a marker (ITU T.81, B.1.1.2)', () => {
    // SOI, an APP0 segment of 4 bytes, two fill bytes, then SOF0: 8 bits, 30 high, 40 wide
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xff, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0, 0]);
    expect(imageSize(jpeg, 'image/jpeg')).toEqual({ w: 40, h: 30 });
    // and so does the PDF writer's own reader (one channel here)
    expect(jpegInfo(jpeg)).toEqual({ w: 40, h: 30, components: 1 });
  });
  const riff = (chunk: string, body: number[]) => new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), [...chunk].map((c) => c.charCodeAt(0)), [0, 0, 0, 0], body));
  it('reads WebP sizes (RFC 9649): lossy, lossless and extended', () => {
    // VP8: frame tag (3 bytes), start code 9d 01 2a, then 14-bit width and height
    expect(imageSize(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 40, 0, 30, 0]), 'image/webp')).toEqual({ w: 40, h: 30 });
    // VP8L: signature 0x2f, then width − 1 and height − 1 in 14 bits each: 39 | 29 << 14
    const bits = 39 | (29 << 14);
    expect(imageSize(riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, 0, 0, 0, 0, 0, 0, 0]), 'image/webp')).toEqual({ w: 40, h: 30 });
    // VP8X: flags and 3 reserved bytes, then canvas width − 1 and height − 1 in 24 bits each
    expect(imageSize(riff('VP8X', [0, 0, 0, 0, 39, 0, 0, 29, 0, 0]), 'image/webp')).toEqual({ w: 40, h: 30 });
  });
});

describe('Export and Print with a picture with effects still loading', () => {
  it('wait for it, and for plain pictures too (one not yet shown on screen would otherwise be a gray box: coordinators #719)', async () => {
    const t0 = Date.now();
    // (nothing to wait for: no pictures, or none with data)
    await fxPicturesReady([{}, { fx: {} }], 400);
    expect(Date.now() - t0).toBeLessThan(300);
    const t2 = Date.now();
    await fxPicturesReady([{ src: A }, { src: B, fx: {} }], 200);
    expect(Date.now() - t2).toBeGreaterThanOrEqual(150);
    const t1 = Date.now();
    // (jsdom never finishes loading a picture: it is waited for until the time runs out)
    await fxPicturesReady([{ src: A, fx: { bright: 0.3 } }], 200);
    expect(Date.now() - t1).toBeGreaterThanOrEqual(150);
  });
});

// @vitest-environment jsdom
//
// Coordinators batch #804 (PDF, EMF, SVG and picture export): pictures copied, saved and read as
// they are shown (cropped, cut to a shape, turned and flipped), a structure's ring fill following it
// when PowerPoint moved it, and ChemDoodle JSON saying what it leaves out. The molecules are textbook
// ones (ethanol, (R)-butan-2-ol); the pictures are made-up pixels.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { ACS_1996 } from '../src/style';
import { mergeDrawing } from '../src/io/ole-kept';
import { writeChemDoodleJson } from '../src/io/chem-formats';
import { picturePixels, selectedPictures } from '../src/ui/import-structures';
import type { Pixels } from '../src/recognise/picture';
import { dataUrl, turnedPixels, turnedSize } from '../src/render/images';
import { holdsCroppedPicture } from '../src/render/picture';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { writeRtf, TURN_PICTURE_NOTE, CROP_PICTURE_NOTE } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import * as rt from '../src/richtext';

const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
/** The source of one function of a file. */
const fnSource = (head: string, text: string) => { const at = text.indexOf(head); expect(at, head).toBeGreaterThan(-1); return text.slice(at, text.indexOf('\n}\n', at) + 2); };
const PNG_URL = dataUrl(Uint8Array.of(0x89, 0x50, 0x4e, 0x47), 'image/png');

describe('a structure merged back from PowerPoint brings its ring fill with it', () => {
  it('maps a ring fill\'s outline through the move', () => {
    const src = new Doc();
    src.edit('make', () => { src.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }] } as Partial<Shape> as Shape); });
    const out = new Doc();
    // (moved 100 to the right and made twice as big, as a structure resized in PowerPoint)
    out.edit('merge', () => mergeDrawing(out, src, (p) => ({ x: 100 + 2 * p.x, y: 2 * p.y })));
    const got = [...out.shapes.values()][0];
    expect(got.poly).toEqual([{ x: 100, y: 0 }, { x: 120, y: 0 }, { x: 110, y: 20 }]);
    expect([got.x1, got.y1, got.x2, got.y2]).toEqual([100, 0, 120, 20]);
  });
});

describe('ChemDoodle JSON says it leaves out enhanced stereo', () => {
  it('notes the groups of a drawing that has them, and not otherwise', () => {
    const L = ACS_1996.bondLength;
    // butan-2-ol drawn with a wedge, its stereocenter then put in an AND group (racemic)
    const d = new Doc();
    d.style = { ...ACS_1996 };
    let c2 = 0;
    d.edit('make', () => {
      const c1 = d.addAtom(0, 0), b = d.addAtom(L, 0), c3 = d.addAtom(2 * L, 0), c4 = d.addAtom(3 * L, 0), o = d.addAtom(L, L, 8);
      c2 = b.id;
      d.addBond(c1.id, b.id); d.addBond(b.id, c3.id); d.addBond(c3.id, c4.id); d.addBond(b.id, o.id, 1, 'wedge');
    });
    const plain = writeChemDoodleJson(d);
    expect((plain.notes ?? []).some((n) => /enhanced stereo/.test(n))).toBe(false);
    d.edit('group', () => d.updateAtom(c2, { enhStereo: { type: 'and', group: 1 } }));
    const grouped = writeChemDoodleJson(d);
    expect((grouped.notes ?? []).some((n) => /enhanced stereo/.test(n))).toBe(true);
  });
});

describe('Import Structures from Picture reads a picture cut to a shape as it is shown', () => {
  const pic = { id: 1, kind: 'picture', x1: 0, y1: 0, x2: 4, y2: 4, src: PNG_URL } as Shape;
  it('reads the picture with its shape worked in, and nothing when that can\'t be made', async () => {
    const shown = Uint8Array.of(1, 2, 3);
    const [cut] = await selectedPictures([{ ...pic, fx: { shape: 'ellipse' } }], async () => shown);
    expect(cut.bytes).toBe(shown);
    expect(cut.mime).toBe('image/png');
    // (can't be made: not read, rather than read whole)
    const [failed] = await selectedPictures([{ ...pic, fx: { shape: 'ellipse' } }], async () => null);
    expect(failed.bytes.length).toBe(0);
    // (no effects: the picture's own data)
    const [own] = await selectedPictures([pic], async () => shown);
    expect(own.bytes).toEqual(Uint8Array.of(0x89, 0x50, 0x4e, 0x47));
  });
  it('decodes a small crop of a large picture larger, so the part shown keeps its detail', async () => {
    const [cropped] = await selectedPictures([{ ...pic, crop: { l: 0.45, t: 0.45, r: 0.45, b: 0.45 } }]);
    let asked = 0;
    const px = (n: number): Pixels => ({ width: n, height: n, data: new Uint8ClampedArray(n * n * 4).fill(255) });
    await picturePixels(cropped, async (_b, _m, most) => { asked = most ?? 0; return px(10); });
    // (a tenth of each side shown: decoded at up to 4096 pixels, not 2000)
    expect(asked).toBe(4096);
    const [whole] = await selectedPictures([pic]);
    await picturePixels(whole, async (_b, _m, most) => { asked = most ?? 0; return px(10); });
    expect(asked).toBe(2000);
  });
});

describe('a picture turned or flipped in a Document is saved to RTF and ODT as it is seen', () => {
  const doc = (o: Partial<Extract<DocText['objects'][number], { kind: 'picture' }>>): DocText => {
    const base = newDocument();
    return { ...base, runs: rt.normalizeRuns([objectRun(1, runStyleOf(base.styles.Normal))]), paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture', src: PNG_URL, w: 200, h: 100, ...o } } };
  };
  const TURNED = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
  it('RTF: the turned picture, in its turned box', async () => {
    const calls: unknown[][] = [];
    const out = new TextDecoder().decode(await writeRtf(doc({ rot: 90, flipH: true }), { cropPicture: async (...a) => { calls.push(a); return TURNED; } }));
    expect(calls).toHaveLength(1);
    expect(calls[0][3]).toEqual({ rot: 90, flipH: true, flipV: false });
    // (a quarter turn: 100 by 200 points, in twips)
    expect(out).toContain('\\picwgoal2000\\pichgoal4000');
    expect(out).toContain('090909');
  });
  it('RTF: saved upright, with a note, when the turn can\'t be made; a crop that can\'t be made is left out', async () => {
    const notes: string[] = [];
    const out = new TextDecoder().decode(await writeRtf(doc({ rot: 90 }), { cropPicture: async () => null, warn: (n) => notes.push(n) }));
    expect(notes).toContain(TURN_PICTURE_NOTE);
    expect(out).toContain('\\picwgoal4000\\pichgoal2000');
    const notes2: string[] = [];
    const out2 = new TextDecoder().decode(await writeRtf(doc({ rot: 90, crop: { l: 0.5, t: 0, r: 0, b: 0 } }), { cropPicture: async () => null, warn: (n) => notes2.push(n) }));
    expect(notes2).toContain(CROP_PICTURE_NOTE);
    expect(out2).not.toContain('\\pict');
  });
  it('ODT: the turned picture, in its turned box', async () => {
    const calls: unknown[][] = [];
    const files = unzipSync(await writeOdt(doc({ rot: 90, flipV: true }), { cropPicture: async (...a) => { calls.push(a); return TURNED; } }));
    expect(calls[0][3]).toEqual({ rot: 90, flipH: false, flipV: true });
    const content = strFromU8(files['content.xml']);
    expect(content).toMatch(/svg:width="100(\.0+)?pt" svg:height="200(\.0+)?pt"/);
  });
  it('takes a turn that is not a number as none', () => {
    expect(turnedPixels(30, 20, NaN)).toEqual({ w: 30, h: 20 });
  });
  it('works out the turned box', () => {
    expect(turnedPixels(30, 20, 90)).toEqual({ w: 20, h: 30 });
    expect(turnedPixels(30, 20, 180)).toEqual({ w: 30, h: 20 });
    const s = turnedSize(10, 10, 45);
    expect(s.w).toBeCloseTo(10 * Math.SQRT2, 9);
  });
});

describe('copies and Word objects of a drawing with a cropped picture leave the drawing out of the picture', () => {
  const clip = src('src/io/clipboard.ts');
  it('Ctrl+C\'s metafile goes without the drawing when what it shows holds a cropped picture', () => {
    const copy = fnSource('export async function copyDrawing(', clip);
    expect(copy).toContain('holdsCroppedPicture(shownPart) ? null');
    expect(copy).toContain("shownOwn === null ? plainEmf : withDrawing(plainEmf, shownOwn)");
  });
  it('a Word object\'s picture holds its photos and no drawing when one is cropped', () => {
    const pic = fnSource('export async function embeddedPicture(', clip);
    expect(pic).toContain('await pictureEmfWithPictures(pic)');
    expect(pic).toContain('holdsCroppedPicture(doc) ? emf : withDrawing(emf, cdxml)');
  });
  it('Copy as SVG of a flipped SVG picture draws it, flips and all, rather than copying its file', () => {
    const svg = fnSource('export function drawingSvg(', clip);
    expect(svg).toContain('!only.flipH && !only.flipV');
  });
  it('a browser paste of a drawing with no structures from another window reads the clipboard for the drawing', () => {
    const paste = fnSource('export async function readPasteEvent(', clip);
    expect(paste).toMatch(/if \(!text\.trim\(\)[^\n]*isOwnPicture\(bytes, file\.type\)\)\) \{\n\s*const whole = await webDrawing\(\);/);
  });
});

describe('pictures are loaded before a picture is made of a drawing not on screen', () => {
  it('fxPicturesReady waits for every picture, not only ones with effects', () => {
    const fx = fnSource('export function fxPicturesReady(', src('src/render/picture-fx.ts'));
    expect(fx).toContain('if (p?.src) { imageFor(p.src); srcs.push(p.src); }');
  });
});

describe('a picture cut to a shape or with its background removed counts as hiding part of itself', () => {
  it('leaves the drawing out of pictures given to others, as a cropped one does', () => {
    const d = new Doc();
    d.edit('pic', () => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: PNG_URL, fx: { shape: 'ellipse' } } as Partial<Shape> as Shape); });
    expect(holdsCroppedPicture(d)).toBe(true);
    const e = new Doc();
    e.edit('pic', () => { e.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: PNG_URL, fx: { bright: 0.2 } } as Partial<Shape> as Shape); });
    expect(holdsCroppedPicture(e)).toBe(false);
  });
});

describe('Import Structures from Picture works out the decode size from the picture\'s own size', () => {
  it('a tall picture cropped top and bottom is decoded larger', async () => {
    // a 1000 × 4000 PNG header (IHDR width and height), cropped to its middle tenth top to bottom
    const head = new Uint8Array(24); head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(head.buffer).setUint32(16, 1000); new DataView(head.buffer).setUint32(20, 4000);
    let asked = 0;
    const file = { name: 'tall', bytes: head, mime: 'image/png', crop: { l: 0, t: 0.45, r: 0, b: 0.45 } };
    await picturePixels(file, async (_b, _m, most) => { asked = most ?? 0; return { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(255) }; });
    // (the part shown is 1000 × 400, its longer side a quarter of the picture's: 8000, kept to 4096)
    expect(asked).toBe(4096);
  });
});

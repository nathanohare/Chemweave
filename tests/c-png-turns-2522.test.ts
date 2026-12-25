// @vitest-environment jsdom
// Turned PNGs and pictures made smaller: what the review of the pull request before left (coordinators #2522).
// Facts used: PNG, third edition, 5.3 (chunks), 11.3.4.3 (pHYs: pixels a meter across, then down) and 11.3.4.5 (eXIf);
// Exif 2.32, 4.6.4 A (orientation 6: the first row is shown at the right, so rows and columns change places).
import { crc32 as zlibCrc } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOdt } from '../src/io/odt';
import { placed } from '../src/render/emf';
import { pngChunk, pngTurns } from '../src/render/image-header';
import { imageSize } from '../src/render/images';
import { srcTurn, uprightPicture } from '../src/render/upright';
import { structurePicture } from '../src/si/compile-doc';
import { NO_CROP } from '../src/si/picture-edit';
import { printedSize, renderEdited } from '../src/ui/si-crop';

const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const chunk = (name: string, data: number[]) => {
  const body = [...name].map((c) => c.charCodeAt(0)).concat(data);
  return [...word(data.length), ...body, ...word(zlibCrc(new Uint8Array(body)))];
};
const exif = (turn: number) => [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0];
const START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...word(40), ...word(30), 8, 2, 0, 0, 0])];
const pixels = [...chunk('IDAT', [0x78, 0x9c, 3, 0, 0, 0, 0, 1]), ...chunk('IEND', [])];
const phys = (x: number, y: number) => chunk('pHYs', [...word(x), ...word(y), 1]);
/** A PNG 40 pixels across and 30 down, with an orientation and these chunks. */
const png = (turn: number, ...more: number[][]) => new Uint8Array([...START, ...more.flat(), ...chunk('eXIf', exif(turn)), ...pixels]);
const url = (b: Uint8Array, mime = 'image/png') => `data:${mime};base64,${btoa(String.fromCharCode(...b))}`;

describe('A turned PNG made upright', () => {
  const dpiOf = async (b: Uint8Array, mime = 'image/png') => {
    const up = await uprightPicture({ mime, bytes: b }, async () => new Uint8Array([...START, ...pixels])), c = pngChunk(up.bytes, 'pHYs'), dv = new DataView(up.bytes.buffer);
    return c ? [dv.getUint32(c.at + 8), dv.getUint32(c.at + 12)] : null;
  };
  it('has its two resolutions change places with its sides', async () => {
    expect(await dpiOf(png(6, phys(23622, 11811)))).toEqual([11811, 23622]);
    expect(await dpiOf(png(3, phys(23622, 11811)))).toEqual([23622, 11811]);
  });
  it('gets no resolution from a damaged chunk, nor one of nothing', async () => {
    const bad = phys(23622, 23622);
    bad[bad.length - 1] ^= 1;
    expect(await dpiOf(png(6, bad))).toBeNull();
    expect(await dpiOf(png(6, phys(23622, 0)))).toBeNull();
  });
  it('is made so under its older type name, image/x-png, too', async () => {
    expect(imageSize(png(6), 'image/x-png')).toEqual({ w: 30, h: 40 });
    expect(srcTurn(url(png(6), 'image/x-png'))).toBe(6);
    expect(await dpiOf(png(6, phys(11811, 11811)), 'image/x-png')).toEqual([11811, 11811]);
  });
});

describe('Where the browser shows every PNG as stored', () => {
  afterEach(() => { pngTurns.on = true; vi.restoreAllMocks(); });
  it('its data is not read to see how it is turned', () => {
    pngTurns.on = false;
    const read = vi.spyOn(globalThis, 'atob');
    expect(srcTurn(url(png(6)))).toBe(1);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('OpenDocument ▸ a cropped, turned PNG with two resolutions', () => {
  it('is cropped by its size as it is shown', () => {
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
    const content = `<office:document-content ${ns}><office:automatic-styles><style:style style:name="fr1" style:family="graphic"><style:graphic-properties fo:clip="rect(0pt, 0pt, 0pt, 6pt)"/></style:style></office:automatic-styles>`
      + '<office:body><office:text><text:p><draw:frame draw:style-name="fr1" text:anchor-type="as-char" svg:width="24pt" svg:height="20pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p></office:text></office:body></office:document-content>';
    // (3780 pixels a meter are 96 an inch, 1890 are 48)
    const b = png(6, phys(3780, 1890));
    const { doc } = readOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content), 'Pictures/a.png': b }));
    const o = Object.values(doc.objects).find((x) => x?.kind === 'picture') as { crop?: { l: number } };
    // (across it shows the 30 rows, 1890 a meter (48 an inch): 45 pt, of which 6 are cut off)
    expect(o.crop?.l).toBeCloseTo(6 / 45, 3);
  });
});

describe('EMF ▸ a large picture made smaller', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  // no source needed: it measures how much room is taken
  it('takes little more room than the pixels it is made into', () => {
    const w = 1200, h = 900, px = { w, h, rgba: new Uint8Array(w * h * 4).fill(200) };
    let taken = 0;
    const counted = <T extends Float32ArrayConstructor | Float64ArrayConstructor | Uint8ArrayConstructor>(A: T): T => new Proxy(A, { construct: (t, args: [number]) => { const got = new t(...args); taken += got.byteLength; return got; } });
    vi.stubGlobal('Float32Array', counted(Float32Array)); vi.stubGlobal('Float64Array', counted(Float64Array)); vi.stubGlobal('Uint8Array', counted(Uint8Array));
    const room = (more: object) => { taken = 0; const got = placed({ kind: 'image', x: 0, y: 0, w: 90, h: 225, ...more } as never, px)!; return taken / got.pixels.rgba.length; };
    // (made 375 pixels across and left 900 down, its own; then only a tenth of it shown, on a slant)
    expect(room({})).toBeLessThan(2.5);
    expect(room({ rot: 10, w: 22.5, crop: { l: 0, r: 0, t: 0.45, b: 0.45 } })).toBeLessThan(2.5);
  });
});

describe('SI Project ▸ a picture with two resolutions', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  // (11811 pixels a meter are 300 an inch, 5906 are 150: 40 pixels across are 9.6 pt, 30 down are 14.4 pt)
  it('is as wide and high as they say, turned or not', () => {
    const size = (turn: number) => { const p = structurePicture('a.png', png(turn, phys(11811, 5906)))!; return [Math.round(p.w * 10) / 10, Math.round(p.h * 10) / 10]; };
    expect(size(1)).toEqual([9.6, 14.4]);
    expect(size(6)).toEqual([14.4, 9.6]);
  });
  it('keeps both when it is cropped or turned', async () => {
    const plain = new Uint8Array([...START, ...pixels]);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 30, close: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ setTransform: () => undefined, drawImage: () => undefined } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((ok) => { ok({ arrayBuffer: async () => plain.buffer } as never); });
    const marked = async (rotate: 0 | 1 | 2) => {
      const b = (await renderEdited('a.png', png(1, phys(11811, 5906)), { original: 'a.png', rotate, flip: false, crop: { ...NO_CROP, l: 0.1 } }))!.bytes, at = pngChunk(b, 'pHYs')!.at, dv = new DataView(b.buffer);
      return [dv.getUint32(at + 8), dv.getUint32(at + 12)];
    };
    expect(await marked(0)).toEqual([11811, 5906]);
    expect(await marked(1)).toEqual([5906, 11811]);
    // (upside down, each stays where it is)
    expect(await marked(2)).toEqual([11811, 5906]);
    // (40 pixels at 300 an inch by 30 at 150: a width set by hand is scaled by the size on paper when it is turned)
    const size = await printedSize('a.png', png(1, phys(11811, 5906)));
    expect([size!.w, size!.h].map((x) => Math.round(x * 1000) / 1000)).toEqual([0.133, 0.2]);
  });
});

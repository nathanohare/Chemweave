// @vitest-environment jsdom
//
// The Physical Constants table: a tiny vapor pressure is shown as 9.8 × 10⁻¹¹ (it was rounded to
// 0), sorted by its value and pasted into a sheet as a number. The values here are synthetic
// strings in the form the table's sources write them, not any compound's data.
//
// Import Structures from Picture and Paste Picture as Structure read SVG and EMF pictures (the
// browser's createImageBitmap can't decode either, so they were "can't be read as a picture").

import { afterEach, describe, expect, it, vi } from 'vitest';
import { constantsRow, PHYSICAL_CONSTANTS, sig, vpMmHg, type CompoundRecord } from '../src/kb/compounds';
import { sortRows, tableTsv, type RowMatch } from '../src/kb/tables';
// (showableSrc watched: an EMF read only to find structures must not be kept in its cache of pictures shown)
vi.mock('../src/render/images', async (original) => {
  const m = await original<typeof import('../src/render/images')>();
  return { ...m, showableSrc: vi.fn(m.showableSrc) };
});
import { showableSrc } from '../src/render/images';
import { decodePicture, importPictureFiles, picturePixels, type ImportHost } from '../src/ui/import-structures';

const record = (vp: string, flash: string): CompoundRecord => ({
  name: 'Example compound', cid: 1, formula: null, mw: null, smiles: null,
  vp: { text: vp, source: 'Example' }, bp: null, mp: null, density: null, flash: { text: flash, source: 'Example' },
});

describe('Physical Constants: tiny vapor pressures', () => {
  it('shows a vapor pressure below 0.001 mmHg in powers of ten with raised digits, not as 0', () => {
    expect(sig(vpMmHg('9.8X10-11 mm Hg at 20 °C')!)).toBe('9.8 × 10⁻¹¹');
    expect(sig(0.00025)).toBe('2.5 × 10⁻⁴');
    // (rounding up to the next power of ten)
    expect(sig(0.0000996)).toBe('1 × 10⁻⁴');
    // one that rounds to 0.001 is written as 0.001 is, not as 1 × 10⁻³
    expect(sig(0.000996)).toBe('0.001');
    expect(sig(0.001)).toBe('0.001');
    // the smallest number there is (a power of ten that small can't be held on its own)
    expect(sig(5e-324)).toBe('4.9 × 10⁻³²⁴');
    expect(constantsRow(record('9.8X10-11 mm Hg at 20 °C', '95 °F')).vp).toBe('9.8 × 10⁻¹¹');
    // larger values are as they were
    expect(sig(0.0012)).toBe('0.0012');
    expect(sig(7.3)).toBe('7.3');
  });

  it('sorts a value in powers of ten by its size and pastes it as a number a sheet reads', () => {
    const col = PHYSICAL_CONSTANTS.columns.find((c) => c.key === 'vp')!;
    const rows = ['0.0012', '9.8 × 10⁻¹¹', '2.5 × 10⁻⁴', '7.3'].map((vp) => ({ row: { vp } }) as RowMatch);
    expect(sortRows(rows, col, false).map((m) => m.row.vp)).toEqual(['9.8 × 10⁻¹¹', '2.5 × 10⁻⁴', '0.0012', '7.3']);
    const tsv = tableTsv({ ...PHYSICAL_CONSTANTS, parts: undefined, columns: [col] }, [rows[1]]);
    expect(tsv.split('\n')[1]).toBe('9.8E-11');
  });
});

/** Builds a small EMF: a header for a 10 mm × 5 mm picture on a 100 px/mm device, a rectangle, and the end record. */
function emfBytes(): Uint8Array {
  const header = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
  const words = [...header, 43, 24, 0, 0, 100, 100, 14, 20, 0, 16, 20];
  const out = new Uint8Array(words.length * 4);
  const dv = new DataView(out.buffer);
  words.forEach((v, i) => dv.setInt32(i * 4, v | 0, true));
  return out;
}
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><path d="M10 10L390 190" stroke="#000"/></svg>');

describe('Structures from a drawn picture (SVG or EMF)', () => {
  const drawn: string[] = [];
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); drawn.length = 0; });
  function browser(): void {
    // as a browser does: createImageBitmap refuses SVG and EMF; an <img> draws SVG
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new DOMException('The source image could not be decoded.', 'InvalidStateError'); }));
    vi.stubGlobal('Image', class {
      src = '';
      naturalWidth = 400;
      naturalHeight = 200;
      async decode() { if (!this.src.startsWith('data:image/svg+xml')) throw new Error('not a picture'); drawn.push(this.src); }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return { fillStyle: '', fillRect() {}, drawImage() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) }) } as never;
    } as never);
  }

  it('reads an SVG picture, drawn at 300 dpi of its size', async () => {
    browser();
    const px = await decodePicture(SVG, 'image/svg+xml');
    // 400 × 200 CSS pixels is 300 × 150 pt; at 300 dpi 1250 × 625 pixels
    expect(px).toMatchObject({ width: 1250, height: 625 });
  });

  it('reads an EMF picture by drawing it as SVG, and a pasted one the same way', async () => {
    browser();
    const px = await decodePicture(emfBytes(), 'image/x-emf');
    expect(px).not.toBeNull();
    expect(drawn.at(-1)).toMatch(/^data:image\/svg\+xml/);
    // Paste Picture as Structure reads the clipboard's picture through the same path
    const pasted = await picturePixels({ name: 'Pasted picture', bytes: emfBytes(), mime: 'image/x-emf' });
    expect(pasted).not.toBeNull();
    expect(pasted).not.toBe('too large');
  });

  it('reads an EMF without keeping it in the cache of pictures shown on the page', async () => {
    browser();
    vi.mocked(showableSrc).mockClear();
    expect(await decodePicture(emfBytes(), 'image/x-emf')).not.toBeNull();
    expect(showableSrc).not.toHaveBeenCalled();
  });

  it('says plainly when an EMF picture can not be drawn', async () => {
    browser();
    const said: string[] = [];
    const host = { style: () => ({}), chem: { ready: true }, ai: () => ({ provider: 'none', model: '', base: '' }), flash: (m: string) => said.push(m), place: () => {} } as unknown as ImportHost;
    await importPictureFiles(host, [{ name: 'figure.emf', bytes: new Uint8Array(40), mime: 'image/x-emf' }]);
    expect(said.at(-1)).toMatch(/^figure\.emf is a Windows metafile \(EMF\).*PNG/);
  });
});

// Damaged or very large files: limits that hold however a file is made.

import { describe, it, expect } from 'vitest';
import { emfToSvg } from '../src/render/emf-read';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';

/** An EMF of StretchDIBits records, each holding a BI_PNG bitmap whose bitmap header says 1 × 1 and
 * whose PNG header says `w` × `h` (only the PNG's signature and header chunk are there). */
function pngEmf(sizes: { w: number; h: number }[], head?: number[]): Uint8Array {
  const HEADER = 88, INFO = 80 + 40, PNG = 33;
  const size = INFO + PNG + 3; // (records are a multiple of four bytes long)
  const out = new Uint8Array(HEADER + size * sizes.length + 20);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 1, true); dv.setUint32(4, HEADER, true);
  dv.setInt32(16, 377, true); dv.setInt32(20, 377, true);
  dv.setInt32(32, 10000, true); dv.setInt32(36, 10000, true);
  dv.setUint32(40, 0x464d4520, true);
  dv.setInt32(72, 1920, true); dv.setInt32(76, 1080, true); dv.setInt32(80, 508, true); dv.setInt32(84, 286, true);
  let o = HEADER;
  sizes.forEach(({ w, h }, i) => {
    dv.setUint32(o, 81, true); dv.setUint32(o + 4, size, true);
    dv.setInt32(o + 24, i * 10, true); dv.setInt32(o + 40, 10, true); dv.setInt32(o + 44, 10, true);
    dv.setUint32(o + 48, 80, true); dv.setUint32(o + 52, 40, true);
    dv.setUint32(o + 56, INFO, true); dv.setUint32(o + 60, PNG, true);
    dv.setUint32(o + 68, 0x00cc0020, true); dv.setInt32(o + 72, 10, true); dv.setInt32(o + 76, 10, true);
    // BITMAPINFOHEADER: 1 × 1, 0 bits per pixel, BI_PNG (5) ([MS-WMF] 2.1.1.7)
    dv.setUint32(o + 80, 40, true); dv.setInt32(o + 84, 1, true); dv.setInt32(o + 88, 1, true);
    dv.setUint16(o + 92, 1, true); dv.setUint32(o + 96, 5, true);
    // the PNG signature and IHDR chunk (PNG specification, 5.2 and 11.2.2): width, height
    out.set(head ?? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], o + INFO);
    dv.setUint32(o + INFO + 16, w); dv.setUint32(o + INFO + 20, h);
    o += size;
  });
  dv.setUint32(o, 14, true); dv.setUint32(o + 4, 20, true);
  return out;
}

describe('EMF pictures held in a bitmap record', () => {
  const images = (bytes: Uint8Array) => emfToSvg(bytes)?.svg.match(/<image /g)?.length ?? 0;

  it('a PNG inside a bitmap is counted by its own size toward the 50 million pixel budget', () => {
    // two 8000 × 8000 PNGs are 128 million pixels, though each bitmap header says one pixel
    expect(images(pngEmf([{ w: 8000, h: 8000 }, { w: 8000, h: 8000 }]))).toBe(0);
    // small ones are still drawn
    expect(images(pngEmf([{ w: 16, h: 16 }, { w: 16, h: 16 }]))).toBe(2);
  });
});

describe('EMF pictures held in a bitmap record that aren\'t what the bitmap says', () => {
  const images = (bytes: Uint8Array) => emfToSvg(bytes)?.svg.match(/<image /g)?.length ?? 0;

  it('a BI_PNG bitmap holding another kind of picture, or a PNG whose size can\'t be read, isn\'t drawn', () => {
    // a JPEG's SOI and APP0 markers (ITU T.81 B.1.1.2) where a PNG should be: the browser would decode it
    // as a JPEG, of whatever size it says, while the bytes where a PNG's size is read say 16 × 16
    expect(images(pngEmf([{ w: 16, h: 16 }], [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]))).toBe(0);
    // a PNG whose header gives no size
    expect(images(pngEmf([{ w: 0, h: 0 }]))).toBe(0);
    // a real PNG header is still drawn
    expect(images(pngEmf([{ w: 16, h: 16 }]))).toBe(1);
  });
});

describe('Electron count of a metal label with a typed ligand count', () => {
  const count = (label: string) => {
    const doc = new Doc();
    const pd = doc.edit('m', () => doc.addAtom(0, 0, 46, { label }).id);
    return countElectrons(doc, pd)[0];
  };

  it('a count of 0 (PdCl0) is not read as the ligand left out', () => {
    const c = count('PdCl0');
    expect(c.notes.join(' ')).toMatch(/The label PdCl0 isn't read for its ligands/);
    expect(count('Pd(PPh3)0Cl2').notes.join(' ')).toMatch(/isn't read for its ligands/);
    // a count written as usual is still read (PdCl2: two X ligands, Green's covalent bond classification,
    // J. Organomet. Chem. 1995, 500, 127)
    expect(count('PdCl2').notes.join(' ')).not.toMatch(/isn't read for its ligands/);
  });

  it('a count of 0 on a group written without brackets (PdCH0, PdOMe0, PdOH0) is not read either', () => {
    for (const label of ['PdCH0', 'PdOMe0', 'PdOH0', 'PdOCH0']) expect(count(label).notes.join(' '), label).toMatch(/isn't read for its ligands/);
    // (the groups written as usual are still read: a methyl, a methoxide and a hydroxide, each one X
    // ligand, Green, J. Organomet. Chem. 1995, 500, 127)
    for (const label of ['PdCH3', 'PdOMe', 'PdOH']) expect(count(label).notes.join(' '), label).not.toMatch(/isn't read for its ligands/);
  });
});

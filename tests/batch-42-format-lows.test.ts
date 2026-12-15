// @vitest-environment jsdom
// Coordinators batch #1212 (chemistry file formats, low): CIF symmetry operations and their note,
// a wedge on a ChemDoodle double bond, a clipboard bitmap with no pixels, and CXSMILES extras
// holding a bar. Files and structures are made up here in code.
import { afterEach, describe, expect, it } from 'vitest';
import { ACS_1996 } from '../src/style';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { parseSymop } from '../src/chem/crystal';
import { crystalPartialNote } from '../src/design/xray';
import { chiralPrefs, structureFlag } from '../src/chem/chiral-flag';
import { dibToBmp } from '../src/io/clipboard';
import { molfileOrSmiles } from '../src/chem/text-molfile';

describe('a CIF symmetry operation with a number such as 1/2/3 is not read', () => {
  it('refuses x+1/2/3,y,z rather than reading it as a half-cell shift', () => {
    expect(() => parseSymop('x+1/2/3,y,z')).toThrow();
  });
  it('still reads -x+1/2,y+1/2,-z+1/2 and 0.5+x,y,z (International Tables for Crystallography, Vol. A, coordinate triplets)', () => {
    expect(parseSymop('-x+1/2,y+1/2,-z+1/2')[1]).toEqual([0.5, 0.5, 0.5]);
    expect(parseSymop('0.5+x,y,z')[1]).toEqual([0.5, 0, 0]);
    expect(parseSymop('x,y,z+.25')[1]).toEqual([0, 0, 0.25]);
  });
});

describe('the crystal note for a space group whose only other symmetry operation could not be read', () => {
  it('says once that the operations could not be read, not that the file lists none', () => {
    const note = crystalPartialNote({ noSymmetry: 'P 21/c', unreadOps: 1 })!;
    expect(note).not.toMatch(/lists no symmetry operations/);
    expect(note.match(/could not be read/g)).toHaveLength(1);
    expect(note).toMatch(/P 21\/c/);
    // (each alone, as before)
    expect(crystalPartialNote({ noSymmetry: 'P 21/c' })).toMatch(/lists no symmetry operations/);
    expect(crystalPartialNote({ unreadOps: 2 })).toMatch(/2 of the symmetry operations/);
  });
});

describe('a wedge read on a ChemDoodle double bond adds no chiral flag', () => {
  afterEach(() => { chiralPrefs.unflagged = 'racemic'; });
  it('gives ethene with a wedged double bond no Racemic flag while wedges alone mean one enantiomer', () => {
    // ethene, CH2=CH2, has no stereocentre (IUPAC Gold Book, "stereogenic unit"): nothing to flag
    chiralPrefs.unflagged = 'absolute';
    const text = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 15, y: 0 }], b: [{ b: 0, e: 1, o: 2, s: 'protruding' }] }] });
    const doc = sceneToDoc(readScene('cdjson', text)!, ACS_1996, null, { fromFile: true }).doc;
    expect(structureFlag(doc, doc.atoms.keys())).toBeUndefined();
  });
});

describe('a clipboard bitmap with no pixel data is no picture', () => {
  it('refuses an RLE bitmap whose header and colors are all it has', () => {
    // a BITMAPINFOHEADER (40 bytes; Microsoft, BITMAPINFOHEADER structure): 4 × 4, 8 bits, BI_RLE8 (1), 256 colors
    const dib = new Uint8Array(40 + 256 * 4);
    const v = new DataView(dib.buffer);
    v.setUint32(0, 40, true); v.setInt32(4, 4, true); v.setInt32(8, 4, true); v.setUint16(12, 1, true);
    v.setUint16(14, 8, true); v.setUint32(16, 1, true); v.setUint32(32, 256, true);
    expect(() => dibToBmp(dib)).toThrow();
    // (with its pixels it is still a picture)
    const whole = new Uint8Array(dib.length + 4);
    whole.set(dib);
    whole.set([0, 1, 0, 0], dib.length); // (RLE8: end of line, end of bitmap)
    expect(dibToBmp(whole).length).toBe(14 + whole.length);
  });
});

describe('a CXSMILES whose extras hold a bar is read as a structure', () => {
  it('passes the SMILES and all its extras on, as the left-out note reads them', async () => {
    const seen: string[] = [];
    const read = async (s: string) => { seen.push(s); return 'mol'; };
    expect(await molfileOrSmiles('CCO |$R|1;;$|', read)).toBe('mol');
    expect(seen).toEqual(['CCO |$R|1;;$|']);
  });
});

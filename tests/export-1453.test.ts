// @vitest-environment jsdom
// Export and picture lows (batch 1453): a picture's size is read from its header only when the
// header is the format's own, and the Newman window's Energy Chart says what its scan really was.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Molecule, Resources } from 'openchemlib';
import { rasterSize } from '../src/render/image-header';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { buildModel, searchModel } from '../src/chem/model3d-build';
import { NOT_RELAXED } from '../src/chem/conformer-rank';
import { newmanMethodOf } from '../src/ui/shell-guards';
import { conformerTip } from '../src/ui/viewer3d';
import { noMmffCheck, scanTorsion } from '../src/chem/torsion-scan';
import { chartTab, scanNote, type ScanRan } from '../src/ui/newman-chart-tab';

/**
 * A big-endian TIFF's first bytes: "MM", 42, the first IFD at 8, then 12 directory entries (TIFF
 * 6.0, section 2: Image File Header and IFD). Not a GIF, BMP, JPEG or WebP, whatever its name says;
 * an FF C0 pair and "VP8X" sit in it where a reader that skips the signature would take a size.
 */
function tiff(): Uint8Array {
  const b = new Uint8Array(160).fill(0x11);
  b.set([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x0c], 0);
  b.set([0x56, 0x50, 0x38, 0x58], 12);
  b.set([0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x40, 0x00, 0x40], 40);
  return b;
}

describe('picture sizes need the format\'s own signature', () => {
  it('gives no size for a TIFF named .gif, .bmp, .jpg or .webp', () => {
    for (const mime of ['image/gif', 'image/bmp', 'image/jpeg', 'image/webp']) expect(rasterSize(tiff(), mime), mime).toBeNull();
  });

  it('still reads a GIF and a JPEG that are what they say', () => {
    // GIF89a: "GIF89a", then the logical screen width and height, little-endian (GIF89a, section 18)
    const gif = new Uint8Array(13);
    gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 3, 0, 2, 0], 0);
    expect(rasterSize(gif, 'image/gif')).toEqual({ w: 3, h: 2 });
    // JPEG: SOI (FF D8), then a baseline SOF0 (FF C0): length, precision, height, width (ITU T.81, B.2.2)
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(rasterSize(jpg, 'image/jpeg')).toEqual({ w: 3, h: 2 });
  });
});

describe('the Energy Chart\'s scan note', () => {
  it('says a rigid scan was rigid, and which engine\'s energies were taken at which shapes', () => {
    expect(scanNote(10, { relaxed: true })).toBe('A relaxed scan in 10° steps: the torsion held at each angle and everything else relaxed (MMFF94s+), fitted with a cosine series.');
    expect(scanNote(10, { relaxed: true, energies: '3-D engine', caution: 'The engine is less accurate for phosphorus compounds.' })).toMatch(/cosine series\. The engine is less accurate for phosphorus compounds\.$/);
    const rigid = scanNote(30, { relaxed: false });
    expect(rigid).toMatch(/^A rigid scan in 30° steps/);
    expect(rigid).not.toMatch(/relaxed/);
    expect(scanNote(10, { relaxed: false, energies: '3-D engine' })).toContain('(3-D engine energies at MMFF94s+ rigid shapes)');
  });

  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); };
  const open = async (scan: () => Promise<ScanRan>) => {
    const page = document.createElement('div');
    document.body.append(page);
    const tab = chartTab(page, {
      pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
      scan,
      ran: (r) => r,
      paint: () => {},
      copy: () => {},
    }, { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'mmff' }, () => false, () => {});
    const tip = () => page.querySelector<HTMLElement>('.info-icon')!.dataset.tip!;
    const before = tip();
    tab.open();
    await settle();
    return { page, tip, before };
  };

  it('is taken from the scan the tab got, not from the method asked for', async () => {
    const { tip } = await open(async () => ({ relaxed: false }));
    expect(tip()).toMatch(/^A rigid scan in 10° steps/);
  });

  it('goes when the next scan fails, back to one that says nothing of what a scan was', async () => {
    let scans = 0;
    const { page, tip, before } = await open(async () => {
      if (scans++) throw new Error('The scan failed: out of memory');
      return { relaxed: true };
    });
    expect(tip()).toMatch(/^A relaxed scan in 10° steps/);
    const step = page.querySelector<HTMLSelectElement>('select[name=step]')!;
    step.value = '30';
    step.dispatchEvent(new Event('change'));
    await settle();
    expect(scans).toBe(2);
    expect(page.querySelector('.np-chart-status')!.textContent).toBe('The scan failed: out of memory');
    expect(tip()).toBe(before);
    expect(tip()).not.toMatch(/relaxed|rigid/);
  });
});

describe('a torsion scan of a molecule MMFF94s+ has no parameters for', () => {
  let molblock = '';
  beforeAll(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const RDKit: any = await createRequire(import.meta.url)('@rdkit/rdkit')();
    Resources.registerFromNodejs();
    // propylboronic acid: MMFF94 has no atom type for boron (Halgren, J. Comput. Chem. 1996, 17, 490:
    // the MMFF94 parameter set covers H, C, N, O, F, Si, P, S, Cl, Br and I)
    const m = RDKit.get_mol('CCCB(O)O');
    const doc = new Doc();
    doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
    m.delete();
    molblock = toMolfile(doc, doc.atoms.keys()).molblock;
  }, 120000);

  it('says why it can\'t be scanned, naming the atom', () => {
    const model = buildModel(molblock, 2, 1)!;
    expect(() => scanTorsion(molblock, model.conformers[0].xyz, [0, 1, 2, 3], { step: 60, rounds: 2 })).toThrow('MMFF94s+ has no parameters for its B atom, so this bond can\'t be scanned.');
  });

  it('passes any other failure of the force field on as it is', () => {
    // (a molecule without its hydrogens: the force field refuses it, and not for want of parameters)
    expect(() => noMmffCheck(Molecule.fromSmiles('CC'))).toThrow(/explicit hydrogen/);
  });

  it('has its 3-D shapes named as not relaxed, not as MMFF94s+ ones', () => {
    for (const m of [buildModel(molblock, 2, 1)!, searchModel(molblock, { starts: 3, window: 6, rmsd: 0.3 })!]) {
      expect(m.method).toBe(NOT_RELAXED);
      expect(m.method).not.toMatch(/MMFF/);
      expect(m.conformers.every((c) => c.energy === null)).toBe(true);
    }
    expect(conformerTip(NOT_RELAXED, null, null)).toMatch(/not relaxed, with no energies/);
    // (a projection made so opens again with the force field's search, not the other method)
    expect(newmanMethodOf(NOT_RELAXED, 'engine')).toBe('mmff');
    // a molecule it has parameters for keeps its name
    expect(searchModel(Molecule.fromSmiles('CCC').toMolfile(), { starts: 3, window: 6, rmsd: 0.3 })!.method).toBe('MMFF94s+');
  });
});

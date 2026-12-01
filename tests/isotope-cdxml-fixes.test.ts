// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern reading CO2 as a formula, isotope labels in the Analysis panel's
// pattern, and a size limit on compressed pictures in CDXML.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { zlibSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { isotopeCell } from '../src/sheet/isotopes';
import { panelProps } from '../src/chem/props';
import { ionInfo } from '../src/ui/analysis-panel';
import { readCdxml } from '../src/io/cdxml';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('Isotope Pattern: a cell or a formula', () => {
  const none = () => false;
  it('reads CO2, C10 and B2 as formulas when those cells are empty', () => {
    expect(isotopeCell('CO2', none)).toBeNull();
    expect(isotopeCell('C10', none)).toBeNull();
    expect(isotopeCell('B2', none)).toBeNull();
  });
  it('reads them as cells when the cell has something in it, or with $', () => {
    expect(isotopeCell('B2', (r, c) => r === 1 && c === 1)).not.toBeNull();
    expect(isotopeCell('$CO$2', none)).not.toBeNull();
    expect(isotopeCell('CO$2', none)).not.toBeNull();
  });
  it('reads text that is no formula as a cell, and a formula with no cell shape as a formula', () => {
    // AB12: A and B are no element pair that reads, so a cell
    expect(isotopeCell('AB12', none)).not.toBeNull();
    expect(isotopeCell('C10H12N2O', none)).toBeNull();
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('isotope labels in the Analysis panel pattern', () => {
  const ion = (smi: string) => {
    const m = RDKit.get_mol(smi);
    const p = panelProps(RDKit, m);
    const exact = JSON.parse(m.get_descriptors()).exactmw as number;
    m.delete();
    const r: FragmentResult = { formula: '', exact, mw: 0, charge: 0, smiles: smi, props: p };
    return ionInfo(r, '[M+H]+')!;
  };
  it('starts the pattern of a 13C- or 18O-labeled compound at its labeled mass', () => {
    // mass difference 13C - 12C = 1.003355 u and 18O - 16O = 2.004245 u (AME2020: Wang et al.,
    // Chin. Phys. C 2021, 45, 030003)
    const plain = ion('CC(=O)O'), c13 = ion('[13CH3]C(=O)O'), o18 = ion('CC(=O)[18OH]');
    expect(c13.pattern![0].mz - plain.pattern![0].mz).toBeCloseTo(1.003355, 4);
    expect(o18.pattern![0].mz - plain.pattern![0].mz).toBeCloseTo(2.004245, 4);
    // and the pattern's first peak is the m/z the panel reports
    expect(c13.pattern![0].mz).toBeCloseTo(c13.mz, 4);
    expect(o18.pattern![0].mz).toBeCloseTo(o18.mz, 4);
  });
});

describe('compressed pictures in CDXML', () => {
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex').toUpperCase();
  it('does not unpack a small attribute that inflates past the limit', () => {
    // 64 MB of zeros packs to about 64 kB: well over the 32 MB limit once unpacked
    const packed = zlibSync(new Uint8Array(64 * 1024 * 1024), { level: 9 });
    const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" CompressedEnhancedMetafile="${hex(packed)}"/></page></CDXML>`;
    const t = performance.now();
    const doc = readCdxml(xml).doc;
    expect(performance.now() - t).toBeLessThan(5000);
    for (const s of doc.shapes.values()) expect(s.src?.startsWith('data:image/x-emf') ?? false).toBe(false);
  });
  it('unpacks only through the capped inflater in the ChemDraw and picture readers', () => {
    // fflate's unzlibSync/inflateSync/gunzipSync with no output buffer unpack whatever a file holds,
    // on the UI thread; these readers take files from anywhere, so they use inflateCapped
    for (const f of ['src/io/cdxml.ts', 'src/io/cdx.ts', 'src/io/picture-drawing.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\b(unzlibSync|inflateSync|gunzipSync|decompressSync)\(/);
    }
  });
});

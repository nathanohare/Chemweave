// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern reading CO2 as a formula, isotope labels in the Analysis panel's
// pattern, and a size limit on compressed pictures in CDXML.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { zlibSync } from 'fflate';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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
    // [1-13C]acetic acid [M+H]+, C(13C)H5O2+: 12 + 13.003355 + 5 × 1.007825 + 2 × 15.994915
    // − 0.000549 (electron) = 62.0318 u, from the same AME2020 masses
    expect(c13.pattern![0].mz).toBeCloseTo(62.0318, 3);
  });
  it('gives no pattern, rather than a wrong one, for a label the table has no mass for', () => {
    // tritium and 14C have no entry in the table of stable isotopes
    expect(ion('[3H]C(=O)O').pattern).toBeNull();
    expect(ion('[14CH3]C(=O)O').pattern).toBeNull();
    // deuterium is counted as D, and keeps its pattern: CD3COOH [M+H]+ starts 3 × 1.006277 u
    // (2H − 1H, AME2020) above acetic acid's
    expect(ion('[2H]C([2H])([2H])C(=O)O').pattern![0].mz - ion('CC(=O)O').pattern![0].mz).toBeCloseTo(3 * 1.006277, 4);
  });
});

describe('compressed pictures in CDXML', () => {
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex').toUpperCase();
  it('does not unpack a small attribute that inflates past the limit', () => {
    // 64 MB of zeros packs to about 64 kB: well over the 32 MB limit once unpacked
    const packed = zlibSync(new Uint8Array(64 * 1024 * 1024), { level: 9 });
    const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" CompressedEnhancedMetafile="${hex(packed)}"/></page></CDXML>`;
    const doc = readCdxml(xml).doc;
    for (const s of doc.shapes.values()) expect(s.src?.startsWith('data:image/x-emf') ?? false).toBe(false);
  });
  it('unpacks files only through a capped inflater', () => {
    // fflate's unzlibSync/inflateSync/gunzipSync/unzipSync/decompressSync with no output buffer
    // unpack whatever a file holds, on the UI thread. Code that reads files from anywhere uses
    // inflateCapped or its own size limits; these uses read only what the app itself ships:
    const OWN: Record<string, string> = {
      'src/io/font-embed.ts': 'the fonts the app bundles',
      'src/io/png-hash.ts': 'unpacks into a buffer sized from the PNG header, at most 64 MB',
      'src/worker/opsin-worker.ts': 'the OPSIN data the app ships',
      'src/cli/engine.ts': 'the OPSIN data the command line ships',
    };
    // zip files whose entries' stated sizes are added up and checked against a limit first (a
    // filter pass that unpacks nothing; fflate unpacks an entry into a buffer of its stated size)
    const SIZED_FIRST: Record<string, string> = {
      'src/io/ooxml.ts': 'Office files: at most 256 MB a part and 1 GB in all',
      'src/si/ms-read.ts': 'Word files of mass spectra: at most 512 MB in all',
    };
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : d.name.endsWith('.ts') ? [join(dir, d.name)] : []));
    for (const f of files('src')) {
      if (f in OWN) continue;
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\b(unzlibSync|inflateSync|gunzipSync|decompressSync|unzipSync)\(([^)]*)\)/g)) {
        // (with an output buffer, or with its own limits checked first, as the zip readers do)
        if (/\bout\s*:|filter\s*:/.test(m[2])) continue;
        if (f in SIZED_FIRST && /\bfilter\s*:/.test(src)) continue;
        expect.soft(`${f}: ${m[0]}`).toBe('a capped unpack');
      }
    }
  });
});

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
import { molProps } from '../src/chem/props';
import { parseFormula } from '../src/sheet/formula';
import { evaluate, type EvalHost } from '../src/sheet/evaluate';
import { cellName } from '../src/sheet/refs';
import { CellError, type Value } from '../src/sheet/values';
import type { MolProps } from '../src/sheet/properties';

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
  it('gives no pattern, rather than a wrong one, for a label the table has no mass for; tritium at its own mass', () => {
    // 14C has no entry in the table of stable isotopes
    expect(ion('[14CH3]C(=O)O').pattern).toBeNull();
    // tritium is weighed at its own mass, not as 1H: [3H]acetic acid starts 3H − 1H = 3.0160492779 −
    // 1.00782503223 = 2.0082242457 u above acetic acid (AME2020, Chinese Physics C 2021, 45, 030003)
    expect(ion('[3H]CC(=O)O').pattern![0].mz - ion('CC(=O)O').pattern![0].mz).toBeCloseTo(2.0082242457, 5);
    // deuterium is counted as D, and keeps its pattern: CD3COOH [M+H]+ starts 3 × 1.006277 u
    // (2H − 1H, AME2020) above acetic acid's
    expect(ion('[2H]C([2H])([2H])C(=O)O').pattern![0].mz - ion('CC(=O)O').pattern![0].mz).toBeCloseTo(3 * 1.006277, 4);
  });
});

describe('tritium in ISOMZ', () => {
  // the structure in a cell as SMILES, its properties from RDKit as the sheet's chemistry engine gives them
  const calc = (f: string, cells: Record<string, Value>) => {
    const at = (row: number, col: number) => cells[cellName(row, col)] ?? null;
    const host: EvalHost = {
      value: (_s, row, col) => at(row, col),
      block: () => [[null]],
      hasSheet: () => true,
      molecule: (src) => {
        const smi = 'smiles' in src ? src.smiles : String(at(src.row, src.col) ?? '');
        const p = molProps(RDKit, smi);
        return 'error' in p ? new CellError('#VALUE!', p.error) : (p as MolProps);
      },
    };
    const v = evaluate(parseFormula(f), host);
    return v instanceof CellError ? v.code : v;
  };
  it('weighs a [3H] label at its own mass, as a label, not as 1H and not as no pattern', () => {
    // Masses from AME2020 (Chinese Physics C 2021, 45, 030003), as NIST's "Atomic Weights and
    // Isotopic Compositions" lists them: 1H 1.00782503223, 3H 3.0160492779, 12C 12, 16O 15.99491461957 u;
    // electron 0.000548579909 u (CODATA 2018).
    // [3H]methanol CH3OT, [M+H]+ = CH4OT+: 12 + 4 × 1.00782503223 + 15.99491461957 + 3.0160492779
    // − 0.000548579909 = 35.0417154 (as 1H it would be 33.0335)
    expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: '[3H]OC' })).toBeCloseTo(35.0417154, 5);
    // [3H]methane CH3T, [M+H]+ = CH4T+: 12 + 4 × 1.00782503223 + 3.0160492779 − 0.000548579909 = 19.0468008
    expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: '[3H]C' })).toBeCloseTo(19.0468008, 5);
    // the label is all 3H, so M is the tallest peak
    expect(calc('=ISOABUND(B2,"[M+H]+",0)', { B2: '[3H]OC' })).toBeCloseTo(100, 6);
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
    // A call with a filter in one of these files passes; `plain` is how many calls with neither a
    // filter nor an output buffer each may have (the second pass, once the sizes are checked)
    const SIZED_FIRST: Record<string, { why: string; plain: number }> = {
      'src/io/ooxml.ts': { why: 'Office files: at most 256 MB a part and 1 GB in all', plain: 1 },
      'src/si/ms-read.ts': { why: 'Word files of mass spectra: at most 512 MB in all', plain: 1 },
      'src/si/ms-reports.ts': { why: 'Excel mass-spec reports: a size limit a part and in all; other zips have their names listed only', plain: 0 },
      'src/si/snapshot-docx.ts': { why: 'only docProps/app.xml, at most 1 MB, of a Word file within the Word budget', plain: 0 },
      'src/si/unpack-memory.ts': { why: 'SI project zips: the entries and stated sizes are counted and refused over the limit before unpacking', plain: 0 },
    };
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : d.name.endsWith('.ts') ? [join(dir, d.name)] : []));
    for (const f of files('src')) {
      if (f in OWN) continue;
      const src = readFileSync(f, 'utf8');
      let plain = 0;
      for (const m of src.matchAll(/\b(unzlibSync|inflateSync|gunzipSync|decompressSync|unzipSync)\(([^)]*)\)/g)) {
        // (with an output buffer, or in a zip reader listed above that checks its sizes first: a
        // filter elsewhere may only pick entries by name and unpack them uncapped)
        if (/\bout\s*:/.test(m[2])) continue;
        const sized = SIZED_FIRST[f];
        if (sized && /\bfilter\s*:/.test(m[2])) continue;
        if (sized && ++plain <= sized.plain) continue;
        expect.soft(`${f}: ${m[0]}`).toBe('a capped unpack');
      }
    }
  });
});

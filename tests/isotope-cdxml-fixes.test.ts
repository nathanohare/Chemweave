// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern reading CO2 as a formula, isotope labels in the Analysis panel's
// pattern, and a size limit on compressed pictures in CDXML.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { zlibSync } from 'fflate';
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { holdsCompound, isotopeCell, isotopeValue, readsAsFormula } from '../src/sheet/isotopes';
import { formulaFromJson } from '../src/chem/formula';
import { itemsToEmf } from '../src/render/emf';
import { VecPath } from '../src/render/vector';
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
  it('reads no cell past the sheet\'s edges, and C0 as no formula', () => {
    // a sheet has columns A to XFD and rows 1 to 1048576 (as Excel): XFE2 is no cell, so it never
    // stands for another one (XFD1); nor is row 0 or row 2000000
    const all = () => true;
    for (const t of ['XFE2', '$XFE$2', 'C0', '$C$0', 'A2000000']) expect(isotopeCell(t, all), t).toBeNull();
    expect(isotopeCell('XFD1048576', all)).not.toBeNull();
    // C0 has no atom in it: no formula either, so the dialog says so rather than inserting a proton
    expect(readsAsFormula('C0')).toBe(false);
    expect(isotopeValue('ISOMZ', { formula: 'C0' }, '[M+H]+', 0)).toBeInstanceOf(CellError);
  });
  it('counts a cell whose formula is still being worked out as holding a compound', () => {
    // =FORMULA(A1) in C10, still #BUSY!: C10 is that cell, not ten carbons
    expect(holdsCompound(new CellError('#BUSY!'), false)).toBe(true);
    expect(holdsCompound('CCO', false)).toBe(true);
    expect(holdsCompound(null, true)).toBe(true);
    expect(holdsCompound(12, false)).toBe(false);
    expect(holdsCompound(new CellError('#VALUE!'), false)).toBe(false);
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
    // [2-13C]acetic acid (the methyl carbon labeled) [M+H]+, C(13C)H5O2+: 12 + 13.003355 + 5 × 1.007825 + 2 × 15.994915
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

describe('isotope labels the SMILES alone does not settle', () => {
  const frag = (smi: string, over: Partial<FragmentResult> = {}): FragmentResult => {
    const m = RDKit.get_mol(smi);
    const p = panelProps(RDKit, m);
    const exact = JSON.parse(m.get_descriptors()).exactmw as number;
    const labeled = formulaFromJson(m.get_json()).labeled;
    m.delete();
    return { formula: '', exact, mw: 0, charge: 0, smiles: smi, ...(labeled ? { labeled } : {}), props: p, ...over };
  };
  it('gives no pattern for a labeled structure that has no SMILES (too long, or a repeat group)', () => {
    // the labels can't be placed, and natural abundance would start the pattern at the wrong mass
    expect(frag('[13CH3]CC').labeled).toBe(true);
    expect(ionInfo(frag('[13CH3]CC', { smiles: '' }), '[M+H]+')!.pattern).toBeNull();
    // unlabeled, or labeled only with D (which the formula tells apart): the pattern stays
    expect(frag('CCC').labeled ?? false).toBe(false);
    expect(frag('[2H]CC').labeled ?? false).toBe(false);
    expect(ionInfo(frag('CCC', { smiles: '' }), '[M+H]+')!.pattern).not.toBeNull();
  });
  it('lets a loss take a labeled atom when that is all there is', () => {
    // [M+H-H2O]+ of C[18OH] is CH3+: 12 + 3 x 1.00782503223 - 0.000548579909 (electron) =
    // 15.0229265 u (AME2020, Chinese Physics C 2021, 45, 030003; electron CODATA 2018), as the
    // 18O leaves with the water
    const ion = ionInfo(frag('C[18OH]'), '[M+H-H2O]+')!;
    expect(ion.mz).toBeCloseTo(15.0229265, 4);
    expect(ion.pattern).not.toBeNull();
    expect(ion.pattern![0].mz).toBeCloseTo(15.0229265, 4);
    // an unlabeled one is unchanged: CH3OH [M+H-H2O]+ is CH3+ too
    expect(ionInfo(frag('CO'), '[M+H-H2O]+')!.mz).toBeCloseTo(15.0229265, 4);
  });
  it('reads a label on an aromatic tellurium', () => {
    // [130Te]tellurophene [M+H]+, C4H5(130Te)+: 4 x 12 + 5 x 1.00782503223 + 129.906222748 (130Te)
    // - 0.000548579909 = 182.9447993 u (AME2020)
    expect(ionInfo(frag('c1cc[130te]c1'), '[M+H]+')!.pattern![0].mz).toBeCloseTo(182.9447993, 3);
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
  it('shows a packed picture below the limit, and not the same picture padded past it', () => {
    // a real, drawable EMF (a line), packed: shown; the same with 40 MB of padding after its end
    // record, which unpacks past the 32 MB limit: left out (an uncapped unpack would show it)
    const p = new VecPath();
    p.moveTo(10, 10); p.lineTo(40, 10);
    const emf = itemsToEmf([{ kind: 'path', segs: p.segs, stroke: { color: '#000000', width: 0.6, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 60, y2: 20 });
    const padded = new Uint8Array(40 * 1024 * 1024);
    padded.set(emf);
    const shown = (bytes: Uint8Array) => {
      const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" CompressedEnhancedMetafile="${hex(zlibSync(bytes, { level: 9 }))}"/></page></CDXML>`;
      return [...readCdxml(xml).doc.shapes.values()].some((s) => s.src?.startsWith('data:image/x-emf') ?? false);
    };
    expect(shown(emf)).toBe(true);
    expect(shown(padded)).toBe(false);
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
    for (const path of files('src')) {
      // (the lists are written with /, as on every system but Windows)
      const f = path.split(sep).join('/');
      if (f in OWN) continue;
      const src = readFileSync(path, 'utf8');
      for (const m of src.matchAll(/\b(unzlibSync|inflateSync|gunzipSync|decompressSync|unzipSync)\(([^)]*)\)/g)) {
        // (with an output buffer, or with its own limits checked first, as the zip readers do)
        if (/\bout\s*:|filter\s*:/.test(m[2])) continue;
        if (f in SIZED_FIRST && /\bfilter\s*:/.test(src)) continue;
        expect.soft(`${f}: ${m[0]}`).toBe('a capped unpack');
      }
    }
  });
});

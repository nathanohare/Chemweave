// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern reading CO2 as a formula, isotope labels in the Analysis panel's
// pattern, and a size limit on compressed pictures in CDXML.

import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';

const dialog: { answer: Record<string, string> | null } = { answer: null };
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => dialog.answer }));
import { createRequire } from 'node:module';
import ts from 'typescript';
import { zlibSync } from 'fflate';
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { holdsCompound, isotopeCell, isotopeValue, noAtoms, readsAsFormula } from '../src/sheet/isotopes';
import { propertyValue } from '../src/sheet/properties';
import { infoFromCounts, ionMz as siIonMz, isotopePattern as siPattern, monoisotopicPeak } from '../src/si/chem';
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
  it('reads a formula with a zero count, and a row written with leading zeros', () => {
    // C10H0 and CH4O0 are formulas (an element counted 0 is left out); only every count 0 is none
    expect(readsAsFormula('C10H0')).toBe(true);
    expect(readsAsFormula('CH4O0')).toBe(true);
    expect(noAtoms('C0')).toBe(true);
    expect(noAtoms('C10H0')).toBe(false);
    // C00000010 is C10
    expect(isotopeCell('C00000010', () => true)).not.toBeNull();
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
  // the sheet's HRMS() for a SMILES, with its properties from RDKit as the sheet's engine gives them
  const hrms = (smi: string, ion: string) => {
    const p = molProps(RDKit, smi);
    if ('error' in p) throw new Error(p.error);
    const v = propertyValue('HRMS', p as MolProps, [ion]);
    return v instanceof CellError ? v.code : v;
  };
  it('takes what an adduct loses over all its parts, whatever order they are written in', () => {
    // CT3OH (methanol-d3 with tritium): [M+H-H2O]+ and [M-H2O+H]+ are both CT3+, 12 + 3 x
    // 3.0160492779 (3H) - 0.000548579909 = 21.0475993 u (AME2020; electron CODATA 2018): the one
    // H lost is the OH's, not a 3H
    for (const a of ['[M+H-H2O]+', '[M-H2O+H]+']) {
      expect(ionInfo(frag('[3H]C([3H])([3H])O'), a)!.mz, a).toBeCloseTo(21.0475993, 4);
      expect(hrms('[3H]C([3H])([3H])O', a), a).toBeCloseTo(21.0475993, 4);
    }
  });
  it('the sheet\'s HRMS takes labeled atoms in a loss as the panel does', () => {
    // C[18OH] [M+H-H2O]+ and C[81Br] [M-Br]+ are CH3+, 15.0229265 u; [13CH4] [M-CH3]+ is H+,
    // 1.00782503223 - 0.000548579909 = 1.0072765 u; C[18OH] [2M+H-2H2O]+ (C2H9[18O]2 less 2 H2O)
    // loses both 18O, leaving C2H5+, 2 x 12 + 5 x 1.00782503223 - 0.000548579909 = 29.0385766 u
    // (AME2020)
    expect(hrms('C[18OH]', '[M+H-H2O]+')).toBeCloseTo(15.0229265, 4);
    expect(hrms('C[81Br]', '[M-Br]+')).toBeCloseTo(15.0229265, 4);
    expect(hrms('[13CH4]', '[M-CH3]+')).toBeCloseTo(1.0072765, 4);
    expect(hrms('C[18OH]', '[2M+H-2H2O]+')).toBeCloseTo(29.0385766, 4);
  });
  it('gives no m/z when the ion loses atoms of a label that can\'t be placed', () => {
    // 15O has no stable mass in the table, and with no SMILES the labels can't be placed: which
    // atoms leave can't be told, so no m/z rather than the unlabeled one
    expect(ionInfo(frag('C[15OH]'), '[M+H-H2O]+')).toBeNull();
    expect(ionInfo(frag('C[15OH]'), '[M+H]+')!.pattern).toBeNull();
    expect(ionInfo(frag('[13CH3]CO', { smiles: '' }), '[M+H-H2O]+')).toBeNull();
    expect(hrms('C[15OH]', '[M+H-H2O]+')).toBe('#N/A');
  });
  it('keeps the m/z when the ion loses no atom of the element a label can\'t be weighed for', () => {
    // [14CH3]C(=O)O: 14C has no stable mass in the table (no pattern), but losing H or H2O takes no
    // carbon, so the m/z stands. From AME2020 (Chinese Physics C 2021, 45, 030003): 12C 12, 14C
    // 14.0032419884, 1H 1.00782503223, 16O 15.99491461957 u; electron 0.000548579909 u (CODATA 2018).
    // [M-H]-, C(14C)H3O2-: 12 + 14.0032419884 + 3 x 1.00782503223 + 2 x 15.99491461957
    // + 0.000548579909 = 61.0170949 u. [M+H-H2O]+, C(14C)H3O+: 12 + 14.0032419884
    // + 3 x 1.00782503223 + 15.99491461957 - 0.000548579909 = 45.0210831 u
    for (const [a, mz] of [['[M-H]-', 61.0170949], ['[M+H-H2O]+', 45.0210831]] as const) {
      const ion = ionInfo(frag('[14CH3]C(=O)O'), a)!;
      expect(ion, a).not.toBeNull();
      expect(ion.mz, a).toBeCloseTo(mz, 4);
      expect(ion.pattern, a).toBeNull();
      expect(hrms('[14CH3]C(=O)O', a), a).toBeCloseTo(mz, 4);
    }
    // losing a carbon ([M-CH3]+) can't be weighed: which carbon left can't be told
    expect(ionInfo(frag('[14CH3]C(=O)O'), '[M-CH3]+')).toBeNull();
  });
  it('takes D in a loss once the unlabeled H are gone', () => {
    // D2O [M-H]- is OD-: 15.99491461957 + 2.01410177812 + 0.000548579909 = 18.0095650 u (AME2020)
    const ion = ionInfo(frag('[2H]O[2H]'), '[M-H]-')!;
    expect(ion.mz).toBeCloseTo(18.009565, 4);
    expect(ion.pattern![0].mz).toBeCloseTo(18.009565, 4);
  });
  it('the SI checks take labeled atoms in a loss too', () => {
    // C[18OH] [M+H-H2O]+ is CH3+, 15.0229265 u (AME2020), and no error
    const info = infoFromCounts(new Map([['C', 1], ['H', 4], ['18O', 1]]));
    expect(siIonMz(info, '[M+H-H2O]+').mz).toBeCloseTo(15.0229265, 4);
    expect(siPattern(info, '[M+H-H2O]+').length).toBeGreaterThan(0);
    expect(monoisotopicPeak(info, '[M+H-H2O]+').mz).toBeCloseTo(15.0229265, 4);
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
      const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><embeddedobject id="9" BoundingBox="10 10 110 60" CompressedEnhancedMetafile="${hex(zlibSync(bytes, { level: 1 }))}"/></page></CDXML>`;
      return [...readCdxml(xml).doc.shapes.values()].some((s) => s.src?.startsWith('data:image/x-emf') ?? false);
    };
    expect(shown(emf)).toBe(true);
    expect(shown(padded)).toBe(false);
  }, 30000);
  it('unpacks files only through a capped inflater', () => {
    // fflate's unzlibSync/inflateSync/gunzipSync/unzipSync/decompressSync with no output buffer, and
    // its unzlib/inflate/gunzip/unzip/decompress (which unpack off the UI thread but have no output
    // buffer at all), unpack whatever a file holds. Code that reads files from anywhere uses
    // inflateCapped or its own size limits; these calls read only what the app itself ships (how
    // many calls with no output buffer each file may have, not the whole file):
    const OWN: Record<string, { why: string; plain: number }> = {
      'src/io/font-embed.ts': { why: 'the fonts the app bundles', plain: 1 },
      'src/worker/opsin-worker.ts': { why: 'the OPSIN data the app ships', plain: 1 },
      'src/cli/engine.ts': { why: 'the OPSIN data the command line ships', plain: 1 },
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
    const results = auditUnpacks(files('src').map((path) => ({ file: path.split(sep).join('/'), src: readFileSync(path, 'utf8') })), OWN, SIZED_FIRST);
    expect.soft(results).toEqual([]);
  });

  it('the unpack audit sees async calls, renamed and whole-module imports and an option after a nested bracket', () => {
    const one = (src: string, own: Record<string, { why: string; plain: number }> = {}) => auditUnpacks([{ file: 'src/x.ts', src }], own, {});
    // (a whole file listed as the app's own no longer passes a second call of a file's data)
    expect(one(`import { gunzipSync } from 'fflate';\nconst a = gunzipSync(shipped);\nconst b = gunzipSync(fromFile);`, { 'src/x.ts': { why: 'shipped', plain: 1 } })).toHaveLength(1);
    expect(one(`import { unzip } from 'fflate';\nunzip(bytes, (err, files) => use(files));`)).toHaveLength(1);
    expect(one(`import { unzlibSync as unpack } from 'fflate';\nconst t = unpack(bytes);`)).toHaveLength(1);
    // (the output buffer after a nested bracket is still seen, and one inside a nested call is not the call's own)
    expect(one(`import { unzlibSync } from 'fflate';\nconst t = unzlibSync(bytes.slice(4), { out: new Uint8Array(n) });`)).toEqual([]);
    expect(one(`import { unzlibSync } from 'fflate';\nconst t = unzlibSync(pick({ out: 1 }));`)).toHaveLength(1);
    // (a function of the file's own with one of those names is not fflate's)
    expect(one(`export function inflate(raw: Uint8Array) { return raw; }\ninflate(bytes);`)).toEqual([]);
    // (fflate's module imported whole, or by import(), with double quotes or from a part of it; a space before the
    // bracket; a Sync unpacker of fflate's passed on by another file of the app's)
    expect(one(`import * as fflate from 'fflate';\nconst t = fflate.unzipSync(bytes);`)).toHaveLength(1);
    expect(one(`const fflate = await import('fflate');\nconst t = fflate.gunzipSync(bytes);`)).toHaveLength(1);
    expect(one(`const { gunzipSync } = await import('fflate');\nconst t = gunzipSync(bytes);`)).toHaveLength(1);
    expect(one(`const { unzip: open } = await import("fflate");\nopen(bytes, done);`)).toHaveLength(1);
    expect(one(`import { unzlibSync } from "fflate";\nconst t = unzlibSync (bytes);`)).toHaveLength(1);
    expect(one(`import { inflate } from 'fflate/browser';\ninflate(bytes, done);`)).toHaveLength(1);
    expect(one(`import { unzipSync } from './wrapper';\nconst t = unzipSync(bytes);`)).toHaveLength(1);
    expect(one(`import * as fflate from 'fflate';\nconst t = fflate.unzipSync(bytes, { out: new Uint8Array(n) });`)).toEqual([]);
    // (a Sync unpacker called on an expression, or on a name of another module's: as the audit before this one)
    expect(one(`const t = (await import('fflate')).gunzipSync(bytes);`)).toHaveLength(1);
    expect(one(`const t = lib.fflate.unzipSync(bytes);`)).toHaveLength(1);
    expect(one(`const t = (await import('fflate')).gunzipSync(bytes, { out: new Uint8Array(n) });`)).toEqual([]);
    // (a method of the file's own that is not a Sync unpacker's name is still the file's)
    expect(one(`import { inflate } from 'fflate';\nconst t = stream.inflate(bytes);`)).toEqual([]);
  });

  it('the unpack audit sees an unpacker given another name, passed on or exported again', () => {
    const one = (src: string) => auditUnpacks([{ file: 'src/x.ts', src }], {}, {});
    expect(one(`import { unzlibSync } from 'fflate';\nconst unpack = unzlibSync;\nunpack(bytes);`)).toHaveLength(1);
    expect(one(`import { inflateSync as open } from 'fflate';\nparts.map(open);`)).toHaveLength(1);
    expect(one(`import { unzip } from 'fflate';\nconst read = promisify(unzip);`)).toHaveLength(1);
    expect(one(`import { gunzipSync } from 'fflate';\nexport const tools = { gunzipSync };`)).toHaveLength(1);
    expect(one(`import * as fflate from 'fflate';\nparts.map(fflate.unzipSync);`)).toHaveLength(1);
    expect(one(`import * as fflate from 'fflate';\nconst { unzipSync: open } = fflate;`)).toHaveLength(1);
    expect(one(`export { inflate } from 'fflate';`)).toHaveLength(1);
    // (its type, a capped call, the packers, and a property of the file's own with the same name are none of these)
    expect(one(`import { unzlibSync } from 'fflate';\ntype F = typeof unzlibSync;\nunzlibSync(b, { out: new Uint8Array(n) });`)).toEqual([]);
    expect(one(`import { zlibSync } from 'fflate';\nparts.map(zlibSync);`)).toEqual([]);
    expect(one(`import { inflate } from 'fflate/browser';\nconst t = { inflate: 1 }.inflate;`)).toEqual([]);
  });
});

describe('Insert ▸ Isotope Pattern on a cell still being worked out', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('waits for the cell\'s value instead of saying it has no compound', async () => {
    stubBrowser();
    const r = rig();
    // the engine answers only when let go, so C10 (=FORMULA(A1)) is #BUSY! when the dialog reads it
    let letGo!: () => void;
    const gate = new Promise<void>((res) => { letGo = res; });
    // ethanol, C2H6O (as RDKit gives it)
    const props = { formula: 'C2H6O', charge: 0, mw: 46.069, exact: 46.0418648, smiles: 'CCO', inchikey: '', clogp: 0, tpsa: 0, hbd: 0, hba: 0, rotb: 0 };
    r.priv.chem.engine = { ready: true, props: async (m: string[]) => { await gate; return m.map(() => props); }, substructure: async () => ({ results: [] }) };
    const s = r.wb.sheets[0];
    r.wb.edit('t', () => { s.setInput(0, 0, 'CCO'); s.setInput(9, 2, '=FORMULA(A1)'); });
    expect(s.value(9, 2)).toBeInstanceOf(CellError);
    dialog.answer = { source: 'C10', ion: '[M+H]+', min: '0.5', found: 'false', chart: 'none' };
    const done = r.priv.isotopePattern() as Promise<void>;
    await new Promise((res) => setTimeout(res, 20));
    letGo();
    await done;
    expect(r.flashes.some((f) => /no structure, SMILES or formula/.test(f))).toBe(false);
    const inputs = [...Array(30).keys()].flatMap((rr) => [...Array(12).keys()].map((cc) => s.cell(rr, cc)?.input ?? ''));
    expect(inputs.some((t) => t.includes('$C$10'))).toBe(true);
  }, 30000);
});

/** fflate's unpacking calls with no cap, in source files (see "unpacks files only through a capped inflater"). */
function auditUnpacks(sources: { file: string; src: string }[], own: Record<string, { why: string; plain: number }>, sizedFirst: Record<string, { why: string; plain: number }>): string[] {
  const UNPACKERS = new Set(['unzlibSync', 'inflateSync', 'gunzipSync', 'decompressSync', 'unzipSync', 'unzlib', 'inflate', 'gunzip', 'decompress', 'unzip']);
  const bad: string[] = [];
  for (const { file, src } of sources) {
    // (the names fflate's unpackers are imported under in this file, renamed ones too: import { a as b } from
    // 'fflate' or "fflate/browser", and const { a: b } = await import('fflate'); and the names its whole module is
    // imported under, import * as ns or const ns = await import(...), whose ns.unzipSync( is a call too)
    const local = new Map<string, string>();
    const spaces = new Set<string>();
    const named = [...src.matchAll(/import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*['"]fflate(?:\/[\w-]+)?['"]/g)].map((m) => [m[1], /\s+as\s+/] as const)
      .concat([...src.matchAll(/\{([^}]*)\}\s*=\s*(?:await\s+)?import\(\s*['"]fflate(?:\/[\w-]+)?['"]\s*\)/g)].map((m) => [m[1], /\s*:\s*/] as const));
    for (const [list, rename] of named) {
      for (const part of list.split(',')) {
        const [name, as] = part.trim().replace(/^type\s+/, '').split(rename);
        if (UNPACKERS.has(name)) local.set(as ?? name, name);
      }
    }
    for (const m of src.matchAll(/(?:import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]fflate(?:\/[\w-]+)?['"]|\b([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?import\(\s*['"]fflate(?:\/[\w-]+)?['"]\s*\))/g)) spaces.add(m[1] ?? m[2]);
    // (as the audit before this one: fflate's Sync unpackers called by name count in every file, even with no
    // import from fflate seen here, one passed on by a file of the app's own say)
    for (const n of UNPACKERS) if (n.endsWith('Sync') && !local.has(n)) local.set(n, n);
    let plain = 0;
    for (const m of src.matchAll(/\b(?:([A-Za-z_$][\w$]*)\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\(/g)) {
      // (ns.unzipSync( of fflate's module; x.inflate( of anything else is a method of the file's own)
      // (and, as the audit before this one, a Sync unpacker's name called on anything: (await import('fflate')).gunzipSync(x)
      // or a.fflate.unzipSync(x), whose left side is no name of this file's; outside review of #1304)
      const sync = m[2].endsWith('Sync') && UNPACKERS.has(m[2]);
      const name = m[1] ? ((spaces.has(m[1]) || sync) && UNPACKERS.has(m[2]) ? m[2] : undefined) : local.get(m[2]);
      // (not a method or a definition of the file's own with the same name: x.inflate(, function inflate()
      const before = src.slice(Math.max(0, m.index - 10), m.index);
      if (!name || /\bfunction\s+$/.test(before) || (!sync && /\.\s*$/.test(before))) continue;
      const { args, end } = callArgs(src, m.index + m[0].length);
      // (the keys of the call's own option object, its second argument: not those of an object inside a nested call)
      const keys = optionKeys(args[1] ?? '');
      if (name.endsWith('Sync') && keys.includes('out')) continue;
      const sized = sizedFirst[file];
      if (sized && keys.includes('filter')) continue;
      const allowed = sized ?? own[file];
      if (allowed && ++plain <= allowed.plain) continue;
      bad.push(`${file}: ${m[1] ? `${m[1]}.` : ''}${m[2]}(${src.slice(m.index + m[0].length, end).slice(0, 60)})`);
    }
    // (only a file that names one is parsed: main.ts, by far the biggest, imports only fflate's packers)
    if (src.includes('fflate') && [...UNPACKERS].some((n) => src.includes(n))) bad.push(...unpackersPassedOn(file, src, UNPACKERS));
  }
  return bad;
}

/**
 * fflate's unpackers used other than by calling them, whose calls the audit can't follow: given another
 * name, passed as a callback, put in an object, or exported again.
 */
function unpackersPassedOn(file: string, src: string, unpackers: Set<string>): string[] {
  const tree = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const isFflate = (n: ts.Node | undefined) => !!n && ts.isStringLiteral(n) && /^fflate(\/[\w-]+)?$/.test(n.text);
  /** Whether an expression is fflate's module loaded by import(), awaited or not. */
  const loaded = (n: ts.Expression | undefined): boolean => !!n && (ts.isAwaitExpression(n) || ts.isParenthesizedExpression(n) ? loaded(n.expression)
    : ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && isFflate(n.arguments[0]));
  const local = new Set<string>(), spaces = new Set<string>(), bad: string[] = [];
  const say = (n: ts.Node) => bad.push(`${file}: ${n.getText().slice(0, 60)} passed on`);
  const walk = (n: ts.Node, visit: (n: ts.Node) => void): void => { visit(n); n.forEachChild((c) => walk(c, visit)); };
  const taken = (list: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier | ts.BindingElement>) =>
    list.filter((x) => unpackers.has((x.propertyName ?? x.name).getText()));
  walk(tree, (n) => {
    if (ts.isImportDeclaration(n) && isFflate(n.moduleSpecifier)) {
      const b = n.importClause?.namedBindings;
      if (b && ts.isNamespaceImport(b)) spaces.add(b.name.text);
      else if (b) for (const x of taken(b.elements)) local.add(x.name.getText());
    } else if (ts.isVariableDeclaration(n) && loaded(n.initializer)) {
      if (ts.isIdentifier(n.name)) spaces.add(n.name.text);
      else if (ts.isObjectBindingPattern(n.name)) for (const x of taken(n.name.elements)) local.add(x.name.getText());
    }
  });
  walk(tree, (n) => {
    if (ts.isExportDeclaration(n) && isFflate(n.moduleSpecifier) && n.exportClause && ts.isNamedExports(n.exportClause)) taken(n.exportClause.elements).forEach(say);
    // (const { unzipSync: open } = fflate)
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.initializer) && spaces.has(n.initializer.text) && ts.isObjectBindingPattern(n.name)) taken(n.name.elements).forEach(say);
    if (!ts.isIdentifier(n)) return;
    const up = n.parent;
    let use: ts.Node = n;
    if (ts.isPropertyAccessExpression(up) && up.name === n) {
      if (!unpackers.has(n.text) || !ts.isIdentifier(up.expression) || !spaces.has(up.expression.text)) return;
      use = up;
    } else if (!local.has(n.text)) return;
    const by = use.parent;
    // (its import, its type, and a name of something else: a property, or a declaration of the file's own)
    if (ts.isImportSpecifier(by) || ts.isBindingElement(by) || ts.isTypeQueryNode(by)) return;
    if ((ts.isPropertyAssignment(by) || ts.isMethodDeclaration(by) || ts.isPropertySignature(by) || ts.isParameter(by) || ts.isVariableDeclaration(by)) && by.name === use) return;
    if (!(ts.isCallExpression(by) && by.expression === use)) say(use);
  });
  return bad;
}

/** A call's arguments from just after its opening bracket, split at its own commas (brackets inside are kept whole). */
function callArgs(src: string, from: number): { args: string[]; end: number } {
  const args: string[] = [];
  let depth = 0, cur = '';
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) { args.push(cur); return { args, end: i }; }
      depth--;
    } else if (ch === ',' && depth === 0) { args.push(cur); cur = ''; continue; }
    cur += ch;
  }
  return { args, end: src.length };
}

/** The keys written at the top level of an object literal ("{ out: x, filter: f }" → out, filter). */
function optionKeys(arg: string): string[] {
  const t = arg.trim();
  if (!t.startsWith('{')) return [];
  let depth = 0, top = '';
  for (const ch of t) {
    if (ch === '(' || ch === '[' || ch === '{') { depth++; if (depth === 1) continue; }
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (depth === 1) top += ch;
  }
  return [...top.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]);
}

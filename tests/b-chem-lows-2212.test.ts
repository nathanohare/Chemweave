// Reading NMR lists, ORCA and Gaussian outputs, substructure searches and small drawing helpers (issues #1500 and
// #1503 of the maintainers' list). Every output and text here is written by hand.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { crossedBonds } from '../src/chem/fragments';
import { libraryMatches, structureLibrary, substructureMatches } from '../src/chem/props';
import { orcaTheory, readQmOutput } from '../src/chem/qm-output';
import { measuredLines, parsePeakLists } from '../src/chem/nmr/check';
import { multParts, peakCount, peakMultiplicity } from '../src/chem/nmr/peak-details';
import { predictCouplings, type JGraph } from '../src/chem/nmr/coupling';
import { peaks } from '../src/si/nmr';
import { reagentPieces } from '../src/chem/stoichiometry';
import { parsePeptide } from '../src/chem/biopolymer';
import { sproutGroup } from '../src/chem/sprouts';
import { freeRing, placeRing } from '../src/chem/chemgeom';
import { templateFromAtoms } from '../src/chem/templates';
import { formulaParts } from '../src/richtext';
import { rNumberDigits } from '../src/chem/r-numbers';
import { labelGraph } from '../src/chem/labels';
import { respond } from '../src/worker/chem-respond';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const shifts = (text: string) => parsePeakLists(text).map((l) => l.peaks.map((p) => p.value));
const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';

describe('a mass fragmentation line', () => {
  const joined = (display: 'hydrogen' | 'ionic' | 'dative' | 'solid') => {
    const doc = new Doc();
    doc.edit('t', () => { doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14, 0).id, 1, display); });
    return crossedBonds(doc, { x: 7, y: -10 }, { x: 7, y: 10 }).length;
  };
  it('breaks no hydrogen or ionic bond', () => {
    expect(joined('hydrogen')).toBe(0);
    expect(joined('ionic')).toBe(0);
    expect(joined('dative')).toBe(0);
    expect(joined('solid')).toBe(1);
  });
});

describe('a substructure search', () => {
  // 1-fluoroethanol with its hydrogen drawn on a wedge
  const wedged = ['', '  x', '', '  5  4  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0', '    0.8000    0.5000    0.0000 C   0  0', '   -0.8000    0.5000    0.0000 O   0  0',
    '    0.0000   -1.0000    0.0000 F   0  0', '    0.5000   -0.8000    0.0000 H   0  0',
    '  1  2  1  0', '  1  3  1  0', '  1  4  1  0', '  1  5  1  1', 'M  END', ''].join('\n');
  it('finds a query with a wedged hydrogen in structures without it drawn', () => {
    expect(substructureMatches(RDKit, wedged, ['CC(O)F', 'C[C@H](O)F', 'CCF']).results).toEqual([true, true, false]);
    expect(libraryMatches(RDKit, structureLibrary(RDKit, ['CC(O)F', 'CCF', 'C[C@H](O)F']), wedged).results).toEqual([0, 2]);
    // (and the hydrogen that shows a C=N's geometry)
    expect(substructureMatches(RDKit, '[H]/N=C(/C)CC', ['CCC(C)=N', 'CCC(C)=O']).results).toEqual([true, false]);
  });
  it('still asks for deuterium and for H2', () => {
    expect(substructureMatches(RDKit, '[2H]C', ['[2H]C', 'CC']).results).toEqual([true, false]);
    expect(substructureMatches(RDKit, '[H][H]', ['[H][H]', 'CC']).results).toEqual([true, false]);
  });
  it('reports between the structures of a long list', () => {
    let beats = 0;
    const beat = () => { beats++; };
    respond(RDKit, { type: 'substructure', id: 1, query: 'CO', mols: ['CCO', 'CC', 'CO'] }, beat);
    expect(beats).toBe(3);
    respond(RDKit, { type: 'substructureIn', id: 2, name: 'beat-test', query: 'CO', mols: ['CCO', 'CC'] }, beat);
    expect(beats).toBe(5);
  });
});

const banner = (n: number) => ['', '$$$$$$$$$$$$$$$$', `          JOB NUMBER  ${n}`, '$$$$$$$$$$$$$$$$', ''];
const WATER = ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
  '  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', ''];
/** The last line of its second hydrogen, and the same with that O-H bond longer by `by` Å. */
const WATER_H = WATER[5];
const stretched = (by: number): string => {
  const k = 1 + by / Math.hypot(0.757, 0.586);
  return `  H      0.000000   ${(-0.757 * k).toFixed(6)}   ${(0.117 - 0.586 * k).toFixed(6)}`;
};
/** An ORCA output of several jobs: each its keyword line, electronic energy and, for a frequency job, its enthalpy and free energy. */
const orca = (...jobs: { line: string; e: number; h?: number; g?: number }[]) => [
  '                                 * O   R   C   A *', '='.repeat(80), '                                       INPUT FILE', '='.repeat(80),
  ...jobs.flatMap((j, k) => [...(k ? ['$new_job'] : []), j.line, '* xyz 0 1', 'O 0 0 0', '*']).map((l, i) => `|  ${i + 1}> ${l}`),
  '|                                  ****END OF INPUT****',
  ...jobs.flatMap((j, k) => [...(k ? banner(k + 1) : []), ...WATER, `FINAL SINGLE POINT ENERGY       ${j.e.toFixed(9)}`,
    ...(j.h !== undefined ? [`Total Enthalpy                    ...    ${j.h.toFixed(6)} Eh`] : []),
    ...(j.g !== undefined ? [`Final Gibbs free energy         ...    ${j.g.toFixed(6)} Eh`] : [])]),
  '                             ****ORCA TERMINATED NORMALLY****',
].join('\n');

// The keywords and what a $new_job keeps: ORCA 6.0 manual, "General Structure of the Input File",
// https://www.faccts.de/docs/orca/6.0/manual/contents/structure.html
describe('ORCA level of theory', () => {
  it('is Hartree-Fock for RHF, UHF or ROHF with only a basis set', () => {
    for (const w of ['RHF', 'UHF', 'ROHF', 'HF']) expect(orcaTheory([`! ${w} def2-TZVP Opt Freq`]), w).toBe('HF/def2-TZVP');
    expect(readQmOutput(orca({ line: '! UHF cc-pVTZ', e: -76.05 }), 'a.out')!.theory).toBe('HF/cc-pVTZ');
  });
  it('is the functional or method named beside RHF, in a block or by the job before', () => {
    expect(orcaTheory(['! UHF B3LYP def2-SVP'])).toBe('B3LYP/def2-SVP');
    expect(orcaTheory(['! RHF MP2 cc-pVTZ'])).toBe('MP2/cc-pVTZ');
    expect(orcaTheory(['! UHF def2-SVP', '%method', '  Functional BP86', 'end'])).toBe('');
    expect(readQmOutput(orca({ line: '! B3LYP def2-SVP', e: -76.4 }, { line: '! RHF cc-pVTZ', e: -76.45 }), 'a.out')!.theory).toBe('B3LYP/cc-pVTZ');
  });
  it('is not a job word such as NEB-TS, COpt or UseSym', () => {
    for (const w of ['NEB', 'NEB-TS', 'NEB-CI', 'Fast-NEB-TS', 'ZOOM-NEB-TS', 'COpt', 'ZOpt', 'L-Opt', 'OptH', 'GOAT-REACT', 'UseSym', 'NumGrad', 'NMR', 'NoTRAH', 'AllPop', 'PrintMOs']) expect(orcaTheory([`! ${w} B3LYP def2-SVP`]), w).toBe('B3LYP/def2-SVP');
  });
});

describe('thermal values and a geometry that moved', () => {
  const freq = { line: '! B3LYP def2-SVP Freq', e: -76.4, h: -76.38, g: -76.39 };
  it('frequencies run before an optimization are not used with its energy, and said so', () => {
    const r = readQmOutput(orca(freq, { line: '! B3LYP def2-SVP Opt', e: -76.41 }), 'a.out')!;
    expect(r.scf).toBeCloseTo(-76.41, 9);
    expect([r.free, r.enthalpy]).toEqual([null, null]);
    expect(r.note).toMatch(/job 1 .*another geometry.*job 2 moved the atoms/);
    // (nor with a single point after it)
    expect(readQmOutput(orca(freq, { line: '! B3LYP def2-SVP Opt', e: -76.41 }, { line: '! B3LYP def2-TZVP', e: -76.5 }), 'a.out')!.free).toBeNull();
  });
  it('nor after any other kind of job that moves the atoms', () => {
    for (const w of ['L-Opt', 'OptH', 'CI-Opt', 'GOAT', 'MD', 'NEB-TS']) expect(readQmOutput(orca(freq, { line: `! B3LYP def2-SVP ${w}`, e: -76.41 }), 'a.out')!.free, w).toBeNull();
  });
  it('nor with an energy at coordinates that plainly differ, and close ones are said to be approximate', () => {
    // (the water of the second job with one O-H made longer by 0.3 or 0.05 Å)
    const text = orca(freq, { line: '! B3LYP def2-TZVP SP', e: -76.395 });
    const at = text.lastIndexOf(WATER_H);
    const longer = (by: number) => text.slice(0, at) + stretched(by) + text.slice(at + WATER_H.length);
    const far = readQmOutput(longer(0.3), 'a.out')!, close = readQmOutput(longer(0.05), 'a.out')!, same = readQmOutput(text, 'a.out')!;
    expect([far.free, far.enthalpy]).toEqual([null, null]);
    expect(far.note).toMatch(/job 1 .*another geometry.*coordinates differ/);
    expect(close.free).toBeCloseTo(-76.385, 9);
    expect(close.note).toMatch(/differ by up to 0\.0\d Å.*approximate/);
    expect(same.free).toBeCloseTo(-76.385, 9);
    expect(same.note ?? '').not.toMatch(/approximate|geometry/);
  });
  it('frequencies after the optimization, or of the same job, are', () => {
    expect(readQmOutput(orca({ line: '! B3LYP def2-SVP Opt', e: -76.4 }, freq, { line: '! B3LYP def2-TZVP SP', e: -76.5 }), 'a.out')!.free).toBeCloseTo(-76.49, 9);
    expect(readQmOutput(orca({ ...freq, line: '! B3LYP def2-SVP Opt Freq' }, { line: '! B3LYP def2-TZVP', e: -76.5 }), 'a.out')!.free).toBeCloseTo(-76.49, 9);
  });
});

describe('a shift glued to an italic delta', () => {
  it('is read, as with a plain one', () => {
    for (const d of ['𝛿', '𝛅', '𝜹', '𝝳', '𝞭', 'ẟ']) {
      expect(shifts(`1H NMR (400 MHz, CDCl3) ${d}7.26 (s, 1H), 2.10 (s, 3H)`), d).toEqual([[7.26, 2.1]]);
      expect(peaks(`1H NMR (400 MHz, CDCl3) ${d}7.26 (s, 1H), 2.10 (s, 3H)`).map((p) => p.shift), d).toEqual([7.26, 2.1]);
    }
  });
});

describe('shifts with decimal commas', () => {
  const both = (text: string, want: number[]) => {
    expect(shifts(text), text).toEqual([want]);
    expect(peaks(text).map((p) => (p.end === null ? p.shift : Number(((p.shift + p.end) / 2).toFixed(4)))), text).toEqual(want);
  };
  it('are read as decimals', () => {
    both(`${H}7,05 (d, J = 8,0 Hz, 2H), 2,10 (s, 3H)`, [7.05, 2.1]);
    both(`${H}7,26 (s, 1H)`, [7.26]);
    both(`${H}7,26-7,20 (m, 5H), 0,88 (t, J = 7,1 Hz, 3H)`, [7.23, 0.88]);
    both(`${C}170,5, 128,4, 21,0`, [170.5, 128.4, 21]);
    both(`${C}170,5`, [170.5]);
    both(`${H}12 (s, 1H), 7,26 (s, 1H)`, [12, 7.26]);
    both(`${H}7,26 (d, J = 8,0 Hz, 2H), 2.10 (s, 3H)`, [7.26, 2.1]);
    both('13C NMR (125,75 MHz, CDCl3) δ 170,5, 128,4', [170.5, 128.4]);
    expect(shifts('170,5, 128,4')).toEqual([[170.5, 128.4]]);
    expect(shifts('170,5, 128,4').length && parsePeakLists('170,5, 128,4')[0].nuc).toBe('13C');
  });
  it('also beside other data with points', () => {
    expect(shifts(`Rf = 0.35 (hexanes). ${H}7,26 (s, 1H), 2,10 (s, 3H)`)).toEqual([[7.26, 2.1]]);
    expect(peaks(`Rf = 0.35 (hexanes). ${H}7,26 (s, 1H), 2,10 (s, 3H)`).map((p) => p.shift)).toContain(7.26);
    expect(peaks(`${C}170,5, 128,4. HRMS (ESI) m/z 137.0961`).map((p) => p.shift).slice(0, 2)).toEqual([170.5, 128.4]);
    expect(shifts(`${H}7.26 (s, 1H), 2.10 (s, 3H). ${C}170,5, 128,4, 21,0`)).toEqual([[7.26, 2.1], [170.5, 128.4, 21]]);
    expect(shifts(`${C}170,5, 128,4. Yield: 45.2 mg`)[0].slice(0, 2)).toEqual([170.5, 128.4]);
  });
  it('but whole-number lists and lists with points stay as they are', () => {
    both(`${C}171,60,21`, [171, 60, 21]);
    both(`${C}171, 60, 21`, [171, 60, 21]);
    both(`${C}171.4,60.5,21.0`, [171.4, 60.5, 21]);
    both(`${C}171,128,127`, [171, 128, 127]);
    both(`${C}171,60,21 (CH3)`, [171, 60, 21]);
    both(`${C}30,29 (2C)`, [30, 29]);
    both(`${H}7.05 (d, J = 8,0 Hz, 2H), 2.10 (s, 3H)`, [7.05, 2.1]);
  });
  it('a long list is read in one pass', () => {
    const t0 = performance.now();
    parsePeakLists(C + '128,4, '.repeat(20000));
    parsePeakLists(C + '('.repeat(20000) + '128,4');
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('a measured multiplet', () => {
  it('is drawn with its J values in the order written', () => {
    const width = (text: string) => { const hz = measuredLines(parsePeakLists(text)[0], 400).hz; return hz[hz.length - 1] - hz[0]; };
    // a doublet of 3.1 and a triplet of 6.2 (two splittings): 3.1 + 2 × 6.2 = 15.5 Hz from first to last line
    expect(width(`${H}3.05 (dt, J = 3.1, 6.2 Hz, 1H)`)).toBeCloseTo(15.5, 6);
    expect(width(`${H}3.05 (dt, J = 3.1 Hz, 6.2 Hz, 1H)`)).toBeCloseTo(15.5, 6);
    expect(width(`${H}3.05 (dt, J = 6.2, 3.1 Hz, 1H)`)).toBeCloseTo(12.4, 6);
    expect(parsePeakLists(`${H}3.05 (dt, J = 3.1, 6.2 Hz, 1H)`)[0].peaks[0].j).toEqual([6.2, 3.1]);
  });
  it('h is a sextet, alone or with a doublet', () => {
    expect(['h, J = 7.4 Hz, 2H', '2H, h, J = 7.4 Hz', 'dh, J = 13.1, 6.6 Hz, 1H', 'br h, 2H', 'app h, 1H', 'app p, 1H', 'ap t'].map(peakMultiplicity)).toEqual(['sext', 'sext', 'dsext', 'br sext', 'app sext', 'app p', 'app t']);
    expect(multParts('dh')).toEqual(['d', 'sext']);
    // (not a phenyl written small, nor a label)
    expect(['5H, ph', '1H, H-3', '2 h'].map(peakMultiplicity)).toEqual(['', '', '']);
  });
});

describe('a carbon count written with the carbon\'s hydrogens', () => {
  it('is read', () => {
    expect(['2 × CH', '2 × CH3', '2 x CH2', '3 × Cq', '2 × C', '2CH3', 'd, J = 21.0 Hz, 2CH', '2 × OCH3', '2 × Ar-C', '2 × CF3'].map((x) => peakCount(x, 'C'))).toEqual([2, 2, 2, 3, 2, 2, 2, 2, 2, 2]);
    expect(['C-2 CH', 'CH3', 'C2', '2 × CHO', '13CH3', '3 CH2', 'C-3, 5 CH'].map((x) => peakCount(x, 'C'))).toEqual([null, null, null, null, null, null, null]);
  });
});

describe('the H4–H5 coupling of an azole', () => {
  // C2(H) N3 C4(H) C5(H) X1, with the C4–C5 bond drawn either way
  const j = (x: string, flip: boolean) => {
    const c = { el: 'C', arom: true, h: 1 }, het = (el: string) => ({ el, arom: true, h: 0 });
    const g: JGraph = { atoms: [c, het('N'), c, c, het(x)],
      bonds: [{ u: 0, v: 1, o: 2 }, { u: 1, v: 2, o: 1 }, flip ? { u: 3, v: 2, o: 2 } : { u: 2, v: 3, o: 2 }, { u: 3, v: 4, o: 1 }, { u: 4, v: 0, o: 1 }] };
    return predictCouplings(g).find((k) => k.kind === 'ortho5' && k.a === 2 && k.b === 3)!.j;
  };
  it('is the same whichever way the bond is drawn', () => {
    // thiazole: 2-phenylthiazole, δ 7.87 (d, J = 3.2 Hz), 7.33 (d, J = 3.3 Hz), J. Org. Chem. 2022, doi 10.1021/acs.joc.2c00504
    for (const flip of [false, true]) expect(Math.abs(j('S', flip) - 3.25)).toBeLessThan(0.1);
    expect(j('O', true)).toBe(j('O', false));
  });
});

describe('equivalents written in full', () => {
  it('are read from the brackets after a reagent', () => {
    expect(reagentPieces('NaBH4 (1.1 equivalents), H2O (1 equivalent), NaH (2 equiv.)')).toEqual([{ name: 'NaBH4', equiv: 1.1 }, { name: 'H2O', equiv: 1 }, { name: 'NaH', equiv: 2 }]);
    expect(reagentPieces('K2CO3 (1,5 equivalents), NaH (2,0 equiv), LDA (0.5 M, 1.2 equiv), MeI (1,500 equiv)')).toEqual([{ name: 'K2CO3', equiv: 1.5 }, { name: 'NaH', equiv: 2 }, { name: 'LDA', equiv: 1.2, conc: 0.5 }, { name: 'MeI (1,500 equiv)' }]);
  });
  it('keep the comma with no space after it between two amounts', () => {
    expect(reagentPieces('NaOH (2 M,1.5 equiv), HCl (2.0 equiv,1 M), K2CO3 (10 mol%,2 M)')).toEqual([{ name: 'NaOH', equiv: 1.5, conc: 2 }, { name: 'HCl', equiv: 2, conc: 1 }, { name: 'K2CO3', equiv: 0.1, conc: 2 }]);
  });
});

describe('a three-letter peptide sequence', () => {
  it('may have commas, semicolons, dashes and a full stop', () => {
    for (const t of ['Ala, Gly, Phe', 'Ala-Gly-Phe.', 'Ala; Gly; Phe', 'Ala—Gly‑Phe', 'Ala1-Gly2-Phe3', 'Ala-Gly-Phe*', 'Ala/Gly/Phe']) {
      const p = parsePeptide(t);
      expect([p.residues.map((r) => r.code).join(''), p.problems], t).toEqual(['AGF', []]);
    }
    expect(parsePeptide('H-Ala, D‑Phe-OH').residues).toEqual([{ code: 'A', d: false }, { code: 'F', d: true }]);
    expect(parsePeptide('Ala, G, Phe').problems).toHaveLength(1);
    expect(parsePeptide('A, G, F').residues.map((r) => r.code).join('')).toBe('AGF');
  });
});

describe('two methyls from the keyboard', () => {
  const grown = (aromatic: boolean) => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('t', () => { ring = placeRing(doc, freeRing({ x: 0, y: 0 }, 6, 14.4), aromatic ? { aromatic: true } : {}); });
    doc.edit('t', () => sproutGroup(doc, ring[0], 'dimethyl'));
    return { atoms: doc.atoms.size, degree: doc.degree(ring[0]) };
  };
  it('make an isopropyl group on an aromatic carbon, and go on a ring CH2 itself', () => {
    expect(grown(true)).toEqual({ atoms: 9, degree: 3 });
    expect(grown(false)).toEqual({ atoms: 8, degree: 4 });
  });
});

describe('two methyls on an alkene', () => {
  it('make an isopropyl group on a =CH–, and go on a =CH2 itself', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('t', () => { ids = [0, 1, 2].map((i) => doc.addAtom(i * 12, i % 2 ? 7 : 0).id); doc.addBond(ids[0], ids[1], 2); doc.addBond(ids[1], ids[2], 1); });
    doc.edit('t', () => sproutGroup(doc, ids[1], 'dimethyl'));
    expect(doc.degree(ids[1])).toBe(3);
    doc.edit('t', () => sproutGroup(doc, ids[0], 'dimethyl'));
    expect(doc.degree(ids[0])).toBe(3);
  });
});

describe('a template saved from part of a ring', () => {
  it('joins by a bond, and a whole ring is fused', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('t', () => { ring = placeRing(doc, freeRing({ x: 0, y: 0 }, 6, 14.4), {}); });
    const part = templateFromAtoms(doc, ring.slice(0, 3), 'Part', 'own-1')!, whole = templateFromAtoms(doc, ring, 'Ring', 'own-2')!;
    expect([part.fuse, part.join]).toEqual([undefined, 'bond']);
    expect([!!whole.fuse, whole.join]).toEqual([true, undefined]);
  });
});

describe('R groups counted in a formula on its own', () => {
  // (trialkylboranes BR3, trialkylaluminums AlR3, tetraalkylsilanes and -stannanes SiR4 and SnR4: three and four groups, Clayden, Organic Chemistry, 2nd ed.)
  const pos = (t: string) => formulaParts(t).filter((p) => p.pos !== 'base').map((p) => p.pos + p.text).join();
  it('go down in BR3, AlR3, SiR4 and SnR4', () => {
    for (const [t, n] of [['BR3', 3], ['AlR3', 3], ['SiR4', 4], ['SnR4', 4], ['HBR2', 2], ['MgR2', 2], ['TiR4', 4], ['PbR4', 4]] as const) expect(pos(t), t).toBe(`sub${n}`);
  });
  it('and stay a numbered R in OR2 and SR3, and on a label', () => {
    expect([pos('OR2'), pos('SR3'), pos('BR4'), pos('SiR5'), pos('X = N or CR4')]).toEqual(['sup2', 'sup3', 'sup4', 'sup5', 'sup4']);
    expect(rNumberDigits('BR3')).toEqual([2]);
    expect(labelGraph('BR3', 1)!.atoms.filter((a) => a.generic)).toHaveLength(1);
  });
});

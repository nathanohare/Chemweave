// Frequencies paired with an energy at another geometry, peptide sequences that mix three- and one-letter codes, and ranges
// with decimal commas (issue #1813 of the maintainers' list). Every output and text here is written by hand.

import { describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakLists } from '../src/chem/nmr/check';
import { decimalCommas } from '../src/chem/nmr/decimal-comma';
import { peaks } from '../src/si/nmr';
import { parsePeptide } from '../src/chem/biopolymer';

type Atom = [string, number, number, number];
interface Job { line: string; e: number; h?: number; g?: number; atoms?: Atom[]; block?: string[]; imaginary?: number }

// a bent water: the numbers only matter by their differences
const WATER: Atom[] = [['O', 0, 0, 0.117], ['H', 0, 0.757, -0.469], ['H', 0, -0.757, -0.469]];
/** The same water with its second O–H bond longer by `by` Å. */
const stretched = (by: number): Atom[] => {
  const k = 1 + by / Math.hypot(0.757, 0.586);
  return [WATER[0], WATER[1], ['H', 0, -0.757 * k, 0.117 - 0.586 * k]];
};
const coordinates = (atoms: Atom[]) => ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
  ...atoms.map(([el, ...p]) => `  ${el}  ${p.map((v) => v.toFixed(6).padStart(12)).join('')}`), ''];

/** An ORCA output of several jobs. */
const orca = (...jobs: Job[]) => [
  '                                 * O   R   C   A *', '='.repeat(80), '                                       INPUT FILE', '='.repeat(80),
  ...jobs.flatMap((j, k) => [...(k ? ['$new_job'] : []), j.line, ...(j.block ?? []), '* xyz 0 1', 'O 0 0 0', '*']).map((l, i) => `|  ${i + 1}> ${l}`),
  '|                                  ****END OF INPUT****',
  ...jobs.flatMap((j, k) => [...(k ? ['', '$$$$$$$$$$$$$$$$', `          JOB NUMBER  ${k + 1}`, '$$$$$$$$$$$$$$$$', ''] : []),
    ...coordinates(j.atoms ?? WATER), `FINAL SINGLE POINT ENERGY       ${j.e.toFixed(9)}`,
    ...(j.imaginary !== undefined ? ['VIBRATIONAL FREQUENCIES', ...Array.from({ length: j.imaginary }, (_, i) => `   ${i + 6}:      -500.00 cm**-1 ***imaginary mode***`), 'NORMAL MODES'] : []),
    ...(j.h !== undefined ? [`Total Enthalpy                    ...    ${j.h.toFixed(6)} Eh`] : []),
    ...(j.g !== undefined ? [`Final Gibbs free energy         ...    ${j.g.toFixed(6)} Eh`] : [])]),
  '                             ****ORCA TERMINATED NORMALLY****',
].join('\n');
const read = (...jobs: Job[]) => readQmOutput(orca(...jobs), 'a.out')!;

/** A Gaussian log of several jobs with their coordinates. */
const gaussian = (...jobs: { route: string; atoms: Atom[]; body: string[] }[]) => [' Entering Gaussian System, Link 0=g16', ...jobs.flatMap((j) => [
  ` ${'-'.repeat(70)}`, ` ${j.route}`, ` ${'-'.repeat(70)}`,
  '                         Standard orientation:', ` ${'-'.repeat(69)}`, ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z', ` ${'-'.repeat(69)}`,
  ...j.atoms.map(([el, ...p], i) => `${String(i + 1).padStart(7)}${String({ O: 8, H: 1 }[el]).padStart(11)}           0${p.map((v) => v.toFixed(6).padStart(12)).join('')}`),
  ` ${'-'.repeat(69)}`, ...j.body, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'])].join('\n');

describe('frequencies that come after the energy', () => {
  const freq: Job = { line: '! B3LYP def2-SVP Freq', e: -76.4, h: -76.38, g: -76.39 };
  // (an energy and its excited state, or a correlated level, is taken before the last job's only in a Gaussian log)
  const mp2 = { route: '#p mp2/cc-pvtz', atoms: WATER, body: [' SCF Done:  E(RHF) =  -76.0570000     A.U. after    9 cycles', ' E2 =    -0.2430000000D+00 EUMP2 =    -0.76300000000D+02'] };
  const optFreq = (atoms: Atom[]) => ({ route: '#p opt freq b3lyp/6-31g(d)', atoms, body: [' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after    1 cycles',
    ' Sum of electronic and thermal Enthalpies=           -76.380000', ' Sum of electronic and thermal Free Energies=        -76.390000'] });
  it('are not used with it at another geometry, and said so', () => {
    const r = readQmOutput(gaussian(mp2, optFreq(stretched(0.3))), 'a.log')!;
    expect(r.scf).toBeCloseTo(-76.3, 9);
    expect([r.free, r.enthalpy]).toEqual([null, null]);
    expect(r.note).toMatch(/job 2 are at another geometry than the energy of job 1 \(their coordinates differ\)/);
  });
  it('are used at the same one, and said to be approximate at one close to it', () => {
    const same = readQmOutput(gaussian(mp2, optFreq(WATER)), 'a.log')!, close = readQmOutput(gaussian(mp2, optFreq(stretched(0.05))), 'a.log')!;
    // G = E(MP2) + (G − E) of the frequency job
    expect(same.free).toBeCloseTo(-76.29, 9);
    expect(same.note).not.toMatch(/approximate|geometr/);
    expect(close.free).toBeCloseTo(-76.29, 9);
    expect(close.note).toMatch(/differ by up to 0\.0\d Å.*approximate/);
  });
  it('are compared too when the jobs list the atoms in another order', () => {
    const other = (a: Atom[]): Atom[] => [a[2], a[0], a[1]], sp = (atoms: Atom[]): Job => ({ line: '! B3LYP def2-TZVP SP', e: -76.395, atoms });
    expect(read(freq, sp(other(WATER))).free).toBeCloseTo(-76.385, 9);
    expect(read(freq, sp(other(WATER))).note).not.toMatch(/approximate|geometr/);
    const moved = read(freq, sp(other(stretched(0.3))));
    expect(moved.free).toBeNull();
    expect(moved.note).toMatch(/another geometry.*coordinates differ/);
    expect(read(freq, sp(other(stretched(0.05)))).note).toMatch(/differ by at least 0\.0\d Å/);
  });
  it('are the same geometry with two hydrogens swapped, whichever job is first', () => {
    const a = stretched(0.3), swapped: Atom[] = [a[0], a[2], a[1]];
    const after = readQmOutput(gaussian({ ...mp2, atoms: a }, optFreq(swapped)), 'a.log')!;
    const before = read({ ...freq, atoms: a }, { line: '! B3LYP def2-TZVP SP', e: -76.395, atoms: swapped });
    expect(after.free).toBeCloseTo(-76.29, 9);
    expect(before.free).toBeCloseTo(-76.385, 9);
    for (const r of [after, before]) expect(r.note).not.toMatch(/approximate|geometr/);
  });
  it('are used with two hydrogens swapped at a geometry close to it, and said to be approximate', () => {
    const near = stretched(0.05), r = read(freq, { line: '! B3LYP def2-TZVP SP', e: -76.395, atoms: [near[0], near[2], near[1]] });
    expect(r.free).toBeCloseTo(-76.385, 9);
    expect(r.note).toMatch(/0\.0\d Å.*approximate/);
  });
  it('are compared in a moment for 1,000 atoms in another order', () => {
    const many: Atom[] = Array.from({ length: 1000 }, (_, i) => ['C', (i % 10) * 1.5, (Math.floor(i / 10) % 10) * 1.51, Math.floor(i / 100) * 1.53 + (i % 7) * 0.01]);
    const from = performance.now(), r = read({ ...freq, atoms: many }, { line: '! B3LYP def2-TZVP SP', e: -76.395, atoms: [...many].reverse() });
    expect(r.free).toBeCloseTo(-76.385, 9);
    expect(performance.now() - from).toBeLessThan(10_000);
  });
  it('give no count of imaginary frequencies for the energy at another geometry', () => {
    const r = read({ ...freq, imaginary: 1 }, { line: '! B3LYP def2-TZVP SP', e: -76.395, atoms: stretched(0.3) });
    expect([r.free, r.imaginary]).toEqual([null, null]);
    expect(r.note).toMatch(/another geometry/);
    expect(r.note).not.toMatch(/no thermochemistry/);
    expect(read({ ...freq, imaginary: 1 }, { line: '! B3LYP def2-TZVP SP', e: -76.395 }).imaginary).toBe(1);
  });
});

// The %basis and %method blocks: ORCA 6.1 manual, "Basis Sets",
// https://www.faccts.de/docs/orca/6.1/manual/contents/essentialelements/basisset.html
describe('an ORCA method or basis set in a block', () => {
  it('names the basis set of %basis, never its fitting sets', () => {
    expect(read({ line: '! RHF', block: ['%basis', '  Basis "def2-TZVP"', '  AuxJ "def2/J"', 'end'], e: -76 }).theory).toBe('HF/def2-TZVP');
    expect(read({ line: '! B3LYP', block: ['%basis AuxJ "def2/J" end'], e: -76 }).theory).toBe('B3LYP');
    // (a block goes over the keyword line: "Input priority and processing order",
    // https://www.faccts.de/docs/orca/6.0/manual/contents/structure.html)
    expect(read({ line: '! B3LYP def2-SVP', block: ['%basis Basis = "def2-TZVP" end'], e: -76 }).theory).toBe('B3LYP/def2-TZVP');
    expect(read({ line: '! B3LYP def2-SVP', block: ['%method Functional BP86 end'], e: -76 }).theory).toBe('');
  });
  it('is read in every block, past the sets of one element', () => {
    expect(read({ line: '! B3LYP def2-SVP', block: ['%method Grid 5 end', '%method Functional BP86 end'], e: -76 }).theory).toBe('');
    const gto = ['  NewGTO O "def2-TZVPP" end', '  NewECP Pd "def2-SD" end'];
    expect(read({ line: '! B3LYP def2-SVP', block: ['%basis', ...gto, `  AuxJ "def2/J"  # ${'x'.repeat(500)}`, '  Basis "def2-QZVP"', 'end'], e: -76 }).theory).toBe('B3LYP/def2-QZVP');
    expect(read({ line: '! B3LYP def2-SVP', block: ['%basis', ...gto, 'end', '%coords', 'end'], e: -76 }).theory).toBe('B3LYP/def2-SVP');
  });
  it('is not named the functional beside a block that runs another method', () => {
    for (const block of ['%method Method HF end', '%casscf nel 2 norb 2 end']) expect(read({ line: '! B3LYP def2-SVP', block: [block], e: -76 }).theory, block).toBe('');
    expect(read({ line: '! NEVPT2 def2-SVP', block: ['%casscf nel 2 norb 2 end'], e: -76 }).theory).toMatch(/NEVPT2/i);
    expect(read({ line: '! HF def2-SVP', block: ['%method Method HF end'], e: -76 }).theory).toBe('HF/def2-SVP');
  });
  it('is not named the method of the job before it', () => {
    const block = ['%method', '  Method DFT', '  Functional BP86', 'end'], hf: Job = { line: '! RHF def2-SVP', e: -76 };
    expect(read(hf, { line: '! def2-TZVP SP', block, e: -76.4 }).theory).toBe('');
    // (nor are the jobs after it, until one names its own)
    expect(read(hf, { line: '! SP', block, e: -76.4 }, { line: '! RHF cc-pVTZ', e: -76.5 }).theory).toBe('');
    expect(read({ ...hf, block }, { line: '! RHF cc-pVTZ', e: -76.5 }).theory).toBe('');
    expect(read(hf, { line: '! SP', block, e: -76.4 }, { line: '! B3LYP', e: -76.5 }).theory).toBe('B3LYP/def2-SVP');
    // (a method's own block that changes only its settings keeps it)
    expect(read({ line: '! MP2 cc-pVDZ', e: -76 }, { line: '! cc-pVTZ', block: ['%mp2 MaxCore 2000 end'], e: -76.4 }).theory).toBe('MP2/cc-pVTZ');
    expect(read(hf, { line: '! cc-pVTZ', block: ['%mp2 MaxCore 2000 end'], e: -76.4 }).theory).toBe('HF/cc-pVTZ');
    const dft: Job = { line: '! B3LYP def2-SVP Freq', e: -76.4, g: -76.39 };
    expect(read({ ...dft, g: undefined }, { line: '! def2-TZVP', block: ['%rel', '  method DKH', 'end'], e: -76.5 }).theory).toBe('B3LYP/def2-TZVP');
    // (one level unknown: no "//" with an empty side)
    expect(read(dft, { line: '! def2-TZVP SP', block, e: -76.5 }).theory).toBe('');
    expect(read({ ...dft, block }, { line: '! PBE0 def2-TZVP SP', e: -76.5 }).theory).toBe('PBE0/def2-TZVP');
  });
});

describe('a sequence with three-letter codes and a word that is none', () => {
  const codes = (t: string) => parsePeptide(t).residues.map((r) => (r.d ? r.code.toLowerCase() : r.code)).join('');
  it('is never read letter by letter', () => {
    for (const [t, bad] of [['ALA, G, PHE', 'G'], ['ala, g, phe', 'g'], ['Ala, G', 'G'], ['ALA-G', 'G'], ['G-ALA', 'G'], ['L-ALA-G-D-PHE', 'G'], ['H-ALA-G-OH', 'G'], ['Boc-Ala-G-OMe', 'G'], ['Ala-Hyp', 'Hyp']]) {
      const p = parsePeptide(t);
      expect(p.problems, t).toEqual([`"${bad}" is not a three-letter amino acid code (Ala, Gly, Phe…).`]);
      expect(p.residues.every((r) => r.code === 'A' || r.code === 'F'), t).toBe(true);
    }
  });
  it('nor with several of them, end groups, or a long word', () => {
    for (const [t, n] of [['D-Phe-P-R', 2], ['ALA, G, K', 2], ['ALA G K', 2], ['A-G-PHE-K', 3], ['ALA-GF', 1], ['Ala G K F', 3], ['Ac-A-G-PHE-NH2', 2], ['H-G-ALA-K-OH', 2], ['GLY ALA G G G G', 4], ['ALA, G, PHENYLALANINE', 2], ['Ac-Ala-Gly-NHCH2Ph', 1], ['D-Ala-Gly2Phe', 1]] as const) {
      const p = parsePeptide(t);
      expect(p.problems.length, t).toBe(n);
      expect(p.problems.every((x) => x.includes('is not a three-letter')), t).toBe(true);
    }
  });
  it('and one-letter codes stay so', () => {
    for (const [t, want] of [['ACD EFG', 'ACDEFG'], ['GLYP', 'GLYP'], ['A G F', 'AGF'], ['ALA', 'ALA'], ['GLY KTF', 'GLYKTF'], ['A－G－F', 'AGF'], ['A，G，F', 'AGF'], ['ACD GLY K', 'ACDGLYK'], ['ACDEF---ALA---GHK', 'ACDEFALAGHK'], ['ACDEF ILE', 'ACDEFILE'], ['HSQGTFTSDY SKYLDSRRAQ', 'HSQGTFTSDYSKYLDSRRAQ']]) {
      expect([codes(t), parsePeptide(t).problems], t).toEqual([want, []]);
    }
  });
  it('keeps D- on a numbered residue and before a full-width hyphen', () => {
    for (const t of ['D-Ala1-Gly2-Phe3', 'D－Ala－Gly－Phe', 'D-ALA1-GLY2-PHE3']) expect([codes(t), parsePeptide(t).problems], t).toEqual(['aGF', []]);
    expect(codes('L-Ala1-D-Phe2')).toBe('Af');
  });
});

describe('decimal commas', () => {
  const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';
  const check = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
  const si = (t: string) => peaks(t).map((p) => (p.end === null ? p.shift : Number(((p.shift + p.end) / 2).toFixed(4))));
  it('at both ends of a range, in a list that also has points', () => {
    for (const t of [`${H}7,26–7,20 (m, 5H), 2.10 (s, 3H)`, `${H}7,26-7,20 (m, 5H), 2.10 (s, 3H)`, `${H}7,26 – 7,20 (m, 5H), 2.10 (s, 3H)`, `${H}7,26–7.20 (m, 5H), 2.10 (s, 3H)`]) {
      expect(check(t), t).toEqual([[7.23, 2.1]]);
      expect(si(t), t).toEqual([7.23, 2.1]);
    }
    expect(decimalCommas(`${H}7,26 ppm – 7,20 ppm (m, 5H), 2.10 (s, 3H)`)).toContain('7.26 ppm – 7.20 ppm');
    // (two shifts with a comma between are no range)
    expect(check(`${C}171,60,21`)).toEqual([[171, 60, 21]]);
  });
  it('at both ends of a signed range, or one written with to', () => {
    expect(decimalCommas(`${H}−0,05–−0,10 (m, 9H), 2.10 (s, 3H)`)).toContain('−0.05–−0.10');
    expect(decimalCommas(`${H}7,26 to 7,20 (m, 5H), 2.10 (s, 3H)`)).toContain('7.26 to 7.20');
  });
  it('after a heading that ends in a number and a colon', () => {
    for (const head of ['13C NMR of 3: ', '13C NMR, DMSO-d6: ', '13C NMR (101 MHz) CDCl3: ']) {
      expect(check(`${head}170,5, 128,4`), head).toEqual([[170.5, 128.4]]);
      expect(si(`${head}170,5, 128,4`), head).toEqual([170.5, 128.4]);
    }
    expect(check('1H NMR (400 MHz, CDCl3) of 3: 7,26 (s, 1H), 2,10 (s, 3H)')).toEqual([[7.26, 2.1]]);
    expect(decimalCommas(`${H}H-2: 7,26 (d, 1H), H-3: 7,10 (d, 1H)`)).toContain('H-2: 7.26 (d, 1H), H-3: 7.10');
    expect(decimalCommas(`${C}170,5: 1C, 128,4: 2C`)).toContain('170.5: 1C, 128.4: 2C');
  });
  it('before [α]D or Found:, after a raised or hyphenated heading, and beside a solvent ratio', () => {
    expect(si(`${C}170,5, 128,4. [α]D = +12.5 (c 1.0, CHCl3)`).slice(0, 2)).toEqual([170.5, 128.4]);
    for (const rot of ['[α]D 12.5 (c 1.0, CHCl3)', '[α]D²⁰ = +12.5', '[α]²⁵D −8.1']) expect(si(`${C}170,5, 128,4. ${rot}`).slice(0, 2), rot).toEqual([170.5, 128.4]);
    expect(decimalCommas(`${C}170,5, 128,4. HR found 164.0837`)).toContain('170.5, 128.4');
    expect(decimalCommas(`${C}170,5, 128,4. Found: 164.0837`)).toContain('170.5, 128.4');
    for (const head of ['¹³C NMR', '13C-NMR', '¹³C{¹H}-NMR']) expect(decimalCommas(`Rf = 0.35. ${head} (101 MHz, CDCl3) δ 58,3, 18,4`), head).toContain('58.3, 18.4');
    expect(decimalCommas('13C NMR (101 MHz) CDCl3/CD3OD 9:1, δ 58,3, 18,4')).toContain('9:1, δ 58.3, 18.4');
  });
  it('beside the labels of deuterium or ring D atoms, which are no rotations', () => {
    expect(check(`${C}170,55, D-2: 58,35, D-3: 21,05`)).toEqual([[170.55, 58.35, 21.05]]);
    expect(si(`${C}170,55, D-2: 58,35, D-3: 21,05`)).toEqual([170.55, 58.35, 21.05]);
    expect(check(`${C}170,55, 128,45, D-1 58,35`)).toEqual([[170.55, 128.45, 58.35]]);
    expect(decimalCommas(`${C}ring D: 170,55, 128,45`)).toContain('170.55, 128.45');
    // (a rotation with a decimal comma of its own still ends the list)
    for (const rot of ['[α]D −8,1 (c 1,0, CHCl3)', '[α]D: +12,5', '[α]D -8,1°']) expect(check(`${C}170,5, 128,4. ${rot}`)[0], rot).toEqual([170.5, 128.4]);
  });
  it('after a count of the signals found', () => {
    for (const head of ['5 signals found: ', 'Peaks found: ']) expect(check(`${C}${head}170.5, 128.4`), head).toEqual([[170.5, 128.4]]);
    expect(check(`${C}170.5, 128.4. Found: C, 60.12; H, 5.01`)).toEqual([[170.5, 128.4]]);
  });
  it('of a label\'s shift in brackets with its unit', () => {
    expect(decimalCommas(`${C}C1 (170,5 ppm), C2 (128,4 ppm)`)).toContain('C1 (170.5 ppm), C2 (128.4 ppm)');
  });
});

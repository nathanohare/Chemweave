// Batch 1371: NMR, properties and analysis low-severity fixes. One describe for each line of
// changes/b-nmr-lows-1371.md, in its order. Each has a test that fails on the code before the fix.
// New exports are imported at run time (`later`), so the file still loads there.
//
// Chemistry values come from outside sources: the Hammett constant of the trimethylammonio group
// (σp 0.82) is Table I of Hansch, Leo and Taft, "A survey of Hammett substituent constants and
// resonance and field parameters", Chem. Rev. 1991, 91, 165, and benzoic acid's pKa is 4.20 by
// the definition of σ (pKa = 4.20 − ρσ with ρ = 1), so 4-(trimethylammonio)benzoic acid is near 3.4.
// ORCA's ZINDO/S keyword is in the ORCA manual ("Semiempirical Methods"); Gaussian's Link1 jobs and
// the "Frequencies --" lines are as in the Gaussian 16 user's reference. Atomic numbers: IUPAC.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { estimatePka } from '../src/chem/pka';
import { methodFor } from '../src/chem/qm-input';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { findSolvent, headerSolvent } from '../src/si/nmr';
import { nmrRangeProblems } from '../src/ui/nmr-settings';
import type { Model3d } from '../src/chem/model3d-build';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

describe('Estimate pKa: a trimethylammonio group', () => {
  it('lowers the pKa of 4-(trimethylammonio)benzoic acid to about 3.4', () => {
    const acid = estimatePka(jsonOf('C[N+](C)(C)c1ccc(cc1)C(=O)O')).find((s) => s.kind === 'acid')!;
    expect(acid.pka).toBeGreaterThan(3.2);
    expect(acid.pka).toBeLessThan(3.6);
  });
  it('still gives benzoic acid 4.2', () => {
    const acid = estimatePka(jsonOf('c1ccccc1C(=O)O')).find((s) => s.kind === 'acid')!;
    expect(acid.pka).toBeCloseTo(4.2, 0);
  });
});

describe('Estimate pKa: N,N-dihydroxy is no nitro group', () => {
  it('gives no nitroalkane CH acidity to CN(O)O, and still does to nitromethane', () => {
    const groups = (smiles: string) => estimatePka(jsonOf(smiles)).map((s) => s.group);
    expect(groups('CN(O)O')).not.toContain('nitroalkane CH');
    expect(groups('C[N+](=O)[O-]')).toContain('nitroalkane CH');
  });
});

const geom = (atoms: [number, number, number, number][]) => [
  '                         Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  ...atoms.map(([z, x, y, zz], i) => `      ${i + 1}          ${z}           0        ${x.toFixed(6)}    ${y.toFixed(6)}    ${zz.toFixed(6)}`),
  ' ---------------------------------------------------------------------',
].join('\n');
const H2O: [number, number, number, number][] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]];
const gJob = (route: string, body: string[], first = false) => [
  ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
  ' ----------------------------------------------------------------------', ` ${route}`,
  ' ----------------------------------------------------------------------',
  geom(H2O), ...body, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');

describe('Energy Diagram: a frequency job with no thermochemistry keeps its imaginary frequency', () => {
  it('counts the imaginary frequency of a cut-off frequency job followed by a single point', () => {
    const text = [
      gJob('#p opt freq b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles',
        ' Harmonic frequencies (cm**-1), IR intensities (KM/Mole), Raman scattering', ' Frequencies --  -450.1234   120.0000   300.0000'], true),
      gJob('#p m062x/def2tzvp geom=check', [' SCF Done:  E(RM062X) =  -76.4300000     A.U. after    9 cycles']),
    ].join('\n');
    const r = readQmOutput(text, 'ts.log')!;
    expect(r.scf).toBeCloseTo(-76.43, 6);
    expect(r.imaginary).toBe(1);
  });
});

describe('Export for QM: ORCA ZINDO/S', () => {
  it('keeps ZINDO/S and INDO/S as typed for ORCA', () => {
    expect(methodFor('orca', 'ZINDO/S')).toBe('ZINDO/S');
    expect(methodFor('orca', 'INDO/S')).toBe('INDO/S');
    // (a Gaussian-style method/basis is still swapped for ORCA's usual method)
    expect(methodFor('orca', 'B3LYP/6-31G(d)')).toBe('B3LYP D3BJ def2-SVP');
  });
});

describe('Export for QM: a charge and multiplicity no molecule can have', () => {
  const water = { atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], conformers: [] } as unknown as Model3d;
  it('names water with charge +1 and multiplicity 1, and accepts the possible ones', async () => {
    const at = '../src/chem/qm-input';
    const { chargeProblem } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/qm-input');
    expect(chargeProblem(water, 1, 1)).toMatch(/9 electrons/);
    expect(chargeProblem(water, 0, 2)).not.toBeNull();
    expect(chargeProblem(water, 0, 1)).toBeNull();
    expect(chargeProblem(water, 0, 3)).toBeNull();
    expect(chargeProblem(water, 1, 2)).toBeNull();
    // (more unpaired electrons than there are electrons)
    expect(chargeProblem(water, 0, 13)).not.toBeNull();
  });
});

describe('Check NMR Data: a list with no heading is not taken for 13C by its J values', () => {
  it('reads 7.26 (s, 1H), 6.10 (d, J = 47.5 Hz, 1H) as 1H', () => {
    expect(parsePeakLists('7.26 (s, 1H), 6.10 (d, J = 47.5 Hz, 1H), 2.10 (s, 3H)')[0].nuc).toBe('1H');
  });
  it('reads a list with a frequency outside brackets as 1H', () => {
    expect(parsePeakLists('400.1 MHz 7.26 (s, 1H), 2.10 (s, 3H)')[0].nuc).toBe('1H');
  });
  it('still reads a list of carbon shifts as 13C', () => {
    expect(parsePeakLists('170.5, 128.4, 77.2, 21.1')[0].nuc).toBe('13C');
  });
});

describe('Energy Diagram: more ORCA basis sets', () => {
  const log = (keywords: string) => [
    '                                 * O   R   C   A *',
    '================================================================================',
    '                                       INPUT FILE',
    '================================================================================',
    `|  1> ! ${keywords}`,
    '|  2> * xyz 0 1',
    '|  3> O 0 0 0',
    '|  4> *',
    '|                                  ****END OF INPUT****',
    '---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
    '  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', '',
    'FINAL SINGLE POINT ENERGY       -76.400000000',
    '                             ****ORCA TERMINATED NORMALLY****',
  ].join('\n');
  it.each(['LANL2DZ', 'pc-1', 'ANO-RCC', 'CEP-31G'])('names %s as the basis set', (basis) => {
    expect(readQmOutput(log(`B3LYP D3BJ ${basis}`), 'h2o.out')!.theory).toBe(`B3LYP-D3(BJ)/${basis}`);
  });
});

describe('Check NMR Data and SI Project: one table of solvents for every reader', () => {
  it('reads a solvent from a header with no known name part the same way in both readers', () => {
    const text = '1H NMR (400 MHz, chloroform-d, D2O exchange) δ 7.26 (s, 1H), 2.10 (s, 3H)';
    expect(parsePeakLists(text)[0].solvent).toBe('CDCl3');
    expect(reportSolvent(text)?.solvent).toBe('CDCl3');
    expect(headerSolvent(text)?.name).toBe('CDCl3');
  });
  it('finds [D]chloroform and [D6]-acetone in the SI Project', () => {
    expect(findSolvent('(400 MHz, [D]chloroform)')?.name).toBe('CDCl3');
    expect(findSolvent('(100 MHz, [D6]-acetone)')?.name).toBe('acetone-d6');
  });
  it('reads a header with a spelling only the table knows, not the first solvent formula that follows', () => {
    // ([D6]-DMSO is DMSO-d6, written before D2O)
    expect(parsePeakLists('1H NMR (400 MHz, [D6]-DMSO + D2O) δ 7.26 (s, 1H), 2.10 (s, 3H)')[0].solvent).toBe('DMSO-d6');
  });
});

describe('Check NMR Data and SI Project: uncommon solvent spellings', () => {
  it.each([['CHCl3', 'CDCl3'], ['MeOH', 'CD3OD'], ['DCM', 'CD2Cl2']])('reads %s as the plain name of %s', (written, solvent) => {
    const text = `1H NMR (400 MHz, ${written}) δ 7.26 (s, 1H), 2.10 (s, 3H)`;
    expect(parsePeakLists(text)[0].solvent).toBe(solvent);
    expect(headerSolvent(text)?.name).toBe(solvent);
    expect(headerSolvent(text)?.plain).toBe(true);
  });
});

describe('Check NMR Data: J labels with a figure dash or a slash', () => {
  const js = (j: string) => parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 7.26 (d, ${j}, 1H)`)[0].peaks[0].j;
  it('reads J with a figure dash (U+2012) between the nuclei', () => {
    expect(js('JC‒F = 245 Hz')).toEqual([245]);
    expect(js('J 1H‒F 7.5 Hz')).toEqual([7.5]);
  });
  it('reads J 19F/1H with a slash', () => {
    expect(js('J 19F/1H 7.5 Hz')).toEqual([7.5]);
  });
  it('still reads J = 7.5 Hz', () => {
    expect(js('J = 7.5 Hz')).toEqual([7.5]);
  });
});

describe('NMR Settings: a range typed as a hexadecimal, octal or binary number', () => {
  it('is not a number', () => {
    expect(nmrRangeProblems('0x10', '20')).toEqual(['number']);
    expect(nmrRangeProblems('0', '0b11')).toEqual(['number']);
    expect(nmrRangeProblems('0o7', '20')).toEqual(['number']);
  });
  it('keeps ordinary numbers', () => {
    expect(nmrRangeProblems('-0.5', '10')).toEqual([]);
    expect(nmrRangeProblems('1e1', '1e2')).toEqual([]);
  });
});

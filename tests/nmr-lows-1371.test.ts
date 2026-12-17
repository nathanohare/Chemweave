// @vitest-environment jsdom
//
// Batch 1371: NMR, properties and analysis low-severity fixes. One describe for each line of
// changes/b-nmr-lows-1371.md, in its order. Each has a test that fails on the code before the fix.
// New exports (chargeProblem, preferredSolvent) are imported at run time, so the file still loads there.
//
// Chemistry values come from outside sources, not from running the code:
// - Hammett constants: Table I of Hansch, Leo and Taft, "A survey of Hammett substituent constants and
//   resonance and field parameters", Chem. Rev. 1991, 91, 165: N(CH3)3+ (no. 300) σp 0.82. Benzoic acid's
//   pKa is 4.20 by the definition of σ (pKa = 4.20 − ρσ, ρ = 1), so a para trimethylammonio group
//   gives 4.20 − 0.82 = 3.38.
// - ORCA's semiempirical keywords are in the ORCA 6.1 manual ("Semiempirical Methods",
//   https://www.faccts.de/docs/orca/6.1/manual/): AM1, PM3, MNDO, ZINDO/1, ZINDO/2, ZINDO/S, ZNDDO/1 and
//   ZNDDO/2 (INDO/S is not one). Gaussian's keyword is ZINDO (https://gaussian.com/semiempirical/).
// - Water has 8 + 1 + 1 = 10 electrons (atomic numbers, IUPAC periodic table).
// - Gaussian 16's "Frequencies --" lines and --Link1-- jobs are as in the Gaussian 16 user's reference.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { estimatePka } from '../src/chem/pka';
import { methodFor } from '../src/chem/qm-input';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakCount } from '../src/chem/nmr/peak-details';
import { findSolvent, headerSolvent, couplings } from '../src/si/nmr';
import { nmrRange, nmrRangeProblems } from '../src/ui/nmr-settings';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import type { Model3d } from '../src/chem/model3d-build';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const acidPka = (smiles: string): number => estimatePka(jsonOf(smiles)).find((s) => s.kind === 'acid')!.pka;

describe('Estimate pKa: a trimethylammonio group on a ring', () => {
  it('puts 4-(trimethylammonio)benzoic acid near 3.4 (4.20 − 0.82)', () => {
    expect(acidPka('C[N+](C)(C)c1ccc(cc1)C(=O)O')).toBeCloseTo(3.4, 1);
  });
  it('still gives benzoic acid 4.2', () => {
    expect(acidPka('c1ccccc1C(=O)O')).toBeCloseTo(4.2, 1);
  });
});

describe('Estimate pKa: N,N-dihydroxy is no nitro group', () => {
  it('gives no nitroalkane CH acidity to CN(O)O, and still does to nitromethane', () => {
    const groups = (smiles: string) => estimatePka(jsonOf(smiles)).map((s) => s.group);
    expect(groups('CN(O)O')).not.toContain('nitroalkane CH');
    expect(groups('C[N+](=O)[O-]')).toContain('nitroalkane CH');
  });
  it('gives N(OH)2 on a ring no substituent constant (not dimethylamino\'s −0.83)', () => {
    expect(acidPka('OC(=O)c1ccc(cc1)N(O)O')).toBeCloseTo(4.2, 1);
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
const gJob = (route: string, body: string[], first = false, ended = true) => [
  ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
  ' ----------------------------------------------------------------------', ` ${route}`,
  ' ----------------------------------------------------------------------',
  geom(H2O), ...body, ...(ended ? [' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'] : [])].join('\n');
const FREQ = [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles',
  ' Harmonic frequencies (cm**-1), IR intensities (KM/Mole), Raman scattering', ' Frequencies --  -450.1234   120.0000   300.0000'];
const SP = [' SCF Done:  E(RM062X) =  -76.4300000     A.U. after    9 cycles'];

describe('Energy Diagram: a frequency job with no thermochemistry keeps its imaginary frequency', () => {
  it('counts the imaginary frequency of a cut-off frequency job followed by a single point, and says where it came from', () => {
    const text = [gJob('#p opt freq b3lyp/6-31g(d)', FREQ, true, false), gJob('#p m062x/def2tzvp geom=check', SP)].join('\n');
    const r = readQmOutput(text, 'ts.log')!;
    expect(r.scf).toBeCloseTo(-76.43, 6);
    expect(r.imaginary).toBe(1);
    expect(r.note).toMatch(/no thermochemistry/);
  });
  it('drops the count when an optimization follows the frequency job (it was at another geometry)', () => {
    const text = [gJob('#p freq b3lyp/6-31g(d)', FREQ, true, false), gJob('#p opt b3lyp/6-31g(d) geom=check', SP)].join('\n');
    expect(readQmOutput(text, 'ts.log')!.imaginary).toBeNull();
  });
});

describe('Export for QM: ORCA\'s ZINDO and ZNDDO methods', () => {
  it('keeps ZINDO/1, ZINDO/2, ZINDO/S, ZNDDO/1 and ZNDDO/2 as typed for ORCA', () => {
    for (const m of ['ZINDO/1', 'ZINDO/2', 'ZINDO/S', 'ZNDDO/1', 'ZNDDO/2']) expect(methodFor('orca', m)).toBe(m);
    // (a Gaussian-style method/basis is still swapped for ORCA's usual method, and INDO/S is no ORCA keyword)
    expect(methodFor('orca', 'B3LYP/6-31G(d)')).toBe('B3LYP D3BJ def2-SVP');
    expect(methodFor('orca', 'INDO/S')).toBe('B3LYP D3BJ def2-SVP');
  });
  it('writes ZINDO/S for Gaussian as ZINDO, and swaps ORCA\'s other slash methods for the usual one', () => {
    expect(methodFor('gaussian', 'ZINDO/S')).toBe('ZINDO');
    expect(methodFor('gaussian', 'ZNDDO/1')).toBe('B3LYP/6-31G(d) EmpiricalDispersion=GD3BJ');
  });
});

describe('Export for QM: a charge and multiplicity no molecule can have', () => {
  const water: Model3d = {
    atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
    bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
    conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 10 }],
  };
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
    // (a charge that leaves 0 or fewer electrons)
    expect(chargeProblem(water, 10, 1)).toMatch(/0 electrons/);
    expect(chargeProblem(water, 12, 1)).toMatch(/\u22122 electrons/);
  });

  describe('in the Gaussian/ORCA Input window', () => {
    beforeAll(() => {
      const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
      dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
      dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
      dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
      Element.prototype.scrollIntoView ??= function () {};
      Element.prototype.setPointerCapture ??= function () {};
      HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
        get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
        set: (t, k: string, v) => { t[k] = v; return true; },
      })) as never;
      HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
    });
    afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box, .v3d-menu')) d.remove(); vi.restoreAllMocks(); });
    const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
    const field = (name: string) => document.querySelector<HTMLInputElement>(`dialog.ask [data-field=${name}] input`)!;

    it('keeps the typed method and cores, writes no file, and says what to change', async () => {
      const flash = vi.fn();
      const v = new Viewer3d(flash);
      const saveFiles = vi.fn(async () => {});
      const prefs = { xtb: { exe: 'xtb', solvent: '', opt: true, count: 10 }, qm: {} as Record<string, unknown>, save: vi.fn() };
      v.tools = { search: vi.fn(), stop: vi.fn(), prefs, saveFiles } as unknown as ConformerTools;
      Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientWidth', { value: 300 });
      Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientHeight', { value: 200 });
      v.show(water, 'Water', () => {});
      void (v as unknown as { exportQm(): Promise<void> }).exportQm();
      await tick(5);
      field('method').value = 'PBE0 D3BJ def2-QZVP';
      field('cores').value = '4';
      field('charge').value = '1';
      field('mult').value = '1';
      document.querySelector<HTMLFormElement>('dialog.ask form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await tick(10);
      expect(saveFiles).not.toHaveBeenCalled();
      expect(prefs.save).toHaveBeenCalled();
      expect(prefs.qm.method).toBe('PBE0 D3BJ def2-QZVP');
      expect(prefs.qm.cores).toBe(4);
      expect(flash.mock.calls.some((c) => /9 electrons/.test(String(c[0])))).toBe(true);
    });
  });
});

describe('Check NMR Data: a list with no heading is not taken for 13C by its J values, frequencies or temperatures', () => {
  const nuc = (t: string) => parsePeakLists(t)[0].nuc;
  it('reads 7.26 (s, 1H), 6.10 (d, J = 47.5 Hz, 1H) as 1H', () => {
    expect(nuc('7.26 (s, 1H), 6.10 (d, J = 47.5 Hz, 1H), 2.10 (s, 3H)')).toBe('1H');
  });
  it('reads a J with no Hz, or with one bracket pair, as no shift', () => {
    expect(nuc('7.26 (s, 1H), 6.10 (d, J = 47.5, 1H), 2.10 (s, 3H)')).toBe('1H');
    expect(nuc('7.26 (s, 1H), 6.10 (dd, J(H,F) = 47.5, 8.0 Hz, 1H), 2.10 (s, 3H)')).toBe('1H');
  });
  it('reads a list with a frequency outside brackets as 1H', () => {
    expect(nuc('400.1 MHz 7.26 (s, 1H), 2.10 (s, 3H)')).toBe('1H');
    expect(nuc('400.13-MHz 7.26 (s, 1H), 2.10 (s, 3H)')).toBe('1H');
  });
  it('reads a temperature as no shift', () => {
    expect(nuc('7.26 (s, 1H), 2.10 (s, 3H) at 298.2 K')).toBe('1H');
    expect(nuc('7.26 (s, 1H), 2.10 (s, 3H) at 25.0 °C')).toBe('1H');
  });
  it('still reads a list of carbon shifts as 13C, also when a line broadening or a "J." follows', () => {
    expect(nuc('170.5, 128.4, 77.2, 21.1')).toBe('13C');
    expect(nuc('3J: 170.5, 128.4, 77.2, 21.1; lb 1.0 Hz')).toBe('13C');
    expect(nuc('J. Org. Chem. data: 170.5, 128.4, 77.2, 21.1, 0.5 Hz')).toBe('13C');
  });
  it('reads a long run of "J 1" quickly', () => {
    const t0 = Date.now();
    nuc('J 1 '.repeat(50000) + '7.26 (s, 1H)');
    expect(Date.now() - t0).toBeLessThan(3000);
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
  // no source needed: these are basis-set names from the ORCA 6.1 manual's basis-set chapter, not SMILES or values
  it.each(['LANL2DZ', 'pc-1', 'ANO-RCC', 'CEP-31G', 'ZORA-def2-TZVP', 'DKH-def2-SVP', 'ma-ZORA-def2-TZVP', 'EPR-II', 'IGLO-III',
    'jun-cc-pVTZ', 'jul-cc-pVTZ', 'd-aug-cc-pVDZ', 'pcJ-2', 'pcS-1', 'aug-pcseg-1', 'saug-ANO-RCC', 'LANL08', 'SVP', 'TZVP', 'SDD', 'CRENBL', 'D95'])(
    'names %s as the basis set', (basis) => {
      expect(readQmOutput(log(`B3LYP D3BJ ${basis}`), 'h2o.out')!.theory).toBe(`B3LYP-D3(BJ)/${basis}`);
    });
});

describe('Check NMR Data and SI Project: one table of solvents for every reader', () => {
  it('reads a solvent from a header with no known name part the same way in both readers', () => {
    const text = '1H NMR (400 MHz, chloroform-d, D2O exchange) δ 7.26 (s, 1H), 2.10 (s, 3H)';
    expect(parsePeakLists(text)[0].solvent).toBe('CDCl3');
    expect(headerSolvent(text)?.name).toBe('CDCl3');
  });
  it('finds [D]chloroform, [D]-chloroform and [D6]-acetone in the SI Project', () => {
    expect(findSolvent('(400 MHz, [D]chloroform)')?.name).toBe('CDCl3');
    expect(findSolvent('(400 MHz, [D]-chloroform)')?.name).toBe('CDCl3');
    expect(findSolvent('(100 MHz, [D6]-acetone)')?.name).toBe('acetone-d6');
  });
  it('reads a header with a spelling only the table knows, not the first solvent formula that follows', () => {
    expect(parsePeakLists('1H NMR (400 MHz, [D6]-DMSO + D2O) δ 7.26 (s, 1H), 2.10 (s, 3H)')[0].solvent).toBe('DMSO-d6');
  });
  it('takes the solvent after "in", and a deuterated spelling over a plain one, in both readers', async () => {
    const at = '../src/chem/nmr/solvents';
    const { preferredSolvent } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/nmr/solvents');
    const pick = (head: string) => ({ check: parsePeakLists(`1H NMR (${head}) δ 7.26 (s, 1H), 2.10 (s, 3H)`)[0].solvent, shared: preferredSolvent(head)?.name });
    expect(pick('400 MHz, 10% [D4]-methanol in CDCl3')).toEqual({ check: 'CDCl3', shared: 'CDCl3' });
    expect(pick('400 MHz, 5% DMSO in D2O')).toEqual({ check: 'D2O', shared: 'D2O' });
    expect(pick('400 MHz, DMSO/CDCl3')).toEqual({ check: 'CDCl3', shared: 'CDCl3' });
  });
});

describe('Check NMR Data and SI Project: MeOH and DCM in a spectrometer header', () => {
  it.each([['MeOH', 'CD3OD'], ['DCM', 'CD2Cl2']])('reads (400 MHz, %s) as the plain name of %s', (written, solvent) => {
    const text = `1H NMR (400 MHz, ${written}) δ 7.26 (s, 1H), 2.10 (s, 3H)`;
    expect(parsePeakLists(text)[0].solvent).toBe(solvent);
    expect(headerSolvent(text)?.name).toBe(solvent);
    expect(headerSolvent(text)?.plain).toBe(true);
  });
  it('does not read an eluent in the text as the NMR solvent', () => {
    for (const eluent of ['(DCM)', '(MeOH)', 'from (CHCl3)']) {
      const text = `Purified by column chromatography ${eluent}. 1H NMR δ 7.26 (s, 1H), 2.10 (s, 3H)`;
      expect(parsePeakLists(text)[0].solvent).toBeUndefined();
      expect(headerSolvent(text)).toBeNull();
    }
  });
  it('reads CHCl3 (the protiated formula) in a header as CDCl3, with a note (the maintainer\'s decision, 2026-12-16)', () => {
    expect(parsePeakLists('1H NMR (400 MHz, CHCl3) δ 7.26 (s, 1H), 2.10 (s, 3H)')[0]).toMatchObject({ solvent: 'CDCl3', solventNote: expect.stringMatching(/CDCl₃ was assumed/) });
  });
});

describe('Check NMR Data and SI Project: J labels with a figure dash or a slash', () => {
  const peak = (j: string) => parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 7.26 (d, ${j}, 2H)`)[0].peaks[0];
  it('reads J with a figure dash (U+2012) between the nuclei, and counts 2H', () => {
    expect(peak('JC‒F = 245 Hz').j).toEqual([245]);
    expect(peak('J 1H‒F 7.5 Hz')).toMatchObject({ j: [7.5], n: 2 });
  });
  it('reads J 19F/1H with a slash, and counts 2H', () => {
    expect(peak('J 19F/1H 7.5 Hz')).toMatchObject({ j: [7.5], n: 2 });
    expect(peakCount('d, J 19F/1H 7.5 Hz, 2H', 'H')).toBe(2);
  });
  it('still reads J = 7.5 Hz', () => {
    expect(peak('J = 7.5 Hz')).toMatchObject({ j: [7.5], n: 2 });
  });
  it('reads the same couplings in the SI Project when they are written with an equals sign', () => {
    expect(couplings('(d, J 19F/1H = 7.5 Hz, 2H)').map((c) => c.value)).toEqual([7.5]);
    expect(couplings('(d, J 1H‒F = 7.5 Hz, 2H)').map((c) => c.value)).toEqual([7.5]);
  });
});

describe('NMR Settings: a range typed or stored as a hexadecimal, octal or binary number', () => {
  afterEach(() => localStorage.clear());
  it('is not a number when typed', () => {
    expect(nmrRangeProblems('0x10', '20')).toEqual(['number']);
    expect(nmrRangeProblems('0', '0b11')).toEqual(['number']);
    expect(nmrRangeProblems('0o7', '20')).toEqual(['number']);
  });
  it('is not read from storage either: the default range stands', () => {
    localStorage.setItem('ci-nmr-1H-lo', '0x10');
    localStorage.setItem('ci-nmr-1H-hi', '0x20');
    expect(nmrRange('1H')).toEqual({ lo: -0.5, hi: 10 });
  });
  it('keeps ordinary numbers', () => {
    expect(nmrRangeProblems('-0.5', '10')).toEqual([]);
    expect(nmrRangeProblems('1e1', '1e2')).toEqual([]);
    localStorage.setItem('ci-nmr-1H-lo', '-1');
    localStorage.setItem('ci-nmr-1H-hi', '12');
    expect(nmrRange('1H')).toEqual({ lo: -1, hi: 12 });
  });
});

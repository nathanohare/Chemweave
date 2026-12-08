// NMR, properties and analysis fixes (coordination batch 806, part 1): vapor pressures in
// millipascals and with e+ exponents, peak lists with true minus signs, repeated δH heads, glued
// labels and "ppm" before brackets, the SI peak reader agreeing with Check NMR Data, Search Commands
// for anti-clockwise, cw and ccw, a bound on Joback's boiling point, carbonyls on aromatic rings,
// polymers in Lab Calculator and Gaussian double hybrids
// written with options.
//
// Sources for the values below:
// - Unit conversions: 1 Pa = 10⁻³ kPa and 1 mPa = 10⁻⁶ kPa (BIPM, The International System of Units,
//   9th ed., 2019, Table 7, SI prefixes).
// - Peak shifts are the shifts written in each test's own text, read back as written.
// - Joback's groups, including ">C=O (ring)", "=C< (ring)" and "=O (other)": K. G. Joback and R. C.
//   Reid, Chem. Eng. Commun. 1987, 57, 233-243, Table 1.
// - The 1000 K bound is the code's own guide value (analysis.ts TB_MAX); a C200 polyyne is the case
//   named in the issue, with 200 carbons it is far past any organic boiling point.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readPressureAt } from '../src/chem/bench';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peaks } from '../src/si/nmr';
import { searchCommands } from '../src/ui/command-search';
import * as analysis from '../src/chem/analysis';
import { withRepeats } from '../src/ui/analysis-panel';
import { readQmOutput } from '../src/chem/qm-output';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});
const jsonOf = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };

describe('vapor pressures from PubChem text', () => {
  it('reads millipascals in scientific notation as millipascals, not megapascals', () => {
    const r = readPressureAt(['1.5 x 10^-3 mPa at 25 °C'])!;
    expect(r.kPa).toBeCloseTo(1.5e-9, 15);
    expect(r.at).toBe(25);
  });

  it('reads an exponent written with a plus sign', () => {
    expect(readPressureAt(['1.2e+3 Pa at 20 °C'])!.kPa).toBeCloseTo(1.2, 9);
    expect(readPressureAt(['1.2 x 10^+3 Pa at 20 °C'])!.kPa).toBeCloseTo(1.2, 9);
  });
});

describe('Check NMR Data peak lists', () => {
  const shifts = (text: string) => parsePeakLists(text).map((l) => [l.nuc, l.peaks.map((p) => p.value)]);

  it('reads a true minus sign (U+2212) as negative', () => {
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), −0.05 (s, 9H).')).toEqual([['1H', [7.26, -0.05]]]);
  });

  it('keeps one list when δH is written again before each shift', () => {
    expect(shifts('δH 7.26 (s, 1H), δH 0.00 (s, 9H)')).toEqual([['1H', [7.26, 0]]]);
    expect(shifts('δC 170.5, δC 141.2')).toEqual([['13C', [170.5, 141.2]]]);
  });

  it('reads a compact δC glued to an atom label with its shift in brackets', () => {
    expect(shifts('δC1 (170.5), 141.2')).toEqual([['13C', [170.5, 141.2]]]);
  });

  it('reads a shift followed by ppm before its brackets', () => {
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7.26 ppm (s, 1H)')).toEqual([['1H', [7.26]]]);
  });
});

describe('the SI peak reader agrees with Check NMR Data', () => {
  const values = (text: string) => peaks(text).map((p) => p.shift);

  it('reads atom labels with their shifts in brackets as the shifts', () => {
    expect(values('13C NMR (101 MHz, CDCl3) δ C1 (170.5), C2 (77.16)')).toEqual([170.5, 77.16]);
  });

  it('reads a compact δH glued to the first shift', () => {
    expect(values('1H NMR δH7.26 (s, 1H)')).toEqual([7.26]);
  });

  it('does not read hyphenated labels as shifts', () => {
    expect(values('13C NMR (101 MHz, CDCl3) δ C-1 170.5, C-2 77.2')).toEqual([170.5, 77.2]);
  });
});

describe('Search Commands, the British and short ways of writing clockwise', () => {
  const items = [
    { id: 'cmd:rotate-cw', label: 'Rotate 90° Clockwise', place: 'Arrange menu' },
    { id: 'cmd:rotate-ccw', label: 'Rotate 90° Counterclockwise', place: 'Arrange menu' },
  ];
  const first = (q: string) => searchCommands(items, q)[0]?.label;

  it('finds Counterclockwise for anti-clockwise, anti clockwise and ccw, and Clockwise for cw', () => {
    expect(first('anti-clockwise')).toBe('Rotate 90° Counterclockwise');
    expect(first('anti clockwise')).toBe('Rotate 90° Counterclockwise');
    expect(first('rotate ccw')).toBe('Rotate 90° Counterclockwise');
    expect(first('rotate cw')).toBe('Rotate 90° Clockwise');
  });
});

describe("Joback's boiling point", () => {
  it('gives no boiling point to show past 1000 K (a C200 polyyne)', () => {
    const jb = analysis.joback(jsonOf('C' + '#CC'.repeat(99) + '#C'));
    expect(jb.tb).toBeGreaterThan(1000);
    expect(analysis.jobackTb(jb)).toBeNull();
    expect(jb.tc ?? null).toBeNull();
    const ethanol = analysis.joback(jsonOf('CCO'));
    expect(analysis.jobackTb(ethanol)).toBe(ethanol.tb);
  });

  it('counts the C=O of an aromatic ring as a ring carbonyl (2-pyridone)', () => {
    const jb = analysis.joback(jsonOf('O=c1cccc[nH]1'));
    expect(jb.groups['>C=O (ring)']).toBe(1);
    expect(jb.groups['=O (other)']).toBeUndefined();
  });
});

describe('Lab Calculator and polymers', () => {
  it('marks a polymer result, so its end-group mass is not taken as a molecular weight', () => {
    const unit = { counts: { C: 2, H: 4 }, exact: 28.0313, mw: 28.054 };
    const whole = { formula: 'C4H10', exact: 58.0783, mw: 58.123, charge: 0, smiles: 'CCCC', props: { counts: { C: 4, H: 10 } } } as never;
    expect((withRepeats(whole, [{ text: 'n', count: null, ...unit }]).r as { polymer?: boolean }).polymer).toBe(true);
    expect((withRepeats(whole, [{ text: '3', count: 3, ...unit }]).r as { polymer?: boolean }).polymer).toBeUndefined();
  });
});

describe('Gaussian double hybrids written with options', () => {
  const log = (route: string) => [
    ' Entering Gaussian System, Link 0=g16',
    ' ----------------------------------------------------------------------',
    ` ${route}`,
    ' ----------------------------------------------------------------------',
    ' Title Card Required',
    ' ----------------------------------------------------------------------',
    ' a test job',
    ' ----------------------------------------------------------------------',
    ' SCF Done:  E(UPBE2DHX) =  -114.500000000     A.U. after   12 cycles',
    ' E2(PBE2DHX) =  -0.1200000000D+00 E(PBE2DHX) =  -114.600000000D+00',
    ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
  ].join('\n');

  it('says the energy is missing for upbe2dhx(maxcyc=100), as for upbe2dhx', () => {
    expect(readQmOutput(log('#p upbe2dhx(maxcyc=100)/6-31g(d)'), 'a.log')!.missing).toBe('UPBE2DHX');
  });
});

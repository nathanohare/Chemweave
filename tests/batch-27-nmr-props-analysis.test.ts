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

describe('peak lists after the first review', () => {
  const check = (text: string) => parsePeakLists(text).map((l) => l.peaks.map((p) => p.value));
  const si = (text: string) => peaks(text).map((p) => p.shift);

  it('Check NMR Data: a repeated δC before a label with its shift in brackets reads the shift, not the label', () => {
    expect(check('δC1 (170.5), δC2 (141.2)')).toEqual([[170.5, 141.2]]);
  });

  it('SI reader: labels glued to δ, with primes or two letters, are not read as shifts', () => {
    expect(si('13C NMR δC-1 170.5, C-2 77.2')).toEqual([170.5, 77.2]);
    expect(si('1H NMR δH-2 7.26 (d, J = 8 Hz, 1H), 3.8 (s, 3H)')).toEqual([7.26, 3.8]);
    expect(si("13C NMR δC1' (128.4), 77.2")).toEqual([128.4, 77.2]);
    expect(si("13C NMR δC-1' (128.4), 77.2")).toEqual([128.4, 77.2]);
    expect(si('13C NMR δ 170.5, Cq-4 128.4')).toEqual([170.5, 128.4]);
  });

  it('SI reader: δH glued to each shift of the list reads every shift, as Check NMR Data does', () => {
    expect(si('1H NMR δH7.26 (s, 1H), δH7.30 (d, 1H)')).toEqual([7.26, 7.3]);
    expect(check('δH7.26 (s, 1H), δH7.30 (d, 1H)')).toEqual([[7.26, 7.3]]);
  });
});

describe('the same fixes on the other paths that read these values', () => {
  it('Knowledge Base compounds: a PubChem vapor pressure with a caret exponent is read whole', async () => {
    const kb = await import('../src/kb/compounds');
    // 1.5 × 10⁻³ mPa = 1.5 × 10⁻⁶ Pa; 1 Pa = 0.00750062 mmHg (760 mmHg = 101325 Pa, BIPM SI Brochure)
    expect(kb.vpMmHg('1.5 x 10^-3 mPa at 25 °C')).toBeCloseTo(1.5e-6 * 0.00750062, 15);
    expect(kb.vpMmHg('1.5 x 10^+3 Pa')).toBeCloseTo(1500 * 0.00750062, 6);
  });

  it('Knowledge Base search: a shift typed with a true minus sign is negative', async () => {
    const t = await import('../src/kb/tables');
    expect(t.searchedShift('−0.05')).toBe(-0.05);
  });
});

describe('peak lists after the second review', () => {
  const check = (text: string) => parsePeakLists(text).map((l) => [l.solvent ?? '', l.peaks.map((p) => p.value)]);
  const si = (text: string) => peaks(text);

  it('Check NMR Data: a second compound or solvent written with δH still starts a list of its own', () => {
    expect(check('Compound 1: δH 7.26 (s, 1H), 2.10 (s, 3H). Compound 2: δH 7.30 (d, 2H), 3.50 (s, 3H).').map((l) => l[1])).toEqual([[7.26, 2.1], [7.3, 3.5]]);
    expect(check('δH (400 MHz, CDCl3) 7.26 (s, 1H). δH (500 MHz, DMSO-d6) 7.40 (s, 1H)').map((l) => l[1])).toEqual([[7.26], [7.4]]);
  });

  it('Check NMR Data: a heading in brackets keeps its first shift when δH is written again', () => {
    expect(check('δH (400 MHz, CDCl3) 7.26 (s, 1H), δH 2.10 (s, 3H)').map((l) => l[1])).toEqual([[7.26, 2.1]]);
  });

  it('Check NMR Data: a glued whole-number first shift with brackets of counts is still read', () => {
    expect(check('13C NMR (101 MHz, CDCl3) δC170 (2C), 128.5, 77.2').map((l) => l[1])).toEqual([[170, 128.5, 77.2]]);
  });

  it('SI reader: labels in a peak\'s details, or numbers in the text after the list, stay as written', () => {
    expect(si('1H NMR δ 7.26 (d, J = 7.2 Hz, 2H, H-2 and H-6)')[0].details).toBe('d, J = 7.2 Hz, 2H, H-2 and H-6');
    expect(si('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H); HRMS calcd for C12 (144.0000) found').map((p) => p.shift)).toEqual([7.26]);
    expect(si('1H NMR δ 7.26 (s, 1H), referenced to D2 (4.79)').map((p) => p.shift)).toEqual([7.26]);
    expect(si('C13 NMR: 170.5, 77.2').map((p) => p.shift)).toEqual([170.5, 77.2]);
  });
});

describe('after the outside review', () => {
  const check = (text: string) => parsePeakLists(text).map((l) => [l.nuc, l.peaks.map((p) => p.value)]);
  const si = (text: string) => peaks(text).map((p) => p.shift);

  it('Check NMR Data: an elemental analysis written with a non-breaking space still ends the list', () => {
    expect(check('13C NMR (101 MHz, CDCl3) δ 170.5, 128.4. Elemental analysis: C, 54.53; H, 9.15')).toEqual([['13C', [170.5, 128.4]]]);
  });

  it('Check NMR Data: whole-number shifts with counts after a repeated δC are kept', () => {
    expect(check('13C NMR (101 MHz, CDCl3) δC170 (2C), δC128 (2C)')).toEqual([['13C', [170, 128]]]);
  });

  it('Check NMR Data: a glued δH or δC heading is a mark, so a later spaced heading does not hide it', () => {
    expect(check('δH7.26 (s, 1H), δH −0.05 (s, 9H)')).toEqual([['1H', [7.26, -0.05]]]);
  });

  it('Check NMR Data: a repeated heading after data that ended the list starts a list of its own', () => {
    expect(check('δH 7.26 (s, 1H), HRMS m/z 123.45. δH 2.10 (s, 3H)')).toEqual([['1H', [7.26]], ['1H', [2.1]]]);
  });

  it('Check NMR Data: a frequency written outside brackets is not a shift', () => {
    const [l] = parsePeakLists('13C NMR, 100.6 MHz, δ 170.5, 128.4');
    expect(l.peaks.map((p) => p.value)).toEqual([170.5, 128.4]);
    expect(l.sf).toBe(100.6);
  });

  it('SI reader: glued whole-number shifts with counts after a repeated δ are read', () => {
    expect(si('13C NMR δC170 (2C), δC128 (2C)')).toEqual([170, 128]);
    expect(si('1H NMR δH7.26 (s, 1H), δH0 (s, 9H)')).toEqual([7.26, 0]);
    expect(si('13C NMR δC1 (170.5), δC2 (141.2)')).toEqual([170.5, 141.2]);
  });

  it('SI reader: only C and H labels with a shift-like value are read as shifts', () => {
    expect(si('1H NMR δ 7.26 (s, 1H); HRMS (EI), C12 (144.0000)')).toEqual([7.26]);
    expect(si('1H NMR δ 7.26 (s, 1H); T1 (2.50) s')).toEqual([7.26]);
    expect(si('13C NMR δ 170.5, C2 (141.2), Cq-4 128.4')).toEqual([170.5, 141.2, 128.4]);
  });

  it('Knowledge Base search: an imported cell with a true minus sign matches a negative shift', async () => {
    const t = await import('../src/kb/tables');
    expect(t.cellShiftRanges('−0.05')).toEqual([[-0.05, -0.05]]);
    expect(t.cellShiftRanges('−0.10 – −0.02')).toEqual([[-0.1, -0.02]]);
  });

  it('Analysis panel: thermochemistry that does not need the boiling point stays past 1000 K', async () => {
    const { panelProps } = await import('../src/chem/props');
    const { analysisHtml } = await import('../src/ui/analysis-panel');
    // a C36 alkane: Joback's Tb = 198 + 2 × 23.58 (−CH3) + 34 × 22.88 (−CH2−) = 1023 K (Joback and Reid 1987, Table 1)
    const mol = RDKit.get_mol('C'.repeat(36));
    const p = panelProps(RDKit, mol);
    mol.delete();
    expect(p.joback.tb).toBeCloseTo(198 + 2 * 23.58 + 34 * 22.88, 1);
    expect(analysis.jobackTb(p.joback)).toBeNull();
    expect(p.vp).toBeNull();
    const html = analysisHtml({ formula: 'C36H74', exact: 506.579, mw: 507.0, charge: 0, smiles: 'C'.repeat(36), props: p }, 0, '[M+H]+', {});
    expect(html).toContain('Critical pressure');
    expect(html).toContain('ΔH<sub>f</sub>° (gas)');
  });
});

describe('Knowledge Base vapor pressure temperatures', () => {
  it('gives the temperature of the pressure shown, not of another one in scientific notation', async () => {
    const kb = await import('../src/kb/compounds');
    // 20 Pa = 0.150 mmHg (1 Pa = 0.00750062 mmHg, 760 mmHg = 101325 Pa, BIPM SI Brochure)
    const row = kb.constantsRow({ cid: 1, name: 'x', formula: 'C', mw: 16, smiles: 'C', vp: { text: '20 Pa at 25 °C; 1.2e-3 Pa at 80 °C', source: 'test' } } as never);
    expect(row.vp).toBe('0.15');
    expect(row.vpAt).toBe(25);
  });
});

describe('Check NMR Data glued carbon headings', () => {
  it('reads δC1 (14.1), δC2 (18.2) as carbon shifts, though every shift is under 20', () => {
    expect(parsePeakLists('δC1 (14.1), δC2 (18.2)').map((l) => [l.nuc, l.peaks.map((p) => p.value)])).toEqual([['13C', [14.1, 18.2]]]);
  });
});

describe('after the review of the outside-review fixes', () => {
  const check = (text: string) => parsePeakLists(text).map((l) => [l.nuc, l.peaks.map((p) => p.value)]);
  const si = (text: string) => peaks(text).map((p) => p.shift);

  it('Check NMR Data: a δC inside a peak\'s brackets, or a stop word there, does not cut the list', () => {
    expect(check('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H, δC128.4), 2.10 (s, 3H, δC21.0)')).toEqual([['1H', [7.26, 2.1]]]);
    expect(check('δC 170.5, δC 128.4 (C-F, 19F NMR coupled), δC 77.2')).toEqual([['13C', [170.5, 128.4, 77.2]]]);
  });

  it('Check NMR Data: other ways of spacing "Elemental analysis" end the list too', () => {
    for (const gap of [' ', ' ', '\n', '  ']) {
      expect(check(`13C NMR (101 MHz, CDCl3) δ 170.5, 128.4. Elemental${gap}analysis: C, 54.53; H, 9.15`)).toEqual([['13C', [170.5, 128.4]]]);
    }
  });

  it('Check NMR Data: only a whole frequency is taken out, and every one', () => {
    expect(check('13C NMR 128.45,100 MHz')).toEqual([['13C', [128.45]]]);
    expect(check('13C NMR, 100.6 MHz, δ 170.5, 128.4; 150.9 MHz δ 77.2')).toEqual([['13C', [170.5, 128.4, 77.2]]]);
  });

  it('Check NMR Data: a solvent written after δ is no heading', () => {
    expect(check('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 4.79 (s, δ H2O)')).toEqual([['1H', [7.26, 4.79]]]);
  });

  it('SI reader: labelled shifts with three decimals are read, and other labels are not shifts', () => {
    expect(si('1H NMR δ 7.26 (s, 1H), H2 (7.263), H3 (6.901)')).toEqual([7.26, 7.263, 6.901]);
    expect(si('13C NMR δ C-1 (170.123)')).toEqual([170.123]);
    expect(si('13C NMR δ 170.5, Ar-2 (128.4), Ph-4 130.1, N-1 55.5')).toEqual([170.5, 128.4, 130.1, 55.5]);
    expect(si('13C NMR δ 170.5, F-2 (141.2)')).toEqual([170.5]);
  });

  it('SI reader: a frequency written outside brackets is not a shift', () => {
    expect(si('13C NMR (CDCl3), 100.6 MHz: 170.5, 128.4')).toEqual([170.5, 128.4]);
    expect(si('1H NMR, 400 MHz, CDCl3, 7.26 (s, 1H)')).toEqual([7.26]);
  });

  it('Knowledge Base search: a true minus straight after a number is a range dash', async () => {
    const t = await import('../src/kb/tables');
    expect(t.cellShiftRanges('7.36−7.29')).toEqual([[7.29, 7.36]]);
    expect(t.cellShiftRanges('−0.05')).toEqual([[-0.05, -0.05]]);
  });

  it('Knowledge Base vapor pressures: the temperature comes from the clause that gave the pressure', async () => {
    const kb = await import('../src/kb/compounds');
    const row = (text: string) => kb.constantsRow({ cid: 1, name: 'x', formula: 'C', mw: 16, smiles: 'C', vp: { text, source: 'test' } } as never);
    expect(row('5 to 10 mmHg at 25 °C').vpAt).toBe(25);
    // (a unit that isn't read, nPa, is passed over with its temperature; hPa is read)
    expect(row('5 nPa at 20 °C; 5e-3 Pa at 25 °C').vpAt).toBe(25);
    expect(row('10 hPa at 20 °C; 5e-3 Pa at 25 °C').vpAt).toBe(20);
    // 1.2 × 10⁻³ Pa = 9.0 × 10⁻⁶ mmHg (1 Pa = 0.00750062 mmHg, BIPM SI Brochure, 9th ed., Table 8)
    expect(kb.vpMmHg('1.2e−3 Pa at 25 °C')).toBeCloseTo(1.2e-3 * 0.00750062, 12);
  });

  it('Analysis panel: a plain pressure written in another clause before a vapor pressure is not taken for it', () => {
    // 1.2 × 10⁻³ mm Hg = 1.6 × 10⁻⁴ kPa (1 mm Hg = 0.133322 kPa, BIPM SI Brochure, 9th ed., Table 8)
    expect(readPressureAt(['1 atm boiling; vapor pressure 1.2e-3 mm Hg at 25 °C'])!.kPa).toBeCloseTo(1.2e-3 * 0.133322, 8);
  });
});

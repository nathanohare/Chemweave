/**
 * SIGMA() in a sheet: a group's abbreviation and the same group written out are one group, with one set of constants.
 * Values: C. Hansch, A. Leo, R. W. Taft, Chem. Rev. 1991, 91, 165-195 (https://doi.org/10.1021/cr00002a004): σm and σp
 * from its Table I, σp⁻ from its Table V.
 */
import { describe, it, expect } from 'vitest';
import { hammettSigma, CHEM_FUNCTIONS } from '../src/sheet/fn-chem';
import { HAMMETT } from '../src/kb/hammett';
import { Workbook } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';

const sigma = (text: string) => { const wb = new Workbook(['Data']); wb.sheet.setInput(0, 0, text); wb.recalc(); return wb.sheet.value(0, 0); };

describe('SIGMA() of a group and of its abbreviation', () => {
  it('gives the survey\'s σp⁻ under either name', () => {
    // (Table V, σp⁻)
    for (const [short, long, v] of [
      ['NMe2', 'N(CH3)2', -0.12], ['NEt2', 'N(C2H5)2', -0.43], ['NHAc', 'NHCOCH3', -0.46], ['OEt', 'OC2H5', -0.28],
      ['OPh', 'OC6H5', -0.10], ['Et', 'C2H5', -0.19], ['iPr', 'i-C3H7', -0.16], ['t-Bu', 't-C4H9', -0.13],
      ['CONMe2', 'CON(CH3)2', 0.70], ['NH2', 'NH2', -0.15],
    ] as [string, string, number][]) for (const g of [short, long]) expect(sigma(`=SIGMA("${g}","para-")`), g).toBe(v);
  });

  it('gives the survey\'s σm and σp under either name', () => {
    // (Table I, σm and σp)
    for (const [short, long, m, p] of [
      ['NMe2', 'N(CH3)2', -0.16, -0.83], ['NEt2', 'N(C2H5)2', -0.23, -0.72], ['NHMe', 'NHCH3', -0.21, -0.70],
      ['NHAc', 'NHCOCH3', 0.21, 0.00], ['OMe', 'OCH3', 0.12, -0.27], ['OEt', 'OC2H5', 0.10, -0.24],
      ['iPr', 'i-C3H7', -0.04, -0.15], ['tBu', 't-C4H9', -0.10, -0.20], ['CO2Et', 'COOC2H5', 0.37, 0.45],
    ] as [string, string, number, number][]) for (const g of [short, long]) {
      expect(sigma(`=SIGMA("${g}","meta")`), g).toBe(m);
      expect(sigma(`=SIGMA("${g}")`), g).toBe(p);
    }
  });

  it('has the same three constants for every abbreviation and its group in the table', () => {
    for (const [short, long] of [
      ['Me', 'CH3'], ['Et', 'C2H5'], ['Ph', 'C6H5'], ['vinyl', 'CH=CH2'], ['ethynyl', 'C≡CH'], ['OMe', 'OCH3'], ['OEt', 'OC2H5'], ['OPh', 'OC6H5'],
      ['OAc', 'OCOCH3'], ['NHMe', 'NHCH3'], ['NMe2', 'N(CH3)2'], ['NEt2', 'N(C2H5)2'], ['NHAc', 'NHCOCH3'], ['NCO', 'N=C=O'], ['NCS', 'N=C=S'],
      ['NMe3+', 'N(CH3)3⁺'], ['NHSO2Me', 'NHSO2CH3'], ['Ac', 'COCH3'], ['CO2Me', 'COOCH3'], ['CO2Et', 'COOC2H5'], ['CO2H', 'COOH'], ['CONMe2', 'CON(CH3)2'],
      ['SO2Me', 'SO2CH3'], ['SOMe', 'SOCH3'], ['SMe', 'SCH3'], ['SO3H', 'SO3⁻'], ['TMS', 'Si(CH3)3'], ['PO(OEt)2', 'PO(OC2H5)2'],
    ]) {
      const h = HAMMETT.find((x) => x.group === long);
      expect(h, long).toBeDefined();
      for (const g of [short, long]) expect([hammettSigma(g, 'meta'), hammettSigma(g), hammettSigma(g, 'para-')], g).toEqual([h!.sm, h!.sp, h!.spMinus ?? null]);
    }
    expect([hammettSigma('H', 'm'), hammettSigma('H'), hammettSigma('H', 'p-')]).toEqual([0, 0, 0]);
  });

  it('knows a group by the other common ways of writing it', () => {
    for (const [as, long] of [
      ['CH(CH3)2', 'i-C3H7'], ['C(CH3)3', 't-C4H9'], ['SO3-', 'SO3⁻'], ['CO2-', 'COO⁻'], ['O−', 'O⁻'], ['NH3+', 'NH3⁺'], ['NHPh', 'NHC6H5'], ['CONHMe', 'CONHCH3'],
      ['OCH2CH3', 'OC2H5'], ['CO2C2H5', 'COOC2H5'], ['CO2CH3', 'COOCH3'], ['NMe₂', 'N(CH3)2'], ['SO2NMe2', 'SO2N(CH3)2'], ['CONR2', 'CON(CH3)2'], ['CH2NMe3+', 'CH2N(CH3)3⁺'],
      ['C(Me)3', 't-C4H9'], ['CH(Me)2', 'i-C3H7'], ['NME₂', 'N(CH3)2'], ['SO2NME₂', 'SO2N(CH3)2'], ['co₂me', 'COOCH3'], ['C#CMe', 'C≡CMe'], ['SC#CH', 'SC≡CH'], ['SOMe', 'SOCH3'], ['S-OMe', 'S-OMe'],
    ]) {
      const h = HAMMETT.find((x) => x.group === long);
      expect(h, long).toBeDefined();
      expect([hammettSigma(as, 'meta'), hammettSigma(as), hammettSigma(as, 'para-')], as).toEqual([h!.sm, h!.sp, h!.spMinus ?? null]);
    }
    // (every group of the table is found by its own name, never another's)
    for (const h of HAMMETT) expect(hammettSigma(h.group), h.group).toBe(HAMMETT.filter((x) => x.group === h.group).at(-1)!.sp);
  });

  it('gives no σp⁻ for a group none was measured for, and says its σp', () => {
    for (const g of ['NHMe', 'NHCH3']) {
      const v = sigma(`=SIGMA("${g}","para-")`) as CellError;
      expect(v).toBeInstanceOf(CellError);
      expect(v.code).toBe('#N/A');
      expect(v.detail).toContain('only σm −0.21 and σp −0.70');
    }
    // (N,N-dimethylcarboxamide has only σp⁻ in the survey)
    for (const g of ['CONMe2', 'CON(CH3)2']) for (const p of ['para', 'meta']) expect((sigma(`=SIGMA("${g}","${p}")`) as CellError).detail, g).toContain('only σp⁻ 0.70');
    // (a boronic ester isn't in the survey; the acid's constants are not its own)
    for (const p of ['para', 'meta', 'para-']) expect(hammettSigma('Bpin', p), p).toBeNull();
    expect(hammettSigma('constructor')).toBeNull();
    expect(CHEM_FUNCTIONS.SIGMA).toBeDefined();
  });
});

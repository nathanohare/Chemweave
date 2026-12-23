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

  it('gives no σp⁻ for a group none was measured for, and says its σp', () => {
    for (const g of ['NHMe', 'NHCH3']) {
      const v = sigma(`=SIGMA("${g}","para-")`) as CellError;
      expect(v).toBeInstanceOf(CellError);
      expect(v.code).toBe('#N/A');
      expect(v.detail).toContain('σp is −0.70');
    }
    // (a boronic ester isn't in the survey; the acid's constants are not its own)
    for (const p of ['para', 'meta', 'para-']) expect(hammettSigma('Bpin', p), p).toBeNull();
    expect(hammettSigma('constructor')).toBeNull();
    expect(CHEM_FUNCTIONS.SIGMA).toBeDefined();
  });
});

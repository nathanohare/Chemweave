// The lock's solvent beside mixtures and amounts, and shifts given with the temperature they were measured at
// (coordinators issues 2139 and 2123). Every report is made here. Outside facts used:
// - 0 °C is 273.15 K (BIPM, The International System of Units, 9th edition, 2019, section 2.3.1), so 25.6 °C is 298.75 K,
//   20.0 °C is 293.15 K and -20.0 °C is 253.15 K.
// - A lock's solvent is only what the spectrometer holds its field with: a sample in a protiated solvent may have it in a capillary
//   (T. D. W. Claridge, High-Resolution NMR Techniques in Organic Chemistry, 3rd edition, 2016, chapter 3).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { peaks, solventOf } from '../src/si/nmr';

/** The solvent both readers give for a header: Check NMR Data's and the SI Project's. */
const solvent = (header: string): string[] => { const t = `${header} δ 170.5, 60.2`; return [reportSolvent(t)?.solvent ?? '', solventOf(t)]; };
/** The shifts both readers give for a report. */
const shifts = (t: string): number[][] => [peaks(t).map((p) => p.shift), (parsePeakLists(t)[0]?.peaks ?? []).map((p) => p.value)];
const both = <T>(x: T): T[] => [x, x];

describe('a lock named beside a mixture or an amount', () => {
  it('is not the sample\'s solvent beside H2O and D2O', () => {
    for (const h of ['C6D6 lock, 90% H2O / 10% D2O', 'CDCl3 lock, H2O/D2O 9:1', 'H2O + D2O, CDCl3 lock']) expect(solvent(`13C NMR (101 MHz, ${h})`), h).toEqual(both('D2O'));
  });
  it('is not the sample\'s solvent beside an amount', () => {
    for (const h of ['C6D6 lock, 0.1 M CH2Cl2', 'CDCl3 lock, CH2Cl2 0.5 mL', 'CDCl3 lock, 0.5 mL CH2Cl2', 'C6D6 lock, CH2Cl2 0.1 M', 'C6D6 lock, 0.5 ml CH2Cl2', 'C6D6 lock, 10% v/v CH2Cl2', 'C6D6 lock, 500 uL CH2Cl2']) expect(solvent(`13C NMR (101 MHz, ${h})`), h).toEqual(both(''));
  });
  it('is still the only one named beside other words', () => {
    for (const h of ['CDCl3 lock, water suppression', 'CDCl3 lock, 0.1 M', 'CDCl3 lock, 5 mM TFA salt', 'CDCl3 lock, 5% TFA', 'CDCl3 lock, 5% v/v TFA', 'CDCl3 lock, 0.1 M water', 'CDCl3 lock, 0.05 mL TFA']) expect(solvent(`13C NMR (101 MHz, ${h})`), h).toEqual(both('CDCl3'));
  });
});

describe('a lock in a bracket with a second solvent after it', () => {
  it('gives the deuterated solvent of the sample with no frequency too', () => {
    for (const h of ['13C NMR (101 MHz, acetone (CDCl3 lock) / CD3OD)', '13C NMR (acetone (CDCl3 lock) / CD3OD)', '13C NMR acetone (CDCl3 lock) / CD3OD,', '13C NMR (acetone (CDCl3 lock) / CD3OD 9:1)', '13C NMR (acetone (CDCl3 lock) + 10% CD3OD)']) expect(solvent(h), h).toEqual(both('CD3OD'));
    // (D2O beside it, or a capillary's or a reference's solvent, is not the sample's)
    for (const h of ['+ D2O', '/ CDCl3 capillary', 'in a C6D6 capillary', '& TMS in CDCl3 as external reference']) expect(solvent(`13C NMR (acetone (CDCl3 lock) ${h})`), h).toEqual(both('acetone-d6'));
  });
});

describe('a lock in a bracket with a temperature', () => {
  it('is left out with the temperature in the bracket or in one after it', () => {
    for (const h of ['acetone (CDCl3, 25 °C, lock)', 'acetone (25 °C, CDCl3 lock)', 'acetone (CDCl3 lock) (298 K)', 'acetone (CDCl3, 25 C, lock)', 'acetone (CDCl3, rt, lock)']) expect(solvent(`13C NMR (101 MHz, ${h})`), h).toEqual(both('acetone-d6'));
    for (const h of ['(298 K)', 'at 25 °C (298 K)', 'at 298 K']) expect(solvent(`13C NMR (101 MHz, acetone (CDCl3 lock) ${h} / CD3OD)`), h).toEqual(both('CD3OD'));
    for (const h of ['CDCl3, 25 °C, lock', '25 °C, CDCl3, lock', 'CDCl3, 25 °C lock', 'CDCl3, coaxial lock', 'CDCl3, insert lock', 'CDCl3, lock, 25 °C']) expect(solvent(`13C NMR (101 MHz, CH2Cl2 (${h}))`), h).toEqual(both(''));
  });
});

describe('shifts with no commas, each with its temperature', () => {
  it('are all read where a temperature has decimals', () => {
    for (const t of ['25.0 °C', '25,0 °C', '+25.0 °C', '25.0 C', '25.125 °C']) expect(shifts(`13C NMR (101 MHz, CDCl3) δ 253 (-20 °C) 148 (${t})`), t).toEqual(both([253, 148]));
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 253 (-20 °C) 148 (25 °C)')).toEqual(both([253, 148]));
  });
});

describe('one shift alone with its temperature', () => {
  it('is kept with other numbers after it', () => {
    for (const after of ['. See compound 1.', ', 101 MHz', '; see compound 1', '. Yield 85%', ', 16 scans', ', mp 101–103 °C', ', see Table 2', '; see compounds 1 and 2', '. See compound 1.2.', '. Recorded in 2020.', '. Entries 1–3.']) expect(shifts(`13C NMR (δ 25.6 (299 K))${after}`), after).toEqual(both([25.6]));
  });
  it('is kept with seconds after it', () => {
    for (const got of shifts('13C NMR (δ 25.6 (299 K)), relaxation delay 2 s')) expect(got).toContain(25.6);
  });
  it('is still a temperature where the list follows', () => {
    for (const after of [': 171.4', ':171.4', '. 171.4.', ': 171.4 ppm', ': 171.4s', '. Major isomer: 171.4', ' rel. to TMS: 171.4']) expect(shifts(`13C NMR (δ 20.0 (293.15 K))${after}`), after).toEqual(both([171.4]));
    expect(peaks('195Pt NMR (δ 20.0 (293.15 K)): -4500').map((p) => p.shift)).toEqual([-4500]);
  });
});

describe('one negative shift alone with its temperature', () => {
  it('is kept, with either minus', () => {
    for (const n of ['-20.0', '−20.0']) expect(shifts(`13C NMR (δ ${n} (253 K))`), n).toEqual(both([-20]));
    expect(shifts('13C NMR (δ -20.0 (253 K)): 171.4, 60.5')).toEqual(both([171.4, 60.5]));
  });
});

describe('a compound or a table named after a list', () => {
  it('gives no shift', () => {
    for (const after of ['See compound 1.', 'See also compound 1.', 'See compounds 1 and 2.', 'See compound 1.2.', 'cf. Table 2.', 'Figure 2.', 'Entry 3.', 'Cmpd. 4.', 'Products 1 and 2.', 'Entries 1–3.', 'See compounds 1, 2, 3, 4, 5, 6 and 7.', 'See Table 1, Table 2 and Figure 3.', 'Refs. 12-14.']) expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, 60.2. ${after}`), after).toEqual(both([170.5, 60.2]));
    for (const after of ['Table 2', 'entries 1–3', 'ref. 12', 'compounds 1 and 2']) expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, 60.2, ${after}`), after).toEqual(both([170.5, 60.2]));
    // (shifts after the name are still read)
    for (const name of ['Product', 'Compound 1:', 'Compound 1,', 'See compound 1,']) expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, 60.2. ${name} 171.0, 59.8.`), name).toEqual(both([170.5, 60.2, 171, 59.8]));
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 170.5, 60.2. Isomer 2: 171.0, 59.8.')).toEqual(both([170.5, 60.2, 171, 59.8]));
  });
});

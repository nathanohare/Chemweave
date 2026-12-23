// NMR reports read as authors write them (coordinators issues 1630 and 1634): the reference's number
// after "lit.", a ratio with a slash, a temperature given twice, line breaks of other systems, atom
// labels before a colon, a journal's J, and a ratio spaced unevenly; and Import Table's repeated
// headings. The reports are made up to show the wording: no measured values.
import { describe, expect, it } from 'vitest';
import { couplings, frequency, headerWritten, peaks, solventOf } from '../src/si/nmr';
import { parsePeakLists } from '../src/chem/nmr/check';
import { parseUserTable } from '../src/kb/tables';
import { parseValues } from '../src/si/ms-parse';

/** What both readers make of a report: the SI Project's solvent, frequency and shifts, and Check NMR Data's solvent and shifts. */
const read = (t: string) => { const [c] = parsePeakLists(t); return { solvent: solventOf(t), mhz: frequency(t), shifts: peaks(t).map((p) => p.shift), check: [c?.solvent ?? null, c?.peaks.map((p) => p.value)] }; };

describe('a literature comparison before the header', () => {
  for (const lit of ['cf. lit.12', 'lit.[12]', 'cf. lit. [12,13]', 'literature 12', 'cf. lit.¹²', 'cf. lit. 12b', 'cf. ref. 12', 'reported']) {
    it(`"${lit} (300 MHz, acetone)" is not the report's own`, () => {
      expect(read(`1H NMR; ${lit} (300 MHz, acetone); (400 MHz, CDCl3) δ 7.26 (s, 1H)`)).toEqual({ solvent: 'CDCl3', mhz: 400, shifts: [7.26], check: ['CDCl3', [7.26]] });
    });
  }
  it('one that stands before the only header is the report\'s own', () => {
    for (const t of ['1H NMR of 3a made as in literature 23 (400 MHz, CDCl3) δ 7.26 (s, 1H)', '1H NMR lit. 4 (400 MHz, CDCl3) δ 7.26 (s, 1H)', 'Data match those reported (400 MHz, CDCl3): δ 7.26 (s, 1H). 13C NMR (101 MHz, DMSO-d6) δ 128.5',
      '1H NMR as reported (400 MHz, CDCl3) δ 7.26 (s, 1H, 500 MHz)']) {
      expect([solventOf(t), frequency(t), headerWritten(t)], t).toEqual(['CDCl3', 400, 'CDCl3']);
    }
    for (const t of ['1H NMR (500 MHz) as reported (CDCl3): δ 7.26 (s, 1H)', '1H NMR (recorded at 400 MHz); data as reported (400 MHz, CDCl3) δ 7.26 (s, 1H)', '1H NMR, shifts reported (ppm, CDCl3), 400 MHz: 7.26 (s, 1H)']) expect(read(t).check[0], t).toBe('CDCl3');
  });
  it('takes no longer for thousands of them', () => {
    const t = `${'Yields are reported (%) and shifts are reported (ppm). '.repeat(8000)}1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)`, t0 = performance.now();
    peaks(t);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
  it('"reported (400 MHz, CDCl3)" is the header where there is no other', () => {
    expect(read('1H NMR as reported (400 MHz, CDCl3) δ 7.26 (s, 1H)')).toMatchObject({ solvent: 'CDCl3', mhz: 400 });
  });
});

describe('numbers that are no shifts', () => {
  it('a temperature given in both units', () => {
    for (const t of ['25 (298 K)', '298 (25 °C)']) expect(read(`13C NMR (101 MHz, CDCl3) (δ ${t}): 171.4, 60.5`), t).toMatchObject({ shifts: [171.4, 60.5], check: ['CDCl3', [171.4, 60.5]] });
    // (a shift with the temperature it was measured at is one)
    expect(peaks('1H NMR (400 MHz, CDCl3) δ 8.12 (298 K), 8.05 (320 K)').map((p) => p.shift)).toEqual([8.12, 8.05]);
    for (const [t, want] of [['19F NMR (376 MHz, CDCl3) δ -63.0 (210 K)', [-63]], ['1H NMR (400 MHz, toluene-d8) δ 6.95 (280 K), 6.70 (320 K)', [6.95, 6.7]], ['31P NMR (162 MHz, CDCl3) δ 25 (298 K)', [25]], ['13C NMR (101 MHz, CDCl3) δ 171.4, 25.4 (298 K), 14.1', [171.4, 25.4, 14.1]]] as const) expect(peaks(t).map((p) => p.shift), t).toEqual(want);
    expect(read('13C NMR (101 MHz, CDCl3) δ 171.4, 25.4 (298 K), 14.1').check[1]).toEqual([171.4, 25.4, 14.1]);
  });
  it('a solvent ratio with a slash, or outside brackets', () => {
    for (const t of ['13C NMR (δ, CDCl3/CD3OD 9/1): 171.4, 60.5', '13C NMR 101 MHz, CDCl3/CD3OD 9/1, 171.4, 60.5', '13C NMR 101 MHz, CDCl3/CD3OD 9:1, 171.4, 60.5']) expect(read(t), t).toMatchObject({ shifts: [171.4, 60.5], check: [null, [171.4, 60.5]] });
  });
  it('a compound\'s number before its colon', () => {
    expect(peaks('13C NMR (CDCl3) of 3:14 (CH3), 22 (CH2)').map((p) => p.shift)).toEqual([14, 22]);
  });
  it('an atom label with a colon right after the δ', () => {
    for (const t of ['13C NMR (CDCl3, δ C1: 171.36, C2: 60.49)', '13C NMR (101 MHz, CDCl3) δ C1: 171.36, C2: 60.49']) expect(peaks(t).map((p) => p.shift), t).toEqual([171.36, 60.49]);
    expect(peaks('13C NMR (101 MHz, CDCl3) δC 171.36, 60.49').map((p) => p.shift)).toEqual([171.36, 60.49]);
  });
  it('a journal\'s J before a year', () => {
    expect(couplings('see J 2019, 7 Hz')).toEqual([]);
    expect(couplings('7.26 (d, J 8.0, 2.1 Hz, 1H)').map((c) => c.value)).toEqual([8, 2.1]);
    // (a coupling to platinum has the size of a year)
    for (const [t, want] of [['31P{1H} NMR (162 MHz, CDCl3) δ 12.3 (s, 1JPtP 2012 Hz)', [2012]], ['31P NMR (162 MHz, CDCl3) δ 25.3 (d, J 2012, 35 Hz)', [2012, 35]]] as const) expect(couplings(t).map((c) => c.value), t).toEqual(want);
  });
});

describe('the solvent a header names', () => {
  it('after a line break of any system', () => {
    for (const br of ['\r', '\r\n', '\u2028', '\u2029']) expect(read(`1H NMR, 400 MHz${br}CDCl3, δ 7.26 (s, 1H)`), JSON.stringify(br)).toMatchObject({ solvent: 'CDCl3', mhz: 400, check: ['CDCl3', [7.26]] });
  });
  it('is never the amount of TMS or the lock', () => {
    expect(headerWritten('2H NMR (61 MHz, δ 0.03% TMS, CHCl3) δ 7.26')).toBe('CHCl3');
    for (const h of ['CHCl3 (CDCl3 lock)', 'CHCl3 [CDCl3 lock]', 'CHCl3 (CDCl3 lock, 25 °C)', '0.03% TMS in CHCl3', '1% TMS/CHCl3', '0.03 vol% TMS, CHCl3', '0.03% (v/v) TMS, CHCl3']) expect(headerWritten(`2H NMR (61 MHz, ${h}) δ 7.26`), h).toBe('CHCl3');
    expect(headerWritten('2H NMR (0.03% TMS in CHCl3) δ 7.26')).toBe('CHCl3');
  });
});

describe('leftovers of the same readers', () => {
  it('an amount in a bracket inside the solvent\'s bracket hides no solvent', () => {
    expect(headerWritten('2H NMR (61 MHz, CHCl3 (CH2Cl2 (0.5 mL))) δ 7.26')).toBe('CHCl3, CH2Cl2');
    expect(headerWritten('2H NMR (61 MHz, CHCl3 (CH2Cl2 (0.5 mL), TMS)) δ 7.26')).toBe('CHCl3, CH2Cl2');
    expect(headerWritten('2H NMR (61 MHz, (CD3)2CO (0.5 mL)) δ 7.26')).toBe('(CD3)2CO');
  });
  it('a number too long for a shift ends no list of whole numbers', () => {
    expect(parsePeakLists('13C NMR (101 MHz, CDCl3) 170, 123456789012, 128, 21')[0].peaks.map((p) => p.value)).toEqual([170, 128, 21]);
    expect(peaks('13C NMR (101 MHz, CDCl3) δ 170.5, 12345678901, 128.4').map((p) => p.shift)).toEqual([170.5, 128.4]);
  });
});

describe('a diastereomer ratio with its first colon set apart', () => {
  it('is read whole in running text', () => {
    expect(String(parseValues('obtained in 85% yield, dr 90 : 5:5').dr)).toBe('90:5:5');
    expect(String(parseValues('obtained in 85% yield, 90 : 5:5 dr').dr)).toBe('90:5:5');
  });
  it('never takes a compound\'s number for a part', () => {
    for (const t of ['compound 3 : 10:1 dr', 'product 3 : 10:1 dr', '3 : 10:1 dr', 'product 12 : 10:1 dr', 'dr 10:1 : 5 examples']) expect(String(parseValues(t).dr), t).toBe('10:1');
  });
});

describe('Import Table', () => {
  it('gives a heading the file repeats a name of its own', () => {
    const t = parseUserTable('Entry\tYield\tYield\tYield (2)\n1\t50\t60\t70', 'x', 'x')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Entry', 'Yield', 'Yield (3)', 'Yield (2)']);
    expect(new Set(t.columns.map((c) => c.key)).size).toBe(4);
    expect(parseUserTable('Solvent\tSolvent\nCDCl3\tCDCl3', 'x', 'x')!.columns.map((c) => c.filter)).toEqual([true, true]);
  });
  it('takes no longer for thousands of one heading', () => {
    const n = 3000, t0 = performance.now();
    parseUserTable(`${'Yield,'.repeat(n)}\n${'1,'.repeat(n)}`, 'x', 'x');
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

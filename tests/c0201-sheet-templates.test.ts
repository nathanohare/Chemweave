// The spreadsheet templates that calculate, filled in as a person types (found in a hunt of our own).
// Every expected value is worked out by hand in the comment beside it.
import { describe, expect, it } from 'vitest';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import type { Workbook } from '../src/sheet/workbook';

const made = (id: string): Workbook => SHEET_TEMPLATES.find((t) => t.id === id)!.make();
const fill = (id: string, cells: [number, number, string][]) => {
  const wb = made(id), sh = wb.sheets[0];
  for (const [r, c, text] of cells) wb.edit('Typing', () => sh.typeInput(r, c, text));
  return sh;
};

describe('spreadsheet templates', () => {
  it('fit a time course whose last concentration is 0', () => {
    const sh = fill('kinetics', [[8, 0, '90'], [8, 1, '0']]);
    expect(sh.value(8, 2)).toBe('');
    // the 0 is left out, so the fit is the seven sample points': from the first and the last of them, k = ln(0.5/0.045)/60 = 0.0401 min⁻¹, half-life ln 2/k = 17.3 min
    expect(Number(sh.value(17, 1))).toBeCloseTo(0.0401, 3);
    expect(Number(sh.value(18, 1))).toBeCloseTo(17.3, 1);
  });
  it('show an error, and give no rate constant, where a concentration is no number', () => {
    // (left out without a word, it would change k and R²)
    for (const t of ['0.320 mol/L', '3.20E−1', 'n.d.', '2:1']) {
      const sh = fill('kinetics', [[1, 1, t]]);
      expect(sh.value(1, 1), t).toBe(t);
      for (const [r, c] of [[1, 2], [17, 1], [18, 1], [19, 1]]) expect(String(sh.shownText(r, c)), `${t} ${r}`).toMatch(/#/);
    }
  });
  it('say that a stock is too dilute, in place of a negative volume of solvent', () => {
    expect(fill('stock-solution', [[14, 1, '0.1'], [15, 1, '2.5'], [16, 1, '10']]).value(18, 1)).toBe('The stock is too dilute');
    // 0.1 M × 10 mL ÷ 2.5 M = 0.4 mL of stock, 9.6 mL of solvent
    expect(Number(fill('stock-solution', [[14, 1, '2.5'], [15, 1, '0.1'], [16, 1, '10']]).value(18, 1))).toBeCloseTo(9.6, 9);
  });
  it('take no concentration typed as a ratio for a time of day', () => {
    for (const units of ['both', 'header', 'cell'] as const) {
      const wb = SHEET_TEMPLATES.find((t) => t.id === 'kinetics')!.make(units), sh = wb.sheets[0];
      for (const [r, x] of [[1, '1:10'], [2, '2:1'], [3, '1:2']] as const) wb.edit('Typing', () => sh.typeInput(r, 1, x));
      expect([sh.value(1, 1), sh.shownText(1, 2), sh.shownText(17, 1), sh.shownText(18, 1)], units).toEqual(['1:10', '#N/A', '#N/A', '#N/A']);
    }
    // (a time of the run written so would be skipped by the fit; a number kept as text is still one)
    expect(fill('kinetics', [[2, 0, '5:30']]).shownText(17, 1)).toBe('#N/A');
    // ln 0.5 = −0.693
    expect(fill('kinetics', [[1, 1, "'0.5"]]).value(1, 2)).toBeCloseTo(-0.693, 3);
    // (a cell with no unit, and a plain one under a heading with one, still take a time)
    const plain = made('kinetics').sheets[0];
    plain.typeInput(1, 8, '2:30');
    expect(plain.value(1, 8)).toBeCloseTo(2.5 / 24, 9);
  });
  it('show a small amount of a stock with the places it needs', () => {
    // 16 µM × 1 mL ÷ 10 mM = 0.0016 mL of stock, 0.9984 mL of solvent
    const sh = fill('stock-solution', [[14, 1, '10 mM'], [15, 1, '16 µM'], [16, 1, '1']]);
    expect([sh.shownText(17, 1), sh.shownText(18, 1)]).toEqual(['0.0016 mL', '0.9984 mL']);
    // (and what is typed is shown as typed)
    const typed = fill('stock-solution', [[4, 1, '0.016'], [5, 1, '0.25'], [15, 1, '16 µM']]);
    expect([4, 5, 15].map((r) => typed.shownText(r, 1))).toEqual(['0.016 M', '0.25 mL', '0.000016 M']);
    // 300 g/mol × 10 µM × 1 mL = 0.003 mg
    expect(fill('stock-solution', [[2, 1, '300'], [4, 1, '10 µM'], [5, 1, '1']]).shownText(6, 1)).toBe('0.003 mg');
  });
  it('read a number with a true minus sign in a column of temperatures', () => {
    for (const t of ['−78', '-78', '−78 °C']) expect(fill('reaction-table', [[1, 8, t]]).value(1, 8), t).toBe(-78);
    // (with the unit in the heading alone too, and what a file holds stays as it was)
    const sh = SHEET_TEMPLATES.find((x) => x.id === 'reaction-table')!.make('header').sheets[0];
    sh.typeInput(1, 8, '−78');
    sh.setInput(2, 8, '−78');
    expect([sh.value(1, 8), sh.value(2, 8)]).toEqual([-78, '−78']);
    // (a cell with no unit keeps it as text, as Excel does)
    expect(fill('reaction-table', [[1, 14, '−78']]).value(1, 14)).toBe('−78');
  });
  it('read µmol, µM and µg in columns of mmol, mM and mg', () => {
    expect(fill('nmr-yield', [[5, 1, '200 µmol']]).value(5, 1)).toBe(0.2);
    expect(fill('nmr-yield', [[5, 1, '0.0002 mol']]).value(5, 1)).toBe(0.2);
    expect(fill('calibration', [[2, 0, '500 µM']]).value(2, 0)).toBe(0.5);
    expect(fill('titration', [[7, 1, '850 µg']]).value(7, 1)).toBe(0.85);
    // (another quantity stays text)
    expect(fill('calibration', [[2, 0, '500 µmol']]).value(2, 0)).toBe('500 µmol');
  });
  it('read a price typed with its dollar sign', () => {
    const sh = fill('orders', [[1, 5, '2'], [1, 6, '$1,250.50']]);
    expect([sh.value(1, 6), sh.value(1, 7)]).toEqual([1250.5, 2501]);
    // (not in a cell of euros, or of dates whose format has a [$-409] for its language)
    for (const [numFmt, value] of [['"$"#,##0.00', 5], ['[$$-409]#,##0.00', 5], ['#,##0.00 [$€-407]', '$5'], ['[$-409]d-mmm-yy', '$5']] as const) {
      const one = made('orders').sheets[0];
      one.patchStyle({ r1: 1, c1: 6, r2: 1, c2: 6 }, { numFmt });
      one.typeInput(1, 6, '$5');
      expect(one.value(1, 6), numFmt).toBe(value);
    }
  });
});

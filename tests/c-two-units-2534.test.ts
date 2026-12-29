// A boiling point written in two units with one pressure after them (coordinators issue 2534). It has to read as the same
// text with one unit does, so no boiling point is compared with a number of its own. The texts are made up for the test;
// 100 °C is 212 °F and 373.15 K by the definition of the scales (NIST SP 811, appendix B.8).
import { describe, expect, it } from 'vitest';
import { inOneUnit, readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';

const PRESSURES = [' (10 mm Hg)', ', (10 mm Hg)', ', 10 mm Hg', ' at 10 mm Hg', ' at 1 kPa; 150 °C at 100 mm Hg', ' in vacuo', ' [10 mm Hg]', ' (at 10 mm Hg)', ' @10 mm Hg', ', 1.5X10-3 mm Hg', ', 10 mm Hg, 150 °C at 100 mm Hg'];
const kb = (t: string): unknown => { const got = tempCell(t, 'bp'); return got && [got.value, !!got.estimate]; };

describe('a boiling point in two units with one pressure', () => {
  it('is not shown as the normal one in the Physical Constants table', () => {
    for (const two of ['100 °C or 212 °F', '100 °C (212 °F); 373 K', '373 K (100 °C, 212 °F)']) for (const p of PRESSURES) expect([two + p, kb(two + p)]).toEqual([two + p, kb(`100 °C${p}`)]);
    for (const two of ['99–100 °C or 210–212 °F', '99–100 °C (210–212 °F)']) for (const p of PRESSURES) expect([two + p, kb(two + p)]).toEqual([two + p, kb(`99–100 °C${p}`)]);
    for (const p of PRESSURES) expect(kb(`-42 to -41 °C (-44 to -42 °F)${p}`)).toEqual(kb(`-42 to -41 °C${p}`));
    expect(kb('100 °C (212 °F, 10 mm Hg)')).toEqual(kb('100 °C (10 mm Hg)'));
  });
  it('is not shown as the normal one in the Analysis panel', () => {
    for (const two of ['212 °F; 100 °C', '100 °C (212 °F); 373 K']) for (const p of PRESSURES) expect([two + p, readBoilingPoint([two + p])]).toEqual([two + p, readBoilingPoint([`100 °C${p}`])]);
  });
  it('keeps two different temperatures, and a vapor pressure, as they are', () => {
    for (const t of ['100 °C (250 °F), 10 mm Hg', '100 °C at 760 mm Hg (212 °F), 10 mm Hg', '100 °C or 212 °F, 10 mm Hg at 25 °C', '100 °C or 212 °F, 10 mm Hg vapor pressure', '100 °C (212 °F); 10 mm Hg', '100 °C (212 °F)', '99–100 °C (212 °F), 10 mm Hg', '100 °C or 212 °F, 3 mm, tube', '100 °C or 212 °F, 760 mm Hg', '100 °C or 212 °F 1 atm', '100 °C; 212 °F, 10 mm Hg (25 °C)', '100 °C or 212 °F, 10 mm Hg, 25 °C', '100 °C or 212 °F, 10 mm Hg at about 25 °C', '100 °C or 212 °F, 10 mm Hg at 20-25 °C', '100 °C or 212 °F, 10 mm Hg at room temperature', '100 °C or 212 °F, 10 mm Hg: 20 °C']) expect(inOneUnit(t)).toBe(t);
  });
  it('leaves a first value with a pressure of its own, and the notes on another temperature', () => {
    for (const t of ['760 mm Hg: 100 °C; 210 °F at 695 mm Hg', ...['(approx. 25 °C)', '(20–25 °C)', '(room temp)', '(P_vapor)'].map((n) => `100 °C or 212 °F, 10 mm Hg ${n}`)]) expect(inOneUnit(t)).toBe(t);
    // (a note on what it does later is no other value's)
    expect(inOneUnit('100 °C (212 °F); 373 K, 10 mm Hg (decomposes at 150 °C)')).toBe('100 °C, 10 mm Hg (decomposes at 150 °C)');
    expect(kb('− 42 to − 41 °C (− 44 to − 42 °F), 10 mm Hg')).toEqual(kb('-42 to -41 °C, 10 mm Hg'));
  });
  it('finds the pressure after a size in mm, and no small one in "2 x 1000 mm"', () => {
    expect(readBoilingPoint(['100 °C (2 mm × 5 mm) at 0.1 atm'])).toEqual(readBoilingPoint(['100 °C at 0.1 atm']));
    expect(kb('100 °C (2 mm × 5 mm) at 0.1 atm')).toEqual(kb('100 °C at 0.1 atm'));
    expect([readBoilingPoint(['180 °C at 2 x 1000 mm']), kb('180 °C at 2 x 1000 mm')]).toEqual([null, [null, false]]);
    expect(readBoilingPoint(['56 °C (Pvapor = 230 mm Hg at 25 °C)'])).toMatchObject({ c: 56, estimate: false });
  });
  it('keeps the °C of three units', () => {
    // (80 °C is 353.15 K and 176 °F)
    expect(inOneUnit('353.2 K (176 °F; 80 °C) at 10 mm Hg')).toMatch(/^80 °C\)? at 10 mm Hg$/);
  });
  it('is read in a long text in good time', () => {
    const t = '100 °C (212 °F), '.repeat(3000), at = performance.now();
    inOneUnit(t);
    expect(performance.now() - at).toBeLessThan(2000);
  });
});

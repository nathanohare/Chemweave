// "DEC" in capitals in a source's text: decomposition ("126 °C with DEC.") or diethyl carbonate ("azeotrope with DEC").
// The texts and their numbers are made up to test the reading.
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { changeAt, saysItBreaksDown } from '../src/chem/source-values';
import { tempCell } from '../src/kb/compounds';

describe('"DEC" in capitals for decomposition', () => {
  it.each(['126 °C at 10 mmHg with DEC.', '126 °C at 10 mmHg with DEC', '126 °C with DEC. at 10 mmHg', '126 °C at 10 mmHg (with DEC.)', '126 °C at 10 mmHg, with DEC', 'Boils with DEC at 126 °C at 10 mmHg', '126 °C at 10 mmHg; signs of DEC', '126 °C at 10 mmHg; heating results in DEC', '126 °C AT 10 mmHg WITH DEC.', '126 °C at 10 mmHg with dec.'])('leaves a boiling point under vacuum where it is: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(true);
    expect(readBoilingPoint([t])?.estimate ?? false).toBe(false);
    expect(tempCell(t, 'bp')?.estimate ?? false).toBe(false);
  });
  it('is told with the temperature', () => {
    expect(changeAt('', ' with DEC.')).toEqual({ how: 'decomposes', only: false });
    expect(readMeltingPoint(['200 °C with DEC.'])).toEqual({ c: 200, how: 'decomposes' });
    expect(readBoilingPoint(['126 °C with DEC.'])).toMatchObject({ c: 126, how: 'decomposes' });
  });
  it.each(['126 °C at 10 mmHg without DEC.', '126 °C at 10 mmHg with no DEC', '126 °C at 10 mmHg, no signs of DEC'])('is none where it is denied: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(false);
    expect(readBoilingPoint([t])?.estimate).toBe(true);
  });
});

describe('"DEC" in capitals for diethyl carbonate', () => {
  it.each(['126 °C at 10 mmHg (azeotrope with DEC)', '126 °C at 10 mmHg; miscible with DEC', '126 °C at 10 mmHg; Washed twice with DEC', '126 °C at 10 mmHg with DEC (diethyl carbonate)', '126 °C at 10 mmHg with DEC as the solvent', '126 °C at 10 mmHg; electrolyte with DEC and EC', '126 °C at 10 mmHg in DEC', '126 °C at 10 mmHg (from DEC)', '126 °C at 10 mmHg; a solution of DEC'])('is no decomposition: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(false);
    expect(readBoilingPoint([t])?.estimate).toBe(true);
    expect(tempCell(t, 'bp')?.estimate).toBe(true);
  });
});

it('a long text of them is read quickly', () => {
  const start = performance.now();
  expect(saysItBreaksDown('mixed with DEC, '.repeat(5000))).toBe(false);
  expect(saysItBreaksDown(`${'mixed with DEC, '.repeat(5000)}126 °C with DEC`)).toBe(true);
  expect(performance.now() - start).toBeLessThan(5000);
});

// "DEC" in capitals in a source's text: decomposition ("126 °C with DEC.") or diethyl carbonate ("azeotrope with DEC").
// The texts and their numbers are made up to test the reading.
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { changeAt, saysItBreaksDown } from '../src/chem/source-values';
import { tempCell } from '../src/kb/compounds';

describe('"DEC" in capitals for decomposition', () => {
  it.each(['126 °C at 10 mmHg with DEC.', '126 °C at 10 mmHg with DEC', '126 °C with DEC. at 10 mmHg', '126 °C at 10 mmHg (with DEC.)', '126 °C at 10 mmHg, with DEC', 'Boils with DEC at 126 °C at 10 mmHg', '126 °C at 10 mmHg; signs of DEC', '126 °C at 10 mmHg; heating results in DEC', '126 °C AT 10 mmHg WITH DEC.', '126 °C at 10 mmHg with dec.',
    '126 °C at 10 mmHg; the mixture darkens with DEC.', '126 °C at 10 mmHg; mixture turns brown with DEC.', '126 °C at 10 mmHg; reacts with water with DEC.', '126 °C at 10 mmHg; solution slowly darkens with DEC',
    '126 °C at 10 mmHg; slowly with DEC', '126 °C (259 °F) at 10 mmHg (lit. 127) with DEC', 'bp with DEC 126 °C at 10 mmHg', '126 °C at 10 mmHg, but with DEC', 'bp 126/10 with DEC, 126 °C at 10 mmHg'])('leaves a boiling point under vacuum where it is: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(true);
    expect(readBoilingPoint([t])?.estimate ?? false).toBe(false);
    expect(tempCell(t, 'bp')?.estimate ?? false).toBe(false);
  });
  it('is told with the temperature', () => {
    expect(changeAt('', ' with DEC.')).toEqual({ how: 'decomposes', only: false });
    expect(readMeltingPoint(['200 °C with DEC.'])).toEqual({ c: 200, how: 'decomposes' });
    expect(readBoilingPoint(['126 °C with DEC.'])).toMatchObject({ c: 126, how: 'decomposes' });
  });
  it.each(['126 °C at 10 mmHg without DEC.', '126 °C at 10 mmHg with no DEC', '126 °C at 10 mmHg, no signs of DEC', '126 °C at 10 mmHg, no onset of DEC', '126 °C at 10 mmHg, not with DEC', '126 °C at 10 mmHg but not with DEC', '126 °C at 10 mmHg, no evidence of DEC', '126 °C at 10 mmHg, no evidence of dec.', '126 °C at 10 mmHg, not with decomposition'])('is none where it is denied: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(false);
    expect(readBoilingPoint([t])?.estimate).toBe(true);
  });
});

describe('"DEC" in capitals for diethyl carbonate', () => {
  it.each(['126 °C at 10 mmHg (azeotrope with DEC)', '126 °C at 10 mmHg; miscible with DEC', '126 °C at 10 mmHg; Washed twice with DEC', '126 °C at 10 mmHg with DEC (diethyl carbonate)', '126 °C at 10 mmHg with DEC as the solvent', '126 °C at 10 mmHg; electrolyte with DEC and EC', '126 °C at 10 mmHg in DEC', '126 °C at 10 mmHg (from DEC)', '126 °C at 10 mmHg; a solution of DEC',
    '126 °C at 10 mmHg; electrolyte with DEC', '126 °C at 10 mmHg; solution with DEC', '126 °C at 10 mmHg; combined with DEC', '126 °C at 10 mmHg; compatible with DEC', '126 °C at 10 mmHg; 1:1 with DEC', '126 °C at 10 mmHg; 1 M LiPF6 in EC with DEC', '126 °C at 10 mmHg; transesterification with DEC',
    '126 °C at 10 mmHg (1:1 with DEC)', '126 °C at 10 mmHg; mixture (1:1) with DEC', '126 °C at 10 mmHg solution with DEC', '126 °C at 10 mmHg; reacts with DEC', '126 °C at 10 mmHg; 50/50 with DEC', '126 °C at 10 mmHg; tested with DEC', '126 °C at 10 mmHg; 10 mmol with DEC'])('is no decomposition: %s', (t) => {
    expect(saysItBreaksDown(t)).toBe(false);
    expect(readBoilingPoint([t])?.estimate).toBe(true);
    expect(tempCell(t, 'bp')?.estimate).toBe(true);
  });
});

it.each(['126 °C at 10 mmHg; onset of DEC', '126 °C at 10 mmHg; decomposes, no evidence of sublimation'])('a decomposition that is not denied still counts: %s', (t) => {
  expect(saysItBreaksDown(t)).toBe(true);
});

it('a long text of them is read quickly', () => {
  const start = performance.now();
  expect(saysItBreaksDown('mixed with DEC, '.repeat(5000))).toBe(false);
  expect(saysItBreaksDown(`${'mixed with DEC, '.repeat(5000)}126 °C with DEC`)).toBe(true);
  expect(saysItBreaksDown(`${'only '.repeat(40)}x ${'only '.repeat(22)}! with DEC, `.repeat(500))).toBe(false);
  expect(performance.now() - start).toBeLessThan(5000);
});

it.each(['126 °C at 10 mmHg with DEC present', '126 °C at 10 mmHg with DEC added', '126 °C at 10 mmHg; distilled with DEC', '126 °C at 10 mmHg; co-distilled with DEC'])('diethyl carbonate that is there or was added is no decomposition: %s', (t) => {
  expect(saysItBreaksDown(t)).toBe(false);
});

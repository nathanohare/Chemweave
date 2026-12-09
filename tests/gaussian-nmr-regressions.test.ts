import { expect, it } from 'vitest';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import type { JGraph } from '../src/chem/nmr/coupling';
import { peakCount } from '../src/chem/nmr/peak-details';
import { multipletHalfWidth, predictSpectrum } from '../src/chem/nmr/spectrum';
import { multiplicity, peaks, protonCount } from '../src/si/nmr';
import { rowAt, spectrumSvg } from '../src/ui/nmr-spectrum';

it('counts compact ethyl acetate integrals in Check Data and SI Project', () => {
  // Ethyl acetate in CDCl3: Organometallics 2010, 29, 2176–2179, Table 1,
  // doi:10.1021/om100106e. The compact formatting is constructed for this test.
  const report = '1H NMR (400 MHz, CDCl3) δ 4.12 (q2H), 2.05 (s3H, C3H), 1.26 (t, 3H)';
  const [list] = parsePeakLists(report);
  expect(list.peaks.map((p) => p.n)).toEqual([2, 3, 3]);
  expect(checkData(list, [
    { shift: 4.12, spread: 0, n: 2, mult: 'q', label: 'A' },
    { shift: 2.05, spread: 0, n: 3, mult: 's', label: 'B' },
    { shift: 1.26, spread: 0, n: 3, mult: 't', label: 'C' },
  ]).found).toBe(3);
  expect(protonCount(report)).toBe(8);
  expect(peaks(report).map(multiplicity)).toEqual(['q', 's', 't']);
  expect(protonCount('δ 2.05 (s, C3H)')).toBe(0);
});

it('reads a capitalized compact multiplicity as in "(S3H)" and "(D3H)"', () => {
  // (the same ethyl acetate peaks as above, Organometallics 2010, 29, 2176–2179, Table 1; the
  // capitals are constructed for this test)
  expect(peakCount('S3H', 'H')).toBe(3);
  expect(peakCount('D3H', 'H')).toBe(3);
  const report = '1H NMR (400 MHz, CDCl3) δ 2.05 (S3H), 1.26 (T3H)';
  expect(parsePeakLists(report)[0].peaks.map((p) => p.n)).toEqual([3, 3]);
  expect(protonCount(report)).toBe(6);
});

it('covers both resolved vinyl multiplets in the spectrum label and hit test', () => {
  // Styrene’s vinyl fragment and shifts: Structure Determination of Organic Compounds,
  // 4th ed. (2009), 1H NMR of alkenes, δ 6.72 for CH and δ 5.75 and 5.23 for CH2.
  const g: JGraph = {
    atoms: [{ el: 'C', arom: false, h: 1 }, { el: 'C', arom: false, h: 2 }, { el: 'C', arom: true, h: 0 }],
    bonds: [{ u: 0, v: 1, o: 2 }, { u: 0, v: 2, o: 1 }],
  };
  const high = 5.75, low = 5.23;
  const shifts = [6.72, (high + low) / 2, NaN];
  const codes = ['a', 'b', 'c'];
  const gap = { 1: high - low };
  for (const quality of ['balanced', 'accurate'] as const) {
    const spec = predictSpectrum(g, shifts, codes, 400, quality, undefined, [], gap);
    const groupRows = spec.groups.map((_, i) => i);
    const d = { nuc: '1H' as const, spec, groupRows };
    // (each resolved proton is a group of its own, as the table gives it a row of its own)
    const hiRow = spec.groups.findIndex((group) => group.atoms.includes(1) && group.pair === 'hi');
    const loRow = spec.groups.findIndex((group) => group.atoms.includes(1) && group.pair === 'lo');
    expect(hiRow).toBeGreaterThanOrEqual(0);
    expect(loRow).toBeGreaterThanOrEqual(0);
    expect(rowAt(d, high, 0)).toBe(hiRow);
    expect(rowAt(d, low, 0)).toBe(loRow);
    const svg = spectrumSvg(d, {
      w: 400, h: 160, hi: 7, lo: 5, labels: true, hotRow: hiRow,
      peakLabels: { label: false, shift: true, mult: false, count: false, j: false, size: 10, place: 'above', hover: false },
    });
    expect(svg).toContain(`>${high.toFixed(2)}<`);
    expect(svg).toContain(`>${low.toFixed(2)}<`);
  }
  const fast = predictSpectrum(g, shifts, codes, 400, 'fast', undefined, [], gap);
  const vinyl = fast.groups.find((group) => group.atoms.includes(1))!;
  expect(multipletHalfWidth(vinyl, fast.sf)).toBeLessThan(gap[1] / 2);
});

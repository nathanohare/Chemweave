import { expect, it } from 'vitest';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import type { JGraph } from '../src/chem/nmr/coupling';
import { peakCount } from '../src/chem/nmr/peak-details';
import { multipletHalfWidth, predictSpectrum } from '../src/chem/nmr/spectrum';
import { gaussianTheory, readQmOutput } from '../src/chem/qm-output';
import { multiplicity, peaks, protonCount } from '../src/si/nmr';
import { rowAt, spectrumSvg } from '../src/ui/nmr-spectrum';

// Gaussian 16 User's Reference, G3, G4 and CBS Methods keyword entries.
// Composite summary format: Exploring Chemistry with Electronic Structure Methods, 3rd ed. (2015), chs. 6–7.
// The numbers are synthetic markers for which field the parser picked, with no molecule attached.
function gaussianLog(route: string, summary: string[] = []): string {
  return [
    ' Entering Gaussian System',
    ' ----------------------------------------------------------------------',
    ` #p ${route}`,
    ' ----------------------------------------------------------------------',
    ' SCF Done: E(RHF) = -1.0 A.U.',
    ' Sum of electronic and thermal Enthalpies= -2.0',
    ' Sum of electronic and thermal Free Energies= -3.0',
    ...summary,
    ' Normal termination of Gaussian 16',
  ].join('\n');
}

it.each([
  ['G3MP2B3', 'G3MP2B3'],
  ['CBS-4O', 'CBS-4O'],
  ['CBS-4O', 'CBS-4'],
  ['CBS-LQ', 'CBS-Lq'],
])('reads the %s composite energies from a %s summary', (method, banner) => {
  const result = readQmOutput(gaussianLog(method, [
    ` ${banner} (0 K)= -4.0`,
    ` ${banner} Enthalpy= -5.0 ${banner} Free Energy= -6.0`,
  ]));
  expect(result).toMatchObject({
    theory: method,
    energyFrom: `${method} (0 K)`,
    scf: -4,
    enthalpy: -5,
    free: -6,
  });
  expect(result?.missing).toBeUndefined();
});

it('keeps only the SCF fallback when the composite summary is missing', () => {
  expect(readQmOutput(gaussianLog('G3MP2B3'))).toMatchObject({ theory: '', scf: -1, enthalpy: null, free: null, missing: 'G3MP2B3' });
});

it.each([
  ['cbs-q', 'CBS-Q'],
  ['ccsd/cc-pvdz freq', 'CCSD'],
  ['cisd/cc-pvdz freq', 'CISD'],
])('drops the lower-level enthalpy and free energy when the %s energy is missing', (route, method) => {
  // (the log has the frequency job's sums but not the method's own energy)
  expect(readQmOutput(gaussianLog(route))).toMatchObject({ scf: -1, enthalpy: null, free: null, missing: method });
});

it('reads CBS-Q as a composite method', () => {
  expect(readQmOutput(gaussianLog('CBS-Q', [' CBS-Q (0 K)= -4.0', ' CBS-Q Enthalpy= -5.0 CBS-Q Free Energy= -6.0'])))
    .toMatchObject({ theory: 'CBS-Q', energyFrom: 'CBS-Q (0 K)', scf: -4, enthalpy: -5, free: -6 });
});

it.each(['G4,NoSymm', 'NoSymm,G4', 'G4=(NoOpt)'])('labels a Gaussian route containing %s', (route) => {
  expect(gaussianTheory(`#p ${route}`)).toBe('G4');
  expect(readQmOutput(gaussianLog(route, [' G4(0 K)= -4.0']))).toMatchObject({ theory: 'G4', scf: -4, energyFrom: 'G4 (0 K)' });
});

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
    const row = spec.groups.findIndex((group) => group.atoms.includes(1));
    expect(rowAt(d, high, 0)).toBe(row);
    expect(rowAt(d, low, 0)).toBe(row);
    const svg = spectrumSvg(d, {
      w: 400, h: 160, hi: 7, lo: 5, labels: true, hotRow: row,
      peakLabels: { label: false, shift: true, mult: false, count: false, j: false, size: 10, place: 'above', hover: false },
    });
    const [, upper, lower] = />(\d+\.\d+)–(\d+\.\d+)</.exec(svg) ?? [];
    expect(Number(upper)).toBeGreaterThanOrEqual(high);
    expect(Number(lower)).toBeLessThanOrEqual(low);
  }
  const fast = predictSpectrum(g, shifts, codes, 400, 'fast', undefined, [], gap);
  const vinyl = fast.groups.find((group) => group.atoms.includes(1))!;
  expect(multipletHalfWidth(vinyl, fast.sf)).toBeLessThan(gap[1] / 2);
});

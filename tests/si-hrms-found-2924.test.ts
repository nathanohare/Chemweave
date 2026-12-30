// @vitest-environment jsdom
//
// The found m/z of an HRMS report is never the calculated one (coordinators #2924): every word for either, in every layout, not only those
// seen in a file so far. Files are written here by hand.
//
// m/z values are from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503, N 14.00307400,
// O 15.99491462) less one electron, 0.00054858 (CODATA 2018): benzocaine C9H11NO2 [M+H]+ = 166.0863. The measured value is made up.
import { describe, expect, it } from 'vitest';
import type { Peak } from '../src/si/chem';
import { chooseMatch, readReport, updateFound, type ReportData } from '../src/si/ms-reports';

const c = '166.0863', f = '166.0871';
const bytes = (t: string) => new TextEncoder().encode(t);
const peaks: Peak[] = [{ mz: 166.08626, abundance: 100, formula: 'C9H12NO2', mono: true }];
const fill = (reports: ReportData[], of = peaks): string => { const value: Record<string, unknown> = { found: '' }; updateFound(value, chooseMatch(reports, of, 10)); return String(value.found); };
const filled = async (text: string, name = 'a.txt', of = peaks): Promise<string> => fill([await readReport(bytes(text), name)], of);

const CALC = ['Calculated', 'Calcd', 'Calc.', 'Theoretical', 'Theor.', 'Theo.', 'Expected', 'Predicted', 'Pred.', 'Computed', 'Required', 'Target', 'Tgt', 'Simulated', 'Sim.', 'Reference', 'Ref.'];
const MEAS = ['Found', 'Measured', 'Meas.', 'Observed', 'Obsd', 'Obs.', 'Experimental', 'Exptl', 'Detected', 'Actual', 'Act.'];
const SOFT = ['', 'exact ', 'accurate ', 'monoisotopic '];
const names = (words: string[], soft = SOFT): string[] => words.flatMap((w) => soft.flatMap((s) => ['m/z', 'mass'].map((n) => `${w} ${s}${n}`)).concat([`m/z (${w.toLowerCase()})`, `${w} (m/z)`]));
/** One table in each way a file sets columns apart, with one row or three. */
const layouts = (head: string[], row: string[]): [string, string][] => [[',', 'a.csv'], [';', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt'], ['  ', 'a.txt']]
  .flatMap(([sep, name]) => [1, 3].map((n): [string, string] => [`${head.join(sep)}\n${`${row.join(sep)}\n`.repeat(n)}`, name]));
/** What goes wrong, a few of them, for a message one can read. */
const none = (bad: string[]): void => { expect(bad.slice(0, 12), `${bad.length} in all`).toEqual([]); };

describe('the Found value from a table with a calculated and a measured mass', () => {
  it('is the measured one, whatever the words', async () => {
    const bad: string[] = [];
    // (every heading of the one kind with two of the other, in both orders)
    const pairs = [...names(CALC).flatMap((x, i) => [MEAS[i % MEAS.length], 'Found'].map((w) => [x, `${w} m/z`])), ...names(MEAS).flatMap((x, i) => [CALC[i % CALC.length], 'Calculated'].map((w) => [`${w} m/z`, x]))];
    for (const [x, y] of pairs) for (const [text, name] of [...layouts([x, y], [c, f]), ...layouts([y, x], [f, c]), ...layouts(['Ion', x, y, 'Intensity'], ['[M+H]+', c, f, '900'])]) {
      const got = await filled(text, name);
      if (got !== f) bad.push(`${JSON.stringify(text.split('\n').slice(0, 2).join('\n'))}: ${got}`);
    }
    none(bad);
  }, 120_000);
  it('is not the calculated one beside a heading that says too little', async () => {
    const bad: string[] = [];
    const vague = ['m/z', 'Mass', 'Exp. m/z', 'Expt. m/z', 'Exact m/z', 'Accurate m/z', 'Standard m/z', 'Library m/z', 'Formula m/z', 'Lock mass', 'Mass A', 'Berechnet', 'Gefunden m/z', 'Model'];
    // ("Exact m/z" is the calculated one beside a plain or an "Exp. m/z", never the other way round)
    const heads: [string, string][] = [...names(CALC).map((x, i): [string, string] => [x, vague[i % vague.length]]), ...vague.flatMap((x) => vague.filter((y) => y !== x).map((y): [string, string] => [x, y]))].filter(([x, y]) => y !== 'Exact m/z' || !/^(?:m\/z|Mass|Accurate m\/z|Expt?\. m\/z)$/.test(x)) as [string, string][];
    for (const [x, y] of heads) for (const near of [c, '166.0862']) for (const [text, name] of [...layouts([x, y], [near, f]), ...layouts([y, x], [f, near]), ...layouts([x, 'Intensity'], [near, '900']).filter(() => !/^(?:m\/z|Mass|Accurate m\/z|Exp\. m\/z|Expt\. m\/z)$/.test(x))]) {
      const got = await filled(text, name);
      if (got && got !== f) bad.push(`${JSON.stringify(text.split('\n').slice(0, 2).join('\n'))}: ${got}`);
    }
    none(bad);
  }, 120_000);
  it('is not the expected one, "Exp. m/z", nor another mass beside it', async () => {
    // (Exp. beside a mass that no word calls measured may be either: nothing is filled in)
    for (const other of ['m/z', 'Formula m/z', 'Library m/z']) for (const row of [[c, f], [f, c]]) for (const [text, name] of layouts(['Exp. m/z', other], row)) expect(await filled(text, name), JSON.stringify(text)).toBe('');
    // (with a calculated one named, it is the measured one)
    for (const other of ['m/z', 'Lock mass']) for (const [text, name] of layouts(['Calc. m/z', 'Exp. m/z', other], [c, f, '166.0899'])) expect(await filled(text, name), JSON.stringify(text)).toBe(f);
  });
});

describe('the Found value from running text', () => {
  it('is the measured one, on a line with the calculated one or on lines of their own', async () => {
    const bad: string[] = [];
    for (const [i, x] of names(CALC).entries()) for (const y of [`${MEAS[i % MEAS.length]} m/z`, 'Found']) for (const text of [`${x}: ${c}\n${y}: ${f}\n`, `${y}: ${f}\n${x}: ${c}\n`, `${x} ${c}, ${y} ${f}\n`, `${x}\n${c}\n${y}\n${f}\n`, `${x}:\n${c}\n\n${y}:\n${f}\n`, `${x}: ${c}\n`]) {
      const got = await filled(text), want = text.includes(f) ? f : '';
      if (got !== want) bad.push(`${JSON.stringify(text)}: ${got}`);
    }
    none(bad);
  }, 60_000);
  it('is not the expected one where the measured one is on the next line', async () => {
    for (const meas of ['Found m/z', 'Measured m/z', 'Observed mass', 'Found']) for (const text of [`Exp. m/z: ${c}\n${meas}\n${f}\n`, `Exp. m/z\n${c}\n${meas}\n${f}\n`, `${meas}\n${f}\nExp. m/z\n${c}\n`, `Exp. m/z: ${c}\n${meas}    Intensity\n${f}    900\n`]) expect(await filled(text), JSON.stringify(text)).toBe(f);
  });
});

describe('one table or value beside another', () => {
  it('a calculated value takes no doubt from the same value elsewhere', async () => {
    // (two masses side by side under no heading: either may be the calculated one)
    const doubt = `${c}    ${f}\n`;
    for (const told of [`Calculated m/z: ${c}`, `Calcd for [M+H]+ ${c}`, `Theoretical mass\n${c}\n`]) for (const text of [`${told}\n\n${doubt}`, `${doubt}\n${told}\n`]) expect(await filled(text), JSON.stringify(text)).not.toBe(c);
    expect(await filled(`Reference m/z,m/z\n${c},${f}\n`, 'a.csv')).toBe(f);
  });
  it('a second table has the heading it is given, or none', async () => {
    for (const word of [...CALC, 'Standard', 'Berechnet', 'Library']) for (const sep of [',', '\t', '    ']) for (const inten of ['Intensity', 'Rel. Int.']) {
      const one = `Measured m/z${sep}${inten}\n${f}${sep}900\n167.0905${sep}90\n`, two = `${word} m/z${sep}${inten}\n${c}${sep}900\n167.0896${sep}90\n`;
      for (const text of [`${one}\n${two}`, `${two}\n${one}`]) expect(await filled(text, sep === ',' ? 'a.csv' : 'a.txt'), JSON.stringify(text)).toBe(f);
      // (without the sample's own table in range, nothing)
      expect(await filled(`Measured m/z${sep}${inten}\n300.1234${sep}900\n301.1268${sep}90\n\n${two}`, sep === ',' ? 'a.csv' : 'a.txt'), word).toBe('');
    }
  });
  it('a value that is the calculated m/z of another isotope peak near is in doubt too', async () => {
    // (made-up peaks 2 ppm apart, as those of 81Br and 34S can be)
    const near: Peak[] = [{ mz: 300.1000, abundance: 100, formula: 'A', mono: true }, { mz: 300.1006, abundance: 90, formula: 'B', mono: false }];
    expect(await filled('Library m/z,Abund\n300.1006,900\n', 'a.csv', near)).toBe('');
  });
});

describe('ordinary reports still give a measured value', () => {
  it('that is equal to the calculated one', async () => {
    for (const [text, name] of [[`m/z,Intensity\n${c},900\n167.0896,90\n`, 'a.csv'], [`m/z    Intensity\n${c}    900\n167.0896    90\n`, 'a.txt'], [`${c}\t1.2E6\n167.0896\t1.2E5\n168.0921\t9.0E3\n`, 'a.txt'], [`Calcd ${c}, found ${c}\n`, 'a.txt'], [`Calc. m/z,Found m/z\n${c},${c}\n`, 'a.csv'], [`Peak List\nm/z\tz\tAbund\n${c}\t1\t1204233\n167.0896\t1\t120423\n`, 'a.txt'], [`Mass    Calc. Mass    mDa    PPM    DBE    Formula\n${c}    ${c}    0.0    0.0    4.5    C9 H12 N O2\n`, 'a.txt'], [`Meas. m/z    #    Ion Formula    m/z    err [ppm]\n${c}    1    C9H12NO2    ${c}    0.0\n`, 'a.txt']]) expect(await filled(text, name), text).toBe(c);
  });
});

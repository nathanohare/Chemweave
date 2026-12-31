// @vitest-environment jsdom
//
// The found m/z of an HRMS report is never the calculated one (coordinators #2924): every word for either, in every layout, not only those
// seen in a file so far. Files are written here by hand.
//
// m/z values are from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503, N 14.00307400,
// O 15.99491462) less one electron, 0.00054858 (CODATA 2018): benzocaine C9H11NO2 [M+H]+ = 166.0863. The measured value is made up.
import { describe, expect, it } from 'vitest';
import type { Peak } from '../src/si/chem';
import { chooseMatch, formatMz, foundIsPicked, keptCandidate, pickFound, readReport, reportRemoved, updateFound, withFilledFrom, type ReportData } from '../src/si/ms-reports';

const c = '166.0863', f = '166.0871';
const bytes = (t: string) => new TextEncoder().encode(t);
const peaks: Peak[] = [{ mz: 166.08626, abundance: 100, formula: 'C9H12NO2', mono: true }];
/** The value offered first for the Found box and not said to be perhaps the calculated one ('' for none). A report's text never fills the box itself. */
const fill = (reports: ReportData[], of = peaks): string => {
  const value: Record<string, unknown> = { found: '' }, m = chooseMatch(reports, of, 10);
  expect(updateFound(value, m)).toBe('');
  expect(value.found).toBe('');
  return m && !m.unsure ? formatMz(m.mz) : '';
};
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

describe('a value equal to the calculated one is filled in only where the report surely says it was measured', () => {
  const each = async (want: string, texts: string[]): Promise<void> => {
    const bad: string[] = [];
    for (const t of texts) for (const name of /,|\t/.test(t.split('\n')[0]) && !/[:;]/.test(t) ? ['a.csv', 'a.txt'] : ['a.txt']) { const got = await filled(t, name); if (got !== want) bad.push(`${name} ${JSON.stringify(t)}: ${got}`); }
    none(bad);
  };
  it('names of single spaces, or of another number than the columns', async () => {
    const texts: string[] = [];
    for (const n of [1, 3]) {
      for (const h of ['m/z Found', 'Mass Found', 'Exact mass Found', 'Exact mass Observed', 'Monoisotopic mass Found', 'Exact m/z Found', 'm/z (ion) Observed', 'Calculated Found', 'Calcd. m/z Found m/z']) texts.push(`${h}\n${`${c} ${f}\n`.repeat(n)}`);
      for (const h of ['m/z Calculated', 'm/z Theoretical', 'm/z Reference', 'Mass Target', 'Accurate mass Calculated', 'Meas. m/z Calc. m/z']) texts.push(`${h}\n${`${f} ${c}\n`.repeat(n)}`);
      for (const h of ['No. Calc. m/z    Found m/z    ppm', '# Calc. m/z    Found m/z    ppm', 'ID Calculated    Found    ppm']) texts.push(`${h}\n${`1 ${c} ${f} 4.8\n`.repeat(n)}`);
      texts.push(`Meas. m/z Calc. m/z    ppm\n${`${f} ${c} 4.8\n`.repeat(n)}`);
    }
    await each(f, texts);
  });
  it('running text with the value before its word, or with a word not known', async () => {
    for (const t of [`Found ${f} vs. ${c} calculated`, `${f} (found), ${c} (calculated)`, `Observed m/z: ${f} (4.8 ppm from ${c})`, `HRMS: found ${f}, C9H12NO2 needs ${c}`, `Lit. found ${c}; found ${f}`]) expect(await filled(`${t}\n`), t).toBe(f);
    await each('', [`Lit. found m/z ${c}\n`, `Not found: ${c}\n`, `Exp. m/z: ${c}\nm/z: ${f}\n`.replace(f, '300.1234'), `Exp. m/z,Intensity\n${c},900\n`, `Non-measured mass,Intensity\n${c},900\n`, `Calc'd m/z,Intensity\n${c},900\n`, `Calc\u2019d m/z,Intensity\n${c},900\n`]);
    for (const t of [`Exp. m/z: ${c}\nm/z: ${f}\n`, `Exp. mass ${c}\nAccurate mass ${f}\n`, `Non-measured mass,Mass\n${c},${f}\n`]) expect(await filled(t), t).not.toBe(c);
    await each(c, [`Found ${c}\n`, `HRMS (ESI) m/z: [M+H]+ calcd for C9H12NO2 ${c}, found ${c}.\n`, `HRMS (ESI) m/z: [M+H]+ Calcd for C9H12NO2+ ${c}; Found: ${c}\n`, `Calcd. ${c}\nFound m/z ${c}\n`, `Calcd ${c}, exp. ${c}\n`, `Observed mass [M+H]+: ${c}\n`, `${c} (calculated), ${c} (found)\n`]);
  });
  it('a calculated value with "found" or "observed" after it, and sentences that say no or name another ion', async () => {
    for (const t of [`HRMS (ESI) calcd for C9H12NO2 [M+H]+ ${c} found\n${f}.`, `Calculated mass ${c} observed mass ${f}`, `C9H12NO2 requires ${c} found [M+H]+: ${f}`, `calcd ${c} found value ${f}`, `calcd ${c} found (ESI) ${f}`, `calcd ${c} measured accurate mass ${f}`, `calc. for C9H12NO2 [M+H]+ ${c} (found: [M+H]+ ${f})`, `Calculated: ${c} Found (ESI+): ${f}`, `Exact mass ${c} Found mass ${f}`]) expect(await filled(`${t}\n`), t).toBe(f);
    for (const t of [`requires ${c} (found in ref. 3)`, `${c} found in database`, `calcd ${c} found [M+H]+`, `No peak found at ${c}`, `No ion observed at m/z ${c}`, `Calculated m/z of observed ion: ${c}`, `Theoretical mass of detected ion ${c}`, `Calcd for observed [M+H]+: ${c}`, `Detected ion: [M+H]+, exact mass ${c}`, `Formula: found C9H12NO2, exact mass ${c}`]) expect(await filled(`${t}\n`), t).toBe('');
    for (const x of ['Calculated spectrum', 'Calculated spectrum (C9H12NO2)', 'Calculated spectrum of compound 3', 'Expected peaks for C9H12NO2', 'Predicted peaks', 'Spectrum 2: calculated', 'Simulated spectrum']) for (const [sep, name] of [[',', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt']]) {
      expect(await filled(`${x}\nm/z${sep}Intensity\n${c}${sep}100\n167.0896${sep}10.2\n`, name), x).toBe('');
      expect(await filled(`Found m/z${sep}Intensity\n300.1239${sep}900\n\n${x}\n${c}${sep}100\n`, name), `${x} after ${JSON.stringify(sep)}`).toBe('');
    }
  });
  it('a second table with names of its own, and a title that says it is calculated', async () => {
    const texts: string[] = [];
    for (const sep of [',', '\t', '    ']) for (const [x, y] of [['Model', 'Sample'], ['Berechnet', 'Gefunden'], ['\u7406\u8bba\u503c', '\u5b9e\u6d4b\u503c'], ['Lit.', 'This work']]) for (const between of ['', 'Compound 2\n']) texts.push(`Found m/z${sep}Calc. m/z\n300.1239${sep}300.1234\n\n${between}${x}${sep}${y}\n${c}${sep}${f}\n`);
    for (const t of texts) expect(await filled(t, t.includes(',') ? 'a.csv' : 'a.txt'), JSON.stringify(t)).not.toBe(c);
    for (const [sep, name] of [[',', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt'], [' ', 'a.txt']]) for (const x of ['Reference', 'Simulated', 'Model', 'Calculated', 'Calculated m/z', "Calc'd m/z"]) {
      const t = `Measured m/z${sep}Intensity\n300.1234${sep}900\n301.1268${sep}90\n302.1290${sep}9\n\n${x}${sep}Intensity\n${c}${sep}900\n167.0896${sep}90\n`;
      expect(await filled(t, name), JSON.stringify(t)).toBe('');
    }
    for (const x of ['Calculated spectrum', 'Calculated', 'Predicted peaks', 'Model spectrum', 'Theoretical values']) for (const [sep, name] of [[',', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt']]) for (const head of [`m/z${sep}Intensity\n`, '']) { const t = `${x}\n${head}${c}${sep}100\n167.0896${sep}10.2\n168.0921${sep}1.0\n`; expect(await filled(t, name), JSON.stringify(t)).toBe(''); }
  });
  it('words over two columns that are both headed mass, and two both called measured', async () => {
    for (const [x, y] of [['Calculated', 'Gefunden'], ['Calc. Lock', 'Act.'], ['Calculated', 'Lock-corrected'], ['Calculated', 'Found']]) { const t = `${x},${y}\nmass,mass\n${c},${f}\n`; expect(await filled(t, 'a.csv'), t).not.toBe(c); }
    for (const h of ['Act. mass,Detected mass', 'Found m/z,Measured m/z']) expect(await filled(`${h}\n${c},${f}\n`, 'a.csv'), h).not.toBe(c);
  });
});

describe('a value the report itself calls calculated is never filled in, however far it is from the one calculated here', () => {
  // no source needed: made-up values, near 166.0863 but not equal to it, and that of the ion's 13C peak
  const values = ['166.0860', '166.0865', '166.0868', '166.0871', '166.086', '167.0891'];
  it('in running text, also with its word on the line before', async () => {
    for (const v of values) for (const t of [`HRMS (ESI) calcd for C9H12NO2\n${v}.\n`, `300.1239 found, ${v} calcd\n`, `300.1239 (found), ${v} (calculated)\n`, `C9H12NO2 requires ${v}\n`, `Calculated m/z: ${v}\n`, `Theoretical mass ${v}, found 300.1239\n`]) expect(await filled(t), JSON.stringify(t)).toBe('');
    expect(await filled(`HRMS (ESI) calcd for C9H12NO2\n166.0865, found 166.0871.\n`)).toBe('166.0871');
    expect(await filled(`HRMS (ESI) calcd for C9H12NO2\n166.0865, found\n166.0871.\n`)).not.toBe('166.0865');
  });
  it('in a column that says so, or a list under such a title', async () => {
    for (const v of values) for (const [sep, name] of [[',', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt'], [' ', 'a.txt']]) {
      for (const [x, y] of [['Calc. m/z', 'm/z'], ['Theoretical m/z', 'Found m/z'], ['Calcd mass', 'Measured mass']]) for (const rows of [1, 3]) { const t = `${x}${sep}${y}\n${`${v}${sep}300.1239\n`.repeat(rows)}`; expect(await filled(t, name), JSON.stringify(t)).toBe(''); }
      for (const x of ['Calculated spectrum', 'Theoretical isotope pattern', 'Simulated spectrum of C9H12NO2']) for (const head of ['', `m/z${sep}Intensity\n`]) { const t = `${x}\n${head}${v}${sep}100\n170.0957${sep}10\n`; expect(await filled(t, name), JSON.stringify(t)).toBe(''); }
    }
  });
  it('but the measured one beside it, or in another part of the report, still is', async () => {
    // (no source needed: made-up values)
    for (const t of ['Calc. m/z\tFound m/z\n166.0865\t166.0871\n', 'Calculated spectrum\nm/z\tIntensity\n166.0865\t100\n\nMeasured spectrum\nm/z\tIntensity\n166.0871\t900\n', 'Calculated m/z: 166.0865\nFound m/z: 166.0871\n']) expect(await filled(t), JSON.stringify(t)).toBe('166.0871');
  });
});

describe('only a spectrum fills the Found box; a report\'s values are for the chemist to choose', () => {
  const read = async (text: string, name: string) => chooseMatch([await readReport(bytes(text), name)], peaks, 10);
  const empty = (): Record<string, unknown> => ({ found: '' });
  const mgf = (title: string, more = ''): string => `BEGIN IONS\nTITLE=${title}\nMSLEVEL=1\n${more}166.0869 900\n167.0902 90\n170.1000 5\nEND IONS\n`;
  const jdx = (title: string): string => `##TITLE= ${title}\n##JCAMP-DX= 4.24\n##DATA TYPE= MASS SPECTRUM\n##PEAK TABLE= (XY..XY)\n166.0869, 900\n167.0902, 90\n##END=\n`;
  it('fills from the peaks of a data file, unless its title calls it calculated', async () => {
    for (const [text, name] of [[mgf('scan 1'), 'a.mgf'], [jdx('sample'), 'a.jdx']]) {
      const v = empty(), m = await read(text, name);
      expect([updateFound(v, m), v.found]).toEqual(['filled', '166.0869']);
      expect(m!.candidates).toBeUndefined();
    }
    for (const [text, name] of [[mgf('Calculated spectrum'), 'a.mgf'], [jdx('Theoretical isotope pattern'), 'a.jdx']]) {
      const v = empty(), m = await read(text, name);
      // (no source needed: made-up values)
      expect([updateFound(v, m), v.found, m!.candidates!.map((k) => formatMz(k.mz))]).toEqual(['', '', ['166.0869']]);
    }
  });
  it('nor when a title of any data file has a word for calculated joined to others', async () => {
    const packed = (v: number): string => btoa(String.fromCharCode(...new Uint8Array(new Float64Array([v]).buffer)));
    const array = (kind: string, v: number): string => `<binaryDataArray><cvParam accession="MS:1000523"/><cvParam accession="${kind}"/><binary>${packed(v)}</binary></binaryDataArray>`;
    // (no source needed: a made-up peak)
    const mzml = (title: string, run = 'run1', file = 'run1.raw'): string => `<mzML><sourceFileList><sourceFile id="f" name="${file}" location="x"/></sourceFileList><run id="${run}"><spectrumList><spectrum id="scan=1"><cvParam accession="MS:1000511" value="1"/><cvParam accession="MS:1000127"/><cvParam cvRef="MS" accession="MS:1000796" name="spectrum title" value="${title}"/><binaryDataArrayList>${array('MS:1000514', 166.0869)}${array('MS:1000515', 100)}</binaryDataArrayList></spectrum></spectrumList></run></mzML>`;
    const after = async (text: string, name: string): Promise<unknown> => { const v = empty(); updateFound(v, await read(text, name)); return v.found; };
    for (const x of ['calc_benzocaine', 'Calculation for C9H12NO2', 'benzocaine-calcd', 'Benzocaine (calc.)', 'theory_1', 'benzocaine_theor', 'Simulation 3', 'predictedMS', 'Isotope_pattern', 'Computational']) {
      for (const [text, name] of [[mgf(x), 'a.mgf'], [jdx(x), 'a.jdx'], [mzml(x), 'a.mzML'], [mzml('scan 1', x), 'a.mzML'], [mzml('scan 1', 'run1', `${x}.txt`), 'a.mzML']]) expect(await after(text, name), text.slice(0, 400)).toBe('');
    }
    for (const x of ['Calcitriol standard', 'scan 12', 'calcium salt']) for (const [text, name] of [[mgf(x), 'a.mgf'], [jdx(x), 'a.jdx'], [mzml(x), 'a.mzML']]) expect(await after(text, name), `${name} ${x}`).toBe('166.0869');
  });
  it('and not from the m/z an instrument was set to', async () => {
    const v = empty(), m = await read(`BEGIN IONS\nTITLE=scan 2\nPEPMASS=${c}\nMSLEVEL=2\n120.0444 900\n94.0651 90\nEND IONS\n`, 'a.mgf');
    expect([updateFound(v, m), v.found]).toEqual(['', '']);
    expect(m!.candidates).toMatchObject([{ unsure: true }]);
  });
  it('never fills from any other report, whatever its words say', async () => {
    const texts: [string, string][] = [
      [`(calcd): ${c} (found): 166.0870\n`, 'a.txt'], ['No. m/z Intensity (%)\n1 166.0865 0\n2 166.0870 100\n3 167.0902 10\n', 'a.txt'],
      [`Status,Expected m/z,Observed m/z\nFound,${c},166.0869\n`, 'a.csv'], [`\u8ba1\u7b97\u503c m/z,\u5b9e\u6d4b\u503c m/z\n${c},166.0870\n`, 'a.csv'],
      [`Computed spectrum: Benzocaine\nm/z,Intensity\n${c},100\n`, 'a.csv'], [`Found m/z: ${f}\n`, 'a.txt'], ['m/z\tIntensity\n(Da)\t(cps)\n166.0869\t900\n', 'a.txt'], ['166.086\n', 'a.txt'],
    ];
    for (const [t, name] of texts) { const v = empty(); expect([updateFound(v, await read(t, name)), v.found], JSON.stringify(t)).toEqual(['', '']); }
    // (and the measured one is among those listed)
    for (const [i, want] of [[0, '166.0870'], [1, '166.0870'], [2, '166.0869'], [3, '166.0870'], [5, f], [6, '166.0869']] as const) expect((await read(...texts[i]))!.candidates!.map((k) => formatMz(k.mz)), texts[i][0]).toContain(want);
  });
  it('lists each value with its line and heading, the likeliest first, and none the report only calls calculated', async () => {
    const m = await read(`Sample 3a\nIon\tCalc. m/z\tFound m/z\n[M+H]+\t166.0862\t${f}\n\nm/z\tIntensity\n166.0874\t12\n`, 'a.txt');
    expect(m!.ask).toBe(true);
    // (no source needed: made-up values)
    expect(m!.candidates!.map((k) => [formatMz(k.mz), k.line])).toEqual([[f, { row: `[M+H]+ | 166.0862 | ${f}`, head: 'Ion | Calc. m/z | Found m/z' }], ['166.0874', { row: '166.0874 | 12', head: 'm/z | Intensity' }]]);
    // (equal values, one of them measured: still listed, with the line that says so)
    expect((await read(`Calculated m/z: ${c}\nFound m/z: ${c}\n`, 'a.txt'))!.candidates!.map((k) => k.line)).toEqual([{ row: `Found m/z: ${c}` }]);
    expect((await read(`calcd ${c}, found ${c}\n`, 'a.txt'))!.candidates).toHaveLength(1);
  });
  it('a value chosen stays, whatever the reports say later, until one is typed', async () => {
    const v = empty(), m = await read(`Found m/z: ${f}\n`, 'a.txt');
    pickFound(v, m!.candidates![0]);
    // (no source needed: made-up values)
    expect([v.found, v.found_from, foundIsPicked(v)]).toEqual([f, { file: 'a.txt', mz: 166.0871, measured: true, picked: true }, true]);
    for (const other of [null, m, await read(mgf('scan 1'), 'b.mgf')]) { expect(updateFound(v, other)).toBe(''); expect(v.found).toBe(f); }
    v.found = '166.0880';
    expect([updateFound(v, m), v.found, 'found_from' in v]).toEqual(['', '166.0880', false]);
  });
  it('a value the box holds is never changed or cleared by reading a report again', async () => {
    const spectrum = await readReport(bytes(mgf('scan 1')), 'b.mgf');
    // (no source needed: made-up values)
    const texts = [`Found m/z: ${f}\n`, `Calculated spectrum\nm/z    Intensity\n${c}  100\n\nPeak list\nm/z    Intensity\n${f}  1000\n`, `Predicted formula C9H12NO2: m/z ${f}\n`, 'No masses\n', `Calculated m/z: ${f}\n`];
    for (const t of texts) for (const from of [{ file: 'a.txt', mz: 166.0871, measured: true }, { file: 'a.txt', mz: 166.0871 }, { file: 'gone.txt', mz: 166.0871 }]) {
      const v: Record<string, unknown> = { found: f, found_from: { ...from } }, was = structuredClone(v), report = await readReport(bytes(t), 'a.txt');
      for (const reports of [[report], [spectrum, report], [spectrum], []]) for (const of of [peaks, [{ ...peaks[0], mz: 300.1 }]]) { expect(updateFound(v, chooseMatch(withFilledFrom(reports, v), of, 10)), t).toBe(''); expect(v, t).toEqual(was); }
    }
    // (also one beyond the most that are listed)
    const many = await readReport(bytes(`m/z,Intensity\n${Array.from({ length: 12 }, (_, i) => `${(166.0866 + i / 10000).toFixed(4)},9`).join('\n')}\n`), 'a.csv'), v = { found: '166.0877', found_from: { file: 'a.csv', mz: 166.0877 } };
    expect(keptCandidate(v, chooseMatch(withFilledFrom([many], v), peaks, 10))?.mz).toBe(166.0877);
  });
  it('a value filled from a report goes with it when that is removed, and one chosen or typed stays', () => {
    const from = { file: 'a.mgf', mz: 166.0871 };
    const after = (v: Record<string, unknown>, file: string): unknown => { reportRemoved(v, file); return v; };
    expect(after({ found: f, found_from: { ...from } }, 'a.mgf')).toEqual({ found: '' });
    expect(after({ found: f, found_from: { ...from } }, 'b.mgf')).toEqual({ found: f, found_from: from });
    expect(after({ found: f, found_from: { ...from, picked: true } }, 'a.mgf')).toEqual({ found: f });
    expect(after({ found: '166.0880', found_from: { ...from } }, 'a.mgf')).toEqual({ found: '166.0880' });
  });
  it('lists a measured value under a calculated spectrum or a line that wraps after "found"', async () => {
    // (no source needed: made-up values)
    const list = `m/z    Intensity\n${f}    1000\n167.0903    99\n`, first = async (t: string) => { const [k] = (await read(t, 'a.txt'))?.candidates ?? []; return k && !k.unsure ? formatMz(k.mz) : ''; };
    for (const over of ['Peak list', 'Sample 3', 'Mass spectrum', 'Results', 'Acquired 12 March']) expect(await first(`Theoretical isotope pattern\nm/z    Intensity\n${c}    100\n167.0896    10\n\n${over}\n${list}`), over).toBe(f);
    for (const t of [`Calculated using 5 ppm tolerance\n${list}`, `Calculated m/z\n${c}\n\nPeak List\n${list}`, `HRMS (ESI+) m/z calcd for C9H12NO2 [M+H]+, found:\n${f}.\n`, `Calcd for C9H12NO2 [M+H]+:\n${f} (found), ${c} (calcd)\n`, `calcd for C9H12NO2 [M+H]+:\n${c}; found:\n${f}\n`, `calcd for\nC9H12NO2 ${c} found\n${f}.\n`, `Predicted formula C9H12NO2: m/z ${f}\n`]) expect(((await read(t, 'a.txt'))?.candidates ?? []).map((k) => formatMz(k.mz)), t).toContain(f);
  });
  it('shows the heading over a value, not a line between or over it that is none', async () => {
    const head = async (t: string) => (await read(t, 'a.txt'))!.candidates!.find((k) => formatMz(k.mz) === f)!.line!.head;
    expect(await head(`Calc. m/z\tMeas. m/z\n(Da)\t(Da)\n${c}\t${f}\n`)).toBe('Calc. m/z | Meas. m/z');
    expect(await head(`Calculated\tMeasured\nm/z\tm/z\n${c}\t${f}\n`)).toBe('Calculated | Measured / m/z | m/z');
    for (const between of ['Page 2 of 3', 'Operator: jdoe', 'Printed by Example Lab']) expect(await head(`m/z\tIntensity\n120.0444\t5\n${between}\n${f}\t1000\n`), between).toBe('m/z | Intensity');
    expect((await read(`m/z,Intensity\n${f},100\n`, 'a.csv'))!.candidates![0].line).toEqual({ row: `${f},100`, head: 'm/z,Intensity' });
    expect((await read(`${c} (calcd); found\n${f}.\n`, 'a.txt'))!.candidates![0].line!.row).toBe(`${c} (calcd); found ${f}.`);
  });
});

describe('ordinary reports still give a measured value', () => {
  it('under names with no m/z in them, beside other columns, and in a header of single spaces', async () => {
    const texts: [string, string[]][] = [
      ['Compound|Calcd|Found', ['3a', c, c]], ['Calculated|Found', [c, c]], ['Calc.|Obs.', [c, c]], ['Theoretical|Experimental', [c, c]], ['Expected|Observed', [c, c]], ['HRMS calcd|HRMS found', [c, c]],
      ['Calcd [M+H]+|Found [M+H]+', [c, c]], ['Exact mass|Found|ppm', [c, c, '0.0']], ['Calc. m/z|Found', [c, c]], ['Formula|Calcd|Found|Error (ppm)', ['C9H12NO2', c, c, '0.0']],
      ['Formula|Score|Mass|Calc Mass|m/z|Calc m/z|Diff (ppm)', ['C9H11NO2', '99.1', '165.0790', '165.0790', c, c, '0.1']], ['Calc. m/z|Observed m/z (average)', [c, c]], ['Calc. m/z|Lock-corrected measured m/z', [c, c]],
    ];
    const bad: string[] = [];
    for (const [h, row] of texts) for (const [text, name] of layouts(h.split('|'), row)) { const got = await filled(text, name); if (got !== c) bad.push(`${JSON.stringify(text)}: ${got}`); }
    for (const [h, row] of [['Meas. m/z # Ion Formula m/z err [ppm] mSigma # mSigma Score rdb Conf N-Rule', `${c} 1 C9H12NO2 ${c} 0.1 1.2 1 100.00 4.5 even ok`], ['m/z Theo. Mass Delta (ppm) RDB equiv. Composition', `${c} ${c} 0.10 4.5 C9 H12 O2 N`], ['Mass Calc. Mass mDa PPM DBE i-FIT Formula', `${c} ${c} 0.0 0.0 4.5 50.1 C9 H12 N O2`],
      ['Meas. m/z Pred. m/z Df (mDa) Df (ppm) Iso DBE Formula Score', `${c} ${c} 0.0 0.0 98 4.5 C9H11NO2 99.1`]]) { const got = await filled(`${h}\n${row}\n`); if (got !== c) bad.push(`${h}: ${got}`); }
    none(bad);
  });
  it('in a sentence with the calculated one after it, and under a title that says measured', async () => {
    for (const t of [`found ${c} (calcd ${c})`, `found ${c}, calcd ${c}`, `Found: ${c} (calculated for C9H12NO2: ${c})`, `Found: ${c}, Calculated: ${c}, Difference: 0.1 ppm`, `Measured m/z: ${c} (theoretical: ${c}, 0.1 ppm)`, `Observed ${c} (expected ${c})`, `LRMS n/a. HRMS found ${c}; C9H12NO2 requires ${c}`]) expect(await filled(`${t}\n`), t).toBe(c);
    for (const x of ['Measured spectrum', 'Observed spectrum', 'Experimental data', 'Measured', 'Found', 'Observed peaks', 'Spectrum']) for (const [sep, name] of [[',', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt']]) { const t = `${x}\nm/z${sep}Intensity\n${c}${sep}900\n167.0896${sep}90\n168.0921${sep}9\n`; expect(await filled(t, name), JSON.stringify(t)).toBe(c); }
  });
  it('that is not the calculated one', async () => {
    for (const [text, name] of [[`m/z,Accurate mass,Abund\n${c},${f},900\n`, 'a.csv'], [`m/z (th.),m/z (exp.)\n${c},${f}\n`, 'a.csv'], [`Exp. m/z\n${f}\n`, 'a.txt']]) expect(await filled(text, name), text).toBe(f);
  });
  it('that is equal to the calculated one', async () => {
    for (const [text, name] of [[`m/z,Intensity\n${c},900\n167.0896,90\n`, 'a.csv'], [`m/z    Intensity\n${c}    900\n167.0896    90\n`, 'a.txt'], [`${c}\t1.2E6\n167.0896\t1.2E5\n168.0921\t9.0E3\n`, 'a.txt'], [`Calcd ${c}, found ${c}\n`, 'a.txt'], [`Calc. m/z,Found m/z\n${c},${c}\n`, 'a.csv'], [`Peak List\nm/z\tz\tAbund\n${c}\t1\t1204233\n167.0896\t1\t120423\n`, 'a.txt'], [`Mass    Calc. Mass    mDa    PPM    DBE    Formula\n${c}    ${c}    0.0    0.0    4.5    C9 H12 N O2\n`, 'a.txt'], [`Accurate Mass Report\n${c}  900\n167.0896  90\n`, 'a.txt'], [`Lock mass: on\nMass Calibration: passed\nm/z    Intensity\n${c}    900\n`, 'a.txt'], [`Meas. m/z    #    Ion Formula    m/z    err [ppm]\n${c}    1    C9H12NO2    ${c}    0.0\n`, 'a.txt']]) expect(await filled(text, name), text).toBe(c);
  });
});

describe('a value is filled in only from a shape that surely says it was measured, however it was found', () => {
  const g = '166.0867';
  it('never the calculated one, in tables that go on, titles, wraps and names of one space', async () => {
    const texts: [string, string][] = [
      [`HRMS calcd for\nC9H12NO2 ${c} found\n${g}\n`, 'a.txt'], [`166.0870 found, ${c} calcd\n`, 'a.txt'], [`Target,Formula,m/z\nA,C9H12NO2,${c}\n`, 'a.csv'], [`Predicted,m/z\nA,${c}\n`, 'a.csv'], [`Target,Formula,m/z,Intensity\nA,C9H12NO2,${c},900\n`, 'a.csv'],
      [`Measured m/z,Intensity\n300.1234,900\n\nCalculated spectrum\nCompound 3\nm/z,Intensity\n${c},100\n167.0896,10\n`, 'a.csv'], [`Calc. m/z,m/z,Calibrated m/z\n${c},${c},${f}\n`, 'a.csv'], [`Exact mass,m/z,Result\n165.0790,${c},${f}\n`, 'a.csv'],
      [`Target: 3a\nExp. m/z: ${c}\n`, 'a.txt'], [`Calcd for C20H20: 260.1560\nExp. m/z: ${c}\n`, 'a.txt'], [`Calcd 260.1560\nExp. m/z,Intensity\n${c},900\n`, 'a.csv'],
      ...['m/z,Other', 'Mass A,Mass B', 'Lab,Result'].flatMap((h) => ['', '\n', 'Compound 2\n'].map((gap): [string, string] => [`Found m/z,Calc. m/z\n300.1239,300.1234\n${gap}${h}\n${c},${f}\n`, 'a.csv'])),
      [`Found\nMass A,Mass B\n${c},${f}\n`, 'a.csv'], [`Found\nA    B\n${c}    ${f}\n`, 'a.txt'], [`Parent m/z Calculated\n${c} ${c}\n`, 'a.txt'], [`Parent m/z Calculated\n${`${f} ${c}\n`.repeat(4)}`, 'a.txt'], [`Calculated spectrum of aspirin\n${c}  100\n167.0896  10\n`, 'a.txt'],
    ];
    for (const [t, name] of texts) expect(await filled(t, name), JSON.stringify(t)).not.toBe(c);
  });
  it('under a word, a title or a name not known here, in every layout', async () => {
    const bad: string[] = [];
    for (const x of ['Predicted', 'Library', 'Standard', 'Reference', 'Theoretical', 'Berechnet', 'Hypothetical', 'Parent', 'Result', 'Compound', 'Database']) for (const [sep, name] of [[',', 'a.csv'], [';', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt'], [' ', 'a.txt']]) for (const n of [1, 4]) {
      const two = `${c}${sep}${f}\n`.repeat(n);
      for (const t of [`${x}${sep}Model\n${two}`, `${x} m/z${sep}Other m/z\n${two}`, ...(CALC.includes(x) ? [] : [`m/z${sep}${x}\n${two}`]), `Found\n${x}${sep}Model\n${two}`, `${x} m/z${sep}m/z${sep}Second${sep}Intensity\n${`${c}${sep}${c}${sep}${f}${sep}900\n`.repeat(n)}`]) { const got = await filled(t, name); if (got === c) bad.push(`${name} ${JSON.stringify(t)}`); }
    }
    none(bad);
  }, 60_000);
  it('the peak of a profile under "m/z Intensity (%)", not a point beside it', async () => {
    // (no source needed: a made-up peak at 166.0875, with points of no intensity around it)
    const points = Array.from({ length: 40 }, (_, i) => `${(166.0765 + i * 0.0005).toFixed(4)} ${Math.round(1000 * Math.exp(-(((i - 22) / 2) ** 2)))}`).join('\n');
    expect(await filled(`m/z Intensity (%)\n${points}\n`)).toBe('166.0875');
  });
  it('and ordinary tables that go on over a page or a compound still give theirs', async () => {
    for (const [t, want] of [[`m/z,Intensity\n150.1000,900\nPage 2\n${c},90\n`, c], [`m/z,Intensity\n150.1000,900\nCompound 3a\n${c},90\n`, c], [`Found m/z,Calc. m/z\n300.1239,300.1234\nPage 2\n${c},${c}\n`, c], [`Exp.,Calc. m/z,Found m/z\n1,${c},${f}\n`, f], [`Exp.,m/z,Calc. m/z\n1,${c},${c}\n`, c], [`Calcd,Found\nm/z,m/z\n${c},${c}\n`, c]]) expect(await filled(t, 'a.csv'), JSON.stringify(t)).toBe(want);
    for (const t of [`Found (ESI, positive) ${c}`, `Calc'd ${c}; found ${c}`, `[M]+ calcd ${c}, found ${c}`]) expect(await filled(t), t).toBe(c);
  });
  it('not from a pair of words before a pair of numbers, a calculated list, or a title that also has "found"', async () => {
    const texts: [string, string][] = [
      ...['HRMS (ESI) calcd, found: @, #', 'Calcd; Found: @; #', 'm/z (calcd, found) @, #', 'HRMS (calcd., found) m/z: @, #', 'HRMS calcd (found) @ (#)', 'calcd and (found): @ (#)', 'HRMS calcd | found: @ | #', 'HRMS: calculated, measured: @, #', 'Exact mass, found: @, #', 'Found: C9H12NO2, @', 'Observed ion: C9H12NO2 @', 'Found: @ (simulated)', 'm/z: @ (100.0%), 167.0896 (9.7%)'].map((t): [string, string] => [`${t.replace('@', c).replace('#', f)}\n`, 'a.txt']),
      ...['Exact mass', 'Target m/z', 'Calculated monoisotopic m/z', 'Generated peaks', 'In silico spectrum', 'Ideal distribution for C9H12NO2', 'C9H12NO2+'].flatMap((h) => [' ', '  ', '\t'].map((sep): [string, string] => [`${h}\n${c}${sep}100\n167.0896${sep}10\n`, 'a.txt'])),
      [`Calculated spectrum\nPeaks found: 2\nm/z,Intensity\n${c},100\n167.0896,10\n`, 'a.csv'], [`Formula,m/z,Abundance\nC9H12NO2,${c},100\n`, 'a.csv'], [`Species    m/z    Abundance\n[M+H]+    ${c}    100\n`, 'a.txt'], [`m/z,abundance,13C,2H\n${c},100,0,0\n167.0896,10,1,0\n`, 'a.csv'], [`Precursor m/z,Intensity\n${c},900\n`, 'a.csv'],
    ];
    const bad: string[] = [];
    for (const [t, name] of texts) { const got = await filled(t, name); if (got === c) bad.push(JSON.stringify(t)); }
    none(bad);
  });
  it('and the tables programs print, their settings, units and rows with no value still give the measured one', async () => {
    const texts: [string, string][] = [
      ['Meas. m/z # Ion Formula m/z err [ppm] mSigma rdb e\u00af Conf N-Rule\n@ 1 C9H12NO2 @ 0.0 1.2 4.5 even ok\n', 'a.txt'], ['Mass Calc. Mass mDa PPM DBE i-FIT Norm Conf(%) Formula\n@ @ 0.0 0.0 4.5 50.1 0.1 99.0 C9 H12 N O2\n', 'a.txt'],
      ['Rank Score Formula (M) Ion Meas. m/z Pred. m/z Df (mDa) Df (ppm) Iso DBE\n1 99.1 C9 H11 N O2 [M+H]+ @ @ 0.0 0.0 98.1 5.0\n', 'a.txt'], ['Mass Intensity Calc. Mass Mass Difference (mmu) Mass Difference (ppm) Possible Formula Unsaturation Number\n@ 4523 @ 0.0 0.0 C9 H12 N O2 4.5\n', 'a.txt'],
      ['Reference: Example 123\nMethod: ESI_pos_standard.m\nComputer: Example\nm/z\tIntensity\n@\t452389\n167.0896\t45238\n', 'a.txt'], ['Mass/Charge, Da\tIntensity, cps\n@\t452389\n167.0896\t45238\n', 'a.txt'], ['m/z\tAbsolute Intensity\tRelative Intensity\n@\t4523.891\t100.00\n167.0896\t452.112\t9.99\n', 'a.txt'],
      ['Component name\tNeutral mass (Da)\tObserved neutral mass (Da)\tObserved m/z\tMass error (mDa)\n3a\t165.0790\t165.0790\t@\t0.0\n', 'a.txt'], ['Calculated m/z,Found m/z\n(Da),(Da)\n@,@\n', 'a.csv'], ['Ion,Calculated m/z,Found m/z\n[M+Na]+,n.d.,n.d.\n[M+H]+,@,@\n', 'a.csv'],
      ['Sample no: 5  Found: @\n', 'a.txt'], ['Notebook no: AB-5, HRMS found @\n', 'a.txt'], ['calcd @, found MH+ @\n', 'a.txt'], ['Calcd for M+H: @; Found M+H: @\n', 'a.txt'],
    ];
    const bad: string[] = [];
    for (const [t, name] of texts) { const got = await filled(t.replaceAll('@', c), name); if (got !== c) bad.push(`${JSON.stringify(t)}: ${got}`); }
    none(bad);
  });
});

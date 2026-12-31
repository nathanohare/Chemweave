// @vitest-environment jsdom
//
// SI Projects: what the outside review of the fixes for wrong SI values found (coordinators #2820). Files are written here by hand.
//
// m/z values are from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503,
// N 14.00307400, O 15.99491462) less one electron, 0.00054858 (CODATA 2018): benzocaine C9H11NO2 [M+H]+ = 166.0863.
import { describe, expect, it } from 'vitest';
import type { Peak } from '../src/si/chem';
import { chooseMatch, decodeAsdfLine, differsMessage, formatMz, readJcamp, readNetcdf, readReport, updateFound } from '../src/si/ms-reports';
import * as I from '../src/si/si-import';
import { matchingBlocks } from '../src/si/py';
import { rowFields } from '../src/si/ms-parse';
import { checkAgainstSi, useSiValue, type SiData, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import type { DocText } from '../src/document/document';

const CALC = 166.0863, FOUND = 166.0871;
const c = CALC.toFixed(4), f = FOUND.toFixed(4);
const bytes = (t: string) => new TextEncoder().encode(t);
const peaks: Peak[] = [{ mz: 166.08626, abundance: 100, formula: 'C9H12NO2', mono: true }];
/** The value offered first for the Found box and not said to be perhaps the calculated one ('' for none): a report's text never fills the box itself. */
const filled = async (text: string, name = 'a.txt'): Promise<string> => {
  const value: Record<string, unknown> = { found: '' };
  const m = chooseMatch([await readReport(bytes(text), name)], peaks, 10);
  expect(updateFound(value, m)).toBe('');
  return m && !m.unsure ? formatMz(m.mz) : '';
};
/** A header and a row, in each layout a report has. */
const layouts = (head: string[], row: string[]): [string, string][] => [[',', 'a.csv'], [';', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt']].map(([sep, name]) => [`${head.join(sep)}\n${row.join(sep)}\n`, name]);

describe('HRMS reports: the calculated m/z is never the Found value', () => {
  const pairs: [string, string][] = [['Exact m/z', 'Accurate m/z (meas.)'], ['Exact m/z', 'Accurate mass (found)'], ['Exact m/z', 'Exp.'], ['Exact m/z', 'Expt.'], ['Exact mass (calc.)', 'Accurate mass (meas.)']];
  for (const [calc, found] of pairs) {
    it(`${calc} beside ${found}`, async () => {
      for (const [text, name] of [...layouts([calc, found], [c, f]), ...layouts([found, calc], [f, c])]) expect(await filled(text, name), JSON.stringify(text)).toBe(f);
    });
  }
  it('"Calculated accurate m/z" in a line of text', async () => {
    expect(await filled(`Calculated accurate m/z: ${c}\nFound: ${f}\n`)).toBe(f);
    expect(await filled(`Theoretical accurate mass ${c}\nMeasured accurate mass ${f}\n`)).toBe(f);
    expect(await filled(`Calculated accurate m/z: ${c}\n`)).toBe('');
  });
  it('a heading with its value under it', async () => {
    for (const head of ['Tgt (m/z)', 'Pred. (m/z)', 'Computed (m/z)', 'Tgt. m/z', 'Calculated (m/z)']) {
      expect(await filled(`${head}\n${c}\nFound (m/z)\n${f}\n`), head).toBe(f);
      expect(await filled(`${head}\n${c}\n`), head).toBe('');
    }
  });
  it('headings that no word list knows: nothing is filled in, and the page says why', async () => {
    for (const [head, row] of [[['Ref. m/z', 'm/z'], [c, f]], [['Mass A', 'Mass B'], [c, f]], [['Hypothetical', 'Result'], [c, f]], [['m/z', 'Library m/z'], [f, c]]]) {
      for (const [text, name] of layouts(head, row)) expect(await filled(text, name), JSON.stringify(text)).not.toBe(c);
    }
    const m = chooseMatch([await readReport(bytes(`Ref. ion    Ion\n${c}    ${f}\n`), 'a.txt')], peaks, 10);
    expect(m).toMatchObject({ unsure: true });
  });
  it('two masses with no headings at all, and two under one calculated heading', async () => {
    for (const sep of [',', ';', '\t']) for (const row of [[c, f, '900'], [f, c, '900'], [c, f]]) {
      expect(await filled(`${row.join(sep)}\n`, 'a.csv'), row.join(sep)).not.toBe(c);
      expect(await filled(`${row.join(sep)}\n`.repeat(3), 'a.csv'), row.join(sep)).toBe('');
    }
    expect(await filled(`${c}    ${f}\n`)).toBe('');
    for (const head of ['Calculated (m/z)', 'Theoretical mass', 'Expected m/z']) for (const [text, name] of [[`${head}\n${c}    ${f}\n`, 'a.txt'], [`${head}\n${c}\n${f}\n`, 'a.txt'], [`${head}\n${c}\n`, 'a.csv'], [`${head},Formula\n${c},C9H12NO2\n`, 'a.csv']]) expect(await filled(text, name), JSON.stringify(text)).not.toBe(c);
  });
  it('calculated headings of a table, whatever the word', async () => {
    for (const word of ['Theor.', 'Theoretical', 'Tgt', 'Target', 'Expected', 'Pred.', 'Computed', 'Required', 'Calcd']) for (const mass of ['m/z', 'Mass']) for (const [text, name] of layouts([`${word} ${mass}`, 'Intensity'], [c, '900'])) expect(await filled(text, name), JSON.stringify(text)).toBe('');
  });
  it('"accurate mass" after a word for the calculated one, and "Exp." beside a measured one', async () => {
    for (const text of [`Calcd for [M+H]+ accurate mass ${c}, found ${f}`, `Theoretical [M+H]+ accurate mass: ${c}\nFound: ${f}`, `Calcd exact mass ${c}; found accurate mass ${f}`, `Found exact mass: ${f}`, `Exp. m/z ${c}, obs. m/z ${f}`]) expect(await filled(`${text}\n`), text).toBe(f);
    for (const text of [`Calculated (accurate mass): ${c}`, `Calculated: accurate m/z ${c}`, `Calcd monoisotopic accurate mass ${c}`, 'Exact m/z: 166.0868', 'Exact m/z,Formula\n166.0868,C9H12NO2']) expect(await filled(`${text}\n`, text.includes(',') ? 'a.csv' : 'a.txt'), text).toBe('');
    for (const [a, b] of [['Exp. m/z', 'Obs. m/z'], ['Exp. Mass', 'Meas. Mass'], ['Calculated accurate m/z', 'Measured accurate m/z'], ['Calc. m/z', 'Measured accurate m/z'], ['Monoisotopic mass', 'Exp. exact mass'], ['Ref. m/z', 'm/z'], ['Simulated m/z', 'm/z']]) for (const [text, name] of layouts([a, b], [c, f])) expect(await filled(text, name), JSON.stringify(text)).toBe(f);
  });
  it('a simulated isotope pattern is no list of measured peaks', async () => {
    expect(await filled(`Isotope pattern for C9H12NO2+\nm/z    Abundance\n${c}    100.0\n167.0896    10.2\n`)).toBe('');
    for (const head of ['Simulated m/z', 'Ref. m/z']) expect(await filled(`${head},Rel. Intensity\n${c},100\n167.0896,10.2\n`, 'a.csv'), head).toBe('');
  });
  it('names that no word list has, "Exp." for the expected one, and a mass without the electron', async () => {
    for (const [a, b, want] of [['Exp. m/z', 'Act. m/z', f], ['Exp. m/z', 'm/z', '']]) for (const [text, name] of layouts([a, b, 'Abund'], [c, f, '900'])) expect(await filled(text, name), JSON.stringify(text)).toBe(want);
    expect(await filled(`Exp. m/z: ${c}\nObs. m/z: ${f}\n`)).toBe(f);
    expect(await filled(`Exp. m/z: ${f}\n`)).toBe(f);
    for (const head of ['Monoisotopic m/z', 'Formula m/z', 'Library m/z', 'Exact m/z']) for (const v of [c, '166.0868']) for (const [text, name] of layouts([head, 'Abund'], [v, '900'])) expect(await filled(text, name), JSON.stringify(text)).toBe('');
    for (const head of ['Exact m/z', 'Peak m/z', 'Precursor m/z']) for (const [text, name] of layouts([head, 'Abund'], [f, '900'])) expect(await filled(text, name), JSON.stringify(text)).toBe(f);
  });
  it('ordinary peak lists fill in a value equal to the calculated one', async () => {
    for (const [text, name] of [[`${c}    900\n167.0896    90\n`, 'a.txt'], [`${c},1.2E6\n167.0896,1.2E5\n`, 'a.csv'], [`m/z;I\n${c};900\n`, 'a.csv'], [`Mass    RA\n${c}    100\n`, 'a.txt'], [`m/z    Rel. Int.\n${c}    100\n`, 'a.txt'], [`m/z    %\n${c}    100\n`, 'a.txt'], [`m/z,Formula,ppm\n${c},C9H12NO2,0.2\n`, 'a.csv'], [`${c},1.00\n167.0896,0.10\n168.0921,0.01\n`, 'a.csv']]) expect(await filled(text, name), JSON.stringify(text)).toBe(c);
    // (ChemDraw and other programs write a calculated pattern so, "m/z: 166.0863 (100.0%)": it says nothing of a measurement)
    expect(await filled(`m/z ${c} (100%)\n`)).toBe('');
    // (a value written with a 0 at its end is not one with fewer decimals; no source needed: a made-up measured value, 2 ppm below the calculated one)
    expect(await filled('[M+H]+ 166.0860\n')).toBe('166.0860');
  });
  it('a second column of nearly equal masses with more to its name does not hide the "m/z"', async () => {
    for (const other of ['Centroid', 'Lock Mass', 'Average m/z', 'm/z_min']) expect(await filled(`m/z,${other},Intensity\n${f},166.0899,900\n`, 'a.csv'), other).toBe(f);
    expect(await filled(`m/z,Calibrated m/z,Intensity\n166.0879,${f},900\n`, 'a.csv')).toBe(f);
    expect(await filled(`Precursor m/z,m/z,Intensity\n166.0899,${f},900\n`, 'a.csv')).toBe(f);
    expect(await filled(`Peaks: ${f} (100), 166.0990 (12)\n`)).toBe(f);
    expect(await filled(`Exp    Exact m/z    Intensity\n1    ${f}    900\n`)).toBe(f);
  });
  it('many masses on a line or in two sheets take no longer than before', async () => {
    const from = performance.now(), many = Array.from({ length: 20_000 }, (_, i) => (100 + i / 50).toFixed(4));
    await readReport(bytes(many.join(' ')), 'a.txt');
    expect(performance.now() - from).toBeLessThan(2000);
  });
  it('a typed value is not said to differ from one that may be the calculated one', async () => {
    const m = chooseMatch([await readReport(bytes(`${c}    ${f}\n`), 'a.txt')], peaks, 10)!;
    expect(m.unsure).toBe(true);
    expect(differsMessage({ found: '166.0950' }, m, 10)).toBe('');
  });
  it('a value filled in before that was known stays, with a warning', async () => {
    const m = chooseMatch([await readReport(bytes(`Ref. ion    Ion\n${c}    ${f}\n`), 'a.txt')], peaks, 10)!;
    const value: Record<string, unknown> = { found: m.mz.toFixed(4), found_from: { file: m.file, mz: m.mz, measured: false } };
    expect(updateFound(value, m)).toBe('');
    expect(value.found).toBe(m.mz.toFixed(4));
    expect(differsMessage(value, m, 10)).toContain('may be the calculated value');
  });
  it('a peak list, one value and a measured value equal to the calculated one are still filled in', async () => {
    expect(await filled(`m/z,Intensity\n${c},900\n167.0896,90\n`, 'a.csv')).toBe(c);
    expect(await filled(`m/z    Intensity\n${c}    900\n167.0896    90\n`)).toBe(c);
    expect(await filled(`m/z,Start,End,Intensity\n${f},166.0801,166.0941,900\n`, 'a.csv')).toBe(f);
    expect(await filled(`${f}    900\n167.0905    90\n`)).toBe(f);
    expect(await filled(`m/z ${f}\n`)).toBe(f);
    expect(await filled(`Calcd ${c}, found ${c}\n`)).toBe(c);
  });
});

describe('Import SI', () => {
  const ion = (name: string, f = 'C9H12NO2+ 166.0863; found 166.0871') => { const c = I.newCompound('7', name); I.parseData(`HRMS (ESI) m/z: calcd for ${f}.`, c); return (c.values.hrms as { adduct?: string }).adduct; };
  it('a labeled permanent cation keeps its ion', () => {
    // choline C5H14NO+ 104.1070 with nine D for H (2.01410178, NIST): 113.1635
    const choline = 'C5H5D9NO+ 113.1635; found 113.1639';
    for (const name of ['Choline chloride-d9', 'Choline chloride-trimethyl-d9', 'Choline chloride-1,1,2,2-d4', 'Choline chloride-d9 (99% D)', 'Choline iodide-13C', 'Trimethylselenium iodide', 'Deuterium-labelled choline chloride', 'Deuterium-labeled acetylcholine bromide']) expect(ion(name, choline), name).toBe('[M]+');
    expect(ion('Deuterium-labeled phosphocholine')).toBe('[M+H]+');
    expect(ion('Deuterium-labeled benzoyl chloride')).toBe('[M+H]+');
  });
  it('an organoselenium, organogermanium or dideuterium compound is no salt', () => {
    for (const name of ['Organoselenium ester 7', 'Organogermanium ester', 'Dideuterium-labeled ester', 'Diphenylselenium ester']) expect(ion(name), name).toBe('[M+H]+');
    expect(ion('Triethylammonium ester')).toBe('[M]+');
  });
  it('long sentences of a general procedure do not hold up the import', () => {
    const long = (x: number) => `Prepared by General Procedure A (${Array.from({ length: 480 }, (_, i) => `w${x}x${i}`).join(' ')})`;
    const from = performance.now();
    expect(I.induceTemplate(Array.from({ length: 10 }, (_, i) => long(i)))).toBeNull();
    // (the same words but for one in ten)
    const near = (x: number) => `Prepared by General Procedure A (${Array.from({ length: 480 }, (_, i) => (i % 10 ? `w${i}` : `w${x}x${i}`)).join(' ')})`;
    I.induceTemplate(Array.from({ length: 10 }, (_, i) => near(i)));
    expect(performance.now() - from).toBeLessThan(3000);
  });
  it('the longest shared runs are found as before', () => {
    // (worked out by hand after the documented rule of Python's difflib: the longest run, the first of equal ones, then the same on either side)
    expect(matchingBlocks([...'abxcd'], [...'abcd'])).toEqual([[0, 0, 2], [3, 2, 2], [5, 4, 0]]);
    expect(matchingBlocks([...'a a a'], [...'a b a'])).toEqual([[0, 0, 2], [3, 3, 2], [5, 5, 0]]);
    expect(matchingBlocks([...'xaya'], [...'a'])).toEqual([[1, 0, 1], [4, 1, 0]]);
    expect(matchingBlocks([...'a'], [...'xaya'])).toEqual([[0, 1, 1], [1, 4, 0]]);
  });
});

describe('spectra read from their files', () => {
  it('JCAMP-DX: a packed line whose first Y begins with E and a zero keeps it', () => {
    expect(decodeAsdfLine('102E0 A0')[0]).toEqual([102, 50, 10]);
    expect(decodeAsdfLine('150.0E00 K4', [100, 200])[0]).toEqual([150, 500, 524]);
    // (an exponent: numbers set apart, or one digit before the point)
    expect(decodeAsdfLine('150E0 500 600', [100, 200])[0]).toEqual([150, 500, 600]);
    expect(decodeAsdfLine('1.00E0A5B5', [0, 5])[0]).toEqual([1, 15, 25]);
    const file = (rows: string[]) => ['##TITLE=x', '##JCAMP-DX=5.01', '##DATA TYPE=MASS SPECTRUM', '##FIRSTX=1', '##LASTX=2', '##NPOINTS=2', '##XYDATA=(X++(Y..Y))', ...rows, '##END='].join('\n');
    expect(readJcamp(file(['1.00E0,500', '2.00E0,900'])).mz).toHaveLength(readJcamp(file(['1,500', '2,900'])).mz.length);
  });
  /** A classic netCDF file (its published format) with double arrays, each with a dimension of its own. */
  const netcdf = (vars: Record<string, number[]>): Uint8Array => {
    const names = Object.keys(vars), out: number[] = [];
    const u32 = (n: number) => out.push(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255), text = (s: string) => { u32(s.length); for (const c of s) out.push(c.charCodeAt(0)); while (out.length % 4) out.push(0); };
    out.push(0x43, 0x44, 0x46, 1); u32(0); u32(10); u32(names.length);
    for (const n of names) { text(`d_${n}`); u32(vars[n].length); }
    u32(0); u32(0); u32(11); u32(names.length);
    const at: number[] = [];
    names.forEach((n, i) => { text(n); u32(1); u32(i); u32(0); u32(0); u32(6); u32(vars[n].length * 8); at.push(out.length); u32(0); });
    let size = out.length;
    names.forEach((n, i) => { [size >>> 24, (size >>> 16) & 255, (size >>> 8) & 255, size & 255].forEach((b, k) => { out[at[i] + k] = b; }); size += vars[n].length * 8; });
    const bytesOut = new Uint8Array(size), view = new DataView(bytesOut.buffer);
    bytesOut.set(out);
    let pos = out.length;
    for (const n of names) for (const v of vars[n]) { view.setFloat64(pos, v); pos += 8; }
    return bytesOut;
  };
  it('netCDF: a scan that starts nowhere is left out, and counts no other scan\'s peaks twice', () => {
    const vars = { mass_values: [100.5, 200.5], intensity_values: [100, 300] };
    const good = readNetcdf(netcdf({ ...vars, scan_index: [0], point_count: [2] })), bad = readNetcdf(netcdf({ ...vars, scan_index: [0, NaN], point_count: [2, 2] }));
    expect(bad.intensity).toEqual(good.intensity);
    // (nor does one that starts where another did)
    expect(readNetcdf(netcdf({ ...vars, scan_index: [0, 0], point_count: [2, 2] })).intensity).toEqual(good.intensity);
  });
  it('netCDF: a damaged file whose scans name the same points over and over is refused', () => {
    const mz = Array.from({ length: 3000 }, (_, i) => 100 + i / 10), inten = mz.map(() => 1);
    const from = performance.now();
    // (no counts, and every other start past the end; and few masses with many intensities)
    const starts = Array.from({ length: 3000 }, (_, i) => (i % 2 ? Infinity : 0));
    expect(Math.max(...readNetcdf(netcdf({ mass_values: mz, intensity_values: inten, scan_index: starts })).intensity)).toBe(1);
    const few = readNetcdf(netcdf({ mass_values: [100.5], intensity_values: inten, scan_index: Array(2).fill(0), point_count: Array(2).fill(3000) }));
    expect(few.mz).toEqual([100.5]);
    expect(() => readNetcdf(netcdf({ mass_values: [100.5], intensity_values: inten, scan_index: Array(3000).fill(0), point_count: Array(3000).fill(3000) }))).toThrow(/damaged/);
    expect(performance.now() - from).toBeLessThan(1500);
  });
  it('an "Exact m/z" beside a nominal or average mass is still the measured one', async () => {
    for (const other of ['Nominal mass', 'Average mass']) for (const [text, name] of layouts([other, 'Exact m/z', 'Intensity'], [other === 'Nominal mass' ? '166' : '166.197', f, '900'])) expect(await filled(text, name), JSON.stringify(text)).toBe(f);
  });
});

describe('yields with something else in brackets', () => {
  const bold = { bold: true };
  const table = (value: string): DocText => {
    const b = new DocBuilder(), cell = (text: string, style = {}) => ({ runs: [{ text, ...style }] });
    b.table({ kind: 'table', table: { cols: [60, 60], head: 1, rows: [[cell('Product'), cell('Yield (%)')], [cell('2a', bold), cell(value)]] } }, {});
    return b.finish({});
  };
  const view: SiView = { title: 'SI', targets: [{ key: '2a', kind: 'compound', label: '2a', caption: '', mark: '' }], pages: new Map(), data: new Map<string, SiData>([['2a', { yield: '82' }]]) };
  const found = (value: string) => checkAgainstSi(table(value), view).filter((x) => x.what === 'yield');
  const put = (value: string): string | null => { const t = table(value), x = found(value)[0], got = x?.at ? useSiValue(t, x) : null, o = got && Object.values(got.objects).find((y) => y.kind === 'table'); return o?.kind === 'table' ? o.table.rows[1][1].runs.map((r) => r.text).join('') : null; };
  it('Use SI Value never takes the place of an ee named before its bracket', () => {
    expect(put('n.d. (24 h) (95% isolated yield)')).toBe('n.d. (24 h) (82% isolated yield)');
    expect(put('n.d. (95,5%)')).toBe('n.d. (82%)');
    for (const value of ['n.d.; ee (95%)', 'n.d., ee: (95%)', 'trace; conv. (95%)']) { const t = table(value), x = found(value)[0]; expect(x ? useSiValue(t, x) : null, value).toBeNull(); }
  });
  it('a different yield is flagged after another bracket, with a decimal comma, or with "ca."', () => {
    for (const value of ['n.d. (95,5% isolated yield)', 'n.d. (24 h) (95% isolated yield)', 'n.d. (ca. 95% isolated yield)']) expect(found(value), value).toHaveLength(1);
    for (const value of ['n.d. (24 h) (82% isolated yield)', 'n.d. (24 h) (95% ee)', 'n.d. (82,0% isolated yield)']) expect(found(value), value).toEqual([]);
  });
  it('Manuscript Check reads no time or ee in brackets as the yield', () => {
    for (const words of ['single diastereomer (95%)', 'combined diastereomers (95%)', 'mixture of regioisomers (95%)', 'major regioisomer (95%, 2 steps)']) { expect(rowFields({ 'Yield (%)': words }).yield, words).toBe('95'); expect(found(words), words).toHaveLength(1); }
    const read = (v: string) => rowFields({ 'Yield (%)': v }).yield;
    expect(['n.d. (24 h)', 'trace (95% ee)', 'quant. (95% ee)', 'n.d. (95%)', 'n.d. (24 h) (95% isolated yield)', '85 (24 h)', '85 (92 brsm)', 'n.d.; ee (95%)', 'n.d. (95%, 24 h)', 'n.d. (rt, 24 h; 95% NMR yield)'].map(read)).toEqual(['n.d.', 'trace', 'quant.', '95', '95', '85', '85', 'n.d.', '95', '95']);
  });
});

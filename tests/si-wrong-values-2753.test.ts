// @vitest-environment jsdom
//
// SI Projects: values read wrong from an HRMS report, an SI, or a manuscript's table, and small files that stall (coordinators #2753,
// #2754, #2756). Files are written here by hand: mzML and JCAMP-DX after their published specifications, netCDF after its classic format.
//
// m/z values are worked out by hand from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503,
// N 14.00307400, O 15.99491462) less one electron, 0.00054858 (CODATA 2018): benzocaine C9H11NO2 [M+H]+ = 166.0863.
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import { decodeAsdfLine, readJcamp, readMzml, readNetcdf, readReport } from '../src/si/ms-reports';
import { checkAgainstSi, useSiValue, type SiData, type SiView } from '../src/si/manuscript';
import { DocBuilder } from '../src/io/doc-build';
import { readChangeFile, writeChangeFile } from '../src/si/share/change-file';
import * as rt from '../src/richtext';
import type { DocText } from '../src/document/document';

const CALC = 166.0863, FOUND = 166.0871;

describe('HRMS reports: which column is the calculated mass', () => {
  const values = async (text: string, name: string) => { const d = await readReport(new TextEncoder().encode(text), name); return { calculated: d.calculated, measured: [...d.measured] }; };
  const want = { calculated: [CALC], measured: [FOUND] };
  // [calculated, found]
  const heads: [string, string][] = [
    ['Tgt m/z', 'm/z'], ['Pred. m/z', 'm/z'], ['Pred m/z', 'Meas. m/z'], ['Tgt Mass', 'Mass'], ['Exact m/z', 'm/z'], ['Computed m/z', 'm/z'], ['Calc. m/z', 'Expt. m/z'],
    ['Calculated Mass (m/z)', 'Found Mass (m/z)'], ['Exact Mass (m/z)', 'Measured Mass (m/z)'], ['Theoretical mass [m/z]', 'Observed mass [m/z]'], ['Calculated (m/z)', 'Found (m/z)'],
    ['Calculated Mass (m/z)', 'Mass (m/z)'], ['Calculated m/z', 'Found m/z'],
  ];
  for (const [calc, found] of heads) {
    it(`${calc} beside ${found}`, async () => {
      for (const [sep, name] of [[',', 'a.csv'], [';', 'a.csv'], ['\t', 'a.txt'], ['    ', 'a.txt']]) {
        const row = (...cells: (string | number)[]) => cells.join(sep);
        expect(await values(`${row(calc, found, 'Diff (ppm)')}\n${row(CALC.toFixed(4), FOUND.toFixed(4), 4.8)}\n`, name), `${JSON.stringify(sep)} calculated first`).toEqual(want);
        expect(await values(`${row(found, calc, 'Diff (ppm)')}\n${row(FOUND.toFixed(4), CALC.toFixed(4), 4.8)}\n`, name), `${JSON.stringify(sep)} found first`).toEqual(want);
      }
    });
  }
  it('single spaces between the names', async () => {
    expect(await values(`Calculated Mass (m/z) Found Mass (m/z)\n${CALC.toFixed(4)} ${FOUND.toFixed(4)}\n`, 'a.txt')).toEqual(want);
    expect(await values(`Tgt m/z Found m/z\n${CALC.toFixed(4)} ${FOUND.toFixed(4)}\n`, 'a.txt')).toEqual(want);
  });
  it('a column of predicted formulas or target names is no mass', async () => {
    expect(await values(`Pred. formula,m/z,Intensity\nC9H11NO2,${FOUND.toFixed(4)},900\n`, 'a.csv')).toMatchObject({ calculated: [] });
    expect(await values(`Mass,Tgt Mass,"Diff (Tgt, ppm)"\n${FOUND.toFixed(4)},${CALC.toFixed(4)},4.8\n`, 'a.csv')).toEqual(want);
    expect(await values(`Calcd (pred.)  Found\n${CALC.toFixed(4)}  ${FOUND.toFixed(4)}\n`, 'a.txt')).toEqual(want);
    expect(await values(`Pred. formula C9H12NO2 ${FOUND.toFixed(4)}\n`, 'a.txt')).toMatchObject({ calculated: [] });
    expect(await values(`Scan,Target Temp:325.000\nm/z,Intensity\n${FOUND.toFixed(4)},900\n`, 'a.csv')).toMatchObject({ calculated: [] });
  });
  it('a sample named like a column is no word for its masses', async () => {
    for (const name of ['Expt 3', 'pred-3', 'tgt-3', 'computed-3', 'Expt3', 'Expt. 12']) expect(await values(`Sample    Calc. m/z    Found m/z\n${name}    ${CALC.toFixed(4)}    ${FOUND.toFixed(4)}\n`, 'a.txt'), name).toEqual(want);
    for (const line of ['Calcd for Expt 3: ', 'Calculated m/z (Expt 3): ']) expect(await values(`${line}${CALC.toFixed(4)}\n`, 'a.txt'), line).toEqual({ calculated: [CALC], measured: [] });
  });
  it('"Exact m/z" alone names the masses of a peak list', async () => {
    // (no source needed: the second peak is a made-up number, only read back as it was written)
    const list = `Exact m/z,Intensity\n${FOUND.toFixed(4)},900\n167.0905,90\n`;
    expect((await readReport(new TextEncoder().encode(list), 'a.csv'))).toMatchObject({ calculated: [], mz: [FOUND, 167.0905] });
  });
});

describe('spectra read from their files', () => {
  it('JCAMP-DX: an E right after the X is the first Y, squeezed', () => {
    // (ASDF, JCAMP-DX 4.24: E is 5, e is -5, K a difference of 2, J of 1)
    expect(decodeAsdfLine('150.0E12K4J2')[0]).toEqual([150, 512, 536, 548]);
    expect(decodeAsdfLine('150e12K4')[0]).toEqual([150, -512, -488]);
    expect(decodeAsdfLine('150.0B12K4')[0]).toEqual([150, 212, 236]);
    // (with a sign it is an exponent's)
    expect(decodeAsdfLine('1.5E+02A12K4')[0]).toEqual([150, 112, 136]);
    // (without one, the spectrum's own X values say which)
    expect(decodeAsdfLine('1.5E2A12K4', [100, 200])[0]).toEqual([150, 112, 136]);
    expect(decodeAsdfLine('150.0E12 K4', [100, 200])[0]).toEqual([150, 512, 536]);
    expect(decodeAsdfLine('150.0E12K4', [100, 200])[0]).toEqual([150, 512, 536]);
  });
  it('JCAMP-DX: a block of packed numbers has them in every line', () => {
    const read = (lines: string[]) => readJcamp(['##TITLE= x', '##JCAMP-DX= 4.24', '##DATA TYPE= MASS SPECTRUM', '##FIRSTX= 100', '##LASTX= 105', '##NPOINTS= 6', '##XYDATA= (X++(Y..Y))', ...lines, '##END='].join('\n'));
    const packed = read(['100A0B0', '102E00C0', '104B0A0']), plain = read(['100 10 20', '102 500 30', '104 20 10']);
    expect(packed.mz).toEqual(plain.mz);
    expect(packed.intensity).toEqual(plain.intensity);
    expect(read(['100E1E2', '102E9E3', '104E2E1']).mz).toEqual(read(['100 51 52', '102 59 53', '104 52 51']).mz);
    expect(read(['100E1 20', '102E9 30', '104E2 10']).intensity).toEqual(read(['100 51 20', '102 59 30', '104 52 10']).intensity);
    expect(read(['1.00E2A0B0', '1.02E2E00C0', '1.04E2B0A0']).intensity).toEqual(plain.intensity);
    // (numbers written out with exponents stay so)
    expect(read(['1.00E2 1.0E1 2.0E1', '1.02E2 5.0E2 3.0E1', '1.04E2 2.0E1 1.0E1']).mz).toEqual(plain.mz);
  });
  const mzml = (type: string, bytes: Uint8Array) => {
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)), mz = new Uint8Array(new Float64Array([100.05, 150.0913, 166.0871]).buffer);
    const array = (acc: string[], b: Uint8Array) => `<binaryDataArray>${acc.map((a) => `<cvParam accession="${a}"/>`).join('')}<binary>${b64(b)}</binary></binaryDataArray>`;
    return `<mzML><run><spectrumList><spectrum><cvParam accession="MS:1000511" value="1"/><cvParam accession="MS:1000127"/><binaryDataArrayList>${array(['MS:1000523', 'MS:1000576', 'MS:1000514'], mz)}${array([type, 'MS:1000576', 'MS:1000515'], bytes)}</binaryDataArrayList></spectrum></spectrumList></run></mzML>`;
  };
  it('mzML: intensities in whole numbers', () => {
    const want = readMzml(mzml('MS:1000523', new Uint8Array(new Float64Array([70_000, 4_000_000, 90_000]).buffer)));
    expect(want.mz).toHaveLength(3);
    for (const [type, b] of [['MS:1000519', new Int32Array([70_000, 4_000_000, 90_000])], ['MS:1000522', new BigInt64Array([70_000n, 4_000_000n, 90_000n])]] as const) {
      const got = readMzml(mzml(type, new Uint8Array(b.buffer)));
      expect(got.mz, type).toEqual(want.mz);
      expect(got.intensity, type).toEqual(want.intensity);
    }
    expect(() => readMzml(mzml('MS:1000520', new Uint8Array(6)))).toThrow(/16-bit/);
  });
  it('netCDF: scans that name the same points over and over are refused at once', () => {
    // (the classic format: a header of dimensions and variables, numbers with the high byte first)
    const make = (index: number[], counts: number[], mz: number[], inten: number[], floats = false) => {
      const out: number[] = [], u32 = (n: number) => out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
      const name = (s: string) => { u32(s.length); for (const c of s) out.push(c.charCodeAt(0)); while (out.length % 4) out.push(0); };
      const vars: [string, number, number[]][] = [['mass_values', 0, mz], ['intensity_values', 0, inten], ['scan_index', 1, index], ['point_count', 1, counts]];
      out.push(0x43, 0x44, 0x46, 1); u32(0);
      u32(10); u32(2); name('points'); u32(mz.length); name('scans'); u32(index.length);
      u32(0); u32(0);
      u32(11); u32(vars.length);
      const head = out.length + vars.reduce((n, [s]) => n + 4 + Math.ceil(s.length / 4) * 4 + 4 + 4 + 8 + 4 + 4 + 4, 0);
      let at = head;
      for (const [s, dim, l] of vars) { name(s); u32(1); u32(dim); u32(0); u32(0); u32(dim ? (floats ? 5 : 4) : 6); u32(l.length * (dim ? 4 : 8)); u32(at); at += l.length * (dim ? 4 : 8); }
      const all = new Uint8Array(at), v = new DataView(all.buffer);
      all.set(out);
      at = head;
      for (const [, dim, l] of vars) for (const x of l) { if (dim) { if (floats) v.setFloat32(at, x); else v.setInt32(at, x); at += 4; } else { v.setFloat64(at, x); at += 8; } }
      return all;
    };
    const mz = Array.from({ length: 3000 }, (_, i) => 100 + i / 10), inten = mz.map((_, i) => (i * 7919) % 1000);
    expect(readNetcdf(make([0, 1500], [1500, 1500], mz, inten)).scans).toBe(2);
    const from = performance.now();
    expect(() => readNetcdf(make(Array(4000).fill(0), Array(4000).fill(3000), mz, inten))).toThrow(/damaged/);
    // (one count that is no number hides none of it)
    expect(() => readNetcdf(make(Array(4000).fill(0), [NaN, ...Array(3999).fill(3000)], mz, inten, true))).toThrow(/damaged/);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});

describe('Import SI', () => {
  it('a positive ion of a selenium or deuterium compound with no adduct is [M+H]+, as any other', () => {
    const hrms = (name: string) => { const c = I.newCompound('7', name); I.parseData('HRMS (ESI) m/z: calcd for C9H12NO2+ 166.0863; found 166.0871.', c); return c.values.hrms as { adduct?: string; formula?: string }; };
    const plain = hrms('Compound 7');
    expect(plain).toMatchObject({ adduct: '[M+H]+', formula: 'C9H11NO2' });
    for (const name of ['Selenium-linked ester', 'Deuterium-labeled ester', 'Tritium-labeled ester', 'Germanium ester']) expect(hrms(name), name).toMatchObject({ adduct: '[M+H]+', formula: 'C9H11NO2' });
    expect(hrms('Triethylammonium ester')).toMatchObject({ adduct: '[M]+' });
  });
  it('sentences that cite a general procedure share their words as before, and a very long one is not compared', () => {
    const s = (cid: string, amine: string, y: number) => `Prepared according to General Procedure A from ${amine} to give **${cid}** in ${y}% yield.`;
    const got = I.induceTemplate([s('2a', 'aniline', 88), s('2b', 'benzylamine', 91)])!;
    expect(got[0]).toEqual(['Prepared according to General Procedure A from ', null, ' to give **', null, '** in ', null, '% yield.']);
    expect(got[1]).toEqual([['aniline', '2a', '88'], ['benzylamine', '2b', '91']]);
    const long = (x: string) => `Prepared by General Procedure A (${Array.from({ length: 8000 }, (_, i) => `${x}${i % 50}`).join(' ')}`;
    const from = performance.now();
    expect(I.induceTemplate([long('a'), long('b')])).toBeNull();
    // (nor does one under the limit, however often its words repeat)
    const near = (x: string) => `Prepared by General Procedure A (${Array.from({ length: 480 }, (_, i) => (i % 97 ? 'a' : x)).join(' ')}`;
    I.induceTemplate([near('b'), near('c')]);
    expect(performance.now() - from).toBeLessThan(5000);
  });
});

describe('Use SI Value', () => {
  const bold = { bold: true };
  const table = (value: string): DocText => {
    const b = new DocBuilder(), cell = (text: string, style = {}) => ({ runs: [{ text, ...style }] });
    b.table({ kind: 'table', table: { cols: [60, 60], head: 1, rows: [[cell('Product'), cell('Yield (%)')], [cell('2a', bold), cell(value)]] } }, {});
    return b.finish({});
  };
  const view: SiView = { title: 'SI', targets: [{ key: '2a', kind: 'compound', label: '2a', caption: '', mark: '' }], pages: new Map(), data: new Map<string, SiData>([['2a', { yield: '82' }]]) };
  const used = (value: string): string | null => {
    const t = table(value), f = checkAgainstSi(t, view).find((x) => x.what === 'yield');
    const got = f?.at ? useSiValue(t, f) : null, o = got && Object.values(got.objects).find((x) => x.kind === 'table');
    return o?.kind === 'table' ? rt.plainText(o.table.rows[1][1].runs) : null;
  };
  it('puts the SI\'s yield in the place of a yield, and of no other number', () => {
    expect(used('95')).toBe('82');
    expect(used('95%')).toBe('82%');
    expect(used('95b')).toBe('82b');
    for (const other of ['quant. (95% ee)', 'quant. (95 % ee)', 'n.d. (24 h)', 'quant. (24h)', 'quant. (ee 95%)', 'quant. (80 °C)', 'quant. (30 min)', 'quant. (95% conv.)', 'quant. (1 mmol)', 'n.d. (2 d)', 'quant. (ee of 95%)', 'quant. (95% enantiomeric excess)', 'quant. (95% HPLC purity)', 'quant. (95% NMR conv.)',
      'n.d. (95% SM recovered)', 'n.d. (2 weeks)', 'quant. (5 wt%)', 'n.d. (300 W)', 'n.d. (400 nm)', 'n.d. (pH 7)', 'n.d. (entry 3)', 'quant. (95% ratio)', '95 (ee)', '95% recovery', 'pH 7']) expect(used(other), other).toBeNull();
    for (const [cell, now] of [['n.d. (95%)', 'n.d. (82%)'], ['n.d. (95% isolated yield)', 'n.d. (82% isolated yield)'], ['trace (isolated: 95)', 'trace (isolated: 82)']]) expect(used(cell), cell).toBe(now);
  });
  it('Manuscript Check does not read a time or an ee in brackets as the yield', () => {
    for (const other of ['n.d. (24 h)', 'n.d. (95% ee)']) expect(checkAgainstSi(table(other), view).filter((x) => x.what === 'yield'), other).toEqual([]);
    expect(checkAgainstSi(table('n.d. (95%)'), view).filter((x) => x.what === 'yield')).toHaveLength(1);
  });
});

describe('a shared project\'s change file', () => {
  const file = (rows: number, cols: number, cells: number, tables = 1) => {
    const over: string[] = [], one = '[\n  {\n    "text": ""\n  }\n]\n';
    const changes = Array.from({ length: tables }, (_, t) => `c-1:t-${t + 1}.json#/rows`).flatMap((item) => [...Array.from({ length: rows }, (_, i) => ({ key: `${item}@r/${i}`, after: '1', over })), ...Array.from({ length: cols }, (_, i) => ({ key: `${item}@c/${i}`, after: '-', over })), ...Array.from({ length: cells }, (_, i) => ({ key: `${item}@x/${Math.floor(i / cols)}/${i % cols}`, after: one, over }))]);
    return writeChangeFile({ history: 'h', by: '', computer: '', start: '', done: new Map(), entries: [{ id: 'a.1', who: 'a', n: 1, saw: {}, by: '', at: '', changes }] } as never);
  };
  it('that names many rows and columns with nothing in them is refused', () => {
    expect(readChangeFile(file(2000, 2000, 0))).toBe('damaged');
    expect(readChangeFile(file(500, 500, 0, 5))).toBe('damaged');
    expect(readChangeFile(file(200, 20, 4000))).toMatchObject({ history: 'h' });
    expect(readChangeFile(file(40, 40, 0))).toMatchObject({ history: 'h' });
  });
});

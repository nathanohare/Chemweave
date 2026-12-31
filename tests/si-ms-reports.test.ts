// HRMS report files (SI Assistant SPEC §13n.3): each made-up file in fixtures/ms-reports is read
// as Chem SI Assistant reads it. The files and expected.json were made by SI Assistant's own test
// makers (tests/ms_samples.py) and its reader (core/ms_reports.py), so these are parity tests.
// One value is not SI Assistant's: it read the line "248.513918E734…" of xydata-asdf.jdx as 248.513918 × 10⁷³⁴. Read as X 248.513918 and Y 5734,
// the file has its 366 points, and the Y at each line's end is the one the next line starts with (JCAMP-DX 4.24's check).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { aligned, chooseMatch, differsMessage, foundIsFromReport, headerColumns, listingFailed, parseReportText, peaksNear, readReport, ReportReadError, reportListing, updateFound, xlsxRows, type ReportData } from '../src/si/ms-reports';
import type { Peak } from '../src/si/chem';
import { printKind } from '../src/si/spectra';

const DIR = join(__dirname, 'fixtures', 'ms-reports');
interface Expected { readable: boolean; kind: string; count: number; profile: boolean; scans: number; measured: number; calculated: number[]; message: string; match: { mz: number; ppm: number; measured: boolean; mono: boolean } | null; near: [number, number][] }
const EXPECTED = JSON.parse(readFileSync(join(DIR, 'expected.json'), 'utf8')) as { peaks: Peak[]; files: Record<string, Expected> };
const PEAKS = EXPECTED.peaks;
const read = (name: string): Promise<ReportData> => readReport(new Uint8Array(readFileSync(join(DIR, name))), name);

describe('reading report files as SI Assistant does', () => {
  for (const [name, want] of Object.entries(EXPECTED.files)) {
    it(name, async () => {
      const d = await read(name);
      expect(d.readable).toBe(want.readable);
      expect(d.kind).toBe(want.kind);
      expect(d.mz.length).toBe(want.count);
      expect(d.profile).toBe(want.profile);
      expect(d.scans).toBe(want.scans);
      expect(d.measured.size).toBe(want.measured);
      expect(d.calculated.map((v) => +v.toFixed(4))).toEqual(want.calculated.map((v) => +v.toFixed(4)));
      // (a report's value is not filled in by itself but listed to choose from: updateFound)
      // (SI Assistant's messages call the app "this program"; Chemweave's say Chemweave, ui-style S70)
      expect(d.message).toBe(want.message.replace(/this program/g, 'Chemweave').replace('To fill in the found m/z automatically', 'To read the found m/z here'));
      const m = chooseMatch([d], PEAKS, 5);
      if (!want.match) expect(m).toBeNull();
      else {
        expect(m).not.toBeNull();
        expect(m!.mz).toBeCloseTo(want.match.mz, 6);
        expect(m!.ppm).toBeCloseTo(want.match.ppm, 3);
        expect(m!.measured).toBe(want.match.measured);
        expect(m!.peak.mono).toBe(want.match.mono);
      }
      const near = want.readable ? peaksNear(d, PEAKS[0].mz) : [];
      expect(near.length).toBe(want.near.length);
      near.forEach(([mz, rel], i) => { expect(mz).toBeCloseTo(want.near[i][0], 6); expect(rel).toBeCloseTo(want.near[i][1], 3); });
    });
  }

  it('a missing file, a PDF without a text reader, and old formats say why', async () => {
    expect((await readReport(null, 'gone.pdf')).message).toMatch(/missing/);
    expect((await readReport(new TextEncoder().encode('%PDF-1.4 …'), 'r.pdf')).readable).toBe(false);
    expect((await readReport(new Uint8Array([1, 2]), 'old.xls')).message).toMatch(/\.xlsx or CSV/);
  });

  it('a PDF is read from the text its reader gives', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7\n…');
    const d = await readReport(pdf, 'report.pdf', async () => 'HRMS (ESI) m/z: [M+H]+ calcd for C12H16NO3 222.1125; found 222.1129.');
    expect(d.kind).toBe('PDF report');
    expect(d.calculated).toEqual([222.1125]);
    expect([...d.measured]).toEqual([222.1129]);
    const scanned = await readReport(pdf, 'scan.pdf', async () => '  ');
    expect(scanned.message).toMatch(/scanned picture/);
  });

  it('keywords and header columns', () => {
    const d = parseReportText('HRMS (ESI) m/z: [M+H]+ calcd for C12H16NO3 222.1125; found 222.1129.\nTheophylline 181.0720 (not a keyword)\nDate 2026.10.07 12:30:45.123, 98.765% purity');
    expect(d.calculated).toEqual([222.1125]);
    expect(d.measured.has(222.1129)).toBe(true);
    expect(d.mz).toContain(181.072);
    expect(d.mz.some((v) => Math.abs(v - 45.123) < 1e-6 || Math.abs(v - 98.765) < 1e-6)).toBe(false);
    expect(headerColumns('m/z  Abund  Formula  Calc m/z  Diff (ppm)')).toEqual(['meas', 'calc']);
    expect(headerColumns('Formula  Calc. m/z  Meas. m/z  Diff (ppm)')).toEqual(['calc', 'meas']);
    expect(headerColumns('Meas. m/z  #  Ion Formula  m/z  err [ppm]')).toEqual(['meas', 'calc']);
    expect(headerColumns('Mass  Calc. Mass  mDa  PPM  DBE  i-FIT  Formula')).toEqual(['meas', 'calc']);
    expect(headerColumns('High Resolution Mass Spectrum')).toBeNull();
    expect(headerColumns('Mass error 1.2 ppm at 222.1127')).toBeNull();
  });

  it('Excel cells are read as written', () => {
    const bytes = new Uint8Array(readFileSync(join(DIR, 'shared.xlsx')));
    expect(xlsxRows(bytes)[0][0]).toEqual(['Made-up peak list', '']);
  });

  // tiny stored sheets whose sizes are then rewritten in the zip's central directory (offset 20:
  // the packed size, which a stored entry is copied by; 24: the unpacked size)
  const sheetXml = strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>1</t></is></c></row></sheetData></worksheet>');
  const storedSheets = (n: number, sizes?: { packed?: number; unpacked?: number }): Uint8Array => {
    const parts: Record<string, Uint8Array> = {};
    for (let i = 1; i <= n; i++) parts[`xl/worksheets/sheet${i}.xml`] = sheetXml;
    let zip = zipSync(parts, { level: 0 });
    if (!sizes) return zip;
    // (fflate itself refuses a packed size past the end of the file, so empty space before the list of
    // contents makes the file long enough; its "where the list starts" moves with it)
    if (sizes.packed !== undefined) {
      const end = zip.length - 22, list = new DataView(zip.buffer, zip.byteOffset).getUint32(end + 16, true), gap = sizes.packed + MB;
      const long = new Uint8Array(zip.length + gap);
      long.set(zip.subarray(0, list));
      long.set(zip.subarray(list), list + gap);
      new DataView(long.buffer).setUint32(end + gap + 16, list + gap, true);
      zip = long;
    }
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let patched = 0;
    for (let o = view.getUint32(zip.length - 22 + 16, true); o + 46 <= zip.length; o++) {
      if (view.getUint32(o, true) !== 0x02014b50) continue;
      if (sizes.packed !== undefined) view.setUint32(o + 20, sizes.packed, true);
      if (sizes.unpacked !== undefined) view.setUint32(o + 24, sizes.unpacked, true);
      patched++;
    }
    expect(patched).toBe(n);
    return zip;
  };
  const MB = 1024 * 1024;

  it('an Excel file whose sheets together state more than 1 GB unpacked is refused before unpacking', () => {
    // six sheets of 190 MB each: each under the 200 MB a part may be, but 1140 MB together
    expect(() => xlsxRows(storedSheets(6, { unpacked: 190 * MB }))).toThrow(ReportReadError);
    // the same sheets stating their real sizes are read
    expect(xlsxRows(storedSheets(6)).length).toBe(6);
  });

  it('stored sheets are measured by the bytes they are copied by, not their stated unpacked size', () => {
    // stated as 0 unpacked, but each copied by its 190 MB packed size: 1140 MB together
    expect(() => xlsxRows(storedSheets(6, { packed: 190 * MB, unpacked: 0 }))).toThrow(ReportReadError);
    // one sheet stated as 0 unpacked and 210 MB packed: over the 200 MB a part may be
    expect(() => xlsxRows(storedSheets(1, { packed: 210 * MB, unpacked: 0 }))).toThrow(ReportReadError);
  });

  it('a sheet stating more than 200 MB is refused before any earlier sheet is unpacked (outside review of #921)', () => {
    // sheet1 deflated, with its first block made invalid (block type 11: RFC 1951, 3.2.3), so
    // unpacking it fails; sheet2 stored, stating 210 MB unpacked. The size is seen first.
    const zip = zipSync({ 'xl/worksheets/sheet1.xml': [sheetXml, { level: 6 }], 'xl/worksheets/sheet2.xml': [sheetXml, { level: 0 }] });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    zip[30 + view.getUint16(26, true) + view.getUint16(28, true)] = 0x07;
    let patched = 0;
    for (let o = 0; o + 46 <= zip.length; o++) {
      if (view.getUint32(o, true) !== 0x02014b50) continue;
      const name = new TextDecoder().decode(zip.subarray(o + 46, o + 46 + view.getUint16(o + 28, true)));
      if (name.endsWith('sheet2.xml')) { view.setUint32(o + 24, 210 * MB, true); patched++; }
    }
    expect(patched).toBe(1);
    expect(() => xlsxRows(zip)).toThrow(ReportReadError);
  });
});

describe('the found m/z from the reports', () => {
  const match = { mz: 222.11293, file: 'r.csv', peak: PEAKS[0], ppm: 1.2, measured: true };

  it('fills an empty Found box, with where it came from, and follows the reports', () => {
    const v: Record<string, unknown> = { found: '' };
    expect(updateFound(v, match)).toBe('filled');
    expect(v.found).toBe('222.1129');
    // (no source needed: the made-up reading of `match` above, copied from one place to another)
    expect(v.found_from).toEqual({ file: 'r.csv', mz: 222.11293, measured: true });
    expect(foundIsFromReport(v)).toBe(true);
    expect(updateFound(v, match)).toBe('');
    expect(updateFound(v, { ...match, mz: 222.1131 })).toBe('filled');
    expect(v.found).toBe('222.1131');
    expect(updateFound(v, null)).toBe('cleared');
    expect(v.found).toBe('');
    expect('found_from' in v).toBe(false);
  });

  it('never changes a typed value, and warns when it is far from the reports', () => {
    const v: Record<string, unknown> = { found: '222.1180', found_from: { file: 'r.csv', mz: 222.11293 } };
    expect(foundIsFromReport(v)).toBe(false);
    expect(updateFound(v, match)).toBe('');
    expect(v.found).toBe('222.1180');
    expect('found_from' in v).toBe(false);
    expect(differsMessage(v, match, 5)).toBe('The found m/z you typed (222.1180) is +22.8 ppm from the report\'s value (222.1129 in r.csv). Check which is right.');
    expect(differsMessage({ found: '222.1130' }, match, 5)).toBe('');
    // (no mass: its error is past the largest number, said in words)
    expect(differsMessage({ found: '1e305' }, match, 5)).toContain('is very far from the report\'s value');
  });

  it('a measured value beats an unmarked one, the monoisotopic peak beats others', () => {
    const a = parseReportText(`${(PEAKS[0].mz * (1 + 0.5e-6)).toFixed(4)}`);
    const b = parseReportText(`found ${(PEAKS[0].mz * (1 + 3e-6)).toFixed(4)}`);
    const m = chooseMatch([a, b], PEAKS, 5)!;
    expect(m.measured).toBe(true);
    expect(m.ppm).toBeCloseTo(3, 0);
  });
});

describe('printing reports', () => {
  it('says how each kind prints', () => {
    expect(printKind('a.mzML')).toBe('peaks');
    expect(printKind('a.cdf')).toBe('peaks');
    expect(printKind('a.xlsx')).toBe('listing');
    expect(printKind('a.jdx')).toBe('listing');
    expect(printKind('a.raw')).toBe('none');
  });

  it('lists tables in aligned columns, cut with a count of what was left out', () => {
    expect(aligned([['Title'], ['m/z', 'Intensity'], ['222.1129', '1000']])).toEqual(['Title', 'm/z       Intensity', '222.1129  1000']);
    const [lines, left] = reportListing(new TextEncoder().encode('m/z,I\n' + Array.from({ length: 160 }, (_, i) => `${100 + i}.5,${i}`).join('\n')), 'p.csv');
    expect(lines.length).toBe(150);
    expect(left).toBe(11);
    expect(lines[0]).toBe('m/z    I');
    const [xl] = reportListing(new Uint8Array(readFileSync(join(DIR, 'shared.xlsx'))), 'shared.xlsx');
    expect(xl[0]).toBe('Made-up peak list');
    expect(xl[1]).toMatch(/^m\/z\s+Intensity$/);
    expect(listingFailed(reportListing(new Uint8Array([0x50, 0x4b, 3, 4, 9]), 'bad.xlsx')[0])).toBe(true);
  });
});

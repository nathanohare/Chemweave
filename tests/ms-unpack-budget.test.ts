// An mzML or mzXML file's packed data arrays unpack out of one budget for the whole file, so a file
// of many arrays can't each unpack to the most one array may (coordinators #589).
import { describe, it, expect } from 'vitest';
import * as fflate from 'fflate';
import { inflate, MAX_UNPACKED_BYTES, readMzml, readMzxml, ReportReadError, type UnpackBudget } from '../src/si/ms-reports';

describe('HRMS reports: one unpacking budget per file', () => {
  it('takes each array from the budget and stops when the file has used it up', () => {
    const packed = fflate.zlibSync(new Uint8Array(600_000));
    const budget: UnpackBudget = { left: 1_000_000 };
    expect(inflate(packed, 1024 * 1024, budget)).toHaveLength(600_000);
    expect(budget.left).toBe(400_000);
    expect(() => inflate(packed, 1024 * 1024, budget)).toThrow(/too large to read here together/);
    expect(() => inflate(packed, 1024 * 1024, { left: 0 })).toThrow(ReportReadError);
  });

  it('still says one array is too large when that is the limit reached', () => {
    const packed = fflate.zlibSync(new Uint8Array(2 * 1024 * 1024));
    expect(() => inflate(packed, 1024 * 1024, { left: MAX_UNPACKED_BYTES })).toThrow(/A data array in this file is too large/);
  });
});

describe('HRMS reports: the readers share one budget across the whole file', () => {
  // (no source needed: m/z values here are placeholders for the size of the arrays, not chemistry answers)
  const N = 50_000; // values per array: 400,000 bytes as 64-bit floats
  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
  const packed = (f: (k: number) => number, little = true) => {
    const a = new Float64Array(N);
    for (let k = 0; k < N; k++) a[k] = f(k);
    const bytes = new Uint8Array(a.buffer);
    if (!little) for (let k = 0; k < bytes.length; k += 8) bytes.subarray(k, k + 8).reverse();
    return b64(fflate.zlibSync(bytes));
  };
  const array = (acc: string, data: string) => `<binaryDataArray><cvParam accession="MS:1000523"/><cvParam accession="MS:1000574"/><cvParam accession="${acc}"/><binary>${data}</binary></binaryDataArray>`;
  const spectrum = (n: number) => `<spectrum id="s${n}"><cvParam accession="MS:1000511" value="1"/><cvParam accession="MS:1000127"/><binaryDataArrayList>${array('MS:1000514', packed((k) => 100 + k * 0.01))}${array('MS:1000515', packed((k) => 1 + (k % 7)))}</binaryDataArrayList></spectrum>`;
  const mzml = `<?xml version="1.0"?><mzML><run><spectrumList>${spectrum(1)}${spectrum(2)}</spectrumList></run></mzML>`;
  // mzXML keeps m/z and intensity pairs in one big-endian list per scan
  const pairs = (k: number) => (k % 2 ? 1 + (k % 7) : 100 + k * 0.01);
  const scan = (n: number) => `<scan num="${n}" msLevel="1"><peaks precision="64" byteOrder="network" compressionType="zlib">${packed(pairs, false)}</peaks></scan>`;
  const mzxml = `<?xml version="1.0"?><mzXML><msRun>${scan(1)}${scan(2)}${scan(3)}</msRun></mzXML>`;

  it('mzML: four arrays of 400 kB each, with 1 MB for the file, are refused together', () => {
    expect(() => readMzml(mzml, 1_000_000)).toThrow(/too large to read here together/);
    expect(() => readMzml(mzml, 2_000_000)).not.toThrow();
  });

  it('mzXML: three peak lists of 400 kB each, with 1 MB for the file, are refused together', () => {
    expect(() => readMzxml(mzxml, 1_000_000)).toThrow(/too large to read here together/);
    expect(() => readMzxml(mzxml, 2_000_000)).not.toThrow();
  });
});

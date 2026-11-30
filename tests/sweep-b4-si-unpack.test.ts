// A project file too big is refused before any of it is inflated (bug sweep, batch 4).
import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';

// (the files each unzipSync call actually unpacked)
const unpacked: string[][] = [];
vi.mock('fflate', async (orig) => {
  const real = await orig<typeof import('fflate')>();
  return { ...real, unzipSync: (data: Uint8Array, opts?: Parameters<typeof real.unzipSync>[1]) => { const out = real.unzipSync(data, opts); unpacked.push(Object.keys(out)); return out; } };
});
const { unpackToMemory, SiUnpackError } = await import('../src/si/unpack-memory');

describe('opening a project file that is too big (web version)', () => {
  it('refuses it before inflating any entry, not after the ones before the limit were', () => {
    const bytes = zipSync({ 'project.json': strToU8('{"title": "Example"}'), 'big.txt': new Uint8Array(5000).fill(65) });
    unpacked.length = 0;
    expect(() => unpackToMemory(bytes, 'Example.chemsi', 'Example', { bytes: 1000 })).toThrow(SiUnpackError);
    expect(unpacked.flat()).toEqual([]);
    unpacked.length = 0;
    expect(() => unpackToMemory(bytes, 'Example.chemsi', 'Example', { entries: 1 })).toThrow(/too many files/);
    expect(unpacked.flat()).toEqual([]);
  });

  it('still unpacks one within the limits', () => {
    const bytes = zipSync({ 'project.json': strToU8('{"title": "Example"}'), 'sections/a.txt': strToU8('ok') });
    const folder = unpackToMemory(bytes, 'Example.chemsi');
    expect([...folder.files.keys()].sort()).toEqual(['project.json', 'sections/a.txt']);
  });
});

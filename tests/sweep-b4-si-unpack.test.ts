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

describe('a Word file with parts said to be huge', () => {
  it('is refused before any part is unpacked', async () => {
    const { unzipDocx, readDocx, DOCX_MAX_UNPACKED } = await import('../src/si/ms-read');
    const z = zipSync({ 'word/document.xml': strToU8('<w:document/>'), 'word/media/image1.png': new Uint8Array(100) });
    // (the central directory says the picture holds 600 MB when unpacked)
    // (fflate refuses a deflated part stating more than 1032 times its packed size, so these say they are stored)
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    for (let i = 0; i + 46 < z.length; i++) {
      if (dv.getUint32(i, true) !== 0x02014b50) continue;
      const n = dv.getUint16(i + 28, true);
      if (new TextDecoder().decode(z.subarray(i + 46, i + 46 + n)) === 'word/media/image1.png') { dv.setUint32(i + 24, 600 * 1024 * 1024, true); dv.setUint16(i + 10, 0, true); }
    }
    unpacked.length = 0;
    expect(() => unzipDocx(z)).toThrow(/too large/);
    expect(unpacked.flat()).toEqual([]);
    expect(DOCX_MAX_UNPACKED).toBe(512 * 1024 * 1024);
    // (said as too large to read, not as damaged or locked, which it is not)
    const said = readDocx('Example.docx', z).error!;
    expect(said).toMatch(/too large to read/);
    expect(said).not.toMatch(/damaged|locked/);
    const { readSiDocx } = await import('../src/si/si-import-read');
    const imported = readSiDocx('Example.docx', z).error!;
    expect(imported).toMatch(/too large to read/);
    expect(imported).not.toMatch(/damaged|locked/);
    // (and the check for a file Chemweave saved unpacks no more than its app.xml, whatever the rest says)
    const { savedHere } = await import('../src/si/snapshot-docx');
    const mine = zipSync({ 'docProps/app.xml': strToU8('<Properties><Application>Chemweave</Application></Properties>'), 'word/media/image1.png': new Uint8Array(100) });
    unpacked.length = 0;
    expect(savedHere(mine)).toBe(true);
    expect(unpacked.flat()).toEqual(['docProps/app.xml']);
    const big = zipSync({ 'docProps/app.xml': strToU8('<Properties><Application>Chemweave</Application></Properties>'), 'word/media/image1.png': new Uint8Array(100) });
    const dv2 = new DataView(big.buffer, big.byteOffset, big.byteLength);
    for (let i = 0; i + 46 < big.length; i++) {
      if (dv2.getUint32(i, true) !== 0x02014b50) continue;
      const n = dv2.getUint16(i + 28, true);
      if (new TextDecoder().decode(big.subarray(i + 46, i + 46 + n)) === 'word/media/image1.png') { dv2.setUint32(i + 24, 600 * 1024 * 1024, true); dv2.setUint16(i + 10, 0, true); }
    }
    expect(savedHere(big)).toBe(false);
    // (a small one is read as before)
    expect(Object.keys(unzipDocx(zipSync({ 'word/document.xml': strToU8('<w:document/>') })))).toEqual(['word/document.xml']);
  });
});

describe('saving a project in the web version', () => {
  it('refuses a project file that could not be opened again, as opening does', async () => {
    const { packMemory } = await import('../src/si/unpack-memory');
    const { MemoryFolder } = await import('../src/si/folder');
    const f = new MemoryFolder('Example');
    f.files.set('project.json', strToU8('{"title": "Example"}'));
    f.files.set('a.txt', strToU8('one'));
    f.files.set('b.txt', strToU8('two'));
    expect(() => packMemory(f, [], { entries: 2 })).toThrow(/too many files/);
    expect(() => packMemory(f, [], { bytes: 10 })).toThrow(/too much/);
    expect(packMemory(f, [], { entries: 3 }).length).toBeGreaterThan(0);
  });

  it('saves a project the desktop opens, and warns when this web version could not reopen it', async () => {
    const { packMemory, reopenWarning, MAX_UNPACKED, MAX_PACK_BYTES } = await import('../src/si/unpack-memory');
    const { MemoryFolder } = await import('../src/si/folder');
    expect(MAX_PACK_BYTES).toBe(64 * 1024 ** 3);
    const f = new MemoryFolder('Example');
    f.files.set('project.json', strToU8('{"title": "Example"}'));
    expect(reopenWarning(f)).toBeNull();
    // (the web's own open limit lowered for the test: more than that is saved, with the warning)
    f.files.set('a.txt', strToU8('one'));
    expect(packMemory(f, [], { bytes: 100 }).length).toBeGreaterThan(0);
    expect(MAX_UNPACKED).toBeLessThan(MAX_PACK_BYTES);
    const big = { length: MAX_UNPACKED + 1 } as unknown as Uint8Array;
    f.files.set('big.bin', big);
    expect(reopenWarning(f)).toMatch(/can't open it again/);
    expect(() => packMemory(f, [], { entries: 1 })).toThrow(/too many files/);
  });
});

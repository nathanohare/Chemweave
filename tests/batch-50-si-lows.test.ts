// [C] batch 50: SI Project lows (coordinators #1244). Each test fails before its fix.
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { unpackToMemory } from '../src/si/unpack-memory';
import { renamedNote } from '../src/si/packed';
import * as wof from '../src/ui/watch-object-file';

const zipOf = (names: string[]): Uint8Array => zipSync(Object.fromEntries(names.map((n) => [n, strToU8(n)])));

describe('web unpack of an SI project file', () => {
  it('cuts a name too long for Windows to 255 characters, keeping its extension, and says so', () => {
    const long = `${'a'.repeat(300)}.txt`;
    const folder = unpackToMemory(zipOf(['project.json', long]), 'p.chemsi');
    const cut = `${'a'.repeat(251)}.txt`;
    expect([...folder.files.keys()].sort()).toEqual([cut, 'project.json']);
    expect(folder.renamed).toEqual([`${long}\u0000${cut}`]);
    expect(renamedNote(folder.renamed)).toMatch(/^A file in this project has a name Windows can't use/);
    // (a cut that ends in a space ends in "_" instead, as the desktop app's fit_name, and one that
    // leaves a device name, "aux    .x", is made safe again)
    const spaced = `${'a'.repeat(254)} ${'b'.repeat(10)}`;
    const dev = `aux${' '.repeat(300)}z.x`;
    const again = unpackToMemory(zipOf(['project.json', spaced, dev]), 'p.chemsi');
    expect([...again.files.keys()].sort()).toEqual(['project.json', `_aux${' '.repeat(249)}.x`, `${'a'.repeat(254)}_`].sort());
  });

  it('puts "NUL/" and "nul/" in one renamed folder, as "A/" and "a/" are one folder', () => {
    const folder = unpackToMemory(zipOf(['project.json', 'NUL/a.txt', 'nul/b.txt']), 'p.chemsi');
    expect([...folder.files.keys()].sort()).toEqual(['_NUL/a.txt', '_NUL/b.txt', 'project.json']);
  });
});

describe('an object opened in its own program', () => {
  it('is written under its safe name cut to 255 characters, with that name\'s extension', () => {
    const objectFile = (wof as { objectFile?: (s: string) => { name: string; extension: string } }).objectFile;
    expect(typeof objectFile).toBe('function');
    // (safeFilename has already taken the trailing dot off "notes.txt.")
    expect(objectFile!('notes.txt')).toEqual({ name: 'notes.txt', extension: 'txt' });
    const long = objectFile!(`${'b'.repeat(300)}.xlsx`);
    expect(long).toEqual({ name: `${'b'.repeat(250)}.xlsx`, extension: 'xlsx' });
    expect(objectFile!('README')).toEqual({ name: 'README', extension: 'bin' });
    expect(objectFile!(`con${' '.repeat(300)}x`).name).toBe('con_');
  });
});

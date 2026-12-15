// @vitest-environment jsdom
//
// Batch 48 (coordinators #1234): SI Project low-severity fixes. Each test fails on the code before
// the fix. The project is the hand-written test fixture (tests/fixtures/si-example); the names and
// texts are made up.

import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
import { unpackToMemory } from '../src/si/unpack-memory';
import { exampleFolder, openProject } from './review-batch06-helpers';

describe('SI Project: a front-matter text that could not be read', () => {
  it('is not written over by a later save', async () => {
    const { f, p } = await openProject();
    const read = f.readText.bind(f);
    f.readText = async (path: string) => { if (path === 'front/cover_text.txt') throw new Error('locked'); return read(path); };
    await expect(p.readFrontText('cover')).rejects.toThrow('locked');
    await expect(p.writeFrontText('cover', 'typed over')).rejects.toThrow(/cannot be read/);
    // read again later: it can be saved
    f.readText = read;
    await p.readFrontText('cover');
    await p.writeFrontText('cover', 'typed');
    expect(await p.readFrontText('cover')).toBe('typed');
  });
});

describe('SI Project: a field keyed CLOCK$ from an earlier version', () => {
  it('keeps reading and writing its CLOCK$.txt', async () => {
    const { p } = await openProject();
    const folder = p.compounds[0].folder;
    const f = exampleFolder();
    f.files.set(`${folder}/CLOCK$.txt`, strToU8('kept text'));
    const p2 = await SiProject.open(new JournalFolder(f));
    const c = p2.compounds.find((x) => x.folder === folder)!;
    expect(p2.textPath(c, 'CLOCK$')).toBe(`${folder}/CLOCK$.txt`);
    expect(p2.compoundText(c, 'CLOCK$')).toBe('kept text');
    // (one made since under the new name is the one used)
    f.files.set(`${folder}/CLOCK$_.txt`, strToU8('newer text'));
    const p4 = await SiProject.open(new JournalFolder(f));
    expect(p4.compoundText(p4.compounds.find((x) => x.folder === folder)!, 'CLOCK$')).toBe('newer text');
    // (with no such file, a new one avoids the device name)
    const { p: p3 } = await openProject();
    expect(p3.textPath(p3.compounds[0], 'CLOCK$')).toBe(`${folder}/CLOCK$_.txt`);
  });
});

describe('SI Project file: two entries named project.json, one written "./project.json"', () => {
  it('keeps the one written plainly as the project file', () => {
    const plain = strToU8(JSON.stringify({ format_version: 1, title: 'Plain' }));
    const dotted = strToU8(JSON.stringify({ format_version: 1, title: 'Dotted' }));
    const zip = zipSync({ './project.json': dotted, 'project.json': plain });
    const folder = unpackToMemory(zip, 'two.chemsi');
    expect(new TextDecoder().decode(folder.files.get('project.json')!)).toContain('Plain');
  });
});

describe('SI Project file: a 255-character name ending in a space', () => {
  it('is unpacked with "_" at the end, not cut back to the space', () => {
    const name = `${'x'.repeat(254)} `;
    const zip = zipSync({ 'project.json': strToU8('{}'), [name]: strToU8('a') });
    const folder = unpackToMemory(zip, 'long.chemsi');
    const got = [...folder.files.keys()].find((k) => k.startsWith('xxx'))!;
    expect(got.length).toBe(255);
    expect(got.endsWith('_')).toBe(true);
  });
});

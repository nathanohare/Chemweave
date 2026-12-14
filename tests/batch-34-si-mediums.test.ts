// SI Project mediums (coordinators #1243): references to files renamed as a project file is
// unpacked follow the new names, and the other places that name files keep clear of Windows'
// device names (Microsoft, "Naming Files, Paths, and Namespaces":
// https://learn.microsoft.com/windows/win32/fileio/naming-a-file).

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { unpackToMemory } from '../src/si/unpack-memory';
import * as batch from '../src/io/batch-convert';
import * as workspaceFile from '../src/io/workspace-file';
import * as library from '../src/library/library-store';
import * as msCheck from '../src/si/ms-check';
import { MemoryFolder as Folder } from '../src/si/folder';
import { SiProject } from '../src/si/project';

/** The project's files in memory after opening, as the app does: unpacked, then the renamed names given to its own files. */
async function opened(files: Record<string, string>): Promise<Folder> {
  const refs = await import('../src/si/renamed-refs');
  const zip: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) zip[k] = strToU8(v);
  const folder = unpackToMemory(zipSync(zip), 'Example.chemsi');
  await refs.rewriteRenamedRefs(folder, refs.renamedMoves(folder.renamed, folder.renamedRoot));
  return folder;
}
const json = (f: Folder, p: string): unknown => JSON.parse(strFromU8(f.files.get(p)!));

describe('SI project file unpacked with renamed files', () => {
  it('gives the project\'s own files the new names of renamed files and folders', async () => {
    const section = {
      id: 's-1',
      figures: { f1: { file: 'images/Scheme 1: overview.cdxml', caption: 'Scheme 1: overview' } },
      attachments: ['files/aux.pdf', 'files/notes.pdf'],
    };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI', compounds: ['sections/s-1_intro/compounds/NUL'] }),
      'Example/sections/s-1_intro/section.json': JSON.stringify(section),
      'Example/sections/s-1_intro/images/Scheme 1: overview.cdxml': '<CDXML/>',
      'Example/sections/s-1_intro/files/aux.pdf': '%PDF',
      'Example/sections/s-1_intro/files/notes.pdf': '%PDF',
      'Example/sections/s-1_intro/compounds/NUL/compound.json': JSON.stringify({ id: 'c-1', spectra: ['spectra/1H.jdx'] }),
      'Example/sections/s-1_intro/compounds/NUL/spectra/1H.jdx': '##TITLE=1H',
    });
    expect(f.files.has('sections/s-1_intro/images/Scheme 1_ overview.cdxml')).toBe(true);
    expect(json(f, 'sections/s-1_intro/section.json')).toEqual({
      id: 's-1',
      // (a caption is no path: only a string naming a renamed file changes)
      figures: { f1: { file: 'images/Scheme 1_ overview.cdxml', caption: 'Scheme 1: overview' } },
      attachments: ['files/_aux.pdf', 'files/notes.pdf'],
    });
    // (a renamed folder, named from the top of the project)
    expect(json(f, 'project.json')).toEqual({ title: 'Example SI', compounds: ['sections/s-1_intro/compounds/_NUL'] });
    // (a file inside a renamed folder: its names from its own folder still find what they named)
    expect(json(f, 'sections/s-1_intro/compounds/_NUL/compound.json')).toEqual({ id: 'c-1', spectra: ['spectra/1H.jdx'] });
  });

  it('leaves a name that still finds a file, and a project with nothing renamed, as they were', async () => {
    const text = JSON.stringify({ attachments: ['a.md'] });
    // (two copies of sections/a.md in a file: the first keeps the name and the second is _a.md, so "a.md" still names the first)
    const zip = zipSync({ 'project.json': strToU8('{"title":"Example"}'), 'sections/section.json': strToU8(text), 'sections/a.md': strToU8('first') });
    const refs = await import('../src/si/renamed-refs');
    const f = unpackToMemory(zip, 'Example.chemsi');
    const moves = refs.renamedMoves(['sections/a.md → sections/_a.md'], 0);
    expect(await refs.rewriteRenamedRefs(f, moves)).toEqual([]);
    expect(strFromU8(f.files.get('sections/section.json')!)).toBe(text);
    expect(await refs.rewriteRenamedRefs(f, [])).toEqual([]);
  });
});

describe('SI project file unpacked with renamed files: what is left alone', () => {
  it('changes no key, id, web address or text in a renamed folder, and finds a name from the top there', async () => {
    const compound = '{"aux": 1, "id": "aux", "doi": "https://doi.org/10.1000/x", "note": "either/or/", "img": "sections/s-1/images/aux.png", "self": "./spectra/1H.jdx"}';
    const f = await opened({
      'project.json': '{"title":"Example"}',
      'sections/s-1/images/aux.png': 'png',
      'sections/s-1/compounds/NUL/compound.json': compound,
    });
    expect(json(f, 'sections/s-1/compounds/_NUL/compound.json')).toEqual({ ...JSON.parse(compound), img: 'sections/s-1/images/_aux.png' });
  });

  it('leaves a file whose names need no change byte for byte as it was', async () => {
    const text = '{"id": "c-1",\r\n "spectra": ["spectra/1H.jdx"]}\r\n';
    const f = await opened({ 'project.json': '{"title":"Example"}', 'NUL/compound.json': text, 'NUL/spectra/1H.jdx': '##TITLE=1H' });
    expect(strFromU8(f.files.get('_NUL/compound.json')!)).toBe(text);
  });

  it('takes the desktop app\'s notes from the folder the file was unpacked into, leaving out those outside the project', async () => {
    const refs = await import('../src/si/renamed-refs');
    // (si_unpack: working/<id>, unpacked into working/<id>/<file name>, the project there or in the one folder in it)
    expect(refs.workingRenamedRoot('C:\\w\\a1', 'C:\\w\\a1\\Example')).toBe('');
    expect(refs.workingRenamedRoot('/w/a1', '/w/a1/Example/_NUL')).toBe('_NUL');
    const notes = ['_NUL/sections/aux.cdxml → _NUL/sections/_aux.cdxml', 'Other/aux.txt → Other/_aux.txt', 'NUL/x.md → _NUL/x.md'];
    expect(refs.renamedMoves(notes, '_NUL')).toEqual([['sections/aux.cdxml', 'sections/_aux.cdxml']]);
    expect(refs.renamedMoves(['sections/aux.cdxml → sections/_aux.cdxml', 'NUL → _NUL'], '')).toEqual([['sections/aux.cdxml', 'sections/_aux.cdxml'], ['NUL', '_NUL']]);
  });
});

describe('device names in Batch Convert and Save Workspace', () => {
  it('gives every Windows device name a _ before it', () => {
    const used = new Set<string>();
    expect(batch.uniqueName('CLOCK$', 'png', used)).toBe('_CLOCK$.png');
    expect(batch.uniqueName('conin$', 'mol', used)).toBe('_conin$.mol');
    expect(batch.uniqueName('COM¹', 'cdxml', used)).toBe('_COM¹.cdxml');
    expect(batch.uniqueName('console', 'png', used)).toBe('console.png');
    expect(workspaceFile.safeFileName('aux.cdxml')).toBe('_aux.cdxml');
    expect(workspaceFile.safeFileName('CON')).toBe('_CON');
    expect(workspaceFile.safeFileName('nul .cdxml')).toBe('_nul .cdxml');
    expect(workspaceFile.safeFileName('console.cdxml')).toBe('console.cdxml');
    // (a Library attachment's name read from a shared library file)
    expect(library.isAttachmentName('CLOCK$.pdf')).toBe(false);
    expect(library.isAttachmentName('conout$.pdf')).toBe(false);
    expect(library.isAttachmentName('console.pdf')).toBe(true);
  });

  it('stores a manuscript file named like a device under another name', async () => {
    const f = new Folder('Example SI');
    f.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [] })));
    const p = await SiProject.open(f);
    expect(await msCheck.addManuscriptFile(p, 'aux.docx', strToU8('x'))).toBe('aux_.docx');
    expect(await msCheck.addManuscriptFile(p, 'CLOCK$.pdf', strToU8('x'))).toBe('CLOCK$_.pdf');
    expect(await msCheck.addManuscriptFile(p, 'Manuscript.docx', strToU8('x'))).toBe('Manuscript.docx');
  });
});

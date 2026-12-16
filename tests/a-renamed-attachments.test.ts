// Follow-up to coordinators #1243 ([C] batch 34, outside review on #321): a compound's attachments,
// named alone and read from their field's folder, and a table's cell pictures, read from the section's
// folder, follow files renamed as a project file is unpacked (Windows device names, Microsoft, "Naming
// Files, Paths, and Namespaces": https://learn.microsoft.com/windows/win32/fileio/naming-a-file).
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { unpackToMemory } from '../src/si/unpack-memory';
import { MemoryFolder as Folder } from '../src/si/folder';
import { renamedMoves, rewriteRenamedRefs } from '../src/si/renamed-refs';

async function opened(files: Record<string, string>): Promise<Folder> {
  const zip: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) zip[k] = strToU8(v);
  const folder = unpackToMemory(zipSync(zip), 'Example.chemsi');
  await rewriteRenamedRefs(folder, renamedMoves(folder.renamed, folder.renamedRoot));
  return folder;
}
const json = (f: Folder, p: string): unknown => JSON.parse(strFromU8(f.files.get(p)!));

describe('renamed attachments and table pictures', () => {
  it('gives a compound\'s spectrum and additional file, named alone, their new names', async () => {
    const compound = { id: 'c-1', spectra: [{ type: '1H', file: 'aux.pdf' }], files: [{ file: 'con.txt' }, { file: 'notes.pdf' }] };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI' }),
      'Example/sections/s-1/compounds/c-1/compound.json': JSON.stringify(compound),
      'Example/sections/s-1/compounds/c-1/spectra/aux.pdf': '%PDF',
      'Example/sections/s-1/compounds/c-1/files/con.txt': 'text',
      'Example/sections/s-1/compounds/c-1/files/notes.pdf': '%PDF',
    });
    expect(f.files.has('sections/s-1/compounds/c-1/spectra/_aux.pdf')).toBe(true);
    expect(json(f, 'sections/s-1/compounds/c-1/compound.json')).toEqual({
      id: 'c-1', spectra: [{ type: '1H', file: '_aux.pdf' }], files: [{ file: '_con.txt' }, { file: 'notes.pdf' }],
    });
  });

  it('gives an HRMS report and a private file, named alone, their new names', async () => {
    const compound = { id: 'c-1', hrms: { reports: [{ file: 'prn.txt' }] }, private_files: ['aux.zip'] };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI' }),
      'Example/sections/s-1/compounds/c-1/compound.json': JSON.stringify(compound),
      'Example/sections/s-1/compounds/c-1/hrms/prn.txt': 'text',
      'Example/sections/s-1/compounds/c-1/private/aux.zip': 'zip',
    });
    expect(json(f, 'sections/s-1/compounds/c-1/compound.json')).toEqual({ id: 'c-1', hrms: { reports: [{ file: '_prn.txt' }] }, private_files: ['_aux.zip'] });
  });

  it('leaves a name alone that two attachment folders would give different new names', async () => {
    // (spectra/ab:c.pdf and files/ab:c.pdf, where files/ also holds ab_c.pdf, so the two get different new names)
    const compound = { id: 'c-1', spectra: [{ file: 'ab:c.pdf' }] };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI' }),
      'Example/sections/s-1/compounds/c-1/compound.json': JSON.stringify(compound),
      'Example/sections/s-1/compounds/c-1/spectra/ab:c.pdf': '%PDF',
      'Example/sections/s-1/compounds/c-1/files/ab_c.pdf': '%PDF',
      'Example/sections/s-1/compounds/c-1/files/ab:c.pdf': '%PDF',
    });
    // (spectra/ab:c.pdf is now spectra/ab_c.pdf, files/ab:c.pdf files/_ab_c.pdf: which one the bare name meant isn't known here)
    expect(f.files.has('sections/s-1/compounds/c-1/spectra/ab_c.pdf') && f.files.has('sections/s-1/compounds/c-1/files/_ab_c.pdf')).toBe(true);
    expect(json(f, 'sections/s-1/compounds/c-1/compound.json')).toEqual(compound);
  });

  it('leaves a spectrum\'s name alone when only an additional file of that name was renamed (outside review of PR #1208)', async () => {
    // (files/Trace.pdf and files/trace.pdf are one name where case is folded: one of them is renamed;
    // spectra/trace.pdf is not, and is the file the spectrum names)
    const compound = { id: 'c-1', spectra: [{ type: '1H', file: 'trace.pdf' }] };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI' }),
      'Example/sections/s-1/compounds/c-1/compound.json': JSON.stringify(compound),
      'Example/sections/s-1/compounds/c-1/spectra/trace.pdf': '%PDF',
      'Example/sections/s-1/compounds/c-1/files/Trace.pdf': '%PDF',
      'Example/sections/s-1/compounds/c-1/files/trace.pdf': '%PDF',
    });
    expect(f.files.has('sections/s-1/compounds/c-1/spectra/trace.pdf')).toBe(true);
    expect([...f.files.keys()].filter((k) => k.includes('/files/')).length).toBe(2);
    expect(json(f, 'sections/s-1/compounds/c-1/compound.json')).toEqual(compound);
  });

  it('gives a table cell\'s picture, named from the section\'s folder, its new name', async () => {
    const table = { id: 't-1', rows: [[{ text: 'a', image: 'images/nul.png' }, { text: 'b', image: 'images/b.png' }]] };
    const f = await opened({
      'Example/project.json': JSON.stringify({ title: 'Example SI' }),
      'Example/sections/s-1/section.json': JSON.stringify({ id: 's-1' }),
      'Example/sections/s-1/tables/t-1.json': JSON.stringify(table),
      'Example/sections/s-1/images/nul.png': 'png',
      'Example/sections/s-1/images/b.png': 'png',
    });
    expect(f.files.has('sections/s-1/images/_nul.png')).toBe(true);
    expect(json(f, 'sections/s-1/tables/t-1.json')).toEqual({ id: 't-1', rows: [[{ text: 'a', image: 'images/_nul.png' }, { text: 'b', image: 'images/b.png' }]] });
  });
});

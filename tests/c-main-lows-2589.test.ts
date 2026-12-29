// The three low findings of the sweep of the main program and the desktop (coordinators #2589):
// hidden files after a move inside an SI project, a batch conversion over two names of one file,
// and an SD record's title that reads as stereochemistry when the SMILES file is opened again.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, readFile, link, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { convertFile, writeNew, writtenFiles } from '../src/cli/files';
import { smilesNamed, splitSmilesList } from '../src/io/batch-convert';
import { snapshotFiles } from '../src/si/snapshot';
import { isAppFile, type FolderEntry, type SiFolder } from '../src/si/folder';
import type { SiProject } from '../src/si/project';
import { smilesLines } from '../src/cli/ops';
import { Doc } from '../src/model';

// Textbook ethanol (C2H6O, PubChem CID 702), as a minimal 2-D V2000 molfile written here.
const ETHANOL = `ethanol
  sample

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
M  END
$$$$
`;

describe('hidden files of an SI project after one is moved or copied inside it', () => {
  it('are kept where they are now, though their list could not be written again', async () => {
    // (a desktop working copy as the app sees it: the list, and the changes kept beside it)
    const tree: Record<string, FolderEntry[]> = {
      '': [{ name: '.~hidden-kept', folder: false }, { name: '.~hidden-kept.moved', folder: false }, { name: 'project.json', folder: false }, { name: 'sections', folder: true }],
      sections: [{ name: 's-1', folder: true }, { name: 's-2', folder: true }],
      'sections/s-1': [],
      'sections/s-2': [{ name: '.data', folder: false }, { name: 'text.md', folder: false }],
    };
    const bytes = (parts: string[]): Record<string, Uint8Array> => ({
      '.~hidden-kept': new TextEncoder().encode('sections/s-1/.data\0'),
      '.~hidden-kept.moved': new TextEncoder().encode(parts.join('\0')),
    });
    const project = (files: Record<string, Uint8Array>): SiProject => ({
      readOnly: false,
      file: '/work/P.chemsi',
      folder: {
        where: '/work/P',
        entries: async (rel: string, opts?: { hidden?: boolean }) => (tree[rel] ?? []).filter((e) => opts?.hidden || !e.name.startsWith('.')),
        readBytes: async (rel: string) => files[rel] ?? null,
      } as unknown as SiFolder,
    } as unknown as SiProject);
    // (the file was moved and the list names it where it was: the snapshot would leave it out)
    expect(await snapshotFiles(project({ '.~hidden-kept': bytes([])['.~hidden-kept'] }))).toEqual(['project.json', 'sections/s-2/text.md']);
    // (with the move kept beside the list, it goes in where it is now)
    expect(await snapshotFiles(project(bytes(['m', 'sections/s-1/.data', 'sections/s-2/.data', ''])))).toEqual(['project.json', 'sections/s-2/.data', 'sections/s-2/text.md']);
    // (a copy leaves the file it came from on the list as well, and a tail cut short is no change)
    expect(await snapshotFiles(project(bytes(['c', 'sections/s-1/.data', 'sections/s-2/.data', 'm', 'sections/s-1/.da']))))
      .toEqual(['project.json', 'sections/s-2/.data', 'sections/s-2/text.md']);
    // (and the file the changes are kept in is the app's own, never part of the project)
    expect(isAppFile('.~hidden-kept.moved')).toBe(true);
  });

  it('are kept the same way by the desktop app, which saves the project file', () => {
    // (the Rust tests beside it check what it does: si_file.rs
    // keeps_a_hidden_file_moved_while_the_list_of_them_could_not_be_written and
    // keeps_a_hidden_file_copied_while_the_list_of_them_could_not_be_written)
    const rust = readFileSync(join(__dirname, '..', 'src-tauri/src/si_file.rs'), 'utf8');
    expect(rust).toContain('const KEPT_HIDDEN_MOVED: &str = ".~hidden-kept.moved";');
    expect(rust).toContain('pub(crate) fn kept_hidden_moved(project: &Path, from: &Path, to: &Path, copied: bool) {');
    expect(rust).toContain('fn kept_hidden_of(project: &Path) -> Result<Option<Vec<String>>, String> {');
    expect(rust).toContain('let kept: std::collections::HashSet<String> = match kept_hidden_of(root)? {');
    expect(rust).toContain('let _ = std::fs::remove_file(project.join(KEPT_HIDDEN_MOVED));');
    expect(rust).toContain('name == KEPT_HIDDEN || name == KEPT_HIDDEN_MOVED ||');
    // (a move and a copy whose list could not be written both keep it)
    const folders = readFileSync(join(__dirname, '..', 'src-tauri/src/folders.rs'), 'utf8');
    expect(folders).toContain('crate::si_file::kept_hidden_moved(project, &f, &t, false);');
    expect(folders).toContain('.inspect_err(|_| crate::si_file::kept_hidden_moved(project, &f, &t, true))');
    expect(folders).toContain('fn a_move_whose_list_of_hidden_files_cannot_be_written_keeps_the_move_beside_it()');
  });
});

describe('a batch conversion that would write two files over one', () => {
  it('leaves the second as it is and says which file it is the same as', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chemweave-links-'));
    try {
      await mkdir(join(dir, 'in'));
      await writeFile(join(dir, 'in', 'one.sdf'), ETHANOL);
      await writeFile(join(dir, 'in', 'two.sdf'), ETHANOL.replace('ethanol', 'ethanol again'));
      // (two names of one file in the folder written to: a hard link, which a backup tool leaves)
      await mkdir(join(dir, 'out'));
      await writeFile(join(dir, 'out', 'one.mol'), 'old');
      await link(join(dir, 'out', 'one.mol'), join(dir, 'out', 'two.mol'));
      const used = new Map<string, Set<string>>(), wrote = writtenFiles();
      const first = await convertFile(join(dir, 'in', 'one.sdf'), { format: 'mol', outDir: join(dir, 'out'), overwrite: true, used, wrote });
      expect(first.wrote).toEqual([join(dir, 'out', 'one.mol')]);
      const second = await convertFile(join(dir, 'in', 'two.sdf'), { format: 'mol', outDir: join(dir, 'out'), overwrite: true, used, wrote });
      expect(second.wrote).toEqual([]);
      expect(second.problems.join(' ')).toContain('is the same file as');
      // (so the first structure is still there, under both names)
      expect(await readFile(join(dir, 'out', 'one.mol'), 'utf8')).toContain('ethanol\n');
      expect(await readFile(join(dir, 'out', 'two.mol'), 'utf8')).toBe(await readFile(join(dir, 'out', 'one.mol'), 'utf8'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('knows a file it replaced under a link to it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chemweave-links-'));
    try {
      // (one.mol is there already, so writing it puts a new file in its place, and two.mol leads to it)
      await writeFile(join(dir, 'one.mol'), 'old');
      await symlink(join(dir, 'one.mol'), join(dir, 'two.mol'));
      const wrote = writtenFiles();
      await writeNew(join(dir, 'one.mol'), 'first', { overwrite: true, inputs: [], wrote });
      await expect(writeNew(join(dir, 'two.mol'), 'second', { overwrite: true, inputs: [], wrote })).rejects.toThrow('is the same file as');
      expect(await readFile(join(dir, 'one.mol'), 'utf8')).toBe('first');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('a structure whose name starts with a bar', () => {
  it('is read back as the name, not as the structure’s stereochemistry', async () => {
    // (ethanol, drawn here: what it is matters less than the name written beside it)
    const doc = new Doc();
    doc.edit('d', () => { const a = doc.addAtom(0, 0), b = doc.addAtom(14.4, 0), o = doc.addAtom(28.8, 0, 8); doc.addBond(a.id, b.id, 1); doc.addBond(b.id, o.id, 1); });
    const { data, notes } = await smilesLines([{ name: '|&1:1|', doc }]);
    // (an empty block before it: a block after a tab is the structure's own in other programs' files)
    expect(data.trim()).toBe('CCO ||\t|&1:1|');
    // (another program may read it the other way, so the conversion says so)
    expect(notes.join(' ')).toContain('which some programs read as the structure\u2019s stereochemistry');
    expect(splitSmilesList(data)).toEqual([{ smiles: 'CCO', name: '|&1:1|' }]);
    // (a remark between bars is a name as it is)
    expect(smilesNamed('CCO', '| 5 g |')).toBe('CCO\t| 5 g |');
    expect(splitSmilesList('CCO\t| 5 g |')).toEqual([{ smiles: 'CCO', name: '| 5 g |' }]);
    // (a line of another program's list with no name: the block after its tab is racemic alanine's)
    expect(splitSmilesList('C[C@H](N)C(=O)O\t|&1:1|\t')).toEqual([{ smiles: 'C[C@H](N)C(=O)O |&1:1|', name: '' }]);
    // (a block written after a space, as programs write CXSMILES, is still the structure's own)
    expect(splitSmilesList('C[C@H](N)C(=O)O |&1:1|\tDL-alanine')).toEqual([{ smiles: 'C[C@H](N)C(=O)O |&1:1|', name: 'DL-alanine' }]);
    // (and a block held apart by a tab with a name of its own after it, as another program may write it)
    expect(splitSmilesList('C[C@H](N)C(=O)O\t|&1:1| DL-alanine')).toEqual([{ smiles: 'C[C@H](N)C(=O)O |&1:1|', name: 'DL-alanine' }]);
  });
});

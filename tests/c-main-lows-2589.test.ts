// The three low findings of the sweep of the main program and the desktop (coordinators #2589):
// hidden files after a move inside an SI project, a batch conversion over two names of one file,
// and an SD record's title that reads as stereochemistry when the SMILES file is opened again.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, readFile, link, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { convertFile } from '../src/cli/files';
import { splitSmilesList } from '../src/io/batch-convert';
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

describe('hidden files of an SI project after one is moved inside it', () => {
  it('are all kept by the next save while their list could not be written again', () => {
    // (the desktop app's own code: tests/c-si-keeps-2589.test.ts does the same for the unpacking)
    const rust = readFileSync(join(__dirname, '..', 'src-tauri/src/si_file.rs'), 'utf8');
    expect(rust).toContain('const KEPT_HIDDEN_STALE: &str = ".~hidden-kept.stale";');
    expect(rust).toContain('pub(crate) fn kept_hidden_is_stale(project: &Path) {');
    // (a save then keeps every hidden file, as a working copy with no list at all does)
    expect(rust).toContain('if root.join(KEPT_HIDDEN_STALE).exists() {\n        return pack_once(root, file, skip, MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN), gone, held);');
    // (the mark goes as soon as the list is written again, and is never put in a project file)
    expect(rust).toContain('let _ = std::fs::remove_file(project.join(KEPT_HIDDEN_STALE));');
    expect(rust).toContain('name == KEPT_HIDDEN || name == KEPT_HIDDEN_STALE ||');
    // (and a move whose list could not be written says so)
    const folders = readFileSync(join(__dirname, '..', 'src-tauri/src/folders.rs'), 'utf8');
    expect(folders).toContain('crate::si_file::kept_hidden_is_stale(project);');
    // (the Rust tests check what it does: si_file.rs keeps_every_hidden_file_while_the_list_of_them_could_not_be_kept_up_to_date)
    expect(rust).toContain('fn keeps_every_hidden_file_while_the_list_of_them_could_not_be_kept_up_to_date()');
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
      await writeFile(join(dir, 'out', 'one.mol'), 'old').catch(async () => { await mkdir(join(dir, 'out')); await writeFile(join(dir, 'out', 'one.mol'), 'old'); });
      await link(join(dir, 'out', 'one.mol'), join(dir, 'out', 'two.mol'));
      const used = new Map<string, Set<string>>(), wrote = new Map<string, string>();
      const first = await convertFile(join(dir, 'in', 'one.sdf'), { format: 'mol', outDir: join(dir, 'out'), overwrite: true, used, wrote });
      expect(first.wrote).toEqual([join(dir, 'out', 'one.mol')]);
      const second = await convertFile(join(dir, 'in', 'two.sdf'), { format: 'mol', outDir: join(dir, 'out'), overwrite: true, used, wrote });
      expect(second.wrote).toEqual([]);
      expect(second.problems.join(' ')).toContain('is the same file as');
      // (so the first structure is still there, under both names)
      expect(await readFile(join(dir, 'out', 'one.mol'), 'utf8')).toContain('C');
      expect(await readFile(join(dir, 'out', 'two.mol'), 'utf8')).toBe(await readFile(join(dir, 'out', 'one.mol'), 'utf8'));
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
    expect(data.trim()).toBe('CCO\t|&1:1|');
    // (another program may read it the other way, so the conversion says so)
    expect(notes.join(' ')).toContain('which some programs read as the structure\u2019s stereochemistry');
    expect(splitSmilesList(data)).toEqual([{ smiles: 'CCO', name: '|&1:1|' }]);
    // (a block written after a space, as programs write CXSMILES, is still the structure's own)
    expect(splitSmilesList('C[C@H](N)C(=O)O |&1:1|\tDL-alanine')).toEqual([{ smiles: 'C[C@H](N)C(=O)O |&1:1|', name: 'DL-alanine' }]);
  });
});

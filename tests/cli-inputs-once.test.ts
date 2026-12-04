// chemweave convert finds the files it reads once per run: each output is checked against that
// list (by the file on disk, so a hard link counts, and by real path), not by looking every input
// up again for every file written. Aspirin, PubChem CID 2244 (SMILES as PubChem lists it).

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, linkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const stats = { n: 0 };
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, stat: (...a: Parameters<typeof fs.stat>) => { stats.n++; return fs.stat(...a); } };
});

const { run } = await import('../src/cli/main');
const { drawingOfMany, writeDrawing } = await import('../src/cli/ops');

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'chemweave-inputs-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('chemweave convert with many inputs', () => {
  it('looks each input up once, not once for every file written', async () => {
    const mol = (await writeDrawing(await drawingOfMany([{ text: 'CC(=O)Oc1ccccc1C(=O)O' }], 'aspirin'), 'mol')).data;
    const files = Array.from({ length: 12 }, (_, i) => join(dir, `in${i}.mol`));
    for (const f of files) writeFileSync(f, mol);
    stats.n = 0;
    expect(await run(['convert', ...files, '--to', 'sdf', '-d', join(dir, 'out')])).toBe(0);
    for (let i = 0; i < 12; i++) expect(existsSync(join(dir, 'out', `in${i}.sdf`))).toBe(true);
    // 12 inputs and 12 outputs: about one look each, where looking every input up for every
    // output took 2 × 12 × 12
    expect(stats.n).toBeLessThan(4 * 12);
  });

  it('still never writes over an input by another name (a hard link)', async () => {
    const a = join(dir, 'a.mol'), b = join(dir, 'b.mol');
    const mol = (await writeDrawing(await drawingOfMany([{ text: 'CC(=O)Oc1ccccc1C(=O)O' }], 'aspirin'), 'mol')).data;
    writeFileSync(a, mol);
    writeFileSync(b, mol);
    // a.sdf, where a.mol is written, is b.mol by another name: b.mol is read after a.mol
    linkSync(b, join(dir, 'a.sdf'));
    const before = readFileSync(b, 'utf8');
    expect(await run(['convert', a, b, '-d', dir, '--to', 'sdf', '--force'])).toBe(1);
    expect(readFileSync(b, 'utf8')).toBe(before);
  });
});

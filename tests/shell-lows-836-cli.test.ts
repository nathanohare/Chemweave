// Batch 836: the command line's low-severity fixes. A SMILES file says when quadruple bonds were
// written single, two names for one output folder (a link) don't let two conversions write the
// same file, and paging through a big SD file splits it once.
//
// A metal-metal quadruple bond, as between the two molybdenum atoms of [Mo2Cl8]4− (a textbook
// example of bond order four); here only the bond's order matters. Ethanol, CCO, is PubChem CID 702.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Doc } from '../src/model';
import { structures, smilesLines, readDrawings } from '../src/cli/ops';
import { convertFile } from '../src/cli/files';
import { writeMolFile, writeSdfFile } from '../src/io/chem-formats';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);
const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** Two molybdenum atoms joined by a quadruple bond, or by a single one. */
function dimolybdenum(order: number): Doc {
  const d = new Doc();
  d.edit('draw', () => {
    const a = d.addAtom(100, 100, 42), b = d.addAtom(120, 100, 42);
    d.addBond(a.id, b.id, order);
  });
  return d;
}

function ethanol(): Doc {
  const d = new Doc();
  d.edit('draw', () => {
    const a = d.addAtom(100, 100), b = d.addAtom(117, 90), c = d.addAtom(134, 100, 8);
    d.addBond(a.id, b.id);
    d.addBond(b.id, c.id);
  });
  return d;
}

describe('SMILES export ▸ quadruple bonds', { timeout: 60000 }, () => {
  /** The words every molfile export uses for quadruple bonds written single. */
  const said = 'quadruple bonds written as single bonds (the file has no quadruple bond)';

  it('says the quadruple bond was written single, in the words the molfile exports use', async () => {
    const [s] = await structures(dimolybdenum(4));
    expect(s.smiles).toBeTruthy();
    expect(s.note).toBe(said);
    const w = await smilesLines([{ name: 'dimer', doc: dimolybdenum(4) }]);
    expect(w.notes).toEqual([`dimer: ${said}`]);
  });

  it('says nothing for a structure without one', async () => {
    const [s] = await structures(dimolybdenum(1));
    expect(s.note).toBeUndefined();
    expect((await smilesLines([{ name: 'dimer', doc: dimolybdenum(1) }])).notes).toEqual([]);
  });

  // (a guard: the note is only for a SMILES written)
  it('says nothing about quadruple bonds where no SMILES was written', async () => {
    const d = dimolybdenum(4);
    d.edit('draw', () => {
      const mo = [...d.atoms.values()][0];
      const x = d.addAtom(80, 100, 6, { label: 'Zzq' });
      d.addBond(mo.id, x.id, 1);
    });
    const [s] = await structures(d);
    expect(s.smiles).toBeNull();
    expect(s.note ?? '').not.toContain('quadruple');
  });
});

describe('Batch Convert from the command line ▸ an output folder named through a link', { timeout: 60000 }, () => {
  it('two inputs named alike get two files, not one written over the other', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cw836-'));
    dirs.push(root);
    const out = join(root, 'out'), alias = join(root, 'alias');
    mkdirSync(out);
    symlinkSync(out, alias, 'dir');
    for (const sub of ['a', 'b']) {
      mkdirSync(join(root, sub));
      writeFileSync(join(root, sub, 'x.mol'), writeMolFile(ethanol(), 'x').text);
    }
    const used = new Map<string, Set<string>>();
    const one = await convertFile(join(root, 'a', 'x.mol'), { format: 'mol', outDir: out, overwrite: true, used });
    const two = await convertFile(join(root, 'b', 'x.mol'), { format: 'mol', outDir: alias, overwrite: true, used });
    expect(one.problems).toEqual([]);
    expect(two.problems).toEqual([]);
    expect(readdirSync(out).sort()).toHaveLength(2);
  });

  it('on Windows and Mac, one folder named in two cases shares one set of names', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cw836-'));
    dirs.push(root);
    mkdirSync(join(root, 'out'));
    for (const sub of ['a', 'b']) {
      mkdirSync(join(root, sub));
      writeFileSync(join(root, sub, 'x.mol'), writeMolFile(ethanol(), 'x').text);
    }
    const was = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...was, value: 'darwin' });
    try {
      const used = new Map<string, Set<string>>();
      const one = await convertFile(join(root, 'a', 'x.mol'), { format: 'mol', outDir: join(root, 'out', 'new'), overwrite: true, used });
      const two = await convertFile(join(root, 'b', 'x.mol'), { format: 'mol', outDir: join(root, 'out', 'NEW'), overwrite: true, used });
      expect(one.wrote.map((f) => basename(f))).toEqual(['x.mol']);
      expect(two.wrote.map((f) => basename(f))).not.toEqual(['x.mol']);
    } finally {
      Object.defineProperty(process, 'platform', was);
    }
  });

  it('two different folders still each take the plain name', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cw836-'));
    dirs.push(root);
    for (const sub of ['a', 'b', 'o1', 'o2']) mkdirSync(join(root, sub));
    for (const sub of ['a', 'b']) writeFileSync(join(root, sub, 'x.mol'), writeMolFile(ethanol(), 'x').text);
    const used = new Map<string, Set<string>>();
    await convertFile(join(root, 'a', 'x.mol'), { format: 'mol', outDir: join(root, 'o1'), overwrite: false, used });
    await convertFile(join(root, 'b', 'x.mol'), { format: 'mol', outDir: join(root, 'o2', 'new'), overwrite: false, used });
    expect(readdirSync(join(root, 'o1'))).toEqual(['x.mol']);
    expect(readdirSync(join(root, 'o2', 'new'))).toEqual(['x.mol']);
  });
});

describe('Reading a big SD file a page at a time', { timeout: 60000 }, () => {
  /** An SD file of `n` records, each ethanol named "<prefix> <i>". */
  const sdf = (n: number, prefix: string) => {
    const d = new Doc();
    for (let i = 0; i < n; i++) {
      const e = ethanol();
      d.edit('copy', () => {
        const ids = [...e.atoms.values()].map((a) => d.addAtom(a.x + i * 60, a.y, a.z).id);
        const map = new Map([...e.atoms.keys()].map((id, k) => [id, ids[k]]));
        for (const b of e.bonds.values()) d.addBond(map.get(b.a1)!, map.get(b.a2)!, b.order);
      });
    }
    let text = writeSdfFile(d).text;
    let k = 0;
    // (each record's first line is its name)
    text = text.split('$$$$\n').map((r) => (r.trim() ? `${prefix} ${++k}${r.slice(r.indexOf('\n'))}` : r)).join('$$$$\n');
    return new TextEncoder().encode(text);
  };

  /** An SD file of `n` records written to a new folder, and a count of its reads. */
  const onDisk = (n: number, prefix: string) => {
    const root = mkdtempSync(join(tmpdir(), 'cw836-'));
    dirs.push(root);
    const path = join(root, 'big.sdf');
    writeFileSync(path, sdf(n, prefix));
    return path;
  };
  const counted = async (path: string, reads: { n: number }) => {
    const input = await (await later('cli/tool-args')).pagedInput(path) as { stamp: string; read: () => Promise<Uint8Array> };
    return { stamp: input.stamp, read: () => { reads.n++; return input.read(); } };
  };

  it('a page of the same file, unchanged, is read from the records kept (no read of the file)', async () => {
    const path = onDisk(3, 'Record');
    const reads = { n: 0 };
    const first = await readDrawings(path, await counted(path, reads) as never, { offset: 0, limit: 1 });
    const second = await readDrawings(path, await counted(path, reads) as never, { offset: 1, limit: 1 });
    const third = await readDrawings(path, await counted(path, reads) as never, { offset: 2, limit: 1 });
    expect(reads.n).toBe(1);
    expect([first, second, third].map((r) => r.drawings.map((d) => [d.index, d.name]))).toEqual([[[0, 'Record 1']], [[1, 'Record 2']], [[2, 'Record 3']]]);
    expect(third.total).toBe(3);
  });

  it('a file changed between pages is read again', async () => {
    const path = onDisk(2, 'Old');
    const reads = { n: 0 };
    await readDrawings(path, await counted(path, reads) as never, { offset: 0, limit: 1 });
    writeFileSync(path, sdf(3, 'New'));
    const r = await readDrawings(path, await counted(path, reads) as never, { offset: 1, limit: 1 });
    expect(reads.n).toBe(2);
    expect(r.drawings.map((d) => d.name)).toEqual(['New 2']);
    expect(r.total).toBe(3);
  });

  it('keeps two files, and never one over the most it keeps', async () => {
    const { pagedRecords } = await later('cli/ops') as { pagedRecords: <T>(file: string, stamp: string, size: number, split: () => T, most?: number) => T };
    const split = vi.fn(() => ['a record']);
    for (const f of ['one.sdf', 'two.sdf', 'one.sdf', 'two.sdf']) pagedRecords(f, '1', 10, split, 100);
    expect(split).toHaveBeenCalledTimes(2);
    // (a third file puts out the one used least lately)
    pagedRecords('three.sdf', '1', 10, split, 100);
    pagedRecords('two.sdf', '1', 10, split, 100);
    pagedRecords('one.sdf', '1', 10, split, 100);
    expect(split).toHaveBeenCalledTimes(4);
    // (a file over the most is split again for every page)
    split.mockClear();
    for (let i = 0; i < 3; i++) pagedRecords('huge.sdf', '1', 101, split, 100);
    expect(split).toHaveBeenCalledTimes(3);
  });
});

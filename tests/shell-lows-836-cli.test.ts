// Batch 836: the command line's low-severity fixes. A SMILES file says when quadruple bonds were
// written single, two names for one output folder (a link) don't let two conversions write the
// same file, and paging through a big SD file splits it once.
//
// A metal-metal quadruple bond, as between the two molybdenum atoms of [Mo2Cl8]4− (a textbook
// example of bond order four); here only the bond's order matters. Ethanol, CCO, is PubChem CID 702.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { structures, smilesLines, readDrawings } from '../src/cli/ops';
import { convertFile } from '../src/cli/files';
import { writeMolFile, writeSdfFile } from '../src/io/chem-formats';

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
  it('says the quadruple bond was written single', async () => {
    const [s] = await structures(dimolybdenum(4));
    expect(s.smiles).toBeTruthy();
    expect(s.note).toMatch(/quadruple bond was read as single/);
    const w = await smilesLines([{ name: 'dimer', doc: dimolybdenum(4) }]);
    expect(w.notes.join('\n')).toMatch(/^dimer: Its quadruple bond was read as single/);
  });

  it('says nothing for a structure without one', async () => {
    const [s] = await structures(dimolybdenum(1));
    expect(s.note).toBeUndefined();
    expect((await smilesLines([{ name: 'dimer', doc: dimolybdenum(1) }])).notes).toEqual([]);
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

  it('splits the file once for every page of the same file', async () => {
    const bytes = sdf(3, 'Record');
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');
    const whole = () => decode.mock.calls.filter(([b]) => (b as Uint8Array | undefined)?.byteLength === bytes.byteLength).length;
    const first = await readDrawings('big.sdf', bytes.slice(), { offset: 0, limit: 1 });
    const before = whole();
    const second = await readDrawings('big.sdf', bytes.slice(), { offset: 1, limit: 1 });
    const third = await readDrawings('big.sdf', bytes.slice(), { offset: 2, limit: 1 });
    expect(whole()).toBe(before);
    expect([first, second, third].map((r) => r.drawings.map((d) => [d.index, d.name]))).toEqual([[[0, 'Record 1']], [[1, 'Record 2']], [[2, 'Record 3']]]);
    expect(third.total).toBe(3);
    decode.mockRestore();
  });

  it('a file changed between pages is read again', async () => {
    await readDrawings('changed.sdf', sdf(2, 'Old'), { offset: 0, limit: 1 });
    const r = await readDrawings('changed.sdf', sdf(2, 'New'), { offset: 1, limit: 1 });
    expect(r.drawings.map((d) => d.name)).toEqual(['New 2']);
  });
});

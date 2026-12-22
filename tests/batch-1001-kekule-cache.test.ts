// Coordinators batch #1001 (from #1011): opening a file with the same abbreviation many times works
// out the label's Kekulé structures once, not once for each copy.
import { describe, expect, it, vi } from 'vitest';

const calls = { n: 0 };
vi.mock('../src/chem/labels', async (orig) => {
  const real = await orig<typeof import('../src/chem/labels')>();
  return { ...real, kekuleForms: (...a: Parameters<typeof real.kekuleForms>) => { calls.n++; return real.kekuleForms(...a); } };
});

import { addNicknames, removeNickname } from '../src/chem/labels';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile } from '../src/io/chem-formats';

describe('a file with many copies of one abbreviation', () => {
  it('reads each copy of Ph as the label without working out its Kekulé structures again', () => {
    // (no source needed: how much work is done, not a chemistry value) phenyl labels, each on a methyl
    const make = (n: number) => {
      const d = new Doc();
      d.edit('Build', () => { for (let i = 0; i < n; i++) { const c = d.addAtom(40 * i, 0, 6), p = d.addAtom(40 * i, 30, 6, { label: 'Ph' }); d.addBond(c.id, p.id, 1); } });
      return toMolfile(d, d.atoms.keys(), '', { files: true }).molblock;
    };
    const count = (n: number) => { const mb = make(n); calls.n = 0; const m = readMolfile(mb); expect(m?.atoms.filter((a) => a.sym === 'Ph').length).toBe(n); return calls.n; };
    // (once for the label, maybe once more for the other way it may join: never once per copy)
    const many = count(40);
    expect(many).toBeGreaterThan(0);
    expect(many).toBeLessThanOrEqual(2);
  });
  it('lets the structures go once many large ones are kept', () => {
    // (no source needed: how much is kept) chains of six p-phenylenes, 64 Kekulé structures each,
    // told apart by their alkyl ends
    const ring = 'c1ccc(cc1)', names = Array.from({ length: 24 }, (_, k) => `Zq${'abcdefghijklmnopqrstuvwx'[k]}`);
    addNicknames(Object.fromEntries(names.map((n, k) => [n, ring.repeat(6) + 'C'.repeat(k + 1)])));
    try {
      const read = (name: string) => {
        const d = new Doc();
        d.edit('Build', () => { const c = d.addAtom(0, 0, 6), p = d.addAtom(0, 30, 6, { label: name }); d.addBond(c.id, p.id, 1); });
        const mb = toMolfile(d, d.atoms.keys(), '', { files: true }).molblock;
        calls.n = 0;
        expect(readMolfile(mb)?.atoms.some((a) => a.sym === name), name).toBe(true);
        return calls.n;
      };
      expect(read(names[0])).toBeGreaterThan(0);
      expect(read(names[0])).toBe(0);
      for (const n of names.slice(1)) read(n);
      expect(read(names[0])).toBeGreaterThan(0);
    } finally { for (const n of names) removeNickname(n); }
  });
});

// Saving a structure with a few hundred thousand drawn hydrogen atoms as a molfile: the drawn
// hydrogens are moved after the other atoms (hydrogensLast) without spreading them into a push,
// which overflows the stack past about 125,000 values (src/io/min-max.ts).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';

describe('a molfile of a chain with 200,000 drawn hydrogens', () => {
  it('writes every atom, the hydrogens after the carbons', () => {
    // (a chain of n carbons, each with one drawn H: CH3 at both ends counted by the writer, not drawn)
    const n = 200_000;
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('build', () => {
      let prev = -1;
      for (let i = 0; i < n; i++) {
        const c = doc.addAtom(i * 20, 0, 6).id;
        ids.push(c);
        if (prev >= 0) doc.addBond(prev, c, 1);
        const h = doc.addAtom(i * 20, 20, 1).id;
        ids.push(h);
        doc.addBond(c, h, 1);
        prev = c;
      }
    });
    const { molblock: text } = toMolfile(doc, ids);
    const lines = text.split('\n');
    // (V3000 past 999 atoms: the counts line is "M  V30 COUNTS atoms bonds ...")
    expect(text).toContain(`M  V30 COUNTS ${2 * n} ${2 * n - 1}`);
    const atomLines = lines.filter((l) => /^M {2}V30 \d+ [A-Z][a-z]? /.test(l));
    expect(atomLines).toHaveLength(2 * n);
    expect(atomLines[n - 1]).toMatch(/^M {2}V30 \d+ C /);
    expect(atomLines[n]).toMatch(/^M {2}V30 \d+ H /);
  }, 120000);
});

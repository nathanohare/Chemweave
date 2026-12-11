// Coordinators #1086 (outside review of Chemweave #1116), the two medium items.

import { describe, it, expect } from 'vitest';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { proposalLeftOut } from '../src/ai/assistant';

describe('Check NMR Data ▸ an imported impurity table with solvents among its compounds', () => {
  it('reads an acetone row as a compound, not the name column as a column of solvents', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const json = JSON.stringify([{ id: 'user-1', title: 'Example impurities', columns: [{ key: 'name', label: 'Impurity' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Acetone', h: '2.09' }, { name: 'Example B', h: '1.96' }, { name: 'Example C', h: '3.28' }] }]);
    expect(importedPeaks(json, 'Acetone-d6', '1H').map((x) => x.shift)).toEqual([2.09, 1.96, 3.28]);
  });
});

describe('Assistant ▸ a proposed CXSMILES with parts a drawing leaves out', () => {
  it('says so after drawing it, as pasting one does', () => {
    // (a polystyrene repeat unit with its polymer bracket, Sg, written as CXSMILES)
    expect(proposalLeftOut('*CC(*)c1ccccc1 |Sg:n:1,2::ht|')).toContain('S-groups (polymer brackets, data)');
    expect(proposalLeftOut('C[C@H](N)C(=O)O |&1:1|')).toBe('');
    expect(proposalLeftOut('CCO')).toBe('');
  });
});

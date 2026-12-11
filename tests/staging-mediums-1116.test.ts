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

  it('still takes a first column that holds only solvents as the solvent column', () => {
    // (CHCl3 in CDCl3 7.26 and DMSO-d5 in DMSO-d6 2.50: H. E. Gottlieb, V. Kotlyar, A. Nudelman,
    // J. Org. Chem. 1997, 62, 7512-7515, Table 1)
    const json = JSON.stringify([{ id: 'user-2', title: 'Example residual peaks', columns: [{ key: 'sol', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ sol: 'CDCl3', h: '7.26' }, { sol: 'DMSO-d6', h: '2.50' }] }]);
    expect(importedPeaks(json, 'DMSO-d6', '1H').map((x) => x.shift)).toEqual([2.5]);
  });

  it('reads a table of only acetone, THF and toluene under a Compound header as compounds', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const json = JSON.stringify([{ id: 'user-3', title: 'Example impurities', columns: [{ key: 'name', label: 'Compound' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Acetone', h: '2.09' }, { name: 'THF', h: '3.58' }, { name: 'Toluene', h: '2.30' }] }]);
    expect(importedPeaks(json, 'Acetone-d6', '1H').map((x) => x.shift)).toEqual([2.09, 3.58, 2.3]);
  });

  it('keeps to the solvent asked for when a Solvent column has an unlisted solvent or real subscripts', () => {
    // (CHCl3 in CDCl3 7.26 and DMSO-d5 in DMSO-d6 2.50: Gottlieb et al. 1997, as above; the third
    // row's number is a parse input only)
    const json = JSON.stringify([{ id: 'user-4', title: 'Example residual peaks', columns: [{ key: 'sol', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ sol: 'CDCl₃', h: '7.26' }, { sol: 'DMSO-d6', h: '2.50' }, { sol: 'Example-d9', h: '1.11' }] }]);
    expect(importedPeaks(json, 'DMSO-d6', '1H').map((x) => x.shift)).toEqual([2.5]);
    expect(importedPeaks(json, 'CDCl3', '1H').map((x) => x.shift)).toEqual([7.26]);
  });

  it('never takes a column headed Compound, or one merely starting with Solvent, as the solvents', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const later = JSON.stringify([{ id: 'user-6', title: 'Example', columns: [{ key: 'n', label: 'No.' }, { key: 'name', label: 'Compound' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ n: '1', name: 'Acetone', h: '2.09' }, { n: '2', name: 'Example B', h: '1.96' }] }]);
    expect(importedPeaks(later, 'Acetone-d6', '1H').map((x) => x.shift)).toEqual([2.09, 1.96]);
    const free = JSON.stringify([{ id: 'user-7', title: 'Example', columns: [{ key: 'name', label: 'Name' }, { key: 'f', label: 'Solvent-free' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Example A', f: 'yes', h: '1.1' }, { name: 'Example B', f: 'no', h: '2.2' }] }]);
    expect(importedPeaks(free, 'CDCl3', '1H').map((x) => x.shift)).toEqual([1.1, 2.2]);
  });

  it('takes a first column of solvents under another header, and reads a shift column labelled with subscripts', () => {
    // (CHCl3 in CDCl3 7.26 and DMSO-d5 in DMSO-d6 2.50: Gottlieb et al. 1997, as above)
    const medium = JSON.stringify([{ id: 'user-8', title: 'Example', columns: [{ key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ m: 'CDCl3', h: '7.26' }, { m: 'DMSO-d6', h: '2.50' }] }]);
    expect(importedPeaks(medium, 'CDCl3', '1H').map((x) => x.shift)).toEqual([7.26]);
    const sub = JSON.stringify([{ id: 'user-9', title: 'Example', columns: [{ key: 'name', label: 'Name' }, { key: 'a', label: '1H CDCl₃', shift: '1H' }, { key: 'b', label: '1H DMSO-d₆', shift: '1H' }], rows: [{ name: 'Example A', a: '7.26', b: '2.50' }] }]);
    expect(importedPeaks(sub, 'CDCl3', '1H').map((x) => x.shift)).toEqual([7.26]);
  });

  it('takes a column headed Solvent name, or a Medium column with unlisted solvents, as the solvents', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const named = JSON.stringify([{ id: 'user-10', title: 'Example', columns: [{ key: 'i', label: 'Impurity' }, { key: 's', label: 'Solvent name' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ i: 'Example A', s: 'CDCl3', h: '1.11' }, { i: 'Example A', s: 'DMSO-d6', h: '2.22' }] }]);
    expect(importedPeaks(named, 'DMSO-d6', '1H').map((x) => x.shift)).toEqual([2.22]);
    const medium = JSON.stringify([{ id: 'user-11', title: 'Example', columns: [{ key: 'c', label: 'Compound' }, { key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ c: 'Example A', m: 'CDCl3', h: '1.11' }, { c: 'Example A', m: 'Example-d9', h: '3.33' }, { c: 'Example A', m: 'Example-d7', h: '4.44' }] }]);
    expect(importedPeaks(medium, 'CDCl3', '1H').map((x) => x.shift)).toEqual([1.11]);
  });

  it('keeps to the Solvent column\u2019s rows also beside a shift column labelled with a solvent', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const json = JSON.stringify([{ id: 'user-12', title: 'Example', columns: [{ key: 'n', label: 'Name' }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H CDCl₃', shift: '1H' }], rows: [{ n: 'Example A', s: 'CDCl3', h: '1.11' }, { n: 'Example A', s: 'DMSO-d6', h: '2.22' }] }]);
    expect(importedPeaks(json, 'CDCl3', '1H').map((x) => x.shift)).toEqual([1.11]);
  });

  it('keeps the rows of a first column headed Solvent beside columns per solvent, and ignores a Solvent class column', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const first = JSON.stringify([{ id: 'user-13', title: 'Example', columns: [{ key: 's', label: 'Solvent' }, { key: 'a', label: '1H CDCl3', shift: '1H' }, { key: 'b', label: '1H DMSO-d6', shift: '1H' }], rows: [{ s: 'Acetone', a: '2.17', b: '2.09' }, { s: 'Toluene', a: '2.36', b: '2.30' }] }]);
    expect(importedPeaks(first, 'CDCl3', '1H').map((x) => x.shift)).toEqual([2.17, 2.36]);
    const cls = JSON.stringify([{ id: 'user-14', title: 'Example', columns: [{ key: 'n', label: 'Name' }, { key: 'c', label: 'Solvent class' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ n: 'Example A', c: 'Class 2', h: '1.1' }, { n: 'Example B', c: 'Class 3', h: '2.2' }] }]);
    expect(importedPeaks(cls, 'CDCl3', '1H').map((x) => x.shift)).toEqual([1.1, 2.2]);
  });

  it('takes a Solvent column after the names over the first column', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const json = JSON.stringify([{ id: 'user-5', title: 'Example', columns: [{ key: 'name', label: '' }, { key: 'sol', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Acetone', sol: 'CDCl3', h: '2.17' }, { name: 'Acetone', sol: 'DMSO-d6', h: '2.09' }] }]);
    expect(importedPeaks(json, 'DMSO-d6', '1H').map((x) => x.shift)).toEqual([2.09]);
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

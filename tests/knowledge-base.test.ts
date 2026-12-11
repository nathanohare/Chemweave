// @vitest-environment jsdom
//
// The Knowledge Base: CAS numbers checked by their check digit, a typed shift finding the solvent
// it belongs to, tables the user imports from their own copies, and abbreviations explained on hover.

import { describe, expect, it } from 'vitest';
import { cellNumbers, cellShiftRanges, findRows, isCas, parseUserTable, searchedShift, sortRows, tableTsv, filterValues } from '../src/kb/tables';
import { explainPieces, glossaryEntry, glossaryTip, GLOSSARY } from '../src/kb/glossary';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { BUILT_IN_TABLES, GLOSSARY_TABLE } from '../src/kb/data';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import type { KbTable } from '../src/kb/tables';
import { explained, looksLikeSmiles } from '../src/ui/knowledge-base';

const names = (rows: { row: Record<string, unknown> }[]) => rows.map((m) => m.row.name);

// A small table of NMR solvent peaks, like one a user imports, for the shift search.
const NMR: KbTable = {
  id: 'nmr-test', title: 'NMR peaks', about: '',
  columns: [
    { key: 'name', label: 'Solvent' }, { key: 'aka', label: 'Also', hidden: true }, { key: 'cas', label: 'CAS' },
    { key: 'h', label: '1H (ppm)', shift: '1H' }, { key: 'c', label: '13C (ppm)', shift: '13C' },
    { key: 'smiles', label: 'SMILES', hidden: true },
  ],
  rows: [
    { name: 'Chloroform-d', aka: 'CDCl3', cas: '865-49-6', h: '7.26, 1.56 (H2O)', c: '77.16', smiles: '[2H]C(Cl)(Cl)Cl' },
    { name: 'Dichloromethane-d2', aka: 'CD2Cl2', cas: '1665-00-5', h: '5.32, 1.52 (H2O)', c: '53.84', smiles: '[2H]C([2H])(Cl)Cl' },
    { name: 'Acetonitrile-d3', aka: 'CD3CN', cas: '2206-26-0', h: '1.94, 2.13 (H2O)', c: '1.32, 118.26', smiles: '[2H]C([2H])([2H])C#N' },
    { name: 'Dimethyl sulfoxide-d6', aka: 'DMSO-d6', cas: '2206-27-1', h: '2.50, 3.33 (H2O)', c: '39.52', smiles: '[2H]C([2H])([2H])S(=O)C([2H])([2H])[2H]' },
    { name: 'Methanol-d4', aka: 'CD3OD', cas: '811-98-3', h: '3.31, 4.87 (OH)', c: '49.00', smiles: '[2H]OC([2H])([2H])[2H]' },
    { name: 'Pyridine-d5', aka: 'C5D5N', cas: '7291-22-7', h: '8.74, 7.58, 7.22', c: '150.35, 135.91, 123.87', smiles: '[2H]c1nc([2H])c([2H])c([2H])c1[2H]' },
  ],
  sources: [],
};

describe('CAS numbers', () => {
  it('accepts numbers whose check digit is right', () => {
    expect(isCas('109-99-9')).toBe(true); // THF
    expect(isCas('7732-18-5')).toBe(true); // water
    expect(isCas('865-49-6')).toBe(true); // CDCl3
  });
  it('rejects a wrong check digit or a shape that is not a CAS number', () => {
    expect(isCas('109-99-8')).toBe(false);
    expect(isCas('109-9-9')).toBe(false);
    expect(isCas('7.26')).toBe(false);
  });
  it('every built-in CAS number is valid', () => {
    for (const t of BUILT_IN_TABLES) for (const r of t.rows) if (typeof r.cas === 'string') expect(isCas(r.cas), `${t.id} ${r.cas}`).toBe(true);
  });
});

describe('searching', () => {
  it('reads a number typed alone as a shift', () => {
    expect(searchedShift('7.26')).toBe(7.26);
    expect(searchedShift('2.50 ppm')).toBe(2.5);
    expect(searchedShift('δ 77.2')).toBe(77.2);
    // (a typographic minus is a minus, as the tables print negative values: coordinators #1083's sibling)
    expect(searchedShift('\u22120.05')).toBe(-0.05);
    expect(cellShiftRanges('\u22120.05, 0.10\u2013\u22120.20')).toEqual([[-0.05, -0.05], [-0.2, 0.1]]);
    expect(cellShiftRanges('7.40\u22127.28')).toEqual([[7.28, 7.4]]);
    expect(cellShiftRanges('7.40-7.28')).toEqual([[7.28, 7.4]]);
    expect(cellShiftRanges('7.26 \u22120.50')).toEqual([[7.26, 7.26], [-0.5, -0.5]]);
    expect(searchedShift('DMSO')).toBeNull();
    expect(cellNumbers('7.09, 7.01, 2.08')).toEqual([7.09, 7.01, 2.08]);
  });

  it('finds the solvent a peak belongs to, nearest first', () => {
    // pyridine-d5's 7.22 is within 0.05 too, and further away
    expect(names(findRows(NMR, '7.26'))).toEqual(['Chloroform-d', 'Pyridine-d5']);
    expect(names(findRows(NMR, '77.2'))).toEqual(['Chloroform-d']);
    // 1.56 is water in CDCl3; 1.52 water in CD2Cl2 is within 0.05 too, and further away
    // and CD3CN's 13C peak at 1.32 is within 0.5, ranked after the 1H matches
    expect(names(findRows(NMR, '1.55'))).toEqual(['Chloroform-d', 'Dichloromethane-d2', 'Acetonitrile-d3']);
    expect(findRows(NMR, '9.9')).toEqual([]);
  });

  it('finds by CAS number exactly, and by words in any column', () => {
    expect(names(findRows(NMR, '2206-27-1'))).toEqual(['Dimethyl sulfoxide-d6']);
    expect(names(findRows(NMR, 'cd3 methanol'))).toEqual(['Methanol-d4']);
  });

  it('matches structures the caller found equal', () => {
    const same = new Set(['[2H]C(Cl)(Cl)Cl']);
    expect(names(findRows(NMR, 'ClC([2H])(Cl)Cl', {}, same))).toEqual(['Chloroform-d']);
  });

  it('filters, sorts and copies', () => {
    expect(filterValues(GLOSSARY_TABLE, 'kind')).toContain('Solvent');
    const solvents = findRows(GLOSSARY_TABLE, '', { kind: 'Solvent' });
    expect(solvents.length).toBeGreaterThan(3);
    expect(solvents.every((m) => m.row.kind === 'Solvent')).toBe(true);
    const bp = SOLVENTS_TABLE.columns.find((c) => c.key === 'bp')!;
    const sorted = sortRows(findRows(SOLVENTS_TABLE, ''), bp, false);
    expect(sorted[0].row.name).toBe('Diethyl ether'); // bp 34.5 °C
    const tsv = tableTsv(SOLVENTS_TABLE, findRows(SOLVENTS_TABLE, 'chloroform')).split('\n');
    expect(tsv[0].split('\t')[0]).toBe('Solvent');
    expect(tsv[1].split('\t')[0]).toBe('Chloroform');
  });

  it('tells SMILES from names and CAS numbers', () => {
    expect(looksLikeSmiles('CC(=O)OCC')).toBe(true);
    expect(looksLikeSmiles('c1ccccc1')).toBe(true);
    expect(looksLikeSmiles('chloroform')).toBe(false);
    expect(looksLikeSmiles('109-99-9')).toBe(false);
  });
});

describe('tables imported by the user', () => {
  it('reads CSV with quotes, finds shift and filter columns, and stays personal', () => {
    const t = parseUserTable('Compound,Solvent,1H (ppm),13C (ppm),Note\n"Acetone, residual",CDCl3,2.17,30.6,"CH3"\nEthyl acetate,CDCl3,"2.05, 4.12",171.4,\nEthyl acetate,C6D6,1.65,170.4,', 'My impurities', 'user-1')!;
    expect(t.personal).toBe(true);
    expect(t.columns.map((c) => c.shift ?? null)).toEqual([null, null, '1H', '13C', null]);
    expect(t.columns.find((c) => c.key === 'solvent')!.filter).toBe(true);
    expect(t.rows[0].compound).toBe('Acetone, residual');
    expect(findRows(t, '2.17').map((m) => m.row.compound)).toEqual(['Acetone, residual']);
    expect(findRows(t, '4.12').map((m) => m.row.compound)).toEqual(['Ethyl acetate']);
    expect(findRows(t, '', { solvent: 'C6D6' })).toHaveLength(1);
  });

  it('reads tab-separated text pasted from a sheet', () => {
    const t = parseUserTable('Name\tbp\nTHF\t66\nEther\t35', 'Boiling points', 'user-2')!;
    expect(t.columns[1].numeric).toBe(true);
    expect(t.rows[1].bp).toBe(35);
  });

  it('refuses text that is not a table', () => {
    expect(parseUserTable('just one line', 'x', 'u')).toBeNull();
    expect(parseUserTable('one column\nvalue', 'x', 'u')).toBeNull();
  });
});

describe('abbreviations', () => {
  it('every entry says what it stands for, and terms are not repeated', () => {
    const seen = new Set<string>();
    for (const g of GLOSSARY) {
      expect(g.full, g.term).toBeTruthy();
      expect(seen.has(g.term.toLowerCase()), g.term).toBe(false);
      seen.add(g.term.toLowerCase());
    }
  });

  it('gives a one-line tip', () => {
    expect(glossaryEntry('hsdb')?.term).toBe('HSDB');
    expect(glossaryTip('HSDB')).toMatch(/^HSDB: Hazardous Substances Data Bank\./);
  });

  it('explains the abbreviations in a line of text, and single letters only on their own', () => {
    const p = explainPieces('HSDB 50 ppm in DMSO');
    expect(p.filter((x) => x.tip).map((x) => x.text)).toEqual(['HSDB', 'ppm', 'DMSO']);
    expect(p.map((x) => x.text).join('')).toBe('HSDB 50 ppm in DMSO');
    expect(explainPieces('s')[0].tip).toMatch(/Singlet/);
    expect(explainPieces('is a solvent').some((x) => x.tip && x.text === 's')).toBe(false);
  });

  it('shows them as abbr elements with a title', () => {
    const div = document.createElement('div');
    div.append(explained('Boc2O (1.2 equiv)'));
    const abbr = [...div.querySelectorAll('abbr')].map((a) => a.textContent);
    // written Boc₂O on screen (the data and a copy keep Boc2O)
    expect(abbr).toContain('Boc₂O');
    expect(div.textContent).toBe('Boc₂O (1.2 equiv)');
  });

  it('writes the formulas in the hover text properly too (style guide S27)', () => {
    const div = document.createElement('div');
    div.append(explained('2.50 (quint)'));
    const tip = div.querySelector('abbr')?.title ?? '';
    expect(tip).toContain('CHD₂');
    expect(tip).toContain('CD₃');
    expect(tip).not.toMatch(/CD3|CHD2/);
  });
});

describe('Check NMR Data ▸ ranges in an imported shift table', () => {
  it('takes a range written with the minus sign or a hyphen as its two ends, not a negative shift', () => {
    // (the numbers are parse inputs only, no chemistry claim)
    const json = JSON.stringify([{ id: 'user-1', title: 'Example table', columns: [{ key: 'name', label: 'Impurity' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ name: 'Example A', h: '7.40−7.28' }, { name: 'Example B', h: '1.30-1.25' }] }]);
    expect(importedPeaks(json, 'CDCl3', '1H').map((x) => x.shift)).toEqual([7.28, 7.4, 1.25, 1.3]);
  });
});

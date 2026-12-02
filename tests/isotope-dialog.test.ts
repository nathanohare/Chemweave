// Insert ▸ Isotope Pattern and the R-Group Table: wildcard structures have no isotope pattern, the
// dialog never waits for ever on the chemistry engine, typed compounds live in the table's own
// Compound cell, and the R-Group Table analyzes only the rows it keeps.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { parseFormula } from '../src/sheet/formula';
import { evaluate, type EvalHost } from '../src/sheet/evaluate';
import { CellError } from '../src/sheet/values';
import type { MolProps } from '../src/sheet/properties';
import { ionPeaks } from '../src/sheet/isotopes';
import { molProps } from '../src/chem/props';
import { isotopeTable } from '../src/sheet/isotope-table';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import { Workbook } from '../src/sheet/workbook';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('Isotope Pattern: wildcard atoms', () => {
  it('refuses a wildcard SMILES in the shared isotope code and in ISOMZ', () => {
    const wild = molProps(RDKit, '*CC') as MolProps;
    const r = ionPeaks({ mol: wild }, '[M+H]+');
    expect(r).toBeInstanceOf(CellError);
    expect((r as CellError).detail).toMatch(/wildcard/);
    const host: EvalHost = { value: () => null, block: () => [[null]], hasSheet: () => true, molecule: () => wild };
    const v = evaluate(parseFormula('=ISOMZ("*CC","[M+H]+",0)'), host);
    expect(v).toBeInstanceOf(CellError);
  });
  it('still gives bromoethane its pattern', () => {
    const m = molProps(RDKit, 'CCBr') as MolProps;
    const r = ionPeaks({ mol: m }, '[M+H]+');
    expect(r).not.toBeInstanceOf(CellError);
    // 79Br 50.69 % and 81Br 49.31 % (IUPAC, Pure Appl. Chem. 2016): M+2 is about 97 % of M
    const peaks = (r as { peaks: ({ rel: number } | undefined)[] }).peaks;
    expect(peaks[2]!.rel).toBeGreaterThan(95);
    expect(peaks[2]!.rel).toBeLessThan(100);
  });
});

describe('Isotope Pattern: the chemistry engine never loads', () => {
  it('stops waiting after the time limit', async () => {
    const engine = { ready: false, props: () => new Promise(() => {}), substructure: () => new Promise(() => {}) } as unknown as ChemEngine;
    const chem = new SheetChem(engine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'CCBr'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    expect(chem.busy).toBe(true);
    const out = await Promise.race([chem.settled(50), new Promise<string>((r) => setTimeout(() => r('hung'), 2000))]);
    expect(out).toBe(false);
  });
});

describe('Isotope Pattern: a typed compound', () => {
  it('has the peaks read the table\'s own Compound cell', () => {
    const t = isotopeTable({ sheet: 'Sheet1', at: { row: 4, col: 2 }, source: '', compound: 'C6H5Cl', ion: '[M+H]+', peaks: [0, 2], found: false, chart: 'none' });
    const compound = t.cells.find((c) => c.input === 'C6H5Cl')!;
    expect([compound.row, compound.col]).toEqual([4, 3]);
    const mz = t.cells.filter((c) => c.input.startsWith('=ISOMZ'));
    expect(mz.length).toBe(2);
    for (const c of t.cells.filter((x) => x.input.startsWith('=ISO'))) expect(c.input).toContain('($D$5,');
  });
});

describe('R-Group Table: rows that are dropped', () => {
  it('sends only the rows it keeps to be analyzed', async () => {
    const mod = await import(/* @vite-ignore */ '../src/chem/rgroup');
    const sent: string[][] = [];
    const out = await mod.rowMasses(['a', 'b', 'c'], [true, false, true], async (m: string[]) => {
      sent.push(m);
      return { results: m.map((x) => ({ formula: x, mw: 1, exact: 2 })) };
    });
    expect(sent).toEqual([['a', 'c']]);
    expect(out).toEqual([{ formula: 'a', mw: 1, exact: 2 }, null, { formula: 'c', mw: 1, exact: 2 }]);
    const none = await mod.rowMasses(['a'], [false], async () => { throw new Error('should not be asked'); });
    expect(none).toEqual([null]);
  });
});

// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern and the R-Group Table: wildcard structures have no isotope pattern (in
// sheets and in the Analysis panel), an engine that has failed answers every question so nothing
// waits for ever while a slow engine is still waited for, typed compounds live in the table's own
// Compound cell, and the R-Group Table analyzes only the rows it keeps.

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import { parseFormula } from '../src/sheet/formula';
import { evaluate, type EvalHost } from '../src/sheet/evaluate';
import { CellError } from '../src/sheet/values';
import { molProps, panelProps } from '../src/chem/props';
import { ionInfo } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import { Workbook } from '../src/sheet/workbook';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.answer }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.answer = null; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function insert(mode: unknown, source: string): Promise<void> {
  asked.answer = { source, ion: '[M+H]+', min: '0.5', found: 'false', chart: 'none' };
  const done = priv(mode).isotopePattern();
  for (let k = 0; k < 20; k++) { await tick(); settleFrames(); }
  await done;
}
const failed = 'The chemistry engine stopped again, so it was not restarted. Save your work and restart Chemweave to use it again.';
const props = (s: string) => ({ formula: 'CH3NO', mw: 45.041, exact: 45.021464, charge: 0, smiles: s, inchikey: '', clogp: 0, tpsa: 0, hbd: 1, hba: 2, rotb: 0 });

describe('wildcard atoms have no isotope pattern', () => {
  it('ISOMZ and ISOABUND refuse a wildcard SMILES the engine read, and still work for bromoethane', () => {
    const host: EvalHost = { value: () => null, block: () => [[null]], hasSheet: () => true, molecule: (src) => ('smiles' in src ? (molProps(RDKit, src.smiles) as never) : null) };
    for (const f of ['=ISOMZ("*CC","[M+H]+",0)', '=ISOABUND("*CC","[M+H]+",0)']) {
      const v = evaluate(parseFormula(f), host);
      expect(v).toBeInstanceOf(CellError);
      expect((v as CellError).detail).toMatch(/wildcard/);
    }
    // 79Br 50.69 % and 81Br 49.31 % (IUPAC, Pure Appl. Chem. 2016): M+2 is about 97 % of M
    const m2 = evaluate(parseFormula('=ISOABUND("CCBr","[M+H]+",2)'), host) as number;
    expect(m2).toBeGreaterThan(95);
    expect(m2).toBeLessThan(100);
  });

  it('the Analysis panel gives no ion or pattern for a wildcard structure either', () => {
    const ion = (smi: string) => {
      const m = RDKit.get_mol(smi);
      const p = panelProps(RDKit, m);
      const exact = JSON.parse(m.get_descriptors()).exactmw as number;
      m.delete();
      const r: FragmentResult = { formula: '', exact, mw: 0, charge: 0, smiles: smi, props: p };
      return ionInfo(r, '[M+H]+');
    };
    expect(ion('*CC')).toBeNull();
    expect(ion('CCBr')).not.toBeNull();
  });
});

describe('the chemistry engine fails to load', () => {
  it('answers every question with its error, so settled() returns', async () => {
    const engine = { ready: false, error: failed, props: () => Promise.reject(new Error(failed)), substructure: () => Promise.reject(new Error(failed)) } as unknown as ChemEngine;
    const chem = new SheetChem(engine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'CCBr'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    const out = await Promise.race([chem.settled().then(() => 'settled'), new Promise<string>((r) => setTimeout(() => r('hung'), 2000))]);
    expect(out).toBe('settled');
    expect(chem.busy).toBe(false);
    expect(wb.sheet.value(0, 1)).toBeInstanceOf(CellError);
  });

  it('the dialog says so at once, with the engine\'s own words, and makes no table', async () => {
    const r = rig(['Sheet1']);
    priv(r.mode).chem = new SheetChem({ ready: false, error: failed, props: () => Promise.reject(new Error(failed)), substructure: async () => ({ results: [] }) } as never, (() => ({ molblock: 'm' })) as never);
    await insert(r.mode, 'C1NO1');
    expect(r.flashes.some((f) => f.includes('restart Chemweave'))).toBe(true);
    expect(r.wb.sheets[0].cell(0, 3)?.input).toBeUndefined();
  });

  it('a slow engine is waited for, and the table is made', async () => {
    const r = rig(['Sheet1']);
    priv(r.mode).chem = new SheetChem({ ready: true, props: async (m: string[]) => { await new Promise((x) => setTimeout(x, 300)); return m.map(props); }, substructure: async () => ({ results: [] }) } as never, (() => ({ molblock: 'm' })) as never);
    await insert(r.mode, 'C1NO1');
    expect(r.flashes.some((f) => f.includes('Working out the pattern'))).toBe(true);
    expect(r.wb.sheets[0].cell(0, 3)?.input).toBe('C1NO1');
  });
});

describe('a typed compound', () => {
  it('is kept in the table\'s Compound cell, and the peaks follow when that cell is edited', async () => {
    const r = rig(['Sheet1']);
    await insert(r.mode, 'C2H6O');
    const s = r.wb.sheets[0];
    expect(s.cell(0, 3)?.input).toBe('C2H6O');
    expect(s.cell(4, 3)?.input).toBe('=ISOMZ($D$1,$D$2,0)');
    // [C2H7O]+: 2 x 12 + 7 x 1.007825 + 15.994915 - 0.000549 (electron) = 47.0491 (AME2020 atomic masses)
    expect(s.value(4, 3)).toBeCloseTo(47.0491, 3);
    r.wb.edit('Type', () => s.setInput(0, 3, 'C2H6'));
    // [C2H7]+: 24 + 7.054775 - 0.000549 = 31.0542
    expect(s.value(4, 3)).toBeCloseTo(31.0542, 3);
  });

  it('shows typed SMILES as the SMILES, not as a formula with lowered digits', async () => {
    const r = rig(['Sheet1']);
    priv(r.mode).chem = new SheetChem({ ready: true, props: async (m: string[]) => m.map(props), substructure: async () => ({ results: [] }) } as never, (() => ({ molblock: 'm' })) as never);
    await insert(r.mode, 'C1NO1');
    const c = r.wb.sheets[0].cell(0, 3);
    expect(c?.input).toBe('C1NO1');
    expect(c?.style?.chem).toBeFalsy();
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

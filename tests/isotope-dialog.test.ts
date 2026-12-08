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
import { writeSheetFile } from '../src/io/sheet-files';
import { makeStructure } from '../src/sheet/workbook';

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
});

describe('settled() with a stand-in engine that is loading (ready false, no error)', () => {
  /** A stand-in nobody calls flush() for: it changes its own ready and error. */
  const standIn = () => {
    const e = { ready: false, error: '', props: async (m: string[]) => m.map(props), substructure: async () => ({ results: [] }) };
    const chem = new SheetChem(e as unknown as ChemEngine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'C1NO1'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    return { e, chem, wb };
  };
  const within = (p: Promise<void>, ms: number) => Promise.race([p.then(() => 'settled'), new Promise<string>((r) => setTimeout(() => r('waiting'), ms))]);

  it('waits while it loads, and returns with the answers once it comes up', async () => {
    const { e, chem, wb } = standIn();
    const done = chem.settled();
    // (still loading: the questions have no answers yet, which is what settled() waits for)
    expect(await within(done, 300)).toBe('waiting');
    e.ready = true;
    expect(await within(done, 2000)).toBe('settled');
    // (the stand-in's own made-up weight, not a chemistry value)
    expect(wb.sheet.value(0, 1)).toBe(45.041);
  });

  it('returns with errors once it fails for good', async () => {
    const { e, chem, wb } = standIn();
    const done = chem.settled();
    e.error = failed;
    e.props = () => Promise.reject(new Error(failed));
    expect(await within(done, 2000)).toBe('settled');
    expect(wb.sheet.value(0, 1)).toBeInstanceOf(CellError);
  });
});

describe('settled() and an engine that stops, restarts or is let go', () => {
  const within = (p: Promise<void>, ms: number) => Promise.race([p.then(() => 'settled'), new Promise<string>((r) => setTimeout(() => r('waiting'), ms))]);

  it('looks at the engine again when it is restarted after the questions went, and new ones are held', async () => {
    // (the engine is loading; once it is up, settled()'s look sends the questions; the first answers
    // bring a question of their own, C1's, and the engine restarts as they come: C1's question is
    // held until it is up again)
    const e = {
      ready: false, error: '', calls: 0,
      props: async (m: string[]) => {
        e.calls++;
        if (e.calls === 1) { e.ready = false; setTimeout(() => { e.ready = true; }, 300); }
        return m.map(props);
      },
      substructure: async () => ({ results: [] }),
    };
    const chem = new SheetChem(e as unknown as ChemEngine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'C1NO1'); wb.sheet.setInput(0, 1, '=MW(A1)'); wb.sheet.setInput(0, 2, '=MW(IF(ISNUMBER(B1),"CCO","C"))'); });
    const done = chem.settled();
    setTimeout(() => { e.ready = true; }, 150);
    expect(await within(done, 4000)).toBe('settled');
    expect(e.calls).toBeGreaterThanOrEqual(2);
    // (the stand-in's own made-up weight, not a chemistry value)
    expect(wb.sheet.value(0, 2)).toBe(45.041);
  });

  it('stops looking, and lets settled() go, on dispose', async () => {
    let looks = 0;
    const e = { get ready() { looks++; return false; }, error: '', props: async (m: string[]) => m.map(props), substructure: async () => ({ results: [] }) };
    const chem = new SheetChem(e as unknown as ChemEngine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'C1NO1'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    const done = chem.settled();
    expect(await within(done, 250)).toBe('waiting');
    chem.dispose();
    expect(await within(done, 100)).toBe('settled');
    const seen = looks;
    await new Promise((r) => setTimeout(r, 1200));
    expect(looks).toBe(seen);
  });

  it('looks less often the longer the engine loads', async () => {
    let looks = 0;
    const e = { get ready() { looks++; return false; }, error: '', props: async (m: string[]) => m.map(props), substructure: async () => ({ results: [] }) };
    const chem = new SheetChem(e as unknown as ChemEngine, () => ({ molblock: null }));
    const wb = new Workbook();
    wb.chem = chem;
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'C1NO1'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    void chem.settled();
    await new Promise((r) => setTimeout(r, 2500));
    // (every 100 ms would be 25 looks; 100, 200, 400, 800 ms, then each second, about 6)
    expect(looks).toBeLessThan(15);
    chem.dispose();
  });

  it('says why Hammett constants can\'t be had when the engine has failed', () => {
    const down = new SheetChem({ ready: false, error: failed, props: () => Promise.reject(new Error(failed)), substructure: async () => ({ results: [] }) } as never, () => ({ molblock: null }));
    expect((down.hammett('c1ccccc1', 'para') as CellError).detail).toBe(failed);
    const none = new SheetChem({ ready: true, props: async () => [], substructure: async () => ({ results: [] }) } as never, () => ({ molblock: null }));
    expect((none.hammett('c1ccccc1', 'para') as CellError).detail).toBe('Hammett constants need the chemistry engine');
  });
});

describe('the chemistry engine fails to load, in the dialog', () => {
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
    expect(r.flashes.some((f) => f.includes('Calculating the pattern'))).toBe(true);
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

// the engine failed for good: every question is answered with its error
const deadEngine = () => ({ ready: false, error: failed, props: () => Promise.reject(new Error(failed)), substructure: async () => ({ results: [] }) }) as never;
const emptyMol = { atoms: [], bonds: [], arrows: [], shapes: [], captions: [] } as never;

describe('a failed engine and the commands that wait for it', () => {
  it('saving as CSV refuses, with the engine\'s reason, rather than write empty fields and #VALUE! (a plain sheet still saves)', async () => {
    const chem = new SheetChem(deadEngine(), (() => ({ molblock: 'm' })) as never);
    const wb = new Workbook();
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('t', () => { wb.sheet.setCell(0, 0, { structure: makeStructure(emptyMol) }); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    const deps = { settled: () => chem.settled(), failure: () => chem.failure() } as never;
    await expect(writeSheetFile(wb, 'a.csv', deps)).rejects.toThrow(/restart Chemweave/);
    await expect(writeSheetFile(wb, 'a.sdf', deps)).rejects.toThrow(/restart Chemweave/);
    const plain = new Workbook();
    plain.edit('t', () => plain.sheet.setInput(0, 0, 'Example'));
    await expect(writeSheetFile(plain, 'a.csv', deps)).resolves.toContain('Example');
  });

  it('sorting a column of structures changes nothing and says why', async () => {
    const r = rig(['Sheet1']);
    priv(r.mode).chem = new SheetChem(deadEngine(), (() => ({ molblock: 'm' })) as never);
    const s = r.wb.sheets[0];
    r.wb.edit('t', () => { s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'b'); s.setInput(2, 0, 'a'); s.setCell(1, 1, { structure: makeStructure(emptyMol) }); s.setCell(2, 1, { structure: makeStructure(emptyMol) }); s.setInput(0, 1, 'Structure'); });
    r.mode.view.select({ r1: 1, c1: 1, r2: 1, c2: 1 }, { r: 1, c: 1 });
    await priv(r.mode).sort(false);
    expect(r.flashes.some((f) => f.includes('restart Chemweave') && f.includes('not sorted'))).toBe(true);
    expect(s.cell(1, 0)?.input).toBe('b');
  });

  it('Copy SMILES gives the failure, not a partial copy', async () => {
    const r = rig(['Sheet1']);
    priv(r.mode).chem = new SheetChem(deadEngine(), (() => ({ molblock: 'm' })) as never);
    r.wb.edit('t', () => r.wb.sheets[0].setCell(0, 0, { structure: makeStructure(emptyMol) }));
    r.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    expect(await r.mode.copySmiles()).toBeNull();
    expect(r.flashes.some((f) => f.includes('restart Chemweave'))).toBe(true);
  });

  it('answers asked again when the engine comes up after a load error', async () => {
    let up = false;
    const engine = { get ready() { return up; }, get error() { return up ? '' : failed; }, props: async (m: string[]) => (up ? m.map(props) : Promise.reject(new Error(failed))), substructure: async () => ({ results: [] }) };
    const chem = new SheetChem(engine as never, (() => ({ molblock: 'm' })) as never);
    const wb = new Workbook();
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('t', () => { wb.sheet.setInput(0, 0, 'CCBr'); wb.sheet.setInput(0, 1, '=MW(A1)'); });
    await chem.settled();
    expect(wb.sheet.value(0, 1)).toBeInstanceOf(CellError);
    up = true;
    chem.flush();
    await chem.settled();
    expect(wb.sheet.value(0, 1)).toBe(45.041);
  });
});

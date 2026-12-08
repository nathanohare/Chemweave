// @vitest-environment jsdom
//
// Insert ▸ Isotope Pattern with SMILES typed in its Compound box (#373, from the outside reviews):
// the table goes on the sheet it was asked for even when another sheet is showing by the time the
// chemistry engine answers; its Compound cell holds the SMILES as plain text, not ring digits lowered as counts;
// CXSMILES (with a space before its |…| part) reaches the engine; and a formula with real
// subscripts, as the message for text it can't read writes one, is read as that formula.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';
import { SheetChem } from '../src/sheet/sheet-chem';
import type { MolProps } from '../src/sheet/properties';

const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.answer }));

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); asked.answer = null; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// oxaziridine, C1NO1: CH3NO, monoisotopic mass 45.021464 Da (PubChem CID 15817734)
const oxaziridine: MolProps = {
  formula: 'CH3NO', mw: 45.041, exact: 45.021464, charge: 0, smiles: 'C1NO1',
  inchikey: '', clogp: 0, tpsa: 0, hbd: 1, hba: 2, rotb: 0,
};

/** Sheet mode with a chemistry engine that reads any SMILES as oxaziridine, calling `during` as it works. */
function setUp(during: (smiles: string[]) => void = () => {}) {
  const r = rig(['Sheet1', 'Sheet2']);
  const seen: string[] = [];
  priv(r.mode).chem = new SheetChem({
    ready: true,
    props: async (m: string[]) => { seen.push(...m); during(m); return m.map((s) => (s === 'unreadable' ? { error: 'no' } : { ...oxaziridine })); },
    substructure: async () => ({ results: [] }),
  } as never, (() => ({ molblock: 'm' })) as never);
  return { ...r, seen };
}

async function insert(mode: unknown, source: string): Promise<void> {
  asked.answer = { source, ion: '[M+H]+', min: '0.5', found: 'false', chart: 'none' };
  const done = priv(mode).isotopePattern();
  for (let k = 0; k < 20; k++) { await tick(); settleFrames(); }
  await done;
}

describe('Insert ▸ Isotope Pattern with typed SMILES', () => {
  it('puts the table on the sheet it was asked on, not over cells of the sheet showing when the engine answers', async () => {
    let mode: unknown = null;
    const r = setUp(() => priv(mode).view.goSheet(1));
    mode = r.mode;
    const [one, two] = r.wb.sheets;
    r.wb.edit('t', () => two.setInput(0, 2, 'keep me'));
    r.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    await insert(r.mode, 'C1NO1');
    expect(r.mode.view.sheet).toBe(two);
    expect(two.cell(0, 2)?.input).toBe('keep me');
    expect(one.cell(0, 2)?.input).toBe('Compound');
    expect(one.cell(0, 3)?.input).toBe('C1NO1');
  });

  it('writes the SMILES as plain text in the Compound cell, so the ring digits of C1NO1 are not shown as counts', async () => {
    const r = setUp();
    await insert(r.mode, 'C1NO1');
    const s = r.wb.sheets[0];
    expect(s.cell(0, 3)?.input).toBe('C1NO1');
    expect(s.cell(0, 3)?.style?.chem).toBeFalsy();
    expect(s.cell(4, 3)?.input).toBe('=ISOMZ($D$1,$D$2,0)');
  });

  it('sends CXSMILES, with its space, to the chemistry engine', async () => {
    const r = setUp();
    await insert(r.mode, 'C[C@H](O)CC |&1:1|');
    expect(r.seen).toContain('C[C@H](O)CC |&1:1|');
  });

  it('reads a formula written with real subscripts, as its message writes one', async () => {
    const r = setUp();
    await insert(r.mode, 'unreadable');
    expect(r.flashes.find((f) => f.includes('is not a cell'))).toContain('C₁₀H₁₂N₂O');
    r.flashes.length = 0;
    await insert(r.mode, 'C₂H₆O');
    expect(r.flashes.some((f) => f.includes('is not a cell'))).toBe(false);
    expect(r.wb.sheets[0].cell(0, 3)?.input).toBe('C2H6O');
  });
});

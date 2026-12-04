// @vitest-environment jsdom
//
// Findings of the reviews of the outside-review fixes to labels and isotope patterns (#924):
// a nickname someone defined under a name that looks generic (Ar', PG) still stands for its group;
// Delete takes only the radical or charge signs of the atom deleted, not a neighbour's; a structure
// pasted on a sheet, and an isotope pattern's chart, go where they were asked for even when another
// sheet is showing by the time they are ready.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';
import { SheetChem } from '../src/sheet/sheet-chem';
import type { MolProps } from '../src/sheet/properties';
import { Doc, type Contents } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { addNicknames, anyGroupNames, isGenericLabel } from '../src/chem/labels';
import { labelSmiles } from '../src/chem/expand';

const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async () => asked.answer }));

vi.setConfig({ testTimeout: 60000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const priv = (m: unknown): any => m;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('a nickname under a name that looks generic', () => {
  it('stands for its group: Expand Label draws it, and it is no R group', () => {
    // 4-chlorophenyl under Ar', and a methyl carbamate under PG (protecting group)
    addNicknames({ "Ar'": 'c1ccc(Cl)cc1', PG: 'C(=O)OC' });
    expect(isGenericLabel("Ar'")).toBe(false);
    expect(labelSmiles({ label: "Ar'" } as never, 1)).toBe('c1ccc(Cl)cc1');
    expect(labelSmiles({ label: 'PG' } as never, 1)).toBe('C(=O)OC');
    // (Ar itself and a Het1 nobody defined are still any group)
    expect(labelSmiles({ label: 'Ar' } as never, 1)).toBeNull();
    expect(isGenericLabel('Het1')).toBe(true);
  });

  it('a nickname under a name of the generic set (R1, PG) stands for its group too, as the label tokenizer reads it', () => {
    // a methyl ester under R1 and a methyl carbamate under PG
    addNicknames({ R1: 'C(=O)OC', PG: 'C(=O)OC' });
    for (const l of ['R1', 'PG']) {
      expect(isGenericLabel(l), l).toBe(false);
      expect(anyGroupNames({ label: l }), l).toEqual([]);
      expect(labelSmiles({ label: l } as never, 1), l).toBe('C(=O)OC');
    }
    // (R2, given no nickname, is still any group)
    expect(isGenericLabel('R2')).toBe(true);
  });
});

describe('Delete beside a neighbour\'s radical cation', () => {
  it('deletes the plain atom and leaves the neighbour\'s sign, charge and radical', () => {
    window.requestAnimationFrame = () => 0;
    // a radical cation's sign centred on its own carbon, a neighbour drawn closer than most of a bond length
    const doc = new Doc();
    let c = 0, n = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(0, 0, 6, { radical: 'doublet', charge: 1, hideCharge: true });
      const b = doc.addAtom(0.7 * doc.style.bondLength, 0);
      doc.addBond(a.id, b.id);
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: -1.5, y1: 0, x2: 1.5, y2: 0 });
      c = a.id; n = b.id;
    });
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    ed.atomKey(n, 'clear');
    expect(doc.atoms.has(n)).toBe(false);
    expect(doc.shapes.size).toBe(1);
    const a = doc.atoms.get(c)!;
    expect([a.charge, a.radical, a.hideCharge]).toEqual([1, 'doublet', true]);
  });
});

describe('sheet commands that wait, then another sheet is showing', () => {
  beforeEach(() => { stubBrowser(); asked.answer = null; });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const drawing = { atoms: [{ id: 1, x: 0, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [], captions: [], arrows: [], shapes: [] } as unknown as Contents;

  it('a structure pasted goes in the cell it was pasted on', async () => {
    let mode: unknown = null;
    const r = rig(['Sheet1', 'Sheet2'], { readCells: async () => { priv(mode).view.goSheet(1); return { drawing }; } });
    mode = r.mode;
    const [one, two] = r.wb.sheets;
    r.mode.view.select({ r1: 1, c1: 1, r2: 1, c2: 1 }, { r: 1, c: 1 });
    await r.mode.paste(null);
    expect(one.cell(1, 1)?.structure).toBeTruthy();
    expect(two.cell(1, 1)?.structure).toBeFalsy();
  });

  it('an isotope pattern\'s chart is put clear of the charts on its own sheet', async () => {
    // oxaziridine, C1NO1: CH3NO, monoisotopic mass 45.021464 Da (PubChem CID 15817734)
    const oxaziridine: MolProps = { formula: 'CH3NO', mw: 45.041, exact: 45.021464, charge: 0, smiles: 'C1NO1', inchikey: '', clogp: 0, tpsa: 0, hbd: 1, hba: 2, rotb: 0 };
    let turn = false;
    const r = rig(['Sheet1', 'Sheet2']);
    priv(r.mode).chem = new SheetChem({
      ready: true,
      props: async (m: string[]) => { if (turn) priv(r.mode).view.goSheet(1); return m.map(() => ({ ...oxaziridine })); },
      substructure: async () => ({ results: [] }),
    } as never, (() => ({ molblock: 'm' })) as never);
    const one = r.wb.sheets[0];
    const insert = async () => {
      asked.answer = { source: 'C1NO1', ion: '[M+H]+', min: '0.5', found: 'false', chart: 'calc' };
      const done = priv(r.mode).isotopePattern();
      for (let k = 0; k < 20; k++) { await tick(); settleFrames(); }
      await done;
    };
    r.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    await insert();
    const first = one.charts[0];
    expect(first).toBeTruthy();
    // the same table again, its chart where the first one is, with Sheet2 showing by the time it is ready
    r.wb.undo();
    r.wb.edit('Chart', () => one.setCharts([{ ...first, id: 'there' }]));
    priv(r.mode).chem.clear();
    turn = true;
    await insert();
    const added = one.charts.find((ch) => ch.id !== 'there')!;
    expect(added).toBeTruthy();
    expect(added.at).not.toEqual(first.at);
  });
});

// @vitest-environment jsdom
//
// The text beside a drawing says the drawing: the SMILES that goes with an ordinary Copy, and a name attached to a structure that
// has none any more.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import type { Selection } from '../src/editor/editor';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { smilesMolfile } from '../src/chem/molfile';
import { copyDrawing, setSmilesMaker } from '../src/io/clipboard';
import { withoutLeftOut } from '../src/io/extract-drawing';
import { Doc, type Attachment, type BondDisplay, type Caption } from '../src/model';
import { descriptorRuns, tiedDescriptorRuns } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// (jsdom has no canvas)
vi.mock('../src/render/picture', async (orig) => ({
  ...(await orig<typeof import('../src/render/picture')>()),
  pictureCanvas: () => ({ canvas: { width: 1, height: 1, getContext: () => null }, dpi: 150 }),
  canvasPng: async () => new Blob(['png'], { type: 'image/png' }),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
const engine = async (molblock: string): Promise<string | null> => { const m = RDKit.get_mol(molblock); if (!m) return null; try { return m.get_smiles(); } finally { m.delete(); } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

describe('the SMILES of an ordinary Copy', () => {
  let items: Record<string, Blob | Promise<Blob>>[] = [];
  beforeEach(() => {
    items = [];
    setSmilesMaker(engine);
    vi.stubGlobal('ClipboardItem', class { constructor(readonly data: Record<string, Blob | Promise<Blob>>) { items.push(data); } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (list: { data: Record<string, Promise<Blob>> }[]) => { for (const x of list) await Promise.all(Object.values(x.data)); }, writeText: async () => {} } });
  });
  afterEach(() => { setSmilesMaker(null); vi.unstubAllGlobals(); });

  /** What Copy puts on the clipboard as text, and what Copy As SMILES copies, of the same selection. */
  const both = async (doc: Doc, sel: Selection): Promise<(string | null)[]> => {
    await copyDrawing(doc, sel);
    const from = withoutLeftOut(doc, sel);
    return [await (await items.at(-1)!['text/plain']).text(), await engine(smilesMolfile(from, sel.atoms).molblock)];
  };
  const picked = (atoms: Iterable<number>, more: Partial<Selection> = {}): Selection => ({ atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...more });

  /** A phosphorus or sulfur with three groups, the first on a wedge or hash, and an arrow to a metal, each at an angle in degrees. */
  function ligand(z: number, at: number[], mark: BondDisplay, x = 0): { doc: Doc; own: number[]; arrow: number; metal: number } {
    const doc = new Doc();
    return doc.edit('Draw', () => {
      const put = (el: number, deg: number, r = 20) => doc.addAtom(x + r * Math.cos(deg * Math.PI / 180), -r * Math.sin(deg * Math.PI / 180), el).id;
      const p = doc.addAtom(x, 0, z).id, a = put(6, at[0]), b = put(6, at[1]), b2 = put(6, at[1] + 20, 34), c = put(z === 16 ? 8 : 6, at[2]), metal = put(46, at[3]);
      doc.addBond(p, a, 1, mark); doc.addBond(p, b); doc.addBond(b, b2); doc.addBond(p, c, z === 16 ? 2 : 1);
      const own = [p, a, b, b2, c];
      if (z === 15) { const c2 = put(9, at[2] + 20, 34); doc.addBond(c, c2); own.push(c2); }
      return { doc, own, arrow: doc.addBond(p, metal, 1, 'dative')!.id, metal };
    });
  }

  it('is the one Copy As SMILES gives for a ligand selected without its metal', async () => {
    // (no source needed: two commands on one selection, which must say one compound)
    const said = new Set<string | null>();
    for (const z of [15, 16]) for (const at of [[90, 210, 330, 270], [90, 180, 0, 270], [0, 90, 270, 180]]) for (const mark of ['wedge', 'hashWedge'] as const) {
      const { doc, own } = ligand(z, at, mark), [copy, as] = await both(doc, picked(own));
      expect(copy, `${z} ${at} ${mark}`).toBe(as);
      expect(copy).toMatch(/[PS]@/);
      expect(copy).not.toMatch(/Pd/);
      said.add(copy);
    }
    // (both hands of each)
    expect(said.size).toBe(4);
  });

  it('is so in a reaction scheme too, and with the arrow left out of the selection', async () => {
    const { doc, own, arrow, metal } = ligand(15, [90, 210, 330, 270], 'wedge');
    expect(new Set(await both(doc, picked([...own, metal], { leftOut: new Set([arrow]) })))).toHaveProperty('size', 1);
    const [alone] = await both(doc, picked(own));
    let step = 0, next = 0;
    doc.edit('Step', () => {
      next = doc.addAtom(200, 0, 8).id;
      step = doc.addArrow({ tail: { x: 70, y: 0 }, head: { x: 150, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never).id;
    });
    await copyDrawing(doc, picked([...own, next], { arrows: new Set([step]) }));
    expect(await (await items.at(-1)!['text/plain']).text()).toBe(`${alone}>>O`);
  });
});

describe('a name attached to a structure', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  // (hexane is C6H14: PubChem CID 8058)
  const hexane = { formula: 'C6H14', charge: 0 } as FragmentResult, polymer = { formula: 'CH3(CH2)nCH3', charge: 0, polymer: true } as unknown as FragmentResult;
  const text = (c: Caption | undefined) => c!.runs.map((x) => x.text).join('');

  /** The app's refreshDescriptors on a box that shows a name, of a structure that is now `r` and is named `name`; `failed`: the namer failed. */
  async function refreshed(r: FragmentResult, name: string | null, o: { failed?: boolean; show?: string[] } = {}): Promise<{ box: Caption; asked: number; again: () => Promise<void>; set: (n: string | null) => void }> {
    const doc = new Doc();
    const id = doc.edit('Attach', () => {
      const atom = doc.addAtom(0, 0).id;
      return doc.addCaption({ x: 0, y: 20, runs: [{ text: 'pentane' }], justify: 'center', attach: { atoms: [atom], role: 'descriptors', side: 'below', shift: 0, gap: 4, show: o.show ?? ['name'], sig: 'before' } as Attachment }).id;
    });
    let asked = 0, now = name;
    const at = main.indexOf('let descriptorBusy = false');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', main.indexOf('async function refreshDescriptors')) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const known: Record<string, unknown> = {
      doc, editor: { measure: () => () => 5, changed: () => {} }, repeatGroups: () => [], attachedAtoms: () => new Set(doc.atoms.keys()),
      descriptorSigNow: (_d: Doc, a: Attachment) => ({ sig: 'after', current: a.sig === 'after' }), weighed: async () => { asked++; return { r, refused: false, ex: {} }; },
      descriptorName: async () => now, addLookups: async () => {}, weighInputs: () => ({ atoms: [], ions: [] }), placeSpecies: () => [], chem: {}, nameKey: () => 'key', autoNameFailed: new Set(o.failed ? ['key'] : []),
      descriptorRuns, tiedDescriptorRuns, newDescriptors: () => ['formula'], adductSel: { value: '' }, analysisPrefs: () => DEFAULT_ANALYSIS, benchOf: () => undefined,
    };
    const again = new Function('known', `with (known) { ${js}; return refreshDescriptors; }`)(known) as () => Promise<void>;
    await again();
    return { get box() { return doc.captions.get(id)!; }, get asked() { return asked; }, again, set: (n) => { now = n; } };
  }

  it('goes when the structure has none any more, such as a polymer, and its formula stands there', async () => {
    const got = await refreshed(polymer, null);
    expect(text(got.box)).toBe('CH3(CH2)nCH3');
    expect(got.box.attach).toMatchObject({ sig: 'after', formulaFallback: true, show: ['name'] });
    await got.again();
    expect(got.asked).toBe(1);
    // (a box set to show nothing keeps its text)
    expect(text((await refreshed(polymer, null, { show: [] })).box)).toBe('pentane');
    expect(text((await refreshed(hexane, 'hexane')).box)).toBe('hexane');
  });

  it('is asked for again in a drawing opened later when the namer had failed, not over and over now', async () => {
    const got = await refreshed(hexane, null, { failed: true });
    expect(text(got.box)).toBe('C6H14');
    expect(got.box.attach!.sig).toBeUndefined();
    await got.again();
    expect(got.asked).toBe(1);
  });
});

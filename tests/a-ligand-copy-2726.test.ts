// @vitest-environment jsdom
//
// A ligand copied without its metal: the SMILES and the molfile that go with an ordinary Copy, and Copy As, are of the ligand as it
// is drawn on its metal.
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Selection } from '../src/editor/editor';
import { smilesMolfile } from '../src/chem/molfile';
import { molfileToSave } from '../src/io/chem-formats';
import { copyDrawing, mdlctOf, setSmilesMaker } from '../src/io/clipboard';
import { copiedDrawing, withoutLeftOut, withWhatIsHeld } from '../src/io/extract-drawing';
import { Doc, type BondDisplay } from '../src/model';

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
    let step = 0, next = 0;
    doc.edit('Step', () => {
      next = doc.addAtom(200, 0, 8).id;
      step = doc.addArrow({ tail: { x: 70, y: 0 }, head: { x: 150, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never).id;
    });
    await copyDrawing(doc, picked([...own, next], { arrows: new Set([step]) }));
    expect(await (await items.at(-1)!['text/plain']).text()).toBe(`${await engine(smilesMolfile(doc, own).molblock)}>>O`);
  });

  it('has the same hand in the molfile, copied with the drawing or on its own', async () => {
    // (no source needed: one selection, copied as SMILES and as a molfile)
    for (const z of [15, 16]) for (const at of [[90, 210, 330, 270], [90, 180, 0, 270], [0, 90, 270, 180]]) for (const mark of ['wedge', 'hashWedge'] as const) {
      const { doc, own, metal } = ligand(z, at, mark), sel = picked(own), part = copiedDrawing(doc, sel), want = await engine(smilesMolfile(doc, own).molblock);
      const block = mdlctOf(part, true, withWhatIsHeld(doc, sel, part))!, lines: string[] = [];
      for (let i = 0; i < block.length; i += block[i] + 1) lines.push(String.fromCharCode(...block.subarray(i + 1, i + 1 + block[i])));
      expect(await engine(lines.join('\n')), `${z} ${at} ${mark}`).toBe(want);
      expect(await engine(molfileToSave(doc, own, '').molblock), `${z} ${at} ${mark}`).toBe(want);
      // (with the metal, its bond is in the file and the wedge stays as drawn)
      expect(molfileToSave(doc, [...own, metal], '').molblock).toMatch(new RegExp(`V30 1 1 1 2 CFG=${mark === 'wedge' ? 1 : 3}\\n`));
    }
  });
});

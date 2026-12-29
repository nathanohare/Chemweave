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
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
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
      expect(molfileToSave(doc, [...own, metal], '').molblock).toContain(`V30 1 1 1 2 CFG=${mark === 'wedge' ? 1 : 3}\n`);
    }
  });

  /** Every way a selection is copied: as text by Copy, and by Copy As SMILES, the clipboard's molfile and Copy As Molfile Text. */
  const allWays = async (doc: Doc, own: number[]): Promise<(string | null)[]> => {
    const sel = picked(own), part = copiedDrawing(doc, sel), block = mdlctOf(part, true, withWhatIsHeld(doc, sel, part))!, lines: string[] = [];
    for (let i = 0; i < block.length; i += block[i] + 1) lines.push(String.fromCharCode(...block.subarray(i + 1, i + 1 + block[i])));
    return [...await both(doc, sel), await engine(lines.join('\n')), await engine(molfileToSave(doc, own, '').molblock)];
  };
  /** Atoms in a row 20 apart from x = -20, each `P` with a fluorine on a wedge above it and a metal below; brackets with a number at two places. */
  function row(els: string, joined: BondDisplay, brackets?: [number, number, string]): { doc: Doc; own: number[] } {
    const doc = new Doc(), own: number[] = [];
    doc.edit('Draw', () => {
      let last = 0;
      [...els].forEach((el, i) => {
        const x = i * 20 - 20, id = doc.addAtom(x, 0, el === 'P' ? 15 : el === 'O' ? 8 : 6).id;
        if (last) doc.addBond(last, id);
        own.push((last = id));
        if (el !== 'P') return;
        const f = doc.addAtom(x, -20, 9).id;
        own.push(f);
        doc.addBond(id, f, 1, 'wedge');
        doc.addBond(id, doc.addAtom(x, 20, 46).id, 1, joined);
      });
      if (brackets) for (const [x, repeat] of [[brackets[0]], [brackets[1], brackets[2]]] as [number, string?][]) doc.addShape({ kind: 'bracket', bracket: 'square', x1: x, y1: repeat ? -30 : 30, x2: x, y2: repeat ? 30 : -30, ...(repeat ? { repeat } : {}) } as never);
    });
    return { doc, own };
  }

  it('has the hand of one with a numbered repeat group drawn out in full, on a dative or a plain bond', async () => {
    // (no source needed: one compound drawn with brackets and without)
    for (const joined of ['dative', 'solid'] as const) {
      const full = row('CPCCCO', joined), short = row('CPCCO', joined, [30, 50, '2']);
      const want = await engine(smilesMolfile(full.doc, [...full.doc.atoms.keys()].filter((id) => full.own.includes(id))).molblock);
      expect(want).toMatch(/P@/);
      expect(await allWays(full.doc, full.own), joined).toEqual([want, want, want, want]);
      expect(await allWays(short.doc, short.own), joined).toEqual([want, want, want, want]);
    }
  });

  it('is that of the drawing: the same hand as with the metal there, where that is a ligand of its own', async () => {
    // F > CH2OH > CH3 > the lone pair, which has the lowest rank (IUPAC Recommendations 2013, P-92.2.1 and P-93.3). With the lone pair where
    // the metal is drawn, below, and F toward the reader, F, right (CH2OH) and left (CH3) go round counterclockwise from the side away from it: S
    const { doc, own } = row('CPCO', 'solid');
    const m = RDKit.get_mol(smilesMolfile(doc, own).molblock);
    try { expect(JSON.parse(m.get_stereo_tags()).CIP_atoms).toEqual([[1, '(S)']]); } finally { m.delete(); }
  });

  it('is not changed by a metal where nothing of a phosphorus or a sulfur is read by it', async () => {
    // (no source needed: a carbon's hand is that of the ligand drawn alone)
    for (const z of [7, 8]) {
      const doc = new Doc(), own: number[] = [];
      doc.edit('Draw', () => {
        const [x, me, ch, m2, et, et2] = [[0, 0, z], [-17, 10, 6], [17, 10, 6], [17, 30, 6], [34, 0, 6], [51, 10, 6]].map(([px, py, el]) => { const { id } = doc.addAtom(px, py, el); own.push(id); return id; });
        doc.addBond(x, me); doc.addBond(x, ch, 1, 'bold'); doc.addBond(ch, m2); doc.addBond(ch, et); doc.addBond(et, et2);
        doc.addBond(x, doc.addAtom(0, -20, 46).id, 1, 'dative');
      });
      const sel = picked(own), part = copiedDrawing(doc, sel);
      const [copy] = await both(doc, sel);
      expect(copy).toMatch(/C@/);
      expect(copy).toBe(await engine(smilesMolfile(part, part.atoms.keys()).molblock));
    }
  });

  it('is there for a ligand in numbered brackets, taken without them', async () => {
    const doc = new Doc(), own: number[] = [];
    doc.edit('Draw', () => {
      const p = doc.addAtom(0, 0, 15).id;
      own.push(p);
      for (const [x, y] of [[-15, 10], [-15, -10], [-20, 0]]) { const { id } = doc.addAtom(x, y, 6); doc.addBond(p, id); own.push(id); }
      doc.addBond(p, doc.addAtom(30, 0, 46).id, 1, 'dative');
      for (const [x, repeat] of [[-30], [15, '2']] as [number, string?][]) doc.addShape({ kind: 'bracket', bracket: 'square', x1: x, y1: repeat ? -20 : 20, x2: x, y2: repeat ? 20 : -20, ...(repeat ? { repeat } : {}) } as never);
    });
    await copyDrawing(doc, picked(own));
    // (no source needed: the P and three CH3 that are drawn)
    expect(await (await items.at(-1)!['text/plain']).text()).toBe('CP(C)C');
  });

  /** `label` between CH2Cl, on a wedge down to the left, and CH2F, down to the right, with a metal at an angle in degrees. */
  function labeled(label: string, z: number, deg: number, joined: BondDisplay): { doc: Doc; own: number[] } {
    const doc = new Doc(), own: number[] = [];
    doc.edit('Draw', () => {
      const [p, a, cl, b, f] = [[0, 0, z], [-17, 10, 6], [-34, 0, 17], [17, 10, 6], [34, 0, 9]].map(([x, y, el], i) => { const { id } = doc.addAtom(x, y, el, i ? {} : { label }); own.push(id); return id; });
      doc.addBond(p, a, 1, 'wedge'); doc.addBond(a, cl); doc.addBond(p, b); doc.addBond(b, f);
      doc.addBond(p, doc.addAtom(20 * Math.cos(deg * Math.PI / 180), -20 * Math.sin(deg * Math.PI / 180), 46).id, 1, joined);
    });
    return { doc, own };
  }
  const hand = (molblock: string): string => { const m = RDKit.get_mol(molblock); try { return JSON.parse(m.get_stereo_tags()).CIP_atoms.map(([, l]: [number, string]) => l).join(); } finally { m.delete(); } };

  it('is so for a PMe or S(O) written as one label, wherever the metal stands, and after the drawing is saved and opened', async () => {
    // CH2Cl > CH2F > CH3 > the lone pair (IUPAC Recommendations 2013, P-92.2.1 and P-93.3), and the CH3 behind. Seen from the side away from a metal
    // straight up, CH2Cl, CH2F and CH3 go round clockwise: R; from the side away from one straight down, counterclockwise: S
    expect(hand(smilesMolfile(labeled('PMe', 15, 90, 'dative').doc, labeled('PMe', 15, 90, 'dative').own).molblock)).toBe('(R)');
    expect(hand(smilesMolfile(labeled('PMe', 15, 270, 'dative').doc, labeled('PMe', 15, 270, 'dative').own).molblock)).toBe('(S)');
    for (const [label, z] of [['PMe', 15], ['S(O)', 16]] as const) for (const joined of ['dative', 'solid'] as const) {
      const said = new Map<string | null, number[]>();
      for (const deg of [0, 60, 90, 120, 180, 240, 270, 300]) {
        const { doc, own } = labeled(label, z, deg, joined), ways = await allWays(doc, own);
        const opened = readCdxml(writeCdxml(doc)).doc, metal = [...opened.atoms.values()].find((a) => a.z === 46)!.id, left = [...opened.atoms.keys()].filter((id) => id !== metal);
        ways.push(...await allWays(opened, left));
        // (as a part of the complex too, which a dative bond leaves in two)
        if (joined === 'dative') for (const d of [doc, opened]) ways.push((await engine(smilesMolfile(d, d.atoms.keys()).molblock))!.replace('.[Pd]', ''));
        expect(new Set(ways), `${label} ${joined} ${deg}`).toHaveProperty('size', 1);
        said.set(ways[0], [...said.get(ways[0]) ?? [], deg]);
      }
      expect([...said.values()], `${label} ${joined}`).toEqual([[0, 60, 90, 120], [180, 240, 270, 300]]);
    }
  });

  it('is not changed at the carbon of OCH(Me) in a chain by a metal on its oxygen, whichever bond was drawn first', async () => {
    // (no source needed: the same drawing without the metal)
    const chain = (deg: number | null, late: boolean, mark: BondDisplay): Doc => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const [o, a, b, f] = [[0, 0, 8], [-17, 10, 6], [17, 10, 6], [34, 0, 9]].map(([x, y, el], i) => doc.addAtom(x, y, el, i ? {} : { label: 'OCH(Me)' }).id);
        const toMetal = (): void => { if (deg !== null) doc.addBond(o, doc.addAtom(20 * Math.cos(deg * Math.PI / 180), -20 * Math.sin(deg * Math.PI / 180), 46).id, 1, 'dative'); };
        if (!late) toMetal();
        doc.addBond(o, a);
        doc.addBond(o, b, 1, mark); doc.addBond(b, f);
        if (late) toMetal();
      });
      return doc;
    };
    for (const mark of ['wedge', 'hashWedge'] as const) {
      const alone = chain(null, false, mark), want = await engine(smilesMolfile(alone, alone.atoms.keys()).molblock);
      expect(want).toMatch(/C@/);
      for (const late of [false, true]) for (const deg of [90, 120, 150, 200, 240, 270]) {
        const doc = chain(deg, late, mark);
        expect(await engine(smilesMolfile(doc, doc.atoms.keys()).molblock), `${mark} ${late} ${deg}`).toBe(`${want}.[Pd]`);
      }
    }
  });
});

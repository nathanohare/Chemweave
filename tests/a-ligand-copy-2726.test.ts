// @vitest-environment jsdom
//
// A ligand copied without its metal: the SMILES and the molfile that go with an ordinary Copy, and Copy As, are of the ligand as it
// is drawn on its metal.
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor, type Selection } from '../src/editor/editor';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { smilesMolfile } from '../src/chem/molfile';
import { polymerForm } from '../src/chem/polymer-smiles';
import { molfileToSave } from '../src/io/chem-formats';
import { copyDrawing, mdlctOf, setSmilesMaker } from '../src/io/clipboard';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { copiedDrawing, readAsIn, withoutLeftOut } from '../src/io/extract-drawing';
import { Doc, type BondDisplay } from '../src/model';
import { Renderer } from '../src/render/renderer';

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
  /** The molfile Copy puts on the clipboard for a part of a drawing. */
  const clip = (doc: Doc, part: Doc): Uint8Array => { const from = readAsIn(doc, part); return mdlctOf(from.doc, true, from.held, from.flags)!; };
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
      const block = clip(doc, part), lines: string[] = [];
      for (let i = 0; i < block.length; i += block[i] + 1) lines.push(String.fromCharCode(...block.subarray(i + 1, i + 1 + block[i])));
      expect(await engine(lines.join('\n')), `${z} ${at} ${mark}`).toBe(want);
      expect(await engine(molfileToSave(doc, own, '').molblock), `${z} ${at} ${mark}`).toBe(want);
      // (with the metal, its bond is in the file and the wedge stays as drawn)
      expect(molfileToSave(doc, [...own, metal], '').molblock).toContain(`V30 1 1 1 2 CFG=${mark === 'wedge' ? 1 : 3}\n`);
    }
  });

  /** Every way a selection is copied, its brackets with it: as text by Copy, and by Copy As SMILES, the clipboard's molfile and Copy As Molfile Text. */
  const allWays = async (doc: Doc, own: number[]): Promise<(string | null)[]> => {
    const sel = picked(own, { shapes: new Set(doc.shapes.keys()) }), part = copiedDrawing(doc, sel), block = clip(doc, part), lines: string[] = [];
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

  /** Atoms by place and element, bonds between them, an arrow or a plain bond to a metal from the first P, and brackets with a number. */
  function drawn(atoms: [number, number, string][], bonds: [number, number, BondDisplay?][], metal: [number, number], joined: BondDisplay, brackets: [number, number, string]): { doc: Doc; own: number[] } {
    const doc = new Doc(), own: number[] = [], Z: Record<string, number> = { P: 15, F: 9, O: 8, C: 6, N: 7 };
    doc.edit('Draw', () => {
      for (const [x, y, el] of atoms) own.push(doc.addAtom(x, y, Z[el] ?? 15, Z[el] ? {} : { label: el }).id);
      for (const [a, b, mark] of bonds) doc.addBond(own[a], own[b], 1, mark ?? 'solid');
      doc.addBond(own[atoms.findIndex(([, , el]) => el[0] === 'P' || /^[NO]/.test(el))], doc.addAtom(...metal, 46).id, 1, joined);
      const [x1, x2, repeat] = brackets;
      doc.addShape({ kind: 'bracket', bracket: 'square', x1, y1: 45, x2: x1, y2: -45 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: x2, y1: -45, x2, y2: 45, repeat } as never);
    });
    return { doc, own };
  }

  it('is drawn out in full with the phosphorus or its metal inside the numbered brackets', async () => {
    for (const joined of ['dative', 'solid'] as const) {
      // CH3–[CH2–CH(PMe2)]3 on a chain, the metal above the brackets (no source needed: the three units written out by hand)
      const chain: [number, number, string][] = [[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [20, 20, 'PMe2']];
      const inside = drawn(chain, [[0, 1], [1, 2], [2, 3], [2, 4]], [20, 60], joined, [-10, 30, '3']);
      const want = RDKit.get_mol('CCC(P(C)C)CC(P(C)C)CC(P(C)C)C').get_smiles();
      expect(await allWays(inside.doc, inside.own), joined).toEqual([want, want, want, want]);
      // PMe2–CH2–[CH2]3–CH3, the metal standing between the brackets (no source needed: the same)
      const between = drawn([[0, 0, 'P'], [-17, 10, 'C'], [-17, -10, 'C'], [20, 0, 'C'], [40, 0, 'C'], [60, 0, 'C']], [[0, 1], [0, 2], [0, 3], [3, 4], [4, 5]], [40, 25], joined, [30, 50, '3']);
      const row3 = RDKit.get_mol('CP(C)CCCCC').get_smiles();
      expect(await allWays(between.doc, between.own), joined).toEqual([row3, row3, row3, row3]);
    }
  });

  it('is so in each unit of the numbered brackets, and beside them, where a reader would place the metal elsewhere', async () => {
    // (no source needed: one compound drawn with brackets and without; the metal is below the P, between its two bonds, so the hand is not that of the three bonds alone)
    const top: [number, number, string][] = [[-17, 10, 'C'], [0, 0, 'P'], [0, -20, 'F'], [17, 10, 'C'], [34, 0, 'C'], [51, 10, 'O']];
    const longer: [number, number, string][] = [...top.slice(0, 5), [51, 10, 'C'], [68, 0, 'O']];
    for (const joined of ['dative', 'solid'] as const) for (const mark of ['wedge', 'hashWedge'] as const) {
      const bonds: [number, number, BondDisplay?][] = [[0, 1], [1, 2, mark], [1, 3], [3, 4], [4, 5]];
      const one = drawn(top, bonds, [0, 20], joined, [25, 43, '2']), full = drawn(longer, [...bonds, [5, 6]], [0, 20], joined, [200, 300, '2']);
      const want = await engine(smilesMolfile(full.doc, full.own).molblock);
      expect(want).toMatch(/P@/);
      expect(await allWays(one.doc, one.own), `${joined} ${mark}`).toEqual([want, want, want, want]);
      // (the P in the brackets: both units are drawn alike, F > P > CH3 at each, but the CH3 is left of one P and the other P left of the next: one R, one S)
      const two = drawn(top.slice(0, 4), bonds.slice(0, 3), [0, 20], joined, [-8, 8, '2']), ways = await allWays(two.doc, two.own);
      expect(new Set(ways), `${joined} ${mark}`).toHaveProperty('size', 1);
      const m = RDKit.get_mol(ways[0]!);
      try { expect(JSON.parse(m.get_stereo_tags()).CIP_atoms.map(([, l]: [number, string]) => l).sort()).toEqual(['(R)', '(S)']); } finally { m.delete(); }
    }
  });

  it('is the same on a plain bond as on a dative one for a sulfoxide with its S=O drawn, and is not changed by an ionic or a hydrogen bond', async () => {
    // (no source needed: the same ligand, its metal in the same place)
    for (const at of [[90, 210, 330, 270], [0, 90, 270, 180], [210, 330, 90, 20]]) for (const mark of ['wedge', 'hashWedge'] as const) {
      const [arrow, plain] = (['dative', 'solid'] as const).map((display) => { const x = ligand(16, at, mark); x.doc.edit('Bond', () => x.doc.updateBond(x.arrow, { display })); return x; });
      expect((await allWays(plain.doc, plain.own))).toEqual(await allWays(arrow.doc, arrow.own));
      for (const display of ['ionic', 'hydrogen'] as const) {
        const x = ligand(15, at, mark), alone = ligand(15, at, mark);
        x.doc.edit('Bond', () => x.doc.updateBond(x.arrow, { display }));
        alone.doc.edit('Bond', () => alone.doc.removeBond(alone.arrow));
        expect(await engine(smilesMolfile(x.doc, x.own).molblock), `${display} ${at} ${mark}`).toBe(await engine(smilesMolfile(alone.doc, alone.own).molblock));
      }
    }
  });

  it('is that of the drawing without the metal where the label\'s oxygen is what is on it', async () => {
    // (no source needed: the same label with no metal; the bond meets the O, by its place in the label's text)
    for (const [label, at] of [['S(O)', 2], ['SO', 1], ['S(=O)', 3]] as const) for (const joined of ['dative', 'solid'] as const) for (const deg of [0, 60, 90, 120, 180, 240, 270, 300]) {
      const { doc, own } = labeled(label, 16, deg, joined), alone = labeled(label, 16, deg, joined), toMetal = (d: Doc) => [...d.bonds.values()].at(-1)!.id;
      doc.edit('Bond', () => doc.updateBond(toMetal(doc), { beginAttach: at }));
      alone.doc.edit('Bond', () => alone.doc.removeBond(toMetal(alone.doc)));
      const want = await engine(smilesMolfile(alone.doc, alone.own).molblock);
      expect(want).toMatch(/S@/);
      expect(await allWays(doc, own), `${label} ${joined} ${deg}`).toEqual([want, want, want, want]);
    }
  });

  /** The SMILES without what a dative or a plain metal bond could add to it: the marks of a stereocenter. */
  const flat = (smiles: string | null): string | null => smiles && RDKit.get_mol(smiles, JSON.stringify({ removeHs: true })).get_smiles(JSON.stringify({ doIsomericSmiles: false }));

  it('has the atoms of the ligand alone, whichever letter of its label the metal is on, and one hand every way it is copied', async () => {
    // (no source needed: the same label with no metal)
    for (const [label, z] of [['PMe', 15], ['P(O)Me', 15], ['CH2PMe', 6], ['S(O)', 16], ['SO2NH', 16], ['S(NH)', 16], ['HNS', 16], ['SCH2', 16], ['S(NMe)', 16]] as const) {
      const bare = (n: number) => { const x = labeled(label, z, 90, 'dative'), away = x.own.slice(n); x.doc.edit('Alone', () => { x.doc.removeAtom([...x.doc.atoms.keys()].at(-1)!); for (const id of away) x.doc.removeAtom(id); }); return engine(smilesMolfile(x.doc, x.own.slice(0, n)).molblock); };
      for (const n of [3, 5]) {
        const want = flat(await bare(n));
        for (const joined of ['dative', 'solid', 'ionic', 'hydrogen'] as const) for (const at of [undefined, ...[...label].keys()].slice(0, 5)) for (const rev of [false, true]) {
          const { doc, own } = labeled(label, z, 200, joined);
          doc.edit('Bond', () => {
            for (const id of own.slice(n)) doc.removeAtom(id);
            const old = [...doc.bonds.values()].at(-1)!, [a, b] = rev ? [old.a2, old.a1] : [old.a1, old.a2];
            doc.removeBond(old.id);
            doc.addBond(a, b, 1, joined, at ? { [rev ? 'endAttach' : 'beginAttach']: at } : {});
          });
          const ways = await allWays(doc, own.slice(0, n)), what = `${label} ${n} ${joined} ${at} ${rev}`;
          expect(new Set(ways), `${what}: ${ways}`).toHaveProperty('size', 1);
          // (a plain bond to one end of a chain, M–CH2PMe–CH2Cl, M–SO2NH–CH2Cl: a hydrogen has the metal's place, not the label's other end)
          const inPlace = async () => { const metal = [...doc.atoms.keys()].at(-1)!; doc.edit('Hydrogen', () => doc.updateAtom(metal, { z: 1 })); return flat(await engine(smilesMolfile(doc, doc.atoms.keys()).molblock)); };
          expect(flat(ways[0]), what).toBe(joined === 'solid' && n === 3 ? await inPlace() : want);
        }
      }
    }
  }, 30000);

  it('is the sulfonamide for SO2NH on a metal by its N, a CH2Cl on its S', async () => {
    const { doc, own } = labeled('SO2NH', 16, 0, 'solid');
    doc.edit('Bond', () => { for (const id of own.slice(3)) doc.removeAtom(id); doc.updateBond([...doc.bonds.keys()].at(-1)!, { beginAttach: 3 }); });
    // (no source needed: the label, read from its S)
    const want = RDKit.get_mol('NS(=O)(=O)CCl').get_smiles();
    expect(await allWays(doc, own.slice(0, 3))).toEqual([want, want, want, want]);
  });

  it('is that of each of two ligands on one metal, and with a hydrogen or an ionic bond beside the metal, taken or not', async () => {
    const one = ligand(15, [90, 210, 330, 270], 'wedge'), want = await engine(smilesMolfile(one.doc, one.own).molblock);
    expect(want).toMatch(/P@/);
    for (const display of ['ionic', 'hydrogen'] as const) for (const taken of [false, true]) {
      const { doc, own } = ligand(15, [90, 210, 330, 270], 'wedge');
      let near = 0;
      doc.edit('Contact', () => { near = doc.addAtom(-20, -30, 8).id; doc.addBond(own[0], near, 1, display); });
      const every = await allWays(doc, taken ? [...own, near] : own), said = taken ? [`O.${want}`, `${want}.O`] : [want];
      // (a molfile has a hydrogen bond that is taken in it too)
      const ways = taken && display === 'hydrogen' ? every.slice(0, 2) : every;
      // (no source needed: the ligand with nothing beside the metal, and the water)
      expect(new Set(ways), `${display} ${taken} ${ways}`).toHaveProperty('size', 1);
      expect(said, `${display} ${taken}`).toContain(ways[0]);
    }
    // (the second ligand below the metal, the first one's image in it: turned half round on the page, so the same hand)
    const { doc, own, metal } = ligand(15, [90, 210, 330, 270], 'wedge'), all = [...own], m = doc.atoms.get(metal)!;
    doc.edit('Second', () => {
      const made = own.map((id) => { const a = doc.atoms.get(id)!; return doc.addAtom(2 * m.x - a.x, 2 * m.y - a.y, a.z).id; });
      for (const b of [...doc.bonds.values()]) if (own.includes(b.a1) && own.includes(b.a2)) doc.addBond(made[own.indexOf(b.a1)], made[own.indexOf(b.a2)], 1, b.display);
      doc.addBond(made[0], metal, 1, 'dative');
      all.push(...made);
    });
    expect(await allWays(doc, all)).toEqual(Array(4).fill(`${want}.${want}`));
  });

  it('has no unknown atom where the metal was, for a polymer with its phosphorus on one', async () => {
    for (const joined of ['dative', 'solid'] as const) {
      const chain: [number, number, string][] = [[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [20, 20, 'PMe2']], bonds: [number, number][] = [[0, 1], [1, 2], [2, 3], [2, 4]];
      const x = drawn(chain, bonds, [20, 60], joined, [-10, 30, 'n']), alone = drawn(chain, bonds, [20, 60], joined, [-10, 30, 'n']);
      alone.doc.edit('Alone', () => alone.doc.removeAtom([...alone.doc.atoms.keys()].at(-1)!));
      const units = (doc: Doc, own: number[]) => { const p = polymerForm(doc, own)!; return Promise.all([p.molblock, ...p.units, p.ends].map(engine)); };
      // (no source needed: the same polymer with no metal)
      expect(await units(x.doc, x.own), joined).toEqual(await units(alone.doc, alone.own));
      expect((await units(x.doc, x.own))[1]!.match(/\*/g), joined).toHaveLength(2);
    }
  });

  it('is read by the metal for a sulfoxide drawn with an arrow to its oxygen, and for a phosphine with its hydrogen drawn', async () => {
    for (const joined of ['dative', 'solid'] as const) {
      const hands = (['dative', 'solid'] as const).map((oxide) => {
        const x = ligand(16, [90, 210, 330, 270], 'wedge'), o = [...x.doc.bonds.values()].find((b) => b.order === 2)!;
        x.doc.edit('Oxide', () => { x.doc.updateBond(o.id, { order: 1, display: oxide }); if (oxide === 'solid') { x.doc.updateAtom(o.a1, { charge: 1 }); x.doc.updateAtom(o.a2, { charge: -1 }); } x.doc.updateBond(x.arrow, { display: joined }); });
        return x;
      });
      // (no source needed: S→O and S+–O− are one bond, drawn two ways)
      const [arrow, charges] = await Promise.all(hands.map((x) => engine(smilesMolfile(x.doc, x.own).molblock)));
      expect(charges).toMatch(/S@/);
      expect(arrow, joined).toBe(charges);
      expect((await both(hands[0].doc, picked(hands[0].own)))[0], joined).toBe(charges);
    }
    const { doc, own } = row('CPCO', 'dative'), h = own.find((id) => doc.atoms.get(id)!.z === 6)!;
    doc.edit('Hydrogen', () => doc.updateAtom(h, { z: 1 }));
    const ways = await allWays(doc, own);
    expect(new Set(ways), String(ways)).toHaveProperty('size', 1);
    expect(ways[0]).toMatch(/P@/);
  });

  it('keeps the Racemic flag of two ligands on one metal, each copied alone', async () => {
    const { doc, metal } = ligand(15, [90, 210, 330, 270], 'wedge'), far = ligand(15, [90, 210, 330, 270], 'wedge'), second: number[] = [];
    doc.edit('Second', () => {
      const m = doc.atoms.get(metal)!;
      for (const id of far.own) { const a = far.doc.atoms.get(id)!; second.push(doc.addAtom(2 * m.x - a.x, 2 * m.y - a.y, a.z).id); }
      for (const b of far.doc.bonds.values()) if (b.id !== far.arrow) doc.addBond(second[far.own.indexOf(b.a1)], second[far.own.indexOf(b.a2)], 1, b.display);
      doc.addBond(second[0], metal, 1, 'dative');
      addChiralFlag(doc, doc.atoms.keys(), 'Racemic');
    });
    for (const own of [far.own, second]) {
      // (no source needed: the flag is the whole complex's)
      expect(smilesMolfile(doc, own).molblock).toContain('MDLV30/STERAC1');
      expect(molfileToSave(doc, own, '').molblock).toContain('MDLV30/STERAC1');
    }
    // (both together: one group, as in the complex. Two would add the meso form to the racemic pair)
    for (const block of [smilesMolfile(doc, [...far.own, ...second]).molblock, molfileToSave(doc, [...far.own, ...second], '').molblock]) {
      expect(block.match(/STERAC\d+/g)).toEqual(['STERAC1']);
      expect(block).toMatch(/STERAC1 ATOMS=\(2 /);
    }
  });

  it('of a phosphine with a hydrogen drawn on its P is the same with the hydrogen selected and without', async () => {
    // (no source needed: one compound selected two ways)
    for (const joined of ['dative', 'solid'] as const) for (const mark of ['wedge', 'hashWedge'] as const) for (const at of [0, 90, 200]) for (const marked of [0, 1]) {
      const doc = new Doc();
      const [h, own] = doc.edit('Draw', () => {
        const put = (el: number, deg: number, r = 20) => doc.addAtom(r * Math.cos((deg + at) * Math.PI / 180), -r * Math.sin((deg + at) * Math.PI / 180), el).id;
        const p = doc.addAtom(0, 0, 15).id, me = put(6, 90), hy = put(1, 180), et = put(6, 0), far = put(6, 20, 34), metal = put(46, 270);
        doc.addBond(p, me, 1, marked ? 'solid' : mark); doc.addBond(p, hy, 1, marked ? mark : 'solid'); doc.addBond(p, et); doc.addBond(et, far); doc.addBond(p, metal, 1, joined);
        return [hy, [p, me, et, far]];
      });
      const without = await allWays(doc, own), all = await allWays(doc, [...own, h]);
      expect(all[0], `${joined} ${mark} ${at} ${marked}`).toMatch(/P@/);
      expect([...without, ...all], `${joined} ${mark} ${at} ${marked}`).toEqual(Array.from({ length: 8 }, () => all[0]));
      // (and with the bond to the metal Shift+clicked out, the metal selected or not)
      const metal = [...doc.atoms.values()].find((a) => a.z === 46)!.id, leftOut = new Set([doc.bondBetween(own[0], metal)!.id]);
      for (const ids of [own, [...own, metal]]) for (const smiles of await both(doc, picked(ids, { leftOut }))) expect(smiles.split('.').sort().find((s) => /P(?!d)/.test(s)), `${joined} ${mark} ${at} ${marked}`).toBe(all[0]);
      // Cut takes the hydrogen with it, so it isn't in the copy and left in the drawing too
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
      host.append(scene, overlay);
      const ed = new Editor(doc, new Renderer(scene, overlay), host);
      ed.paused = true;
      ed.sel = picked(own);
      expect([...ed.cutTargets().took.atoms].sort((a, b) => a - b), `${joined} ${mark} ${at} ${marked}`).toEqual([...own, h].sort((a, b) => a - b));
    }
  });

  it('is of the label as it is shown: with a metal on its right S(NH) is drawn turned round, its N on the left', async () => {
    // (no source needed: each says what is drawn, CH2Cl on the left and CH2F on the right)
    for (const [deg, want] of [[20, 'ClCNSCF'], [160, 'ClCSNCF']] as const) {
      const { doc, own } = labeled('S(NH)', 16, deg, 'dative'), smiles = RDKit.get_mol(want).get_smiles();
      // (no source needed: CH2Cl is on the left and CH2F on the right)
      expect(await allWays(doc, own), String(deg)).toEqual([smiles, smiles, smiles, smiles]);
    }
  });

  it('has one hand in the SMILES and the molfile for a sulfoxide with its oxygen drawn S→O', async () => {
    // (no source needed: the same sulfoxide with its S=O drawn)
    for (const at of [[90, 210, 330, 270], [90, 180, 0, 270], [0, 90, 270, 180]]) for (const mark of ['wedge', 'hashWedge'] as const) for (const joined of ['dative', 'solid'] as const) {
      const [double, arrow] = [false, true].map((change) => {
        const x = ligand(16, at, mark), so = [...x.doc.bonds.values()].find((b) => b.order === 2)!;
        x.doc.edit('Bond', () => { x.doc.updateBond(x.arrow, { display: joined }); if (change) x.doc.updateBond(so.id, { order: 1, display: 'dative' }); });
        return x;
      });
      const want = said((await both(double.doc, picked(double.own)))[0]);
      expect(want).toMatch(/[RS]/);
      expect((await both(arrow.doc, picked(arrow.own))).map(said), `${at} ${mark} ${joined}`).toEqual([want, want]);
      // (the engine reads no hand beside a bond of type 9, S→O: asked with it as S=O)
      const from = readAsIn(arrow.doc, copiedDrawing(arrow.doc, picked(arrow.own)));
      for (const file of [molfileToSave(arrow.doc, arrow.own, ''), molfileToSave(from.doc, arrow.own, '', { held: from.held })]) {
        expect(file.molblock).toMatch(/^M {2}V30 \d+ 9 /m);
        expect(said(await engine(file.molblock.replace(/^(M {2}V30 \d+) 9 /m, '$1 2 '))), `${at} ${mark} ${joined}`).toBe(want);
      }
    }
  });
  /** The R or S of each stereocenter of a SMILES. */
  const said = (smiles: string | null): string => { const m = RDKit.get_mol(smiles); try { return JSON.parse(m.get_stereo_tags()).CIP_atoms.map(([, l]: [number, string]) => l).join(); } finally { m.delete(); } };

  it('has every unit of numbered brackets that are not selected, the metal bonded to an atom in them or itself in them', async () => {
    for (const joined of ['dative', 'solid'] as const) {
      const chain: [number, number, string][] = [[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [20, 20, 'PMe2']];
      // (no source needed: the three units written out by hand)
      const want = RDKit.get_mol('CCC(P(C)C)CC(P(C)C)CC(P(C)C)C').get_smiles();
      for (const metal of [[20, 60], [22, 38]] as [number, number][]) {
        const { doc, own } = drawn(chain, [[0, 1], [1, 2], [2, 3], [2, 4]], metal, joined, [-10, 30, '3']), part = copiedDrawing(doc, picked(own));
        expect(await both(doc, picked(own)), `${joined} ${metal}`).toEqual([want, want]);
        expect(part.shapes.size).toBe(2);
        expect(part.atoms.size).toBe(own.length);
      }
    }
  });

  const editor = (doc: Doc, sel: Selection): Editor => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    ed.sel = sel;
    return ed;
  };

  it('has every unit where an amine or an ether holds the metal', async () => {
    for (const [label, written] of [['NMe2', 'N(C)C'], ['OMe', 'OC'], ['N', 'N'], ['O', 'O']]) for (const joined of ['dative', 'solid'] as const) for (const metal of [[20, 60], [22, 38]] as [number, number][]) {
      const { doc, own } = drawn([[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [20, 20, label]], [[0, 1], [1, 2], [2, 3], [2, 4]], metal, joined, [-10, 30, '3']);
      // (no source needed: the three units written out by hand)
      const want = RDKit.get_mol(`CCC(${written})CC(${written})CC(${written})C`).get_smiles();
      expect(await both(doc, picked(own)), `${label} ${joined} ${metal}`).toEqual([want, want]);
    }
  });

  it('has every unit with a chloride on the metal, both in the brackets, and no brackets where the chain ends at the metal', async () => {
    // (no source needed: the three units written out by hand)
    for (const [label, written] of [['PMe2', 'P(C)C'], ['NMe2', 'N(C)C']]) {
      const { doc, own } = drawn([[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [15, 15, label]], [[0, 1], [1, 2], [2, 3], [2, 4]], [12, 30], 'dative', [-10, 30, '3']);
      doc.edit('Chloride', () => { doc.addBond([...doc.atoms.values()].find((a) => a.z === 46)!.id, doc.addAtom(12, 42, 17).id); });
      const want = RDKit.get_mol(`CCC(${written})CC(${written})CC(${written})C`).get_smiles();
      expect(await both(doc, picked(own)), label).toEqual([want, want]);
    }
    for (const el of ['C', 'O', 'N']) {
      const { doc, own } = drawn([[20, 0, 'O'], [40, 0, 'C'], [60, 0, 'C']], [[0, 1], [1, 2]], [0, 0], 'solid', [10, 30, '3']);
      doc.edit('Element', () => { doc.updateAtom(own[0], { z: { C: 6, O: 8, N: 7 }[el] }); });
      expect(copiedDrawing(doc, picked(own)).shapes.size, el).toBe(0);
      // (never three of them on the one carbon)
      for (const text of await both(doc, picked(own))) expect(text, el).not.toMatch(/\)\(/);
    }
  });

  it('is what Cut takes too: brackets with the metal in them go with the ligand', () => {
    const { doc, own } = drawn([[-20, 0, 'C'], [0, 0, 'C'], [20, 0, 'C'], [40, 0, 'C'], [20, 20, 'PMe2']], [[0, 1], [1, 2], [2, 3], [2, 4]], [22, 38], 'dative', [-10, 30, '3']);
    const ed = editor(doc, picked(own)), brackets = [...doc.shapes.keys()];
    expect([...ed.copyTargets(ed.copySelection()).shapes].sort()).toEqual(brackets);
    expect([...ed.cutTargets().took.shapes].sort()).toEqual(brackets);
  });

  it('takes no flag for a ligand whose only wedge is its bond to the metal', () => {
    const { doc, own, metal } = ligand(15, [90, 210, 330, 270], 'wedge'), more: number[] = [];
    doc.edit('Chloride', () => {
      const m = doc.atoms.get(metal)!, p = doc.addAtom(m.x + 20, m.y, 15).id;
      more.push(p, doc.addAtom(m.x + 40, m.y, 6).id);
      doc.addBond(p, metal, 1, 'wedge'); doc.addBond(p, more[1]);
      addChiralFlag(doc, doc.atoms.keys(), 'Racemic');
    });
    for (const [ids, n] of [[more, 0], [own, 1]] as const) { const ed = editor(doc, picked(ids)); expect(ed.copyTargets(ed.copySelection()).shapes.size).toBe(n); }
  });

  it('keeps a Racemic or Relative flag for each of two ligands on one metal', async () => {
    // (no source needed: two commands on one selection, and the drawing that is pasted)
    const groups = async (molblock: string): Promise<string | null> => { const m = RDKit.get_mol(molblock); try { return m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })); } finally { m.delete(); } };
    setSmilesMaker(groups);
    for (const flag of ['Racemic', 'Relative'] as const) for (const joined of ['dative', 'solid'] as const) {
      const doc = new Doc(), own: number[] = [];
      let at = 0;
      doc.edit('Draw', () => {
        const pd = doc.addAtom(0, 0, 46).id;
        for (const side of [-1, 1]) {
          const [p, f, a, b, o] = [[20, 0, 15], [20, -20, 9], [37, 10, 6], [20, 20, 6], [20, 40, 8]].map(([x, y, z]) => { const { id } = doc.addAtom(side * x, y, z); own.push(id); return id; });
          doc.addBond(p, f, 1, 'wedge'); doc.addBond(p, a); doc.addBond(p, b); doc.addBond(b, o); doc.addBond(p, pd, 1, joined);
        }
        at = addChiralFlag(doc, doc.atoms.keys(), flag)!;
      });
      // (the flag isn't selected: it is the whole complex's)
      const ed = editor(doc, picked(own)), sel = ed.copyTargets(ed.copySelection()), copy = (await both(doc, sel))[0];
      expect([...sel.shapes]).toEqual([at]);
      expect(copy).toBe(await groups(smilesMolfile(doc, sel.atoms).molblock));
      expect(copy).toMatch(flag === 'Racemic' ? /&1:\d+,\d+/ : /o1:\d+,\d+/);
      const part = copiedDrawing(doc, sel), alone = await groups(smilesMolfile(part, part.atoms.keys()).molblock);
      // (one group in the pasted drawing too: two would add the meso form)
      expect(alone!.match(flag === 'Racemic' ? /&\d+:/g : /o\d+:/g)).toHaveLength(1);
      expect(new TextDecoder('latin1').decode(clip(doc, part)).match(/STE(?:RAC|REL)\d+/g), 'one group in the molfile beside the text').toHaveLength(1);
      const flags = [...part.shapes.values()];
      expect(new Set(flags.map((s) => s.x1)).size, 'each beside its own ligand').toBe(2);
      // one of them alone has it too, and part of one does not
      for (const [ids, n] of [[own.slice(0, 5), 1], [own.slice(5), 1], [own.slice(0, 3), 0]] as const) {
        ed.sel = picked(ids);
        const part = copiedDrawing(doc, ed.copyTargets(ed.copySelection())), own = [...part.atoms.values()].map((a) => a.x);
        expect(part.shapes.size, String(ids)).toBe(n);
        // (beside the ligand, not where the other one is)
        for (const f of part.shapes.values()) expect((f.x1 + f.x2) / 2 > 0, String(ids)).toBe(own[0] > 0);
      }
    }
  });
});

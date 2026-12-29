// @vitest-environment jsdom
//
// A dative bond from a label that has other bonds, CH(OH) between two carbons with an arrow to palladium: it starts at the atom
// with the lone pair, and where the metal stands says nothing about the R or S of the label's carbon.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { inPlaceSmiles } from '../src/chem/expand';
import { arrowStart } from '../src/chem/label-sides';
import { stereoJobOf } from '../src/chem/live-stereo';
import { pairCount, shellOf } from '../src/chem/lone-pairs';
import { toMolfile } from '../src/chem/molfile';
import { stereoTags } from '../src/chem/stereo';
import { atomWarnings } from '../src/chem/warnings';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type BondDisplay } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const engine = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '').molblock);
const file = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock);
const shown = (doc: Doc): string => {
  const q = stereoJobOf(doc, new Set(doc.atoms.keys()));
  return q ? stereoTags(RDKit, q.job.molblock, q.job.skip, undefined, q.job.generic).atoms.map(([, l]) => l).join() : '';
};

interface Drawing { label?: string; metal?: [number, number]; z?: number; kind?: BondDisplay; at?: number; wedge?: BondDisplay; turn?: number; second?: boolean }
/** FCH2 and ClCH2 on a label at the middle, the bond to the first a wedge from it; with no label, a carbon with its OH drawn out. */
function between({ label, metal, z = 46, kind = 'dative', at, wedge = 'wedge', turn = 0, second = false }: Drawing): { doc: Doc; id: number } {
  const doc = new Doc(), c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180);
  const atom = (x: number, y: number, el: number, more = {}) => doc.addAtom(x * c - y * s, x * s + y * c, el, more).id;
  const id = doc.edit('Draw', () => {
    const middle = atom(0, 0, 6, label ? { label } : {}), left = atom(-17, 10, 6), right = atom(17, 10, 6);
    doc.addBond(left, atom(-34, 0, 9));
    doc.addBond(right, atom(34, 0, 17));
    let donor = middle;
    if (!label) doc.addBond(middle, donor = atom(0, -20, 8));
    doc.addBond(middle, left, 1, second ? 'solid' : wedge);
    doc.addBond(middle, right, 1, second ? wedge : 'solid');
    if (metal) {
      const b = doc.addBond(donor, atom(metal[0], metal[1], z), 1, kind)!;
      if (at !== undefined) doc.updateBond(b.id, { beginAttach: at });
    }
    return middle;
  });
  return { doc, id };
}
const PLACES: [number, number][] = [[-25, -30], [0, -40], [0, -20], [25, -30], [0, 30]];

describe('the R or S of a label with a dative bond beside its wedge', () => {
  it('is that of the OH drawn out, wherever the metal stands and however the drawing is turned', () => {
    // (no source needed: the label against the same drawing with its OH drawn out)
    for (const turn of [0, 115, 200]) for (const wedge of ['wedge', 'hashWedge'] as const) for (const second of [false, true]) {
      const alone = between({ wedge, turn, second }).doc, want = { smiles: `${engine(alone)}.[Pd]`, tag: shown(alone) };
      expect(want.tag).toMatch(/^[RS]$/);
      // (by hand, IUPAC 2013 recommendations, P-92: O before CH2Cl before CH2F before H. With the wedge to the CH2F the H is at the back, and the three go round clockwise: R)
      if (wedge === 'wedge' && !second) expect(want.tag).toBe('R');
      for (const metal of PLACES) for (const at of [undefined, 0, 3]) {
        const { doc } = between({ label: 'CH(OH)', metal, at, wedge, turn, second }), said = JSON.stringify({ turn, wedge, second, metal, at });
        expect(engine(doc), said).toBe(want.smiles);
        expect(shown(doc), said).toBe(want.tag);
        expect(file(doc), said).toBe(file(between({ metal, wedge, turn, second }).doc));
      }
    }
  });

  it('stays for an N-oxide arrow, a plain line drawn from the O, an arrow drawn into the label and one to boron', () => {
    // (no source needed: the same label with nothing else on it)
    const base = (label: string) => shown(between({ label }).doc);
    for (const metal of PLACES) {
      expect(shown(between({ label: 'CHNMe2', metal, z: 8 }).doc)).toBe(base('CHNMe2'));
      expect(shown(between({ label: 'CHNMe2', metal, z: 5 }).doc)).toBe(base('CHNMe2'));
      expect(shown(between({ label: 'CHOH', metal, kind: 'solid', at: 2 }).doc)).toBe(base('CHOH'));
      const { doc, id } = between({ label: 'CHOH' });
      doc.edit('Draw', () => doc.addBond(doc.addAtom(metal[0], metal[1], 46).id, id, 1, 'dative'));
      expect(shown(doc)).toBe(base('CHOH'));
    }
  });
});

/** A methyl on a label with a dative bond to palladium. */
function methylOn(label: string, at?: number): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    doc.addBond(doc.addAtom(-17, 10, 6).id, l);
    const b = doc.addBond(l, doc.addAtom(25, -20, 46).id, 1, 'dative')!;
    if (at !== undefined) doc.updateBond(b.id, { beginAttach: at });
    return l;
  });
  return { doc, id };
}

describe('a dative bond from a label with another bond', () => {
  it('starts at the atom with the lone pair in a saved file', () => {
    // Donor atoms: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 9 (ligands), and Crabtree, The Organometallic
    // Chemistry of the Transition Metals, 6th ed., ch. 4: a nitrile by its N, an alcohol, ketone, ester, amide, phosphine oxide or sulfone by O, a carboxylate by O−
    for (const [label, smiles] of [
      ['CH2OH', 'CC[OH]->[Pd]'], ['CH2NH2', 'CC[NH2]->[Pd]'], ['CN', 'CC#[N]->[Pd]'], ['COMe', 'CC(C)=[O]->[Pd]'], ['CO2Me', 'COC(C)=[O]->[Pd]'],
      ['CONMe2', 'CC(=[O]->[Pd])N(C)C'], ['POPh2', 'CP(=[O]->[Pd])(c1ccccc1)c1ccccc1'], ['SO2Me', 'CS(C)(=O)=[O]->[Pd]'], ['CH2SMe', 'CC[S](C)->[Pd]'],
      ['CO2-', 'CC(=O)[O-]->[Pd]'], ['NH2', 'C[NH2]->[Pd]'], ['PPh2', 'C[P](->[Pd])(c1ccccc1)c1ccccc1'], ['OMe', 'C[O](C)->[Pd]'],
    ] as const) for (const at of [undefined, 0]) {
      const { doc, id } = methylOn(label, at);
      expect(file(doc), label).toBe(canonical(smiles));
      expect(atomWarnings(doc, doc.atoms.get(id)!), label).toEqual([]);
    }
  });

  it('is asked about where several atoms that differ could give the pair', () => {
    // (a group between two atoms too)
    for (const label of ['CH(OH)CH(NH2)', 'CH(OH)CH2O']) { const { doc, id } = between({ label, metal: [-25, -30] }); expect(atomWarnings(doc, doc.atoms.get(id)!).join(), label).toContain('could be from several of its atoms'); }
    for (const label of ['CH(OH)NH2', 'CH(OH)CH2NH2', 'CH2N3']) { const { doc, id } = methylOn(label); expect(atomWarnings(doc, doc.atoms.get(id)!).join(), label).toContain('could be from several of its atoms'); }
    const { doc, id } = methylOn('CH(OH)NH2', 3);
    expect(atomWarnings(doc, doc.atoms.get(id)!)).toEqual([]);
  });

  it('drawn at a carbon with no pair goes to the atom that has one, but stays on a carbanion', () => {
    // Donor atoms as above; a carbanion's pair is on its carbon (IUPAC Gold Book, carbanion)
    for (const label of ['CH2CH2OH', 'CH2CH2NH2'] as const) expect(file(methylOn(label, 3).doc), label).toBe(canonical(label === 'CH2CH2OH' ? 'CCC[OH]->[Pd]' : 'CCC[NH2]->[Pd]'));
    const charged = (label: string) => { const { doc, id } = methylOn(label); doc.edit('Charge', () => doc.updateAtom(id, { charge: -1 })); return file(doc); };
    expect(charged('CHCN')).toBe(canonical('C[CH-](->[Pd])C#N'));
    expect(charged('CH2O')).toBe(canonical('CC[O-]->[Pd]'));
  });

  it("takes the pair of that atom, not one of the label's first", () => {
    // (no source needed: counted by hand. An sp3 carbon has none to give, and an ether O with two bonds has two, one of them given)
    const { doc, id } = between({ label: 'CHOH', metal: [-25, -30] });
    expect(shellOf(doc, id)).toMatchObject({ nb: 0, dative: 0 });
    const ether = between({ label: 'OCH2', metal: [-25, -30] });
    expect(pairCount(ether.doc, ether.id)).toBe(1);
  });

  it('leaves a group with a bond at each end as it is without the metal', () => {
    // (no source needed: the same drawing without the metal, which stands where the label's text isn't turned round for it)
    for (const label of ['CH(OH)CH2', 'CH2CH(OH)', 'NHCH2CH2', 'CONH', 'OCH2', 'CH2S']) for (const metal of [[-25, -30], [-30, -20]] as const) {
      const alone = between({ label }).doc, { doc, id } = between({ label, metal: [...metal] });
      expect(engine(doc), label).toBe(`${engine(alone)}.[Pd]`);
      expect(shown(doc), label).toBe(shown(alone));
      expect(atomWarnings(doc, doc.atoms.get(id)!), label).toEqual([]);
      // (and with an arrow drawn into it)
      const into = between({ label });
      into.doc.edit('Draw', () => into.doc.addBond(into.doc.addAtom(metal[0], metal[1], 46).id, into.id, 1, 'dative'));
      expect(engine(into.doc), label).toBe(`${engine(alone)}.[Pd]`);
    }
    expect(file(between({ label: 'CONH', metal: [-25, -30] }).doc)).toBe(canonical('FCC(NCCl)=[O]->[Pd]'));
  });

  it('starts at that atom in CDXML too, and Expand Label does not draw it from the carbon', () => {
    for (const label of ['CHOH', 'CH(OH)CH2', 'CHNMe2']) {
      const { doc, id } = between({ label, metal: [0, -40] }), xml = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
      const inner = [...xml.querySelectorAll('n[NodeType="Fragment"] b[Order="dative"]')];
      expect(inner.length, label).toBe(1);
      expect(xml.querySelector(`n[id="${inner[0].getAttribute('B')}"]`)!.getAttribute('Element'), label).toBe(label === 'CHNMe2' ? '7' : '8');
      expect(inPlaceSmiles(doc, doc.atoms.get(id)!), label).toBeNull();
    }
  });

  it('does not stall on a damaged file whose label has thousands of dative bonds', () => {
    const { doc, id } = between({ label: 'CHOH' });
    doc.edit('Draw', () => { for (let k = 0; k < 10000; k++) doc.addBond(id, doc.addAtom(k, -40, 46).id, 1, 'dative'); });
    const arrows = [...doc.bonds.values()].filter((b) => b.display === 'dative'), start = performance.now();
    for (const b of arrows) arrowStart(doc, b);
    expect(performance.now() - start).toBeLessThan(2000);
  }, 60000);
});

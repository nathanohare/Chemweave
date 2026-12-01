// @vitest-environment jsdom
//
// High-severity review fixes, labels group: Contract Label and Expand Label, superatom groups read
// from a molfile, and the Rac flag on structures the chemistry engine makes.
// Chemistry (textbook compounds, drawn or written in the tests themselves):
// - Pyrrole C1=CNC=C1 (PubChem CID 8027): its NH gives its lone pair to the ring, so a
//   pyrrol-2-yl group written with alternating bonds keeps its N–H (Clayden, Organic Chemistry,
//   2nd ed., ch. 29).
// - (E)-prop-1-enyl, CH=CH–CH3, has E/Z isomers; vinyl, CH=CH2, has none (IUPAC 2013
//   recommendations, P-93.4.2.1).
// - (S)-alanine C[C@H](N)C(=O)O (PubChem CID 5950); (R)-1-phenylethyl's stereocentre is its CH.
// - Potassium tert-butoxide [K+].CC(C)(C)[O-] (PubChem CID 23676155), sodium borohydride
//   [Na+].[BH4-] (PubChem CID 4311764), lithium aluminium hydride [Li+].[AlH4-] (PubChem CID 28112).
// - Dimethyl ether COC (PubChem CID 8254), its methoxy group carbon-13 labelled or a radical.
// - The chiral flag: BIOVIA CTfile Formats (flag 0: the structure as drawn and its enantiomer, only
//   for a file's text; a SMILES with @ is one enantiomer, OpenSMILES specification, Chirality).

import { beforeAll, afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { selectedGroup } from '../src/chem/group-smiles';
import { labelSmiles, expandWithMolblock } from '../src/chem/expand';
import { readMolfile, readScene, sceneToDoc } from '../src/io/chem-formats';
import { readBatchFile } from '../src/io/batch-convert';
import { chiralPrefs } from '../src/chem/chiral-flag';
import { ACS_1996 } from '../src/style';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
afterEach(() => { chiralPrefs.unflagged = 'racemic'; });
const canon = (smi: string): string | null => { const m = RDKit.get_mol(smi); if (!m) return null; try { return m.get_smiles(); } finally { m.delete(); } };
const molblock = (smi: string) => { const m = RDKit.get_mol(smi); m.set_new_coords(true); try { return m.get_molblock(); } finally { m.delete(); } };

function editorFor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

describe('Contract Label keeps stereochemistry or refuses (review #489)', () => {
  it('refuses a group with a wedged stereocentre and leaves its atoms drawn', () => {
    // a ring carbon R, then a 1-hydroxyethyl group CH(OH)CH3 with a wedge to its OH
    const doc = new Doc();
    let c = 0, rest: number[] = [];
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0), ch = doc.addAtom(30, 0), me = doc.addAtom(45, 26), o = doc.addAtom(45, -26, 8);
      doc.addBond(r.id, ch.id); doc.addBond(ch.id, me.id); doc.addBond(ch.id, o.id, 1, 'wedge');
      c = ch.id; rest = [me.id, o.id];
    });
    const ed = editorFor(doc);
    ed.sel.atoms = new Set([c, ...rest]);
    const before = doc.atoms.size;
    expect(ed.contractLabel('Grp489')).toMatch(/stereochemistry/);
    expect(doc.atoms.size).toBe(before);
    expect(doc.atoms.get(c)!.label).toBeNull();
  });

  it('refuses a group with an E/Z double bond (prop-1-enyl) but contracts vinyl', () => {
    const build = (methyl: boolean) => {
      const doc = new Doc();
      const ids: number[] = [];
      doc.edit('Build', () => {
        const r = doc.addAtom(0, 0), c1 = doc.addAtom(30, 0), c2 = doc.addAtom(45, 26);
        doc.addBond(r.id, c1.id); doc.addBond(c1.id, c2.id, 2);
        ids.push(c1.id, c2.id);
        if (methyl) { const c3 = doc.addAtom(75, 26); doc.addBond(c2.id, c3.id); ids.push(c3.id); }
      });
      return { doc, ids };
    };
    const pe = build(true);
    const ed = editorFor(pe.doc);
    ed.sel.atoms = new Set(pe.ids);
    expect(ed.contractLabel('Grp489b')).toMatch(/E\/Z/);
    expect(pe.doc.atoms.size).toBe(4);
    const vi = build(false);
    const ed2 = editorFor(vi.doc);
    ed2.sel.atoms = new Set(vi.ids);
    expect(ed2.contractLabel('Grp489c')).toBeNull();
    expect(vi.doc.atoms.size).toBe(2);
  });
});

describe('Contract Label never deletes atoms joined only by a dative or hydrogen bond (review #490)', () => {
  it('refuses the selection, and a contract leaves every atom drawn', () => {
    // a ring carbon, an ethyl group, and a water molecule's O hydrogen-bonded to the ethyl's CH2
    const doc = new Doc();
    let sel: number[] = [];
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0), c1 = doc.addAtom(30, 0), c2 = doc.addAtom(45, 26), o = doc.addAtom(30, 52, 8);
      doc.addBond(r.id, c1.id); doc.addBond(c1.id, c2.id); doc.addBond(c2.id, o.id, 1, 'hydrogen');
      sel = [c1.id, c2.id, o.id];
    });
    expect('error' in selectedGroup(doc, sel)).toBe(true);
    const ed = editorFor(doc);
    ed.sel.atoms = new Set(sel);
    expect(ed.contractLabel('Grp490')).not.toBeNull();
    expect(doc.atoms.size).toBe(4);
  });
});

describe('Contract Label on a pyrrole drawn with aromatic bonds (review #491)', () => {
  it('writes pyrrol-2-yl with its double bonds and NH, not saturated', () => {
    // a carbon R, then a pyrrole ring C2 C3 C4 C5 N1 drawn with 1.5 bonds, the N without a label
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Build', () => {
      const r = doc.addAtom(-30, 0);
      const ring = [doc.addAtom(0, 0), doc.addAtom(9, 28), doc.addAtom(39, 28), doc.addAtom(48, 0), doc.addAtom(24, -18, 7)];
      doc.addBond(r.id, ring[0].id);
      ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 5].id, 1.5));
      ids.push(...ring.map((a) => a.id));
    });
    const g = selectedGroup(doc, ids);
    expect('smiles' in g).toBe(true);
    if (!('smiles' in g)) return;
    // pyrrol-2-yl on a methyl: 2-methylpyrrole, Cc1ccc[nH]1 (PubChem CID 12023)
    expect(canon('C' + g.smiles)).toBe(canon('Cc1ccc[nH]1'));
  });
});

describe('a superatom group read from a molfile keeps its isotope and radical (review #492)', () => {
  // dimethyl ether with its OCH3 in a SUP group "OMe" (atoms 2 and 3), written to the V2000 layout
  const ether = (extra: string) => `ether\n  test\n\n  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
${extra}M  STY  1   1 SUP
M  SAL   1  2   2   3
M  SMT   1 OMe
M  END`;
  it('a 13C methoxy stays drawn out with its mass number', () => {
    const m = readMolfile(ether('M  ISO  1   3  13\n'))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['C', 'O', 'C']);
    expect(m.atoms[2].iso).toBe(13);
    // the plain group still comes in as the OMe label
    expect(readMolfile(ether(''))!.atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);
  });
  it('a methoxy with a radical on its carbon stays drawn out with the radical', () => {
    const m = readMolfile(ether('M  RAD  1   3   2\n'))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['C', 'O', 'C']);
    expect(m.atoms[2].rad).toBe(2);
  });
});

describe('Expand Label on a salt written as one label (review #499)', () => {
  it('writes both ions of KOtBu, NaBH4 and LiAlH4', () => {
    const lone = (label: string) => {
      const doc = new Doc();
      const a = doc.edit('Build', () => doc.addAtom(0, 0, 6, { label }));
      return labelSmiles(a, 0);
    };
    expect(canon(lone('KOtBu')!)).toBe(canon('[K+].CC(C)(C)[O-]'));
    expect(canon(lone('NaBH4')!)).toBe(canon('[Na+].[BH4-]'));
    expect(canon(lone('LiAlH4')!)).toBe(canon('[Li+].[AlH4-]'));
  });
  it('draws out the tert-butoxide as well as the potassium', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const a = doc.edit('Build', () => doc.addAtom(0, 0, 6, { label: 'KOtBu' }));
    const ed = editorFor(doc);
    ed.sel.atoms = new Set([a.id]);
    const [item] = ed.expandableLabels();
    expect(item?.smiles).toBeTruthy();
    doc.edit('Expand Label', () => expandWithMolblock(doc, a.id, molblock(item.smiles!)));
    // K, O and four carbons (potassium tert-butoxide, C4H9KO)
    expect([...doc.atoms.values()].map((x) => x.z).sort((p, q) => p - q)).toEqual([6, 6, 6, 6, 8, 19]);
  });
});

describe('structures the chemistry engine makes get no Rac flag (review #488)', () => {
  const flags = (d: Doc) => [...d.shapes.values()].filter((s) => s.symbol).map((s) => s.symbol);
  it('sceneToDoc stamps the Rac flag on an unflagged molfile only for a real file', () => {
    chiralPrefs.unflagged = 'absolute';
    const mb = molblock('C[C@H](N)C(=O)O');
    expect(flags(sceneToDoc(readScene('mol', mb)!, ACS_1996).doc)).toEqual([]);
    expect(flags(sceneToDoc(readScene('mol', mb)!, ACS_1996, null, { fromFile: true }).doc)).toEqual(['Racemic']);
  });
  it('a SMILES file batch-converted keeps (S)-alanine one enantiomer, with no Rac flag', async () => {
    chiralPrefs.unflagged = 'absolute';
    const deps = { style: ACS_1996, smilesToMol: async (s: string) => molblock(s), molToSmiles: async () => null };
    const { items } = await readBatchFile('ala.smi', new TextEncoder().encode('C[C@H](N)C(=O)O alanine\n'), deps);
    expect(items.length).toBe(1);
    expect(flags(items[0].doc)).toEqual([]);
  });
});

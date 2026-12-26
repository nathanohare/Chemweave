// A label with different groups on its atom shows no R or S: what counts as different, what Check Structure says, and Expand Label at an ammonium.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** O–C–label–C–N, a wedge from the label to the first C; `last`: the element the label is bonded to second. */
function chain(label: string, more: object = {}, order: 1 | 2 = 1, last = 6): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, ...more }).id, l = doc.addAtom(-17, 10).id, r = doc.addAtom(17, 10, last).id;
    doc.addBond(l, doc.addAtom(-34, 0, 8).id); if (last === 6) doc.addBond(r, doc.addAtom(34, 0, 7).id);
    doc.addBond(a, l, order, 'wedge'); doc.addBond(a, r, order);
    return a;
  });
  return { doc, id };
}
const says = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).filter((x) => x.includes('wedge')).join(' ');
const plainInFile = ({ doc }: { doc: Doc }): boolean => !!toMolfile(doc, doc.atoms.keys(), '', { files: true }).wedgesUnsaid;
/** Whether the groups of a contracted CX2 are taken as different. */
const differ = (group: string): boolean => { const x = chain('CX2'); x.doc.edit('Group', () => x.doc.updateAtom(x.id, { group })); const said = says(x) !== ''; expect(plainInFile(x), group).toBe(said); return said; };

describe('wedges from a label with two groups', () => {
  it('cis and trans rings are different groups', () => {
    // (cis and trans 4-methylcyclohexyl: IUPAC Blue Book 2013, P-93.5.2.3, stereo marks as in the OpenSMILES specification, 3.9)
    const cis = '[C@H]1CC[C@@H](C)CC1', trans = '[C@H]1CC[C@H](C)CC1', back = '[C@@H]1CC[C@H](C)CC1';
    const two = (p: string, q: string): string => `C(${p})${q.replace(/1/g, '2')}`;
    expect([differ(two(cis, trans)), differ(two(trans, cis)), differ(two(back, trans))]).toEqual([true, true, true]);
    expect([differ(two(cis, cis)), differ(two(trans, trans)), differ(two(cis, back))]).toEqual([false, false, false]);
    // (the same for 3-methylcyclobutyl, and a ring with no marks is one group)
    expect(differ('C([C@H]1C[C@@H](C)C1)[C@H]2C[C@H](C)C2')).toBe(true);
    expect(differ('C([C@H]1C[C@@H](C)C1)[C@@H]2C[C@H](C)C2')).toBe(false);
    expect(differ('C(C1CCC(C)CC1)C2CCC(C)CC2')).toBe(false);
    // (a mark that says nothing, on CHMe2, =CMe2 or one end of a ring, makes no other group)
    for (const group of ['C([C@H](C)C)C(C)C', 'C(/C=C(/C)C)C=C(C)C', 'C([C@H]1CCC(C)CC1)C2CCC(C)CC2']) expect(differ(group), group).toBe(false);
    // (nor do many rings in a row, more ways than are tried)
    const row = Array.from({ length: 8 }, () => '[C@H]1CC[C@H](CC1)').join('') + 'C';
    expect(differ(`C(${row})${row}`)).toBe(false);
  });
  it('a group with its hydrogens written as atoms is the same group', () => {
    expect([differ('C(C([H])([H])[H])C'), differ('C(C([H])([H])C)CC'), differ('C(c1ccc([H])cc1)c2ccccc2'), differ('C([C@]([H])(C)O)[C@H](C)O')]).toEqual([false, false, false, false]);
    // (a D is no hydrogen here, a longer chain is another group, and the two hands are different)
    expect([differ('C(C([2H])([H])[H])C'), differ('C(C([H])([H])C)C'), differ('C([C@]([H])(C)O)[C@@H](C)O')]).toEqual([true, true, true]);
  });
  it('Check Structure says that the two O of a charged PO2 are alike', () => {
    for (const label of ['PO2', 'AsO2', 'PS2']) {
      const x = chain(label, { charge: -1 });
      expect(says(x), label).toMatch(/are alike, since they share its charge/);
      expect(says(x), label).not.toMatch(/different groups/);
      // (a reader of the file would make an R or S up, so its bond is still plain there)
      expect(plainInFile(x), label).toBe(true);
    }
    for (const [label, charge] of [['P(O)Ph', 0], ['POPh', 0], ['P(O)S', -1]] as const) expect(says(chain(label, { charge })), label).toMatch(/different groups/);
  });
  it('Check Structure counts a 1½ bond in no ring as single, as a file does', () => {
    for (const [label, plain] of [['SO2', false], ['PO2H', true], ['C(CN)CO2', true]] as const) {
      const x = chain(label, {}, 1.5);
      expect([says(x) !== '', plainInFile(x)], label).toEqual([plain, plain]);
    }
  });
  it('Check Structure leaves out of the valence a line the label gives a metal its lone pair along', () => {
    const x = chain('N(O)Me', {}, 1, 46);
    expect([says(x) !== '', plainInFile(x)]).toEqual([true, true]);
  });
});

describe('Expand Label at an ammonium or oxonium', () => {
  it('draws out a label on one bond whose + was put beside it', () => {
    // (tetraalkylammonium and trialkyloxonium ions: IUPAC Blue Book 2013, P-73.1.1.1)
    for (const [label, drawn] of [['NMeEtPr', 'CCC[N+](C)(C)CC'], ['NMe3', 'C[N+](C)(C)C'], ['NEt3', 'CC[N+](C)(CC)CC'], ['NHMe2', 'C[NH+](C)C'], ['OMe2', 'C[O+](C)C'], ['OEt2', 'CC[O+](C)CC'], ['NPh3', 'C[N+](c1ccccc1)(c1ccccc1)c1ccccc1']] as const) {
      const doc = new Doc(), id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge: 1 }).id; doc.addBond(a, doc.addAtom(-17, 10).id); return a; });
      const smiles = (): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
      expect(smiles(), label).toBe(drawn);
      const m = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!));
      expect(m, label).not.toBeNull();
      m.set_new_coords(); const text = m.get_molblock(); m.delete();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, id, text); });
      expect([smiles(), [...doc.atoms.values()].some((a) => a.label === label), [...doc.atoms.values()].filter((a) => a.charge).map((a) => a.charge)], label).toEqual([drawn, false, [1]]);
      doc.undo();
      expect(doc.atoms.get(id)!.label).toBe(label);
    }
    // (on a double bond there is no room for it: left as it is; a diazonium's + is not lost there, nor one on a bond the two don't share)
    const on = (label: string, order: number, display: 'solid' | 'dative' | 'ionic') => {
      const doc = new Doc(), id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge: 1 }).id; doc.addBond(a, doc.addAtom(-17, 10).id, order, display); return a; });
      const smiles = oneBondSmiles(doc, doc.atoms.get(id)!);
      if (smiles === null) return null;
      const m = RDKit.get_mol(expandSmiles(doc, id, smiles));
      m.set_new_coords(); const text = m.get_molblock(); m.delete();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, id, text); });
      return [...doc.atoms.values()].reduce((t, a) => t + a.charge, 0);
    };
    for (const label of ['NMe3', 'NH3', 'OEt2']) expect(on(label, 2, 'solid'), label).toBeNull();
    expect(on('NMe2', 2, 'solid')).toBe(1);
    expect(on('N2', 2, 'solid')).toBe(1);
    for (const label of ['NMe3', 'NH3']) for (const display of ['dative', 'ionic'] as const) expect(on(label, 1, display) ?? 1, `${label} ${display}`).toBe(1);
  });
});

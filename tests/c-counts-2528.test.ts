// @vitest-environment jsdom
//
// Coordinators #2528: labels of complexes and their electron count. The chemistry engine (RDKit) compares each label with a
// SMILES written out by hand from what the formula says. Oxidation states and counts by the covalent bond classification
// (Green, J. Organomet. Chem. 1995, 500, 127); dioxygen complexes as superoxo or peroxo, chromium's and molybdenum's
// tetraperoxo ions, and nitrido complexes: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, sections 11.3.2, 14.2.1 and 23.3.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label with its charge beside it, joined to a methyl (`joined`) or on its own. */
function label(text: string, charge = 0, joined = true) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (joined) doc.addBond(doc.addAtom(-20, 0, 6).id, id, 1);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const read = (text: string, charge = 0, joined = true) => { const d = label(text, charge, joined); return { smiles: engine(d.doc), warnings: atomWarnings(d.doc, d.atom) }; };
const good = (s: string) => ({ smiles: canon(s), warnings: [] });
const same = (text: string, smiles: string, joined = false) => expect(read(text, 0, joined), text).toEqual(good(smiles));

/** [oxidation state, electrons] of the metal, and each ligand with its type. */
const count = (text: string) => { const d = label(text, 0, false); return countElectrons(d.doc, d.id).map((c) => [c.oxidation, c.electrons, c.ligands.map((l) => `${l.count} ${l.name} ${l.type}`).join(', ')])[0]; };
/** A porphyrin's or another chelate's label, by the label written as programs write it. */
const alike = (a: string, b: string) => { expect(read(a, 0, false), a).toEqual(read(b, 0, false)); expect(count(a)?.slice(0, 2), a).toEqual(count(b)?.slice(0, 2)); };

describe('O2 on a complex with a charge', () => {
  it('is a peroxide', () => {
    expect(count('[(O2)Fe(TPP)]-')).toEqual([3, 17, '1 O2 X2, 1 TPP L2X2']);
    expect(count('[Ir(O2)(dppe)2]+')).toEqual([3, 18, '1 O2 X2, 2 dppe L2']);
    expect(count('[Cr(O2)4]3-')).toEqual([5, 17, '4 O2 X2']);
    expect(count('[Mo(O2)4]2-')).toEqual([6, 16, '4 O2 X2']);
    // (a charged label that can't be read for its ligands is still counted)
    expect(count('[Pd]+')![0]).toBe(1);
    // (a neutral one as before)
    expect(count('(O2)Pt(PPh3)2')).toEqual([2, 16, '1 O2 X2, 2 PPh3 L']);
  });
  it('is a superoxide where a peroxide would give more than 18 electrons', () => {
    // (the superoxo complexes of cobalt(III))
    expect(count('[(O2)Co(CN)5]3-')).toEqual([3, 18, '1 O2 X, 5 CN X']);
    expect(count('[Co(O2)(NH3)5]2+')).toEqual([3, 18, '1 O2 X, 5 NH3 L']);
    // (a superoxide of copper(II))
    expect(count('[Cu(O2)(en)2]+')).toEqual([2, 19, '1 O2 X, 2 en L2']);
    const d = label('[Co(O2)(NH3)5]2+', 0, false);
    expect(countElectrons(d.doc, d.id)[0].notes.join()).toMatch(/counted as a superoxide/);
    // (not one that would give zinc more than its two electrons)
    expect(count('[Zn(O2)(NH3)4]2+')![0]).toBe(2);
  });
  it('is so with the ligands drawn on the metal counted too', () => {
    // (the same complexes with one ligand drawn, not typed)
    for (const [text, whole] of [['[Co(O2)(NH3)4]2+', '[Co(O2)(NH3)5]2+'], ['(O2)Co(TPP)', '(O2)Co(TPP)(NH3)']]) {
      const d = label(text, 0, false);
      d.doc.edit('ammonia', () => { const n = d.doc.addAtom(20, 0, 7); d.doc.addBond(n.id, d.id, 1); d.doc.updateBond(d.doc.bondBetween(n.id, d.id)!.id, { display: 'dative' }); });
      const [c] = countElectrons(d.doc, d.id);
      expect([c.oxidation, c.electrons], text).toEqual(count(whole)!.slice(0, 2));
      expect([c.oxidation, c.electrons, c.notes.filter((n) => /superoxide, /.test(n)).length], text).toEqual([3, 18, 1]);
    }
  });
  it('that starts a glycolate after a phosphine is not an oxide of the metal', () => {
    alike('(PPh3)TiO(C2H4)OMe', 'Ti(OCH2CH2OMe)(PPh3)');
  });
  it('is so with the charge and the ligand types set by hand', () => {
    const set = (ecount: object) => { const d = label('Co(O2)(NH3)4', 0, false); d.doc.edit('set', () => { d.doc.updateAtom(d.id, { ecount }); }); const [c] = countElectrons(d.doc, d.id); return [c.oxidation, c.electrons, c.ligands.find((l) => l.name === 'O2')!.type]; };
    // (typed with its charge, [Co(O2)(NH3)4]+, it is a peroxide of cobalt(III) too)
    expect(set({ charge: 1 })).toEqual([...count('[Co(O2)(NH3)4]+')!.slice(0, 2), 'X2']);
    expect(set({ charge: 1 })).toEqual([3, 18, 'X2']);
    // (a type saved for it while it was counted as X2 holds)
    expect(set({ types: { 'O2|X2': 'L' } })[2]).toBe('L');
  });
  it('is what its type set by hand says, with no note against it', () => {
    // (kept as a neutral ligand's, as files saved before have it)
    const d = label('[(O2)Fe(TPP)]-', 0, false);
    expect(countElectrons(d.doc, d.id)[0].notes.join()).toMatch(/counted as a peroxide/);
    d.doc.edit('type', () => { d.doc.updateAtom(d.id, { ecount: { types: { 'O2|L': 'X' } } }); });
    const [c] = countElectrons(d.doc, d.id);
    expect([c.ligands.find((l) => l.name === 'O2')!.type, c.notes.filter((n) => /peroxide|superoxide/.test(n))]).toEqual(['X', []]);
  });
});

describe('A ligand written from its far end', () => {
  it('gives one electron as an alkoxide, thiolate, amide or alkyl', () => {
    expect(count('Ti(CH3CH2O)4')).toEqual([4, 8, expect.stringMatching(/^4 (?:CH3CH2O|OEt) X$/)]);
    expect(count('Al(CH3CH2O)3')).toEqual([3, 6, expect.stringMatching(/^3 (?:CH3CH2O|OEt) X$/)]);
    expect(count('Ti(CH3S)4')).toEqual([4, 8, '4 CH3S X']);
    expect(count('Zn(CH3CH2)2')).toEqual([2, 14, '2 CH3CH2 X']);
    // (a whole molecule still gives its pair)
    expect(count('Ti(CH3CN)4')).toEqual([0, 12, '4 CH3CN L']);
    expect(count('PdCl2(CH3OH)2')).toEqual([2, 16, '2 Cl X, 2 CH3OH L']);
    // (so does an alkene or alkyne written without its double bond)
    expect(count('Fe(CH3CHCH2)(CO)4')).toEqual([0, 18, '1 CH3CHCH2 L, 4 CO L']);
    expect(count('Pt(CH3CCCH3)(PPh3)2')).toEqual([0, 16, '1 CH3CCCH3 L, 2 PPh3 L']);
  });
});

describe('Labels of complexes without brackets, in Electron Count', () => {
  it('have their oxide and diketonates', () => {
    for (const [a, b] of [['VOacac2', 'VO(acac)2'], ['TiOacac2', 'TiO(acac)2'], ['VOhfac2', 'VO(hfac)2'], ['ZrOacac2', 'ZrO(acac)2']]) alike(a, b);
    expect(count('VOacac2')![0]).toBe(4);
    expect(count('ZrOacac2')![0]).toBe(4);
  });
  it('have the group before the metal of a porphyrin', () => {
    for (const [a, b] of [['ClFeTPP', 'ClFe(TPP)'], ['MeFeTPP', 'MeFe(TPP)'], ['HCoTPP', 'HCo(TPP)'], ['ClInOEP', 'ClIn(OEP)']]) alike(a, b);
    expect(count('ClFeTPP')!.slice(0, 2)).toEqual([3, 15]);
  });
});

describe('A porphyrin in brackets after a group and its metal', () => {
  it('has both nitrogens and the group on the metal', () => {
    for (const [a, b] of [['MeFe(TPP)', 'FeTPPMe'], ['HCo(TPP)', 'HCoTPP'], ['PhFe(OEP)', 'FeOEPPh']]) { expect(read(a, 0, false).smiles, a).not.toBeNull(); expect(read(a, 0, false), a).toEqual(read(b, 0, false)); }
  });
});

describe('A nitride on a metal', () => {
  it('has a triple bond, and what follows is on the metal', () => {
    same('Os(N)Cl3', 'N#[Os](Cl)(Cl)Cl');
    // (no source needed: only that there is no triple bond, by what the label says. An N between two metals, [(TPP)Fe]2N, is no terminal nitride: no triple bond, and no bond between the metals)
    for (const t of ['Fe(TPP)(N)Fe(TPP)', 'OsCl4(N)OsCl4']) { const s = read(t, 0, false).smiles; expect(s ?? '', t).not.toMatch(/#|\[(?:Fe|Os)[^\]]*\]\[(?:Fe|Os)/); }
    same('Mo(N)(OtBu)3', 'N#[Mo](OC(C)(C)C)(OC(C)(C)C)OC(C)(C)C');
    same('[Cr(N)Cl4]2-', 'N#[Cr-2](Cl)(Cl)(Cl)Cl');
    expect(read('Mn(N)(salen)', 0, false).smiles).toMatch(/\[N\]#\[Mn\]/);
    expect(read('Mn(N)(TPP)', 0, false).smiles).toMatch(/\[N\]#\[Mn\]/);
    // (nitridomanganese(V), and Cr(VI) in Cr(N)(OtBu)3)
    expect(count('Mn(N)(TPP)')).toEqual([5, 16, '1 N X3, 1 TPP L2X2']);
    expect(count('Cr(N)(OtBu)3')![0]).toBe(6);
  });
});

describe('The minus of a complex that ends with a halide', () => {
  it('is the metal’s beside an oxide or a nitride', () => {
    same('[Os(N)Cl4]-', 'N#[Os-](Cl)(Cl)(Cl)Cl');
    same('[V(O)Cl4]-', 'O=[V-](Cl)(Cl)(Cl)Cl');
  });
});

describe('The warning on a label alone with an oxygen or sulfur left over', () => {
  it('says so, not that it is given hydrogens', () => {
    for (const t of ['Bu3SnO', 'Cp2MoS2']) expect(read(t, 0, false).warnings.join(), t).toMatch(/an oxygen or sulfur on the metal has a bond left over/);
    // (Cp2TiS5 holds its chain of sulfur by both ends, with nothing left over: Greenwood and Earnshaw, 2nd ed., 1997, section 15.2.1)
    expect(read('Cp2TiS5', 0, false).warnings).toEqual([]);
    // (chromic acid is read as it is)
    expect(read('H2CrO4', 0, false).warnings).toEqual([]);
  });
});

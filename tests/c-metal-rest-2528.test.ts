// @vitest-environment jsdom
//
// Coordinators #2528: labels of complexes that Chemweave #1935 left. The chemistry engine (RDKit) compares each label with a
// SMILES written out by hand from what the formula says. The dioxo cation ReO2+: Greenwood and
// Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapter 24; HfO(acac)2 as VO(acac)2: chapter 22. A phosphine
// oxide, sulfide or selenide with a P–H, R2P(=E)H, gives its E's lone pair (L); types by the covalent bond classification (Green,
// J. Organomet. Chem. 1995, 500, 127).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); if (!m) return null; const out = m.get_smiles(); m.delete(); return out; };
const label = (text: string) => { const doc = new Doc(); let id = 0; doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; }); return { doc, id }; };
const read = (text: string) => { const { doc, id } = label(text); return { smiles: canon(toMolfile(doc, [id]).molblock), warnings: atomWarnings(doc, doc.atoms.get(id)!) }; };
const same = (text: string, smiles: string) => expect(read(text), text).toEqual({ smiles: canon(smiles), warnings: [] });
/** [oxidation state, electrons] of the metal, and each ligand with its type. */
const count = (text: string, charge?: number) => {
  const { doc, id } = label(text);
  if (charge !== undefined) doc.edit('s', () => { doc.atoms.get(id)!.ecount = { charge }; });
  return countElectrons(doc, id).map((c) => [c.oxidation, c.electrons, c.ligands.map((l) => `${l.count} ${l.name} ${l.type}`).join(', ')])[0];
};

it('a phosphine sulfide, selenide or oxide with its H on phosphorus gives a lone pair', () => {
  same('AuCl(SPPh2H)', 'Cl[Au].S=[PH](c1ccccc1)c1ccccc1');
  same('PdCl2(SeP(H)Ph2)2', 'Cl[Pd]Cl.[Se]=[PH](c1ccccc1)c1ccccc1.[Se]=[PH](c1ccccc1)c1ccccc1');
  same('TiCl4(OP(H)(OEt)2)2', 'Cl[Ti](Cl)(Cl)Cl.O=[PH](OCC)OCC.O=[PH](OCC)OCC');
  expect(count('AuCl(SPPh2H)')).toEqual([1, 14, '1 Cl X, 1 SPPh2H L']);
  // (without the H, a thiophosphinite's or phosphinothioate's S as before)
  expect(count('AuCl(SPPh2)')).toEqual([2, 13, '1 Cl X, 1 SPPh2 X']);
});

it('a dioxo cation after its ligands has both oxygens on the metal', () => {
  same('(OPPh3)2ReO2+', 'O=[Re+]=O.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
  expect(read('(PPh3)2ReO2+')).toEqual(read('ReO2(PPh3)2+'));
  // (uranyl's 2+: Greenwood and Earnshaw, chapter 31)
  same('(OPPh3)2UO22+', 'O=[U+2]=O.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
  // (with other ligands too, and the charge set apart or written as signs: none of it a count of the last ligand)
  for (const t of ['(PPh3)2(OPPh3)UO22+', '(PPh3)2(OPPh3)UO2 2+', '(PPh3)2(OPPh3)UO2²⁺', '(PPh3)2(OPPh3)UO2++']) same(t, 'O=[U+2]=O.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.P(c1ccccc1)(c1ccccc1)c1ccccc1.P(c1ccccc1)(c1ccccc1)c1ccccc1');
  // (titanyl's one oxygen, TiO2+)
  same('(OPPh3)2TiO2+', 'O=[Ti+2].O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
  // (after a cyclopentadienyl, however the charge is written)
  for (const t of ['CpMoO2+', 'CpMoO2 +', 'CpMoO2⁺', 'Cp*ReO2 +', 'CpMoO2 2+', 'CpMoO2²⁺']) expect([t, read(t)]).toEqual([t, read(t.replace(/^(Cp\*?)(Mo|Re)O2 ?([2²]?)[+⁺]$/, (_, cp: string, m: string, n: string) => `${m}O2(${cp})${n ? '++' : '+'}`))]);
  expect(read('CpMoO2 +').smiles).toMatch(/\[O\]=\[Mo\+\]\(=\[O\]\)|O=\[Mo\+\]\(=O\)/);
  same('(OPPh3)2ClUO22+', 'O=[U+2](Cl)=O.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
  same('(OPPh3)2ReO+', 'O=[Re+].O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
});

describe('Electron Count', () => {
  it('reads HfOhfac2 and HfOacac2 as an oxide and two ligands', () => {
    expect(count('HfOhfac2')).toEqual([4, 12, '1 O X2, 2 hfac LX']);
    expect(count('HfOacac2')).toEqual([4, 12, '1 O X2, 2 acac LX']);
  });
  it('counts O2 on a metal of the main groups as a peroxide, whatever the charge', () => {
    expect(count('[Al(O2)Cl2]-')).toEqual([3, 8, '1 O2 X2, 2 Cl X']);
    expect(count('Al(O2)Cl2', -1)).toEqual(count('[Al(O2)Cl2]-'));
    // (aluminum has no fifth electron to give: with a plus sign the O2 is a neutral ligand)
    expect(count('[Al(O2)Cl2]+')).toEqual([3, 6, '1 O2 L, 2 Cl X']);
    // (a type set by hand for the O2 of [Al(O2)Cl2]−, saved while it was counted as a neutral ligand, still holds)
    const { doc, id } = label('[Al(O2)Cl2]-');
    doc.edit('s', () => doc.updateAtom(id, { ecount: { types: { 'O2|L': 'X' } } }));
    expect(countElectrons(doc, id)[0].ligands.find((l) => l.name === 'O2')!.type).toBe('X');
    expect(count('Al(O2)Cl2', 1)).toEqual(count('[Al(O2)Cl2]+'));
  });
  it('counts the drawn ligands too when the metal is of the main groups and has a charge', () => {
    const { doc, id } = label('Al(O2)');
    doc.edit('d', () => { doc.updateAtom(id, { charge: 1 }); for (const x of [-20, 20]) doc.addBond(id, doc.addAtom(x, 20, 17).id, 1); });
    expect(countElectrons(doc, id).map((c) => [c.oxidation, c.electrons, c.ligands.map((l) => `${l.count} ${l.name} ${l.type}`).join(', ')])[0]).toEqual(count('Al(O2)Cl2', 1));
  });
  it('counts O2 with a charge set by hand as with that charge typed', () => {
    for (const [plain, typed, q] of [['Zn(O2)(NH3)4', '[Zn(O2)(NH3)4]2+', 2], ['TiO(O2)', '[TiO(O2)]2+', 2], ['Co(O2)(CN)5', '[Co(O2)(CN)5]3-', -3]] as const) expect(count(plain, q)?.slice(0, 3), plain).toEqual(count(typed));
    // (and an oxide of the label, permanganate's: Greenwood and Earnshaw, chapter 24)
    expect(count('MnO4', -1)).toEqual(count('MnO4-'));
    expect(count('MnO4', -1)[0]).toBe(7);
  });
});

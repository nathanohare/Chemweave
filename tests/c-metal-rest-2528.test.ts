// @vitest-environment jsdom
//
// Coordinators #2528: labels of complexes that Chemweave #1935 left. The chemistry engine (RDKit) compares each label with a
// SMILES written out by hand from what the formula says. Nitrido complexes, with M≡N, and the nitride between two metals: Greenwood and
// Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 11.3.2 and chapter 25; the dioxo cation ReO2+: chapter 24; HfO(acac)2 as VO(acac)2: chapter 22. A phosphine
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

describe('a nitride in a metal’s label', () => {
  it('has a triple bond with the complex’s charge after it', () => {
    same('[OsCl4(N)]-', '[Os-](#N)(Cl)(Cl)(Cl)Cl');
    // (the charge on the metal: the same as with it on the metal's own symbol)
    expect(read('[Fe(TPP)(N)]+').smiles).toContain('[N]#[Fe+]');
    expect(count('[OsCl4(N)]-')).toEqual([6, 16, '4 Cl X, 1 N X3']);
  });
  it('has one after a group before the metal', () => {
    for (const [a, b] of [['MeFe(N)(TPP)', '[CH3][Fe]'], ['PhMn(N)(TPP)', '[Mn]']] as const) {
      const got = read(a);
      expect(got.warnings, a).toEqual([]);
      expect(got.smiles, a).toMatch(/#\[N\]|\[N\]#/);
      expect(got.smiles, a).not.toContain('[NH]');
      expect(got.smiles, a).toContain(b);
    }
  });
  it('has one beside a ligand with a metal in it, and an oxide', () => {
    same('Os(N)(SnMe3)Cl', 'N#[Os](Cl)[Sn](C)(C)C');
    same('Os(N)(O)Cl2', 'N#[Os](=O)(Cl)Cl');
    same('[OsO3(N)]-', 'N#[Os-](=O)(=O)=O');
    // (what follows an oxide and a nitride is on the metal, not on the oxygen)
    same('OsO2(N)Cl', 'N#[Os](=O)(=O)Cl');
    same('Os(N)O2Cl', 'N#[Os](=O)(=O)Cl');
    same('OsO(N)Cl3', 'N#[Os](=O)(Cl)(Cl)Cl');
    same('Os(N)SnMe3', 'N#[Os][Sn](C)(C)C');
    // (one after a second metal is on that one, not on the first)
    expect(read('RuCl2Os(N)Cl3').smiles).not.toMatch(/\[Ru\][^O]*#|#\[Ru\]/);
    // (beside one written with its bond)
    same('Mo(#N)(N)', 'N#[Mo]#N');
    // (a long label is read at once)
    const from = performance.now();
    read(`Fe${'(N)'.repeat(4000)}`);
    expect(performance.now() - from).toBeLessThan(3000);
    // (osmium(VII); the osmiamate ion's osmium(VIII): Greenwood and Earnshaw, chapter 25)
    expect(count('Os(N)(O)Cl2')).toEqual([7, 15, '1 N X3, 1 O X2, 2 Cl X']);
    expect(count('[OsO3(N)]-')).toEqual([8, 18, '3 O X2, 1 N X3']);
    // (between two metals it has a single bond to each)
    for (const x of ['(TPP)Fe(N)Fe(TPP)', 'Fe(TPP)(N)(Co(TPP))', 'Os(N)(Cl5Os)']) expect(read(x).smiles, x).not.toMatch(/\[N\]#|#\[N\]/);
  });
});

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
});

describe('Electron Count', () => {
  it('reads HfOhfac2 and HfOacac2 as an oxide and two ligands', () => {
    expect(count('HfOhfac2')).toEqual([4, 12, '1 O X2, 2 hfac LX']);
    expect(count('HfOacac2')).toEqual([4, 12, '1 O X2, 2 acac LX']);
  });
  it('counts O2 on a metal of the main groups as a peroxide, whatever the charge', () => {
    expect(count('[Al(O2)Cl2]-')).toEqual([3, 8, '1 O2 X2, 2 Cl X']);
    expect(count('Al(O2)Cl2', -1)).toEqual(count('[Al(O2)Cl2]-'));
  });
  it('counts O2 with a charge set by hand as with that charge typed', () => {
    for (const [plain, typed, q] of [['Zn(O2)(NH3)4', '[Zn(O2)(NH3)4]2+', 2], ['Co(O2)(CN)5', '[Co(O2)(CN)5]3-', -3]] as const) expect(count(plain, q)?.slice(0, 3), plain).toEqual(count(typed));
  });
});

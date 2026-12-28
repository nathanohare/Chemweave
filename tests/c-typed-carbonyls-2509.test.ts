// @vitest-environment jsdom
//
// Coordinators #2509: structures of metal complexes typed with ligands that have no brackets of their own, or with several oxides. The
// chemistry engine (RDKit) compares each label with a SMILES written out by hand from what the formula says: each ligand on the metal, a
// neutral one (CO, PPh3, pyridine, ammonia) as a whole molecule beside it, as Chemweave writes a lone pair's bond to a metal. Sources of the
// compounds: Vaska's complex IrCl(CO)(PPh3)2, RhH(CO)(PPh3)3 and OsO4(py), Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997,
// chapters 26 (the first two) and 25; MoO3(NH3)3-type adducts and MoO2(OSiR3)2, chapter 23; methyltrioxorhenium and ReO3(OSiMe3), chapter 24.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { countElectrons } from '../src/chem/electrons';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => { const m = RDKit.get_mol(s); if (!m) return null; const out = m.get_smiles(); m.delete(); return out; };
const label = (text: string) => { const doc = new Doc(); let id = 0; doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; }); return { doc, id }; };
const read = (text: string): string | null => { const { doc, id } = label(text); return canon(toMolfile(doc, [id]).molblock); };
const same = (text: string, smiles: string) => { expect(canon(smiles), smiles).not.toBeNull(); expect(read(text), text).toBe(canon(smiles)); };

const CO = '[C-]#[O+]', PPH3 = 'P(c1ccccc1)(c1ccccc1)c1ccccc1', PY = 'c1ccncc1';

describe('a metal complex with ligands typed without brackets', () => {
  it('has the phosphines after a CO on the metal', () => {
    same('IrClCO(PPh3)2', `Cl[Ir].${CO}.${PPH3}.${PPH3}`);
    same('RhHCO(PPh3)3', `[RhH].${CO}.${PPH3}.${PPH3}.${PPH3}`);
    same('NiCO(PPh3)3', `[Ni].${CO}.${PPH3}.${PPH3}.${PPH3}`);
    for (const [bare, whole] of [['HRhCO(PPh3)3', 'HRh(CO)(PPh3)3'], ['ClRhCO(PPh3)2', 'ClRh(CO)(PPh3)2'], ['CpFeHCO(PPh3)', 'CpFeH(CO)(PPh3)'], ['CpRuCO(PPh3)Cl', 'CpRu(CO)(PPh3)Cl'], ['Ru(O2CMe)2CO(PPh3)2', 'Ru(O2CMe)2(CO)(PPh3)2'], ['[CpRuCO(PPh3)2]+', '[CpRu(CO)(PPh3)2]+']]) expect(read(bare), bare).toBe(read(whole));
    // (an acyl and a carbamoyl are as they were: one group with their CO; no source needed: the formula written out)
    expect(read('Pd(PPh3)2CO(Me)')).toContain('C[C](=O)[Pd]');
    expect(read('PdCO(NMe2)Cl')).toContain('CN(C)[C](=O)');
  });
  it('has a named phosphine or carbene and a phosphite after a CO on the metal', () => {
    for (const [bare, whole] of [['IrClCO(BINAP)', 'IrCl(CO)(BINAP)'], ['RhHCO(Xantphos)', 'RhH(CO)(Xantphos)'], ['IrClCO(IPr)', 'IrCl(CO)(IPr)'], ['IrClCO(P(OMe)3)2', 'IrCl(CO)(P(OMe)3)2'], ['IrClCO(Me2S)2', 'IrCl(CO)(Me2S)2']]) { expect(read(bare), bare).toBe(read(whole)); expect(read(bare), bare).toContain(CO); }
  });
  it('has a methyl, phenyl or hydride before a carboxylate beside it', () => {
    same('PdMeO2CMe', 'C[Pd]OC(C)=O');
    same('PdPhO2CMe', 'c1ccccc1[Pd]OC(C)=O');
    same('(PPh3)2PdPhO2CMe', `c1ccccc1[Pd]OC(C)=O.${PPH3}.${PPH3}`);
    same('RuHO2CMe(PPh3)3', `[RuH]OC(C)=O.${PPH3}.${PPH3}.${PPH3}`);
  });
  it('has the methoxide of CpMoOCH3', () => {
    // (no source needed: the formula written out)
    expect(read('CpMoOCH3')).toBe(read('CpMo(OMe)'));
    expect(read('CpMoOCH3')).toContain('C[O][Mo]');
  });
});

it('keeps a formyl, a urea and a cation or silyl on an oxide as they were', () => {
  // (no source needed: each the formula written out, the hydrogen or silicon on the atom it is typed after)
  expect(read('PdCO(H)')).toBe(canon('O=C[Pd]'));
  expect(read('(NH2)2CO(H2O)Co')).not.toContain('[Co]N');
  same('RuO4(K)', '[K+].[O-][Ru](=O)(=O)=O');
  same('ReO3(SiMe3)', 'O=[Re](=O)O[Si](C)(C)C');
  same('ReO3(TMS)', 'O=[Re](=O)O[Si](C)(C)C');
  same('CrO3(H)', 'O=[Cr](=O)O');
});

describe('an oxo complex', () => {
  it('has two to four oxides in brackets each on the metal', () => {
    same('Mo(O)2(OSiMe3)2', 'O=[Mo](=O)(O[Si](C)(C)C)O[Si](C)(C)C');
    same('Os(O)2(O2CMe)2(py)2', `O=[Os](=O)(OC(C)=O)OC(C)=O.${PY}.${PY}`);
  });
  it('has the ligands after three or four oxides on the metal', () => {
    same('OsO4(py)', `O=[Os](=O)(=O)=O.${PY}`);
    same('OsO4(NEt3)', 'O=[Os](=O)(=O)=O.CCN(CC)CC');
    same('MoO3(NH3)3', 'O=[Mo](=O)=O.N.N.N');
    same('ReO3(OSiMe3)', 'O=[Re](=O)(=O)O[Si](C)(C)C');
    same('ReO3(Me)', 'C[Re](=O)(=O)=O');
    same('[CrO3(Cl)]-', 'O=[Cr-](=O)(=O)Cl');
    // (past the metal's highest state they are not: vanadium has five; no source needed: a structure it must not have)
    for (const text of ['CrO3(Cl)', 'MoO3(OMe)2', 'VO3(OMe)', 'MoHO3(py)', 'CrO3(NO)']) expect([labelGraph(text, 0)!.bonds.filter((b) => b.a === 0 && b.order === 2).length, text]).toEqual([2, text]);
  });
  it('has the ligands so whatever way its charge or a ligand is written', () => {
    const beside = (text: string, charge: number) => { const doc = new Doc(); let id = 0; doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text, charge }).id; }); return canon(toMolfile(doc, [id]).molblock); };
    expect(beside('CrO3(Cl)', -1)).toBe(canon('O=[Cr-](=O)(=O)Cl'));
    expect(beside('MoO3(Cl)2', -2)).toBe(canon('O=[Mo-2](=O)(=O)(Cl)Cl'));
    same('[MoO3(Cl)2]2-', 'O=[Mo-2](=O)(=O)(Cl)Cl');
    same('K[CrO3(Cl)]', '[K+].O=[Cr-](=O)(=O)Cl');
    // (a group's name with a hyphen, a charged carboxylate, and a charge after a halide without brackets)
    const tBuO = 'CC(C)(C)O[Cr-](=O)(=O)=O', benzoate = 'O=C(c1ccccc1)O[Cr-](=O)(=O)=O';
    for (const [text, ion] of [['CrO3(Ot-Bu)', tBuO], ['CrO3(O2CPh)', benzoate]]) {
      expect(beside(text, -1), text).toBe(canon(ion));
      same(`[${text}]-`, ion);
      same(`K[${text}]`, `[K+].${ion}`);
    }
    same('[MoO3(Oi-Pr)2]2-', 'CC(C)O[Mo-2](=O)(=O)(=O)OC(C)C');
    same('[CrO3(py)Cl]-', 'O=[Cr-](=O)(=O)Cl.c1ccncc1');
    same('K[Cr(O)3Cl]', '[K+].O=[Cr-](=O)(=O)Cl');
    // (potassium osmate(VIII), K2[OsO4(OH)2]: Greenwood and Earnshaw, chapter 25)
    same('K2[OsO4(OH)2]', '[K+].[K+].O=[Os-2](=O)(=O)(=O)(O)O');
    same('ReO3(O2CEt)', 'CCC(=O)O[Re](=O)(=O)=O');
    same('ReO3(O2CPh)', 'O=C(O[Re](=O)(=O)=O)c1ccccc1');
    same('OsO4(Me2S)', 'O=[Os](=O)(=O)=O.CSC');
    same('ReO3Cl(py)', `O=[Re](=O)(=O)Cl.${PY}`);
  });
});

it('is counted as before', () => {
  const state = (text: string) => { const { doc, id } = label(text); const [c] = countElectrons(doc, id); return [c.oxidation, c.electrons]; };
  // (iridium(I) with 16 electrons and rhodium(I) with 18: Greenwood and Earnshaw, chapter 26)
  expect(state('IrClCO(PPh3)2')).toEqual([1, 16]);
  expect(state('RhHCO(PPh3)3')).toEqual([1, 18]);
  expect(state('OsO4(py)')).toEqual([8, 18]);
});

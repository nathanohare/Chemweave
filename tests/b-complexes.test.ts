// @vitest-environment jsdom
//
// More labels of metal complexes that were read as another structure or not counted: an alkyl, amide, imide or nitride before its metal,
// alkylidenes, scorpionates, nitrosyls with no brackets, sulfinates after a phosphine, oxides with a methyl, acrylates, and an adduct's charge written ++.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { parseAdduct } from '../src/chem/hrms';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';
import { parseAdduct as siAdduct } from '../src/si/chem';
import { parseHrms } from '../src/si/si-import';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label on its own, or with a methyl on it. */
function drawn(label: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    if (bonds) doc.addBond(doc.addAtom(-20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = (label: string, bonds = 0): string => { const { doc, id } = drawn(label, bonds); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
const saved = (label: string, bonds = 0): string => { const { doc } = drawn(label, bonds); return canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); };
/** The piece of a saved label that holds the metal: its neutral ligands are pieces of their own. */
const onMetal = (label: string, metal: string): string => saved(label).split('.').find((x) => x.includes(metal)) ?? 'none';
/** A label's first count: the metal's oxidation state, its electrons and its ligands. */
const count = (label: string): string => {
  const { doc, id } = drawn(label), m = countElectrons(doc, id)[0];
  return m ? `${m.symbol}(${m.oxidation}) ${m.electrons} ${m.ligands.map((l) => `${l.count}x${l.name}:${l.type}`).sort().join(' ')}`.trim() : 'none';
};

const TP = '[BH-](n1cccn1)(n1cccn1)n1cccn1', formula = (label: string): string => labelTip(label, [])?.formula ?? 'none';

describe('an alkyl, an amide or an imide written before its metal', () => {
  // no source needed: the bonds the label writes, each anion on the metal it stands before
  it.each([
    ['(Me3SiCH2)MgCl', 'C[Si](C)(C)C[Mg]Cl'], ['((Me3Si)2CH)MgBr', 'C[Si](C)(C)C([Mg]Br)[Si](C)(C)C'], ['(tBuN)2WCl2', 'CC(C)(C)N=[W](Cl)(Cl)=NC(C)(C)C'], ['(NtBu)2WCl2', 'CC(C)(C)N=[W](Cl)(Cl)=NC(C)(C)C'],
    ['(PhN)WCl4', 'Cl[W](Cl)(Cl)(Cl)=Nc1ccccc1'], ['(NPh)WCl4', 'Cl[W](Cl)(Cl)(Cl)=Nc1ccccc1'], ['(N)Mo(OtBu)3', 'CC(C)(C)O[Mo](#N)(OC(C)(C)C)OC(C)(C)C'],
  ])('%s', (label, smiles) => { expect(saved(label)).toBe(canonical(smiles)); expect(warned(label)).toBe(''); });
  // no source needed: a lithium's anion and its neutral donor
  it.each([
    ['((Me3Si)2N)Li(THF)', '[Li+].C[Si](C)(C)[N-][Si](C)(C)C.C1CCOC1'], ['(Me3Si)2NLi(THF)', '[Li+].C[Si](C)(C)[N-][Si](C)(C)C.C1CCOC1'], ['(iPr2N)Li(THF)', '[Li+].CC(C)[N-]C(C)C.C1CCOC1'],
    ['((Me3Si)2CH)Li(THF)', '[Li+].C[Si](C)(C)[CH-][Si](C)(C)C.C1CCOC1'], ['((Me3Si)2CH)Li(TMEDA)', '[Li+].C[Si](C)(C)[CH-][Si](C)(C)C.CN(C)CCN(C)C'],
    ['(Me3SiCH2)Li', '[Li+].[CH2-][Si](C)(C)C'], ['(iPr2N)LiTHF', '[Li+].CC(C)[N-]C(C)C.C1CCOC1'],
    ['(PhCH2)Li(TMEDA)', '[Li+].[CH2-]c1ccccc1.CN(C)CCN(C)C'], ['(Ph3C)Li(THF)', '[Li+].[C-](c1ccccc1)(c1ccccc1)c1ccccc1.C1CCOC1'],
  ])('%s', (label, smiles) => { expect(saved(label)).toBe(canonical(smiles)); expect(warned(label)).toBe(''); });
  // no source needed: an amine and an ammonia stay the neutral ligands they are
  it('a neutral ligand before the metal stays one', () => {
    expect(onMetal('(Et2NH)PdCl2', 'Pd')).toBe(canonical('Cl[Pd]Cl'));
    expect(onMetal('(NH3)2PtCl2', 'Pt')).toBe(canonical('Cl[Pt]Cl'));
  });
  // no source needed: an imide is X2 and an alkyl X (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([['(tBuN)2WCl2', 'W(6) 12 2xCl:X 2xNtBu:X2'], ['(Me3SiCH2)MgCl', 'Mg(2) 4 1xCH2SiMe3:X 1xCl:X'], ['(N)Mo(OtBu)3', 'Mo(6) 12 1xN:X3 3xOtBu:X']])('Electron Count of %s', (label, says) => { expect(count(label)).toBe(says); });
});

describe('an alkylidene in brackets with no double bond written', () => {
  // no source needed: the bonds the label writes (R. R. Schrock's alkylidenes: Schrock, Chem. Rev. 2002, 102, 145)
  it.each([
    ['Ta(CHtBu)(CH2tBu)3', 'Ta', 'CC(C)(C)C=[Ta](CC(C)(C)C)(CC(C)(C)C)CC(C)(C)C'], ['(tBuCH)Ta(CH2tBu)3', 'Ta', 'CC(C)(C)C=[Ta](CC(C)(C)C)(CC(C)(C)C)CC(C)(C)C'],
    ['Mo(NPh)(CHtBu)(OtBu)2', 'Mo', 'CC(C)(C)C=[Mo](=Nc1ccccc1)(OC(C)(C)C)OC(C)(C)C'], ['Mo(NPh)(CHCMe2Ph)(OtBu)2', 'Mo', 'CC(C)(c2ccccc2)C=[Mo](=Nc1ccccc1)(OC(C)(C)C)OC(C)(C)C'],
    ['RuCl2(PCy3)2(CHPh)', 'Ru', 'Cl[Ru](Cl)=Cc1ccccc1'], ['(PhCH)RuCl2(PCy3)2', 'Ru', 'Cl[Ru](Cl)=Cc1ccccc1'], ['Cp2Ta(CH2)Me', 'Ta', 'C[Ta](=C)(C1C=CC=C1)C1C=CC=C1'], ['Cp2Ta(CH3)(CH2)', 'Ta', 'C[Ta](=C)(C1C=CC=C1)C1C=CC=C1'],
    ['Mo(NPh)(CHtBu)(OTf)2(dme)', 'Mo', 'CC(C)(C)C=[Mo](=Nc1ccccc1)(OS(=O)(=O)C(F)(F)F)OS(=O)(=O)C(F)(F)F'], ['Os(CHtBu)2(CH2tBu)2', 'Os', 'CC(C)(C)C=[Os](=CC(C)(C)C)(CC(C)(C)C)CC(C)(C)C'], ['(PhCH)2RuCl2', 'Ru', 'Cl[Ru](Cl)(=Cc1ccccc1)=Cc1ccccc1'], ['RuBr2(PCy3)2(CHPh)', 'Ru', 'Br[Ru](Br)=Cc1ccccc1'], ['Cr(CO)5(CHOMe)', 'Cr', 'COC=[Cr]'],
  ])('%s', (label, metal, smiles) => { expect(onMetal(label, metal)).toBe(canonical(smiles)); expect(warned(label)).toBe(''); });
  // no source needed: the atoms the label writes, added up
  it('(PhCH)RuCl2(PCy3)2 has no hydrogen more than (CHPh)', () => { expect(formula('(PhCH)RuCl2(PCy3)2')).toBe(formula('(CHPh)RuCl2(PCy3)2')); });
  // no source needed: the group whose double bond is written, or that has too few hydrogens, has it
  it.each([
    ['Ta(CH2tBu)3(CHPh)', 'Ta', 'CC(C)(C)C[Ta](=Cc1ccccc1)(CC(C)(C)C)CC(C)(C)C'], ['Ta(CH2Ph)3(CHtBu)', 'Ta', 'CC(C)(C)C=[Ta](Cc1ccccc1)(Cc1ccccc1)Cc1ccccc1'],
    ['Cp2Ta(CH2Ph)(=CHtBu)', 'Ta', 'CC(C)(C)C=[Ta](Cc1ccccc1)(C1C=CC=C1)C1C=CC=C1'], ['TaEt3(CHPh)', 'Ta', 'CC[Ta](=Cc1ccccc1)(CC)CC'],
    ['PdCH2C(=CHPh)Me', 'Pd', 'CC(=Cc1ccccc1)C[Pd]'], ['Pd(Me)CH2C(=CH2)Ph', 'Pd', 'C=C(C[Pd]C)c1ccccc1'], ['Me3SnC(=CH2)OEt', 'Sn', 'C=C(OCC)[Sn](C)(C)C'],
  ])('%s has it on that carbon', (label, metal, smiles) => { expect(onMetal(label, metal)).toBe(canonical(smiles)); });
  // no source needed: groups that are alkyls, whatever their hydrogens
  it('an isopropyl, and a CH2 with a phenyl after it, stay alkyls', () => {
    expect(saved('Pd(CHMe2)Cl')).toBe(canonical('CC(C)[Pd]Cl'));
    expect(saved('Pd(CH2)Ph')).toBe(canonical('[Pd]Cc1ccccc1'));
    expect(onMetal('FeCp(CO)2(CHMe)OMe', 'Fe')).toBe(canonical('COC(C)[Fe]C1C=CC=C1'));
  });
  // no source needed: a zirconocene has two bonds to give, not three (as Cp2Zr(CHPh)2 in tests/outside-mediums-2849.test.ts)
  it('Cp2Zr(CHMe)Cl has no alkylidene, nor a chlorine on its carbon', () => { expect(saved('Cp2Zr(CHMe)Cl')).toBe('*'); });
  // no source needed: an alkylidene is X2 (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([['Os(CHtBu)2(CH2tBu)2', 'Os(6) 14 2xCH2tBu:X 2xCHtBu:X2'], ['Ta(CHtBu)(CH2tBu)3', 'Ta(5) 10 1xCHtBu:X2 3xCH2tBu:X'], ['Mo(NPh)(CHtBu)(OtBu)2', 'Mo(6) 12 1xCHtBu:X2 1xNPh:X2 2xOtBu:X']])('Electron Count of %s', (label, says) => { expect(count(label)).toBe(says); });
});

describe('a scorpionate on a metal', () => {
  // no source needed: the borate's minus and the metal's plus, a neutral complex (S. Trofimenko, Chem. Rev. 1993, 93, 943)
  it.each([['KTp', `[K+].${TP}`], ['TpZnCl', `Cl[Zn+].${TP}`], ['KTpMo(CO)3', `[K+].[Mo].[C-]#[O+].[C-]#[O+].[C-]#[O+].${TP}`]])('%s is neutral', (label, smiles) => {
    expect(saved(label)).toBe(canonical(smiles));
    expect(formula(label)).not.toMatch(/[−+]$/);
  });
  // no source needed: 18 electrons in both (Trofimenko, as above)
  it.each([['Tp*Re(CO)3', 'Re(1) 18 1xTp*:L2X 3xCO:L'], ['TpRuCl(PPh3)2', 'Ru(2) 18 1xCl:X 1xTp:L2X 2xPPh3:L']])('Electron Count of %s', (label, says) => { expect(count(label)).toBe(says); });
});

describe('a ligand with no brackets of its own', () => {
  // no source needed: the bonds the label writes
  it.each([
    ['CoNO(CO)3', 'Co', 'O=N[Co]'], ['RuNOCl3(PPh3)2', 'Ru', 'O=N[Ru](Cl)(Cl)Cl'], ['RuNOH(PPh3)3', 'Ru', 'O=N[RuH]'], ['CpReNO(CO)Me', 'Re', 'O=N[Re](C)C1C=CC=C1'], ['CoNO(dppe)2', 'Co', 'O=N[Co]'],
    ['PdPPh3SO2Me', 'Pd', 'CS(=O)(=O)[Pd]'], ['PdPPh3SO3H', 'Pd', 'OS(=O)(=O)[Pd]'], ['PdPPh2MeSO3Me', 'Pd', 'CS(=O)(=O)O[Pd]'], ['PdPPh3SO2NMe2', 'Pd', 'CN(C)S(=O)(=O)[Pd]'], ['PdPtBu3SO2Me', 'Pd', 'CS(=O)(=O)[Pd]'],
    ['ReO3Me(py)', 'Re', 'C[Re](=O)(=O)=O'], ['NbO3Me(py)', 'Nb', 'CO[Nb](=O)=O'], ['OsO4py', 'Os', 'O=[Os](=O)(=O)=O'], ['CrO3py2', 'Cr', 'O=[Cr](=O)=O'], ['MoO3py2', 'Mo', 'O=[Mo](=O)=O'],
    ['PdO2CCH=CH2', 'Pd', 'C=CC(=O)O[Pd]'], ['PdO2CCMe=CH2', 'Pd', 'C=C(C)C(=O)O[Pd]'], ['CuOCOC≡CH', 'Cu', 'C#CC(=O)O[Cu]'], ['ClPdO2CCH=CH2', 'Pd', 'C=CC(=O)O[Pd]Cl'],
    ['PdO2CCH2Cl', 'Pd', 'ClCC(=O)O[Pd]'], ['PdO2CCHCl2', 'Pd', 'ClC(Cl)C(=O)O[Pd]'], ['PdO2CCH2OMe', 'Pd', 'COCC(=O)O[Pd]'],
  ])('%s', (label, metal, smiles) => { expect(onMetal(label, metal)).toBe(canonical(smiles)); expect(warned(label)).toBe(''); });
  // no source needed: a methylcyclopentadienyl, C6H7, with three CO, added up; 18 electrons (R. H. Crabtree, The Organometallic Chemistry of the Transition Metals, on CpMn(CO)3)
  it("Cp'Mn(CO)3 is read as Cp′Mn(CO)3", () => { expect(formula("Cp'Mn(CO)3")).toBe('C9H7MnO3'); expect(count("Cp'Mn(CO)3")).toBe('Mn(1) 18 1xCp′:L2X 3xCO:L'); expect(count("(Cp')2ZrCl2")).toBe(count('Cp′2ZrCl2')); });
  // no source needed: an acrylate and a methacrylate are esters on a carbon
  it.each([['O2CCH=CH2', 'COC(=O)C=C'], ['O2CC≡CH', 'COC(=O)C#C'], ['O2CC(Me)=CH2', 'COC(=O)C(C)=C']])('%s on a carbon', (label, smiles) => { expect(saved(label, 1)).toBe(canonical(smiles)); expect(warned(label, 1)).toBe(''); });
  // no source needed: which atom joins
  it('CH3O− joins by its oxygen, as MeO− does', () => { expect(warned('CH3O−', 1)).toBe(warned('MeO−', 1).replaceAll('MeO', 'CH3O')); });
});

describe('Electron Count of a group that ends in a donor', () => {
  // no source needed: one alkyl is one X, and sulfur dioxide by its S an L (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([
    ['PdCH2OMe', 'Pd(1) 11 1xCH2OMe:X'], ['PdCH2NMe2', 'Pd(1) 11 1xCH2NMe2:X'], ['PdCH2SPh', 'Pd(1) 11 1xCH2SPh:X'], ['PdCH2PPh2', 'Pd(1) 11 1xCH2PPh2:X'], ['PdCH2CH2OMe', 'Pd(1) 11 1xCH2CH2OMe:X'], ['PdCH2SiMe2OMe', 'Pd(1) 11 1xCH2SiMe2OMe:X'],
    ['Pd(CH2)Ph', 'Pd(1) 11 1xCH2Ph:X'], ['PtCpMe3', 'Pt(4) 18 1xCp:L2X 3xMe:X'], ['Fe(CO)4SO2', 'Fe(0) 18 1xSO2:L 4xCO:L'],
  ])('%s', (label, says) => { expect(count(label)).toBe(says); });
});

describe('a ring, a borate or an acrylate beside other ligands', () => {
  // no source needed: a carbonyl is on the iron, whichever side of it the label has it
  it("Cp'(CO)2FeI is Cp'Fe(CO)2I", () => { expect(saved("Cp'(CO)2FeI")).toBe(saved("Cp'Fe(CO)2I")); expect(count("Cp'(CO)2FeI")).toMatch(/^Fe\(2\) 18 .*2xCO:L/); });
  // no source needed: a ferrocenylphosphine has no charge, so the ruthenium is as in TpRuCl(dppe)
  it.each(['TpRuCl(dppf)', 'TpRu(dppf)Cl'])('%s is ruthenium(II)', (label) => { expect(count(label)).toMatch(/^Ru\(2\) 18 /); expect(formula(label)).not.toMatch(/[−-]$/); });
  // no source needed: the acid is on the metal by its oxygen
  it.each([['IPrCuO2CCH=CH2', 'Cu', 'C=CC(=O)O[Cu]'], ['Ph3PAuO2CCH=CH2', 'Au', 'C=CC(=O)O[Au]'], ['(PPh3)AuO2CCH=CH2', 'Au', 'C=CC(=O)O[Au]']])('%s holds an acrylate', (label, metal, smiles) => { expect(onMetal(label, metal)).toBe(canonical(smiles)); });
});

describe('an adduct with its charge written as signs', () => {
  // no source needed: which charge the text writes
  it.each([['[M+2H]++', 2], ['[M+2H]⁺⁺', 2], ['[M-2H]--', -2], ['[M+2H]²+', 2], ['[M+H]+', 1], ['[M-H]-', -1]])('%s', (text, z) => { expect(parseAdduct(text).z).toBe(z); expect(siAdduct(text).charge).toBe(z); });
  // no source needed: what the sentence says
  it('is read from an HRMS sentence, as it is printed', () => { expect(parseHrms('HRMS (ESI) m/z: [M+2H]++ Calcd for C10H16N2 83.0730; Found 83.0732')[0].adduct).toBe('[M+2H]++'); });
});

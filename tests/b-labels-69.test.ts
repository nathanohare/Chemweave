// @vitest-environment jsdom
//
// Labels of complexes and salts typed without brackets or in an order of their own: carboxylates, carbonyls and cyanides beside other ligands, dioxo
// complexes, phosphonates, onium salts of perruthenate, germylenes, and Electron Count with its halides first.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { oneBondSmiles } from '../src/chem/expand';
import { labelGraph } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { ionCharge } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with a charge beside it, on its own, on methyls (a number) or on a metal (its symbol's atomic number, negative). */
function drawn(label: string, charge = 0, on = 0): { doc: Doc; id: number; metal: number } {
  const doc = new Doc();
  let metal = -1;
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (on < 0) { metal = doc.addAtom(-20, 0, -on).id; doc.addBond(metal, l); }
    for (let k = 0; k < on; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id, metal: metal < 0 ? id : metal };
}
const warned = (label: string, charge = 0, on = 0): string => { const { doc, id } = drawn(label, charge, on); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
const saved = (label: string, charge = 0, on = 0): string => { const { doc } = drawn(label, charge, on); return canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); };
/** The first metal's oxidation state, its electrons and its ligands. */
const count = (label: string, charge = 0, on = 0): string => {
  const { doc, metal } = drawn(label, charge, on), m = countElectrons(doc, metal)[0];
  return m ? `${m.symbol}(${m.oxidation}) ${m.electrons} ${m.ligands.map((l) => `${l.count}x${l.name}:${l.type}`).sort().join(' ')}`.trim() : 'none';
};
const reads = (label: string, smiles: string, charge = 0, on = 0) => { expect(saved(label, charge, on)).toBe(canonical(smiles)); expect(warned(label, charge, on)).toBe(''); };
const same = (label: string, full: string) => {
  expect(saved(label)).toBe(saved(full));
  expect(saved(label)).not.toBe('refused');
  expect(warned(label)).toBe('');
  expect(count(label)).toBe(count(full));
};

describe('ligands with no brackets', () => {
  // no source needed: the same complex with each of its ligands in brackets
  it.each([['PdO2CMeNCMe', 'Pd(OAc)(NCMe)'], ['PdO2CMeCN', 'Pd(OAc)(CN)'], ['PdO2CMePPh3Cl', 'Pd(OAc)(PPh3)Cl'], ['PdO2CMePtBu3', 'Pd(OAc)(PtBu3)'], ['PdO2CMePPh2Cl', 'Pd(OAc)(PPh2Cl)'],
    ['PdO2CMeO(Me)', 'Pd(OAc)(OMe)'], ['PdiPrO2CMe', 'Pd(iPr)(OAc)'], ['PdBnO2CMe', 'Pd(Bn)(OAc)'], ['PdMeO2CtBu', 'PdMe(O2CtBu)'], ['PdMeO2CMeCl', 'PdMe(OAc)Cl'],
    ['CpRuHO2CMe(PPh3)', 'CpRuH(OAc)(PPh3)'], ['RhClHO2CMe(PPh3)2', 'RhClH(OAc)(PPh3)2']])('%s has its carboxylate on the metal', (label, full) => { same(label, full); });
  // no source needed: the same with the metal's hydride in brackets
  it('a hydride is before the carboxylate of (PPh3)3RuHO2CMe', () => { expect(saved('(PPh3)3RuHO2CMe')).toBe(saved('RuH(OAc)(PPh3)3')); expect(saved('(PPh3)3RuHO2CMe')).toContain('CC(=O)'); });
  // no source needed: a carbonyl beside an alkyl
  it.each([['RhMeCO(PPh3)2', 'RhMe(CO)(PPh3)2'], ['PdMeCO(PPh3)Cl', 'PdMe(CO)(PPh3)Cl'], ['IrCF3CO(PPh3)2', 'Ir(CF3)(CO)(PPh3)2'], ['RhMeCO(dppe)', 'RhMe(CO)(dppe)'], ['PdBnCO(PPh3)2Cl', 'Pd(Bn)(CO)(PPh3)2Cl'], ['PdClMeCO(PPh3)', 'PdClMe(CO)(PPh3)'], ['IrMeCO(PiPr3)2', 'IrMe(CO)(PiPr3)2'], ['CpFeMeCO(PPh3)', 'CpFeMe(CO)(PPh3)'], ['RhMeCO(AsPh3)2', 'RhMe(CO)(AsPh3)2']])('%s has a carbonyl', (label, full) => { same(label, full); });
  // no source needed: the ligand's S on the metal, a silyloxide, a named diphosphine, a ketone and an acid
  it.each([['ClAuSPPh3', 'Au(SPPh3)Cl'], ['PdSPPh3', 'Pd(SPPh3)'], ['PdOSiMe2Cl', 'Pd(OSiMe2Cl)'], ['PdOSiMe2H', 'Pd(OSiMe2H)'], ['PdPPh2(C2H4)PPh2Cl2', 'Pd(dppe)Cl2'], ['PdPPh2(CH2)2PPh2Cl2', 'Pd(dppe)Cl2'], ['PtPPh2CH2PPh2Cl2', 'Pt(dppm)Cl2'],
    ['PdPPh2C2H4PPh2Cl2', 'Pd(dppe)Cl2'], ['PdPPh2(CH2)3PPh2(OAc)2', 'Pd(dppp)(OAc)2'], ['PdPCy2CH2CH2PCy2Cl2', 'Pd(dcpe)Cl2'], ['PtPEt2CH2CH2PEt2Cl2', 'Pt(depe)Cl2'], ['PdPPh2(CH2)5PPh2Cl2', 'Pd(PPh2(CH2)5PPh2)Cl2'],
    ['AuSPPh3Cl', 'Au(SPPh3)Cl'], ['PdSPPh3Cl2', 'Pd(SPPh3)Cl2'], ['PdCl2(HO2CPh)2', 'PdCl2(O=C(OH)Ph)2'], ['PdCl2(OC(Me)Ph)', 'PdCl2(O=C(Me)Ph)'], ['PdCl2(HO2CMe)2', 'PdCl2(HOAc)2'], ['PdNCH', 'Pd(NCH)']])('%s is read by its ligands', (label, full) => { same(label, full); });
  // no source needed: with no halide on the metal the brackets may be an alkoxide short of a hydrogen
  it('Ti(OC(Me)Ph)4 keeps its warning', () => { expect(warned('Ti(OC(Me)Ph)4')).toContain('hydrogens'); });
  // no source needed: a cyanide joined by its carbon, and lithium cyanocuprate, LiCu(CN)
  it.each([['NCPdNC', 'N#C[Pd]C#N'], ['NCCuLi', '[Li+].N#C[Cu-]'], ['CuCNLi', '[Li+].N#C[Cu-]']])('%s is a cyanide', (label, smiles) => { reads(label, smiles); });
  // no source needed: a chloroacetate from its other oxygen
  it.each([['Na(OOCCH2Cl)', '[Na+].O=C([O-])CCl'], ['OOCCH2Cl', 'COC(=O)CCl']])('%s is a chloroacetate', (label, smiles) => { reads(label, smiles, 0, label.startsWith('O') ? 1 : 0); });
  it('esters and acetates are as before', () => {
    // no source needed: spellings that were right
    expect(saved('MeO2CMe')).toBe(canonical('COC(C)=O'));
    expect(saved('PdO2CMe')).toBe(canonical('CC(=O)O[Pd]'));
    expect(saved('CpPtBu2')).toBe(canonical('CC(C)(C)P(C1C=CC=C1)C(C)(C)C'));
  });
});

describe('oxides', () => {
  // no source needed: each oxygen on the metal, with one group that takes one place
  it.each([['(PPh3)2RuO2Cl2', 'RuO2Cl2(PPh3)2'], ['CpRe(O)3', 'CpReO3'], ['CpMoO2OMe', 'MoO2(OMe)(Cp)'], ['CpMo(O)2(OSiMe3)', 'MoO2(OSiMe3)(Cp)'], ['(PPh3)2Mo(O)2(OSiMe3)2', 'MoO2(OSiMe3)2(PPh3)2'], ['Mn(O)3Cl', 'MnO3Cl'], ['CpMoOC2H5', 'CpMo(OC2H5)'], ['CpMoO2OCH3', 'MoO2(OCH3)(Cp)'], ['(PPh3)2RuO2I2', 'RuO2I2(PPh3)2']])('%s has its oxides on the metal', (label, full) => { same(label, full); });
  // no source needed: a rhenium(VII) or molybdenum(VI) trioxide with a carboxylate or an alkoxide, not a peroxide
  it.each([['ReO3(OBz)', 'O=[Re](=O)(=O)OC(=O)c1ccccc1'], ['ReO3(O2CC6H5)', 'O=[Re](=O)(=O)OC(=O)c1ccccc1'], ['ReO3(OPiv)', 'O=[Re](=O)(=O)OC(=O)C(C)(C)C'], ['ReO3(O2Ct-Bu)', 'O=[Re](=O)(=O)OC(=O)C(C)(C)C'], ['ReO3(OCMe3)', 'O=[Re](=O)(=O)OC(C)(C)C'],
    ['ReO3(OSiMe2t-Bu)', 'O=[Re](=O)(=O)O[Si](C)(C)C(C)(C)C'], ['[MoO3(OBz)]-', 'O=[Mo-](=O)(=O)OC(=O)c1ccccc1']])('%s is no peroxide', (label, smiles) => { reads(label, smiles); });
  // no source needed: a halogen that ends on an oxygen, or two of them, is said
  it.each([['CrO3Cl', 0], ['CrO3(Cl)', 0], ['CpNbO2Cl', 0], ['CrO3F', 0], ['CrO3Cl2', 0], ['(PPh3)2RuO2Cl', 0], ['CrO3Cl', 1], ['Mn(O)3Cl', 1]])('%s with %i bonds has a warning, not a silent hypochlorite', (label, on) => { expect(warned(label, 0, on)).toContain('a halogen is joined to one of its oxygens'); });
  it.each(['CrO2Cl2', '[CrO3Cl]-', 'VOCl3', 'Pd(OCl)2', 'Pd(OClO3)2', 'MnO3F'])('%s has none', (label) => { expect(warned(label)).toBe(''); });
});

describe('salts and acids', () => {
  // no source needed: a phosphonate with two charges, and its metal
  it.each([['Na2O3PMe', '[Na+].[Na+].CP(=O)([O-])[O-]'], ['Na2PO3Me', '[Na+].[Na+].CP(=O)([O-])[O-]'], ['MePO3Na2', '[Na+].[Na+].CP(=O)([O-])[O-]'], ['Na2O3PC6H5', '[Na+].[Na+].O=P([O-])([O-])c1ccccc1'], ['(MePO3)Ca', '[Ca+2].CP(=O)([O-])[O-]'], ['Ca(O3PMe)', '[Ca+2].CP(=O)([O-])[O-]']])('%s is a phosphonate', (label, smiles) => { reads(label, smiles); });
  // no source needed: the phosphinate and the carboxylates with their metal first
  it.each([['(EtOPhPO2)2Zn', 'Zn(O2PPh(OEt))2'], ['(PhHPO2)2Ca', 'Ca(O2PHPh)2'], ['(Me2NCO2)MgCl', 'Mg(O2CNMe2)Cl'], ['(NCCH2CO2)2Ca', 'Ca(O2CCH2CN)2'], ['NCCH2CO2ZnCl', 'Zn(O2CCH2CN)Cl']])('%s is read as from its metal', (label, full) => { same(label, full); });
  // tetrapropylammonium perruthenate is C12H28N+ RuO4−: Ley, Norman, Griffith and Marsden, Synthesis 1994, 639
  it.each([['NPr4RuO4', 'CCC[N+](CCC)(CCC)CCC.[O-][Ru](=O)(=O)=O'], ['Pr4NRuO4', 'CCC[N+](CCC)(CCC)CCC.[O-][Ru](=O)(=O)=O'], ['PPh4ReO4', 'c1ccccc1[P+](c1ccccc1)(c1ccccc1)c1ccccc1.[O-][Re](=O)(=O)=O'], ['RuO4(NBu4)', 'CCCC[N+](CCCC)(CCCC)CCCC.[O-][Ru](=O)(=O)=O'], ['ReO4(NH4)', '[NH4+].[O-][Re](=O)(=O)=O'], ['[NPr4][RuO4]', 'CCC[N+](CCC)(CCC)CCC.[O-][Ru](=O)(=O)=O']])('%s is a salt', (label, smiles) => { reads(label, smiles); });
  // no source needed: the metal's state is seven, with four oxides and one minus
  it.each([['ReO4(NH4)', 'Re(7)'], ['MnO4(NBu4)', 'Mn(7)'], ['[NPr4]RuO4', 'Ru(7)']])('%s is counted as a salt', (label, state) => { expect(count(label).startsWith(state)).toBe(true); });
  // no source needed: ammonium acetate and malonate, sodium acetate
  it.each([['NH4Ac', '[NH4+].CC(=O)[O-]'], ['CH3CO2−NH4+', '[NH4+].CC(=O)[O-]'], ['CH3CO2−Na+', '[Na+].CC(=O)[O-]'], ['CH2(CO2NH4)2', '[NH4+].[NH4+].O=C([O-])CC(=O)[O-]']])('%s is a salt of the acid', (label, smiles) => { reads(label, smiles); });
  // no source needed: as with a raised dot, HAuCl4·3H2O
  it.each([['HAuCl4(H2O)3', 'HAuCl4·3H2O'], ['HAuCl4(H2O)', 'HAuCl4·H2O'], ['(HAuCl4)', 'HAuCl4']])('%s has no hydride', (label, full) => { same(label, full); });
  // no source needed: the acid with its two protons apart
  it('H2PtCl6(H2O)6 has no hydride', () => { expect(saved('H2PtCl6(H2O)6')).toBe(saved('H2PtCl6·6H2O')); expect(saved('H2PtCl6(H2O)6')).toContain('[H+].[H+]'); });
  // no source needed: silyl nitrates by an O, and a diphosphine
  it.each([['Me3SiNO3', 'C[Si](C)(C)O[N+](=O)[O-]'], ['Me3GeNO3', 'C[Ge](C)(C)O[N+](=O)[O-]'], ['PtBu2(C2H4)PtBu2', 'CC(C)(C)P(CCP(C(C)(C)C)C(C)(C)C)C(C)(C)C'], ['PtBu2CH2CH2PtBu2', 'CC(C)(C)P(CCP(C(C)(C)C)C(C)(C)C)C(C)(C)C']])('%s is read', (label, smiles) => { reads(label, smiles); });
  it.each(['MeSiNO3', 'Me2SiNO3', 'HPdCl4(H2O)2', 'H2PtBr6(H2O)6'])('%s keeps its warning', (label) => { expect(warned(label)).not.toBe(''); });
  // no source needed: a phenoxide and its solvent
  it('KOC6F5(THF) is read', () => { reads('KOC6F5(THF)', '[K+].[O-]c1c(F)c(F)c(F)c(F)c1F.C1CCOC1'); });
  it.each(['NaOC5H3Me2', 'NaOC5H4Me', 'NaOC6F5Me', 'NaOC6D5Me'])('%s is not read as a chain or with a group too many', (label) => { expect(warned(label)).toContain('can\'t be read'); });
});

describe('two halves, germylenes and counts', () => {
  // no source needed: each half as it is on its own
  // (dirhodium and dichromium tetraacetate have a bond between their metals: Cotton, Murillo and Walton, Multiple Bonds Between Metal Atoms, 3rd ed., 2005, chapters 1 and 12)
  it.each(['Rh', 'Cr', 'Mo'])('%s acetate typed as two halves keeps the bond between its metals', (metal) => {
    const z = { Rh: 45, Cr: 24, Mo: 42 }[metal];
    for (const label of [`[${metal}(OAc)2]2`, `(${metal}(OAc)2)2`, `${metal}2(OAc)4`]) {
      const g = labelGraph(label, 0)!;
      expect([label, g.bonds.some((b) => g.atoms[b.a].z === z && g.atoms[b.b].z === z)]).toEqual([label, true]);
    }
  });
  it.each([['[RuCl2(p-cymene)]2', 'RuCl2(p-cymene)'], ['[Pd(OAc)2]2', 'Pd(OAc)2'], ['[Pd(O2CCF3)2]2', 'Pd(O2CCF3)2'], ['[Cu(OAc)2]2', 'Cu(OAc)2']])('%s is two halves', (label, half) => { expect(warned(label)).toBe(''); expect(saved(label)).toBe(canonical(`${saved(half)}.${saved(half)}`)); });
  // germanium(II) and tin(II) amides and alkyls have two groups and no hydrogen: Davidson, Harris and Lappert, J. Chem. Soc., Dalton Trans. 1976, 2268
  it.each([['((Me3Si)2N)2Ge', 'C[Si](C)(C)N([Ge]N([Si](C)(C)C)[Si](C)(C)C)[Si](C)(C)C'], ['((Me3Si)2CH)2Ge', 'C[Si](C)(C)C([Ge]C([Si](C)(C)C)[Si](C)(C)C)[Si](C)(C)C'], ['Ge(NMe2)2', 'CN(C)[Ge]N(C)C'], ['Ge(OtBu)2', 'CC(C)(C)O[Ge]OC(C)(C)C']])('%s has no hydrogens on its germanium', (label, smiles) => { reads(label, smiles); });
  // Cp2TiCl2 has 16 electrons and Ti(IV); (dppf)PdCl2 16 and Pd(II): Elschenbroich, Organometallics, 3rd ed., the 18-electron rule and its exceptions
  it.each([['Cl2TiCp2', 'Ti(4) 16'], ['Cl2ZrCp2', 'Zr(4) 16'], ['Cl2Pddppf', 'Pd(2) 16'], ['Cl2Nidppp', 'Ni(2) 16'], ['((Me3Si)2N)2Sn', 'Sn(2) 6']])('%s is counted', (label, start) => { expect(count(label).startsWith(start)).toBe(true); });
});

describe('diphosphines, scorpionates, carbenes and charges', () => {
  // no source needed: the ligand's own structure, as its text says it
  it.each([['PdPtBu2CH2PtBu2Cl2', 1], ['Pd(PtBu2CH2PtBu2)Cl2', 1], ['Pd(PtBu2(CH2)3PtBu2)Cl2', 3], ['Pd(tBu2PCH2PtBu2)Cl2', 1], ['Pd(tBu2PCH2CH2PtBu2)Cl2', 2], ['Pd(tBu2P(CH2)3PtBu2)Cl2', 3], ['(tBu2PCH2PtBu2)PdCl2', 1]])('%s has a diphosphine and no platinum', (label, n) => {
    reads(label, `Cl[Pd]Cl.CC(C)(C)P(${'C'.repeat(n)}P(C(C)(C)C)C(C)(C)C)C(C)(C)C`);
  });
  // no source needed: the ligand's own structure, as its text says it
  it.each([['(PtBu2CH2PtBu2)PdCl2', 'Pd(tBu2PCH2PtBu2)Cl2'], ['(PtBu2CH2CH2PtBu2)PtCl2', 'Pt(dtbpe)Cl2'], ['(PtBu2CH2PtBu2)Pd(OAc)2', 'Pd(tBu2PCH2PtBu2)(OAc)2'], ['Me2Pd(PtBu2CH2PtBu2)', 'Pd(tBu2PCH2PtBu2)Me2'],
    ['(OAc)2Pd(PtBu2CH2CH2PtBu2)', 'Pd(OAc)2(dtbpe)'], ['PhPd(PtBu2CH2CH2PtBu2)Br', 'Pd(dtbpe)PhBr'], ['(cod)Ni(PtBu2CH2CH2PtBu2)', 'Ni(cod)(dtbpe)'], ['Cp(PtBu2CH2CH2PtBu2)RuCl', 'CpRu(dtbpe)Cl'],
    ['[(PtBu2CH2CH2PtBu2)Rh(cod)]BF4', '[Rh(cod)(dtbpe)]BF4']])('%s is %s', (label, named) => { same(label, named); });
  // no source needed: a platinum or nickel would be a metal that the ligand does not have
  it.each(['H2Pd(PtBu2(CH2)3PtBu2)', '(AuCl)2(PtBu2CH2PtBu2)', '(PtBu2CH2CH2PPh2)PdCl2', '(PtBu2CH2C6H4CH2PtBu2)PdCl2', 'SnCl2(PtBu2CH2CH2PtBu2)', '(NiPr2CH2CH2NiPr2)PdCl2'])('%s has no platinum or nickel in its ligand', (label) => {
    expect(saved(label)).not.toMatch(/Pt|Ni/);
    expect(saved(label)).toMatch(/P\(|N\(/);
  });
  // two electrons from each phosphorus or nitrogen: C. Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006
  it.each(['(dtbpe)PdCl2', '(depe)PdCl2', '(dippe)PdCl2', '(tBu2PCH2CH2PtBu2)PdCl2', '(PEt2CH2CH2PEt2)PdCl2', '(iPr2PCH2PiPr2)PdCl2', '(PtBu2CH2PtBu2)PdCl2', '(OAc)2Pd(dppe)', 'Pd(PPh2CH2CH2NMe2)Cl2', '[(dtbpe)PdCl2]'])('%s is a palladium(II) with 16 electrons', (label) => {
    expect(count(label).startsWith('Pd(2) 16')).toBe(true);
  });
  // no source needed: the names of the same ligands
  it.each([['Pd(Ph2PCH2PPh2)Cl2', 'Pd(dppm)Cl2'], ['[Rh(Ph2PCH2CH2PPh2)2]BF4', '[Rh(dppe)2]BF4'], ['Pd(Cy2PCH2CH2PCy2)Cl2', 'Pd(dcpe)Cl2']])('%s is %s', (label, named) => { same(label, named); });
  // no source needed: a platinum with two butyls stays one
  it('PtBu2(PPh3)2 is a platinum', () => { expect(saved('PtBu2(PPh3)2')).toContain('[Pt]'); });
  // no source needed: the same salt with no brackets, and hydridotris(pyrazolyl)borate beside a cation
  it('scorpionate salts in square brackets are read', () => {
    expect(saved('K[TpMo(CO)3]')).toBe(saved('KTpMo(CO)3'));
    for (const label of ['K[TpMo(CO)3]', 'Na[TpMo(CO)3]', 'K[Tp*Mo(CO)3]', '[TpRu(MeCN)3]PF6', '[Et4N][TpW(CO)3]']) { expect(warned(label)).toBe(''); expect(saved(label)).toMatch(/\[BH-\]/); }
  });
  // no source needed: the same carbene with it beside the metal
  it.each([['RuCl2(PCy3)2(=CPh2)', 'Ru(=CPh2)Cl2(PCy3)2'], ['W(CO)5(=CPh2)', 'W(=CPh2)(CO)5'], ['(CO)5W(=CPh2)', 'W(=CPh2)(CO)5'], ['Cr(CO)5(=C(OMe)Ph)', 'Cr(=C(OMe)Ph)(CO)5']])('%s is %s', (label, full) => { same(label, full); });
  // no source needed: titanium(IV), as Cp′2TiCl2
  it("Cl2TiCp'2 is counted", () => { expect(count("Cl2TiCp'2")).toBe(count("Cp'2TiCl2")); });
  // no source needed: a sulfonic acid is a stronger acid than a phosphine
  it('a − beside PPh2C6H4SO3 is on its sulfonate', () => { reads('PPh2C6H4SO3', 'c1ccccc1P(c1ccccc1)c1ccc(cc1)S(=O)(=O)[O-]', -1); expect(saved('PPh2C6H4SO3', -1, -46)).toContain('[O-]'); });
  it('a salt with both charges typed is neutral', () => {
    for (const label of ['CH3CO2−Na+', 'CH3CO2−NH4+', 'CH3CO2Na']) { const { doc, id } = drawn(label); expect([label, ionCharge(doc.atoms.get(id)!, doc)]).toEqual([label, 0]); }
    const { doc, id } = drawn('NMe4+'); expect(ionCharge(doc.atoms.get(id)!, doc)).toBe(1);
  });
  // no source needed: the + on the ammonium's nitrogen
  it.each(['N3CH2CH2NH3', 'N3CH2CH2NMe3', 'O2NCH2CH2NH3', 'N3C6H4NH3', 'CH(NO2)CH2NMe3'])('Expand Label puts the + of %s on its ammonium', (label) => {
    const { doc, id } = drawn(label, 1), out = oneBondSmiles(doc, doc.atoms.get(id)!)!;
    expect(canonical(out)).toMatch(/\[NH3\+\]|\[N\+\]\(C\)|C\[N\+\]\(/);
    expect(canonical(out)).not.toBe('refused');
  });
});

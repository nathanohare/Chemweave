// @vitest-environment jsdom
//
// Labels of ions, salts, solvates and groups that were not read, or were read as another structure: a charge typed first, a hydrate with a full stop,
// salts of trityl and other cations, peracids, groups typed carbonyl last, and carbonyls written before their metal.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label on its own, or with one or two methyls on it. */
function drawn(label: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = (label: string, bonds = 0): string => { const { doc, id } = drawn(label, bonds); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
const saved = (label: string, bonds = 0): string => { const { doc } = drawn(label, bonds); return canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); };
const formula = (label: string): string => labelTip(label, [])?.formula ?? 'none';
/** A label's first count: the metal's oxidation state, its electrons and its ligands. */
const count = (label: string): string => {
  const { doc, id } = drawn(label), m = countElectrons(doc, id)[0];
  return m ? `${m.symbol}(${m.oxidation}) ${m.electrons} ${m.ligands.map((l) => `${l.count}x${l.name}:${l.type}`).sort().join(' ')}`.trim() : 'none';
};
const F20 = 'c1c(F)c(F)c(F)c(F)c1F', TRITYL = '[C+](c1ccccc1)(c1ccccc1)c1ccccc1', BARF20 = `[B-](${F20})(${F20})(${F20})${F20}`;
const reads = (label: string, smiles: string, bonds = 0) => { expect(saved(label, bonds)).toBe(canonical(smiles)); expect(warned(label, bonds)).toBe(''); };

describe('a charge typed before its group', () => {
  // no source needed: the same group as with its charge typed last
  it.each([['⁻O2C', 'CC(=O)[O-]'], ['-O2C', 'CC(=O)[O-]'], ['⁻O', 'C[O-]'], ['⁻O3S', 'CS(=O)(=O)[O-]'], ['⁺NHMe2', 'C[NH+](C)C'], ['+H3N', 'C[NH3+]'], ['⁺Me3N', 'C[N+](C)(C)C'], ['⁺Ph3P', 'C[P+](c1ccccc1)(c1ccccc1)c1ccccc1']])('%s on a bond', (label, smiles) => { reads(label, smiles, 1); });
  // no source needed: the ion each names
  it.each([['⁻OH', '[OH-]'], ['⁺NH4', '[NH4+]'], ['⁻BF4', 'F[B-](F)(F)F'], ['Ca+2', '[Ca+2]'], ['Fe+3', '[Fe+3]'], ['Na+1', '[Na+]'], ['⁻NO3', '[O-][N+](=O)[O-]'], ['⁻NO2', 'O=N[O-]'], ['⁻O2CMe', 'CC(=O)[O-]']])('%s alone', (label, smiles) => { reads(label, smiles); });
  // no source needed: a hyphen before a group is a bond, not a charge
  it('a hyphen before OMe is no charge', () => { expect(saved('-OMe', 1)).not.toContain('O-'); });
});

describe('a hydrate or solvate typed with a full stop', () => {
  // no source needed: the two compounds the label names, as with a raised dot
  it.each([['CuSO4.5H2O', 'CuSO4·5H2O'], ['Et3N.HCl', 'Et3N·HCl'], ['Pd2(dba)3.CHCl3', 'Pd2(dba)3·CHCl3'], ['TBAF.3H2O', 'TBAF·3H2O'], ['[Ru(bpy)3]Cl2.6H2O', '[Ru(bpy)3]Cl2·6H2O'], ['H[AuCl4].3H2O', 'H[AuCl4]·3H2O'], ['BF3.Et2O', 'BF3·Et2O']])('%s is %s', (typed, dotted) => {
    expect(saved(typed)).toBe(saved(dotted));
    expect(warned(typed)).toBe('');
    expect(formula(typed)).toBe(formula(dotted));
  });
  // copper(II) sulfate pentahydrate, CuH10O9S: PubChem CID 24463, https://pubchem.ncbi.nlm.nih.gov/compound/24463
  it('CuSO4.5H2O has five waters', () => { expect(formula('CuSO4.5H2O')).toBe('CuH10O9S'); });
  // no source needed: a figure's or a number's name, a decimal, and two atoms or groups with a stop between them are no compounds
  it.each(['Fig.S1', 'No.A1', 'CuI.0.5H2O', 'Pt.C', 'Ph.Me', 'NH2.HCl', 'CH2.Cl', 'CO2H.H2O'])('%s stays unread', (label) => { expect(formula(label)).toBe('none'); });
  // no source needed: an adduct with a full stop keeps its bond
  it('BF3.OEt2 stays bonded', () => { reads('BF3.OEt2', 'CC[O+](CC)[B-](F)(F)F'); });
  // no source needed: glyme is 1,2-dimethoxyethane, COCCOC, and binds by both oxygens
  it.each(['NiCl2·glyme', 'NiCl2.glyme', 'NiCl2·DME', 'NiCl2(glyme)'])('%s', (label) => { reads(label, 'Cl[Ni]Cl.COCCOC'); expect(count(label)).toMatch(/^Ni\(2\) 16 1x(?:dme|glyme):L2 2xCl:X$/); });
  // no source needed: hydrogen chloride and phosphorus trichloride are no metal halides
  it('HCl·DME stays side by side', () => { reads('HCl·DME', 'Cl.COCCOC'); expect(formula('PCl3·dme')).toBe('none'); });
  // no source needed: diglyme is COCCOCCOC
  it('NiBr2·diglyme', () => { reads('NiBr2·diglyme', 'Br[Ni]Br.COCCOCCOC'); });
});

describe('salts of cations written first', () => {
  // no source needed: the two ions each label names
  it.each([
    ['Ph3CBF4', `${TRITYL}.F[B-](F)(F)F`], ['[Ph3C]PF6', `${TRITYL}.F[P-](F)(F)(F)(F)F`], ['NOBF4', 'N#[O+].F[B-](F)(F)F'], ['NO2BF4', 'O=[N+]=O.F[B-](F)(F)F'], ['Me3OBF4', 'C[O+](C)C.F[B-](F)(F)F'], ['[Me3O][BF4]', 'C[O+](C)C.F[B-](F)(F)F'],
    ['[Ph3C][B(C6F5)4]', `${TRITYL}.${BARF20}`], ['[PhNMe2H][B(C6F5)4]', `C[NH+](C)c1ccccc1.${BARF20}`], ['[Cu(MeCN)4][B(C6F5)4]', `[Cu+].CC#N.CC#N.CC#N.CC#N.${BARF20}`], ['[Cu(MeCN)4]B(C6F5)4', `[Cu+].CC#N.CC#N.CC#N.CC#N.${BARF20}`],
    ['[Ph3P]2N+', '[N+](=P(c1ccccc1)(c1ccccc1)c1ccccc1)=P(c1ccccc1)(c1ccccc1)c1ccccc1'], ['K[IO3]', '[K+].[O-][I+2]([O-])[O-]'],
  ])('%s', (label, smiles) => { reads(label, smiles); });
  // no source needed: the bonds the label writes
  it('[Me3Si]2NLi', () => { reads('[Me3Si]2NLi', 'C[Si](C)(C)N([Li])[Si](C)(C)C'); });
});

describe('groups typed in another order', () => {
  // no source needed: the group each names, on a methyl
  it.each([
    ['CO3H', 'CC(=O)OO'], ['HO3C', 'CC(=O)OO'], ['CO3tBu', 'CC(=O)OOC(C)(C)C'], ['C(OMe)(=O)', 'CC(=O)OC'], ['C(Me)(=O)', 'CC(C)=O'], ['P(OEt)2(=O)', 'CP(=O)(OCC)OCC'], ['S(Me)(=O)2', 'CS(C)(=O)=O'],
    ['N(=O)2', 'C[N+](=O)[O-]'], ['N(=O)=O', 'C[N+](=O)[O-]'], ['I(=O)2', 'CI(=O)=O'], ['H2NC(=NH)NH', 'CNC(N)=N'], ['cPr', 'CC1CC1'], ['c-Hex', 'CC1CCCCC1'], ['cPent', 'CC1CCCC1'], ['OcHex', 'COC1CCCCC1'], ['cBu', 'CC1CCC1'],
  ])('%s', (label, smiles) => { reads(label, smiles, 1); });
  // no source needed: the whole molecule each names
  it.each([
    ['MeCO3H', 'CC(=O)OO'], ['PhCO3tBu', 'O=C(OOC(C)(C)C)c1ccccc1'], ['OHC-Ph', 'O=Cc1ccccc1'], ['Ph-CHO', 'O=Cc1ccccc1'], ['Me-OH', 'CO'], ['HO2CcHex', 'OC(=O)C1CCCCC1'], ['PhI(OOCMe)2', 'CC(=O)OI(OC(C)=O)c1ccccc1'], ['PhI(OOCCF3)2', 'O=C(OI(OC(=O)C(F)(F)F)c1ccccc1)C(F)(F)F'],
    ['m-ClC6H4CO3H', 'O=C(OO)c1cccc(Cl)c1'], ['O2NC6H4CO3H', 'O=C(OO)c1ccc([N+](=O)[O-])cc1'], ['HCOOD', '[2H]OC=O'], ['Me3SnOOCMe', 'CC(=O)O[Sn](C)(C)C'], ['DOOCH', '[2H]OC=O'], ['D2SO4', '[2H]OS(=O)(=O)O[2H]'], ['C5D5N', '[2H]c1nc([2H])c([2H])c([2H])c1[2H]'], ['C4D8O', '[2H]C1([2H])OC([2H])([2H])C([2H])([2H])C1([2H])[2H]'], ['C7D8', '[2H]c1c([2H])c([2H])c(C([2H])([2H])[2H])c([2H])c1[2H]'],
  ])('%s', (label, smiles) => { reads(label, smiles); });
});

describe('ligands and groups beside a metal', () => {
  // no source needed: the ligands each label writes, as with the metal first; the electrons are each ligand's (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([
    ['(acac)(CO)2Rh', 'Rh(acac)(CO)2', 'Rh(1) 16 1xacac:LX 2xCO:L'], ['(CO)(PPh3)2(Cl)Rh', 'RhCl(CO)(PPh3)2', 'Rh(1) 16 1xCO:L 1xCl:X 2xPPh3:L'],
    ['(CO)2(acac)Rh', 'Rh(CO)2(acac)', 'Rh(1) 16 1xacac:LX 2xCO:L'], ['(CO)2(Cp)FeI', 'FeI(Cp)(CO)2', 'Fe(2) 18 1xCp:L2X 1xI:X 2xCO:L'], ['(CO)3(Cp)MoH', 'MoH(Cp)(CO)3', 'Mo(2) 18 1xCp:L2X 1xH:X 3xCO:L'], ['(CO)3(Cp)Mo', 'Mo(Cp)(CO)3', 'Mo(1) 17 1xCp:L2X 3xCO:L'],
  ])('%s', (label, first, says) => { expect(saved(label)).toBe(saved(first)); expect(saved(label)).not.toBe('refused'); expect(warned(label)).toBe(''); expect(formula(label)).toBe(formula(first)); expect(count(label)).toBe(says); });
  // no source needed: one carbonyl with no count and a methyl is an acetyl, as before; (I) may be an oxidation state
  it('an acyl stays one, and a Roman numeral is no iodide', () => { expect(saved('(CO)(Me)Pd')).toBe(canonical('CC(=O)[Pd]')); expect(count('(CO)2(acac)Rh(I)')).toBe('none'); });
  // no source needed: the phosphine is P(tBu)(Me)(CH2Ph)
  it('ClAuPtBuMeBn', () => { reads('ClAuPtBuMeBn', 'Cl[Au].CP(Cc1ccccc1)C(C)(C)C'); });
  // no source needed: the phosphine is P(tBu)(Me)Ph, C11H17P
  it('ClAuPtBuMePh is a gold phosphine, not platinum', () => { reads('ClAuPtBuMePh', 'Cl[Au].CP(c1ccccc1)C(C)(C)C'); });
});

describe('a charge on a ring carbon with its group', () => {
  // no source needed: the ring carbon has the −, as the group has every bond it takes
  it.each([['CNMe2-', 'C[C-](C)N(C)C'], ['COMe-', 'C[C-](C)OC'], ['CCO2Me-', 'C[C-](C)C(=O)OC'], ['CCHO-', 'C[C-](C)C=O'], ['CCD3-', '[2H]C([2H])([2H])[C-](C)C'], ['CSO2Me-', 'C[C-](C)S(C)(=O)=O'], ['CCONH2-', 'C[C-](C)C(N)=O']])('%s', (label, smiles) => { reads(label, smiles, 2); });
  // no source needed: a label with an open bond, or a methylthiolate, still has its warning
  it.each(['CCH2-', 'CNH-', 'CH3S-', 'CCO2H-', 'CCONH-', 'CCH2NH-', 'CCOCH2-', 'CCH=CH-', 'CCHPh-', 'CSO2NH2-', 'CPO3H2-', 'CC6H4NH-', 'CCH2PO2-'])('%s keeps its warning', (label) => { expect(warned(label, 2)).not.toBe(''); });
});

describe('a molecular formula on its own', () => {
  // no source needed: each reads as a chain with more hydrogens than the formula has, and says so
  it.each(['C4H8O', 'C5H10O', 'C4H8S', 'C60'])('%s has a warning', (label) => { expect(warned(label)).toContain('may be read wrongly'); });
  // no source needed: these have the hydrogens they write
  it.each(['C2H6', 'C6H14', 'C6H6', 'C6H5Cl', 'C2H4', 'C5H5N', 'C4H9OH', 'C4H9'])('%s has none', (label) => { expect(warned(label)).toBe(''); });
});

describe('labels that must not be read as something else', () => {
  // no source needed: a group with an open bond is no compound to crystallize with another
  it.each(['NMe2.HCl', 'NHMe.HCl', 'tBu.HCl', 'OEt.HCl', 'C6H5.H2O', 'CO2Me.H2O', 'PPh2.HCl'])('%s stays unread', (label) => { expect(formula(label)).toBe('none'); expect(warned(label)).not.toBe(''); });
  // no source needed: whole molecules, by their names or formulas
  it.each(['py.HCl', 'DMAP.HCl', 'Me2NH.HCl', 'NH2OH.HCl', 'B(OH)3.H2O', 'TsOH.H2O', 'PCy3.HBF4'])('%s is read', (label) => { expect(warned(label)).toBe(''); expect(formula(label)).not.toBe('none'); });
  // no source needed: an acid's hydrogen is on its oxygen or a proton, no hydride
  it.each(['HMnO4', 'HReO4', 'HCrO4-', 'HVO3', 'HFeCl4', 'HCuCl2', 'HAlCl4', 'HSnCl5'])('%s has no hydride', (label) => { expect(count(label)).not.toContain('H:X'); });
  // no source needed: hydrides, as each formula says
  it.each(['HAlCl2', 'HGaCl2', 'HSnCl3', 'HCo(CO)4', 'HRh(CO)(PPh3)3', 'HRuCl(CO)(PPh3)3'])('%s has one', (label) => { expect(count(label)).toContain('1xH:X'); });
  // 18 electrons, the most a carbonyl complex of these metals has: M. L. H. Green, J. Organomet. Chem. 1995, 500, 127
  it.each(['CpMo(CO)3(CHPh)OMe', 'Mn(CO)5(CHPh)OMe', 'CpFe(CO)2(CHMe)Br', 'CpFe(CO)2(CHPh)Ph'])('%s is an alkyl, not a 20-electron alkylidene', (label) => { expect(saved(label)).not.toMatch(/=\[(?:Mo|Mn|Fe)|\[(?:Mo|Mn|Fe)\]\(?=/); });
  it.each(['CpMn(CO)2(CHPh)', 'W(CO)5(CHPh)', 'RuCl2(PCy3)2(CHPh)', 'Cp2Ta(CHPh)Me'])('%s is an alkylidene', (label) => { expect(saved(label)).toMatch(/=\[(?:Mn|W|Ru|Ta)|\[(?:Mn|W|Ru|Ta)\](?:\([^=]*\))*\(?=/); });
  // no source needed: a cation of 18 electrons, its counterion outside the brackets
  it.each([['[CpFe(CO)2(CHPh)]BF4', 'Fe'], ['[CpRu(PPh3)2(CHPh)]PF6', 'Ru'], ['[Cp*Fe(dppe)(CHMe)]PF6', 'Fe'], ['[CpFe(CO)2(CHMe)][BF4]', 'Fe']])('%s is an alkylidene cation and its anion', (label, metal) => {
    expect(saved(label)).toContain(`[${metal}+]`); expect(saved(label)).toMatch(/=\[(?:Fe|Ru)\+\]|\[(?:Fe|Ru)\+\]\(?=/); expect(warned(label)).toBe('');
  });
  // no source needed: one phosphine and one chloride on gold
  it.each(['P(tBu)2Me', 'P(Ph)2Me', 'P(Cy)2Ph', 'P(Ph)Me2'])('ClAu%s has one phosphine', (ligand) => { expect(count(`ClAu${ligand}`)).toBe(`Au(1) 14 1xCl:X 1x${ligand}:L`); });
  // no source needed: azide is N=N=N with a − at its end, and the salt is neutral
  it.each(['KTpCu(N3)', 'KTp*Cu(N3)', 'KTpZn(N3)2'])('%s keeps its azide', (label) => { expect(saved(label)).toContain('[N-]=[N+]='); expect(saved(label)).not.toContain('N=[N+]=N'); expect(formula(label)).not.toMatch(/[+−]$/); });
});

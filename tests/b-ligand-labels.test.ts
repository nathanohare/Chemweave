// @vitest-environment jsdom
//
// Labels of metal complexes that were read as another structure or not counted: an acid's anion with its aryl in brackets, a carbene
// or phosphine before the metal, an oxo written first, acids of complex anions, dioxygen beside water, bipyridines with groups, and an acyl group written C=O.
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

describe('an acid or a phenol on a metal with its group in brackets', () => {
  // no source needed: the bonds the label writes, a sulfonate, a carboxylate or a phenoxide joined by its O
  it.each([
    ['CuSO3(4-MeC6H4)', 'Cc1ccc(S(=O)(=O)O[Cu])cc1'], ['AgSO3(C6H4Me)', 'Cc1ccc(S(=O)(=O)O[Ag])cc1'], ['CuOSO2(4-MeC6H4)', 'Cc1ccc(S(=O)(=O)O[Cu])cc1'], ['CuOSO2(CF3)', 'FC(F)(F)S(=O)(=O)O[Cu]'],
    ['CuO2C(4-MeC6H4)', 'Cc1ccc(C(=O)O[Cu])cc1'], ['CuOCO(4-ClC6H4)', 'Clc1ccc(C(=O)O[Cu])cc1'], ['CuOCO(Ph)', 'O=C(O[Cu])c1ccccc1'], ['CuO(4-MeC6H4)', 'Cc1ccc(O[Cu])cc1'], ['CuS(4-MeC6H4)', 'Cc1ccc(S[Cu])cc1'],
    ['ZnS(n-Bu)', 'CCCCS[Zn]'], ['CuS(i-Pr)', 'CC(C)S[Cu]'], ['CuO(SiMe3)', 'C[Si](C)(C)O[Cu]'], ['CuO2CC6H4Me', 'Cc1ccc(C(=O)O[Cu])cc1'],
    ['PdClO2C(4-MeC6H4)', 'Cc1ccc(C(=O)O[Pd]Cl)cc1'], ['NaSO3(4-MeC6H4)', '[Na+].Cc1ccc(S(=O)(=O)[O-])cc1'],
  ])('%s', (label, smiles) => {
    expect(saved(label)).toBe(canonical(smiles));
    expect(warned(label)).toBe('');
  });
  // no source needed: which labels these are, not what is worked out of them
  it('a sulfite before a phosphine stays a sulfite, and an oxo with an aryl an oxo', () => {
    expect(onMetal('PdSO3(PPh3)2', 'Pd')).toBe(canonical('O=S1O[Pd]O1'));
    expect(onMetal('VO(Ph)', 'V')).toBe(canonical('O=[V]c1ccccc1'));
  });
  // no source needed: one anionic ligand is one X (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127)
  it.each([
    ['CuSO3(4-MeC6H4)', 'Cu(1) 12 1xOSO2(4-MeC6H4):X'], ['CuO2C(4-MeC6H4)', 'Cu(1) 12 1xO2C(4-MeC6H4):X'], ['CuCO2C6H4Me', 'Cu(1) 12 1xCO2C6H4Me:X'], ['CuSC6H4Me', 'Cu(1) 12 1xSC6H4Me:X'],
  ])('Electron Count of %s names it as it is typed', (label, says) => { expect(count(label)).toBe(says); });
});

describe('a thiolate or an ester with its group in brackets', () => {
  // no source needed: n and i belong to the alkyl, not to tin or silicon
  it.each([['IPrCuS(nBu)', 'C31H45CuN2S', 'S(nBu)'], ['(PPh3)AuS(iPr)', 'C21H22AuPS', 'S(iPr)']])('%s holds a thiolate', (label, formula, ligand) => { expect(labelTip(label, [])?.formula.replace(/[₀-₉]/g, (d) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(d)))).toBe(formula); expect(count(label)).toContain(`1x${ligand}:X`); });
  it.each(['Cu(CH2)3CO2Ph', 'Cu(CH2)3S(Me)', 'Cu(CH2)3S(nBu)', 'Cu(CH2)3SO3(4-MeC6H4)', 'Cu(CH2)3O2C(4-MeC6H4)', 'CuCH2CO2(4-MeC6H4)'])('%s is one alkyl on copper(I)', (label) => { expect(count(label)).toMatch(/^Cu\(1\) 12 1x/); });
});

describe('a ligand or an oxo written before the metal', () => {
  // no source needed: the bonds the label writes ((IPr)CuOtBu is made in Mankad, Laitar and Sadighi, Organometallics 2004, 23, 3369)
  it.each([
    ['IPrCuOtBu', 'Cu', 'CC(C)(C)O[Cu]'], ['(IPr)CuOtBu', 'Cu', 'CC(C)(C)O[Cu]'], ['(IMes)AgOAc', 'Ag', 'CC(=O)O[Ag]'], ['XPhosPdOAc', 'Pd', 'CC(=O)O[Pd]'], ['(JohnPhos)AuOTf', 'Au', 'O=S(=O)(O[Au])C(F)(F)F'],
    ['Ph3PAuOAc', 'Au', 'CC(=O)O[Au]'], ['PPh3AuOAc', 'Au', 'CC(=O)O[Au]'], ['(binap)CuOtBu', 'Cu', 'CC(C)(C)O[Cu]'], ['(tBuXPhos)AuOMe', 'Au', 'CO[Au]'], ['(DTBM-SEGPHOS)CuOAc', 'Cu', 'CC(=O)O[Cu]'],
    ['PPh2MeAuOAc', 'Au', 'CC(=O)O[Au]'], ['P(tBu)3AuOAc', 'Au', 'CC(=O)O[Au]'], ['P(OMe)3CuOtBu', 'Cu', 'CC(C)(C)O[Cu]'], ['ItBuCuOtBu', 'Cu', 'CC(C)(C)O[Cu]'], ['ClPdOAc', 'Pd', 'CC(=O)O[Pd]Cl'], ['PhPdOAc', 'Pd', 'CC(=O)O[Pd]c1ccccc1'], ['(dppf)AuOTf', 'Au', 'O=S(=O)(O[Au])C(F)(F)F'],
    ['O=TiSMe2', 'Ti', 'CS[Ti](=O)SC'], ['O=MoOCl2', 'Mo', 'O=[Mo](=O)(Cl)Cl'],
  ])('%s has its alkoxide or acid on the metal by its oxygen', (label, metal, smiles) => {
    expect(onMetal(label, metal)).toBe(canonical(smiles));
    expect(warned(label)).toBe('');
  });
  // no source needed: 1,3-dicyclohexylimidazol-2-ylidene as its name says, beside gold chloride
  it.each(['ICyAuCl', '(ICy)AuCl'])('%s holds the carbene, not an iodide of its group', (label) => { expect(saved(label)).toBe(canonical('[C]1N(C2CCCCC2)C=CN1C1CCCCC1.Cl[Au]')); });
  // no source needed: the bonds the label writes, a benzylidene double bonded to its ruthenium
  it.each(['Ru(PCy3)2Cl2(=CHPh)', 'RuCl2(PCy3)2(=CHPh)', 'RuCl2(=CHPh)(PCy3)2', '(IMes)Cl2Ru(=CHPh)'])('%s has its double bond', (label) => {
    expect(onMetal(label, 'Ru')).toBe(canonical('Cl[Ru](Cl)=Cc1ccccc1'));
    expect(warned(label)).toBe('');
  });
  // The counts by the covalent model: L gives two electrons and X one (M. L. H. Green, J. Organomet. Chem. 1995, 500, 127); gold(I) and copper(I) with two ligands have 14 (Hartwig, Organotransition Metal Chemistry, 2010, chapter 1)
  it.each([
    ['ClAuPPh3', 'Au(1) 14 1xCl:X 1xPPh3:L'], ['IPrAuCl', 'Au(1) 14 1xCl:X 1xIPr:L'], ['(IPr)CuCl', 'Cu(1) 14 1xCl:X 1xIPr:L'], ['IMesCuCl', 'Cu(1) 14 1xCl:X 1xIMes:L'], ['HPtMe(PCy3)2', 'Pt(2) 16 1xH:X 1xMe:X 2xPCy3:L'],
    ['ClAuIPr', 'Au(1) 14 1xCl:X 1xIPr:L'], ['ClAuP(tBu)3', 'Au(1) 14 1xCl:X 1xP(tBu)3:L'], ['(IPr)IPdMe', 'Pd(2) 14 1xI:X 1xIPr:L 1xMe:X'],
    ['dppfPdCl2', 'Pd(2) 16 1xdppf:L2 2xCl:X'], ['O=Pd(PPh3)2', 'Pd(2) 16 1xO:X2 2xPPh3:L'], ['O=TiCl2', 'Ti(4) 8 1xO:X2 2xCl:X'],
  ])('Electron Count reads %s', (label, says) => { expect(count(label)).toBe(says); });
  // no source needed: which labels are no metal's, not what is worked out of them
  it.each(['HNiPr2', 'HPtBu2', 'O=PPh3', 'IPrHCl'])('%s holds no metal to count', (label) => { expect(count(label)).toBe('none'); });
});

describe('a tert-butylphosphine after a metal and its halide', () => {
  // no source needed: a phosphorus with two tert-butyls and the third group the label writes
  it.each([
    ['AuClPtBu2Bu', 'CCCCP(C(C)(C)C)C(C)(C)C'], ['AuClPtBu2nBu', 'CCCCP(C(C)(C)C)C(C)(C)C'], ['AuClPtBu2iPr', 'CC(C)P(C(C)(C)C)C(C)(C)C'], ['AuClPtBuPh2', 'CC(C)(C)P(c1ccccc1)c1ccccc1'], ['PtBuPh2AuCl', 'CC(C)(C)P(c1ccccc1)c1ccccc1'],
  ])('%s holds a phosphine, not platinum', (label, phosphine) => { expect(saved(label)).toBe(canonical(`${phosphine}.Cl[Au]`)); });
  it('and a platinum with two butyls and ligands is one', () => { expect(onMetal('PtBu2(PMe3)2', 'Pt')).toBe(canonical('CCCC[Pt]CCCC')); });
});

describe('an acid of a complex anion', () => {
  // Structures by name in PubChem: tetrachloroauric acid, chloroplatinic acid, tetrafluoroboric acid, fluorosilicic acid, fluoroantimonic acid
  it.each([
    ['H[AuCl4]', '[H+].Cl[Au-](Cl)(Cl)Cl'], ['H2[PtCl6]', '[H+].[H+].Cl[Pt-2](Cl)(Cl)(Cl)(Cl)Cl'], ['H[BF4]', '[H+].F[B-](F)(F)F'], ['H2SiF6', '[H+].[H+].F[Si-2](F)(F)(F)(F)F'], ['HSbF6', '[H+].F[Sb-](F)(F)(F)(F)F'],
  ])('%s is its protons and the anion', (label, smiles) => {
    expect(saved(label)).toBe(canonical(smiles));
    expect(warned(label)).toBe('');
  });
  // no source needed: gold(III) is d8 and platinum(IV) d6, with two electrons from each chloride
  it.each([['HAuCl4', 'Au(3) 16 4xCl:X'], ['H2PtCl6', 'Pt(4) 18 6xCl:X']])('Electron Count of %s has the H beside the complex', (label, says) => { expect(count(label)).toBe(says); });
  // no source needed: texts that are no such acid, or have the wrong number of H for their anion
  it.each(['H[AuCl4]Cl', 'H2[SO4]', 'H[Cl]', 'H[PtCl6]', 'H2[AuCl4]'])('%s is not read', (label) => { expect(warned(label)).toMatch(/can't be read/); });
});

describe('the dioxygen of an iron porphyrin', () => {
  // O2 end-on and neutral on the iron(II) of a porphyrin with a second axial ligand (Collman et al., J. Am. Chem. Soc. 1975, 97, 1427)
  it.each([['Fe(TPP)(H2O)O2', '1xH2O:L'], ['FeTPP(H2O)O2', '1xH2O:L'], ['Fe(TPP)(NH3)O2', '1xNH3:L']])('%s has it beside water or ammonia', (label, other) => {
    expect(count(label)).toBe(`Fe(2) 18 ${other} 1xO2:L 1xTPP:L2X2`);
    expect(saved(label).split('.')).toContain('O=O');
  });
  it.each(['FeTPPO2H', 'Fe(TPP)O2H', 'Fe(TPP)(H2O)O2H'])('%s, a hydroperoxide, has no warning of oxygens joined', (label) => { expect(warned(label)).toBe(''); });
});

describe('a bipyridine with two groups', () => {
  // no source needed: three of them leave no place for a chloride, as three dmbpy do (18 electrons with six N)
  it.each(["Ru(4,4'-Me2bpy)3Cl2", "Ru(4,4'-tBu2bpy)3Cl2"])('%s has its chlorides beside it', (label) => { expect(saved(label).match(/\[Cl-\]/g)).toHaveLength(2); });
  it("4,4'-tBu2bpy drawn on palladium gives its two pairs, as dtbbpy does", () => {
    const drawnOn = (label: string): string => {
      const doc = new Doc();
      const pd = doc.edit('Draw', () => { const m = doc.addAtom(0, 0, 46).id; doc.addBond(m, doc.addAtom(20, 0, 6, { label }).id); return m; });
      const c = countElectrons(doc, pd)[0]!;
      return `${c.oxidation} ${c.electrons} ${c.ligands.map((l) => l.type).join()}`;
    };
    expect(drawnOn("4,4'-tBu2bpy")).toBe('0 14 L2');
    expect(drawnOn('dtbbpy')).toBe('0 14 L2');
  });
  // no source needed: a bipyridine gives two pairs, whatever is on its rings
  it.each(["Pd(4,4'-(MeO)2bpy)Cl2", "Pd(5,5'-Me2bpy)Cl2", 'Pd(4,7-Ph2phen)Cl2'])('Electron Count of %s is palladium(II)', (label) => { expect(count(label)).toMatch(/^Pd\(2\) 16 .*:L2/); });
  // 4,4'-di-tert-butyl- and 4,4'-dimethyl-2,2'-bipyridine by name in PubChem
  it.each([["Pd(4,4'-tBu2bpy)Cl2", 'CC(C)(C)c1ccnc(-c2cc(C(C)(C)C)ccn2)c1'], ["Pd(4,4'-(tBu)2bpy)Cl2", 'CC(C)(C)c1ccnc(-c2cc(C(C)(C)C)ccn2)c1'], ["Pd(4,4'-Me2bpy)Cl2", 'Cc1ccnc(-c2cc(C)ccn2)c1']])('%s has its structure', (label, ligand) => {
    expect(saved(label)).toBe(canonical(`${ligand}.Cl[Pd]Cl`));
  });
  it('PtBu2bpy is platinum with two butyls', () => { expect(onMetal('PtBu2bpy', 'Pt')).toBe(canonical('CCCC[Pt]CCCC')); });
  it.each(['Pd(Me2bpy)Cl2', 'Me2bpyPdCl2'])('%s, with no positions, is said not to be read', (label) => { expect(warned(label)).toMatch(/can't be read/); });
});

describe('an acyl group with its double bond written last', () => {
  // no source needed: the bonds the label writes, joined by the carbon of its C=O, with a methyl on it
  it.each([
    ['CH3C=O', 'CC(C)=O'], ['MeC=O', 'CC(C)=O'], ['PhC=O', 'CC(=O)c1ccccc1'], ['O2NCH2C=O', 'CC(=O)C[N+](=O)[O-]'], ['NO2CH2C=O', 'CC(=O)C[N+](=O)[O-]'], ['MeO2CCH2C=O', 'COC(=O)CC(C)=O'], ['H2NCH2C=O', 'CC(=O)CN'], ['MeOC=O', 'COC(C)=O'],
  ])('%s on a bond is joined by its C', (label, smiles) => {
    expect(saved(label, 1)).toBe(canonical(smiles));
    expect(warned(label, 1)).toBe('');
  });
  // no source needed: a chain with room for the bond at its start keeps its place
  it('CH2CH2C=O is still a chain from its first carbon', () => { expect(saved('CH2CH2C=O', 1)).toBe(canonical('CCCC=O')); });
  it('the formula is that of the group', () => { expect(labelTip('CH3C=O', [])?.formula).toBe(labelTip('CH3C(=O)', [])?.formula); });
});

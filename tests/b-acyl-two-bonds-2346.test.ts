// @vitest-environment jsdom
//
// A label with a halide, aryl or alkoxide written before its metal and ligands after it, ClPd(PPh3)2: joined by the metal.
// An acyl group's label with two bonds, COPh or PhCO: its carbon has no bond left for its C=O, so it is marked, not saved as an ether.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { inPlaceSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { formulaFromJson } from '../src/chem/formula';
import { labelTip } from '../src/chem/label-tip';
import { splitCharge } from '../src/chem/species';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with methyls on it. */
function drawn(label: string, bonds: number, charge = 0, metal?: 1 | 2): { doc: Doc; id: number } {
  const doc = new Doc();
  const at = [[-20, 0], [20, 0], [0, 20]];
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(at[k][0], at[k][1], 6).id, l);
    if (metal) doc.addBond(doc.addAtom(0, -20, 46).id, l).order = metal;
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

describe('an acyl label with more bonds than it has', () => {
  it.each(['COPh', 'PhCO', 'C6H5CO', 'C6D5CO', 'COCH3', 'COEt', 'tBuCO', 'COCF3', 'COCl', 'CON', 'CSPh', 'CSNH2'])('%s with two bonds is marked', (label) => {
    expect(warned(drawn(label, 2))).toContain('has 5 bonds');
    // no source needed: an acyl or thioacyl carbon with two more bonds has five, which is no structure
    expect(saved(drawn(label, 2))).toBe('refused');
  });
  it('CON with three bonds is an amide with too many on its carbon, not C(ON)', () => {
    expect(warned(drawn('CON', 3))).toContain('has 6 bonds');
  });
  it('it is marked with a charge beside it, and with a metal on it too', () => {
    for (const charge of [1, -1]) expect(warned(drawn('COPh', 2, charge)), String(charge)).toContain('has 5 bonds');
    expect(warned(drawn('COPh', 2, 0, 1))).toContain('has 5 bonds');
    expect(warned(drawn('COPh', 0, 0, 2))).toContain('has 5 bonds');
    expect(warned(drawn('CO', 0, 0, 2))).toBe('');
    expect(warned(drawn('COPh', 0, 0, 1))).toBe('');
  });
  it('one on a double and a single bond is still drawn out as the ether', () => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const l = doc.addAtom(0, 0, 6, { label: 'COPh' }).id;
      doc.addBond(doc.addAtom(-20, 0, 6).id, l).order = 2;
      doc.addBond(doc.addAtom(20, 0, 6).id, l);
      return l;
    });
    // no source needed: 2-phenoxypropene, and the methyl phenyl ether the label is drawn from
    expect(saved({ doc })).toBe(canonical('C=C(C)Oc1ccccc1'));
    expect(canonical(inPlaceSmiles(doc, doc.atoms.get(id)!) ?? '')).toBe(canonical('COc1ccccc1'));
  });
  // no source needed: acetophenone, N-methylacetamide, methyl acetate, butanone, 2-methoxypropane, propan-2-ol and tert-butyl phenyl ether
  it.each([
    ['COPh', 1, 'CC(=O)c1ccccc1'], ['CONH', 2, 'CNC(C)=O'], ['CO2', 2, 'COC(C)=O'], ['COCH2', 2, 'CCC(C)=O'], ['C(OMe)', 2, 'COC(C)C'],
    ['COH', 2, 'CC(C)O'], ['C(OPh)', 3, 'CC(C)(C)Oc1ccccc1'], ['COPh', 3, 'CC(C)(C)Oc1ccccc1'],
  ] as const)('%s with %d still reads as it did', (label, bonds, smiles) => {
    expect(saved(drawn(label, bonds))).toBe(canonical(smiles));
    // (a C with a hydrogen the label doesn't show says so: CH(OMe) or CHOH)
    expect(warned(drawn(label, bonds))).toMatch(label === 'C(OMe)' || label === 'COH' ? /given hydrogens that it doesn't show/ : /^$/);
  });
});

describe('a thioether label with two bonds', () => {
  it.each(['PhS', 'C6D5S', 'SMe', 'MeS', 'SeMe', 'TePh', 'S(O)Me'])('%s has an odd number of bonds, so it is marked', (label) => {
    expect(warned(drawn(label, 2))).toMatch(/has [35] bonds/);
    expect(warned(drawn(label, 1))).toBe('');
  });
  it('with a plus it is the sulfonium, and a link or a sulfur with nothing on it is as it was', () => {
    // no source needed: trimethylsulfonium, written out
    expect(saved(drawn('SMe', 2, 1))).toBe(canonical('C[S+](C)C'));
    for (const [label, charge] of [['SMe', 1], ['S', 0], ['SCH2', 0], ['SO2', 0], ['SF4', 0]] as const) expect(warned(drawn(label, 2, charge)), label).toBe('');
    // (a thiolate bridging two metals gives one of them a pair)
    expect(warned(drawn('SPh', 0, 0, 2))).toBe('');
  });
});

describe('a metal with a halide or other group written before it and ligands after it', () => {
  const L = '.c1ccc(P(c2ccccc2)c2ccccc2)cc1';
  it.each([
    // no source needed: methylpalladium(II) chloride, phenyl, hydroxide and the others, written out with each phosphine or carbonyl beside the metal
    ['ClPd(PPh3)2', 'C[Pd]Cl' + L + L], ['PhPd(PPh3)2', 'C[Pd]c1ccccc1' + L + L], ['HOPd(PPh3)2', 'C[Pd]O' + L + L], ['MeOPd(PPh3)2', 'C[Pd]OC' + L + L],
    ['CF3Pd(PPh3)2', 'C[Pd]C(F)(F)F' + L + L], ['TfOPd(PPh3)2', 'C[Pd]OS(=O)(=O)C(F)(F)F' + L + L], ['MeSO3Pd(PPh3)2', 'C[Pd]OS(C)(=O)=O' + L + L], ['NCPd(PPh3)2', 'C[Pd]C#N' + L + L],
    ['Cl2Ru(PPh3)2', 'C[Ru](Cl)Cl' + L + L], ['ClRh(PPh3)3', 'C[Rh]Cl' + L + L + L], ['ClAu(PPh3)', 'C[Au]Cl' + L], ['ClAuPPh3', 'C[Au]Cl' + L], ['MeCO2PdPPh3', 'C[Pd]OC(C)=O' + L], ['ClPt(SMe2)2', 'C[Pt]Cl.CSC.CSC'],
    ['CpFe(CO)2', 'C[Fe]C1C=CC=C1.[C-]#[O+].[C-]#[O+]'], ['MeMn(CO)4', 'C[Mn]C.[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+]'],
  ])('%s is joined by the metal', (label, smiles) => {
    expect(saved(drawn(label, 1))).toBe(canonical(smiles));
    expect(warned(drawn(label, 1))).toBe('');
  });
  it.each([
    // no source needed: cyanide, azide, nitro, thiocyanate, formyl, cyanomethyl, aryl, trifluoroacetate, ester and stannyl groups on methylpalladium or methylgold, written out with the phosphine beside the metal
    ['N3Pd(PPh3)2', 'C[Pd]N=[N+]=[N-]' + L + L], ['O2NPd(PPh3)2', 'C[Pd][N+](=O)[O-]' + L + L], ['NCSPd(PPh3)2', 'C[Pd]SC#N' + L + L], ['SCNPd(PPh3)2', 'C[Pd]N=C=S' + L + L],
    ['OCHPd(PPh3)2', 'C[Pd]C=O' + L + L], ['CHOPd(PPh3)2', 'C[Pd]C=O' + L + L], ['NCCH2Pd(PPh3)2', 'C[Pd]CC#N' + L + L], ['4-NCC6H4Pd(PPh3)2Br', 'C[Pd](Br)c1ccc(C#N)cc1' + L + L],
    ['4-O2NC6H4Pd(PPh3)2I', 'C[Pd](I)c1ccc([N+](=O)[O-])cc1' + L + L], ['F3CCO2Pd(PPh3)2', 'C[Pd]OC(=O)C(F)(F)F' + L + L], ['MeO2CPd(PPh3)2', 'C[Pd]C(=O)OC' + L + L], ['Me3SnPd(PPh3)2', 'C[Pd][Sn](C)(C)C' + L + L],
    ['ClAuP(OMe)3', 'C[Au]Cl.COP(OC)OC'], ['ClAuPtBu3', 'C[Au]Cl.CC(C)(C)P(C(C)(C)C)C(C)(C)C'],
  ])('%s keeps the group written first', (label, smiles) => {
    expect(saved(drawn(label, 1))).toBe(canonical(smiles));
    expect(warned(drawn(label, 1))).toBe('');
  });
  it('alone, the group before the metal is the same one', () => {
    // no source needed: cyano-, methoxycarbonyl- and formylpalladium and cyanogold, written out with the phosphine beside the metal
    for (const [label, smiles] of [['NCPd(PPh3)2', '[Pd]C#N' + L + L], ['MeO2CPd(PPh3)2', '[Pd]C(=O)OC' + L + L], ['OCHPd(PPh3)2', '[Pd]C=O' + L + L], ['NCAuPPh3', '[Au]C#N' + L]] as const) {
      expect(saved(drawn(label, 0)), label).toBe(canonical(smiles));
      expect(warned(drawn(label, 0)), label).toBe('');
    }
  });
  it('a chloride counted after the metal, or a π ligand in brackets first, keeps every chloride', () => {
    // no source needed: zirconocene-type and cyclooctadiene platinum dichlorides on a methyl; their chlorides counted
    for (const [label, n] of [['(COD)PtCl2', 2], ['Cp2TiCl2', 2], ['ClPd(PPh3)2Cl', 2]] as const) expect(saved(drawn(label, 1)).split('Cl').length - 1, label).toBe(n);
  });
  it('a hydride and a halide after the metal are both on it, not HCl', () => {
    // no source needed: chloridobis(cyclopentadienyl)hydridozirconium (Schwartz's reagent) and chloridodimethylstannane, written out as sigma-bonded rings
    expect(saved(drawn('Cp2ZrHCl', 0))).toBe(canonical('Cl[ZrH](C1C=CC=C1)C1C=CC=C1'));
    expect(saved(drawn('Cp2ZrHCl', 1))).toBe(canonical('C[ZrH](Cl)(C1C=CC=C1)C1C=CC=C1'));
    expect(saved(drawn('Me2SnHCl', 0))).toBe(canonical('C[SnH](C)Cl'));
  });
  it('a trihalomethyl group written first keeps its acid between two bonds too', () => {
    // no source needed: dimethylpalladium with a trichloroacetate, and methylpalladium with a trifluoropropanoate, written out
    expect(saved(drawn('Cl3CCO2Pd(PPh3)2', 2))).toBe(canonical('C[Pd](C)OC(=O)C(Cl)(Cl)Cl' + L + L));
    expect(saved(drawn('F3CCH2CO2Pd(PPh3)2', 1))).toBe(canonical('C[Pd]OC(=O)CC(F)(F)F' + L + L));
  });
  it('NCC6H4CO2SiMe2 keeps its nitrile, joined by the silicon', () => {
    // no source needed: trimethylsilyl 4-cyanobenzoate and 3-cyanopropanoate, written out
    for (const [label, smiles] of [['NCC6H4CO2SiMe2', 'C[Si](C)(C)OC(=O)c1ccc(C#N)cc1'], ['NC(CH2)2CO2SiMe2', 'C[Si](C)(C)OC(=O)CCC#N']] as const) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
  });
  it('with two bonds, both are to the metal', () => {
    // no source needed: dimethylpalladium with a chloride, written out
    expect(saved(drawn('ClPd(PPh3)2', 2))).toBe(canonical('C[Pd](C)Cl' + L + L));
  });
  it('one that reads from its first atom is joined by it still', () => {
    // no source needed: ethyl- and methoxypalladium chloride and butylzinc chloride, written out
    for (const [label, smiles] of [['CH2Pd(PPh3)2Cl', 'CC[Pd]Cl' + L + L], ['OPd(PPh3)2Cl', 'CO[Pd]Cl' + L + L], ['ClZn(CH2)3', 'CCCC[Zn]Cl']] as const) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
  });
});

describe('a metal ion typed with its ligands first', () => {
  it.each([
    // Formulas by hand from the names; the ions are in Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.: tris(2,2'-bipyridine)ruthenium(2+) (ch. 25),
    // tetraamminecopper(2+) (ch. 28), hexaaquairon(3+) and tetracarbonylferrate(2−) (ch. 25); the first two are bis(triphenylphosphine)- and bis(acetonitrile)palladium(2+)
    ['(PPh3)2Pd2+', 'C36H30P2Pd 2+'], ['(MeCN)2Pd2+', 'C4H6N2Pd 2+'], ['(bpy)3Ru2+', 'C30H24N6Ru 2+'], ['(NH3)4Cu2+', 'CuH12N4 2+'], ['(H2O)6Fe3+', 'FeH12O6 3+'], ['Cp2Zr2+', 'C10H10Zr 2+'],
    ['(CO)4Fe2−', 'C4FeO4 2−'], ['(PPh3)2(CO)Pd2+', 'C37H30OP2Pd 2+'], ['(PtBu3)2Pd2+', 'C24H54P2Pd 2+'], ['(H2O)6Mg2+', 'H12MgO6 2+'],
  ])('%s is one metal with its charge', (label, formula) => {
    const doc = drawn(label, 0).doc, id = [...doc.atoms.keys()][0];
    expect(labelTip(label, [0])?.formula).toBe(formula);
    const m = RDKit.get_mol(toMolfile(doc, [id]).molblock);
    try { expect(formulaFromJson(m.get_json()).charge).toBe(Number(formula.slice(-2, -1)) * (formula.endsWith('−') ? -1 : 1)); } finally { m.delete(); }
  });
  it.each([
    // no source needed: the charge typed, and the d count it leaves the metal (group number less oxidation state)
    ['(PPh3)2Pd2+', 2, 8], ['(bpy)3Ru2+', 2, 6], ['(NH3)4Cu2+', 2, 9], ['(H2O)6Fe3+', 3, 5], ['Cp2Zr2+', 2, 0], ['(CO)4Fe2−', -2, 10], ['(CO)5Mn−', -1, 8],
  ])('%s is counted with its ligands and charge', (label, charge, d) => {
    const doc = drawn(label, 0).doc, count = countElectrons(doc, [...doc.atoms.keys()][0])[0];
    expect([count.charge, count.dn, count.notes]).toEqual([charge, d, []]);
  });
  it('an alkali metal keeps its one charge', () => {
    // no source needed: lithium with four THF, C4H8O each, and the charge typed
    expect(labelTip('(THF)4Li+', [0])?.formula).toBe('C16H32LiO4+');
  });
  it('a metal with a count of its own, or in a cluster, keeps it', () => {
    // no source needed: atoms counted in the label
    expect(labelTip('Pd2(PPh3)2+', [0])?.formula).toMatch(/Pd2\+$/);
    expect(labelTip('(PPh3)2Pd2Cl2', [0])?.formula).toContain('Pd2');
    expect(labelTip('(CO)9Co3+', [0])?.formula).toContain('Co3');
    expect(labelTip('(CO)9(CMe)Co3+', [1])?.formula).toContain('Co3');
    expect(labelTip('Cp2(CO)4Fe2+', [1])?.formula).toContain('Fe2');
    expect(labelTip('(PPh3)2Pd12+', [0])?.formula).toContain('Pd12');
    // (four acetates bridge two metals)
    expect(labelTip('(OAc)4Rh2+', [0])?.formula).toContain('Rh2');
    expect(splitCharge('(PPh3)2Pd₂⁺')).toEqual({ body: '(PPh3)2Pd2', charge: 1 });
  });
});

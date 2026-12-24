// @vitest-environment jsdom
//
// Labels: an acyloxy group written first on silicon, phosphorus, sulfur or a metal, a thiol or thioether in brackets inside a label,
// tri-tert-butylphosphonium, whole oxide ions on a bond, metal salts and hydroxide ions typed as one label, and an acid's − on a label alone.
// SMILES are the compounds' names written out.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with its charge, on a methyl or alone. */
function drawn(label: string, charge = 0, alone = false): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (!alone) doc.addBond(doc.addAtom(-20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const tip = ({ doc, id }: { doc: Doc; id: number }): string | undefined => { const a = doc.atoms.get(id)!; return labelTip(a.label!, labelTipBonds(doc, a), a.group, undefined, a.charge)?.smiles; };

describe('an acyloxy group written first', () => {
  // no source needed: trimethylsilyl acetate, benzoate, trifluoroacetate and formate, and the acetates of the group named, written out
  it.each([
    ['MeCO2SiMe2', 'CC(=O)O[Si](C)(C)C'], ['AcOSiMe2', 'CC(=O)O[Si](C)(C)C'], ['PhCO2SiMe2', 'O=C(c1ccccc1)O[Si](C)(C)C'],
    ['CF3CO2SiMe2', 'O=C(C(F)(F)F)O[Si](C)(C)C'], ['CH3CO2SiMe2', 'CC(=O)O[Si](C)(C)C'], ['HCO2SiMe2', 'O=CO[Si](C)(C)C'], ['MeOCO2SiMe2', 'COC(=O)O[Si](C)(C)C'],
    ['MeCO2PPh', 'CC(=O)OP(C)c1ccccc1'], ['MeCO2S', 'CC(=O)OSC'], ['MeCO2Pd', 'CC(=O)O[Pd]C'],
  ])('%s is joined by the atom after it', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it.each([
    // no source needed: methylpalladium(II) acetate and its bis(triphenylphosphine) complex and the others, written out with each phosphine or carbonyl beside the metal
    ['MeCO2PdCl', 'CC(=O)O[Pd](C)Cl'], ['MeCO2Pd(PPh3)2', 'C[Pd]OC(C)=O.c1ccc(P(c2ccccc2)c2ccccc2)cc1.c1ccc(P(c2ccccc2)c2ccccc2)cc1'], ['AcOPd(PPh3)2', 'C[Pd]OC(C)=O.c1ccc(P(c2ccccc2)c2ccccc2)cc1.c1ccc(P(c2ccccc2)c2ccccc2)cc1'],
    ['MeCO2Pd(PPh3)Cl', 'CC(=O)O[Pd](C)Cl.c1ccc(P(c2ccccc2)c2ccccc2)cc1'], ['MeCO2Rh(CO)2', 'C[Rh]OC(C)=O.[C-]#[O+].[C-]#[O+]'], ['NO2CH2CO2SiMe2', 'C[Si](C)(C)OC(=O)C[N+](=O)[O-]'],
    // no source needed: trimethylsilyl cyanoacetate, azidoacetate, cyanoformate and N-methylcarbamate, written out
    ['NCCH2CO2SiMe2', 'C[Si](C)(C)OC(=O)CC#N'], ['N3CH2CO2SiMe2', 'C[Si](C)(C)OC(=O)CN=[N+]=[N-]'], ['NCCO2SiMe2', 'C[Si](C)(C)OC(=O)C#N'], ['NHCO2SiMe3', 'CNC(=O)O[Si](C)(C)C'],
  ])('%s, with ligands on its metal or a nitro first, is joined by the atom after it', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('one that has no bond left is marked', () => {
    for (const label of ['MeCO2SiMe3', 'AcOSiMe3', 'MeCO2PPh2', 'MeCO2PPh3', 'MeCO2PO']) expect(warned(drawn(label)), label).toContain("can't be read");
    // no source needed: trimethylsilyl acetate alone
    expect(saved(drawn('MeCO2SiMe3', 0, true))).toBe(canonical('CC(=O)O[Si](C)(C)C'));
    expect(canonical(tip(drawn('MeCO2SiMe3', 0, true)) ?? '')).toBe(canonical('CC(=O)O[Si](C)(C)C'));
  });
  it('one that reads as written is joined by its first atom still', () => {
    // no source needed: ethyl trimethylsilyl carbonate, and zinc's acetate on an oxygen
    expect(saved(drawn('CH2OCO2SiMe3'))).toBe(canonical('CCOC(=O)O[Si](C)(C)C'));
    expect(warned(drawn('MeCO2ZnO'))).toBe('');
  });
  it('on a carbon it is the ester it was', () => {
    // no source needed: ethyl acetate
    for (const label of ['MeCO2CH2', 'AcOCH2']) expect(saved(drawn(label)), label).toBe(canonical('CCOC(C)=O'));
  });
});

describe('a thiol, thioether or phosphine in brackets', () => {
  // no source needed: 2-mercaptopropanoic acid, 3-mercapto-2-methylpropanoic acid and the others, written out
  it.each([
    ['CH(SH)CO2H', 'CC(S)C(=O)O'], ['CH(CH2SH)CO2H', 'CC(CS)C(=O)O'], ['CH(SMe)Me', 'CC(C)SC'], ['C(SH)Me2', 'CC(C)(C)S'],
    ['CH(SMe)2', 'CSC(C)SC'], ['C(SPh)3', 'CC(Sc1ccccc1)(Sc1ccccc1)Sc1ccccc1'], ['N(PPh2)2', 'CN(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['CH(SeMe)2', 'C[Se]C(C)[Se]C'],
    ['(MeS)2CH', 'CSC(C)SC'], ['(PPh2)2CH', 'CC(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['(CH2SH)2CH', 'CC(CS)CS'], ['(HSCH2)2CH', 'CC(CS)CS'], ['HO2CCH(CH2SH)NH', 'CNC(CS)C(=O)O'],
    ['CH(PPh2)Me', 'CC(C)P(c1ccccc1)c1ccccc1'], ['CH(SO2Ph)Me', 'CC(C)S(=O)(=O)c1ccccc1'],
  ])('%s has it on the atom before', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it.each([
    // no source needed: N-methylcysteine and its methyl ester, 2-(methylamino)ethanethiol, 2-methoxyethanethiol and the others, written out
    ['HSCH2CH(CO2H)S', 'CSC(CS)C(=O)O'], ['HSCH2CH(CO2H)NMe', 'CN(C)C(CS)C(=O)O'], ['HSC(CH3)2CH(CO2H)NH', 'CNC(C(=O)O)C(C)(C)S'], ['HS(CH2)3', 'CCCCS'], ['HS(CH2CH2O)3', 'COCCOCCOCCS'], ['HSCH2CMe2O', 'COC(C)(C)CS'], ['HSCH2CH(CO2H)', 'CC(CS)C(=O)O'],
    ['HSCH2CH2COS', 'CSC(=O)CCS'], ['HSC6H4O', 'COc1ccc(S)cc1'], ['HSCH2CH2OCH2CH2O', 'COCCOCCS'],
    ['HSCH2CH(CO2H)NH', 'CNC(CS)C(=O)O'], ['HSCH2CH(CO2Me)NH', 'CNC(CS)C(=O)OC'], ['HSCH2CH2NH', 'CNCCS'], ['HSCH2CH2O', 'COCCS'], ['HSCH2CH2S', 'CSCCS'],
    ['HSeCH2CH(CO2H)NH', 'CNC(C[SeH])C(=O)O'], ['H2PCH2CH2NH', 'CNCCP'], ['HSCH2CH(NH2)CO', 'CC(=O)C(N)CS'], ['HSCH2CH2CO', 'CC(=O)CCS'],
  ])('%s, a thiol, selenol or phosphine written first, is joined by its other end', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  // no source needed: labels only
  it.each(['PhCH(SMe)2', 'MeCH(SMe)2', 'MeN(PPh2)2', 'MeOC6H4(SMe)', 'PhP(SMe)2', 'HN(PPh2)2', 'PhCH(SeMe)2', 'ClCH(SMe)2', 'PhCH2N(CH2PPh2)2', 'MeC(CH2PPh2)3', 'PhN(CH2SMe)2', 'Me3Si(SMe)'])('%s, a whole molecule with no bond left, is marked as its oxygen twin is', (label) => {
    expect(warned(drawn(label))).toMatch(/^(S|Se|P) in .* bonds \(max [23]\)/);
  });
  it.each([
    // no source needed: 2,2-bis(methylsulfanyl)propane, S,S-dimethyl methylphosphonodithioite and the others, written out
    ['MeC(SMe)2', 'CSC(C)(C)SC'], ['P(SMe)2', 'CSP(C)SC'], ['PhCH(SMe)', 'CSC(C)c1ccccc1'], ['MeC(CH2SMe)2', 'CSCC(C)(C)CSC'],
    // no source needed: 1-(methylsulfanyl)-2-(methylsulfanyl)ethane, its phenyl twin and 2-(methylsulfinyl)ethyl methyl sulfide, joined by the thiol's S
    ['HSCH2CH2SMe', 'CSCCSC'], ['HSCH2CH2SPh', 'CSCCSc1ccccc1'], ['HSCH2CH2S(O)Me', 'CSCCS(C)=O'],
  ])('%s has a bond left on one atom only, and is joined by it', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it.each([
    // no source needed: chains of CH2S and CH2O with an end on each side, written out
    ['PhS(CH2S)2', 'CSCSCSc1ccccc1'], ['MeS(CH2S)3', 'CSCSCSCSC'], ['HS(CH2S)2', 'CSCSCS'], ['HO(CH2O)3', 'COCOCOCO'], ['MeO(CH2O)2', 'COCOCOC'],
  ])('%s is a chain, not thioformaldehyde or formaldehyde groups', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('(CH2O)3 alone, and CH2O groups on a branching atom, are marked still', () => {
    for (const label of ['(CH2O)3', '(CH2S)3', 'N(CH2O)2', 'P(CH2O)3']) expect(warned(drawn(label, 0, true)), label).toContain('has 5 bonds');
    expect(warned(drawn('N(CH2O)2'))).toContain('has 5 bonds');
  });
  it('(CH2SH)CH2 typed alone goes on from its carbon, and two such groups are joined by theirs', () => {
    expect(saved(drawn('(CH2SH)CH2', 0, true))).toBe(saved(drawn('CH2CH2SH', 0, true)));
    // no source needed: ethane-1,2-dithiol and 1,2-bis(diphenylphosphino)ethane, written out
    for (const [label, smiles] of [['(CH2SH)2', 'SCCS'], ['(CH2PPh2)2', 'c1ccc(P(CCP(c2ccccc2)c2ccccc2)c2ccccc2)cc1']] as const) {
      expect(saved(drawn(label, 0, true)), label).toBe(canonical(smiles));
      expect(warned(drawn(label, 0, true)), label).toBe('');
      expect(canonical(tip(drawn(label, 0, true)) ?? ''), label).toBe(canonical(smiles));
    }
  });
  it('a sulfur or sulfonyl alone in brackets is still in the chain', () => {
    // no source needed: ethyl methyl sulfide and ethyl methyl sulfone
    expect(saved(drawn('CH2(S)CH3'))).toBe(canonical('CCSC'));
    expect(saved(drawn('CH2(SO2)CH3'))).toBe(canonical('CCS(C)(=O)=O'));
  });
});

describe('ions typed as text', () => {
  it('HPtBu3+ is tri-tert-butylphosphonium, not platinum', () => {
    // no source needed: the protonated phosphine, written out
    expect(saved(drawn('HPtBu3+', 0, true))).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C'));
    expect(canonical(tip(drawn('HPtBu3+', 0, true)) ?? '')).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C'));
    expect(saved(drawn('HPtBu3BF4', 0, true))).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C.F[B-](F)(F)F'));
    expect(saved(drawn('HPtBu2', 0, true))).toBe(canonical('CC(C)(C)PC(C)(C)C'));
  });
  it('HPtBu3+ in brackets and its salts are the phosphonium’s, and (HPtBu2)2 on a metal its phosphine', () => {
    // no source needed: tri-tert-butylphosphonium, its chloride and triflate, and palladium(II) chloride with two di-tert-butylphosphines, written out
    const ion = 'CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C';
    for (const [label, smiles] of [['(HPtBu3)+', ion], ['(HPtBu3)Cl', `${ion}.[Cl-]`], ['[HPtBu3]Cl', `${ion}.[Cl-]`], ['HPtBu3Cl', `${ion}.[Cl-]`], ['(HPtBu3)(BF4)', `${ion}.F[B-](F)(F)F`],
      ['HPtBu3OTf', `${ion}.O=S(=O)([O-])C(F)(F)F`], ['PdCl2(HPtBu2)2', 'Cl[Pd]Cl.CC(C)(C)PC(C)(C)C.CC(C)(C)PC(C)(C)C'], ['[NBu4][PF6]', 'CCCC[N+](CCCC)(CCCC)CCCC.F[P-](F)(F)(F)(F)F']] as const) {
      expect(saved(drawn(label, 0, true)), label).toBe(canonical(smiles));
      expect(warned(drawn(label, 0, true)), label).toBe('');
      if (!label.startsWith('Pd')) expect(canonical(tip(drawn(label, 0, true)) ?? ''), label).toBe(canonical(smiles));
    }
    // no source needed: platinum hydrides, chloride and butyl, each with two trimethylphosphines beside it
    expect(saved(drawn('HPtCl(PMe3)2', 0, true))).toBe(canonical('[PtH]Cl.CP(C)C.CP(C)C'));
    expect(saved(drawn('(HPtBu)(PMe3)2', 0, true))).toBe(canonical('CCCC[PtH].CP(C)C.CP(C)C'));
  });
  it.each([
    // no source needed: tetramethylammonium and tri-tert-butylphosphonium, written out
    ['NMe4', 'C[N+](C)(C)C'], ['HPtBu3', 'CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C'],
  ])('%s alone with a + from the Charge tool is the cation in the file, the tooltip and Expand Label', (label, smiles) => {
    const d = drawn(label, 1, true);
    expect(saved(d)).toBe(canonical(smiles));
    expect(canonical(tip(d) ?? '')).toBe(canonical(smiles));
    expect(canonical(oneBondSmiles(d.doc, d.doc.atoms.get(d.id)!) ?? '')).toBe(canonical(smiles));
  });
  it.each([['CrO4', -2], ['MnO4', -1], ['WO4', -2], ['CrO4--', 0], ['PuO22+', 0], ['MnO4', -2], ['RuO4', -1], ['Cr2O7', -2], ['HCrO4', -1], ['OsO4', 0]])('%s with %d is a whole ion, so on a bond it is marked', (label, charge) => {
    expect(warned(drawn(label, charge))).toContain("can't be read");
    expect(warned(drawn(label, charge, true))).toBe('');
  });
  it('CrO3- on a bond, an ester of chromic acid less its proton, is read', () => {
    expect(warned(drawn('CrO3-'))).toBe('');
  });
  it('a metal’s salt alone is that salt in its tooltip, with no warning', () => {
    // no source needed: praseodymium(III) sulfate, written out
    const d = drawn('Pr2(SO4)3', 0, true);
    expect(canonical(tip(d) ?? '')).toBe(canonical('[Pr+3].[Pr+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]'));
    expect(warned(d)).toBe('');
  });
  it('Al(OH)4 and B(OH)4 with a − beside them have it on the metal or boron in the tooltip', () => {
    // no source needed: tetrahydroxidoaluminate(1−) and tetrahydroxidoborate(1−), written out
    expect(canonical(tip(drawn('Al(OH)4', -1, true)) ?? '')).toBe(canonical('[Al-](O)(O)(O)O'));
    expect(canonical(tip(drawn('B(OH)4', -1, true)) ?? '')).toBe(canonical('[B-](O)(O)(O)O'));
  });
  it('an acid typed alone with a − has it on its oxygen', () => {
    for (const [label, typed] of [['CH2CO2', 'CH2CO2-'], ['CH(OH)CO2', 'CH(OH)CO2-']] as const) {
      const d = drawn(label, -1, true);
      expect(saved(d), label).toBe(saved(drawn(typed, 0, true)));
      expect(oneBondSmiles(d.doc, d.doc.atoms.get(d.id)!), label).toContain('C(=O)[O-]');
    }
    // no source needed: the anion of nitromethane keeps its charge on carbon
    expect(saved(drawn('CH2NO2', -1, true))).toBe(canonical('[CH2-][N+](=O)[O-]'));
  });
  it('an acid that starts with an abbreviation or a halogen has it there too', () => {
    // no source needed: lactate, propanoate, chloroacetate and ethanesulfonate, written out
    for (const [label, smiles] of [['MeCH(OH)CO2', 'CC(O)C(=O)[O-]'], ['MeCHCO2', 'CCC(=O)[O-]'], ['ClCHCO2', 'ClCC(=O)[O-]'], ['MeCHSO3', 'CCS(=O)(=O)[O-]']] as const) expect(saved(drawn(label, -1, true)), label).toBe(canonical(smiles));
  });
});

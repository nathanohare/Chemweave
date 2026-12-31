// @vitest-environment jsdom
//
// Labels read as another compound with no warning: those written from their far end with a double or triple bond, salts of
// an alkali metal, diisocyanides, alkoxides such as Me2CHO, formates and oxidation numbers.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelDonates } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label on its own (`on` 0), or with a bond to an atom of this element. */
function label(text: string, on = 0, order = 1): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label: text }).id;
    if (on) doc.addBond(a, doc.addAtom(20, 3, on).id, order);
  });
  return doc;
}
const saved = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
const warned = (doc: Doc): string => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ');

describe('a label written from its far end with a double or triple bond', () => {
  // no source needed: each is the group its text spells, with the bond of the structure on the atom written last
  const GROUPS: [string, string][] = [
    ['PhCH=CH', 'C=Cc1ccccc1'], ['MeCH=CH', 'C=CC'], ['PhCH=N', 'N=Cc1ccccc1'], ['PhN=N', 'N=Nc1ccccc1'], ['MeON=CH', 'C=NOC'],
    ['PhC≡C', 'C#Cc1ccccc1'], ['HC≡C', 'C#C'], ['H2C=CH', 'C=C'], ['H2C=CHCH2', 'CC=C'], ['HC≡CCH2', 'CC#C'], ['PhCH=CHCH2', 'CC=Cc1ccccc1'],
    ['EtO2CC≡C', 'C#CC(=O)OCC'], ['EtO2CCH=CH', 'C=CC(=O)OCC'], ['HO2CCH=CH', 'C=CC(=O)O'], ['NCCH=CH', 'C=CC#N'], ['MeCOCH=CH', 'C=CC(C)=O'],
    ['CH2=CHCO', 'C(=O)C=C'], ['PhCH=NNH', 'NN=Cc1ccccc1'], ['EtO2CCH=CHC6H4', 'c1ccc(cc1)C=CC(=O)OCC'],
  ];
  it.each(GROUPS)('%s joins a carbon by its last atom', (text, group) => {
    const at = text === 'EtO2CCH=CHC6H4' ? 'Cc1ccc(cc1)C=CC(=O)OCC' : `C${group}`;
    const doc = label(text, 6);
    expect(saved(doc)).toBe(canonical(at));
    expect(warned(doc)).toBe('');
  });
  // no source needed: the same groups with the metal in place of the carbon
  it.each(GROUPS)('%s joins a metal by that atom too', (text, group) => {
    const doc = label(text, 46);
    expect(saved(doc)).toBe(canonical(text === 'EtO2CCH=CHC6H4' ? '[Pd]c1ccc(cc1)C=CC(=O)OCC' : group.startsWith('C(=O)') ? '[Pd]C(=O)C=C' : `[Pd]${group}`));
    expect(labelDonates(text)).toBe(false);
  });
  it('and a whole molecule still gives the metal a pair or is flagged on a carbon', () => {
    for (const text of ['PhN=CHPh', 'MeC≡N', 'Me2C=O', 'PhC≡N']) { expect(saved(label(text, 46)), text).toMatch(/<-|->/); expect(warned(label(text, 6)), text).not.toBe(''); }
    // (read as written from its first atom, as before)
    for (const [text, smiles] of [['CH=CHPh', 'CC=Cc1ccccc1'], ['CH2CH=CH2', 'CCC=C'], ['OCH2CH=CH2', 'COCC=C']] as const) expect(saved(label(text, 6)), text).toBe(canonical(smiles));
  });
  it('is not read for longer than it takes to see that it is too long', () => {
    const start = performance.now();
    warned(label('Ph' + 'CH=CH'.repeat(300), 6));
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

describe('a salt of an alkali metal', () => {
  // PubChem: sodium phenolate, sodium acetate, sodium tosylate, sodium thiophenolate, sodium formate, sodium benzoate, potassium cyanoacetate,
  // lithium methoxide, sodium trimethylsilanolate, disodium hydrogen phosphite
  it.each([
    ['PhONa', '[Na+].[O-]c1ccccc1'], ['CH3COONa', '[Na+].CC(=O)[O-]'], ['AcONa', '[Na+].CC(=O)[O-]'], ['TsONa', '[Na+].Cc1ccc(cc1)S(=O)(=O)[O-]'],
    ['PhSNa', '[Na+].[S-]c1ccccc1'], ['HCO2Na', '[Na+].[O-]C=O'], ['PhCOONa', '[Na+].[O-]C(=O)c1ccccc1'], ['NCCH2COOK', '[K+].N#CCC(=O)[O-]'],
    ['MeOLi', '[Li+].C[O-]'], ['Me3SiONa', '[Na+].C[Si](C)(C)[O-]'], ['Na2HPO3', '[Na+].[Na+].[O-][PH](=O)[O-]'],
  ])('%s is its ions', (text, smiles) => {
    expect(saved(label(text))).toBe(canonical(smiles));
    expect(warned(label(text))).toBe('');
  });
  // PubChem: potassium ferricyanide, potassium ferrocyanide, potassium tetrachloroplatinate, sodium tetrachloropalladate, potassium tetracyanonickelate
  it.each([
    ['K3Fe(CN)6', 3, -3], ['K4Fe(CN)6', 4, -4], ['K2PtCl4', 2, -2], ['Na2PdCl4', 2, -2], ['K2Ni(CN)4', 2, -2],
  ])('%s has its alkali metals as ions beside the complex', (text, count, charge) => {
    const parts = saved(label(text)).split('.');
    expect(parts.filter((p) => /^\[(?:K|Na)\+\]$/.test(p))).toHaveLength(count);
    expect(parts.filter((p) => p.includes(`${charge}]`))).toHaveLength(1);
    expect(parts).toHaveLength(count + 1);
  });
  it('gives a metal a pair from its O, not from the carbon or ring written first', () => {
    for (const text of ['CH3COONa', 'PhCOONa', 'HCO2Na', 'NCCH2COOK']) expect(saved(label(text, 46)), text).toMatch(/\[O-\]->\[Pd\]/);
    // no source needed: a group with a bond of its own is joined by that
    expect(saved(label('SO3Na', 46))).toBe(canonical('O=S(=O)([Pd])O[Na]'));
    expect(saved(label('CH2CO2Na', 6))).toBe(canonical('CCC(=O)O[Na]'));
  });
  it('is flagged on a carbon, and on a metal when its anion cannot be joined to it', () => {
    for (const text of ['K2CO3', 'Na2SO3', 'K3Fe(CN)6', 'Na2HPO3', 'PhONa', 'MeOLi', 'NaOAc', 'KO2CCH3', 'NaCl', 'NaBF4', 'HOOCCH2COONa', 'NaOCH2CH2ONa', '(Me3Si)2NLi', 'nBuLi', 'HPO3Na2']) expect(warned(label(text, 6)), text).not.toBe('');
    for (const text of ['NaOAc', 'KO2CCH3', 'K2S', 'K2SnCl6', 'LiN(SiMe3)2', 'NaOOCCOONa']) expect(warned(label(text, 46)), text).not.toBe('');
    // (between two metals, whose bonds the text doesn't place)
    for (const text of ['PhONa', 'CH3COONa', 'PhCOONa', 'PhSNa', 'PPh2C6H4SO3Na']) {
      const doc = label(text, 46);
      doc.edit('Bond', () => { doc.addBond([...doc.atoms.values()].find((a) => a.label)!.id, doc.addAtom(-20, 3, 46).id, 1); });
      expect(warned(doc), text).not.toBe('');
    }
    // (a group with a bond of its own is no salt)
    for (const text of ['ONa', 'OLi', 'CO2Na', 'NaO2C', 'NaO3SCH2CH2CH2', 'C6H4CO2Na', 'CH2ONa', 'Li']) expect(warned(label(text, 6)), text).toBe('');
  });
  it('with a nitro or azide in it gives the pair of its carboxylate or phenolate', () => {
    // no source needed: the salts drawn out, with the bond on the anion's O
    expect(saved(label('O2NC6H4ONa', 46))).toBe(canonical('[Na+].O=[N+]([O-])c1ccc([O-]->[Pd])cc1'));
    expect(saved(label('N3CH2COONa', 46))).toBe(canonical('[Na+].[N-]=[N+]=NCC(=O)[O-]->[Pd]'));
  });
  it('with a phosphine in it gives the pair of its P', () => {
    // no source needed: the text's own atoms, the metal on the phosphine as in PPh3
    expect(saved(label('PPh2C6H4SO3Na', 46))).toBe(canonical('[Na+].[O-]S(=O)(=O)c1ccc(cc1)[P](->[Pd])(c1ccccc1)c1ccccc1'));
    expect(saved(label('PPh2CH2CH2SO3Na', 46))).toBe(canonical('[Na+].[O-]S(=O)(=O)CC[P](->[Pd])(c1ccccc1)c1ccccc1'));
  });
  it('is a group when its text ends in an atom with a bond to make', () => {
    // no source needed: the groups drawn out, joined by the atom written last
    expect(saved(label('NaO3SC6H4', 6))).toBe(canonical('Cc1ccc(cc1)S(=O)(=O)O[Na]'));
    expect(saved(label('NaOC6H4', 6))).toBe(canonical('Cc1ccc(cc1)O[Na]'));
    expect(saved(label('Na2O3PCH2', 6))).toBe(canonical('CCP(=O)(O[Na])O[Na]'));
    expect(saved(label('Na2O3PO', 6))).toBe(canonical('COP(=O)(O[Na])O[Na]'));
    expect(saved(label('CH2PO3Na2', 6))).toBe(canonical('CCP(=O)(O[Na])O[Na]'));
    expect(saved(label('Li2N', 6))).toBe(canonical('CN([Li])[Li]'));
    for (const text of ['NaO3SC6H4', 'NaOC6H4', 'Na2O3PCH2', 'Na2O3PO', 'CH2PO3Na2', 'Li2N']) expect(warned(label(text, 6)), text).toBe('');
  });
  it('is not read for long when it is not one', () => {
    const start = performance.now();
    for (const text of ['Na'.repeat(1000), 'NaO'.repeat(500), 'Na(O'.repeat(90)]) warned(label(text, 6));
    expect(performance.now() - start).toBeLessThan(4000);
  });
  it('of a diacid or diol has both metals as ions', () => {
    // PubChem: disodium oxalate, disodium malonate
    expect(saved(label('NaOOCCOONa'))).toBe(canonical('[Na+].[Na+].[O-]C(=O)C(=O)[O-]'));
    expect(saved(label('NaO2CCH2CO2Na'))).toBe(canonical('[Na+].[Na+].[O-]C(=O)CC(=O)[O-]'));
  });
});

describe('other labels read as what they name', () => {
  it('a diisocyanide with branches', () => {
    // PubChem: 2,5-diisocyano-2,5-dimethylhexane
    expect(saved(label('CNC(CH3)2CH2CH2C(CH3)2NC'))).toBe(canonical('[C-]#[N+]C(C)(C)CCC(C)(C)[N+]#[C-]'));
    // no source needed: the text spells an isocyanide at each end of one carbon
    expect(saved(label('CNCMe2NC'))).toBe(canonical('[C-]#[N+]C(C)(C)[N+]#[C-]'));
    expect(saved(label('CNCH(Me)NC'))).toBe(canonical('[C-]#[N+]C(C)[N+]#[C-]'));
    expect(labelDonates('CNCMe2NC')).toBe(true);
    // no source needed: three isocyanides, as the text spells
    expect(saved(label('CNCH2CH(NC)CH2NC'))).toBe(canonical('[C-]#[N+]CC([N+]#[C-])C[N+]#[C-]'));
    // (one isocyanide, and the amine that is none)
    expect(saved(label('CNCMe3'))).toBe(canonical('[C-]#[N+]C(C)(C)C'));
  });
  it('Me2CHO as isopropoxy', () => {
    // PubChem: triisopropyl phosphite, titanium isopropoxide
    expect(saved(label('(Me2CHO)3P'))).toBe(canonical('CC(C)OP(OC(C)C)OC(C)C'));
    expect(saved(label('(Me2CHO)4Ti'))).toBe(canonical('CC(C)O[Ti](OC(C)C)(OC(C)C)OC(C)C'));
    expect(saved(label('Me2CHO', 6))).toBe(canonical('COC(C)C'));
    expect(saved(label('F2CHO', 6))).toBe(canonical('COC(F)F'));
    // no source needed: difluoromethoxy and dimethoxymethoxy groups drawn out on each element
    expect(saved(label('(F2CHO)3P'))).toBe(canonical('FC(F)OP(OC(F)F)OC(F)F'));
    expect(saved(label('(F2CHO)3B'))).toBe(canonical('FC(F)OB(OC(F)F)OC(F)F'));
    expect(saved(label('((MeO)2CHO)3P'))).toBe(canonical('COC(OC)OP(OC(OC)OC)OC(OC)OC'));
    // (an aldehyde, with one group on its carbon, has no bond to give)
    expect(warned(label('PhCHO', 6))).not.toBe('');
  });
  it('O2CH as a formate', () => {
    // no source needed: joined as O2CMe, an acetate, is
    expect(saved(label('O2CH', 46))).toBe(canonical('[Pd]OC=O'));
    expect(saved(label('O2CH', 6))).toBe(canonical('COC=O'));
    // no source needed: a carboxyl, with its hydrogen on an O
    expect(saved(label('HO2C', 6))).toBe(canonical('CC(=O)O'));
  });
  it('HO2CCH2 and MeO2CCH2 on a metal by their CH2', () => {
    // no source needed: the groups drawn out, joined by the carbon written last
    expect(saved(label('HO2CCH2', 46))).toBe(canonical('[Pd]CC(=O)O'));
    expect(saved(label('MeO2CCH2', 46))).toBe(canonical('[Pd]CC(=O)OC'));
    expect(warned(label('MeO2CCH2', 46))).toBe('');
  });
  it('CH2PO3Na2 with one sodium on each oxygen', () => {
    // no source needed: a disodium phosphonate drawn out
    expect(saved(label('CH2PO3Na2', 6))).toBe(canonical('CCP(=O)(O[Na])O[Na]'));
    expect(saved(label('PO3Na2', 6))).toBe(canonical('CP(=O)(O[Na])O[Na]'));
  });
  it('Cu(I) is not taken for the iodide', () => {
    for (const text of ['Cu(I)', 'Au(I)', 'Rh(I)', 'Cu(I)Cl', 'LCu(I)', 'Ni(I)', 'Pd(I)', 'Cu(I)(MeCN)4']) expect(warned(label(text)), text).not.toBe('');
    // (the iodide, and an iodide in brackets beside other ligands)
    for (const text of ['CuI', 'PdI2', 'Pd(I)(Ph)', 'Pd(I)2', 'Pd(I)Ph']) expect(warned(label(text)), text).toBe('');
    // (with a count of the metal, on ligands written before it, with neutral ligands only, or on an alkali metal)
    for (const text of ['Cu(I)2O', 'Ag(I)2O', 'Cu(I)2S', 'Hg(I)2Cl2', 'Tl(I)2O', 'Fe(I)2O3', 'LPd(I)', 'L2Pd(I)Cl', '(PPh3)2Pd(I)Cl', '(Ph3P)2Pd(I)', 'Ni(I)(MeCN)4', 'Ni(I)(PPh3)3', 'Mn(I)(CO)5Br', 'Pd(I)(OAc)', 'Na(I)', 'K(I)',
      'Cu(I)2(SO4)', 'Cu(I)2(OAc)2', 'Ag(I)2(NO3)2', 'Hg(I)2I2', 'Ni(I)(CH3CN)4', '(PhCN)2Pd(I)Cl', 'Pd(I)(PhCN)2', 'Ni(I)(P(Ph)3)3', 'Ni(I)(H2O)6']) expect(warned(label(text)), text).not.toBe('');
    for (const text of ['Pd(I)2(PPh3)2', 'Cu(I)2-', 'Pd(I)(Ph)(PPh3)2', '(PPh3)2Pd(I)Ph', 'Pd(I)(PPh3)2Ph', '(PPh3)2PdI', 'IPd(PPh3)2', 'Fe(I)(Cp)(CO)2', 'Pt(I)Me3', 'Pt(I)2(NH3)2', 'PhPd(I)(PPh3)2', 'Ti(I)4', 'Pd(I)(C6H4OMe)(PPh3)2']) expect(warned(label(text)), text).toBe('');
    // (an aryl halide's palladium, on the ring's bond)
    expect(warned(label('Pd(I)(PPh3)2', 6))).toBe('');
  });
});

describe('an aldehyde written OHC', () => {
  it('with two bonds to make is flagged, not a chain through its oxygen', () => {
    for (const text of ['OHCCH', 'OHCC(Me)']) for (const z of [0, 6, 46]) expect(warned(label(text, z)), `${text} on ${z}`).not.toBe('');
  });
  it('with a bond still to make is joined by its last atom', () => {
    // no source needed: the text's own atoms, the bond on the one written last
    for (const [text, group] of [['OHCCH2', 'CC=O'], ['OHCCH2CH2', 'CCC=O'], ['OHCCMe2', 'C(C)(C)C=O'], ['OHCCH2O', 'OCC=O'], ['OHCNH', 'NC=O']]) {
      expect(saved(label(text, 46)), text).toBe(canonical(`[Pd]${group}`));
      expect(saved(label(text, 6)), text).toBe(canonical(`C${group}`));
      expect(warned(label(text, 46)), text).toBe('');
    }
    // (a whole one gives a metal the pair of its O, and has no bond for a carbon)
    expect(saved(label('OHCPh'))).toBe(canonical('O=Cc1ccccc1'));
    expect(warned(label('OHCPh', 6))).not.toBe('');
  });
});

describe('a label that may be read wrongly, however it was taken apart', () => {
  it('is flagged when it is given hydrogens it does not show', () => {
    // (MeC=O, once in this list, is now read as the acetyl it writes: tests/b-ligand-labels.test.ts)
    for (const text of ['CH2C=O', 'MeCH=CH2', 'EtO2CCH=CH2', 'HCO2H', 'NCOMe', 'CPh2', 'CMe', 'S=C=NPh', 'CHPh', 'CHMe', 'CHCl', 'PhCH', 'SiHMe']) expect(warned(label(text, 6)), text).not.toBe('');
  });
  it('is flagged when two oxygens are joined that it does not write so', () => {
    for (const text of ['O4P', 'O4Os', 'O2CCF=CF2']) expect(warned(label(text)), text).toMatch(/oxygens are joined/);
    // (on a bond to each of two metals too, where its first atom has a bond too many)
    for (const text of ['O4P', 'O2CCF=CF2', 'NaH2PO4']) {
      const doc = label(text, 46);
      doc.edit('Bond', () => { doc.addBond([...doc.atoms.values()].find((a) => a.label)!.id, doc.addAtom(-20, 3, 46).id, 1); });
      expect(warned(doc), text).not.toBe('');
    }
    for (const text of ['tBuOOH', 'OOH', 'H2O2', 'O2', 'O3', 'Bz2O2', 'Pt(O2)(PPh3)2', 'tBuO2H', 'AcO2H', 'tBuO2tBu', 'O2H', 'HO2', 'Ti(O2tBu)', 'O=O', 'KO2', 'KHSO5', 'MeO2C', 'HO2C', 'O2CPh', 'O2SPh', 'HO3S', 'O2N', 'Cu(O2CH)2']) expect(warned(label(text)), text).not.toMatch(/oxygens are joined/);
  });
  it('is flagged on a metal it would join by a carbon with no bond or pair to give', () => {
    for (const text of ['HO2CCH2CO2Me', 'Me4Si', 'CH2Cl2', 'MeCH=CH2', 'MeC≡CMe', 'PhC≡CPh', 'PhCH=CH2', 'PhN3', 'PhNO2', 'TsN3', 'PhSO2Me', 'Me3SiCH=N2']) expect(warned(label(text, 46)), text).not.toBe('');
    // (one more bond than its last carbon has)
    for (const text of ['MeO2CCH=CH', 'MeCH=CH']) expect(warned(label(text, 46, 2)), text).not.toBe('');
  });
  it('but not for bonds that are there: a charge, a radical, a diazo group or a bridge between metals', () => {
    const between = (text: string, on: number[]) => {
      const doc = new Doc();
      doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label: text }).id; on.forEach((z, i) => doc.addBond(a, doc.addAtom(20 * Math.cos(2 * i), 20 * Math.sin(2 * i), z).id, 1)); });
      return doc;
    };
    for (const text of ['PPh2', 'CH3', 'Ph', 'OMe', 'NMe2']) expect(warned(between(text, [13, 13])), text).toBe('');
    expect(warned(between('PPh', [46, 46, 46]))).toBe('');
    expect(warned(label('N2', 6, 2))).toBe('');
    for (const [text, charge] of [['CMe2', 1], ['CPh2', -1], ['NTs', -1]] as const) {
      const doc = label(text, 6);
      doc.edit('Charge', () => { for (const a of doc.atoms.values()) if (a.label) doc.updateAtom(a.id, { charge }); });
      expect(warned(doc), text).toBe('');
    }
  });
  it('and ordinary groups and ligands are not', () => {
    for (const text of ['Me', 'OMe', 'CO2Me', 'MeO2C', 'NHBoc', 'BocHN', 'NMe2', 'SO2Ph', 'CH2OH', 'HOCH2', 'CHMe2', 'C6H4OMe', 'OOtBu', 'PO(OEt)2', 'B(OH)2', 'SiMe3', 'CH2CH=CH2', 'CF3', 'N3', 'NO2', 'O2N', 'MgBr', 'ZnCl', 'Pd(PPh3)2Cl', 'Mn(CO)5', 'SnBu3']) expect(warned(label(text, 6)), text).toBe('');
    for (const text of ['CO', 'PPh3', 'THF', 'MeCN', 'C2H4', 'CH2=CH2', 'COD', 'C6H6', 'PhMe', 'OAc', 'O2CMe', 'Me2C=O', 'MeCO2H', 'Cp', 'IMes', 'CH2Ph']) expect(warned(label(text, 46)), text).toBe('');
  });
});

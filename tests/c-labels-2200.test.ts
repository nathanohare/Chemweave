// @vitest-environment jsdom
//
// Coordinators #2200: labels typed as formulas, on a metal or with their groups written from the far end. The chemistry
// engine (RDKit) compares each with a SMILES written out by hand from what the formula says (no source needed: a group
// has the atoms its formula writes, and the oxidation states follow from the charges of the anions named).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { readSpecies, speciesFormula } from '../src/chem/species';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label with its charge beside it, joined to a methyl (`joined`) or on its own. */
function label(text: string, charge = 0, joined = true) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (joined) doc.addBond(doc.addAtom(-20, 0, 6).id, id, 1);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const read = (text: string, charge = 0, joined = true) => { const d = label(text, charge, joined); return { smiles: engine(d.doc), warnings: atomWarnings(d.doc, d.atom) }; };
const good = (s: string) => ({ smiles: canon(s), warnings: [] });
const same = (text: string, smiles: string, joined = false) => expect(read(text, 0, joined), text).toEqual(good(smiles));
const formula = (text: string) => { const s = readSpecies(text); return s ? speciesFormula(s) : null; };
const state = (text: string) => { const d = label(text, 0, false); return countElectrons(d.doc, d.id).map((c) => [c.oxidation, c.notes]); };
const doubt = 'may be read wrongly';

describe('An acid anion on a metal', () => {
  it('is one ligand with its hydrogen at the end or a group after it', () => {
    same('CuSO4H', '[Cu]OS(=O)(=O)O');
    same('CuCO3H', '[Cu]OC(=O)O');
    same('CuSO4Me', '[Cu]OS(=O)(=O)OC');
    same('CuCO3Me', '[Cu]OC(=O)OC');
    same('PdSO3NH2', '[Pd]OS(=O)(=O)N');
    same('CuSO4H', 'C[Cu]OS(=O)(=O)O', true);
    // (as with the H first)
    for (const [a, b] of [['CuSO4H', 'CuHSO4'], ['CuCO3H', 'CuHCO3'], ['CuSO3H', 'CuHSO3']]) expect(read(a, 0, false), a).toEqual(read(b, 0, false));
  });
  it('is not taken from the end of a chain or a ring on the metal', () => {
    same('Cu(CH2)3SO3H', '[Cu]CCCS(=O)(=O)O');
    same('PdC6H4SO3H', '[Pd]c1ccc(S(=O)(=O)O)cc1');
    same('Cu(CH2)3SO3Me', '[Cu]CCCS(=O)(=O)OC');
    same('Pd(C6H4)SO3Me', '[Pd]c1ccc(S(=O)(=O)OC)cc1');
  });
  it('is a sulfite after COD or Cp, not a sulfur and three oxygens', () => {
    expect(formula('PdCODSO3')).toBe('C8H12O3PdS');
    expect(formula('RuCpSO3')).toBe('C5H5O3RuS');
    same('RuCpSO3', '[Ru]1(C2C=CC=C2)OS(=O)O1');
  });
  it('is joined by its O in brackets and after an oxide too', () => {
    same('Cu(CO3Me)2', 'COC(=O)O[Cu]OC(=O)OC');
    same('Cu(CO3H)2', 'OC(=O)O[Cu]OC(=O)O');
    same('CuSO4(Me)', '[Cu]OS(=O)(=O)OC');
    same('VOCO3H', 'O=[V]OC(=O)O');
    same('VOSO4Me', 'O=[V]OS(=O)(=O)OC');
  });
  it('is a sulfamate only with two groups on its nitrogen', () => {
    same('PdSO3NiPr2', '[Pd]OS(=O)(=O)N(C(C)C)C(C)C');
    same('PdSO3N(Me)2', '[Pd]OS(=O)(=O)N(C)C');
    same('PdSO3NHtBu', '[Pd]OS(=O)(=O)NC(C)(C)C');
    for (const text of ['PdSO3NO', 'PdSO3N', 'PdSO3NC', 'PdSO3N(PPh3)2']) expect(read(text, 0, false).warnings.join(' '), text).toContain(doubt);
  });
});

describe('A peroxide before its metal', () => {
  it('is on it by both oxygens', () => {
    expect(read('(O2)Pt(PPh3)2', 0, false)).toEqual(read('Pt(O2)(PPh3)2', 0, false));
    expect(state('(O2)Pt(PPh3)2')).toEqual([[2, []]]);
  });
  it('is read in square brackets too', () => {
    expect(read('[(O2)Co(CN)5]3-', 0, false)).toEqual(read('[Co(O2)(CN)5]3-', 0, false));
    for (const [a, b] of [['[(O2)Co(CN)5]3-', '[Co(O2)(CN)5]3-'], ['K3[(O2)Co(CN)5]', 'K3[Co(O2)(CN)5]'], ['[(O2)Pt(PPh3)2]', 'Pt(O2)(PPh3)2']]) {
      expect(state(a), a).toHaveLength(1);
      expect(state(a), a).toEqual(state(b));
    }
  });
  it('is not before a phosphine or an amine', () => {
    expect(state('(O2)PtBu3')).toEqual([]);
    expect(state('(O2)NiPr2')).toEqual([]);
  });
});

describe('An oxygen on a metal that is given a hydrogen', () => {
  it('is said', () => {
    for (const text of ['TiO3', 'AlO2', 'CuSO3Na']) expect(read(text, 0, false).warnings.join(' '), text).toContain(doubt);
    for (const text of ['TiO3', 'NiO3', 'TiS3', 'ZnO']) expect(read(text, 0, true).warnings.join(' '), text).toContain(doubt);
  });
  it('but not where none is', () => {
    for (const text of ['TiO2', 'CrO3', 'OsO4', 'ZnO', 'CuO', 'Al2O3', 'Fe2O3', 'PdOMe', 'Pd(OH)2', 'PdOH', 'TiS3', 'AlO2-', 'ZnS', 'MoS2', 'PdSPh', 'Pd(SPh)2', 'AuCl(SMe2)', 'CuSCN', 'Fe(S2CNEt2)3', 'OSnBu3', 'H2CrO4']) expect(read(text, 0, false).warnings, text).toEqual([]);
    for (const text of ['PdSPh', 'SAuPPh3', 'OSnBu3']) expect(read(text, 0, true).warnings, text).toEqual([]);
  });
});

describe('Groups in brackets written from their far end', () => {
  it('are joined by the end next to the bracket', () => {
    same('N(CF3CH2)3', 'N(CC(F)(F)F)(CC(F)(F)F)CC(F)(F)F');
    same('P(CF3CH2)3', 'P(CC(F)(F)F)(CC(F)(F)F)CC(F)(F)F');
    same('P(CF3CH2O)3', 'P(OCC(F)(F)F)(OCC(F)(F)F)OCC(F)(F)F');
    same('N(PhCO)2', 'CN(C(=O)c1ccccc1)C(=O)c1ccccc1', true);
    same('N(CF3CO)2', 'CN(C(=O)C(F)(F)F)C(=O)C(F)(F)F', true);
    same('N(ClCH2CH2)2', 'CN(CCCl)CCCl', true);
    expect(formula('PdCl2(P(CF3CH2)3)2')).toBe(formula('PdCl2(P(CH2CF3)3)2'));
    same('Zr(PhCH2)4', '[Zr](Cc1ccccc1)(Cc1ccccc1)(Cc1ccccc1)Cc1ccccc1');
  });
  it('and ones written from the atom out are as they were', () => {
    same('N(CH2CF3)3', 'N(CC(F)(F)F)(CC(F)(F)F)CC(F)(F)F');
    same('N(CH2CH2Cl)2', 'CN(CCCl)CCCl', true);
    // (a phenylene has a bond at each end)
    same('O(C6H4CO)OMe', 'COc1ccc(C(=O)OC)cc1', true);
    same('CONH(C6H4CH2)NH2', 'CC(=O)Nc1ccc(CN)cc1', true);
    same('N(COPh)2', 'CN(C(=O)c1ccccc1)C(=O)c1ccccc1', true);
  });
});

describe('A sulfate, sulfonate or carbonate after a ligand or an oxide', () => {
  it('is on the metal by its O, with its group in brackets or not', () => {
    for (const [a, b] of [['PdCODSO4(Me)', 'Pd(COD)(SO4Me)'], ['PdCODSO3(CF3)', 'Pd(COD)(OTf)'], ['RuCpSO4(Me)', 'RuCp(SO4Me)'], ['RuCpCO3(Me)', 'RuCp(CO3Me)'], ['VOSO4(Me)', 'VO(SO4Me)'], ['VOSO3Me', 'VO(OMs)'], ['VOSO3N(Me)2', 'VO(SO3NMe2)'], ['PdSO3NH(Me)', 'Pd(SO3NHMe)'], ['VOSO3NH(tBu)', 'VO(SO3NHtBu)'], ['PdSO3N(Me)(Et)', 'Pd(SO3NMeEt)']]) expect(read(a, 0, false).smiles, a).toBe(read(b, 0, false).smiles);
  });
});

describe('A porphyrin on a metal without brackets', () => {
  it('is the porphyrin, not tritium and phosphorus', () => {
    for (const [a, b] of [['ZnTPP', 'Zn(TPP)'], ['CuTPP', 'Cu(TPP)'], ['FeTPPCl', 'Fe(TPP)Cl'], ['ZnOEP', 'Zn(OEP)'], ['VOTPP', 'VO(TPP)'], ['FeClTPP', 'FeCl(TPP)'], ['(O2)Ti(TPP)', 'Ti(O2)(TPP)']]) {
      expect(read(a, 0, false), a).toEqual(read(b, 0, false));
      expect(formula(a), a).toBe(formula(b));
    }
    // (a sulfonated one, or the phosphine TPPTS, is not)
    // (nor another porphyrin, tetratolyl or fluorinated: none of them is read as one with other atoms on the metal)
    for (const text of ['ZnTPPS', 'ZnTPPS4', 'PdTPPMS', 'ZnTTPP', 'ZnTOEP', 'FeTPPF20', 'MnNTPP']) expect(formula(text), text).toBeNull();
    for (const [a, b] of [['NiTPPTS', 'Ni(TPPTS)'], ['ZnTPPpy', 'Zn(TPP)(py)'], ['FeTPPF', 'Fe(TPP)F']]) expect(read(a, 0, false).smiles, a).toBe(read(b, 0, false).smiles);
    // (nor is triphenylphosphine oxide; its acetate, MnTPPOAc, is the porphyrin's)
    for (const [a, b] of [['PdCl2TPPO', 'PdCl2(TPPO)'], ['RuCl2(PPh3)2TPPO', 'RuCl2(PPh3)2(TPPO)'], ['PdCl2TPPO2', 'PdCl2(TPPO)2'], ['RuCl2TPPO2', 'RuCl2(TPPO)2'], ['PdTPPOCl2', 'PdCl2(TPPO)'], ['UO2(NO3)2TPPO2', 'UO2(NO3)2(TPPO)2'], ['RuCl2TPPOPPh3', 'RuCl2(TPPO)(PPh3)'], ['FeTPPO2', 'Fe(TPP)O2'], ['FeC6F5TPPO2', 'Fe(C6F5)(TPP)O2'], ['Ru(PPh3)2Cl2TPPO2', 'Ru(PPh3)2Cl2(TPPO)2'], ['Pd(O2CMe)2TPPO2', 'Pd(OAc)2(TPPO)2'], ['Cu(acac)2TPPO2', 'Cu(acac)2(TPPO)2'], ['Cu(CN)2TPPO2', 'Cu(CN)2(TPPO)2'], ['W(CO)4TPPO2', 'W(CO)4(TPPO)2'], ['PdMe2TPPO2', 'PdMe2(TPPO)2'], ['PdTPPO2Cl2', 'PdCl2(TPPO)2'], ['FeClTPPO2', 'FeCl(TPP)O2'], ['MnTPPOAc', 'Mn(TPP)(OAc)']]) expect(read(a, 0, false).smiles, a).toBe(read(b, 0, false).smiles);
    // (no source needed, summed from the names: porphyrin, C20H14N4, with four phenyls in place of H is C44H30N4, with eight ethyls C36H46N4; each gives up two H)
    expect(formula('ZnTPP')).toBe('C44H28N4Zn');
    expect(formula('ZnOEP')).toBe('C36H44N4Zn');
  });
});

describe('Electron Count', () => {
  it('reads an alkoxide of vanadium(V), a sulfamate and an alkyl sulfate as what they are', () => {
    expect(state('VO3Me')).toEqual([[5, []]]);
    expect(state('PdSO3NH2')).toEqual([[1, []]]);
    for (const text of ['CuSO4Me', 'CuSO4Et', 'CuCO3Ph', 'PdSO3NMe2', 'PdSO4tBu']) expect(state(text), text).toEqual([[1, []]]);
    for (const text of ['VO3CH3', 'VO3Ph']) expect(state(text), text).toEqual([[5, []]]);
    // (methyltrioxorhenium has its methyl on the metal)
    expect(state('ReO3Me')).toEqual([[7, []]]);
  });
  it('counts a porphyrin without brackets as in them', () => {
    for (const [a, b] of [['VOTPP', 'VO(TPP)'], ['VOOEP', 'VO(OEP)'], ['TiOOEP', 'TiO(OEP)'], ['MnTPPOAc', 'Mn(TPP)(OAc)'], ['FeTPPOH', 'Fe(TPP)(OH)'], ['PdCl2TPPO', 'PdCl2(TPPO)'], ['PdCl2TPPO2', 'PdCl2(TPPO)2'], ['ZnTPPpy', 'Zn(TPP)(py)']]) expect(state(a), a).toEqual(state(b));
    // (no source needed, the charges of two perchlorates, acetates or a sulfate: cobalt(II), nickel(II), palladium(II), copper(II))
    for (const text of ['PdCl2TPPO2', 'Co(ClO4)2TPPO2', 'Ni(ClO4)2TPPO2', 'Pd(O2CMe)2TPPO2', 'Pd(TFA)2TPPO2', 'Ru(PPh3)2Cl2TPPO2', 'CuSO4TPPO2', 'CoTPPO2(ClO4)2']) expect(state(text), text).toEqual([[2, []]]);
    // (one that no list has is said to be unread, not counted atom by atom)
    for (const text of ['FeTPPF20', 'ZnTPPS4', 'ZnTTPP']) expect(state(text)[0][1], text).not.toEqual([]);
    // (vanadium(IV): an oxide, 2−, and a porphyrin, 2−)
    expect(state('VOTPP')).toEqual([[4, []]]);
  });
  it('counts a sulfonate, a sulfamate or an alkyl sulfate or carbonate as one ligand of charge 1−', () => {
    for (const text of ['PdCODSO3Me', 'PdCODSO4Me', 'PdSO3NiPr2', 'PdSO3NHBn', 'PdSO3NHtBu', 'PdSO3N(Me)2', 'Cu(SO4Me)', 'Pd(CO3Me)(PPh3)2', 'PdSO3NMeEt', 'PdSO3NHC2H5', 'PdSO3NH(Me)', 'PdSO3N(Me)(Et)', 'PdSO3N(C6H5)2', 'CuSO4C4H9', 'CuSO4cHx', 'CuSO3C2F5']) expect(state(text), text).toEqual([[1, []]]);
    for (const text of ['RuCpSO3Me', 'RuCpCO3Et', 'Cu(SO4Me)2', 'Cu(CO3Me)2', 'Cu(SO4Tol)2', 'Cu(SO4s-Bu)2', 'Cu(SO4p-Tol)2', 'Cu(SO4(Me))2', 'PdSO3N(Me)2Cl', 'Ru(Cp*)SO3Me']) expect(state(text), text).toEqual([[2, []]]);
    for (const text of ['VO3Me(py)', 'VO3Me(H2O)']) expect(state(text), text).toEqual([[5, []]]);
    for (const text of ['VOSO4Me', 'VOSO3Me', 'VOSO3NMe2', 'VOSO3(CF3)', 'OsOSO4Me', 'OsOCO3Me', 'VOSO3NH(tBu)']) expect(state(text), text).toEqual([[3, []]]);
  });
  it('reads a ligand in small letters straight after the metal', () => {
    for (const [a, b] of [['PdbpySO3', 'Pd(bpy)SO3'], ['PdphenSO3', 'Pd(phen)SO3'], ['PdbpyCl2', 'Pd(bpy)Cl2'], ['Feacac3', 'Fe(acac)3']]) expect(state(a), a).toEqual(state(b));
    expect(state('PdbpyCl2')).toEqual([[2, []]]);
    // (a word is not)
    expect(state('Copy')[0][1]).not.toEqual([]);
    // (nor is a free porphyrin in brackets taken apart)
    expect(state('Zn(H2TPP)Cl2')).toEqual([[2, []]]);
  });
  it('reads the anions of acids for Electron Count as the label itself is read, whatever group they have', () => {
    // (no source needed: each is one sulfonate, sulfamate, sulfate or carbonate of charge 1−, so the metal's state is their number and the halides')
    for (const [text, ox] of [['Pd(SO3(CF3))2', 2], ['Cu(SO3(Me))2', 2], ['Cu(SO4(Me))2', 2], ['PdSO3NH(p-Tol)', 1], ['PdSO3NHC6F5', 1], ['PdSO3N(C4H9)2', 1], ['PdSO3NMe2Cl', 2], ['PdSO3NH2Cl', 2], ['PdSO3MeCl', 2], ['PdSO3CF3Cl', 2], ['PdOSO3Me', 1], ['PdenSO3Me', 1], ['PdPPh3SO3Me', 1], ['Cu(CH2)3SO3Me', 1], ['NaSO3NMe2', 1], ['VOSO3Me', 3]] as const) expect(state(text), text).toEqual([[ox, []]]);
    expect(state('PdacacSO3Me')).toEqual([[2, []]]);
    // (an SO3 or CO3 of its own is still a sulfite or carbonate, and a ring's sulfonate is the ring's)
    for (const [text, ox] of [['PdSO3(PPh3)2', 2], ['Pd(SO3)(PPh3)2', 2], ['CuCO3', 2], ['PdOC6H4SO3Me', 1]] as const) expect(state(text), text).toEqual([[ox, []]]);
  });
  it('builds an alkyl sulfonate or sulfate with brackets of its own, before a halide or from its O by an O', () => {
    for (const [text, smiles] of [['Pd(SO3(CF3))2', 'FC(F)(F)S(=O)(=O)O[Pd]OS(=O)(=O)C(F)(F)F'], ['Cu(SO4(Me))2', 'COS(=O)(=O)O[Cu]OS(=O)(=O)OC'], ['PdSO3MeCl', 'CS(=O)(=O)O[Pd]Cl'], ['PdSO3NMe2Cl', 'CN(C)S(=O)(=O)O[Pd]Cl'], ['PdOSO3Me', 'COS(=O)(=O)O[Pd]'], ['VOSO3Me', 'CS(=O)(=O)O[V]=O']] as const) expect(read(text, 0, false).smiles, text).toBe(canon(smiles));
  });
  it('TPPO2 is the porphyrin with an O2 only on a metal that takes one, with no other ligand of two places', () => {
    // (Jones, Summerville and Basolo, Chem. Rev. 1979, 79, 139: the dioxygen complexes of metal porphyrins; triphenylphosphine oxide is a ligand of one place)
    for (const [text, plain] of [['ZnTPPO2', 'Zn(TPPO)2'], ['ZnTPPO4', 'Zn(TPPO)4'], ['CoTPPO4', 'Co(TPPO)4'], ['FeTPPO4', 'Fe(TPPO)4'], ['LaTPPO6', 'La(TPPO)6'], ['Co(TMEDA)TPPO2', 'Co(TMEDA)(TPPO)2'], ['Pd(BINAP)TPPO2', 'Pd(BINAP)(TPPO)2'], ['CoTPPO2Cl2', 'CoCl2(TPPO)2'], ['CoTPPO2', 'Co(TPP)O2'], ['FeTPPO2(py)', 'Fe(TPP)O2(py)'], ['FeTPPO2(1-MeIm)', 'Fe(TPP)O2(1-MeIm)']] as const) expect([read(text, 0, false).smiles, state(text)], text).toEqual([read(plain, 0, false).smiles, state(plain)]);
  });
});

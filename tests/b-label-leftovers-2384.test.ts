// @vitest-environment jsdom
//
// What was left of the label batch: diazo groups, phosphines with tert-butyls, halides typed before the metal, metals with only neutral
// ligands, and a plain bold or hashed bond drawn towards a label between two bonds.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { chiralPrefs } from '../src/chem/chiral-flag';
import { expandBetween } from '../src/chem/expand-bridge';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { LiveStereo } from '../src/chem/live-stereo';
import { mirrorRule, stereoAnchor, stereoTags } from '../src/chem/stereo';
import { chiralShown } from '../src/chem/shown-configuration';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { Doc, type BondDisplay } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with methyls on it. */
function drawn(label: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }, files = false): string => canonical(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock);

describe('a diazo group written in a label', () => {
  // Structures by name in PubChem: diazomethane, ethyl diazoacetate, trimethylsilyldiazomethane, phenyldiazomethane, dimethyl diazomalonate
  it.each([
    ['CH2N2', 'C=[N+]=[N-]'], ['H2CN2', 'C=[N+]=[N-]'], ['EtO2CCHN2', 'CCOC(=O)C=[N+]=[N-]'], ['N2CHCO2Et', 'CCOC(=O)C=[N+]=[N-]'], ['N2=CHCO2Et', 'CCOC(=O)C=[N+]=[N-]'],
    ['N2CHSiMe3', 'C[Si](C)(C)C=[N+]=[N-]'], ['PhCHN2', '[N-]=[N+]=Cc1ccccc1'], ['MeO2CC(N2)CO2Me', 'COC(=O)C(=[N+]=[N-])C(=O)OC'],
  ])('%s on its own is that compound', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); expect(warned(drawn(label))).toBe(''); });
  // no source needed: a methyl on the carbon the label writes first or last, beside its diazo group
  it.each([['COCHN2', 'CC(=O)C=[N+]=[N-]'], ['CHN2', 'CC=[N+]=[N-]'], ['N2HC', 'CC=[N+]=[N-]'], ['C(N2)CO2Et', 'CCOC(=O)C(C)=[N+]=[N-]']])('%s takes a bond by its carbon', (label, smiles) => {
    expect(saved(drawn(label, 1))).toBe(canonical(smiles));
  });
  it('flags the whole molecule on a bond, and leaves a hydrazine one', () => {
    for (const label of ['EtO2CCHN2', 'N2CHCO2Et', 'CH2N2', 'PhCHN2']) expect(warned(drawn(label, 1)), label).not.toBe('');
    // no source needed: ethylhydrazine and phenylhydrazine as their formulas write them
    expect(saved(drawn('CH2N2H3', 1))).toBe(canonical('CCNN'));
    expect(saved(drawn('NHNH2', 1))).toBe(canonical('CNN'));
    // no source needed: ethyl carbazate and thiosemicarbazide's group, with the hydrogens and the sulfur as they are written
    expect(saved(drawn('EtO2CN2H3'))).toBe(canonical('CCOC(=O)NN'));
    expect(saved(drawn('N2HCSNH2', 1))).toBe(canonical('CNNC(N)=S'));
  });
  // Structures by name in PubChem: 1-diazopropan-2-one, dimethyl (1-diazo-2-oxopropyl)phosphonate, tosyldiazomethane, 2-diazo-1-phenylpropan-1-one
  it.each([
    ['AcCHN2', 'CC(=O)C=[N+]=[N-]'], ['(MeO)2P(O)C(N2)COMe', 'COP(=O)(OC)C(=[N+]=[N-])C(C)=O'], ['TsCHN2', 'Cc1ccc(cc1)S(=O)(=O)C=[N+]=[N-]'], ['PhCOC(N2)Me', 'CC(=[N+]=[N-])C(=O)c1ccccc1'], ['PhCOC(=N2)Me', 'CC(=[N+]=[N-])C(=O)c1ccccc1'],
  ])('%s is the diazo compound', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); expect(warned(drawn(label))).toBe(''); });
  // Structures by name in PubChem: trimethylsilyl(phenyl)diazomethane, trimethyl diazophosphonoacetate, ethyl diazo(phenylsulfonyl)acetate, bis(phenylsulfonyl)diazomethane, bromo(diazo)phenylmethane, diazo(methoxy)phenylmethane
  it.each([
    ['PhC(N2)SiMe3', 'C[Si](C)(C)C(=[N+]=[N-])c1ccccc1'], ['MeO2CC(N2)P(O)(OMe)2', 'COC(=O)C(=[N+]=[N-])P(=O)(OC)OC'], ['EtO2CC(=N2)SO2Ph', 'CCOC(=O)C(=[N+]=[N-])S(=O)(=O)c1ccccc1'],
    ['PhSO2CN2SO2Ph', 'O=S(=O)(c1ccccc1)C(=[N+]=[N-])S(=O)(=O)c1ccccc1'], ['PhC(N2)Br', 'BrC(=[N+]=[N-])c1ccccc1'], ['PhC(N2)OMe', 'COC(=[N+]=[N-])c1ccccc1'],
  ])('%s has its diazo group beside a silicon, phosphorus, sulfur, oxygen or halogen', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); expect(warned(drawn(label))).toBe(''); });
  // no source needed: the text's own atoms, each NO2 as one group (nitrodiazomethane and dinitrodiazomethane by name in PubChem)
  it.each([['O2NCHN2', 'C(=[N+]=[N-])[N+](=O)[O-]'], ['O2NCN2NO2', 'C(=[N+]=[N-])([N+](=O)[O-])[N+](=O)[O-]'], ['EtO2CN2NO2', 'CCOC(=O)N=N[N+](=O)[O-]'], ['O2NCN2CO2Et', 'CCOC(=O)C(=[N+]=[N-])[N+](=O)[O-]']])('%s keeps its nitro groups', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    if (label !== 'EtO2CN2NO2') expect(warned(drawn(label, 1))).not.toBe('');
  });
  // no source needed: the text's own atoms, whose ester or nitrile carbon has no bond left for a diazo group
  it.each([
    ['EtO2CN2CH2N2CO2Et', 'CCOC(=O)N=NCN=NC(=O)OCC'], ['EtO2C(N2)CO2Et', 'CCOC(=O)N=NC(=O)OCC'], ['EtO2CN2CH2Ph', 'CCOC(=O)N=NCc1ccccc1'], ['EtO2CN2NMe2', 'CCOC(=O)N=NN(C)C'], ['NCN2CN', 'N#CN=NC#N'], ['NCN2C6H4N2CN', 'N#CN=Nc1ccc(N=NC#N)cc1'],
  ])('%s has azo groups', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); expect(warned(drawn(label))).toBe(''); });
  // Azobenzene, azomethane and azodicarboxylates by name in PubChem: diethyl, diisopropyl and di-tert-butyl azodicarboxylate
  it.each([['EtO2CN2CO2Et', 'CCOC(=O)N=NC(=O)OCC'], ['iPrO2CN2CO2iPr', 'CC(C)OC(=O)N=NC(=O)OC(C)C'], ['BocN2Boc', 'CC(C)(C)OC(=O)N=NC(=O)OC(C)(C)C'], ['PhN2Ph', 'c1ccc(cc1)N=Nc1ccccc1'], ['CH3N2CH3', 'CN=NC']])('%s is an azo compound, not a diazo one', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
  it('a carbonyl after an N2 on a bond is an azo group, and each N2 of two is read', () => {
    // no source needed: each written out from its label, the first with a methyl on its N
    expect(saved(drawn('N2CONH2', 1))).toBe(canonical('CN=NC(N)=O'));
    expect(saved(drawn('N2CHCOCHN2'))).toBe(canonical('[N-]=[N+]=CC(=O)C=[N+]=[N-]'));
    expect(warned(drawn('GeCl2(dioxane)', 1))).toContain('bonds');
  });
});

describe('azo compounds written as one label', () => {
  // Structures by name in PubChem: azo-tert-butane, 2,2'-azobis(2-methylpropionitrile), azoethane, 1,1'-azobutane, hexafluoroazomethane,
  // 2,2'-azopropane, azobenzene, 4-methoxyazobenzene, 1,4-bis(phenylazo)benzene, diethyl azodicarboxylate
  it.each([
    ['Me3CN2CMe3', 'CC(C)(C)N=NC(C)(C)C'], ['Me3CN=NCMe3', 'CC(C)(C)N=NC(C)(C)C'], ['(CH3)3CN2C(CH3)3', 'CC(C)(C)N=NC(C)(C)C'], ['NCC(Me)2N2C(Me)2CN', 'CC(C)(C#N)N=NC(C)(C)C#N'],
    ['C2H5N2C2H5', 'CCN=NCC'], ['CF3N2CF3', 'FC(F)(F)N=NC(F)(F)F'], ['NCCMe2N2CMe2CN', 'CC(C)(C#N)N=NC(C)(C)C#N'], ['CH3(CH2)3N2(CH2)3CH3', 'CCCCN=NCCCC'], ['Me2CHN2CHMe2', 'CC(C)N=NC(C)C'], ['Me2CHN=NCHMe2', 'CC(C)N=NC(C)C'], ['(Ph)N2(Ph)', 'c1ccc(cc1)N=Nc1ccccc1'],
    ['C6H5N2C6H5', 'c1ccc(cc1)N=Nc1ccccc1'], ['PhN2(C6H4OMe)', 'COc1ccc(cc1)N=Nc1ccccc1'], ['PhN2C6H4N2Ph', 'c1ccc(cc1)N=Nc1ccc(cc1)N=Nc1ccccc1'], ['EtOC(O)N2C(O)OEt', 'CCOC(=O)N=NC(=O)OCC'],
  ])('%s', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); expect(warned(drawn(label))).toBe(''); });
  it('reads each of two azo or diazo groups', () => {
    // no source needed: each written out from its label
    for (const [label, smiles] of [['CH3N2CH2CH2N2CH3', 'CN=NCCN=NC'], ['PhN2CH2N2Ph', 'c1ccc(cc1)N=NCN=Nc1ccccc1'], ['N2CHN2Ph', '[N-]=[N+]=CN=Nc1ccccc1']]) expect(saved(drawn(label)), label).toBe(canonical(smiles));
    // (a carbon with a bond too many is still flagged)
    expect(warned(drawn('N2CHCH2N2'))).toContain('5 bonds');
    expect(warned(drawn('Me3CN2'))).toContain('5 bonds');
  });
  it('a label of thousands of N2 is left unread, not an error', () => {
    for (const label of [`Ph${'N2CH2'.repeat(3000)}N2Ph`, `${'N2CHCO'.repeat(3000)}CHN2`]) expect(() => labelTip(label, [])).not.toThrow();
  });
  it('keeps an acyl after N2H one, and a diazo salt', () => {
    // no source needed: the acetyl is written C(O)Me; sodium diazoacetate by name in PubChem
    expect(saved(drawn('N2HC(O)Me', 1))).toMatch(/C\(C\)=O|C\(=O\)/);
    expect(labelTip('N2CHCO2Na', [])?.formula).toBe('C2HN2NaO2');
  });
});

describe('groups written first with a double bond after their atom', () => {
  // Structures by name in PubChem: acetone, isobutene, phosgene, tetrafluoroethylene, dimethyl sulfoxide, trimethylphosphine oxide, methylenetriphenylphosphorane, acetone azine
  it.each([['Me2C=O', 'CC(C)=O'], ['Me2C=CH2', 'CC(C)=C'], ['Cl2C=O', 'O=C(Cl)Cl'], ['F2C=CF2', 'FC(F)=C(F)F'], ['Me2S=O', 'CS(C)=O'], ['Me3P=O', 'CP(C)(C)=O'], ['Ph3P=CH2', 'C=P(c1ccccc1)(c1ccccc1)c1ccccc1'], ['Me2C=NN=CMe2', 'CC(C)=NN=C(C)C']])('%s', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
});

describe('a nitrile, azide or nitro group written first, joined by what is written last', () => {
  // no source needed: each written out from its label, with a methyl on the atom it ends in
  it.each([['NO2CH2CO2', 'COC(=O)C[N+](=O)[O-]'], ['NCCH2CO2', 'COC(=O)CC#N'], ['NCCH=CH', 'CC=CC#N'], ['N3CH=CH', 'CC=CN=[N+]=[N-]']])('%s on a bond', (label, smiles) => {
    expect(saved(drawn(label, 1))).toBe(canonical(smiles));
    expect(warned(drawn(label, 1))).toBe('');
  });
  // Structures by name in PubChem: hydrogen azide, isocyanic acid, isothiocyanic acid
  it.each([['N3H', 'N=[N+]=[N-]'], ['OCNH', 'N=C=O'], ['SCNH', 'N=C=S']])('%s alone is that acid', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label, 1))).toContain('bonds');
  });
  it('NCAr, N3Ar and SCNAr are joined by their aryl group', () => {
    expect(saved(drawn('NCAr', 1))).toBe(canonical('C*C#N'));
    expect(saved(drawn('N3Ar', 1))).toBe(canonical('C*N=[N+]=[N-]'));
    expect(saved(drawn('SCNAr', 1))).toBe(canonical('C*N=C=S'));
  });
  it('and keeps what is written after the aryl group', () => {
    // no source needed: each written out from its label, with a methyl on its aryl group
    for (const [label, smiles] of [['O2NArBr', 'C*(Br)[N+](=O)[O-]'], ['N3ArMe', 'C*(C)N=[N+]=[N-]'], ['SCNArCl', 'C*(Cl)N=C=S'], ['NCArOMe', 'C*(OC)C#N']]) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
    // (joined by its other end where that has room, O2NArO as O2NC6H4O, and whole on its own)
    for (const [label, smiles] of [['O2NArO', 'CO*[N+](=O)[O-]'], ['O2NArNH', 'CN*[N+](=O)[O-]'], ['NCArCO', 'CC(=O)*C#N'], ['O2NArSO2', 'CS(=O)(=O)*[N+](=O)[O-]']]) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
    for (const [label, smiles] of [['NCArC6H4Br', 'C*(C#N)c1ccc(Br)cc1'], ['NCArZnCl', 'C*(C#N)[Zn]Cl'], ['O2NArMgBr', 'C*([N+](=O)[O-])[Mg]Br'], ['O2NArCH2CH2', 'CCC*[N+](=O)[O-]'], ['NCArC6H4O', 'COc1ccc(*C#N)cc1'], ['O2NArCHO', 'C*(C=O)[N+](=O)[O-]'], ['NCHetCH2', 'CC*C#N'], ['O2NArI(OAc)2', 'C*(I(OC(C)=O)OC(C)=O)[N+](=O)[O-]']]) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
    for (const [label, smiles] of [['O2NArO', 'O*[N+](=O)[O-]'], ['NCArCO', 'O=C*C#N'], ['NCArZnCl', 'N#C*[Zn]Cl']]) expect(saved(drawn(label)), label).toBe(canonical(smiles));
    for (const [label, smiles] of [['O2NArBr', 'Br*[N+](=O)[O-]'], ['NCArOMe', 'CO*C#N'], ['O2NHetAr', '*[N+](=O)[O-]']]) expect(saved(drawn(label)), label).toBe(canonical(smiles));
  });
});

describe('groups in brackets written with their own groups first', () => {
  // Structures by name in PubChem: hexamethyldisilazane, hexamethylphosphoramide, tetramethylurea, diisopropyl ketone, di-tert-butyl ketone,
  // 1,1-bis(diphenylphosphino)methane, 1,3-dimethylurea, malonic acid, diisopropyl ether, hexafluoroacetone, bis(tributyltin) oxide, tetrakis(dimethylamido)titanium, tris(dimethylamino)phosphine
  it('reads brackets in brackets many levels deep at once', () => {
    // no source needed: a chain of eighteen oxygens, as many as are typed. Each level more took over three times as long
    const deep = '('.repeat(17) + 'MeO' + ')O'.repeat(17), start = performance.now();
    expect(saved(drawn(deep, 1))).toBe(canonical(`C${'O'.repeat(18)}C`));
    expect(performance.now() - start).toBeLessThan(2000);
  }, 60_000);
  it.each([['(Me3Si)2NH', 'C[Si](C)(C)N[Si](C)(C)C'], ['(Me2N)3P=O', 'CN(C)P(=O)(N(C)C)N(C)C'], ['(Me2N)2C=O', 'CN(C)C(=O)N(C)C'], ['(Me2CH)2C=O', 'CC(C)C(=O)C(C)C'], ['(Me3C)2C=O', 'CC(C)(C)C(=O)C(C)(C)C'],
    ['(Me2CH)2O', 'CC(C)OC(C)C'], ['(F3C)2C=O', 'FC(F)(F)C(=O)C(F)(F)F'], ['(Bu3Sn)2O', 'CCCC[Sn](CCCC)(CCCC)O[Sn](CCCC)(CCCC)CCCC'], ['Ti(NMe2)4', 'CN(C)[Ti](N(C)C)(N(C)C)N(C)C'], ['Ti(Me2N)4', 'CN(C)[Ti](N(C)C)(N(C)C)N(C)C'], ['P(Me2N)3', 'CN(C)P(N(C)C)N(C)C'], ['(Ph2P)2CH2', 'C(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['(MeHN)2C=O', 'CNC(=O)NC'], ['(HO2C)2CH2', 'OC(=O)CC(=O)O']])('%s', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
  // Structures by name in PubChem: 3-diazopentane-2,4-dione, diethyl diazomalonate, dimethyl methylenemalonate
  it.each([['(MeCO)2CN2', 'CC(=O)C(=[N+]=[N-])C(C)=O'], ['(EtO2C)2CN2', 'CCOC(=O)C(=[N+]=[N-])C(=O)OCC'], ['(MeO2C)2C=CH2', 'COC(=O)C(=C)C(=O)OC']])('%s, an acyl or ester group twice', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
});

describe('ligands and complexes written in other ways', () => {
  // no source needed: each ligand is written out from its name, di-tert-butyl(p-tolyl)phosphine, dimethyl sulfide and so on
  it.each([
    ['TolPtBu2', 'Cc1ccc(P(C(C)(C)C)C(C)(C)C)cc1'], ['MePtBu2', 'CP(C(C)(C)C)C(C)(C)C'], ['PtBuPh2', 'CC(C)(C)P(c1ccccc1)c1ccccc1'], ['AdPtBu2', 'CC(C)(C)P(C(C)(C)C)C12CC3CC(CC(C3)C1)C2'], ['(Me2S)', 'CSC'],
    ['PdCl2((MeO)3P)2', 'Cl[Pd]Cl.COP(OC)OC.COP(OC)OC'], ['Pd(MeOPPh2)2', '[Pd].COP(c1ccccc1)c1ccccc1.COP(c1ccccc1)c1ccccc1'], ['PdCl2(Me2SO)2', 'Cl[Pd]Cl.CS(C)=O.CS(C)=O'],
    ['o-TolPtBu2', 'Cc1ccccc1P(C(C)(C)C)C(C)(C)C'], ['3,5-XylPtBu2', 'Cc1cc(C)cc(P(C(C)(C)C)C(C)(C)C)c1'], ['ArPtBu2', '*P(C(C)(C)C)C(C)(C)C'], ['PtBu2Ar', '*P(C(C)(C)C)C(C)(C)C'], ['ClAu(3,5-XylPtBu2)', 'Cl[Au].Cc1cc(C)cc(P(C(C)(C)C)C(C)(C)C)c1'], ['(TolPtBu2)', 'Cc1ccc(P(C(C)(C)C)C(C)(C)C)cc1'],
    ['PdCl2(o-TolPPh2)2', 'Cl[Pd]Cl.Cc1ccccc1P(c1ccccc1)c1ccccc1.Cc1ccccc1P(c1ccccc1)c1ccccc1'], ['Cl2Ge(1,4-dioxane)', 'Cl[Ge]Cl.C1COCCO1'],
    ['GeCl2(dioxane)', 'Cl[Ge]Cl.C1COCCO1'], ['GeCl2·dioxane', 'Cl[Ge]Cl.C1COCCO1'],
  ])('%s reads as its name says', (label, smiles) => { expect(saved(drawn(label))).toBe(canonical(smiles)); });
  it('platinum alkyls stay platinum', () => {
    for (const label of ['PtMe2', 'Me3PtBu', 'Me3PtI', 'Me2PtBu2', 'MePtBu']) expect(saved(drawn(label)), label).toMatch(/Pt/);
  });
  it('a phosphine without brackets before an acetate or triflate leaves it on the metal', () => {
    for (const [label, same] of [['PdPPh3OAc', 'Pd(OAc)(PPh3)'], ['AgPPh3OTf', 'Ag(OTf)(PPh3)'], ['AuPPh3NTf2', 'Au(NTf2)(PPh3)']]) expect(saved(drawn(label)), label).toBe(saved(drawn(same)));
  });
  it('two acetates or triflates without brackets are two', () => {
    for (const [label, same] of [['Pd(PPh3)OAc2', 'Pd(PPh3)(OAc)2'], ['PdPPh3OAc2', 'Pd(PPh3)(OAc)2'], ['PdOAc2', 'Pd(OAc)2'], ['CuOTf2', 'Cu(OTf)2'], ['PdOAc2-', 'Pd(OAc)2-'], ['CuOTf2+', 'Cu(OTf)2+'], ['PdOAc-', 'Pd(OAc)-'], ['PdOTf+', 'Pd(OTf)+'], ['PdOPh-', 'Pd(OPh)-']]) expect(saved(drawn(label)), label).toBe(saved(drawn(same)));
  });
  it('counts the electrons of halides written before the metal', () => {
    // Pd(II) and Pt(II) with 16, Ir(I) with 16 (Vaska's complex), Au(I) with 14: Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, chapter 24
    const count = (label: string) => { const { doc, id } = drawn(label), c = countElectrons(doc, id)[0]; return [c.oxidation, c.electrons]; };
    expect(count('Cl2Pd(PPh3)2')).toEqual([2, 16]);
    expect(count('Cl2Pt(SMe2)2')).toEqual([2, 16]);
    expect(count('ClIr(CO)(PPh3)2')).toEqual([1, 16]);
    expect(count('ClAu(PPh3)')).toEqual([1, 14]);
  });
  it('counts two acetates or triflates without brackets as two anions', () => {
    // no source needed: the same formula with its brackets, a metal(II) with two X ligands
    for (const [label, same] of [['PdOAc2', 'Pd(OAc)2'], ['CuOTf2', 'Cu(OTf)2'], ['PdPPh3OAc2', 'Pd(PPh3)(OAc)2'], ['RhOPiv3', 'Rh(OPiv)3']]) {
      const count = (text: string) => { const { doc, id } = drawn(text), c = countElectrons(doc, id)[0]; return [c.oxidation, c.dn, c.electrons, c.classification]; };
      expect(count(label), label).toEqual(count(same));
    }
    const { doc, id } = drawn('PdOAc2');
    expect(countElectrons(doc, id)[0]).toMatchObject({ oxidation: 2, dn: 8, x: 2 });
  });
  it('leaves a chain in brackets after the metal a chain', () => {
    // no source needed: a propane-1,3-diyl on the methyl drawn beside it, with MgBr at its end
    expect(saved(drawn('BrMg(CH2)3', 1))).toBe(canonical('CCC[CH2][Mg]Br'));
    expect(saved(drawn('BrMg(CH2CH2)2', 1))).toBe(canonical('CCCC[CH2][Mg]Br'));
    expect(saved(drawn('BrMg(C6H4)', 1))).toBe(canonical('Cc1ccc([Mg]Br)cc1'));
    expect(saved(drawn('BrMg(CMe2CH2)', 1))).toBe(canonical('CC[C](C)(C)[Mg]Br'));
    for (const [label, smiles] of [['BrMg(CEt2CH2)', 'CC[C](CC)(CC)[Mg]Br'], ['BrMg(CMe(Et)CH2)', 'CC[C](C)(CC)[Mg]Br'], ['BrMg(SiMe2CH2)', 'CC[Si](C)(C)[Mg]Br'], ['BrMg(CCl2CH2)', 'CC[C](Cl)(Cl)[Mg]Br'], ['BrMg(OCMe2CH2)', 'CCC(C)(C)O[Mg]Br']]) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
    // (one group on the metal, with no bond left at its end, is no chain: the drawing is joined by the metal)
    for (const [label, smiles] of [['ClSn(CMe3)', 'CC(C)(C)[Sn](C)Cl'], ['ClZn(CF3)', 'C[Zn](Cl)C(F)(F)F'], ['ClMg(SiMe3)', 'C[Mg](Cl)[Si](C)(C)C'], ['ClZn(SiPr)', 'CC(C)S[Zn](C)Cl'], ['ClZn(CN)', 'C[Zn](Cl)C#N']]) expect(saved(drawn(label, 1)), label).toBe(canonical(smiles));
    // (and a methyl or tert-butyl in brackets one group on the metal)
    expect(saved(drawn('Cl2Zr(C(CH3)3)2'))).toBe(saved(drawn('ZrCl2(CMe3)2')));
  });
  it('gives a metal with only neutral ligands no hydrogens', () => {
    for (const label of ['(PPh3)2Pb', '(CO)4In', 'Al(THF)']) expect(saved(drawn(label)), label).not.toMatch(/\[\w+H\d?\]/);
  });
});

describe('a plain bold or hashed bond drawn towards a label between two bonds', () => {
  const at = (doc: Doc, deg: number, x: number, y: number, z: number, more = {}) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return doc.addAtom(x * c - y * s, x * s + y * c, z, more).id; };
  /** HOCH2–label–CH2NH2 in a zigzag turned by `deg`, with a plain bold or hashed bond drawn from one neighbor towards it; `z`: the label's group drawn out, pointing away from both. */
  function chain(label: string, deg: number, second: boolean, display: BondDisplay, z?: number, flip = 1): { doc: Doc; id: number } {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const a = at(doc, deg, 0, 0, 6, z ? {} : { label }), l = at(doc, deg, -17, 10 * flip, 6), r = at(doc, deg, 17, 10 * flip, 6);
      doc.addBond(l, at(doc, deg, -34, 0, 8)); doc.addBond(r, at(doc, deg, 34, 0, 7));
      if (z) doc.addBond(a, at(doc, deg, 0, -20 * flip, z));
      for (const [end, look] of [[l, second ? 'solid' : display], [r, second ? display : 'solid']] as const) if (look === 'solid') doc.addBond(a, end); else doc.addBond(end, a, 1, look);
      return a;
    });
    return { doc, id };
  }
  const each = (fn: (deg: number, second: boolean, display: BondDisplay, flip: number) => void) => { for (const deg of [0, 40, 115, 200, 290]) for (const second of [false, true]) for (const display of ['bold', 'hash'] as const) for (const flip of [1, -1]) fn(deg, second, display, flip); };
  it.each([['CHMe', 6], ['CHOH', 8], ['CHCl', 17]])('%s reads as its group drawn out does', (label, z) => {
    each((deg, second, display, flip) => {
      const out = saved(chain(label, deg, second, display, z, flip)), told = chain(label, deg, second, display, undefined, flip);
      expect(out).toMatch(/@/);
      expect([saved(told), saved(told, true)], `${deg} ${second} ${display} ${flip}`).toEqual([out, out]);
    });
  });
  it.each(['CH(OH)CH2', 'CH2CH(OH)', 'CHMeO', 'CMe(OH)CH2', 'CH2CH2', 'CONH'])('%s says the same after Expand Label', (label) => {
    let centers = 0;
    each((deg, second, display, flip) => {
      const { doc, id } = chain(label, deg, second, display, undefined, flip), before = saved({ doc }), file = saved({ doc }, true);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect(doc.atoms.get(id)!.label).toBeNull();
      expect([before, file], `${deg} ${second} ${display} ${flip}`).toEqual([saved({ doc }), saved({ doc })]);
      if (before.includes('@')) centers++;
    });
    // (nor CMe(OH)CH2, which doesn't say which side its Me and OH are on: tests/label-two-groups-2415.test.ts)
    expect(centers > 0).toBe(!/^(?:CH2CH2|CONH|CMe\(OH\)CH2)$/.test(label));
  });
  it('a stereo group on a label is its stereocentre\'s, first or later, before and after Expand Label', () => {
    for (const label of ['CHMe', 'CH(OH)CH2', 'CH2CH(OH)', 'OCH(Me)', 'COCH(Me)', 'CMe2CH(OH)', 'CF2CH(OH)', 'SO2CH(OH)']) {
      const { doc, id } = chain(label, 0, /^(?:C[OH]|O|CMe|CF|SO)2?C/.test(label), 'bold');
      doc.edit('Stereo Group', () => doc.updateAtom(id, { enhStereo: { type: 'and', group: 1 } }));
      const grouped = () => {
        const text = toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock, at = /STERAC1 ATOMS=\(1 (\d+)\)/.exec(text)?.[1], m = RDKit.get_mol(text);
        try { return [Object.keys(JSON.parse(m.get_stereo_tags()).CIP_atoms).length, JSON.parse(m.get_stereo_tags()).CIP_atoms.map(([k]: [number]) => String(k + 1)).join() === at, m.get_cxsmiles().includes('&1')]; } finally { m.delete(); }
      };
      expect(grouped(), label).toEqual([1, true, true]);
      if (label === 'CHMe') continue;
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect(grouped(), `${label} expanded`).toEqual([1, true, true]);
    }
  });
  // no source needed: the R or S is compared with the one of the same drawing with its label expanded
  it('a label shows the R or S of the atom it writes, first or later, as after Expand Label', async () => {
    const shown = async (doc: Doc) => { const live = new LiveStereo(doc, async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, 'undecided', j.generic))); await live.update(); return live; };
    for (const label of ['CHMe', 'CH(OH)CH2', 'CH2CH(OH)', 'CH2CH(F)', 'CH2CH(NH2)', 'OCH(Me)', 'CH2CHMe', 'COCH(Me)', 'CMe2CH(OH)', 'CF2CH(OH)', 'SO2CH(OH)', 'CH2CH2', 'CMe(OH)CH2', 'CH2CMe(OH)']) {
      let told = 0;
      for (const [deg, second, display, flip] of (() => { const all: [number, boolean, BondDisplay, number][] = []; each((...x) => all.push(x)); return all; })()) {
        const { doc, id } = chain(label, deg, second, display, undefined, flip), before = await shown(doc), own = before.atom(id) ?? null, all = [...before.atomEntries()];
        doc.edit('Expand Label', () => { expandBetween(doc, id); });
        const after = [...(await shown(doc)).atomEntries()].map(([, l]) => l);
        if (/CMe\(/.test(label)) { expect(own, label).toBe(null); continue; }
        expect(all.map(([, l]) => l), `${label} ${deg} ${second} ${display} ${flip}`).toEqual(after);
        expect(own, `${label} ${deg} ${second} ${display} ${flip}`).toBe(after[0] ?? null);
        if (own) told++;
      }
      expect(told > 0, label).toBe(!/CH2CH2|CMe\(/.test(label));
    }
  });
  // no source needed: the R or S is compared with the one of the same drawing with its label expanded
  it('a wedge from the later of two atoms that both can have an R or S is that one\'s', async () => {
    const shown = async (doc: Doc) => { const live = new LiveStereo(doc, async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, 'undecided', j.generic))); await live.update(); return live; };
    for (const label of ['CHMeCH(OH)', 'CH(OH)CH(OH)']) for (const flip of [1, -1]) for (const display of ['wedge', 'hashWedge', 'bold', 'hash'] as const) {
      const { doc, id } = chain(label, 0, true, 'solid', undefined, flip);
      doc.edit('Wedge', () => { const b = [...doc.bonds.values()].find((x) => x.a1 === id && doc.atoms.get(x.a2)!.x > 0)!; doc.updateBond(b.id, { display }); });
      const own = (await shown(doc)).atom(id);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      const after = [...(await shown(doc)).atomEntries()].map(([, l]) => l);
      expect(after, `${label} ${flip} ${display}`).toHaveLength(1);
      expect(own, `${label} ${flip} ${display}`).toBe(after[0]);
    }
  });
  // no source needed: the R or S is compared with the one of the same drawing with its label expanded
  it('a plain bold bond that is the next atom\'s leaves the label\'s wedge its own', async () => {
    const shown = async (doc: Doc) => { const live = new LiveStereo(doc, async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, 'undecided', j.generic))); await live.update(); return live; };
    for (const label of ['CHMeCH(OH)', 'CH(OH)CH(OH)']) for (const plain of ['bold', 'hash', 'dash'] as const) for (const display of ['wedge', 'hashWedge'] as const) {
      const { doc, id } = chain(label, 0, true, 'solid');
      doc.edit('Wedge', () => {
        const far = [...doc.bonds.values()].find((x) => x.a1 === id && doc.atoms.get(x.a2)!.x > 0)!, near = [...doc.bonds.values()].find((x) => x.a1 === id && doc.atoms.get(x.a2)!.x < 0)!, next = near.a2;
        doc.updateBond(far.id, { display });
        // (the next atom a stereocenter, with the bond from it: it describes that atom)
        doc.addBond(next, doc.addAtom(-17, 30, 9).id);
        doc.removeBond(near.id);
        doc.addBond(next, id, 1, plain);
      });
      const own = (await shown(doc)).atom(id);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      const at = [...doc.bonds.values()].find((b) => b.display === display)!.a1;
      expect(own, `${label} ${plain} ${display}`).toBeTruthy();
      expect(own, `${label} ${plain} ${display}`).toBe((await shown(doc)).atom(at));
    }
  });
  it('a file\'s chiral flag counts a wedge at the later of the label\'s atoms too', () => {
    // (the count line's chiral flag, with wedges said to mean one enantiomer)
    const flag = (label: string, second: boolean) => { const { doc } = chain(label, 0, second, 'bold'); return toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock.split('\n')[3].slice(12, 15); };
    const was = chiralPrefs.unflagged;
    try {
      chiralPrefs.unflagged = 'absolute';
      for (const [label, second] of [['CH(OH)CH2', false], ['CH2CH(OH)', true]] as const) expect(flag(label, second), label).toBe('  1');
    } finally { chiralPrefs.unflagged = was; }
  });
  it('leaves the bond to the atom beside a label that can hold no R or S', () => {
    for (const label of ['CO', 'C(O)', 'CONH', 'CMe2', 'NMe', 'SO2', 'SiMe2', 'CH2', 'CMe(OH)']) for (const display of ['bold', 'hash'] as const) {
      const doc = new Doc();
      const [l, c] = doc.edit('Draw', () => {
        const l = doc.addAtom(0, 0, 6, { label }).id, c = doc.addAtom(-17, 10, 6).id, r = doc.addAtom(17, 10, 6).id;
        doc.addBond(c, doc.addAtom(-34, 0, 8).id); doc.addBond(c, doc.addAtom(-17, 30, 9).id); doc.addBond(r, doc.addAtom(34, 0, 7).id);
        doc.addBond(l, c, 1, display); doc.addBond(l, r);
        return [l, c];
      });
      expect(stereoAnchor(doc, doc.bondBetween(l, c)!), label).toBe(c);
      expect(saved({ doc }), label).toMatch(/@/);
    }
  });
  it('turns over with the mirror image in a ring, as on its group drawn out', () => {
    const ring = (label?: string, z?: number, order = 1): Doc => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const ids = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(20 * Math.cos(k * Math.PI / 3), 20 * Math.sin(k * Math.PI / 3), k === 3 ? 8 : 6, k === 0 && label ? { label } : {}).id);
        if (order === 2) doc.updateAtom(ids[0], { z: 16 });
        ids.forEach((id, k) => { if (k) doc.addBond(ids[k - 1], id); });
        doc.addBond(ids[5], ids[0], 1, 'bold');
        doc.addBond(ids[4], doc.addAtom(-20, -36, 9).id);
        if (z) doc.addBond(ids[0], doc.addAtom(40, 0, z).id, order);
      });
      return doc;
    };
    for (const [label, z, order] of [['CHMe', 6, 1], ['CHOH', 8, 1], ['S(O)', 8, 2]] as const) for (const doc of [ring(label), ring(undefined, z, order)]) {
      const bold = [...doc.bonds.values()].find((b) => b.display === 'bold')!;
      expect(mirrorRule(doc)(bold), label).toBe('hash');
      expect(chiralShown(doc), label).toBe(true);
    }
  });
  it('of a label with two ring atoms, only at the end that is the stereocenter', () => {
    // no source needed: 1,4-dioxan-2-ol, whose one stereocenter is the CH that has the OH
    for (const label of ['CH(OH)CH2', 'CH2CH(OH)']) for (const from of [4, 1]) {
      const doc = new Doc();
      const [bold, id] = doc.edit('Draw', () => {
        const ids = [0, 1, 2, 3, 4].map((k) => doc.addAtom(20 * Math.sin(k * 0.4 * Math.PI), -20 * Math.cos(k * 0.4 * Math.PI), k === 1 || k === 4 ? 8 : 6, k ? {} : { label }).id);
        for (let k = 1; k < 4; k++) doc.addBond(ids[k], ids[k + 1]);
        doc.addBond(ids[5 - from], ids[0]);
        return [doc.addBond(ids[from], ids[0], 1, 'bold').id, ids[0]];
      });
      const told = mirrorRule(doc)(doc.bonds.get(bold)!), shown = chiralShown(doc), before = saved({ doc });
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      const chiral = saved({ doc }).includes('@');
      expect([told, shown, before], `${label} ${from}`).toEqual([chiral ? 'hash' : 'bold', chiral, saved({ doc })]);
      expect(chiral, `${label} ${from}`).toBe((label === 'CH(OH)CH2') === (from === 4));
    }
  });
});

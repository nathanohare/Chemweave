// @vitest-environment jsdom
//
// Labels of arene complexes, metals' hydride ions, salts with their metal or a short name first or last, nitrides and imides without brackets,
// and halides of zinc with one donor.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { expandInPlace } from '../src/chem/expand';
import { genericNamesOf } from '../src/chem/markush';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { addMolfile } from '../src/io/chem-formats';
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

const ARENE = 'c1ccccc1', CO = '[C-]#[O+]', TBA = 'CCCC[N+](CCCC)(CCCC)CCCC';

describe('arene complexes', () => {
  // no source needed: benzene, toluene, mesitylene or hexamethylbenzene beside the metal and its carbonyls, as the text says
  it.each([['Cr(CO)3(C6H6)', ARENE], ['(CO)3(C6H6)Cr', ARENE], ['(C6H6)Cr(CO)3', ARENE], ['Cr(CO)3(benzene)', ARENE], ['(C6H5Me)Cr(CO)3', 'Cc1ccccc1'], ['Cr(CO)3(PhMe)', 'Cc1ccccc1'], ['Cr(CO)3(mesitylene)', 'Cc1cc(C)cc(C)c1'],
    ['(C6Me6)Cr(CO)3', 'Cc1c(C)c(C)c(C)c(C)c1C']])('%s', (label, arene) => { reads(label, `[Cr].${arene}.${CO}.${CO}.${CO}`); });
  // the 18-electron rule of (η6-benzene)tricarbonylchromium(0): Elschenbroich, Organometallics, 3rd ed., ch. 15
  it.each(['Cr(CO)3(C6H6)', '(C6H5Me)Cr(CO)3', 'Cr(CO)3(mesitylene)'])('%s has 18 electrons', (label) => { expect(count(label)).toMatch(/^Cr\(0\) 18 /); });
  // no source needed: two halves, as [RuCl2(p-cymene)]2 is read
  it('[RuCl2(C6H6)]2', () => { reads('[RuCl2(C6H6)]2', `Cl[Ru]Cl.Cl[Ru]Cl.${ARENE}.${ARENE}`); });
  // no source needed: the compound itself, not a ligand
  it('C6H6 alone is benzene', () => { reads('C6H6', ARENE); });
});

describe("metals' hydride ions with their charge beside them", () => {
  // K2ReH9, Mg2FeH6, K2PtH4: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 3 and 24 to 27
  it.each([['ReH9', -2], ['PtH4', -2], ['FeH6', -4], ['AlH6', -3]] as const)('%s with %i keeps its hydrogens', (label, charge) => { expect(saved(label, charge)).toBe(`[${label}${charge}]`); });
});

describe('salts', () => {
  // no source needed: each salt's own ions
  it.each([['SO4Mg', '[Mg+2].[O-]S(=O)(=O)[O-]'], ['CO3Ca', '[Ca+2].[O-]C(=O)[O-]'], ['NO3Ag', '[Ag+].[O-][N+](=O)[O-]'], ['SO4(NH4)2', '[NH4+].[NH4+].[O-]S(=O)(=O)[O-]'], ['BO3Na3', '[Na+].[Na+].[Na+].[O-]B([O-])[O-]'], ['PO4K3', '[K+].[K+].[K+].[O-]P(=O)([O-])[O-]'],
    ['TBAOPh', `${TBA}.[O-]c1ccccc1`], ['TBAO2CPh', `${TBA}.[O-]C(=O)c1ccccc1`], ['TBAI3', `${TBA}.I[I-]I`], ['TBA2PdCl4', `${TBA}.${TBA}.Cl[Pd-2](Cl)(Cl)Cl`], ['(TBA)2PdCl4', `${TBA}.${TBA}.Cl[Pd-2](Cl)(Cl)Cl`],
    ['[IPh2][BF4]', 'F[B-](F)(F)F.c1ccccc1[I+]c1ccccc1'], ['Ph(Mes)IOTf', 'Cc1cc(C)cc(C)c1[I+]c1ccccc1.[O-]S(=O)(=O)C(F)(F)F']])('%s', (label, smiles) => { reads(label, smiles); });
  // no source needed: the same salt typed metal first
  it.each([['S2O3Na2', 'Na2S2O3'], ['CrO4K2', 'K2CrO4'], ['IO3K', 'KIO3'], ['BrO3K', 'KBrO3'], ['MnO4K', 'KMnO4'], ['NCCuNa', 'NaCuCN'], ['CuCNK', 'KCuCN'], ['TBAReO4', 'Bu4NReO4']])('%s as %s', (label, other) => { expect(saved(label)).toBe(saved(other)); expect(saved(label)).not.toContain('*'); });
  // no source needed: charges that don't add up are no salt
  it.each(['SO4Na', 'CO3Na3', 'NO3Mg'])('%s is not made a salt', (label) => { expect(saved(label)).not.toMatch(/^\[(?:Na|Mg)\+/); });
  // no source needed: a halate as KIO3 has it, and its acid
  it.each([['HIO3', 'O[I+2]([O-])[O-]'], ['HClO3', 'O[Cl+2]([O-])[O-]'], ['Cu(IO3)2', '[Cu+2].[O-][I+2]([O-])[O-].[O-][I+2]([O-])[O-]'], ['Ca(ClO3)2', '[Ca+2].[O-][Cl+2]([O-])[O-].[O-][Cl+2]([O-])[O-]'], ['AgBrO3', '[Ag+].[O-][Br+2]([O-])[O-]'], ['AgClO3', '[Ag+].[O-][Cl+2]([O-])[O-]'], ['(IO3)2Cu', '[Cu+2].[O-][I+2]([O-])[O-].[O-][I+2]([O-])[O-]'], ['KH(IO3)2', '[K+].[O-][I+2]([O-])[O-].O[I+2]([O-])[O-]'], ['SO4Fe', '[Fe+2].[O-]S(=O)(=O)[O-]']])('%s', (label, smiles) => { reads(label, smiles); });
  // no source needed: two iodates of charge −1
  it('Cu(IO3)2 is copper(II)', () => { expect(count('Cu(IO3)2')).toMatch(/^Cu\(2\) /); });
  // no source needed: a counterion of charge −1
  it('[Cu(MeCN)4]IO3 is copper(I)', () => { expect(count('[Cu(MeCN)4]IO3')).toMatch(/^Cu\(1\) 18 /); });
  // no source needed: a salt or a sulfonamide with a charge beside it, or with brackets that don't pair, is not one its text tells
  it.each([['TBA2PdCl4', 1], ['O2SPhNMe2', 1], ['[IPh2]BF4]', 0], ['Ph)(Mes)IOTf', 0]] as [string, number][])('%s with %i is flagged', (label, charge) => { expect(saved(label, charge)).toContain('*'); });
});

describe('dimers of halides', () => {
  // Au2Cl6 and Fe2Cl6 (in the gas) are dimers bridged by chlorides, and so are the alkylaluminum halides: Greenwood and Earnshaw, 2nd ed., §§7.3, 25.3.3 and 28.3.3
  it.each([['Fe2Cl6', 'Cl[Fe](Cl)Cl.Cl[Fe](Cl)Cl'], ['Au2Cl6', 'Cl[Au](Cl)Cl.Cl[Au](Cl)Cl'], ['Al2Me4Cl2', 'C[Al](C)Cl.C[Al](C)Cl'], ['Al2Et2Cl4', 'CC[Al](Cl)Cl.CC[Al](Cl)Cl']])('%s', (label, smiles) => { reads(label, smiles); });
});

describe('ligands typed without brackets', () => {
  // no source needed: the same complex with its brackets
  it.each([['Cp*MoNCl2', 'Cp*Mo(N)Cl2'], ['ReNCl(PPh3)2', 'Re(N)Cl(PPh3)2'], ['OsO3NtBu', 'Os(NtBu)O3'], ['(PMe3)2NiNPh', '(PMe3)2Ni(NPh)'], ['PdCOMePPh3Cl', 'Pd(COMe)(PPh3)Cl'], ['PdCOtBu(PPh3)2Cl', 'Pd(COtBu)(PPh3)2Cl'],
    ['PdCl2NCMe', 'PdCl2(NCMe)'], ['Cl2PdNCMe', 'PdCl2(NCMe)'], ['Cl2PdNCH', 'PdCl2(NCH)'], ['PdNEt3OAc2', 'Pd(NEt3)(OAc)2'], ['PdSiMe3OAc2', 'Pd(SiMe3)(OAc)2'], ['PdCH2PhOAc2', 'Pd(CH2Ph)(OAc)2'], ['(OC(Me)Ph)PdCl2', 'PdCl2(O=C(Me)Ph)'],
    ['PdO2CMepy', 'Pd(O2CMe)(py)'], ['PdO2CMebpy', 'Pd(O2CMe)(bpy)'], ['K[TpMo(CO)3]', 'KTpMo(CO)3']])('%s as %s', (label, full) => { same(label, full); });
  // no source needed: an alkylidene before the ring is on the metal, as it is after it
  it.each([['(CH2)CpFe(CO)2', 'CpFe(=CH2)(CO)2'], ['(CH2)Cp*Mn(CO)2', 'Cp*Mn(=CH2)(CO)2']])('%s as %s', (label, full) => { same(label, full); });
  // no source needed: the same complex with its brackets
  it.each([['(dippe)NiNPh', 'Ni(NPh)(dippe)'], ['(PMe3)2NiNMe', '(PMe3)2Ni(NMe)'], ['Cp2MoNCl', 'Cp2Mo(N)Cl'], ['ClPdClNCMe', 'PdCl2(NCMe)'], ['PdCl2NCEt', 'PdCl2(NCEt)'], ['PdCOMePPh3OAc', 'Pd(COMe)(PPh3)(OAc)'], ['NiCl2(GLYME)', 'NiCl2(glyme)'], ['Al2Cl2Me4', 'Al2Me4Cl2']])('%s as %s', (label, full) => { same(label, full); });
  // no source needed: iron and rhodium have no such oxide, so these stay as they were, with their warning
  it.each(['FeO2NPh', 'RhO2NPh'])('%s keeps its warning', (label) => { expect(warned(label)).toContain('may be read wrongly'); });
});

describe('groups on a structure', () => {
  // no source needed: each group's own structure on a methyl
  it.each([['PhSeO', 'C[Se](=O)c1ccccc1'], ['MeSOCH=CH', 'CC=CS(C)=O'], ['ClZnTHF', 'C[Zn]Cl.C1CCOC1'], ['ClZnpy', 'C[Zn]Cl.c1ccncc1'], ['ClMgPPh3', 'C[Mg]Cl.c1ccccc1P(c1ccccc1)c1ccccc1'], ['ClZnPHPh2', 'C[Zn]Cl.c1ccccc1Pc1ccccc1'],
    ['ClHgOPPh3', 'C[Hg]Cl.O=P(c1ccccc1)(c1ccccc1)c1ccccc1']])('%s', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: too many bonds on the zinc
  it('ClZnTHF on two bonds is flagged', () => { expect(warned('ClZnTHF', 0, 2)).toContain('max 2'); });
  // no source needed: ethers and sulfides of ethyne, sulfonyl compounds from their oxygens, and dimethoxyethane
  it.each([['HCCOMe', 'C#COC'], ['HCCSPh', 'C#CSc1ccccc1'], ['HCCNMe2', 'C#CN(C)C'], ['O2SPhNMe2', 'CN(C)S(=O)(=O)c1ccccc1'], ['O2SOMePh', 'COS(=O)(=O)c1ccccc1'], ['GLYME', 'COCCOC'], ['HCCOCH2Ph', 'C#COCc1ccccc1']])('%s on its own', (label, smiles) => { reads(label, smiles); });
});

describe('what the outside review found', () => {
  // [ReH9]2−, [FeH6]4−, [PtH4]2− and [AlH6]3−: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 3, 7 and 24 to 27
  const HYDRIDES = [['ReH9', -2], ['FeH6', -4], ['PtH4', -2], ['AlH6', -3]] as const;
  it.each(HYDRIDES)('[%s] in square brackets with %i keeps its hydrogens', (label, charge) => { expect(saved(`[${label}]`, charge)).toBe(`[${label}${charge}]`); });
  // no source needed: the drawing saved and opened again
  it.each([...HYDRIDES, ['ReH9', 0], ['FeH6', 0]] as [string, number][])('%s with %i keeps its hydrogens when its molfile is opened again', (label, charge) => {
    const { doc } = drawn(label, charge), again = new Doc();
    again.edit('Open', () => { addMolfile(again, toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock, { x: 0, y: 0 }); });
    expect([...again.atoms.values()].map((a) => [a.label, a.charge])).toEqual([[label, charge]]);
  });
  // no source needed: a bare metal stays one
  it.each(['Fe', 'Pd'])('%s opens again with no hydrogens', (label) => {
    const { doc } = drawn(label), again = new Doc();
    again.edit('Open', () => { addMolfile(again, toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock, { x: 0, y: 0 }); });
    expect(canonical(toMolfile(again, again.atoms.keys(), '', {}).molblock)).toBe(`[${label}]`);
  });
  // no source needed: nine hydrogens drawn for the nine typed
  it('Expand Label draws all nine hydrogens of ReH9', () => {
    const { doc, id } = drawn('ReH9', -2), molblock = toMolfile(doc, doc.atoms.keys(), '', {}).molblock;
    doc.edit('Expand', () => { expandInPlace(doc, id, molblock); });
    expect([...doc.atoms.values()].filter((a) => a.z === 1)).toHaveLength(9);
  });
  // no source needed: the salt of an acid on a ligand (tests/b-charges.test.ts has PdOSO3Na) leaves the complex neutral
  it.each([['Pd(PPh3)2SO3Na', '1xSO3Na:X'], ['Fe(PPh3)2OSO3K', '1xOSO3K:X']])('%s has its sodium or potassium on the ligand', (label, ligand) => { expect(count(label)).toContain(ligand); });
  // KMnO4 is manganese(VII), K2CrO4 chromium(VI) and K2PdCl4 palladium(II), whichever ion is typed first: Greenwood and Earnshaw, 2nd ed., ch. 23, 24 and 27
  it.each([['MnO4K', 'KMnO4', 'Mn(7) 16'], ['CrO4K2', 'K2CrO4', 'Cr(6) 16'], ['CrO4Mg', 'MgCrO4', 'Cr(6) 16'], ['CrO4(NH4)2', '(NH4)2CrO4', 'Cr(6) 16'], ['PdCl4K2', 'K2PdCl4', 'Pd(2) 16'], ['Fe(CN)6K3', 'K3Fe(CN)6', 'Fe(3) 17']])('Electron Count of %s is that of %s', (last, first, state) => {
    expect(count(last)).toBe(count(first));
    expect(count(last).startsWith(state)).toBe(true);
  });
  // no source needed: a metal bonded to magnesium is no salt of an oxoanion
  it('Rh(PPh3)3Mg is counted as it is drawn', () => { expect(count('Rh(PPh3)3Mg')).toMatch(/^Rh\(1\) /); });
  // [RuCl2(arene)]2: each ruthenium holds its arene and shares two chlorides (Elschenbroich, Organometallics, 3rd ed., ch. 15): four coordination bonds in the file
  it.each(['[RuCl2(C6H6)]2', '[RuCl2(benzene)]2', '[RuCl2(toluene)]2', '[RuCl2(C6Me6)]2', '[(C6Me6)RuCl2]2', '(RuCl2(C6Me6))2', '(RuCl2(C6H6))2', '(RuCl2(p-cymene))2'])('%s has its arenes and bridges in the file', (label) => {
    const { doc } = drawn(label), text = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
    expect(text.match(/V30 \d+ 9 /g)).toHaveLength(4);
    expect(saved(label)).toContain('[Cl][Ru][Cl].[Cl][Ru][Cl]');
    expect(warned(label)).toBe('');
  });
  // no source needed: the halides on both sides counted together
  it.each([['Cl2PdCl2NCMe', 'PdCl4(NCMe)'], ['Cl2PdClNCMe', 'PdCl3(NCMe)'], ['ClPdCl2NCMe', 'PdCl3(NCMe)']])('%s as %s', (label, full) => { same(label, full); });
  // no source needed: a compound read whole has no R groups, and an R in a label still is one
  it.each([['GLYME', []], ['TBA2PdCl4', []], ['TBAOPh', []], ['TBAI3', []], ['TBAReO4', []], ['ROH', ['R']]] as [string, string[]][])('%s names the R groups %j', (label, names) => { const { doc, id } = drawn(label); expect(genericNamesOf(doc, [id])).toEqual(names); });
});

// @vitest-environment jsdom

// Labels saved as another compound with nothing said, and Electron Count's reading of imidos, nitrides and chains.
// no source needed: each label is compared with the same compound written another way, or with the atoms its own text names

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { Doc, PARTIAL } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

/** The SMILES of the saved molfile, or "refused". */
const smiles = (doc: Doc): string => {
  const m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock), s = m?.get_smiles() ?? 'refused';
  m?.delete();
  return s;
};
/** A label on its own, or on single lines from these atoms. */
const drawn = (label: string, on: number[] = [], charge = 0): Doc => {
  const doc = new Doc();
  doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge }); on.forEach((z, i) => doc.addBond(doc.addAtom(-14 + 28 * i, 0, z).id, a.id, 1)); });
  return doc;
};
const saved = (label: string, on: number[] = [], charge = 0): string => smiles(drawn(label, on, charge));
const warnings = (doc: Doc): string[] => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a));
const count = (label: string, charge = 0) => { const doc = drawn(label, [], charge); return countElectrons(doc, [...doc.atoms.keys()][0])[0]; };
/** Each ligand the count names, with its type. */
const ligands = (label: string): string[] => count(label).ligands.map((l) => `${l.count} ${l.name} ${l.type}`);

/** Labels that are one compound written two ways: both saved alike, and neither refused. */
const same = (label: string, as: string): void => {
  const s = saved(label);
  expect(s).toBe(saved(as));
  expect(s).not.toBe('refused');
};

describe('alkynes with the triple bond left out', () => {
  it.each([['HCCCl', 'HC≡CCl'], ['HCCBr', 'HC≡CBr'], ['HCCI', 'HC≡CI'], ['HCCF', 'HC≡CF'], ['HCCSO2Ph', 'HC≡CSO2Ph']])('%s is %s', (label, as) => same(label, as));
  it.each(['HCCCl', 'HCCBr'])('%s has no more hydrogens than its text', (label) => expect(saved(label)).toMatch(/^C#C(?:Cl|Br)$/));
  it.each([['HCCl', 'CC(C)Cl'], ['HCCy', 'CC(C)C1CCCCC1']])('%s between two carbons is still a CH', (label, as) => expect(saved(label, [6, 6])).toBe(as)); // no source needed: its own atoms
  it('HCCnBu between two bonds is not copernicium', () => {
    const doc = drawn('HCCnBu', [6, 6]);
    expect(smiles(doc)).not.toContain('Cn');
    expect(warnings(doc)).not.toEqual([]);
  });
});

describe('isocyanides and nitrile oxides', () => {
  it.each([['MeC6H4CH(NC)Me', 'MeC6H4CH(CN)Me'], ['ClC6H4CH(NC)CO2Me', 'ClC6H4CH(CN)CO2Me']])('%s is the isocyanide, not the nitrile %s', (label, nitrile) => {
    expect(saved(label)).toContain('[C-]#[N+]');
    expect(saved(label)).not.toBe(saved(nitrile));
  });
  // no source needed: the bonds of a nitrile oxide, R–C≡N⁺–O⁻, and of fulminate, its anion, are what the names mean
  it('CNO on a carbon is a nitrile oxide', () => expect(saved('CNO', [6])).toBe('CC#[N+][O-]'));
  it('HCNO is fulminic acid, and CNO with a − fulminate', () => {
    expect(saved('HCNO')).toBe('C#[N+][O-]');
    expect(saved('CNO', [], -1)).toBe('[C-]#[N+][O-]');
  });
  it('CNO between two carbons is still a nitroso carbon', () => expect(saved('CNO', [6, 6])).toBe('CC(C)N=O'));
});

describe('cations whose charge is typed after a halogen', () => {
  // no source needed: each SMILES is the label's own atoms, with the charge on the carbon that has three bonds
  it.each([['CH2=CCl+', 'C=[C+]Cl'], ['O=CCl+', 'O=[C+]Cl'], ['O=CF+', 'O=[C+]F'], ['S=CCl+', 'S=[C+]Cl']])('%s has it on its carbon', (label, as) => expect(saved(label)).toBe(as));
});

describe('sulfur with one bond too many, or an unclear place', () => {
  it.each(['HS', 'SH'])('%s between two carbons is said to have three bonds', (label) => expect(warnings(drawn(label, [6, 6])).join(' ')).toMatch(/3 bonds/));
  it('but not between two metals', () => expect(warnings(drawn('SH', [46, 46])).join(' ')).not.toMatch(/3 bonds/));
  // no source needed: the wrong reading, its sulfur and oxygen changed round
  it('MeOS(S) is not read as MeSS(O)', () => {
    const doc = drawn('MeOS(S)', [6]);
    expect(smiles(doc)).not.toContain('S(C)=O');
    expect(warnings(doc)).not.toEqual([]);
  });
  it.each([['HSO3', 'SO3H−'], ['TeO3H', 'TeO3H−']])('%s with its − beside it, on palladium, keeps its hydrogen', (label, typed) => {
    expect(saved(label, [46], -1)).toBe(saved(typed, [46]));
    expect(saved(label, [46], -1)).toMatch(/\(O\)|\(\[OH\]\)/);
  });
});

describe('lithium salts of carbanions with their groups first', () => {
  it.each([['((Me3Si)2CH)Li', 'LiCH(SiMe3)2'], ['((Ph2P)2CH)Li', 'LiCH(PPh2)2']])('%s is %s, no lithium hydride', (label, as) => { same(label, as); expect(saved(label)).not.toContain('LiH'); });
  it('a diketone\'s sodium salt keeps its carbons', () => expect(saved('((MeCO)2CH)Na')).toContain('CC(=O)CC(C)=O')); // no source needed: pentane-2,4-dione, its own atoms
});

describe('ligands before a metal with oxides or halides', () => {
  it.each([['(bpy)MoO2Cl2', 'MoO2Cl2(bpy)'], ['(DPPF)PdCl2', 'PdCl2(dppf)'], ['(Et3N)2PdCl2', 'PdCl2(NEt3)2'], ['(PNP)RuHCl', 'RuHCl(PNP)'], ['(THF)2MoO2Cl2', 'MoO2Cl2(THF)2'], ['(py)2MoO2Cl2', 'MoO2Cl2(py)2'], ['(dmbpy)MoO2Cl2', 'MoO2Cl2(dmbpy)']])('%s is %s', (label, as) => {
    same(label, as);
    expect(saved(label)).not.toContain('ClOCl');
    expect(warnings(drawn(label))).toEqual([]);
  });
  it.each(['(OPPh3)2ReO3+', '(bpy)ReO3+', 'ReO3(OPPh3)2+'])('%s has three oxides, no water', (label) => {
    expect(saved(label).match(/=\[O\]|\[O\]=|=O|O=\[Re/g)?.length).toBeGreaterThan(1);
    expect(saved(label)).not.toMatch(/OH/);
    expect(warnings(drawn(label))).toEqual([]);
  });
  it.each([['VO3Me(py)', 'VO2(OMe)(py)'], ['VO3Me(H2O)', 'VO2(OMe)(H2O)']])('%s is %s', (label, as) => same(label, as));
});

describe('sulfonates written from their sulfur', () => {
  it.each([['PdPPh3SO3Me', 'Pd(PPh3)(OSO2Me)'], ['PdClPPh3SO3Me', 'PdCl(PPh3)(OSO2Me)'], ['PdMeSO3Me', 'PdMe(OSO2Me)'], ['PdPhSO3CF3', 'PdPh(OSO2CF3)']])('%s is %s, on the metal', (label, as) => {
    same(label, as);
    expect(warnings(drawn(label))).toEqual([]);
  });
});

describe('tert-butylphosphines with their third group in brackets', () => {
  it.each([['Pd(PtBu2(Ad))2', 'Pd(P(tBu)2Ad)2'], ['PtBu2(Ph)AuCl', 'AuCl(P(tBu)2Ph)'], ['AuPtBu2(OMe)Cl', 'AuCl(P(OMe)(tBu)2)'], ['AuPtBu2(tBu)Cl', 'AuCl(P(tBu)3)'], ['PdClPhPtBu2(i-Pr)', 'PdClPh(P(tBu)2(iPr))'], ['Pd(PtBu2(CH2Ph))2', 'Pd(P(tBu)2Bn)2'], ['Pd(PtBu2(NMe2))2', 'Pd(P(tBu)2NMe2)2']])('%s is %s, with no platinum', (label, as) => {
    same(label, as);
    expect(saved(label)).not.toContain('Pt');
  });
});

describe('imidos and nitrides', () => {
  it('one that would take its metal past its highest state is said to be unlikely', () => expect(warnings(drawn('ReO3(NtBu)')).join()).toContain('higher oxidation state'));
  it('its complex\'s charge is on the metal', () => expect(saved('ReO3(NtBu)-')).toMatch(/\[N\]=\[Re-\]/));
  it('O(iPr)3 after one is no oxide with three alkyls', () => expect(saved('V(NPh)O(iPr)3')).not.toContain('[O]=[V]'));
  it.each(['W(NPh)Cl4', 'W(NC6H5)Cl4', 'W(NH)Cl4', 'W(NPh)(OSiMe3)2Cl2', 'OsO(NPh)3', 'OsO3(NtBu)', 'Mo(NPh)OCl2', 'Ni(NtBu)(dppe)'])('%s is saved with M=N, and no hydrogen added', (label) => {
    expect(saved(label)).toMatch(/\[NH?\]=|=\[NH?\]/);
    if (!label.includes('NH')) expect(saved(label)).not.toContain('[NH');
    expect(saved(label)).not.toMatch(/\[NH2|ClOCl|NN|NO/);
    expect(warnings(drawn(label))).toEqual([]);
  });
  it.each([['W(NPh)Cl4', 6], ['W(=NPh)Cl4', 6], ['OsO(NPh)3', 8], ['OsO3(NtBu)', 8], ['Cp2Zr(NtBu)', 4], ['Re(NPh)Cl3(PPh3)2', 5]])('the imidos of %s are X2: oxidation state %i', (label, ox) => expect(count(label).oxidation).toBe(ox));
  it.each(['Os(N)(O)Cl2', '[OsO3N]-', 'OsO3(N)-', 'K[OsO3N]'])('%s has its nitride and oxides on osmium', (label) => {
    expect(saved(label)).toMatch(/\[N\]#\[Os/);
    expect(saved(label)).not.toMatch(/ClOCl|NH/);
  });
  it.each([['Os(N)(O)Cl2', 7], ['[OsO3N]-', 8], ['K[OsO3N]', 8]])('%s has oxidation state %i', (label, ox) => expect(count(label).oxidation).toBe(ox));
  it('the nitride of Fe(TPP)(N)Fe(TPP) has no hydrogen', () => expect(saved('Fe(TPP)(N)Fe(TPP)')).not.toMatch(/\[NH\]/));
  it.each(['Os(N)(SnMe3)Cl', 'Os(N)Cl(BiPh3)'])('%s, beside a stannyl or a bismuthine, keeps its nitride', (label) => expect(saved(label)).toMatch(/\[N\]#\[Os|\[Os\]\S*#\[N\]/));
  it('an N with a group on copper is no imido', () => expect(ligands('Cu(NPh)')).toEqual(['1 NPh X']));
});

it('a hydrogen sulfite with a bracket missing is not read as one', () => expect(warnings(drawn('HSO3)', [46], -1)).length).toBeGreaterThan(0));

describe('Electron Count of a chain, a cyanamide and a peroxide', () => {
  it.each([['Cu(CH2)3OH', 1], ['Cu(CH2)3SO3Me', 1], ['Zn(CH2)3CO2Et', 1], ['ClHg(C2H4)OH', 2]])('the chain of %s is one alkyl: oxidation state %i', (label, ox) => {
    expect(count(label).oxidation).toBe(ox);
    expect(count(label).l).toBe(0);
  });
  it.each([['Pt(CH2)4COD', '1 COD L2'], ['Ni(CH2)4IPr', '1 IPr L'], ['Zn(CH2)4ClBr', '1 Br X']])('%s keeps the ligand after its CH2 groups', (label, last) => expect(ligands(label).at(-1)).toBe(last));
  it('a ring closed on the metal and an ethylene are counted as before', () => {
    expect(ligands('Pd(CH2)4')).toEqual(['4 CH2 X']);
    expect(ligands('Pt(C2H4)Cl2')).toEqual(['1 C2H4 L', '2 Cl X']);
  });
  it.each(['CaCN2', 'PbCN2'])('%s has one cyanamide, not two cyanides', (label) => expect(ligands(label)).toEqual(['1 NCN X2']));
  it.each(['CaCN2', 'PbCN2'])('%s has it beside a contact to another atom too', (label) => {
    for (const contact of [{ display: 'ionic' as const }, { display: 'hydrogen' as const }, { display: 'dative' as const }, { order: PARTIAL }]) {
      const doc = drawn(label), id = [...doc.atoms.keys()][0];
      doc.edit('Contact', () => { const b = doc.addBond(doc.addAtom(30, 0, 8).id, id, 1); doc.updateBond(b.id, contact); });
      expect(countElectrons(doc, id)[0].ligands.find((l) => l.name === 'NCN'), JSON.stringify(contact)).toMatchObject({ count: 1, type: 'X2' });
    }
  });
  // (zinc is 2+ in its compounds: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 29)
  it('the O2 of Zn(O2)(NH3)4 is a peroxide on zinc(II)', () => expect(count('Zn(O2)(NH3)4').oxidation).toBe(2));
});

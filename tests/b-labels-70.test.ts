// @vitest-environment jsdom
//
// Labels of aryl groups with a position after a hyphen, acids' anions on a metal typed without brackets, silyl amides before their metal,
// the anions of esters' carbonyls, and salts with a charge beside them.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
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

describe('aryl groups with a position after a hyphen', () => {
  // no source needed: each group's own structure, as its text says it
  it.each([['P(C6H4Me-4)3', 'Cc1ccc(cc1)P(c1ccc(C)cc1)c1ccc(C)cc1'], ['P(C6H4OMe-4)3', 'COc1ccc(cc1)P(c1ccc(OC)cc1)c1ccc(OC)cc1'], ['P(C6H4Me-2)3', 'Cc1ccccc1P(c1ccccc1C)c1ccccc1C'],
    ['P(C6H4Me-o)3', 'Cc1ccccc1P(c1ccccc1C)c1ccccc1C'], ['4-Me-C6H4-OH', 'Cc1ccc(O)cc1'], ['4-Cl-C6H4-NH2', 'Nc1ccc(Cl)cc1'], ['4-tBu-C6H4-Br', 'CC(C)(C)c1ccc(Br)cc1'], ['4-Me-C6H4-B(OH)2', 'Cc1ccc(cc1)B(O)O'],
    ['4-Me-C6H4-SO3H', 'Cc1ccc(cc1)S(=O)(=O)O'], ['2-HO-C6H4-CO2-', 'Oc1ccccc1C(=O)[O-]'], ['(C6H4Me-4)2', 'Cc1ccc(cc1)-c1ccc(C)cc1']])('%s on its own', (label, smiles) => { reads(label, smiles); });
  // no source needed: the same groups on a methyl
  it.each([['(C6H4Me-4)', 'Cc1ccc(C)cc1'], ['4-Me-C6H4-SO2', 'Cc1ccc(cc1)S(C)(=O)=O'], ['4-F-C6H4-CH2', 'CCc1ccc(F)cc1'], ['4-Me-C6H4-NH', 'CNc1ccc(C)cc1'], ['4-Cl-C6H4-O', 'COc1ccc(Cl)cc1'],
    ['4-MeO-C6H4-CH2', 'CCc1ccc(OC)cc1'], ['Si(C6H4F-4)3', 'C[Si](c1ccc(F)cc1)(c1ccc(F)cc1)c1ccc(F)cc1']])('%s on a structure', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: the group as a ligand
  it('Pd(C6H4Me-4)(PPh3)2Cl has a tolyl', () => { expect(saved('Pd(C6H4Me-4)(PPh3)2Cl')).toBe(saved('Pd(4-MeC6H4)(PPh3)2Cl')); expect(saved('Pd(C6H4Me-4)(PPh3)2Cl')).not.toContain('*'); });
  // no source needed: two positions on one ring, or a second ring with a position, are left as they were
  it.each(['4-Me-C6H4-4-Me', '4-Me-C6H4-C6H4-4-Me'])('%s is still not read', (label) => { expect(warned(label)).toContain("can't be read"); });
});

describe('ligands typed without brackets', () => {
  // no source needed: the same complex with each of its ligands in brackets
  it.each([['CuSO4H', 'Cu(HSO4)'], ['CuSO3H', 'Cu(SO3H)'], ['CuCO3H', 'Cu(HCO3)'], ['Cu(CO3H)2', 'Cu(HCO3)2'], ['CuSO4Me', 'Cu(OSO3Me)'], ['Cu(SO4Me)2', 'Cu(OSO3Me)2'], ['PdSO3NH2', 'Pd(OSO2NH2)'], ['PdSO3NH(Me)', 'Pd(OSO2NHMe)'],
    ['Pd(SO3NHMe)', 'Pd(OSO2NHMe)'], ['CuSO3Na', 'Cu(SO3Na)'], ['PdpySO3Me', 'Pd(py)(OMs)'], ['Pdpy2SO3Me', 'Pd(py)2(OMs)'], ['PdpyOTf', 'Pd(py)(OTf)'], ['PdCODSO3', 'Pd(COD)(SO3)'], ['RuCpSO3', 'RuCp(SO3)']])('%s', (label, full) => {
    expect(saved(label)).toBe(saved(full));
    expect(warned(label)).toBe('');
    expect(count(label).replace(/x\S+?:/g, ':')).toBe(count(full).replace(/x\S+?:/g, ':'));
  });
  // no source needed: the ligand's group is on an oxygen or the nitrogen on the sulfur, as its name says
  it('a methyl sulfate and a sulfamate have their groups in place', () => { reads('CuSO4Me', 'COS(=O)(=O)O[Cu]'); reads('PdSO3NH2', 'NS(=O)(=O)O[Pd]'); });
  // no source needed: phenylacetonitrile by its nitrogen
  it('Pd(NCBn)2Cl2 has two nitriles', () => { reads('Pd(NCBn)2Cl2', 'Cl[Pd]Cl.N#CCc1ccccc1.N#CCc1ccccc1'); expect(count('Pd(NCBn)2Cl2')).toBe(count('Pd(PhCH2CN)2Cl2').replace('PhCH2CN', 'NCBn')); });
  // no source needed: the same amide with the metal first
  it.each([['((Me3Si)2N)2Mg', 'Mg(N(SiMe3)2)2'], ['((Me3Si)2N)2Zn', 'Zn(N(SiMe3)2)2'], ['((Me3Si)2N)2Fe', 'Fe(N(SiMe3)2)2'], ['((Me3Si)2N)3Al', 'Al(N(SiMe3)2)3']])('%s is counted', (label, full) => { same(label, full); });
  // no source needed: 21H,23H-porphyrin with its two hydrogens typed first
  it('H2(TPP) is H2TPP', () => { expect(saved('H2(TPP)')).toBe(saved('H2TPP')); expect(warned('H2(TPP)')).toBe(''); });
});

describe('anions and salts', () => {
  // no source needed: the anion with its − on the carbonyl's carbon, and the formate
  it.each([['EtO2C', 'CCO[C-]=O'], ['MeO2C', 'CO[C-]=O'], ['PhO2C', 'O=[C-]Oc1ccccc1'], ['tBuO2C', 'CC(C)(C)O[C-]=O'], ['HO2C', 'O=C[O-]']])('%s− is the anion of its carbonyl', (label, smiles) => {
    reads(`${label}-`, smiles);
    reads(`${label}−`, smiles);
    reads(label, smiles, -1);
  });
  it('CO2Et− is too', () => { reads('CO2Et-', 'CCO[C-]=O'); });
  // no source needed: which ion has the charge isn't told, so it isn't read
  it.each(['NaCl', 'NaOAc', 'KOtBu', 'NaBPh4'])('%s with a − beside it is not read, and says so', (label) => { expect(saved(label, -1)).not.toMatch(/Na|K/); expect(warned(label, -1)).toContain("can't be read"); });
  // no source needed: a solvated ion keeps its charge
  it.each(['Na(THF)4', 'Li(TMEDA)', 'K(18-crown-6)'])('%s+ is still read', (label) => { expect(saved(label, 1)).toMatch(/\[(?:Na|Li|K)\+\]/); });
  // no source needed: the carbonyl's carbon has the bond, as in Me2NCO
  it.each([['(Me3Si)2NCO', 'CC(=O)N([Si](C)(C)C)[Si](C)(C)C'], ['(Et3Si)2NCO', 'CC(=O)N([Si](CC)(CC)CC)[Si](CC)(CC)CC'], ['(TMS)2NCS', 'CC(=S)N([Si](C)(C)C)[Si](C)(C)C']])('%s on a structure is joined by its carbon', (label, smiles) => { reads(label, smiles, 0, 1); });
});

describe('Electron Count and warnings', () => {
  // no source needed: there is no such neutral oxide, and its label isn't read as a structure either
  it.each(['WO4', 'FeO4', 'CrO4', 'MoO4'])('%s with no charge has no count of its oxygens', (label) => { expect(count(label)).not.toContain('O:X'); });
  // no source needed: tungstate(VI) and osmium(VIII) oxide are named so (IUPAC Red Book 2005, IR-5.4.2.2)
  it('WO4 with 2− and OsO4 are counted', () => { expect(count('WO4', -2)).toMatch(/^W\(6\)/); expect(count('OsO4')).toMatch(/^Os\(8\)/); });
  // no source needed: a germanium with four methyls has no lone pair
  it('tetramethylgermane on a metal has the warning of tetramethylsilane', () => { expect(warned('GeMe4', 0, -46)).toBe(warned('SiMe4', 0, -46).replace('SiMe4', 'GeMe4')); expect(warned('GeMe4', 0, -46)).not.toBe(''); });
});

describe('aryl ligands, phosphines before their metal and acids in brackets', () => {
  // no source needed: the ligand by the atom written after its ring, as with that atom first
  it.each([['Cu(4-Cl-C6H4-NH)', 'Cu(NHC6H4-4-Cl)'], ['Cu(4-ClC6H4NH)', 'Cu(NHC6H4-4-Cl)'], ['Ti(4-MeC6H4O)4', 'Ti(OC6H4-4-Me)4'], ['Pd(4-F-C6H4-CH2)(PPh3)2Cl', 'Pd(CH2C6H4-4-F)(PPh3)2Cl'], ['Pd(4-Me-C6H4-CO2)2', 'Pd(O2CC6H4-4-Me)2'], ['Pd(4-Me-C6H4-PPh2)2Cl2', 'Pd(PPh2C6H4-4-Me)2Cl2'], ['Pd(4-MeC6H4NH2)2Cl2', 'Pd(NH2C6H4-4-Me)2Cl2']])('%s is %s', (label, full) => {
    expect(saved(label)).toBe(saved(full)); expect(saved(label)).not.toBe('refused'); expect(warned(label)).toBe('');
    const plain = (text: string) => text.replace(/x[^ ]*?:/g, 'x:'); expect(plain(count(label))).toBe(plain(count(full)));
  });
  // no source needed: two phosphines on the metal, with no bond between them
  it.each([['(P(C6H5)3)2PdCl2', '(PPh3)2PdCl2'], ['(P(C6H4Me-4)3)2PdCl2', 'Pd(P(4-MeC6H4)3)2Cl2'], ['(P(4-MeC6H4)3)2PdCl2', 'Pd(P(4-MeC6H4)3)2Cl2'], ['(PPh2(C6H4Me))2PdCl2', 'Pd(PPh2(C6H4Me))2Cl2'], ['(P(C6H5)3)4Pd', 'Pd(PPh3)4']])('%s is %s', (label, full) => { expect(saved(label)).toBe(saved(full)); expect(saved(label)).not.toBe('refused'); expect(warned(label)).toBe(''); });
  // no source needed: a sulfonate whose charge or cation has no place isn't read, and an aniline by nothing said is left
  it.each(['Pd(C6H4SO3-4)Br', 'P(C6H4SO3-4)3', 'Pd(P(C6H4SO3Na-3)3)2Cl2'])('%s is not read', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: the acid's anion on its metal by an oxygen
  it.each([['(PPh3)2Pd(SO4Me)2', 'Pd(OSO3Me)2(PPh3)2'], ['Al(SO4Me)3', 'Al(OSO3Me)3'], ['Cu(SO4tBu)2', 'Cu(OSO3tBu)2'], ['(CO3H)2Cu', 'Cu(HCO3)2'], ['(SO3NH2)2Ni', 'Ni(OSO2NH2)2'], ['(SO4Me)2Cu', 'Cu(OSO3Me)2']])('%s is %s', (label, full) => { same(label, full); });
  // no source needed: a sulfonamide on a ring isn't on the metal
  it('Pd(C6H4(SO3NH2))Cl keeps its ring on the group as before', () => { expect(count('Pd(C6H4(SO3NH2))Cl')).toContain('C6H4(SO3NH2):X'); });
  // no source needed: Rf is a perfluoroalkyl group
  it.each(['RfSO3H', 'RfCO3H', 'RfSO3K'])('%s has a warning', (label) => { expect(warned(label)).not.toBe(''); });
  // no source needed: the ester's own structure
  it.each([['4-MeO2C-C6H4-Br', 'COC(=O)c1ccc(Br)cc1'], ['4-HO2C-C6H4-Br', 'OC(=O)c1ccc(Br)cc1'], ['4-MeO2CC6H4Br', 'COC(=O)c1ccc(Br)cc1'], ['4\u2013Me\u2013C6H4\u2013Br', 'Cc1ccc(Br)cc1'], ['4-OCF3-C6H4-Br', 'FC(F)(F)Oc1ccc(Br)cc1'], ['4-OMe-C6H4-Br', 'COc1ccc(Br)cc1'], ['P(C6H4CH3-4)3', 'Cc1ccc(cc1)P(c1ccc(C)cc1)c1ccc(C)cc1']])('%s is read', (label, smiles) => { reads(label, smiles); });
  // no source needed: a zinc amide has two bonds; and the count of a tungstate with its charge typed
  it('((Me3Si)2N)2Zn on a methyl has a bond too many', () => { expect(warned('((Me3Si)2N)2Zn', 0, 1)).toContain('3 bonds'); });
  it('WO4 is counted with its charge typed, never without', () => {
    expect(count('WO4^2-')).toMatch(/^W\(6\) 16/);
    for (const label of ['WO4', '[WO4]']) expect(count(label)).not.toContain('O:X');
    expect(count('WO4', 0, 1)).not.toContain('O:X');
  });
  // no source needed: an ion pair can't have a charge that neither ion has
  it.each(['NaCl-', 'NaCl+', 'NaOAc-', 'KOtBu-'])('%s is not read', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: ligands and compounds in text, as in a label
  it('the same in text', () => {
    for (const [text, full] of [['P(C6H4Me-4)3', 'P(4-MeC6H4)3'], ['H2(TPP)', 'H2TPP']]) expect([text, readSpecies(text)?.graph?.atoms.length]).toEqual([text, readSpecies(full)?.graph?.atoms.length ?? 'none']);
  });
});

describe('labels the outside review found', () => {
  // no source needed: each group's own structure, as its text says it
  it.each([['4-OMe-C6H4-NH', 'COc1ccc(N[Pd])cc1'], ['4-OMeC6H4NH', 'COc1ccc(N[Pd])cc1'], ['4-OH-C6H4-NH', 'Oc1ccc(N[Pd])cc1'], ['4-NMe2-C6H4-NH', 'CN(C)c1ccc(N[Pd])cc1'], ['4-OMe-C6H4-PPh2', 'COc1ccc(P(->[Pd])(c2ccccc2)c2ccccc2)cc1'], ['4-MeOC6H4PPh2', 'COc1ccc(P(->[Pd])(c2ccccc2)c2ccccc2)cc1']])('%s is on palladium by its other end', (label, smiles) => { reads(label, smiles, 0, -46); });
  // no source needed: as above
  it.each([['4-OMe-C6H4-CH2', 'CCc1ccc(OC)cc1'], ['4-OH-C6H4-O', 'COc1ccc(O)cc1'], ['4-NH2-C6H4-NH', 'CNc1ccc(N)cc1'], ['4-CF3O-C6H4-NH', 'CNc1ccc(OC(F)(F)F)cc1'], ['4-OCF3-C6H4-NH', 'CNc1ccc(OC(F)(F)F)cc1']])('%s is on a carbon by its other end', (label, smiles) => { reads(label, smiles, 0, 1); });
  // aryldiazonium, Ar–N≡N with the + on the N at the ring: IUPAC Recommendations 2013, P-73.2.2.3
  it.each([['4-MeC6H4N2', 'Cc1ccc([N+]#N)cc1'], ['4-Me-C6H4-N2', 'Cc1ccc([N+]#N)cc1'], ['4-OMe-C6H4-N2', 'COc1ccc([N+]#N)cc1']])('%s with a + beside it is the diazonium', (label, smiles) => { reads(label, smiles, 1); });
  // no source needed: 18 electrons, as without the square brackets
  it.each(['CpMo(CO)3(CHPh)OMe', 'Mn(CO)5(CHPh)OMe', 'CpFe(CO)2(CHPh)Br'])('[%s] is as without its brackets', (label) => { expect(saved(`[${label}]`)).toBe(saved(label)); expect(count(`[${label}]`)).toBe(count(label)); expect(count(label)).toMatch(/\) 18 /); });
  it('a CHR that gives 19 electrons is flagged in square brackets too', () => { for (const label of ['[CpFe(CO)2(CHOMe)]', '[CpFe(CO)2(CHPh)]']) expect(warned(label), label).not.toBe(''); expect(saved('CpFe(CO)2(CHPh)-')).toContain('[Fe][CH-]'); });
  it('H2(TMP) is not a piperidine', () => { for (const [label, q] of [['H2(TMP)', 0], ['H2TMP', 0], ['H2(TMP)', 1]] as const) expect(warned(label, q), label).toContain("can't be read"); expect(saved('LiTMP')).toBe(canonical('[Li+].CC1(C)CCCC(C)(C)[N-]1')); });
  it('a whole salt with one more charge beside it is not read', () => { for (const label of ['NaO2CMe', 'KO2CPh', 'Ph3CBF4', 'Et4NBF4']) for (const q of [1, -1]) expect(warned(label, q), `${label} ${q}`).not.toBe(''); expect(warned('NaO2CMe')).toBe(''); });
  it('Electron Count gives ⁻O2C the charge of O2C−', () => { const q = (label: string) => { const { doc, metal } = drawn(label, 0, -46); return countElectrons(doc, metal)[0].charge; }; expect([q('⁻O2C'), q('O2C−'), q('O2C')]).toEqual([-1, -1, 0]); });
});

describe('donors at a ring\'s end and alkylidenes on 18-electron metals', () => {
  // no source needed: a phosphine, arsine, amine or nitrile is on the metal by its own atom, whatever the ring has at its far end
  it.each([['4-OMe-C6H4-PCy2', 'P'], ['4-OMe-C6H4-NH2', 'NH2'], ['4-MeO-C6H4-P(Ph)2', 'P'], ['4-SMe-C6H4-PMe2', 'P'], ['2-NMe2-C6H4-PtBu2', 'P'], ['4-MeO-C6H4-PiPr2', 'P'], ['4-MeO-C6H4-AsPh2', 'As'], ['AsPh2C6H4OMe', 'As'], ['4-OH-C6H4-NHMe', 'NH'], ['4-CN-C6H4-PPh2', 'P'], ['4-OMe-C6H4-CN', 'N']])('%s is on palladium by its %s', (label, atom) => {
    expect(saved(label, 0, -46)).toMatch(atom === 'N' ? /#\[N\]->\[Pd\]/ : /\[(?:P|As|NH2?)\](?:\([A-Z]\))*(?:\(->\[Pd\]\)|->\[Pd\])/);
    expect(saved(label, 0, -46)).not.toMatch(/\[(?:O|OH|S|C)\][^c]{0,6}->/);
    expect(warned(label, 0, -46)).toBe('');
  });
  // no source needed: whichever groups the donor atom has, it is on the metal by that atom, never by the oxygen, fluorine or nitrile of its ring
  const OWN = { P: /\[PH?2?\]/, N: /\[NH?2?\]/, S: /\[SH?\]/, As: /\[As\]/ };
  it.each(['4-OMe', '4-F', '3-CN'])('any donor after a ring with %s is on palladium by its own atom', (far) => {
    for (const [donors, atom] of [[['P(o-Tol)2', 'P(p-Tol)2', 'P(OEt)2', 'P(OMe)2', 'PPhMe', 'PPr2', 'PAd2', 'PMes2', 'P(C6F5)2', 'P(NMe2)2', 'PCl2', 'PH2', 'PHPh', 'CH2PPh2', 'P(CF3)2'], 'P'], [['NiPr2', 'NHtBu', 'NHBn', 'N(Bn)2', 'CH2NH2', 'CH2NMe2'], 'N'], [['SEt', 'SBn', 'StBu', 'SH'], 'S'], [['AsEt2'], 'As']] as const)
      for (const donor of donors) {
        const label = `${far}-C6H4-${donor}`;
        expect(saved(label, 0, -46), label).toMatch(OWN[atom]);
        expect(saved(label, 0, -46), label).not.toMatch(/\[(?:O|F|C)\](?:\([^()]*\))?(?:->|\(->)|#\[N\]->|\*/);
        expect(warned(label, 0, -46), label).toBe('');
      }
  });
  it.each(['4-OMe-C6H4-NHAc', '4-OMe-C6H4-P(O)Ph2', '4-OMe-C6H4-SeMe', '3-CN-C6H4-SbPh2'])('%s is still not read', (label) => { expect(warned(label, 0, -46)).toContain("can't be read"); });
  // no source needed: a carbonyl typed after an alkylidene is the metal's, as in CpFe(CO)2(CHPh)
  it.each(['CpFe(CHPh)(CO)2', '[CpFe(CHPh)(CO)2]', 'CpRu(CHPh)(CO)2', 'Cp*Fe(CHMe)(CO)2', 'Mn(CHPh)(CO)5', 'Co(CHPh)(CO)4', '(CHPh)CpFe(CO)2', '(PhCH)CpFe(CO)2'])('%s has its alkylidene, and says that its + may be missing', (label) => {
    expect(saved(label)).toMatch(/(?:Fe|Ru|Mn|Co)\]=\[CH\]|\[CH\]=\[(?:Fe|Ru|Mn|Co)\]/);
    expect(warned(label)).toContain('19 electrons'); expect(count(label)).toMatch(/ 19 /);
    expect(warned(label, 1)).toBe('');
  });
  // no source needed: 18 electrons with the halide on the metal, 6 + 5 + 4 + 2 + 1
  it.each(['CpMo(CO)2(CHPh)Cl', 'CpW(CO)2(CHPh)I'])('%s has its halide on the metal', (label) => { expect(saved(label)).toMatch(/\]=\[CH\]|=\[CH\]/); expect(count(label)).toMatch(/^(?:Mo|W)\(4\) 18 /); expect(warned(label)).toBe(''); });
  // no source needed: a count after a carbene in brackets counts the carbenes, not the ligand typed before them
  it.each([['W(CO)4(=C(OMe)Ph)2', 'W(=C(OMe)Ph)2(CO)4'], ['(CO)4W(=C(OMe)Ph)2', 'W(=C(OMe)Ph)2(CO)4'], ['RuCl2(PCy3)2(=C(OMe)Ph)2', 'Ru(=C(OMe)Ph)2Cl2(PCy3)2'], ['W(CO)(PPh3)(=C(OMe)Ph)2', 'W(=C(OMe)Ph)2(CO)(PPh3)'], ['RuCl2(PCy3)(=CPh2)2', 'Ru(=CPh2)2Cl2(PCy3)'], ['W(CO)4(=CPh2)2', 'W(=CPh2)2(CO)4']])('%s has two carbenes', (label, full) => {
    same(label, full);
    expect(count(label)).toMatch(/2xC(?:\(OMe\)Ph|Ph2):/);
  });
  // no source needed: HCO3− with its letters in other orders, a hydrogen carbonate and no peroxy acid
  it.each(['CO3H', 'HO3C'])('%s with a − is hydrogen carbonate', (label) => { reads(label, 'OC(=O)[O-]', -1); });
  it('CO3tBu with a − is the carbonate\'s half ester', () => { reads('CO3tBu', 'CC(C)(C)OC(=O)[O-]', -1); });
  // no source needed: a P with two tert-butyls and an ethylene to its other donor is a diphosphine, never a platinum with butyls
  it.each([['Pd(PtBu2(C2H4)PPh2)Cl2', 'Pd(P(tBu)2CH2CH2PPh2)Cl2'], ['SnCl2(PtBu2(C2H4)PtBu2)', 'SnCl2(P(tBu)2CH2CH2PtBu2)'], ['Pd(PtBu2C2H4PPh2)Cl2', 'Pd(P(tBu)2CH2CH2PPh2)Cl2'], ['Pd(PtBu2(C3H6)PPh2)Cl2', 'Pd(P(tBu)2CH2CH2CH2PPh2)Cl2']])('%s is %s', (label, full) => {
    expect(saved(label)).toBe(saved(full));
    expect(saved(label)).not.toContain('Pt');
  });
  // no source needed: each group is on its own phosphorus, nitrogen or sulfur, and both of these give the metal their pair
  it.each([['Pd(Cy2PCH2CH2PPh2)Cl2', 'C1CCCCC1P(C1CCCCC1)CCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]'], ['(Cy2PCH2CH2PPh2)PdCl2', 'C1CCCCC1P(C1CCCCC1)CCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]'], ['Pd(Me2NCH2CH2PPh2)Cl2', 'CN(C)CCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]'],
    ['Pd(Ph2PCH2CH2NMe2)Cl2', 'CN(C)CCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]'], ['Pd(Me2NCH2CH2NMe2)Cl2', 'CN(C)CCN(C)C.[Cl][Pd][Cl]'], ['Pd(Ph2PCH2CH2SMe)Cl2', 'CSCCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]'], ['Pd(tBu2P(CH2)3PPh2)Cl2', 'CC(C)(C)P(C(C)(C)C)CCCP(c1ccccc1)c1ccccc1.[Cl][Pd][Cl]']])('%s has both groups on its first donor', (label, smiles) => {
    reads(label, smiles);
    expect(count(label)).toMatch(/^Pd\(2\) 16 1x\S+:L2 2xCl:X$/);
  });
  // no source needed: both donors of each give the metal their pair, as those above
  it.each(['Pd(Bn2PCH2CH2PPh2)Cl2', 'Pd(nBu2PCH2CH2PPh2)Cl2', 'Pd(nPr2PCH2CH2PPh2)Cl2', 'Pd(Ph2PC2H4NMe2)Cl2', 'Pd(Ph2P(C2H4)NMe2)Cl2', 'Pd(Ph2PC3H6PPh2)Cl2', 'Pd(Ph2PCH2CH2CH2CH2PPh2)Cl2', 'Pd(Ph2PCH2CH2NBn2)Cl2', 'Pd(Ph2PCH2CH2StBu)Cl2', 'Pd(Ph2PCH2CH2PnBu2)Cl2', 'Pd(H2NCH2CH2PPh2)Cl2'])('%s counts both donors', (label) => {
    expect(count(label)).toMatch(/^Pd\(2\) 16 1x\S+:L2 2xCl:X$/);
  });
  it('an aminoalkoxide is on aluminum by its oxygen still', () => { expect(count('Al(Me2NCH2CH2O)3')).toContain(':X'); expect(saved('Al(Me2NCH2CH2O)3')).toBe(canonical('CN(C)CC[O][Al]([O]CCN(C)C)[O]CCN(C)C')); });
  // no source needed: which of its atoms is on the metal isn't told, so it is said to be unread, never drawn on the methoxy oxygen
  it.each(['4-MeO-C6H4-CH2CH2PPh2', '4-MeO-C6H4-CH2CH2NH2', '4-MeO-C6H4-CH(PPh2)2', '4-MeO-C6H4-CH2OH', '4-MeO-C6H4-CH2CN', '4-MeO-C6H4-C(O)NH2', '4-MeO-C6H4-CO2H', '4-MeO-C6H4-OPPh2'])('%s on palladium is not joined by its far oxygen', (label) => {
    expect(warned(label, 0, -46)).toContain('can\'t be read');
  });
});

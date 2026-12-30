// @vitest-environment jsdom
//
// Charges beside and in labels, and ligands on a metal: an ammonium's + on its nitrogen, TMP, an acid's − at the far end of an alkoxide, the charge
// counted against the metal, clusters, dioxygen on porphyrins, triflate spelled OSO3CF3, and limits written in words.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { addFileNicknames, addNicknames, isBuiltInNickname, removeNickname } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { qualifier } from '../src/chem/source-values';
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
/** The saved structure after Expand Label. */
const expanded = (label: string, on = 1, order: 1 | 2 = 1): string => {
  const { doc, id } = drawn(label, 1, on);
  if (order === 2) doc.edit('Double', () => { for (const b of doc.bonds.values()) doc.updateBond(b.id, { order }); });
  const smiles = oneBondSmiles(doc, doc.atoms.get(id)!);
  if (!smiles) return 'none';
  doc.edit('Expand Label', () => { expandWithMolblock(doc, id, RDKit.get_mol(expandSmiles(doc, id, smiles)).get_molblock()); });
  return canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
};
const reads = (label: string, smiles: string, charge = 0, on = 0) => { expect(saved(label, charge, on)).toBe(canonical(smiles)); expect(warned(label, charge, on)).toBe(''); };
const PD = -46, PH3 = '(c1ccccc1)(c1ccccc1)c1ccccc1';

describe('a + beside a label', () => {
  // no source needed: the ammonium, phosphonium, sulfonium or oxonium each label writes out
  it.each([['CH2NH3', 'CC[NH3+]'], ['CH2NMe3', 'CC[N+](C)(C)C'], ['CH2CH2NMe3', 'CCC[N+](C)(C)C'], ['C6H4NMe3', 'Cc1ccc([N+](C)(C)C)cc1'], ['CH2NHMe2', 'CC[NH+](C)C'], ['CH2PPh3', `CC[P+]${PH3}`], ['CH2SMe2', 'CC[S+](C)C'], ['H3NCH2', 'CC[NH3+]'], ['CO2CH2CH2NMe3', 'CC(=O)OCC[N+](C)(C)C'], ['CH2NHCH2NH3', 'CCNC[NH3+]'], ['NHNH3', 'CN[NH3+]']])('%s on a bond', (label, smiles) => { reads(label, smiles, 1, 1); });
  // no source needed: the same on its own
  it.each([['CH3NH3', 'C[NH3+]'], ['PhCH2NMe3', 'C[N+](C)(C)Cc1ccccc1'], ['Ph2PCH2PPh3', `C([P+]${PH3})P(c1ccccc1)c1ccccc1`]])('%s alone', (label, smiles) => { reads(label, smiles, 1); });
  // no source needed: Expand Label draws the same ion
  it.each([['CH2NH3', 'CC[NH3+]'], ['CH2NMe3', 'CC[N+](C)(C)C'], ['CH2PPh3', `CC[P+]${PH3}`], ['CH2SMe2', 'CC[S+](C)C']])('%s after Expand Label', (label, smiles) => { expect(expanded(label)).toBe(canonical(smiles)); });
  // no source needed: the same atoms with the double bond drawn
  it.each([['CHPPh3', `C=C[P+]${PH3}`], ['CHSMe2', 'C=C[S+](C)C'], ['CHNMe3', 'C=C[N+](C)(C)C'], ['CHNH3', 'C=C[NH3+]'], ['C(NMe3)Me', 'C=C(C)[N+](C)(C)C']])('%s on a double bond after Expand Label', (label, smiles) => { expect(expanded(label, 1, 2)).toBe(canonical(smiles)); });
  it('CH3NH3 after Expand Label', () => { expect(expanded('CH3NH3', 0)).toBe(canonical('C[NH3+]')); });
  // methylammonium, CH6N+: CHEBI:59338, https://www.ebi.ac.uk/chebi/CHEBI:59338
  it('the label tooltip keeps the hydrogens', () => { expect(labelTip('CH3NH3', [], undefined, undefined, 1)?.formula).toBe('CH6N+'); });
  // no source needed: the first atom gives the metal its pair, and the last has the +
  it.each([['H2NCH2CH2NH3', '[NH3+]CC[NH2]->[Pd]'], ['Ph2PCH2CH2NH3', '[NH3+]CC[P](->[Pd])(c1ccccc1)c1ccccc1'], ['CH2NH3', '[NH3+]C[Pd]']])('%s on palladium', (label, smiles) => { reads(label, smiles, 1, PD); });
  // no source needed: a + with no such atom stays on the first
  it.each([['CMe2', 'C[C+](C)C'], ['NMe3', 'C[N+](C)(C)C'], ['C(NH2)2', 'C[C+](N)N']])('%s keeps it on its first atom', (label, smiles) => { reads(label, smiles, 1, 1); });
  // no source needed: a carbon with four bonds can't take the +
  it('CH2NH2 with a + is still said to have too many bonds', () => { expect(warned('CH2NH2', 1, 1)).toContain('4 bonds'); });
});

describe('TMP', () => {
  // no source needed: a name the person has given is theirs
  it("the person's own replaces it, and it is back once that is deleted", () => {
    expect(isBuiltInNickname('TMP')).toBe(false);
    expect(addFileNicknames({ TMP: 'c1c(OC)c(OC)c(OC)cc1' })).toEqual({ added: [], kept: [] });
    expect(addNicknames({ TMP: 'c1cc(OC)c(OC)c(OC)c1' })).toEqual(['TMP']);
    try { expect(saved('TMP', 0, 1)).toBe(canonical('Cc1cc(OC)c(OC)c(OC)c1')); expect(addFileNicknames({ TMP: 'N1C(C)(C)CCCC1(C)C' }).kept).toEqual(['TMP']); } finally { removeNickname('TMP'); }
    expect(saved('LiTMP')).toBe(canonical('CC1(C)CCCC(C)(C)[N-]1.[Li+]'));
    expect(warned('Zn(TMP)')).toContain("can't be read");
  });
  // 2,2,6,6-tetramethylpiperidine, C9H19N: PubChem CID 13035, https://pubchem.ncbi.nlm.nih.gov/compound/13035
  it.each([['TMPH', 'CC1(C)CCCC(C)(C)N1'], ['LiTMP', 'CC1(C)CCCC(C)(C)[N-]1.[Li+]'], ['TMPMgCl', 'CC1(C)CCCC(C)(C)N1[Mg]Cl'], ['Zn(TMP)2', 'CC1(C)CCCC(C)(C)N1[Zn]N1C(C)(C)CCCC1(C)C'], ['(TMP)2Mg', 'CC1(C)CCCC(C)(C)N1[Mg]N1C(C)(C)CCCC1(C)C']])('%s is the tetramethylpiperidide', (label, smiles) => { reads(label, smiles); });
  // no source needed: an amide is one X
  it('counts as one X', () => { expect(count('LiTMP')).toBe('Li(1) 2 1xTMP:X'); expect(count('Zn(TMP)2')).toBe('Zn(2) 14 2xTMP:X'); });
  // no source needed: tetramesitylporphyrin there, which has no structure in the library
  it.each(['Fe(TMP)Cl', 'FeTMPCl', 'MnTMP', 'Ru(TMP)(O)2', 'Zn(TMP)', 'CuTMP', 'Sn(TMP)Cl2', 'Ru(CO)(TMP)', 'Mg(TMP)(py)'])('%s, a porphyrin, is not read', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: other names that start or end with the same letters
  it.each(['TMPA', 'Cu(TMPA)Cl2', 'TMPD', 'TMPP', 'TTMPP', 'TMPO'])('%s is not read', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: amides, by their two groups, their salt or their other groups
  it.each(['Fe(TMP)2', 'iBu2Al(TMP)', 'LiZn(TMP)3', 'Mg(TMP)Cl', 'TMPZnCl'])('%s is an amide', (label) => { expect(warned(label)).toBe(''); expect(saved(label)).toMatch(/CC1\(C\)CCCC\(C\)\(C\)|N\]1C\(C\)\(C\)CCCC1\(C\)C/); });
});

describe('a + beside a label with an aromatic ring', () => {
  // no source needed: a furan's oxygen has all its bonds, so the + is the carbon's the label starts with
  it.each([['CH(2-Fur)', 'C[CH+]c1ccco1'], ['CH(2-Fur)Me', 'C[C+](C)c1ccco1']])('%s is a carbocation', (label, smiles) => { expect(saved(label, 1, 1)).toBe(canonical(smiles)); });
});

describe("an acid's − at the far end", () => {
  // no source needed: the first oxygen or sulfur has the bond the label starts with
  it.each([['OCH2CO2−', '[Pd]OCC(=O)[O-]'], ['OCO2−', '[Pd]OC(=O)[O-]'], ['OC6H4CO2−', '[Pd]Oc1ccc(C(=O)[O-])cc1'], ['SCH2CO2−', '[Pd]SCC(=O)[O-]']])('%s on palladium', (label, smiles) => { reads(label, smiles, 0, PD); expect(count(label, 0, PD)).toBe(`Pd(1) 11 1x${label}:X`); });
  // no source needed: a carboxylate still joins by its oxygen, and a label alone is the hydroxy acid's anion
  it('acetate and a label alone stay', () => { expect(count('CH3CO2−', 0, PD)).toBe('Pd(0) 12 1xCH3CO2−:L'); expect(saved('OCH2CO2−')).toBe(canonical('OCC(=O)[O-]')); });
  // no source needed: a bridging alkoxide or thiolate shares a bond with one metal and gives the other a pair, and gains no hydrogen
  it.each([['OCH2CO2−', 'OCC(=O)[O-]'], ['SCH2CO2−', 'SCC(=O)[O-]'], ['OCO2−', 'OC(=O)[O-]']])('%s on two metals keeps the bond of its first atom', (label, rest) => {
    for (const second of [undefined, 'dative'] as const) {
      const doc = new Doc();
      const l = doc.edit('Draw', () => { const at = doc.addAtom(0, 0, 6, { label }).id; doc.addBond(doc.addAtom(-20, 0, 46).id, at); const m = doc.addAtom(20, 0, 46).id; if (second) doc.addBond(at, m, 1, second); else doc.addBond(m, at); return at; });
      expect(doc.atoms.has(l)).toBe(true);
      const mol = canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
      const m = RDKit.get_mol(mol), q = RDKit.get_qmol(`[Pd]${rest}`);
      expect(m.get_substruct_match(q), mol).not.toBe('{}');
    }
  });
});

describe('a charge counted against the metal', () => {
  // no source needed: one X ligand and a charge on another atom than the one on the metal leave Pd(I), d9 and two electrons
  it.each(['CH2CO2', 'CH2BF3', 'OCO2', 'OCH2CO2', 'CH2CH2SO3', 'C6H4SO3', 'OSO3'])('%s with a − is an X', (label) => { expect(count(label, -1, PD)).toBe(`Pd(1) 11 1x${label}:X`); });
  /** The Charge box of Electron Count. */
  const box = (label: string, charge = 0) => { const { doc, metal } = drawn(label, charge, PD); return countElectrons(doc, metal)[0].charge; };
  // no source needed: the same − typed at the end of the label
  it.each(['CH2CO2', 'CH2BF3', 'OCO2', 'OCH2CO2', 'CH2CH2SO3', 'C6H4SO3', 'OSO3'])('%s with its − typed is the same', (label) => { expect(count(`${label}−`, 0, PD)).toBe(`Pd(1) 11 1x${label}−:X`); expect(box(`${label}−`)).toBe(-1); expect(box(label, -1)).toBe(-1); });
  // no source needed: a neutral phosphine with a sulfonate at its far end
  it('PPh2C6H4SO3−', () => { expect(count('PPh2C6H4SO3−', 0, PD)).toBe('Pd(0) 12 1xPPh2C6H4SO3−:L'); expect(box('PPh2C6H4SO3−')).toBe(-1); });
  // no source needed: the − of an atom on the metal is the metal complex's
  it.each(['Cl', 'OH', 'CH3', 'OAc', 'CN'])('%s with a − is counted against it', (label) => { expect(count(label, -1, PD)).toBe(`Pd(0) 12 1x${label}:X`); });
});

describe('an ammonium with an azide, a nitrile or a nitro group first', () => {
  // no source needed: the groups each label writes out, with the + beside it on the ammonium
  it.each([['N3CH2CH2NH3', '[N-]=[N+]=NCC[NH3+]'], ['N3CH2CH2NMe3', '[N-]=[N+]=NCC[N+](C)(C)C'], ['N3C6H4NH3', '[N-]=[N+]=Nc1ccc([NH3+])cc1'], ['NCCH2CH2NH3', 'N#CCC[NH3+]'], ['NCCH2NEt3', 'N#CC[N+](CC)(CC)CC'], ['O2NCH2CH2NH3', '[O-][N+](=O)CC[NH3+]']])('%s', (label, smiles) => {
    reads(label, smiles, 1);
    expect(warned(label)).toContain('4 bonds');
    expect(warned(label, 1, 1)).toContain('5 bonds');
  });
  // no source needed: a guanidine or urea written from its N, which is on the bond, has no ammonium
  it.each([['NC(=NH)NH2', 'CNC(=N)N'], ['NC(=N)N', 'CNC(=N)N'], ['NC(=N)NH', 'CNC(=N)N'], ['NC(=NCN)NH2', 'CNC(N)=NC#N'], ['NC(=NNO2)NH2', 'CNC(N)=N[N+](=O)[O-]'], ['NC(NH)NH2', 'CNCNN'], ['NC(=O)NH2', 'CNC(N)=O']])('%s on a bond stays joined by its N', (label, smiles) => { expect(saved(label, 0, 1)).toBe(canonical(smiles)); });
});

describe('clusters', () => {
  // no source needed: a chain of gold atoms is no cluster's shape
  it.each(['Au25', 'Au13', 'Al13', 'Au25⁻', 'Al13⁻', 'Au25(SR)18', 'Ru3(CO)12'])('%s has a warning', (label) => { expect(warned(label)).toContain('joined in a chain'); });
  it('and with the − beside it', () => { expect(warned('Al13', -1)).toContain('joined in a chain'); });
  // no source needed: calomel is Cl–Hg–Hg–Cl
  it('Hg2Cl2 has none', () => { reads('Hg2Cl2', 'Cl[Hg][Hg]Cl'); });
});

describe('dioxygen on a porphyrin or salen', () => {
  // no source needed: the ligands each label names; dioxygen counted as the program counts it on the metal without the other ligand
  it.each([['Fe(TPP)(Cl)O2', '1xCl:X 1xO2:L 1xTPP:L2X2'], ['KFe(TPP)O2', '1xO2:X2 1xTPP:L2X2'], ['Co(salen)(py)O2', '1xO2:X 1xpy:L 1xsalen:L2X2'], ['Mn(Pc)O2', '1xO2:X2 1xPc:L2X2'], ['Fe(TPP)(O2)Na', '1xO2:X2 1xTPP:L2X2'], ['Fe(TPP)O2Na', '1xO2:X2 1xTPP:L2X2'], ['MnPcO2', '1xO2:X2 1xPc:L2X2'], ['FeTPPO2Bu', '1xO2Bu:X 1xTPP:L2X2'], ['FeTPPO2Me', '1xO2Me:X 1xTPP:L2X2'], ['FeTPPO2Ph', '1xO2Ph:X 1xTPP:L2X2'], ['Fe(TPP)O2C2H5', '1xO2C2H5:X 1xTPP:L2X2']])('%s', (label, ligands) => {
    expect(count(label).split(' ').slice(2).join(' ')).toBe(ligands);
    expect(warned(label)).toBe('');
    expect(saved(label)).not.toMatch(/refused|O=\[Fe|\[Fe\]=O|\[OH\]|\*/);
  });
  // no source needed: a salt written with its cation first is the same salt
  it('the cation first or last', () => { expect(saved('Fe(TPP)(O2)Na')).toBe(saved('Na[Fe(TPP)(O2)]')); expect(saved('KFe(TPP)O2')).toBe(saved('K[Fe(TPP)(O2)]')); });
});

describe('a sulfate ester or salt on a metal', () => {
  // no source needed: one oxygen on the metal, and three on the sulfur with what the label writes after them
  it.each([['PdOSO3CF3', '[Pd]OS(=O)(=O)OC(F)(F)F'], ['PdOSO3Na', '[Pd]OS(=O)(=O)[O-].[Na+]'], ['PdOSO3Cs', '[Pd]OS(=O)(=O)[O-].[Cs+]'], ['PdOSO3K', '[Pd]OS(=O)(=O)[O-].[K+]']])('%s', (label, smiles) => { reads(label, smiles); expect(count(label)).toBe(`Pd(1) 11 1x${label.slice(2)}:X`); });
});

describe('more bonds than the metal has', () => {
  // no source needed: four X on a group 13 metal and five on tin
  it.each(['Al(Et)3Cl', 'Al(iBu)3Cl', 'Al(C6F5)3Cl', 'SnMe3Cl2', 'TlMe3Cl'])('%s has a warning', (label) => { expect(warned(label)).toContain('higher oxidation state'); });
  // no source needed: neutral compounds, and a carbene that gives its pair
  it.each(['AlEt2Cl', 'SnMe3Cl', 'PbEt4', 'IPrZnCl2', '(IPr)AlMe3', 'Al(OAc)3'])('%s has none', (label) => { expect(warned(label)).toBe(''); });
});

describe('sulfite written oxygen first', () => {
  // sulfite, SO3 2−: CHEBI:17359, https://www.ebi.ac.uk/chebi/CHEBI:17359
  it('O3S²⁻', () => { reads('O3S²⁻', '[O-]S([O-])=O'); });
});

describe('an iron or molybdenum complex with a CHR and another group', () => {
  // no source needed: 18 electrons, with the group on the carbon as the saved structure has it
  // (18 electrons as an alkyl, 20 as an alkylidene; and [CpFe(CO)2(CHPh)]+ has 18 as one)
  it.each(['CpFe(CO)(P(OMe)3)(CHPh)Me', 'CpFe(CO)(PEt2Ph)(CHPh)Me', 'CpRu(cod)(CHPh)Cl', 'K[Fe(CO)4(CHPh)Cl]'])('%s has an alkyl', (label) => { expect(saved(label)).not.toMatch(/=\[CH\]|\[CH\]=/); });
  it('CpFe(CO)2(CHPh) without its charge is flagged', () => { expect(warned('CpFe(CO)2(CHPh)')).toContain('may be read wrongly'); expect(saved('CpFe(CO)2(CHPh)', 1)).toMatch(/\[CH\]/); expect(warned('CpFe(CO)2(CHPh)', 1)).toBe(''); });
  it.each(['CpFe(CO)2(CHPh)Br', 'Cp(CO)2Fe(CHMe)Br', '(CO)2CpFe(CHMe)Br', 'CpMo(CO)3(CHPh)OMe', 'Mn(CO)5(CHPh)OMe', 'Mn(CO)5(CHPh)OCH3', 'CpFe(CO)2(CHPh)OH', 'CpFe(CO)2(CHPh)CF3'])('Electron Count of %s has one alkyl', (label) => { expect(count(label)).toMatch(/^[A-Z][a-z]\([12]\) 18 .*1xCH\((?:Ph|Me)\)(?:Br|OMe|OCH3|OH|CF3):X/); expect(saved(label)).not.toMatch(/=\[?CH?\]?\(?\[?(?:Fe|Mo|Mn)|(?:Fe|Mo|Mn)[^.]*\]=\[?C/); });
  // no source needed: 18 electrons, as with its charge beside the label
  it.each([['CpFe(CO)2(CHOMe)', 'CpFe(CO)2(CHOMe)'], ['CpRu(CO)2(CHOEt)', 'CpRu(CO)2(CHOEt)'], ['(PhCH)FeCp(CO)2', 'CpFe(CO)2(CHPh)'], ['(PhCH)CpFe(CO)2', 'CpFe(CO)2(CHPh)'], ['CpFe(CO)2(PhCH)', 'CpFe(CO)2(CHPh)'], ['CpFe(CO)2(=CHPh)', 'CpFe(CO)2(CHPh)'], ['CpFe(CO)2(=CHOMe)', 'CpFe(CO)2(CHOMe)']])('[%s]PF6 has its alkylidene', (ion, plain) => {
    const alone = saved(plain, 1);
    expect(alone).toMatch(/=\[(?:Fe|Ru)\+\]|\[(?:Fe|Ru)\+\]=/);
    for (const [salt, anion] of [[`[${ion}]PF6`, 'F[P-](F)(F)(F)(F)F'], [`[${ion}]BF4`, 'F[B-](F)(F)F']]) { expect(warned(salt)).toBe(''); expect(saved(salt)).toBe(canonical(`${alone}.${anion}`)); }
  });
  // no source needed: the double bond is typed
  it.each(['[Pd(dppe)(=CHPh)Cl]+', '[PdCl(PPh3)2(=CHPh)]+', '[Au(PPh3)(=CHPh)]+', '[CpNi(PPh3)(=CHPh)]+'])('%s keeps the double bond typed in it', (label) => {
    const smiles = saved(label);
    expect(smiles).toMatch(/=\[?CH?\]?|\[?CH?\]?=/);
    expect(smiles).not.toMatch(/Cl\[CH|Cl\[?C\]?\(/);
  });
  it.each(['[Pd(dppe)(=CHPh)Cl]BF4', '[RuCl(PCy3)2(=CHPh)]BF4'])('%s is flagged, never the chlorine on that carbon', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: 19 electrons without its charge, and never an acyl
  it('CpFe(CO)2(CHOMe) without its charge is not read', () => { expect(warned('CpFe(CO)2(CHOMe)')).toContain("can't be read"); expect(warned('CpFe(CO)2(CHOMe)', 1)).toBe(''); });
  // no source needed: 18 electrons as an alkyl
  it.each(['CpRu(PMePh2)2(CHPh)Cl', 'CpRu(PiPr3)2(CHPh)Cl', 'CpRu(dcpe)(CHPh)Cl', 'CpRu(tmeda)(CHPh)Cl'])('%s has no alkylidene', (label) => { expect(saved(label)).not.toMatch(/=\[Ru|\[Ru\]\(?=/); });
  // no source needed: two alkylidenes, as in the saved structures (tests/outside-mediums-2849.test.ts)
  it('Pd(CHPh)2 and Os(CHtBu)2(CH2tBu)2 have two X2', () => { expect(count('Pd(CHPh)2')).toBe('Pd(4) 14 2xCHPh:X2'); expect(count('Os(CHtBu)2(CH2tBu)2')).toContain('2xCHtBu:X2'); });
  it('RuCl2(PCy3)2(CHPh) keeps its alkylidene', () => { expect(count('RuCl2(PCy3)2(CHPh)')).toMatch(/^Ru\(4\) 16 1xCHPh:X2/); });
  // no source needed: the same complex, whichever ligand is first
  it.each([['(CO)2CpFeBr', 'CpFe(CO)2Br'], ['(CO)3CpMoH', 'CpMo(CO)3H']])('%s is %s', (label, same) => { expect(saved(label)).toBe(saved(same)); expect(warned(label)).toBe(''); });
});

describe('an aryl with a full stop and an acid or water after it', () => {
  // no source needed: a group with a bond to make is no compound
  it.each(['4-MeC6H4.HCl', 'C6H4Cl.H2O', 'PhC6H4.HCl'])('%s is not read', (label) => { expect(warned(label)).toContain("can't be read"); });
  // no source needed: the compound beside its acid
  it('4-MeC6H4NH2.HCl is', () => { expect(saved('4-MeC6H4NH2.HCl')).toBe(canonical('Cc1ccc(N)cc1.Cl')); });
});

describe('a limit in words', () => {
  // no source needed: what the words mean
  it.each([['in excess of ', '>'], ['greater than or equal to ', '>'], ['exceeding ', '>'], ['less than or equal to ', '<'], ['not less than or equal to ', '>'], ['greater than ', '>'], ['more than or equal to ', '>'], ['not to exceed ', '<'], ['never to exceed ', '<'], ['without exceeding ', '<'], ['does not exceed ', '<'], ['equal to ', ''], ['prevented from exceeding ', '<'], ['from above ', '>'], ['from over ', '>'], ['from below ', '<'], ['from under ', '<']])('%s', (words, sign) => { expect(qualifier(words)).toBe(sign); });
});

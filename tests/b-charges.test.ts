// @vitest-environment jsdom
//
// Charges beside and in labels, and ligands on a metal: an ammonium's + on its nitrogen, TMP, an acid's − at the far end of an alkoxide, the charge
// counted against the metal, clusters, dioxygen on porphyrins, triflate spelled OSO3CF3, and limits written in words.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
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
const expanded = (label: string, on = 1): string => {
  const { doc, id } = drawn(label, 1, on), smiles = oneBondSmiles(doc, doc.atoms.get(id)!);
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

describe("an acid's − at the far end", () => {
  // no source needed: the first oxygen or sulfur has the bond the label starts with
  it.each([['OCH2CO2−', '[Pd]OCC(=O)[O-]'], ['OCO2−', '[Pd]OC(=O)[O-]'], ['OC6H4CO2−', '[Pd]Oc1ccc(C(=O)[O-])cc1'], ['SCH2CO2−', '[Pd]SCC(=O)[O-]']])('%s on palladium', (label, smiles) => { reads(label, smiles, 0, PD); expect(count(label, 0, PD)).toBe(`Pd(1) 11 1x${label}:X`); });
  // no source needed: a carboxylate still joins by its oxygen, and a label alone is the hydroxy acid's anion
  it('acetate and a label alone stay', () => { expect(count('CH3CO2−', 0, PD)).toBe('Pd(0) 12 1xCH3CO2−:L'); expect(saved('OCH2CO2−')).toBe(canonical('OCC(=O)[O-]')); });
  // no source needed: between two metals it has a structure all the same
  it('on two metals', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { const l = doc.addAtom(0, 0, 6, { label: 'OCH2CO2−' }).id; for (const x of [-20, 20]) doc.addBond(doc.addAtom(x, 0, 46).id, l); });
    expect(canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock)).not.toBe('refused');
  });
});

describe('a charge counted against the metal', () => {
  // no source needed: one X ligand and a charge on another atom than the one on the metal leave Pd(I), d9 and two electrons
  it.each(['CH2CO2', 'CH2BF3', 'OCO2', 'OCH2CO2', 'CH2CH2SO3', 'C6H4SO3', 'OSO3'])('%s with a − is an X', (label) => { expect(count(label, -1, PD)).toBe(`Pd(1) 11 1x${label}:X`); });
  // no source needed: the − of an atom on the metal is the metal complex's
  it.each(['Cl', 'OH', 'CH3', 'OAc', 'CN'])('%s with a − is counted against it', (label) => { expect(count(label, -1, PD)).toBe(`Pd(0) 12 1x${label}:X`); });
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

describe('a limit in words', () => {
  // no source needed: what the words mean
  it.each([['in excess of ', '>'], ['greater than or equal to ', '>'], ['exceeding ', '>'], ['less than or equal to ', '<'], ['not less than or equal to ', '>'], ['greater than ', '>'], ['more than or equal to ', '>'], ['not to exceed ', '<'], ['without exceeding ', '<'], ['does not exceed ', '<'], ['equal to ', '']])('%s', (words, sign) => { expect(qualifier(words)).toBe(sign); });
});

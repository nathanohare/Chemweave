// @vitest-environment jsdom
//
// Labels of nitrides, imides, siloxides, vinylcarbenes and dithiocarbamates on metals typed without brackets, praseodymium's salts, diaryliodonium salts,
// sulfones with their oxygens first and other whole compounds, and warnings for halogens on a ligand's nitrogen, oxygen or sulfur.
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

describe('ligands on a metal with no brackets', () => {
  // no source needed: each is the structure its text says, bond by bond
  it.each([['MoNCl3', 'Mo(N)Cl3'], ['ReNCl2(PPh3)2', 'Re(N)Cl2(PPh3)2'], ['OsNCl4', 'Os(N)Cl4']])('%s is the nitride %s', (label, full) => { same(label, full); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['(tBuN)IrCp*', 'Cp*Ir(NtBu)'], ['(tBuN)CoCp*', 'Cp*Co(NtBu)'], ['Cp*IrNtBu', 'Cp*Ir(NtBu)'], ['(Et2N)3TaNtBu', 'Ta(NtBu)(NEt2)3'], ['TaNtBu(NEt2)3', 'Ta(NtBu)(NEt2)3'], ['Cp2ZrNtBu', 'Cp2Zr(NtBu)']])('%s is the imide %s, with no hydrogen on its nitrogen', (label, full) => { same(label, full); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['PdOSiMe2Br', 'Pd(OSiMe2Br)'], ['PdOSiCl3', 'Pd(OSiCl3)'], ['CpTiOSiMe2Cl', 'CpTi(OSiMe2Cl)'], ['CpMoOC3H7', 'CpMo(OC3H7)'], ['CpMoSC2H5', 'CpMo(SC2H5)']])('%s has no bond from its metal to silicon or carbon', (label, full) => { same(label, full); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['PdCOMe(PPh3)Cl', 'Pd(COMe)(PPh3)Cl'], ['PdOAcPPh3Cl', 'Pd(OAc)(PPh3)Cl'], ['PdCl2NCH', 'PdCl2(NCH)'], ['HCNPd', 'Pd(NCH)'], ['CNPdCN', 'Pd(CN)2']])('%s is %s', (label, full) => { same(label, full); });
  // no source needed: each is the structure its text says, bond by bond
  it('two alkyls after a dioxide are on the metal, with a warning about its state', () => { expect(saved('CpMoO2Me2')).toBe(canonical('C[Mo](C)(=O)(=O)C1C=CC=C1')); expect(warned('CpMoO2Me2')).toContain('higher oxidation state'); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['Zn(Et2NCS2)2', 'Zn(S2CNEt2)2'], ['(Et2NCS2)2Zn', 'Zn(S2CNEt2)2'], ['Cu(Et2NCS2)2', 'Cu(S2CNEt2)2'], ['(Me2NCS2)3Fe', 'Fe(S2CNMe2)3']])('%s is the dithiocarbamate %s', (label, full) => { same(label, full); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['Pd(OC6H4-4-MeO)Cl', 'COc1ccc(O[Pd]Cl)cc1'], ['Pd(OC6H4Me-4)Cl', 'Cc1ccc(O[Pd]Cl)cc1'], ['Pd(SC6H4Me-4)2', 'Cc1ccc(S[Pd]Sc2ccc(C)cc2)cc1']])('%s is on the metal by its oxygen or sulfur', (label, smiles) => { reads(label, smiles); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['PdOC3H7', 'Pd(OC3H7)'], ['PdSC2H5', 'Pd(SC2H5)'], ['PdOSiF3', 'Pd(OSiF3)'], ['HCNPdCl2', 'Pd(NCH)Cl2'], ['PdOAcPtBu3Cl', 'Pd(OAc)(PtBu3)Cl'], ['CpMoO2(Me)2', 'CpMoO2Me2'], ['Zn(Ph2NCS2)2', 'Zn(S2CNPh2)2'], ['(CHCH=CPh2)RuCl2(PCy3)2', 'RuCl2(CHCH=CPh2)(PCy3)2']])('%s is as %s', (label, full) => { expect(saved(label)).toBe(saved(full)); expect(count(label)).toBe(count(full)); });
  it('alkoxides before an imide are counted, (tBuO)3VNtBu', () => { expect(saved('(tBuO)3VNtBu')).toBe(saved('V(NtBu)(OtBu)3')); expect(count('(tBuO)3VNtBu')).toMatch(/^V\(5\) 10 /); });
  it('a vinylcarbene keeps its Ru=C on a bond', () => { expect(saved('RuCl2(CHCH=CPh2)(PCy3)2', 0, 1)).toContain('=[CH]C=C('); });
  // the vinylcarbene of S. T. Nguyen, L. K. Johnson, R. H. Grubbs and J. W. Ziller, J. Am. Chem. Soc. 1992, 114, 3974, Ru(=CHCH=CPh2)Cl2(PR3)2
  it.each(['RuCl2(CHCH=CPh2)(PCy3)2', 'RuCl2(PCy3)2(CHCH=CPh2)', 'Ru(CHCH=CPh2)Cl2(PCy3)2', 'RuCl2(PCy3)2(=CHCH=CPh2)'])('%s has its Ru=C', (label) => {
    expect(saved(label)).toContain(canonical('Cl[Ru](Cl)=CC=C(c1ccccc1)c1ccccc1')); expect(warned(label)).toBe(''); expect(count(label)).toMatch(/^Ru\(4\) 16 1xCHCH=CPh2:X2/);
  });
  // no source needed: as the same label with (CHPh)
  it('Electron Count gives an arylalkylidene and a trioxide their double bonds', () => { expect(count('(ArCH)RuCl2(PCy3)2')).toMatch(/^Ru\(4\) 16 1xCHAr:X2/); expect(count('MnO3(OAc)')).toBe('Mn(7) 14 1xOAc:X 3xO:X2'); });
  // no source needed: tin(II) with one chloride and a borate's charge has no hydrogens
  it.each(['TpSnCl', '(Tp)SnCl', 'TpSn'])('%s has no hydrogen on its tin', (label) => { expect(saved(label)).not.toMatch(/SnH/); expect(saved(label)).toContain('[Sn+]'); });
});

describe('praseodymium', () => {
  // praseodymium(III) triflate, one of the lanthanide triflates Ln(OTf)3: S. Kobayashi, M. Sugiura, H. Kitagawa and W. W.-L. Lam, Chem. Rev. 2002, 102, 2227
  it('Pr(OTf)3 is the triflate, not a propyl', () => { reads('Pr(OTf)3', 'FC(F)(F)S(=O)(=O)O[Pr](OS(=O)(=O)C(F)(F)F)OS(=O)(=O)C(F)(F)F'); });
  // no source needed: as neodymium's of the same text
  it.each(['(OiPr)3', '(N(SiMe3)2)3', '(NO3)3', '(OAc)3', '(acac)3'])('Pr%s is as Nd%s', (rest) => { expect(saved(`Pr${rest}`)).toBe(saved(`Nd${rest}`).replace(/Nd/g, 'Pr')); expect(saved(`Pr${rest}`)).toContain('[Pr]'); });
  // no source needed: each is the structure its text says, bond by bond
  it.each(['(Cp)3', '(CH2SiMe3)3', '(NTf2)3', '(ClO4)3', '(NO3)3·6H2O', '(OTf)3(THF)3'])('Pr%s too', (rest) => { expect(saved(`Pr${rest}`)).toBe(canonical(saved(`Nd${rest}`).replace(/Nd/g, 'Pr'))); expect(saved(`Pr${rest}`)).toContain('[Pr]'); });
  it('text reads it too', () => { const read = readSpecies('Pr(NO3)3·6H2O'); expect(read?.graph.atoms.filter((a) => a.z === 59)).toHaveLength(1); expect(read?.graph.atoms.some((a) => a.z === 60)).toBe(false); });
  it('a propyl with a bond or fewer groups stays one', () => { for (const label of ['PrOMe', 'PrNH2', 'Pr2O', 'Pr(OMe)3Si']) expect(saved(label), label).not.toContain('[Pr'); });
});

describe('whole compounds', () => {
  // no source needed: each is the structure its text says, bond by bond
  it.each([['CH3COO−Na+', 'CC(=O)[O-].[Na+]'], ['CH3COO-Na+', 'CC(=O)[O-].[Na+]'], ['BzO−Na+', '[O-]C(=O)c1ccccc1.[Na+]'], ['MeO−Na+', 'C[O-].[Na+]'], ['NaAc', 'CC(=O)[O-].[Na+]'], ['KAc', 'CC(=O)[O-].[K+]']])('%s is the salt', (label, smiles) => { reads(label, smiles); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['O2SMePh', 'CS(=O)(=O)c1ccccc1'], ['O2SPhCl', 'O=S(=O)(Cl)c1ccccc1'], ['O2StBu2', 'CC(C)(C)S(=O)(=O)C(C)(C)C'], ['O2S(Cl)Me', 'CS(=O)(=O)Cl']])('%s is the sulfone or sulfonyl chloride', (label, smiles) => { reads(label, smiles); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['(Ph)2ICl', '[Cl-].c1ccccc1[I+]c1ccccc1'], ['IPh2OTf', 'c1ccccc1[I+]c1ccccc1.[O-]S(=O)(=O)C(F)(F)F'], ['Tol2IOTf', 'Cc1ccc([I+]c2ccc(C)cc2)cc1.[O-]S(=O)(=O)C(F)(F)F'], ['(4-MeC6H4)2IOTf', 'Cc1ccc([I+]c2ccc(C)cc2)cc1.[O-]S(=O)(=O)C(F)(F)F'], ['(Mes)2IBF4', 'Cc1cc(C)cc(C)c1[I+]c1c(C)cc(C)cc1C.F[B-](F)(F)F']])('%s is the diaryliodonium salt', (label, smiles) => { reads(label, smiles); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['TrBF4', 'F[B-](F)(F)F.c1ccccc1[C+](c1ccccc1)c1ccccc1'], ['DIGLYME', 'COCCOCCOC'], ['OHC-C6H4-Br', 'O=Cc1ccc(Br)cc1'], ['4-OHC-C6H4-Br', 'O=Cc1ccc(Br)cc1'], ['MeO-C6H4-CHO', 'COc1ccc(C=O)cc1']])('%s is read', (label, smiles) => { reads(label, smiles); });
  // no source needed: each is the structure its text says, bond by bond
  it.each([['BrC6H4-4-NC', '[C-]#[N+]c1ccc(Br)cc1'], ['Br-C6H4-CHO', 'O=Cc1ccc(Br)cc1'], ['RbAc', 'CC(=O)[O-].[Rb+]'], ['iPrO−Li+', 'CC(C)[O-].[Li+]']])('%s is read', (label, smiles) => { reads(label, smiles); });
  it.each(['O2SnBu2', 'O2SiPr2'])('%s is no sulfone', (label) => { expect(saved(label)).not.toMatch(/S\(/); expect(warned(label)).not.toBe(''); });
  // diazonium salts, R–N+≡N: IUPAC Gold Book, doi.org/10.1351/goldbook.D01692
  it.each(['PhN2', 'C6H5N2'])('%s with a + beside it has no warning', (label) => { reads(label, 'c1ccccc1[N+]#N', 1); });
  it.each(['NH5C6H4N2', 'C(Me)4C6H4N2'])('%s with a + keeps the warning of its other atoms', (label) => { expect(warned(label, 1)).toContain('bonds'); });
});

describe('warnings', () => {
  // no source needed: what is warned of is in the label's own structure
  it.each(['Mo(N)2Cl2', 'Ru(CHPh)(S)Cl2', 'Pd(C6H4-4-SO3)Br', 'HgO(Cl)'])('%s, saved with a halogen on a ligand, says so', (label) => { expect(warned(label)).toContain('a halogen is joined to'); });
  it.each(['Ti(OCl)4', 'Pd(NCl2)2', 'Zn(SCl)2', 'PdCl2(SOCl2)', 'Pt(NH2Cl)Cl2', 'Pd(F2N)2', 'Ti(N(Cl)2)4', 'PtCl2(S(Cl)2)'])('%s, which writes one so, has no such warning', (label) => { expect(warned(label)).not.toContain('a halogen is joined to'); });
  it.each(['MgEt3', 'Mg(Et)3', 'Mg(CH2SiMe3)2Cl', '(Me3SiCH2)MgCl2'])('%s has more groups than magnesium can hold', (label) => { expect(warned(label)).toContain('higher oxidation state'); });
  it.each(['MgCl2(THF)2', 'MgBr2(OEt2)', 'Mg(OTf)2', 'Ca(acac)2(THF)2', 'nBu2Mg', 'BaO2', 'Mg(en)2Cl2', 'Ca(en)3', 'Zn(en)3'])('%s has no warning', (label) => { expect(warned(label)).toBe(''); });
  it('three chlorides on magnesium may be an ion', () => { expect(warned('MgCl3')).toContain('add its charge'); });
  it('a charge set beside the label leaves that warning', () => { expect(warned('Mo(N)2Cl2', -2)).toContain('a halogen is joined to'); });
});

describe('an ion in text with its sign first', () => {
  // no source needed: a metal's symbol with the size of its charge after the sign says what Ca2+ says
  it.each([['Ca+2', 'Ca2+'], ['Fe+3', 'Fe3+'], ['Na+1', 'Na+'], ['Pr+3', 'Pr3+']])('%s is read as %s', (typed, usual) => { const read = readSpecies(typed); expect(read?.charge).toBe(readSpecies(usual)?.charge); expect(read?.charge).toBeGreaterThan(0); expect(read?.body).toBe(readSpecies(usual)?.body); });
  it.each(['C+2', 'Cl-2', 'Ca+22', 'Ac+1'])('%s is no such ion', (typed) => { expect(readSpecies(typed)).toBeNull(); });
});

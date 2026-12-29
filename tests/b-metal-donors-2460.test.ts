// @vitest-environment jsdom
//
// Small neutral molecules in brackets on a metal, written as they are on their own (MeOH, PhNH2, Me2CO, EtOAc, CNMe): each was read
// from its first letter as a chain on the metal, a hydroxymethyl for MeOH.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { molfileToSave, readMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label, with a methyl on it or none. */
function drawn(label: string, bonds = 0, charge = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (bonds) doc.addBond(doc.addAtom(-20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
/** The two labels are the same compound, whole and on a methyl, and neither has a warning. */
function same(label: string, other: string): void {
  for (const on of [0, 1]) {
    const [a, b] = [drawn(label, on), drawn(other, on)];
    expect([saved(a), warned(a)], `${label} on ${on}`).toEqual([saved(b), warned(b)]);
  }
}

describe('a small molecule in brackets on a metal', () => {
  // The free molecules by name in PubChem: methanol, ethanol, 2-propanol, phenol, methanethiol, aniline, dimethylamine, tert-butylamine,
  // acetone, butanone, benzophenone, ethyl acetate, methyl benzoate, acetic acid, benzaldehyde, acetyl chloride, benzoyl chloride,
  // nitromethane, dimethyl ether, anisole, diphenylphosphinous acid, pyridine
  it.each([
    ['MeOH', 'CO'], ['CH3OH', 'CO'], ['EtOH', 'CCO'], ['C2H5OH', 'CCO'], ['CH3CH2OH', 'CCO'], ['iPrOH', 'CC(C)O'], ['i-PrOH', 'CC(C)O'], ['PhOH', 'Oc1ccccc1'], ['MeSH', 'CS'],
    ['PhNH2', 'Nc1ccccc1'], ['Me2NH', 'CNC'], ['tBuNH2', 'CC(C)(C)N'],
    ['Me2CO', 'CC(C)=O'], ['OCMe2', 'CC(C)=O'], ['acetone', 'CC(C)=O'], ['CH3COCH3', 'CC(C)=O'], ['MeCOEt', 'CCC(C)=O'], ['Ph2CO', 'O=C(c1ccccc1)c1ccccc1'],
    ['EtOAc', 'CCOC(C)=O'], ['AcOEt', 'CCOC(C)=O'], ['MeCO2Et', 'CCOC(C)=O'], ['PhCO2Me', 'COC(=O)c1ccccc1'], ['AcOH', 'CC(=O)O'], ['MeCO2H', 'CC(=O)O'],
    // (the same list in PubChem, with dimethyl sulfoxide, methyl phenyl sulfoxide, triethylamine, N,N-dimethylacetamide, N-methylacetamide and N,N-dimethylformamide)
    ['(CH3)2SO', 'CS(C)=O'], ['PhSOMe', 'CS(=O)c1ccccc1'], ['(C2H5)3N', 'CCN(CC)CC'], ['AcNMe2', 'CC(=O)N(C)C'], ['MeCONHMe', 'CNC(C)=O'], ['Me2NCHO', 'CN(C)C=O'],
    ['PhCHO', 'O=Cc1ccccc1'], ['AcCl', 'CC(=O)Cl'], ['PhCOCl', 'O=C(Cl)c1ccccc1'], ['MeNO2', 'C[N+](=O)[O-]'], ['CH3NO2', 'C[N+](=O)[O-]'], ['MeOMe', 'COC'], ['PhOMe', 'COc1ccccc1'],
    ['Ph2POH', 'OP(c1ccccc1)c1ccccc1'], ['PPh2OH', 'OP(c1ccccc1)c1ccccc1'], ['pyridine', 'c1ccncc1'],
  ])('PdCl2(%s)2 and its zinc and aluminum complexes hold it whole', (name, smiles) => {
    for (const [label, metal, n] of [[`PdCl2(${name})2`, '[Cl][Pd][Cl]', 2], [`(${name})2PdCl2`, '[Cl][Pd][Cl]', 2], [`Pd(${name})2Cl2`, '[Cl][Pd][Cl]', 2], [`ZnCl2(${name})`, '[Cl][Zn][Cl]', 1], [`AlCl3(${name})`, '[Cl][Al]([Cl])[Cl]', 1]] as const) {
      const d = drawn(label);
      expect([saved(d), warned(d)], label).toEqual([canonical([...Array<string>(n).fill(smiles), metal].join('.')), '']);
    }
  });

  // no source needed: each isocyanide by its name, R–N≡C, beside its metal as a phosphine or carbon monoxide is
  it.each([
    ['MeNC', 'C'], ['CNMe', 'C'], ['CH3NC', 'C'], ['CNCH3', 'C'], ['EtNC', 'CC'], ['CNEt', 'CC'], ['iPrNC', 'C(C)C'], ['CNi-Pr', 'C(C)C'], ['PhNC', 'c1ccccc1'], ['CNPh', 'c1ccccc1'],
    ['CNBn', 'Cc1ccccc1'], ['CNXyl', 'c1c(C)cccc1C'], ['MesNC', 'c1c(C)cc(C)cc1C'],
  ])('PdCl2(%s)2 is the isocyanide complex, with no hydrogen added', (name, r) => {
    const complex = canonical(`[C-]#[N+]${r}.[C-]#[N+]${r}.[Cl][Pd][Cl]`);
    for (const label of [`PdCl2(${name})2`, `(${name})2PdCl2`]) { const d = drawn(label); expect([saved(d), warned(d)], label).toEqual([complex, '']); }
  });

  // no source needed: the same ligand with its donor atom first, which was read right
  it.each([
    ['PdCl2(MeOH)(PPh3)', 'PdCl2(HOMe)(PPh3)'], ['Pd(MeOH)(OAc)2', 'Pd(OAc)2(HOMe)'], ['CpFe(CO)2(Me2CO)+', 'CpFe(CO)2(O=CMe2)+'], ['(MeOH)4Ni2+', 'Ni(HOMe)42+'], ['TiCl4(EtOH)2', 'TiCl4(HOEt)2'],
  ])('%s is %s', (label, other) => same(label, other));

  it('has the formula and the electron count of the complex', () => {
    // Counted by hand: Pd C2H8Cl2O2 for two methanols; hexakis(methyl isocyanide)iron(2+) has 18 electrons, d6 and six pairs
    expect(labelTip('PdCl2(MeOH)2', [])?.formula).toBe('C2H8Cl2O2Pd');
    for (const label of ['Fe(CNMe)62+', '(MeNC)6Fe2+']) { const { doc, id } = drawn(label); expect(countElectrons(doc, id)[0]?.electrons, label).toBe(18); }
  });

  it('comes back from a saved molfile', () => {
    // (a saved file keeps the pairs given to the metal as bonds, a main-group halide's with their charges)
    // no source needed: two methanols, two acetones and two methyl isocyanides on the metal
    for (const [label, smiles] of [['PdCl2(MeOH)2', 'C[OH]->[Pd]([Cl])([Cl])<-[OH]C'], ['SnCl4(Me2CO)2', 'CC(C)=[O+][Sn-2](Cl)(Cl)(Cl)(Cl)[O+]=C(C)C'], ['PdCl2(CNMe)2', 'C[N+]#[C-]->[Pd]([Cl])([Cl])<-[C-]#[N+]C']]) {
      const { doc, id } = drawn(label);
      const file = molfileToSave(doc, [id]).molblock;
      expect(canonical(file), label).toBe(canonical(smiles));
      expect(readMolfile(file)!.atoms.map((a) => a.sym), label).toEqual([label]);
    }
  });
});

const PPH3 = '[P](c1ccccc1)(c1ccccc1)c1ccccc1';
/** A label reads as this SMILES, with no warning. */
function reads(label: string, smiles: string): void { const d = drawn(label); expect([saved(d), warned(d)], label).toEqual([canonical(smiles), '']); }

describe('the ligands of a metal written one after another, without brackets', () => {
  // no source needed: each ligand by its own formula, on the metal by its first atom (the dative bonds of PPh3 are left out of the engine's text)
  it.each([
    ['AlEt2OH', 'CC[Al](O)CC'], ['AlEt2OAc', 'CC[Al](CC)OC(C)=O'], ['AuSiPr', '[Au]SC(C)C'], ['AuSiPr-', '[Au-]SC(C)C'], ['AlEt2OTBDMS', 'CC[Al](CC)O[Si](C)(C)C(C)(C)C'],
    ['PdPPh3OTMS', `C[Si](C)(C)O[Pd].${PPH3}`], ['PdPPh3OsBu', `CCC(C)O[Pd].${PPH3}`], ['AuPPh3SiMe3', `C[Si](C)(C)[Au].${PPH3}`],
    ['PdPPh3NO3', `O=[N+]([O-])O[Pd].${PPH3}`], ['Ag(PPh3)NO3', `O=[N+]([O-])O[Ag].${PPH3}`], ['AgNO3(PPh3)', `O=[N+]([O-])O[Ag].${PPH3}`], ['PdMeNO3', 'C[Pd]O[N+](=O)[O-]'], ['CuNO3', '[Cu]O[N+](=O)[O-]'], // (four nitriles fill copper(I): the perchlorate is beside the cation, G. J. Kubas, Inorg. Synth. 1979, 19, 90)
    ['CuClO4(MeCN)4', 'CC#N.CC#N.CC#N.CC#N.[Cu+].[O-]Cl(=O)(=O)=O'], ['Pd(PPh3)ClO4', `O=Cl(=O)(=O)[O-].[Pd+].${PPH3}`], ['Pd(PPh3)2(ClO4)2', `O=Cl(=O)(=O)O[Pd]OCl(=O)(=O)=O.${PPH3}.${PPH3}`],
    ['PtMe(Cl)(Me2S=O)', 'CS(C)=O.C[Pt][Cl]'], ['Pd(MeCO2)2', 'CC(=O)O[Pd]OC(C)=O'], ['Pd(PhCO2)2', 'O=C(O[Pd]OC(=O)c1ccccc1)c1ccccc1'],
  ])('%s', reads);

  // no source needed: an ether after a metal with no alkyl count of its own is still the ether
  it.each([['ZnCl2Et2O', 'ZnCl2(OEt2)'], ['AlCl3OEt2', 'AlCl3(OEt2)'], ['AlMe3OEt2', 'AlMe3(OEt2)']])('%s is still %s', (label, other) => same(label, other));

  it('an isocyanide is read where the label starts with another ligand', () => {
    // no source needed: the same complex with the ligands in another order
    same('(PPh3)PdCl2(CNPh)', 'PdCl2(PPh3)(CNPh)');
    reads('PdCl2(PPh3)(CNPh)', `[C-]#[N+]c1ccccc1.Cl[Pd]Cl.${PPH3}`);
  });
});

describe('a charge typed at the end of a metal\'s label', () => {
  // no source needed: the charge is as typed, on the metal, and the halides stay bonded
  it.each([
    ['Pd(OMe)2Cl-', 'CO[Pd-](Cl)OC'], ['Pt(NH3)Cl3-', 'N.Cl[Pt-](Cl)Cl'], ['Rh(CO)2I2-', '[C-]#[O+].[C-]#[O+].I[Rh-]I'],
    ['PdOH2-', 'O[Pd-]O'], ['CuOH22+', 'O.[Cu+2]'], ['FeOH22+', 'O.[Fe+2]'],
  ])('%s', reads);
});

it('counts the R groups of a metal alkoxide with an open R', () => {
  // no source needed: as many O–R as typed, with a charge or none
  for (const [label, n] of [['TiOR4', 4], ['PdOR2', 2], ['TiOR3+', 3], ['AlOR4-', 4]] as const) {
    const text = toMolfile(drawn(label).doc, [drawn(label).id]).molblock;
    const m = RDKit.get_mol(text), smiles = m.get_smiles() as string; m.delete();
    expect([(smiles.match(/\[O\]/g) ?? []).length, (smiles.match(/\*/g) ?? []).length], label).toEqual([n, n]);
  }
});

describe('other ligands of a metal written in one label', () => {
  // no source needed: each ligand by its own formula, joined by its O or S, its lone pair (left out of the engine's text) or as its ion beside the metal
  const [CP, PH3] = ['[CH]1C=CC=C1', 'P(c1ccccc1)(c1ccccc1)c1ccccc1'];
  it.each([
    ['PdCl2(MeOBz)2', 'Cl[Pd]Cl.COC(=O)c1ccccc1.COC(=O)c1ccccc1'], ['PdCl2(MeNHBz)2', 'Cl[Pd]Cl.CNC(=O)c1ccccc1.CNC(=O)c1ccccc1'], ['PdCl2(CNm-Tol)2', 'Cl[Pd]Cl.[C-]#[N+]c1cccc(C)c1.[C-]#[N+]c1cccc(C)c1'],
    ['Pd(CF3CO2)2', 'FC(F)(F)C(=O)O[Pd]OC(=O)C(F)(F)F'], ['Pd(HCO2)2', 'O=CO[Pd]OC=O'], ['PdCl2(sBu2SO)2', 'Cl[Pd]Cl.CCC(C)S(=O)C(C)CC.CCC(C)S(=O)C(C)CC'], ['PdCl2((CH3)2S=O)2', 'Cl[Pd]Cl.CS(C)=O.CS(C)=O'], ['(PPh3)PdCl2(Me2S=O)', `Cl[Pd]Cl.CS(C)=O.${PH3}`],
    ['PdClPPh3OTMS', `Cl[Pd]O[Si](C)(C)C.${PH3}`], ['PdPPh3OSiMe2tBu', `[Pd]O[Si](C)(C)C(C)(C)C.${PH3}`], ['PdOSiMe3OMe', 'CO[Pd]O[Si](C)(C)C'], ['AuSiPrI', 'CC(C)S[Au]I'], ['AuSiPr(PPh3)', `CC(C)S[Au].${PH3}`],
    ['CpFe(CO)2ClO4', `[C-]#[O+].[C-]#[O+].[O-][Cl+3]([O-])([O-])[O-].[Fe+]${CP}`], ['PdFNO3', 'F[Pd]O[N+](=O)[O-]'], ['Co(NH3)5NO32+', 'N.N.N.N.N.O=[N+]([O-])O[Co+2]'], ['AuClO4-', '[O-][Cl+3]([O-])([O-])O[Au-]'], ['FrNO3', '[Fr+].O=[N+]([O-])[O-]'],
    ['PtHCl2-', 'Cl[PtH-]Cl'], ['Pd(PPh3)HCl-', `Cl[PdH-].${PH3}`],
    ['CuBH4', '[Cu+].[BH4-]'], ['TiCl3BH4', 'Cl[Ti+](Cl)Cl.[BH4-]'], ['Cu(MeCN)4PF6', '[Cu+].CC#N.CC#N.CC#N.CC#N.F[P-](F)(F)(F)(F)F'], ['Zn(BF4)2', '[Zn+2].F[B-](F)(F)F.F[B-](F)(F)F'],
    // no source needed: the siloxide and the alkoxide by their own formulas
    ['AlEt2OSiiPr3', 'CC[Al](CC)O[Si](C(C)C)(C(C)C)C(C)C'], ['AlEt2OCF3', 'CC[Al](CC)OC(F)(F)F'], ['Cl2PdOH22+', 'Cl[Pd+2]Cl.O'],
  ])('%s', reads);

  it('an open alkoxide with a charge, or whose R has a number', () => {
    // no source needed: as many O–R as typed; PdOR3 and AlOR4 have one, R³ and R⁴, for palladium holds no three and aluminum no four
    for (const [label, n, charge] of [['PdOR42-', 4, -2], ['PdOR22-', 2, -2], ['PdOR3', 1, 0], ['TiOR1', 1, 0], ['PdClOR2', 1, 0], ['AlOR4', 1, 0], ['PdOR12', 1, 0]] as const) {
      const smiles = saved(drawn(label));
      expect([(smiles.match(/\*/g) ?? []).length, /=\[?O/.test(smiles), Number(/\[Pd-(\d)/.exec(smiles)?.[1] ?? 0)], `${label} ${smiles}`).toEqual([n, false, Math.abs(charge)]);
    }
  });

  it('are as many as the label says on a metal of a high oxidation state, whatever charge is set beside it', () => {
    // no source needed: the alkoxides counted in the label
    for (const [label, charge, n] of [['CeOR4', 0, 4], ['CrOR4', 0, 4], ['CrOR6', 0, 6], ['FeOAr4', 0, 4], ['IrOR4', 0, 4], ['PdOR2', 1, 2], ['PdOR2', -1, 2]] as const) {
      const smiles = saved(drawn(label, 0, charge));
      expect([(smiles.match(/\*/g) ?? []).length, /\[Pd[^\]]*\]/.exec(smiles)?.[0].includes('+') ?? false], `${label} ${smiles}`).toEqual([n, charge > 0]);
    }
  });

  it('a nitrate after another ligand is on the metal, and the digit before the sign is the charge', () => {
    // no source needed: the ligands as typed
    for (const [label, smiles] of [['PdCONO3', '[Pd]O[N+](=O)[O-].[C-]#[O+]'], ['PdCF3NO3', 'FC(F)(F)[Pd]O[N+](=O)[O-]'], ['PdCH3NO3', 'C[Pd]O[N+](=O)[O-]'], ['PtNH3NO3', '[Pt]O[N+](=O)[O-].N'], ['VONO3', 'O=[V]O[N+](=O)[O-]'], ['Co(NH3)5NO32+', '[Co+2]O[N+](=O)[O-].N.N.N.N.N']]) expect([saved(drawn(label)), warned(drawn(label))], label).toEqual([canonical(smiles), '']);
    for (const [label, electrons] of [['CpRuCl(PPh3)2', 18], ['Cp2ZrCl2', 16], ['Cp*RhCl2', 16]] as const) { // Green, J. Organomet. Chem. 1995, 500, 127: Cp gives five, a halide one, a phosphine two
      const { doc, id } = drawn(label);
      expect(countElectrons(doc, id)[0]?.electrons, label).toBe(electrons);
    }
  });

  it('are counted by the electron count as they are read', () => {
    // Green, J. Organomet. Chem. 1995, 500, 127: an ester, amide, isocyanide or phosphine gives two electrons, an alkoxide, siloxide or halide one; Ti has 4, Pd 10, Fe 8, Co 9
    for (const [label, oxidation, electrons] of [['TiCl4(EtOAc)2', 4, 12], ['PdCl2(MeCONMe2)2', 2, 16], ['TiOR4', 4, 8], ['PdOR2', 2, 12], ['PdCl(PPh3)2OSiMe3', 2, 16], ['AuPPh3OSiMe3', 1, 14], ['PdOR42-', 2, 16], ['CpCo(CNMe)2', 1, 18], ['CpFe(CO)2(MeNC)+', 2, 18], ['AlEt2OSiiPr3', 3, 0]] as const) {
      const { doc, id } = drawn(label), e = countElectrons(doc, id)[0];
      // (aluminum with an ether-like oxygen: only its oxidation state is checked)
      if (label !== 'AlEt2OSiiPr3') expect(e?.electrons, label).toBe(electrons);
      expect(e?.oxidation, label).toBe(oxidation);
    }
  });

  it('a protonated ether on a metal is no two ethyls, and a small molecule alone is read as it was typed', () => {
    // no source needed: the ether whole, with its proton
    expect(saved(drawn('PdCl2(Et2OH)+'))).not.toContain('OH]');
    for (const label of ['((CH3)2CO)', '((H2N)2CO)']) expect(warned(drawn(label)), label).not.toBe('');
  });
});

describe('a metal whose state its label tells', () => {
  const states = (label: string) => { const { doc, id } = drawn(label); return countElectrons(doc, id)[0]?.oxidation; };
  // no source needed: carbonate is 2−, nitrate, alkoxides, thiolates and Cp are 1− each, counted by hand from each label
  it.each([['Co(NH3)4CO3NO3', 3], ['FeCO3NO3', 3], ['Fe(CO)3NO3', 1], ['Cp2TiOMe2', 4], ['Cp2TiSPh2', 4], ['Cp2ZrSMe2', 4], ['CpTiOMe3', 4], ['TiCp2OMe2', 4]])('%s is counted as %s', (label, state) => {
    expect(states(label)).toBe(state);
  });

  it('a carbonate before a nitrate is the carbonate in the structure too', () => {
    same('FeCO3NO3', 'Fe(CO3)(NO3)');
    same('Co(NH3)4CO3NO3', 'Co(NH3)4(CO3)(NO3)');
  });

  it('a BF4 and the charge after a halogen: the ion beside the metal, and no charge on the halogen', () => {
    // no source needed: each label's own atoms
    expect(saved(drawn('Pd(BF4)Cl2-'))).toBe(canonical('[Cl][Pd][Cl].F[B-](F)(F)F'));
    expect(saved(drawn('PdCl2OAr22-'))).toBe(saved(drawn('PdCl2(OAr)22-')));
    expect(saved(drawn('PdCl2OAr22-')).match(/O/g)).toHaveLength(2);
  });

  it('is said to be too high where the metal has no such state', () => {
    for (const label of ['PdCl2Et2OH', 'ZnCl2Et2OH', 'TiCl3Et2OH', 'Zn(OMe)5', 'AgCl4']) expect(warned(drawn(label)), label).toContain('higher oxidation state');
    for (const label of ['AlEt2OH', 'Zr(CO)5', 'Zn(NH3)62+', 'Fe(CNMe)62+', 'Pd(NH3)4Ph2', 'WMe6', 'OsO4', 'KMnO4', 'ZnCl42-', 'AuCl4-', 'PtCl62-', 'ZnCl2Et2O', 'PdCl4(PPh3)2', 'TiCl4(NO)', 'Zn(acac)2']) expect(warned(drawn(label)), label).not.toContain('oxidation state');
  });
});

describe('what is not such a molecule stays as it was', () => {
  // no source needed: a charged ligand, or a group joined by its carbon, by its own formula
  it.each([
    ['Pd(MeO)2', '[Pd](OC)OC'], ['Pd(OCMe3)2', '[Pd](OC(C)(C)C)OC(C)(C)C'], ['Pd(OCHMe2)2', '[Pd](OC(C)C)OC(C)C'], ['Pd(CH2OH)2', '[Pd](CO)CO'], ['Zn(Me2N)2', '[Zn](N(C)C)N(C)C'],
    ['(MeNH)2CO', 'CNC(=O)NC'], ['(PhNH)2CO', 'O=C(Nc1ccccc1)Nc1ccccc1'], ['PhNCO', 'O=C=Nc1ccccc1'], ['MeNCS', 'CN=C=S'], ['MeNC', '[C-]#[N+]C'],
  ])('%s', (label, smiles) => {
    const d = drawn(label);
    expect([saved(d), warned(d)]).toEqual([canonical(smiles), '']);
  });
});

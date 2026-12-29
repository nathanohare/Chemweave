// @vitest-environment jsdom
//
// Labels of whole compounds typed on their own: salts, ethylene complexes and spellings in another order, and the warning for one that gains hydrogens.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { molfileToSave, readMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label alone, or with a methyl or two on it. */
function drawn(label: string, bonds = 0, charge = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const engine = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
/** The label is this compound, for the engine and in a saved file, has no warning, and comes back from the file as the label. */
function reads(label: string, smiles: string): void {
  const d = drawn(label), file = molfileToSave(d.doc, [d.id]).molblock;
  expect([engine(d), warned(d)], label).toEqual([canonical(smiles), '']);
  expect(readMolfile(file)!.atoms.map((a) => a.sym), `${label} reopened`).toEqual([label]);
}

const formula = (label: string): string | undefined => { const { doc, id } = drawn(label); return labelTip(label, labelTipBonds(doc, doc.atoms.get(id)!))?.formula; };

describe('ethylene typed as a ligand', () => {
  // no source needed: ethylene by its formula, beside the metal and its other ligands as typed (Zeise's salt, K[PtCl3(C2H4)])
  it.each([
    ['KPtCl3(C2H4)', '[K+].Cl[Pt-](Cl)Cl.C=C'], ['PdCl2(C2H4)', 'Cl[Pd]Cl.C=C'], ['PdCl2(CH2=CH2)', 'Cl[Pd]Cl.C=C'], ['Ni(C2H4)3', '[Ni].C=C.C=C.C=C'], ['Fe(CO)4(H2C=CH2)', '[Fe].[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].C=C'],
  ])('%s', reads);

  it('gives two electrons', () => {
    // Green, J. Organomet. Chem. 1995, 500, 127: an alkene gives two electrons; the platinum of Zeise's salt has 16, the iron 18
    for (const [label, electrons] of [['KPtCl3(C2H4)', 16], ['Fe(CO)4(CH2=CH2)', 18], ['Pd(PPh3)2(C2H4)', 16]] as const) { const { doc, id } = drawn(label); expect(countElectrons(doc, id)[0]?.electrons, label).toBe(electrons); }
  });

  it('a C2H4 between two atoms stays the chain', () => {
    // no source needed: butane, a chain of two carbons between two methyls
    expect(engine(drawn('C2H4', 2))).toBe('CCCC');
  });
});

describe('a salt typed by its formula', () => {
  // no source needed: the acetylide (two carbons, 2−), cyanamide (NCN, 2−) or ethynide ion and its metals, as typed
  it.each([
    ['K2C2', '[K+].[K+].[C-]#[C-]'], ['CaC2', '[Ca+2].[C-]#[C-]'], ['Ag2C2', '[Ag+].[Ag+].[C-]#[C-]'], ['Na2CN2', '[Na+].[Na+].[N-]=C=[N-]'], ['Ag2CN2', '[Ag+].[Ag+].[N-]=C=[N-]'], ['CaNCN', '[Ca+2].[N-]=C=[N-]'],
    ['NaC2H', '[Na+].[C-]#C'], ['KCCH', '[K+].[C-]#C'], ['K2S', '[K+].[K+].[S-2]'], ['Na2O', '[Na+].[Na+].[O-2]'], ['PhBF3K', '[K+].F[B-](F)(F)c1ccccc1'], ['PhB(OH)3Na', '[Na+].O[B-](O)(O)c1ccccc1'],
  ])('%s', reads);

  it('the label\'s tip has its formula', () => {
    // no source needed: the atoms of the label
    expect(['CaC2', 'Ag2CN2', 'PPh2OMe', 'NCSMe'].map(formula)).toEqual(['C2Ca', 'CAg2N2', 'C13H13OP', 'C2H3NS']);
  });

  it('CaCN2, which some write for the cyanide, and KCN2 stay marked', () => {
    for (const label of ['CaCN2', 'KCN2', 'K4Mo2Cl8', 'Cs3W2Cl9', 'NaOC6H3Me2', 'NaOC6H2Me3', 'Pd(o-Tol)PtBu2', 'PdPPh3SF6']) expect(warned(drawn(label)), label).toContain('can\'t be read');
  });
});

describe('a compound typed in another order', () => {
  // no source needed: each group of the label by its own formula (oxalyl chloride, dimethyl oxalate, methanedisulfonic acid, methyl thiocyanate, methyl diphenylphosphinite)
  it.each([
    ['(ClOC)2', 'ClC(=O)C(=O)Cl'], ['(MeOCO)2', 'COC(=O)C(=O)OC'], ['(EtOOC)2', 'CCOC(=O)C(=O)OCC'], ['(Me2NCO)2', 'CN(C)C(=O)C(=O)N(C)C'], ['(H2NCO)2', 'NC(=O)C(N)=O'], ['(HO3S)2CH2', 'OS(=O)(=O)CS(=O)(=O)O'],
    ['NCSMe', 'CSC#N'], ['NCSCH3', 'CSC#N'], ['PPh2OMe', 'COP(c1ccccc1)c1ccccc1'], ['PPhOMe2', 'COP(OC)c1ccccc1'], ['PtBu2OMe', 'COP(C(C)(C)C)C(C)(C)C'], ['PtBu2NMe2', 'CN(C)P(C(C)(C)C)C(C)(C)C'],
    ['PdCl2Me2S', 'Cl[Pd]Cl.CSC'], ['CuBrMe2S', '[Cu]Br.CSC'],
    ['PdCl2(Ph2PO(tBu))2', 'Cl[Pd]Cl.CC(C)(C)OP(c1ccccc1)c1ccccc1.CC(C)(C)OP(c1ccccc1)c1ccccc1'], ['PPh3AuSH', 'S[Au].c1ccc(P(c2ccccc2)c2ccccc2)cc1'],
  ])('%s', reads);
});

describe('a label on its own that would gain hydrogens', () => {
  it('has the warning', () => {
    for (const label of ['NCPdNC', 'PhN2SnMe3', 'PhN2', 'SbCl3(PPh3)2', 'AsCl3(PPh3)', 'COC', 'C2N2', 'PdCHOMe', 'PdCHPh', '(OCH2CH2)3N']) expect(warned(drawn(label)), label).toContain('hydrogens');
  });

  it('a group with one, two or three free bonds, a reagent and a complex have none', () => {
    for (const label of ['Ph', 'CO2Me', 'OMe', 'NHBoc', 'CH2CH2', '(CH2)3', 'CH2CH2O', 'CONH', 'OCMe2CH2', 'CHPh', 'DCM', 'PCC', 'DCC', 'AIBN', 'TMEDA', 'Pd(PPh3)4', 'Fe(CO)5', '(CO)5MnBr', 'Cp2Fe', 'Pd(OAc)2', 'Br2', 'NBS', 'BuLi', 'LiAlH4', 'Pd=CHPh', 'Ru(CO)3(PPh3)2', 'FeSCN2+']) expect(warned(drawn(label)), label).toBe('');
  });
});

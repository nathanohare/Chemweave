// @vitest-environment jsdom
//
// Adducts of boron, silicon and antimony halides in one label, an alkali metal's ion with its solvent, and diazo compounds typed as their anion.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelTip } from '../src/chem/label-tip';
import { atomLabelGraph } from '../src/chem/labels';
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

describe('an adduct in one label', () => {
  // no source needed: the donor's pair makes it + and the acceptor −, as in the reagent list's BF3·OEt2 (F3B−–O+Et2); the atoms are the label's own
  it.each([
    ['BF3(OEt2)', 'F[B-](F)(F)[O+](CC)CC'], ['(Et2O)BF3', 'F[B-](F)(F)[O+](CC)CC'], ['F3BOEt2', 'F[B-](F)(F)[O+](CC)CC'], ['BF3(MeOH)', 'F[B-](F)(F)[OH+]C'], ['BF3(MeCN)', 'F[B-](F)(F)[N+]#CC'],
    ['BH3(THF)', '[BH3-][O+]1CCCC1'], ['BH3(SMe2)', '[BH3-][S+](C)C'], ['BH3SMe2', '[BH3-][S+](C)C'], ['Me2SBH3', '[BH3-][S+](C)C'], ['(Me2S)BH3', '[BH3-][S+](C)C'],
    ['H3NBH3', '[NH3+][BH3-]'], ['BH3(NMe3)', '[BH3-][N+](C)(C)C'], ['BH3(PPh3)', '[BH3-][P+](c1ccccc1)(c1ccccc1)c1ccccc1'],
    ['B(C6F5)3(OEt2)', 'CC[O+](CC)[B-](c1c(F)c(F)c(F)c(F)c1F)(c1c(F)c(F)c(F)c(F)c1F)c1c(F)c(F)c(F)c(F)c1F'],
    ['SiCl4(py)2', 'Cl[Si-2](Cl)(Cl)(Cl)([n+]1ccccc1)[n+]1ccccc1'], ['SbCl5(OEt2)', 'Cl[Sb-](Cl)(Cl)(Cl)(Cl)[O+](CC)CC'],
  ])('%s', reads);

  it('a borane adduct on a drawn group', () => {
    // no source needed: methylborane's dimethyl sulfide adduct, four bonds on boron
    const d = drawn('BH2(SMe2)', 1);
    expect([engine(d), warned(d)]).toEqual([canonical('C[BH2-][S+](C)C'), '']);
  });

  it('a silane\'s or phosphorane\'s hydrogens stay in the file', () => {
    // no source needed: the two hydrogens typed
    reads('SiH2Cl2(py)2', 'Cl[SiH2-2](Cl)([n+]1ccccc1)[n+]1ccccc1');
    reads('PH2F3(py)', 'F[PH2-](F)(F)[n+]1ccccc1');
  });

  it('what is no adduct is still marked: too many bonds, a silyl group with a solvent, a charge beside one, two bonds', () => {
    for (const label of ['BF4', 'BH3(OMe)', 'SiCl5', 'BF3(OEt2)2', 'SiMe4(py)', 'POCl3(py)', 'PCl5(PCl3)']) expect(warned(drawn(label)), label).not.toBe('');
    for (const [label, bonds, charge] of [['CH2SiMe3(THF)', 1, 0], ['BH3(THF)', 0, -1], ['BF3OEt2', 0, -1], ['H3NBH3', 0, 1], ['(Me3Si)2O', 2, 0], ['BcatNMe3', 2, 0]] as const) expect(warned(drawn(label, bonds, charge)), label).not.toBe('');
  });
});

describe('an alkali metal with whole molecules on it', () => {
  // no source needed: each molecule by itself, and the metal's own charge or halide, as typed
  it.each([
    ['Na(H2O)6+', 'O.O.O.O.O.O.[Na+]'], ['[Li(THF)4]+', '[Li+].C1CCOC1.C1CCOC1.C1CCOC1.C1CCOC1'], ['Li(NH3)4+', '[Li+].N.N.N.N'], ['LiCl(THF)3', '[Li+].[Cl-].C1CCOC1.C1CCOC1.C1CCOC1'], ['Li(THF)3Cl', '[Li+].[Cl-].C1CCOC1.C1CCOC1.C1CCOC1'],
    ['LiPh(OEt2)2', '[Li+].[c-]1ccccc1.CCOCC.CCOCC'], ['LiN(SiMe3)2(THF)', '[Li+].C[Si](C)(C)[N-][Si](C)(C)C.C1CCOC1'], ['LiCH2SiMe3(THF)', '[Li+].[CH2-][Si](C)(C)C.C1CCOC1'], ['Li(THF)4BF4', '[Li+].F[B-](F)(F)F.C1CCOC1.C1CCOC1.C1CCOC1.C1CCOC1'],
    ['K(18-crown-6)+', '[K+].C1COCCOCCOCCOCCOCCO1'],
  ])('%s', reads);

  it('the + set beside the label is the metal\'s too', () => {
    // no source needed: the same ion, its + from the charge tool
    const d = drawn('Na(H2O)6', 0, 1);
    expect([engine(d), warned(d)]).toEqual([canonical('O.O.O.O.O.O.[Na+]'), '']);
  });

  it('another metal beside it keeps its own ligands', () => {
    // no source needed: the ligands of a platinate, a cobaltate, an aurate and a tungstate are on that metal (two electrons each), none on the alkali metal
    for (const label of ['KPtCl3(NH3)', 'KPtCl3(PPh3)', 'KPtCl3(DMSO)', 'NaCo(CO)3(PPh3)', 'NaAuCl2(py)', 'NaW(CO)5(NH3)']) {
      const { doc } = drawn(label), g = atomLabelGraph({ label }, 0)!, metal = (i: number) => [11, 19].includes(g.atoms[i].z);
      expect(g.bonds.some((b) => metal(b.a) || metal(b.b)), label).toBe(false);
      expect(atomWarnings(doc, doc.atoms.values().next().value!), label).toEqual([]);
    }
  });

  it('a salt with its solvent is the salt as it reads alone, and a part of one is marked', () => {
    reads('LiSnMe3(THF)', '[Li+].C[Sn-](C)C.C1CCOC1'); // no source needed: the salt and its solvent, as typed
    reads('LiNO3(H2O)3', '[Li+].[O-][N+](=O)[O-].O.O.O'); // no source needed: lithium nitrate trihydrate, as typed
    reads('Fr(H2O)6+', '[Fr+].O.O.O.O.O.O'); // no source needed: as sodium's
    for (const label of ['LiOCH2(THF)', 'LiCH2CH2(THF)', 'LiN(THF)', 'LiC(THF)', 'LiSiMe2(PMe3)']) expect(warned(drawn(label)), label).toContain('can\'t be read');
  });

  it('one with no +, on a structure or with something that is no solvent is marked', () => {
    for (const [label, bonds] of [['Na(H2O)6', 0], ['Li(THF)3', 1], ['Na(H2O)6+', 1], ['Li(TMEDA)+', 1], ['K(NO3)2+', 0], ['Li(O2)+', 0], ['Na(H2O)62+', 0], ['Na(18-crown-6)99+', 0]] as const) expect(warned(drawn(label, bonds)), label).toContain('can\'t be read');
  });
});

describe('a diazo compound typed as its anion', () => {
  // no source needed: the hydrogen of the diazo carbon taken off, its − there; the other atoms as typed (the neutral compounds are in PubChem as
  // ethyl diazoacetate, trimethylsilyldiazomethane and diazomethane)
  it.each([
    ['EtO2CCN2-', 'CCOC(=O)[C-]=[N+]=[N-]'], ['EtO2CC(N2)-', 'CCOC(=O)[C-]=[N+]=[N-]'], ['Me3SiCN2-', 'C[Si](C)(C)[C-]=[N+]=[N-]'], ['CHN2-', '[CH-]=[N+]=[N-]'], ['LiC(N2)CO2Et', '[Li+].CCOC(=O)[C-]=[N+]=[N-]'], ['LiCHN2', '[Li+].[CH-]=[N+]=[N-]'],
    ['AcCN2-', 'CC(=O)[C-]=[N+]=[N-]'], ['PhCN2-', '[N-]=[N+]=[C-]c1ccccc1'], ['(MeO)2POCN2-', 'COP(=O)(OC)[C-]=[N+]=[N-]'], ['Me3SiCN2Li', '[Li+].C[Si](C)(C)[C-]=[N+]=[N-]'], ['TMSC(Li)N2', '[Li+].C[Si](C)(C)[C-]=[N+]=[N-]'],
    ['LiC(N2)TMS', '[Li+].C[Si](C)(C)[C-]=[N+]=[N-]'], ['LiC(=N2)CO2Et', '[Li+].CCOC(=O)[C-]=[N+]=[N-]'], ['CsCHN2', '[Cs+].[CH-]=[N+]=[N-]'],
  ])('%s', reads);

  it('one whose carbon still has its hydrogen is marked, not read as a hydrazine', () => {
    for (const label of ['EtO2CCHN2-', 'PhCHN2-', 'LiCH2N2', 'KCN2', 'AgC(N2)CO2Et', 'EtO2CN2-', 'CH2CN2-']) { expect(warned(drawn(label)), label).toContain('can\'t be read'); if (label !== 'CH2CN2-') expect(labelTip(label, []), label).toBe(null); }
  });

  it('the − set beside the label is the diazo carbon\'s too', () => {
    // no source needed: the same anion, its − from the charge tool
    const d = drawn('EtO2CCN2', 0, -1);
    expect([engine(d), warned(d)]).toEqual([canonical('CCOC(=O)[C-]=[N+]=[N-]'), '']);
  });

  it('a − typed after another atom of a diazo compound is that atom\'s', () => {
    // no source needed: diazoacetate, diazoacetone's enolate and a diazo amide's anion, as typed
    for (const [label, smiles] of [['N2CHCO2-', '[N-]=[N+]=CC(=O)[O-]'], ['N2CHCOCH2-', '[N-]=[N+]=CC(=O)[CH2-]'], ['N2CHCONH-', '[N-]=[N+]=CC(=O)[NH-]']]) reads(label, smiles);
  });
});

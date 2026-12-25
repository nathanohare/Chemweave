// @vitest-environment jsdom
//
// Coordinators #2525: acids of a metal typed as formulas, and an oxide, alkoxide or sulfonate on a metal without brackets.
// The chemistry engine (RDKit) compares each with a SMILES written out by hand from what the formula says (no source
// needed: a group has the atoms its formula writes, and the oxidation states follow from the charges of the anions).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { readSpecies, speciesFormula } from '../src/chem/species';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string => { const m = RDKit.get_mol(s); try { return m.get_smiles(); } finally { m.delete(); } };
function label(text: string) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
  return { doc, id };
}
/** A label on its own is this structure, with no warning. */
const same = (text: string, smiles: string) => {
  const { doc, id } = label(text);
  expect({ smiles: canon(toMolfile(doc, [id]).molblock), warnings: atomWarnings(doc, doc.atoms.get(id)!) }, text).toEqual({ smiles: canon(smiles), warnings: [] });
};
const state = (text: string) => { const { doc, id } = label(text); return countElectrons(doc, id).map((c) => [c.oxidation, c.notes]); };
const formula = (text: string) => { const s = readSpecies(text); return s ? speciesFormula(s) : null; };

describe('An acid of a metal, of selenium or of arsenic', () => {
  it('has its hydrogens on oxygen', () => {
    // (Greenwood and Earnshaw, Chemistry of the Elements: the acids (HO)2MO2 of Mo, W, Cr and Se, HOMO3 of Mn, Tc and Re)
    same('H2MoO4', 'O[Mo](=O)(=O)O');
    same('H2WO4', 'O[W](=O)(=O)O');
    same('HReO4', 'O[Re](=O)(=O)=O');
    same('HMnO4', 'O[Mn](=O)(=O)=O');
    same('HVO3', 'O[V](=O)=O');
    same('H2Cr2O7', 'O[Cr](=O)(=O)O[Cr](=O)(=O)O');
    same('H2SeO4', 'O[Se](=O)(=O)O');
    same('H3AsO4', 'O[As](=O)(O)O');
    same('H3AsO3', 'O[As](O)O');
    same('H6TeO6', 'O[Te](O)(O)(O)(O)O');
    expect(['H2MoO4', 'HReO4', 'H2SeO4', 'H2Cr2O7'].map(formula)).toEqual(['H2MoO4', 'HO4Re', 'H2O4Se', 'Cr2H2O7']);
  });
  it('is chloroauric or chloroplatinic acid with a proton beside the anion', () => {
    same('HAuCl4', '[H+].Cl[Au-](Cl)(Cl)Cl');
    same('H2PtCl6', '[H+].[H+].Cl[Pt-2](Cl)(Cl)(Cl)(Cl)Cl');
    same('HAuBr4', '[H+].Br[Au-](Br)(Br)Br');
    same('H2PdCl4', '[H+].[H+].Cl[Pd-2](Cl)(Cl)Cl');
  });
});

describe('An oxide or alkoxide of vanadium(V) with another ligand', () => {
  it('is read as it is without the ligand', () => {
    same('VO3Me(py)', 'O=[V](=O)OC.c1ccncc1');
    same('VO3Me(H2O)', 'O=[V](=O)OC.O');
    same('VO3Me', 'O=[V](=O)OC');
  });
});

describe('An O and a sulfonate on a metal', () => {
  it('is an alkyl sulfate, or an oxide and a sulfonate on a metal that has oxides', () => {
    same('CuOSO3Me', '[Cu]OS(=O)(=O)OC');
    same('CuOSO3H', '[Cu]OS(=O)(=O)O');
    same('VOSO3Me', 'O=[V]OS(=O)(=O)C');
    same('VOSO3NH2', 'O=[V]OS(=O)(=O)N');
    same('CuOSO3C6H4Me', '[Cu]OS(=O)(=O)Oc1ccc(C)cc1');
  });
  it('is counted so too', () => {
    expect(['CuOSO3Me', 'CuOSO3H', 'CuOSO3C6H4Me'].map(state)).toEqual(Array(3).fill([[1, []]]));
    expect(['VOSO3Me', 'VOSO3NH2', 'VOSO3NMe2'].map(state)).toEqual(Array(3).fill([[3, []]]));
  });
});

describe('Two triphenylphosphine oxides beside two halides or nitrates', () => {
  it('are not a porphyrin and two oxides', () => {
    same('PdCl2TPPO2', 'Cl[Pd]Cl.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    same('[PdCl2TPPO2]', 'Cl[Pd]Cl.O=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1');
    expect([state('[PdCl2TPPO2]'), state('UO2(NO3)2TPPO2'), state('FeC6F5TPPO2')]).toEqual([[[2, []]], state('UO2(NO3)2(OPPh3)2'), state('Fe(TPP)(C6F5)O2')]);
    expect([state('PdCl2TPPO2'), state('FeTPPO2')]).toEqual([[[2, []]], state('Fe(TPP)O2')]);
  });
});

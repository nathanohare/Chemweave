// @vitest-environment jsdom
//
// Coordinators #2232: labels with a double bond written in brackets, hydrates with a count, salts of a bracketed cation,
// and a few ions and salts that were misread. Structures are compared by the chemistry engine (RDKit) with a SMILES written
// out by hand from the formula (no source needed).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { graphSmilesOf, groupGraph } from '../src/chem/group-smiles';
import { labelGraph, tokenize } from '../src/chem/labels';
import { readSpecies, speciesFormula } from '../src/chem/species';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label alone, or on a methyl drawn to its left (−1) or right (1). */
function label(text: string, charge = 0, side = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (side) doc.addBond(doc.addAtom(30 * side, 0, 6).id, id, 1);
  });
  return { doc, id };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const warnings = (doc: Doc) => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a));

describe('a label with a double bond written first in brackets', () => {
  it('is the group, on either side of a structure', () => {
    for (const [text, smiles] of [
      ['C(=O)OMe', 'CC(=O)OC'], ['S(=O)2Ph', 'CS(=O)(=O)c1ccccc1'], ['C(=NH)NH2', 'CC(=N)N'], ['S(=O)(=NH)Me', 'CS(C)(=O)=N'], ['P(=O)(OEt)2', 'CP(=O)(OCC)OCC'],
      ['NHC(=O)Me', 'CNC(C)=O'], ['C(=CH2)Me', 'C=C(C)C'], ['CH(=O)', 'CC=O'], ['C(=S)NMe2', 'CC(=S)N(C)C'], ['MeOC(=O)', 'CC(=O)OC'],
      ['H2NC(=NH)', 'CC(=N)N'], ['MeC(=CH2)', 'C=C(C)C'], ['C(=NOH)Me', 'CC(C)=NO'], ['C(=NSO2Me)Me', 'CC(C)=NS(C)(=O)=O'], ['C(=O)NiPr2', 'CC(=O)N(C(C)C)C(C)C'], ['S(=O)OMe', 'CS(=O)OC'],
      ['S(=O)(=O)NiPr2', 'CS(=O)(=O)N(C(C)C)C(C)C'], ['S(=O)2NiPr2', 'CS(=O)(=O)N(C(C)C)C(C)C'], ['S(=O)(=NH)NiPr2', 'CS(=O)(=N)N(C(C)C)C(C)C'], ['CH2P(=O)PtBu2', 'CC[PH](=O)P(C(C)(C)C)C(C)(C)C'],
    ] as const) for (const side of [-1, 1]) {
      const { doc } = label(text, 0, side);
      // (the P of P(=O)PtBu2 gets a hydrogen that the text doesn't show, and says so)
      expect({ smiles: engine(doc), warnings: warnings(doc) }, `${text} ${side}`).toEqual({ smiles: canon(smiles), warnings: text === 'CH2P(=O)PtBu2' ? [expect.stringContaining('given hydrogens that it doesn\'t show')] : [] });
    }
  });
  it('has no warning for the ligands of a metal inside it', () => {
    expect(warnings(label('C(=NPdCl2(NCMe)2)Me', 0, -1).doc)).toEqual(warnings(label('CH2NHPdCl2(NCMe)2', 0, -1).doc));
  });
  it('is said where the atom has no room for it, or where it can\'t be read', () => {
    expect(warnings(label('C(=O)(=O)Me', 0, -1).doc).join()).toContain('C in “C(=O)(=O)Me” has 6 bonds (max 4)');
    expect(warnings(label('C(=O)2Me', 0, -1).doc).join()).toContain('C in “C(=O)2Me” has 6 bonds (max 4)');
    expect(warnings(label('C(#O)Me', 0, -1).doc).join()).toContain('has 5 bonds (max 4)');
    expect(warnings(label('Cl(=O)Me', 0, -1).doc).join()).toContain('can\'t be read');
  });
});

describe('a hydrate with a count', () => {
  it('has its waters in the formula', () => {
    expect(['CuSO4·5H2O', 'CeCl3·7H2O', 'FeCl3·6H2O', 'Na2SO4·10H2O'].map((t) => { const s = readSpecies(t); return s && speciesFormula(s); })).toEqual(['CuH10O9S', 'CeCl3H14O7', 'Cl3FeH12O6', 'H20Na2O14S']);
  });
  it('is not mistaken for a name that starts with a number', () => {
    // (2,6-lutidine is C7H9N: formula counted from its structure)
    expect(speciesFormula(readSpecies('CuCl·2,6-lutidine')!)).toBe('C7H9ClCuN');
  });
  it('is not read with a count of nothing, past the limit, or of an ion', () => {
    expect(['CuSO4·0H2O', 'CuSO4·25H2O', 'CuSO4·2Na+'].map((t) => readSpecies(t))).toEqual([null, null, null]);
  });
});

describe('a salt with its cation in brackets', () => {
  it('is its ions', () => {
    for (const [text, smiles] of [
      ['(NH4)2SO4', '[NH4+].[NH4+].[O-]S(=O)(=O)[O-]'], ['(NH4)2CO3', '[NH4+].[NH4+].[O-]C(=O)[O-]'], ['(NH4)3PO4', '[NH4+].[NH4+].[NH4+].[O-]P(=O)([O-])[O-]'], ['(NMe4)2SO4', 'C[N+](C)(C)C.C[N+](C)(C)C.[O-]S(=O)(=O)[O-]'],
    ] as const) {
      const s = readSpecies(text);
      expect(s && canon(graphSmilesOf(s.graph)), text).toBe(canon(smiles));
    }
    expect(readSpecies('(NH4)3SO4')).toBeNull();
  });
});

describe('mercury(I) sulfate', () => {
  it('keeps its bond between the two mercury atoms', () => {
    // (Hg2 2+ has an Hg–Hg bond: Housecroft and Sharpe, Inorganic Chemistry, 5th ed., 2018, chapter 22)
    // (no source needed: the SMILES is sulfate on two bonded mercury atoms)
    expect(engine(label('Hg2SO4').doc)).toBe(canon('O=S1(=O)O[Hg][Hg]O1'));
  });
});

describe('hydrogen phosphate written from its oxygens, O3PO with 2−, on its own', () => {
  it('is the ion OPO3 is', () => {
    // (no source needed: hydrogen phosphate written out by hand)
    const { doc } = label('O3PO', -2);
    expect({ smiles: engine(doc), warnings: warnings(doc) }).toEqual({ smiles: canon('OP(=O)([O-])[O-]'), warnings: [] });
  });
});

describe('a label no structure can be made of', () => {
  it('is said for ClOCl on a carbon, and for a 2− no atom of the label can hold', () => {
    for (const [text, charge] of [['ClOCl', 0], ['SCH2CH2NH2', -2], ['S2', -2]] as const) expect(warnings(label(text, charge, -1).doc).join(), text).toMatch(/has \d bonds \(max 1\)/);
    for (const [text, charge] of [['ClO3', 0], ['S2', -1], ['OPO3', -2]] as const) expect(warnings(label(text, charge, -1).doc), text).toEqual([]);
  });
});

describe('Contract Label on an amine label with a +', () => {
  it('keeps both hydrogens of NHMe with a +', () => {
    // (no source needed: dimethylammonium and methylammonium written out by hand)
    for (const [text, smiles] of [['NHMe', 'C[NH2+]C'], ['NH2', 'C[NH3+]']]) {
      const { doc, id } = label(text, 1, -1);
      const start = [...doc.atoms.keys()].find((k) => k !== id)!;
      expect(canon(graphSmilesOf(groupGraph(doc, new Set([start, id]), start)!)), text).toBe(canon(smiles));
    }
  });
});

describe('a label of thousands of brackets', () => {
  it('is refused at once, not after seconds or with an error', () => {
    const t = performance.now();
    for (const text of ['('.repeat(4000) + 'C)'.repeat(4000), 'C' + '(=C'.repeat(4000) + ')'.repeat(4000)]) expect(labelGraph(text, 1)).toBeNull();
    tokenize('('.repeat(16000) + 'C)'.repeat(16000));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

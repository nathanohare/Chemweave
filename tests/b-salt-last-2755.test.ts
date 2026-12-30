// An oxoacid's alkali salt typed with its metal last, H2PO4Na or CO3Na2 (coordinators issue 2755).
// The SMILES are the salts the formulas stand for, written by hand: no source needed, both sides go through the same engine.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { smilesMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

type Mol = { get_smiles(): string; delete(): void } | null;
let R: { get_mol(s: string): Mol };
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (s: string): string => { const m = R.get_mol(s), out = m?.get_smiles() ?? 'refused'; m?.delete(); return out; };
/** A label on its own: its SMILES and what Check Structure says of it. */
const typed = (label: string): [string, string[]] => {
  const d = new Doc();
  d.edit('x', () => { d.addAtom(0, 0, 6, { label }); });
  return [canon(smilesMolfile(d, d.atoms.keys()).molblock), atomWarnings(d, [...d.atoms.values()][0])];
};

describe('an oxoacid’s salt with its metal written last', () => {
  // (no source needed: the ions the formulas name, each side read by the same engine)
  it('is its ions, as with the metal first', () => {
    const cases: [string, string][] = [
      ['HPO4Na2', '[Na+].[Na+].OP(=O)([O-])[O-]'], ['HPO4K2', '[K+].[K+].OP(=O)([O-])[O-]'], ['HPO3Na2', '[Na+].[Na+].O=[PH]([O-])[O-]'], ['PO4Na3', '[Na+].[Na+].[Na+].O=P([O-])([O-])[O-]'],
      ['CO3Na2', '[Na+].[Na+].O=C([O-])[O-]'], ['CO3K2', '[K+].[K+].O=C([O-])[O-]'], ['SO4Na2', '[Na+].[Na+].O=S(=O)([O-])[O-]'], ['SO3Na2', '[Na+].[Na+].O=S([O-])[O-]'], ['NO3Na', '[Na+].O=[N+]([O-])[O-]'],
    ];
    for (const [label, smiles] of cases) expect([label, ...typed(label)]).toEqual([label, canon(smiles), []]);
    // (with its digits lowered, as arrow text and text boxes write it)
    for (const [label, smiles] of cases) { const low = label.replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]); expect([low, ...typed(low)]).toEqual([low, canon(smiles), []]); expect(readSpecies(low)?.graph.atoms.length, low).toBe(readSpecies(label)!.graph.atoms.length); }
  });
  // (no source needed: as above)
  it('gets no false warning of too many bonds on its phosphorus or arsenic', () => {
    for (const [label, smiles] of [['H2PO3Na', '[Na+].O=[PH](O)[O-]'], ['H2PO3K', '[K+].O=[PH](O)[O-]'], ['H2PO4Na', '[Na+].OP(=O)(O)[O-]'], ['H2AsO4Na', '[Na+].O[As](=O)(O)[O-]']]) expect([label, ...typed(label)]).toEqual([label, canon(smiles), []]);
    // (what can't be such a salt is still said)
    for (const label of ['H3PO4Na', 'CO4Na3', 'NO3Na2', 'NO3Na3', 'ClO3Na2', 'ClO3Na3', 'HSO2Na2', 'HSeO2Na3', 'NO2Na2']) expect([label, typed(label)[1].length]).toEqual([label, 1]);
  });
});

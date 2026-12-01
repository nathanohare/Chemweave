// Text read as chemistry: the claimed-issue fixes (workstream W1, #296 and #243). Each expected
// species is a textbook compound with its source beside it, never the program's own answer.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { chemText, readSpecies, speciesSmiles } from '../src/chem/species';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

function canon(smiles: string): string {
  const m = RDKit.get_mol(smiles);
  try {
    return m && m.is_valid() ? m.get_smiles() : 'INVALID';
  } finally {
    m?.delete();
  }
}

describe('text read as chemistry', () => {
  it('reads MgCl2, ZnCl2 and CaCl2 as salts', () => {
    // magnesium, zinc and calcium chlorides, M²⁺ with two Cl⁻ (CRC Handbook of Chemistry and
    // Physics, Physical Constants of Inorganic Compounds)
    for (const [text, name] of [['MgCl2', 'magnesium chloride'], ['ZnCl2', 'zinc chloride'], ['CaCl2', 'calcium chloride']]) {
      const sp = readSpecies(text)!;
      expect(sp.name).toBe(name);
      expect(sp.graph.bonds).toEqual([]);
      expect(sp.graph.atoms.map((a) => a.charge).sort()).toEqual([-1, -1, 2]);
    }
  });

  it('does not build a salt or ligand count of millions', () => {
    const t = performance.now();
    expect(() => readSpecies('Na4294967296(Cl)4294967296')).not.toThrow();
    expect(() => readSpecies('Pd(PPh3)1000000')).not.toThrow();
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it('reads tBu and t-Bu set to Chemical as the tert-butyl radical', () => {
    for (const t of ['tBu', 't-Bu']) expect(readSpecies(t, { fragments: true })).toMatchObject({ kind: 'radical', name: 'tert-butyl radical' });
  });

  it('reads a sulfate typed with a real subscript and superscript', () => {
    // sulfate, SO₄²⁻ (PubChem CID 1117)
    const sp = readSpecies(chemText([{ text: 'SO' }, { text: '4', sub: true }, { text: '2−', sup: true }]))!;
    expect(sp.charge).toBe(-2);
    expect(sp.graph.atoms.filter((a) => a.z === 8).length).toBe(4);
  });

  it('reads PhCN as benzonitrile', () => {
    // benzonitrile, PubChem CID 7505
    const sp = readSpecies('PhCN')!;
    expect(sp.name).toBe('benzonitrile');
    expect(canon(speciesSmiles(sp))).toBe(canon('N#Cc1ccccc1'));
  });
});

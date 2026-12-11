// Mediums from the outside review of #1095 (coordinators #1142). Structures are textbook ones:
// tolyl isomers, 1,5- and 1,4-cyclooctadiene, p-cymene.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { nameStandsForGroup } from '../src/chem/labels';
import { Doc } from '../src/model';
import { expandWithMolblock } from '../src/chem/expand';
import { readSpecies, speciesSmiles } from '../src/chem/species';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { addMolfile } from '../src/io/chem-formats';

describe('a contracted label stands for its name only when the group kept is the same structure', () => {
  it('Tol over m-tolyl is read by its group, not as p-tolyl', () => {
    expect(nameStandsForGroup({ label: 'Tol', group: 'c1ccc(C)cc1' })).toBe(true);
    // (the same group written another way: Kekulé)
    expect(nameStandsForGroup({ label: 'Tol', group: 'C1=CC=C(C)C=C1' })).toBe(true);
    expect(nameStandsForGroup({ label: 'Tol', group: 'c1cccc(C)c1' })).toBe(false);
    expect(nameStandsForGroup({ label: 'p-Tol', group: 'c1ccccc1C' })).toBe(false);
  });
  it('COD over 1,4-cyclooctadiene is not 1,5-cyclooctadiene', () => {
    expect(nameStandsForGroup({ label: 'COD', group: 'C1=CCCC=CCC1' })).toBe(true);
    expect(nameStandsForGroup({ label: 'COD', group: 'C1=CCC=CCCC1' })).toBe(false);
  });
});

describe('Expand Label of a contracted chelate over another group with the same donor atoms', () => {
  // a V2000 molfile (BIOVIA CTfile Formats): atoms as [symbol, x, y], bonds as [from, to, order], from 1
  const molfile = (atoms: [string, number, number][], bonds: [number, number, number][]) => [
    '', '  test', '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([s, x, y]) => `${x.toFixed(4).padStart(10)}${(-y).toFixed(4).padStart(10)}${'0.0000'.padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(o).padStart(3)}  0`),
    'M  END',
  ].join('\n');
  it('dmpe under the label dppe is bonded to the metal by both phosphorus atoms', () => {
    const doc = new Doc();
    let pd!: ReturnType<Doc['addAtom']>, lab!: ReturnType<Doc['addAtom']>;
    doc.edit('e', () => {
      pd = doc.addAtom(0, 0, 46);
      lab = doc.addAtom(40, 0, 6, { label: 'dppe', group: 'P(C)(C)CCP(C)C' });
      doc.addBond(pd.id, lab.id, 1);
    });
    expect(nameStandsForGroup(lab)).toBe(false);
    // *–P(CH3)2–CH2–CH2–P(CH3)2, the * standing for the metal
    const mb = molfile([['*', 0, 0], ['P', 1, 0], ['C', 1.5, -0.87], ['C', 1.5, 0.87], ['C', 2, 0.87], ['C', 2, 1.87], ['P', 1, 2], ['C', 0.5, 2.87], ['C', 0, 2]],
      [[1, 2, 1], [2, 3, 1], [2, 4, 1], [4, 5, 1], [5, 6, 1], [6, 7, 1], [7, 8, 1], [7, 9, 1]]);
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab.id, mb); });
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    const donors = toPd.map((b) => doc.atoms.get(b.a1 === pd.id ? b.a2 : b.a1)!.z);
    expect(donors).toEqual([15, 15]);
    expect(toPd.filter((b) => b.display === 'dative')).toHaveLength(1);
  });
});

describe('Expand Text of a metal salt with neutral ligands in brackets', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  it('draws PdCl2(MeCN)2 as one complex, each MeCN bonded to Pd by a dative bond', () => {
    const sp = readSpecies('PdCl2(MeCN)2')!;
    expect(sp).not.toBeNull();
    const smi = speciesSmiles(sp);
    expect(smi).not.toContain('.');
    const doc = new Doc();
    doc.edit('e', () => { addMolfile(doc, smilesMolblock(RDKit, smi)!, 0, 0); });
    const pd = [...doc.atoms.values()].find((a) => a.z === 46)!;
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    // two Pd–Cl bonds and two N→Pd dative bonds (the N's lone pair), bis(acetonitrile)palladium(II) chloride
    expect(toPd.filter((b) => b.display === 'dative').map((b) => doc.atoms.get(b.a1)!.z)).toEqual([7, 7]);
    expect(toPd.filter((b) => b.display !== 'dative')).toHaveLength(2);
  });
});

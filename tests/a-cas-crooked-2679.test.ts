// A SMILES doesn't tell cis from trans on a metal, so a CAS RN found by it is marked to be checked, also for a drawing too crooked to show which it is.
// CAS RNs: cisplatin 15663-27-1 (PubChem CID 5702198).

import { afterEach, describe, expect, it } from 'vitest';
import { casForStructure, CasMemory, type CasDeps } from '../src/chem/cas';
import { unshownIsomer } from '../src/chem/left-out-stereo';
import { addNicknames, isReservedNickname, labelGraph, removeNickname } from '../src/chem/labels';
import { drawnOutMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

/** A metal with atoms round it at the angles given, by their elements; `link`: bonds of the ring atoms between two of them. */
function complex(z: number, around: [number, number][], link: [number, number][] = []): string {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const m = doc.addAtom(0, 0, z), ids = around.map(([deg, x]) => doc.addAtom(20 * Math.cos(deg * Math.PI / 180), 20 * Math.sin(deg * Math.PI / 180), x).id);
    for (const id of ids) doc.addBond(m.id, id);
    // (two carbons between them, as in ethylenediamine)
    for (const [a, b] of link) { const c = doc.addAtom(40, 40 + 9 * a, 6).id, d = doc.addAtom(48, 40 + 9 * b, 6).id; doc.addBond(ids[a], c); doc.addBond(c, d); doc.addBond(d, ids[b]); }
  });
  return drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock;
}
const crooked = complex(78, [[0, 17], [150, 17], [78, 7], [250, 7]]);
const smiles = 'N.N.Cl[Pt]Cl';

describe('a complex drawn too crooked to tell its isomer', () => {
  it('has its kept CAS RN marked', async () => {
    const memory = new CasMemory();
    memory.remember([{ cas: '15663-27-1', smiles, key: smiles, whole: true, source: 'PubChem', found: '2026-01-01T00:00:00Z' }]);
    const deps: CasDeps = { library: async () => [], memory, online: false, canonical: async (s) => s };
    expect(await casForStructure(smiles, deps, false, crooked)).toMatchObject({ kind: 'found', cas: ['15663-27-1'], note: expect.stringContaining('tell isomers') });
  });
  it('has the number of a library compound with no drawing marked', async () => {
    const deps: CasDeps = { library: async () => [{ cas: '15663-27-1', synonyms: [], smiles, name: 'cisplatin', label: '' }], memory: new CasMemory(), online: false, canonical: async (s) => s };
    expect(await casForStructure(smiles, deps, false, crooked)).toMatchObject({ kind: 'found', note: expect.stringContaining('tell isomers') });
  });
  it('is told from one with no isomers, and one drawn square', () => {
    expect(unshownIsomer(crooked)).toBe(true);
    expect(unshownIsomer(complex(78, [[0, 17], [90, 17], [180, 7], [270, 7]]))).toBe(false);
    expect(unshownIsomer(complex(78, [[0, 17], [150, 17], [78, 17], [250, 7]]))).toBe(false);
    // (two chelates with an N and an O each, as glycinate, are cis or trans)
    expect(unshownIsomer(complex(78, [[0, 7], [60, 8], [150, 7], [230, 8]], [[0, 1], [2, 3]]))).toBe(true);
    // (zinc is tetrahedral, and a chelate's two nitrogens can only be cis)
    expect(unshownIsomer(complex(30, [[0, 17], [150, 17], [78, 7], [250, 7]]))).toBe(false);
    expect(unshownIsomer(complex(78, [[0, 17], [60, 17], [130, 7], [200, 7]], [[2, 3]]))).toBe(false);
    // (nor have a square's four donors of one ligand, a salen's, or a hexagon with one chelate and four alike, [Co(en)(NH3)4]³⁺, another isomer)
    expect(unshownIsomer(complex(78, [[0, 8], [60, 7], [150, 7], [230, 8]], [[0, 1], [1, 2], [2, 3]]))).toBe(false);
    const six = [[0, 7], [60, 7], [120, 17], [180, 17], [240, 17], [300, 17]] as [number, number][];
    expect(unshownIsomer(complex(27, six, [[0, 1]]))).toBe(false);
    expect(unshownIsomer(complex(27, six))).toBe(true);
  });
});

describe('a nickname that is an element\'s symbol', () => {
  afterEach(() => { for (const n of ['N', 'O', 'Pd', 'Fm']) removeNickname(n); });
  it('is not taken, so formulas keep their elements', () => {
    expect(addNicknames({ N: 'C1CCCCC1', O: 'CC', Pd: 'CCC', D: 'C', Cs: 'CC', Fm: 'CC1c2ccccc2-c2ccccc12' })).toEqual(['Fm']);
    expect(['N', 'O', 'Pd', 'D', 'NC'].every(isReservedNickname)).toBe(true);
    expect(labelGraph('NH2', 1)!.atoms.map((a) => a.z)).toEqual([7]);
  });
});

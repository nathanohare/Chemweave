// Compare Drawings, and describe_objects, which lists the same objects (drawnObjects): a drawing
// with counterions grouped with a charged structure (Format ▸ Group) gives each structure its own
// formula and SMILES. The salt is listed once, on the structure that starts it; a structure after
// it never gets the next one's. (The command line's structure list, `info`, lists a grouped salt as
// one structure, and is not what this tests.)
//
// Sources: sodium chloride, NaCl, Hill formula ClNa (PubChem CID 5234); ethanol, SMILES CCO,
// formula C2H6O (PubChem CID 702).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { drawnObjects } from '../src/cli/compare';

/** Na+ and Cl− grouped (a salt), then ethanol drawn beside them, not grouped. */
function saltAndEthanol(): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    doc.addAtom(0, 0, 11, { charge: 1, grp: 1 } as never);
    doc.addAtom(60, 0, 17, { charge: -1, grp: 1 } as never);
    const c1 = doc.addAtom(200, 0, 6).id, c2 = doc.addAtom(230, 17, 6).id, o = doc.addAtom(260, 0, 8).id;
    doc.addBond(c1, c2, 1);
    doc.addBond(c2, o, 1);
  });
  return doc;
}

describe('grouped counterions keep each structure\'s formula and SMILES its own', () => {
  it('ethanol beside a grouped Na+ Cl− salt is ethanol, and the Cl− is not', async () => {
    const objs = (await drawnObjects(saltAndEthanol())).filter((o) => o.kind === 'structure');
    expect(objs).toHaveLength(3);
    const [na, cl, eth] = objs.map((o) => o.details as { atoms: number; formula?: string; smiles?: string });
    expect(eth.atoms).toBe(3);
    expect(eth.formula).toBe('C2H6O');
    expect(eth.smiles).toBe('CCO');
    // the Cl− is part of the salt listed with the Na+, never given ethanol's facts
    expect(cl.formula).toBeUndefined();
    expect(cl.smiles).toBeUndefined();
    expect(na.formula).toMatch(/Cl/);
    expect(na.formula).toMatch(/Na/);
  });
});

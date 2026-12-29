// A SMILES doesn't tell cisplatin from transplatin, so the Compound Library's CAS RN is matched by the drawing too.
// CAS RNs: cisplatin 15663-27-1 and transplatin 14913-33-8 (PubChem CID 5702198 and 5284627).

import { describe, expect, it } from 'vitest';
import { casForStructure, casKey, CasMemory, type CasDeps } from '../src/chem/cas';
import { leftOutStereo } from '../src/chem/left-out-stereo';
import { drawnOutMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

/** Square planar platinum with two chlorides and two ammines, cis or trans. */
function platin(cis: boolean, dative = false): string {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const pt = doc.addAtom(0, 0, 78);
    const at = [[-14, -14], [14, -14], [14, 14], [-14, 14]];
    const kinds = cis ? ['Cl', 'Cl', 'N', 'N'] : ['Cl', 'N', 'Cl', 'N'];
    at.forEach(([x, y], i) => {
      const other = doc.addAtom(x, y, kinds[i] === 'Cl' ? 17 : 7).id;
      // (an ammine gives its lone pair to the platinum)
      if (kinds[i] === 'N' && dative) doc.addBond(other, pt.id, 1, 'dative');
      else doc.addBond(pt.id, other);
    });
  });
  return drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock;
}

const smiles = 'N.N.Cl[Pt]Cl';
const deps = (molfile: string): CasDeps => ({ library: async () => [{ cas: '15663-27-1', synonyms: [], smiles, name: 'cisplatin', label: '', molfile }], memory: new CasMemory(), online: false, canonical: async (s) => s });

describe('CAS RN of a metal isomer', () => {
  it('is not taken from the other isomer in the Compound Library', async () => {
    for (const dative of [false, true]) {
    const cis = platin(true, dative), trans = platin(false, dative);
    expect(leftOutStereo(cis)).not.toBe(leftOutStereo(trans));
    expect((await casForStructure(smiles, deps(cis), false, cis)).kind).toBe('found');
    expect((await casForStructure(smiles, deps(cis), false, trans)).kind).not.toBe('found');
    expect(casKey(smiles, cis)).not.toBe(casKey(smiles, trans));
    }
  });
});

describe('CAS RN of a metal complex drawn too crooked to tell the isomer', () => {
  it('is marked to be checked', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const pt = doc.addAtom(0, 0, 78);
      // (the two chlorides 155 degrees apart)
      for (const [deg, z] of [[0, 17], [155, 17], [78, 7], [258, 7]]) doc.addBond(pt.id, doc.addAtom(20 * Math.cos(deg * Math.PI / 180), 20 * Math.sin(deg * Math.PI / 180), z).id);
    });
    const odd = drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock;
    const got = await casForStructure(smiles, deps(platin(true)), false, odd);
    expect(got).toMatchObject({ kind: 'found', note: expect.stringContaining('tell isomers') });
  });
});

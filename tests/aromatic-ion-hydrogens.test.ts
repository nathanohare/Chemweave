// A ring C⁻ or C⁺ drawn between two aromatic bonds keeps its H when its ring system has an odd
// number of carbons: cyclopentadienide is C₅H₅⁻ (PubChem CID 3490527) and tropylium
// (cyclohepta-2,4,6-trien-1-ylium) C₇H₇⁺, one H on every carbon; a phenyl anion C₆H₅⁻ has none on
// its charged carbon.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { implicitHydrogens } from '../src/chem/elements';

/** An n-membered ring of carbons with 1½ bonds, the first carbon charged; that carbon's H count. */
function ringIon(n: number, charge: number): number {
  const doc = new Doc();
  const first = doc.edit('build', () => {
    const ids = Array.from({ length: n }, (_, k) => doc.addAtom(100 + 20 * Math.cos((2 * Math.PI * k) / n), 100 + 20 * Math.sin((2 * Math.PI * k) / n), 6, k ? {} : { charge }).id);
    ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % n], 1.5));
    return ids[0];
  });
  return implicitHydrogens(6, doc.valenceSum(first), charge);
}

describe('hydrogens of a charged carbon in an aromatic ring (coordinators #589)', () => {
  it('cyclopentadienide and tropylium keep one H on the charged carbon', () => {
    expect(ringIon(5, -1)).toBe(1);
    expect(ringIon(7, 1)).toBe(1);
  });

  it('a phenyl anion has none', () => {
    expect(ringIon(6, -1)).toBe(0);
  });
});

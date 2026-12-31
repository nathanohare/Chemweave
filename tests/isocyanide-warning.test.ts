// A metal isocyanide drawn M–C≡N–R, without its formal charges, is the usual way to draw it (as M–C≡O is for a
// carbonyl), so its nitrogen's four bonds are not flagged. Any other nitrogen with four bonds and no charge is.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { StructureChecks } from '../src/chem/warnings';

/** The warnings of X–C≡N–C, with X the element of atomic number z. */
function warned(z: number): string[] {
  const d = new Doc();
  d.edit('Draw', () => {
    const at = [z, 6, 7, 6].map((n, i) => d.addAtom(100 + 14.4 * i, 100, n).id);
    [1, 3, 1].forEach((order, i) => d.addBond(at[i], at[i + 1], order));
  });
  const checks = new StructureChecks(d);
  checks.update();
  return [...checks.atoms.values()].flat();
}

describe('the nitrogen of an isocyanide', () => {
  it('is not flagged on a metal, and is on carbon', () => {
    for (const metal of [26, 28, 46, 79]) expect(warned(metal), String(metal)).toEqual([]);
    expect(warned(6)).toEqual([expect.stringMatching(/4 bonds/)]);
  });
});

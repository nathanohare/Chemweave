// Claimed Hammett fixes (workstream W3): a core whose marked positions are on a saturated ring is
// refused (Hammett σ constants are for substituents on a benzene ring: Hansch, Leo and Taft,
// Chem. Rev. 1991, 91, 165), and a core that fits a structure two ways reading different groups
// (3-chloro-5-methylaniline against a meta core: Cl or CH3) says so rather than picking one.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { hammettSites } from '../src/chem/hammett-match';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('Hammett cores', () => {
  it('refuses marked positions on a cyclohexane ring', () => {
    expect(hammettSites(RDKit, 'NC1CCC(Cl)CC1', '[NH2:1]C1CCC(*)CC1')).toEqual({ error: expect.stringMatching(/aromatic/) });
  });
  it('says when a meta core fits two ways with different groups', () => {
    expect(hammettSites(RDKit, 'Nc1cc(Cl)cc(C)c1', '[NH2:1]c1cccc(*)c1')).toEqual({ error: expect.stringMatching(/more than one way/) });
  });
  it('a ring with the same group both ways is not ambiguous, nor are two marks read in either order', () => {
    expect(hammettSites(RDKit, 'Nc1cc(Cl)cc(Cl)c1', '[NH2:1]c1cccc(*)c1')).toHaveProperty('sites');
    expect(hammettSites(RDKit, 'Nc1cc(Cl)cc(C)c1', '[NH2:1]c1cc(*)cc(*)c1')).toHaveProperty('sites');
  });
});

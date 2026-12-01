// The pKa estimator's group classes against their nearest look-alikes: groups that share a bond
// pattern with an amine, amidine, guanidine or imine but are hardly basic must not be given a
// strong-base site.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { estimatePka, type PkaSite } from '../src/chem/pka';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const sites = (smiles: string): PkaSite[] => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()); } finally { m.delete(); } };
const strongestBase = (smiles: string) => Math.max(-Infinity, ...sites(smiles).filter((s) => s.kind === 'base').map((s) => s.pka));

describe('look-alikes of strong nitrogen bases', () => {
  // Each is far less basic than an amine (pKaH 9-11) or amidine (about 12): amides about -0.5,
  // nitriles about -10, carbodiimides, isocyanates, cyanamides and azo compounds hardly basic
  // (Perrin, Dissociation Constants of Organic Bases in Aqueous Solution, Butterworths 1965 and
  // supplement 1972); cyanoguanidine pKb 14.4, so pKaH about -0.4 (Güthner and Mertschenk,
  // "Cyanamides", Ullmann's Encyclopedia of Industrial Chemistry, Wiley-VCH); nitroguanidines are
  // protonated only in strong acid (Bonner and Lockhart, J. Chem. Soc. 1958, 3858).
  // Several drawings of the same compound are listed, since the rules see each tautomer apart.
  const WEAK: [string, string][] = [
    ['CC(=O)N', 'acetamide'], ['CC(=O)N(C)C', 'N,N-dimethylacetamide'], ['NC(N)=O', 'urea'],
    ['CC#N', 'acetonitrile'], ['CN=C=O', 'methyl isocyanate'], ['CN=C=S', 'methyl isothiocyanate'],
    ['CN=C=NC', 'a carbodiimide'], ['C=C=NC', 'a ketenimine'], ['NC#N', 'cyanamide'],
    ['CN(C)C#N', 'dimethylcyanamide'], ['CN=NC', 'azomethane'], ['N#CNC(N)=N', 'cyanoguanidine'],
    ['N#CN=C(N)N', 'cyanoguanidine (other tautomer)'], ['NC(N)=N[N+](=O)[O-]', 'nitroguanidine'],
    ['N=C(N)N[N+](=O)[O-]', 'nitroguanidine (other tautomer)'], ['CC(=N)N(C)[N+](=O)[O-]', 'an N-nitroamidine'],
    ['CC(=N)N[N+](=O)[O-]', 'an N-nitroamidine (NH)'], ['CN(C)N=O', 'N-nitrosodimethylamine'],
    ['CC(=N)NC#N', 'an N-cyanoamidine'], ['CC(C)=NC#N', 'an N-cyanoimine'], ['CS(N)(=O)=O', 'a sulfonamide'],
  ];
  for (const [smi, name] of WEAK) {
    it(`${name} has no strong-base site`, () => expect(strongestBase(smi)).toBeLessThan(3));
  }

  it('the real bases are still found', () => {
    // acetamidine 12.4 and guanidine 13.6 (Perrin, Dempsey and Serjeant's tables, as in
    // tests/pka.test.ts); an acylguanidine is still a guanidine, only a weaker one
    expect(Math.abs(strongestBase('CC(=N)N') - 12.4)).toBeLessThan(1);
    expect(Math.abs(strongestBase('NC(N)=N') - 13.6)).toBeLessThan(1);
    expect(sites('CC(=O)NC(N)=N').find((s) => s.group === 'guanidine N')).toBeTruthy();
    expect(strongestBase('CC(=O)NC(N)=N')).toBeLessThan(strongestBase('NC(N)=N'));
    // hydrazine 8.1 (Perrin 1965), still found
    expect(sites('NN').find((s) => s.group === 'hydrazine N')).toBeTruthy();
  });
});

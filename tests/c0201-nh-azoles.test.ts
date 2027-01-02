// The ¹³C signal count of an SI project for azoles whose NH hydrogen moves between two ring nitrogens (a hunt of our own).
// Signals at room temperature, by the two tautomers' averaging (J. Elguero, C. Marzin, A. R. Katritzky, P. Linda, The Tautomerism of
// Heterocycles, 1976): imidazole 2, benzimidazole 4, benzotriazole 3, 3,5-dimethylpyrazole 3, 1H-1,2,4-triazole 1.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { allWarnings } from '../src/si/checks';
import { molFacts } from '../src/si/chem';
import { SiProject } from '../src/si/project';
import { MemoryFolder } from '../src/si/folder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
function folder(dir: string): MemoryFolder {
  const root = join(__dirname, 'fixtures', dir);
  const f = new MemoryFolder(dir);
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}
const facts = (smiles: string) => { const m = RDKit.get_mol(smiles), f = molFacts(RDKit, m.get_molblock())!; m.delete(); return f; };

describe('the ¹³C signals of an NH azole', () => {
  it('are fewer than its carbons as drawn, its hydrogen being on either nitrogen, and bring no warning', async () => {
    const p = await SiProject.open(folder('si-example'));
    const c = p.compounds.find((x) => x.id === 'c-26c39a99')!; // (its ¹³C list has 6 signals)
    const warned = (f: ReturnType<typeof facts>) => allWarnings(p, c, p.idReport(), f).filter((x) => x.check === 'c13').map((x) => x.message);
    // 5-methylbenzotriazole has 7 carbons, and its two halves differ: no fewer
    expect(warned(facts('Cc1ccc2[nH]nnc2c1'))[0]).toContain('the structure has 7 symmetry-distinct carbons. (');
    // 2-tert-butylbenzimidazole: 9 carbons apart as drawn and 6 by averaging, as listed
    expect(warned(facts('CC(C)(C)c1nc2ccccc2[nH]1'))).toEqual([]);
    expect(warned(facts('c1ccc(cc1)-c1nc2ccccc2[nH]1'))[0]).toContain('has 11 symmetry-distinct carbons, or 8 if a hydrogen or charge drawn on one of two alike nitrogens is on both.');
  });
  it('are counted for each kind of ring, and not where the hydrogen has one place', () => {
    const range = (s: string) => { const f = facts(s); return [f.uniqueCarbonsAveraged, f.uniqueCarbons]; };
    for (const [s, both] of [['c1c[nH]cn1', [2, 3]], ['c1ccc2[nH]cnc2c1', [4, 7]], ['c1ccc2[nH]nnc2c1', [3, 6]], ['Cc1cc(C)[nH]n1', [3, 5]], ['c1nc[nH]n1', [1, 2]], ['c1c[nH]nn1', [1, 2]], ['c1ccc(cc1)-c1nc2ccccc2[nH]1', [8, 11]], ['c1cn[nH]c1', [2, 3]]] as const) expect(range(s), s).toEqual(both);
    // (an amidinium's charge is on both nitrogens by resonance, so these by symmetry: 1,3-dimethylimidazolium; 1,3-dimesityl-imidazolium and -imidazolinium
    // chloride, each NCH, one ring CH or CH₂, and the mesityl group's four ring carbons and two CH₃; imidazolium)
    for (const [s, both] of [['C[n+]1ccn(C)c1', [3, 5]], ['Cc1cc(C)c(c(C)c1)-n1cc[n+](c1)-c1c(C)cc(C)cc1C.[Cl-]', [8, 15]], ['Cc1cc(C)c(c(C)c1)N1CC[N+](=C1)c1c(C)cc(C)cc1C.[Cl-]', [8, 15]], ['c1c[nH]c[nH+]1', [2, 3]]] as const) expect(range(s), s).toEqual(both);
    for (const s of ['C[n+]1ccn(CC)c1', 'Nc1cccc[nH+]1']) expect(facts(s).uniqueCarbonsAveraged, s).toBeUndefined();
    // (1-methylbenzimidazole, indole, indazole, 4-methylimidazole, carbazole)
    for (const s of ['Cn1cnc2ccccc12', 'c1ccc2[nH]ccc2c1', 'c1ccc2[nH]ncc2c1', 'Cc1c[nH]cn1', 'c1ccc2c(c1)[nH]c1ccccc12']) expect(facts(s).uniqueCarbonsAveraged, s).toBeUndefined();
  });
});

// @vitest-environment jsdom
// Diagrams, cycles, conformer shares, reaction pairing and window layout: one test per fix.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
import { bondRotamers } from '../src/chem/torsion-scan';
import { withBondRotamers } from '../src/chem/bond-rotamers';
import { equivalentForm, fittedRmsd, mergeConformers } from '../src/chem/conformer-rank';
import { newmanConformers, torsion } from '../src/chem/newman';
import { refineWithXtb, type XtbRunner } from '../src/chem/xtb';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

describe('conformer shares in the Newman Projection window', () => {
  // the gas constant, 8.314462618 J/(mol K) (CODATA 2018), over 4184 J/kcal, at 298.15 K
  const RT = (8.314462618 / 4184) * 298.15;
  /** The rows the window lists for a SMILES, looking down the bond between model atoms `f` and `b`. */
  async function rows(smiles: string, f: number, b: number) {
    const mol = RDKit.get_mol(smiles), block = mol.get_molblock();
    mol.delete();
    // (as the window searches: src/main.ts newmanWork)
    const model = await withBondRotamers(searchModel(block, { starts: 120, window: 6, rmsd: 0.3 })!, block, f, b, async (mb, starts, t) => bondRotamers(mb, starts, t));
    return { model, list: newmanConformers(model, model.conformers, f, b) };
  }
  /** Boltzmann shares worked out here from the energies shown, one form a row. */
  const boltzmann = (es: number[]) => { const w = es.map((e) => Math.exp(-e / RT)), sum = w.reduce((a, x) => a + x, 0); return w.map((x) => x / sum); };

  it.each([['butane', 'CCCC'], ['1,2-dichloroethane', 'ClCCCl']])('gives the two mirror-image gauche forms of %s the same share', async (_name, smiles) => {
    const { model, list } = await rows(smiles, 1, 2);
    expect(list).toHaveLength(3);
    const want = boltzmann(list.map((r) => r.energy!));
    list.forEach((r, i) => expect(r.population!).toBeCloseTo(want[i], 2));
    expect(list[1].view.dihedral * list[2].view.dihedral).toBeLessThan(0);
    // anti once, gauche in two forms (Eliel and Wilen, Stereochemistry of Organic Compounds, section 10-1)
    expect(model.conformers.map((c) => c.degeneracy ?? 1)).toEqual([1, 2]);
  }, 60000);

  it('lists propane once', async () => {
    const { model, list } = await rows('CCC', 0, 1);
    expect(model.conformers).toHaveLength(1);
    expect(model.conformers[0].degeneracy ?? 1).toBe(1);
    expect(list.map((r) => r.population)).toEqual([1]);
  }, 60000);

  it('keeps the three rotamers of (R)-butan-2-ol apart, which are no mirror images of each other', async () => {
    const { model, list } = await rows('CC[C@@H](C)O', 1, 2);
    expect(list).toHaveLength(3);
    expect(model.conformers.every((c) => !c.forms)).toBe(true);
    for (let i = 0; i < model.conformers.length; i++) for (let j = 0; j < i; j++) expect(equivalentForm(model, model.conformers[i].xyz, model.conformers[j].xyz)).toBeNull();
  }, 60000);

  it('splits the share of pentane\'s anti-gauche conformer between the pictures its four forms give', async () => {
    const { model, list } = await rows('CCCCC', 1, 2);
    // Down C2-C3: anti from aa and from ag's two forms with the far bond gauche, and so on. One aa, four ag and
    // two gg forms, and the g+g- forms far above (Eliel and Wilen, section 10-1).
    const e0 = model.conformers[0].energy!, dih = (x: number[]) => [torsion(x, 0, 1, 2, 3), torsion(x, 1, 2, 3, 4)].map((t) => Math.abs(((t + 540) % 360) - 180) > 120);
    const weight = (n: number) => model.conformers.filter((c) => dih(c.xyz).filter((a) => !a).length === n).map((c) => Math.exp(-(c.energy! - e0) / RT));
    const [aa] = weight(0), [ag] = weight(1), [gg, gx] = weight(2);
    const total = aa + 4 * ag + 2 * gg + (gx ? 4 * gx : 0);
    expect(model.conformers.slice(0, 3).map((c) => c.degeneracy ?? 1)).toEqual([1, 4, 2]);
    expect(list[0].population!).toBeCloseTo((aa + 2 * ag) / total, 2);
    expect(list[1].population!).toBeCloseTo(list[2].population!, 6);
  }, 60000);

  it('gives both gauche forms of propylbenzene the same share, whichever way round the search met its ring', async () => {
    const { list } = await rows('CCCc1ccccc1', 1, 2);
    expect(list).toHaveLength(3);
    expect(list[1].view.dihedral * list[2].view.dihedral).toBeLessThan(0);
    expect(list[1].population!).toBeCloseTo(list[2].population!, 6);
  }, 60000);

  it.each(['CC(C)CC', 'CCC(C)(C)C', 'CC(=O)OCc1ccccc1', 'C[C@H](O)[C@@H](C)O', 'CC=CCC', 'CC1CCCCC1', 'CCS(C)(=O)=O'])('works out every form of %s that a search comes across', (smiles) => {
    const mol = RDKit.get_mol(smiles), block = mol.get_molblock();
    mol.delete();
    // every conformer a long search gives, one by one, each looked for among the forms of the first that matches it
    const model = searchModel(block, { starts: 150, window: 6, rmsd: 0.3 })!;
    const heavy = model.atoms.map((a, i) => (a.z === 1 ? -1 : i)).filter((i) => i >= 0);
    // no two of a conformer's forms are one
    for (const { forms = [] } of model.conformers) forms.forEach((f, i) => { for (const g of forms.slice(0, i)) expect(fittedRmsd(f, g, heavy)).toBeGreaterThan(0.3); });
    let met = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const one of buildModel(block, 12, seed)!.conformers) {
        const k = model.conformers.findIndex((c) => Math.abs(c.energy! - one.energy!) < 0.02 && equivalentForm(model, c.xyz, one.xyz));
        if (k < 0) continue;
        const forms = model.conformers[k].forms ?? [model.conformers[k].xyz];
        const at = forms.findIndex((f) => fittedRmsd(f, one.xyz, heavy) < 0.3);
        expect(at, `form of conformer ${k + 1}`).toBeGreaterThanOrEqual(0);
        met++;
      }
    }
    expect(met).toBeGreaterThan(5);
  }, 120000);

  it('keeps both gauche rows and their shares after xTB optimizes the shapes', async () => {
    const { model } = await rows('CCCC', 1, 2);
    let n = 0;
    // a stand-in for xtb that leaves the shapes and puts gauche 0.001 hartree above anti
    const run: XtbRunner = async (job) => ({ xyz: job.xyz, energy: -10 + 0.001 * n++ });
    const r = await refineWithXtb(model as Model3d, { exe: 'xtb', solvent: '', opt: true, count: 8 }, run);
    const list = newmanConformers(r, r.conformers, 1, 2);
    // 0.001 hartree is 0.6275 kcal/mol (CODATA 2018)
    const want = boltzmann([0, 0.6275, 0.6275]);
    expect(list).toHaveLength(3);
    list.forEach((x, i) => expect(x.population!).toBeCloseTo(want[i], 3));
    expect(list[1].view.dihedral).toBeCloseTo(-list[2].view.dihedral, 0);
  }, 60000);

  it('tells a vinyl from an ethyl when matching atoms, so a chiral shape is no mirror image of another', () => {
    // a carbon with H, CH3 and two three-carbon arms at the same places, one arm a propyl and one an allyl:
    // swapping the arms lays the shape on its mirror image only if the double bond is not looked at (made-up geometry)
    const p = [0, 0, 0, 0, 0, 1.5, 1.4, 0, -0.5, 2.0, 1.4, -0.5, 3.4, 1.4, -1.0, -0.7, 1.2, -0.5, -2.0, 1.2, -0.5, -2.6, 2.6, -1.0];
    const atoms = [0, 1, 2, 3, 4, 5, 6, 7].map(() => ({ z: 6 }));
    const bonds = [[0, 1, 1], [0, 2, 1], [2, 3, 1], [3, 4, 1], [0, 5, 1], [5, 6, 1], [6, 7, 2]].map(([a, b, order]) => ({ a, b, order }));
    const swap = [0, 1, 5, 6, 7, 2, 3, 4], q = swap.flatMap((j) => p.slice(3 * j, 3 * j + 3));
    expect(equivalentForm({ atoms, bonds: bonds.map((b) => ({ ...b, order: 1 })) }, p, q)).not.toBeNull();
    expect(equivalentForm({ atoms, bonds }, p, q)).toBeNull();
  });

  it('adds a form the search missed to its conformer, once', () => {
    // four carbons, the last above or below the plane of the others: mirror images (made-up geometry)
    const at = (z: number) => [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0, 2.5, 0.9 + 1, z];
    const atoms = [0, 1, 2, 3].map(() => ({ z: 6 }));
    const out = mergeConformers(atoms, [{ xyz: at(1.3), energy: 0 }], [{ xyz: at(-1.3), energy: 0 }, { xyz: at(-1.3), energy: 0 }]);
    expect(out).toHaveLength(1);
    expect(out[0].degeneracy).toBe(2);
  });
});

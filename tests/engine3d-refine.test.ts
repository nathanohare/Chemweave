import { readFileSync } from 'node:fs';
import { Molecule, Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildModel, type Model3d } from '../src/chem/model3d-build';
import { Engine3dNet, SUPPORTED_ENGINE3D_ELEMENTS } from '../src/chem/engine3d/engine3d-net';
import { brokenBy, ENGINE_NAME, engineCaution, engineProblem, engineRefiner, refineWithEngine } from '../src/chem/engine3d/engine-refine';
import type { EngineRunner } from '../src/chem/engine3d/engine-client';
import { KeptShapes, refinedBy, type ShapeSource } from '../src/chem/shape-source';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const buf = readFileSync('public/engine3d/engine3d-v1.2.dat');
const net = new Engine3dNet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
/** The engine run here, as the worker runs it. */
const run: EngineRunner = async ({ z, charge, shapes }) => {
  const rs = shapes.map((x) => net.evaluate(z, x, charge));
  return { energies: rs.map((r) => r.interactionEnergyKcal), gradients: rs.map((r) => Array.from(r.forcesKcalPerA, (f) => -f)) };
};

beforeAll(() => { Resources.registerFromNodejs(); });

/** A flat V2000 molfile: element symbols on a zigzag, bonds [from, to, type] counted from 1, charges [atom, charge], and property lines. */
function flat(atoms: string[], bonds: number[][], chg: [number, number][] = [], props: string[] = []): string {
  const i3 = (v: number) => String(v).padStart(3);
  const c = chg.length ? [`M  CHG${i3(chg.length)}${chg.map(([a, q]) => ` ${i3(a)} ${i3(q)}`).join('')}`] : [];
  return ['', '  test', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map((s, i) => `${(i * 1.3).toFixed(4).padStart(10)}${((i % 2) * 0.75).toFixed(4).padStart(10)}    0.0000 ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map((b) => b.map(i3).join('') + '  0'), ...c, ...props, 'M  END', ''].join('\n');
}
const model = (mb: string): Model3d => buildModel(mb, 4, 1)!;

describe('what the 3-D engine takes', () => {
  it('takes silicon, which it was trained on', () => {
    expect(SUPPORTED_ENGINE3D_ELEMENTS.has(14)).toBe(true);
    // tetramethylsilane
    expect(engineProblem(model(flat(['Si', 'C', 'C', 'C', 'C'], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]])))).toBeNull();
  });
  it('refuses a total charge beyond ±1, rather than reading it as ±1', () => {
    // ethane-1,2-diammonium
    const m = model(flat(['N', 'C', 'C', 'N'], [[1, 2, 1], [2, 3, 1], [3, 4, 1]], [[1, 1], [4, 1]]));
    expect(engineProblem(m)).toMatch(/charge of −1, 0 or \+1/);
    expect(() => net.evaluate(m.atoms.map((a) => a.z), m.conformers[0].xyz, 2)).toThrow(/-1, 0 or \+1/);
  });
  it('refuses a salt, a metal and a triplet, and takes a radical with a note', () => {
    // methylammonium chloride; tetramethyltin; methylene as a triplet; the ethyl radical
    expect(engineProblem(model(flat(['C', 'N', 'Cl'], [[1, 2, 1]], [[2, 1], [3, -1]])))).toMatch(/salt/);
    expect(engineProblem(model(flat(['Sn', 'C', 'C', 'C', 'C'], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]])))).toMatch(/H, B, C/);
    expect(engineProblem(model(flat(['C'], [], [], ['M  RAD  1   1   3'])))).toMatch(/triplets/);
    const ethyl = model(flat(['C', 'C'], [[1, 2, 1]], [], ['M  RAD  1   1   2']));
    expect(engineProblem(ethyl)).toBeNull();
    expect(engineCaution(ethyl)).toMatch(/radicals/);
  });
  it('keeps the force field\'s shape for a nitroxide or a σ radical, and says why', () => {
    // dimethyl nitroxide, (CH3)2N–O•; the vinyl radical, CH2=CH•; the acetyl radical, CH3–C•=O; the allyl radical (a π radical, refined)
    expect(engineProblem(model(flat(['C', 'N', 'C', 'O'], [[1, 2, 1], [2, 3, 1], [2, 4, 1]], [], ['M  RAD  1   4   2'])))).toMatch(/nitroxide/);
    expect(engineProblem(model(flat(['C', 'C'], [[1, 2, 2]], [], ['M  RAD  1   2   2'])))).toMatch(/σ radicals/);
    expect(engineProblem(model(flat(['C', 'C', 'O'], [[1, 2, 1], [2, 3, 2]], [], ['M  RAD  1   2   2'])))).toMatch(/σ radicals/);
    expect(engineProblem(model(flat(['C', 'C', 'C'], [[1, 2, 2], [2, 3, 1]], [], ['M  RAD  1   3   2'])))).toBeNull();
  });
  it('refuses an aryl radical, whose ring is aromatic, and a carbene', () => {
    // the phenyl radical, C6H5•, and the 3-pyridyl radical: σ radicals on a ring carbon; dichlorocarbene as a singlet
    expect(engineProblem(model(flat(['C', 'C', 'C', 'C', 'C', 'C'], [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1]], [], ['M  RAD  1   1   2'])))).toMatch(/σ radicals/);
    expect(engineProblem(model(flat(['N', 'C', 'C', 'C', 'C', 'C'], [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1]], [], ['M  RAD  1   3   2'])))).toMatch(/σ radicals/);
    expect(engineProblem(model(flat(['C', 'Cl', 'Cl'], [[1, 2, 1], [1, 3, 1]], [], ['M  RAD  1   1   1'])))).toMatch(/carbenes/);
    // the benzyl radical (a π radical on the CH2) is refined
    expect(engineProblem(model(flat(['C', 'C', 'C', 'C', 'C', 'C', 'C'], [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1], [1, 7, 1]], [], ['M  RAD  1   7   2'])))).toBeNull();
  });
  it('notes charged groups for an ion or a zwitterion, not for a nitro group', () => {
    // nitromethane, CH3–N⁺(=O)–O⁻; glycine as its zwitterion, ⁺H3N–CH2–CO2⁻
    expect(engineCaution(model(flat(['C', 'N', 'O', 'O'], [[1, 2, 1], [2, 3, 2], [2, 4, 1]], [[2, 1], [4, -1]])))).not.toMatch(/Charged/);
    expect(engineCaution(model(flat(['N', 'C', 'C', 'O', 'O'], [[1, 2, 1], [2, 3, 1], [3, 4, 2], [3, 5, 1]], [[1, 1], [5, -1]])))).toMatch(/Charged/);
  });
});

describe('what counts as a changed structure', () => {
  const x = (...p: number[][]) => p.flat();
  it('sees a new bond, an inverted center and a double bond turned over', () => {
    // two separate methane-like carbons brought 1.5 Å apart: a bond the structure doesn't have
    const apart = model(flat(['C', 'C', 'C'], [[1, 2, 1]]));
    const n = apart.atoms.length, start = apart.conformers[0].xyz;
    const moved = [...start];
    for (let k = 0; k < 3; k++) moved[6 + k] = start[k] + (k === 0 ? 1.5 : 0);
    expect(n).toBeGreaterThan(3);
    expect(brokenBy(apart, start, start)).toBeNull();
    // (with the hydrogens where they were: only the new C···C contact is new)
    expect(brokenBy({ ...apart, atoms: apart.atoms.slice(0, 3), bonds: [{ a: 0, b: 1, order: 1, aromatic: false }] }, start.slice(0, 9), moved.slice(0, 9))).toMatch(/made a bond/);
    // a center with four neighbors, mirrored through its plane: the other hand
    const center = { atoms: [6, 9, 17, 35, 1].map((z) => ({ z, charge: 0 })), bonds: [1, 2, 3, 4].map((b) => ({ a: 0, b, order: 1, aromatic: false })), conformers: [] } as unknown as Model3d;
    // (bond lengths short enough for every bond to count as one; only the hand matters here)
    const tet = x([0, 0, 0], [0.7, 0.7, 0.7], [-0.7, -0.7, 0.7], [-0.7, 0.7, -0.7], [0.7, -0.7, -0.7]);
    const mirror = tet.map((v, i) => (i % 3 === 2 ? -v : v));
    expect(brokenBy(center, tet, mirror)).toMatch(/mirror image/);
    // but-2-ene's torsion turned from trans to cis
    const butene = { atoms: [6, 6, 6, 6].map((z) => ({ z, charge: 0 })), bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 1, b: 2, order: 2, aromatic: false }, { a: 2, b: 3, order: 1, aromatic: false }], conformers: [] } as unknown as Model3d;
    const trans = x([-1.2, -1.0, 0], [-0.67, 0, 0], [0.67, 0, 0], [1.2, 1.0, 0]);
    const cis = x([-1.2, 1.0, 0], [-0.67, 0, 0], [0.67, 0, 0], [1.2, 1.0, 0]);
    expect(brokenBy(butene, trans, cis)).toMatch(/double bond from E to Z/);
  });
});

describe('kinds of molecule the engine gets wrong', () => {
  const smiles = (smi: string) => { const mol = Molecule.fromSmiles(smi); mol.addImplicitHydrogens(); return model(mol.toMolfile()); };
  it('refuses an atom with more bonds than it learned for its element, and takes one it did', () => {
    // iodine pentafluoride (IF₅): iodine with five bonds
    expect(engineProblem(smiles('FI(F)(F)(F)F'))).toMatch(/more bonds than the engine learned/);
    // sulfur hexafluoride and a phosphonic acid are within what it learned
    expect(engineProblem(smiles('FS(F)(F)(F)(F)F'))).toBeNull();
    expect(engineProblem(smiles('CP(=O)(O)O'))).toBeNull();
  });
  it('does not count an allene, a ketene or a carbodiimide as a double bond turned over', async () => {
    // (the torsion through a straight C=C=C or N=C=N has no sign to keep)
    for (const smi of ['C=C=C', 'CC=C=CC', 'C=C=O', 'CN=C=NC']) {
      const r = await refineWithEngine(smiles(smi), 3, run);
      expect(r.method, smi).toBe(ENGINE_NAME);
    }
  });
  it('keeps the force field\'s shape when the engine moves a bond far from it, and says so', async () => {
    // carbon disulfide: the engine makes one C=S 0.16 Å longer than the other; both are 1.55 Å
    // (NIST CCCBDB, experimental geometry of CS₂)
    const m = smiles('S=C=S');
    const r = await refineWithEngine(m, 3, run);
    expect(r.conformers).toEqual(m.conformers);
    expect(r.unrefined).toMatch(/changed a bond's length by 0\.\d\d Å/);
  });
  it('does not hold a shape the force field has no energies for to that, and says it had no lowest to pick', async () => {
    // a stand-in engine that leaves every shape as it is: six copies of a boron compound's shape, moved along, with no energies
    const same: EngineRunner = async ({ shapes }) => ({ energies: shapes.map(() => -10), gradients: shapes.map((x) => x.map(() => 0)) });
    const m = smiles('CB(C)C');
    const many = { ...m, conformers: Array.from({ length: 6 }, (_, k) => ({ ...m.conformers[0], xyz: m.conformers[0].xyz.map((v, i) => (i % 3 === 0 ? v + k : v)), energy: null })) } as Model3d;
    const r = await refineWithEngine(many, 3, same);
    expect(r.unrefined).toMatch(/^3 of the 6 conformers found were optimized by the engine \(they have no force field energies/);
    expect(r.unrefined).not.toMatch(/The lowest/);
  });
  it('checks bond lengths against a relaxed start only', () => {
    // two carbons, pulled 0.2 Å apart (made-up geometry)
    const cc = { atoms: [{ z: 6, charge: 0 }, { z: 6, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1, aromatic: false }], conformers: [] } as unknown as Model3d;
    expect(brokenBy(cc, [0, 0, 0, 1.5, 0, 0], [0, 0, 0, 1.7, 0, 0], true)).toMatch(/bond's length by 0\.20/);
    expect(brokenBy(cc, [0, 0, 0, 1.5, 0, 0], [0, 0, 0, 1.7, 0, 0], false)).toBeNull();
  });
});

describe('refining shapes with the 3-D engine', () => {
  // ethanol
  const ethanol = () => model(flat(['C', 'C', 'O'], [[1, 2, 1], [2, 3, 1]]));
  it('optimizes the conformers and names the engine', async () => {
    const m = ethanol();
    const r = await refineWithEngine(m, 3, run);
    expect(r.method).toBe(ENGINE_NAME);
    expect(r.conformers.length).toBeGreaterThan(0);
    for (const c of r.conformers) {
      expect(Number.isFinite(c.energy)).toBe(true);
      // the C–O bond stays one: 1.43 Å in ethanol (CRC Handbook of Chemistry and Physics, 97th ed., bond lengths, 9-5)
      const d = Math.hypot(c.xyz[3] - c.xyz[6], c.xyz[4] - c.xyz[7], c.xyz[5] - c.xyz[8]);
      expect(d).toBeGreaterThan(1.38);
      expect(d).toBeLessThan(1.48);
    }
  });
  it('keeps the force field shapes, and says why, when the engine fails', async () => {
    const m = ethanol();
    const r = await refineWithEngine(m, 3, () => Promise.reject(new Error('The 3-D engine\'s file couldn\'t be downloaded.')));
    expect(r.conformers).toEqual(m.conformers);
    expect(r.method).toBe(m.method);
    expect(r.unrefined).toMatch(/couldn't be downloaded\..*MMFF94s\+/);
    // (kept by no one: asking again tries again)
    expect(r.transient).toBe(true);
  });
  it('does not keep a failed refinement to go back to, and keeps a good one', async () => {
    const m = ethanol();
    let fail = true, builds = 0;
    const start: ShapeSource = { build: async () => { builds++; return m; }, search: async () => m, stop() {} };
    const flaky: typeof run = (job) => (fail ? Promise.reject(new Error('offline')) : run(job));
    const kept = new KeptShapes(refinedBy(start, engineRefiner(flaky)));
    expect((await kept.build('x')).transient).toBe(true);
    fail = false;
    expect((await kept.build('x')).method).toBe(ENGINE_NAME);
    await kept.build('x');
    expect(builds).toBe(2);
  });
  it('gives the force field\'s own shapes with the engine turned off, and keeps each way apart', async () => {
    const m = ethanol();
    let on = true;
    const start: ShapeSource = { build: async () => m, search: async () => m, stop() {} };
    const kept = new KeptShapes(refinedBy(start, engineRefiner(run), () => on), () => String(on));
    expect((await kept.build('x')).method).toBe(ENGINE_NAME);
    on = false;
    expect(await kept.build('x')).toBe(m);
  });
  it('keeps the force field\'s shapes when Stop is pressed while the engine works', async () => {
    const m = ethanol();
    const engine = engineRefiner(run);
    const p = engine.refine(m);
    engine.skip!();
    const r = await p;
    expect(r.conformers).toEqual(m.conformers);
    expect(r.unrefined).toMatch(/was stopped/);
    expect(r.transient).toBe(true);
  });
  it('rejects with "stopped" when stopped, so no half-refined result is kept', async () => {
    const m = ethanol();
    const engine = engineRefiner(run);
    const p = engine.refine(m);
    engine.stop();
    await expect(p).rejects.toThrow('stopped');
    // and the next one runs
    await expect(engine.refine(m)).resolves.toMatchObject({ method: ENGINE_NAME });
  });
  it('leaves a structure it does not take as the force field made it, with the reason', async () => {
    const m = model(flat(['Sn', 'C', 'C', 'C', 'C'], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]]));
    const start: ShapeSource = { build: async () => m, search: async () => m, stop() {} };
    const r = await refinedBy(start, engineRefiner(run)).build('', 4, 1);
    expect(r.conformers).toEqual(m.conformers);
    expect(r.unrefined).toMatch(/wasn’t used: it takes H, B, C/);
  });
});

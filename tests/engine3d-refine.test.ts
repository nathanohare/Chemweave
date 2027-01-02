import { readFileSync } from 'node:fs';
import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildModel, type Model3d } from '../src/chem/model3d-build';
import { Engine3dNet, SUPPORTED_ENGINE3D_ELEMENTS } from '../src/chem/engine3d/engine3d-net';
import { ENGINE_NAME, engineCaution, engineProblem, engineRefiner, refineWithEngine } from '../src/chem/engine3d/engine-refine';
import type { EngineRunner } from '../src/chem/engine3d/engine-client';
import { refinedBy, type ShapeSource } from '../src/chem/shape-source';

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
    expect(r.unrefined).toMatch(/couldn't be downloaded.*MMFF94s\+/);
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
    expect(r.unrefined).toMatch(/doesn't cover this structure: it takes H, B, C/);
  });
});

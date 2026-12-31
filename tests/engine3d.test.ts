// @vitest-environment jsdom
// The built-in 3-D engine as a way to refine conformers, and the measured chair preference shown
// beside calculated ones. The engine's own file is not in the repository: a simple made-up energy
// stands in for it here, as what is tested is what the app does with the energies.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { buildModel, type Model3d } from '../src/chem/model3d-build';
import { engineCaution, engineProblem, engineScanEnergies, optimize, refineWithEngine, type EngineRunner } from '../src/chem/engine3d';
import { ENGINE_NAME, methodNamed } from '../src/chem/energy-method';
import { measuredChair, measuredSource, measuredText } from '../src/chem/measured-chair';
import { newmanMethodOf } from '../src/ui/shell-guards';
import { parseNewmanPrefs } from '../src/design/newman-prefs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);
const model = (smiles: string, n = 6): Model3d => {
  const m = RDKit.get_mol(smiles);
  try { return buildModel(m.get_molblock(), n, 1)!; } finally { m.delete(); }
};

/** Every bond a spring 1 % longer than in the shape first given, and `extra` added to the energy of each molecule's first call's shape. */
const springs = (m: Model3d): EngineRunner & { calls: number; most: number } => {
  const x0 = m.conformers[0].xyz;
  const len = (x: number[], a: number, b: number) => Math.hypot(...[0, 1, 2].map((t) => x[3 * a + t] - x[3 * b + t]));
  const rest = m.bonds.map((b) => 1.01 * len(x0, b.a, b.b));
  let now = 0;
  const run = async (job: { shapes: number[][] }) => {
    run.calls++; run.most = Math.max(run.most, ++now);
    await new Promise((r) => setTimeout(r));
    now--;
    const energies: number[] = [], gradients: number[][] = [];
    for (const x of job.shapes) {
      let e = 0;
      const g = x.map(() => 0);
      m.bonds.forEach((b, i) => {
        const d = len(x, b.a, b.b), s = d - rest[i];
        e += 300 * s * s;
        for (let t = 0; t < 3; t++) { const f = (600 * s * (x[3 * b.a + t] - x[3 * b.b + t])) / d; g[3 * b.a + t] += f; g[3 * b.b + t] -= f; }
      });
      energies.push(e); gradients.push(g);
    }
    return { energies, gradients };
  };
  run.calls = 0; run.most = 0;
  return run;
};

describe('refining with the engine', () => {
  it('moves a shape to its minimum in few steps', async () => {
    const m = model('CCCC'), run = springs(m);
    const got = await optimize(m, m.conformers[0].xyz, async (x) => { const r = await run({ z: [], charge: 0, shapes: [x] }); return { energy: r.energies[0], gradient: r.gradients[0] }; });
    expect(got!.energy).toBeLessThan(0.01);
    expect(got!.calls).toBeLessThan(25);
  });

  it('ranks the lowest conformers again, says what calculated them, and works on several at once', async () => {
    const m = model('CCCCCCCO', 12), run = springs(m), told: number[] = [];
    const r = await refineWithEngine(m, 4, run, (done, total) => { expect(total).toBe(4); told.push(done); });
    expect(r.method).toBe(ENGINE_NAME);
    expect(told).toEqual([1, 2, 3, 4]);
    expect(run.most).toBeGreaterThan(1);
    expect(r.conformers.length).toBeLessThanOrEqual(4);
    expect(r.conformers.reduce((s, c) => s + c.population!, 0)).toBeCloseTo(1, 6);
    expect(m.method).toBe('MMFF94s+');
  });

  it('keeps what is finished when stopped, and the model itself when nothing is', async () => {
    const m = model('CCCCCC', 6);
    expect(await refineWithEngine(m, 4, springs(m), undefined, () => true)).toBe(m);
    let done = 0;
    const r = await refineWithEngine(m, 99, springs(m), (n) => { done = n; }, () => done > 0);
    expect(r).not.toBe(m);
    expect(r.conformers.length).toBeGreaterThan(0);
  });

  it('gives no result when an energy is not a number, or a bond comes apart', async () => {
    const m = model('CCO');
    await expect(refineWithEngine(m, 3, async (j) => ({ energies: [NaN], gradients: [j.shapes[0].map(() => 0)] }))).rejects.toThrow('gave no energy');
    // (a pull on the first atom that never lets go, until it is torn off)
    const tear: EngineRunner = async (j) => ({ energies: [Math.max(-300, -100 * (j.shapes[0][0] - m.conformers[0].xyz[0]))], gradients: [j.shapes[0].map((v, i) => (i === 0 && v - m.conformers[0].xyz[0] < 3 ? -100 : 0))] });
    await expect(refineWithEngine(m, 1, tear)).rejects.toThrow('pulled a bond');
  });

  it('leaves out a shape it can’t settle, says how many, and keeps the others', async () => {
    const m = model('CCCCCCCO', 12), good = springs(m);
    const far = (x: number[], k: number) => x.reduce((t, v, i) => t + (v - m.conformers[k].xyz[i]) ** 2, 0);
    // (a shape nearest the second conformer is pulled about without end)
    const run: EngineRunner = async (j) => {
      const r = await good(j);
      return far(j.shapes[0], 1) < Math.min(far(j.shapes[0], 0), far(j.shapes[0], 2)) ? { energies: r.energies, gradients: [j.shapes[0].map((v, i) => 50 * (v - m.conformers[1].xyz[i]) + (i % 2 ? 50 : -50) * (good.calls % 2 ? 1 : -1))] } : r;
    };
    let left = 0;
    const r = await refineWithEngine(m, 3, run, undefined, undefined, (n) => { left = n; });
    expect(left).toBe(1);
    expect(r.conformers.length).toBeGreaterThan(0);
  }, 30000);

  it('gives a scan its energies in one go, in order', async () => {
    const m = model('CCCC'), run = springs(m);
    const es = await engineScanEnergies(m, run, () => false);
    expect(run.calls).toBe(1);
    expect(es.length).toBe(m.conformers.length);
    await expect(engineScanEnergies(m, run, () => true)).rejects.toThrow('stopped');
  });

  it('says why it can’t take a molecule it was not trained for', () => {
    expect(engineProblem(model('CC(=O)Oc1ccccc1C(=O)O'))).toBeNull();
    expect(engineProblem(model('C[NH3+]'))).toBeNull();
    expect(engineProblem(model('C[NH3+].[O-]C(C)=O'))).toMatch(/one molecule or ion/);
    expect(engineProblem(model('CC(=O)[O-].[H+]'))).toMatch(/one molecule or ion/);
    // (two radical centers count to a singlet, but are no closed shell)
    expect(engineProblem(model('[CH2]CC[CH2]'))).toMatch(/radicals/);
    expect(engineProblem(model('C[Se]C'))).toMatch(/takes H, B, C/);
    expect(engineProblem(model('C[CH2]'))).toMatch(/radicals/);
    expect(engineProblem(model('[O-]C(=O)CC(=O)[O-]'))).toMatch(/charge/);
    const big = model('CC', 1);
    expect(engineProblem({ ...big, atoms: [...big.atoms, ...Array.from({ length: 150 }, () => ({ z: 6, charge: 0 }))], bonds: [...big.bonds, ...Array.from({ length: 150 }, (_, i) => ({ a: i ? 7 + i : 0, b: 8 + i, order: 1, aromatic: false }))] })).toMatch(/2 to 150 atoms/);
    expect(engineCaution(model('CP(C)C'))).toMatch(/phosphorus/);
    expect(engineCaution(model('CCO'))).toBe('');
  }, 30000);
});

describe('the measured chair preference', () => {
  // A-value of methyl: Booth and Everett, J. Chem. Soc., Chem. Commun. 1976, 278 (1.74 kcal/mol)
  it('is given beside the calculated one, in the unit chosen, with its source', () => {
    const v = measuredChair(model('CC1CCCCC1'))!;
    expect(v.a).toBe(1.74);
    expect(v.calculated).toBeGreaterThan(0);
    expect(measuredText(v, 'kcal/mol', 'MMFF94s+')).toMatch(/^Measured: equatorial favored by 1\.74 kcal\/mol \(95% equatorial at 25 °C\)\. Calculated \(MMFF94s\+\): equatorial favored by/);
    expect(measuredText(v, 'kJ/mol', 'MMFF94s+')).toContain('7.28 kJ/mol');
    expect(measuredSource(v, 'kcal/mol', 'MMFF94s+')).toMatch(/Booth and Everett 1976.*without solvent/);
    expect(measuredSource(v, 'kcal/mol', 'GFN2-xTB (ALPB water)')).toContain('with a model of the solvent');
  });

  it('says to go by the measurement when the calculation picks the other chair', () => {
    expect(measuredText({ a: 0.36, source: '', calculated: -0.14 }, 'kcal/mol', ENGINE_NAME)).toMatch(/axial favored by 0\.14 kcal\/mol\. Go by the measured value\./);
  });

  it('is only for cyclohexane with one group whose A-value is published', () => {
    for (const s of ['CC1CCCCC1C', 'CC1CCCCO1', 'CC1CCCC1', 'CC1CCC=CC1', 'C1CCCCC1', '[2H]C1CCCCC1C', 'C1CCC(CC1)C1CCCCC1', 'CC1CCCCC1.O']) expect(measuredChair(model(s, 2)), s).toBeNull();
    for (const s of ['FC1CCCCC1', 'N#CC1CCCCC1', 'c1ccccc1C1CCCCC1']) expect(measuredChair(model(s, 2)), s).not.toBeNull();
  }, 30000);
});

describe('the method kept with a projection and in Settings', () => {
  it('is read back as the engine', () => {
    expect(methodNamed(`${ENGINE_NAME} at MMFF94s+ relaxed scan shapes`)).toBe('engine');
    expect(methodNamed('GFN2-xTB (ALPB water)')).toBe('xtb');
    expect(methodNamed('as drawn')).toBeNull();
    expect(newmanMethodOf(ENGINE_NAME, 'mmff')).toBe('engine');
    expect(parseNewmanPrefs({ method: 'engine' }).method).toBe('engine');
    expect(parseNewmanPrefs({ method: 'nonsense' }).method).toBe('mmff');
  });
});

describe('the 3-D Model window', () => {
  it('refines on one click, shows the measured value, and says what it needs in the browser', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const { Viewer3d } = await import('../src/ui/viewer3d');
    const m = model('CC1CCCCC1'), said: string[] = [];
    const v = new Viewer3d((t) => said.push(t));
    v.show(m, 'Methylcyclohexane', () => {});
    const box = document.querySelector('.viewer3d')!;
    expect(box.querySelector('.v3d-measured')!.textContent).toContain('Measured: equatorial favored by 1.74 kcal/mol');
    expect(box.querySelector('.v3d-info')!.textContent).toContain('calculated with MMFF94s+');
    const tools = { search: async () => m, stop() {}, prefs: { xtb: {} as never, engineCount: 10, qm: {}, save() {} }, saveFiles: async () => null };
    v.tools = tools;
    const refine = box.querySelector<HTMLButtonElement>('[data-tier=engine]')!;
    refine.click();
    await vi.waitFor(() => expect(said.at(-1)).toContain('desktop app'));
    v.tools = { ...tools, engine: { run: springs(m), problem: async () => null } };
    refine.click();
    await vi.waitFor(() => expect(said.at(-1)).toContain(`with the ${ENGINE_NAME}`));
    expect(refine.getAttribute('aria-pressed')).toBe('true');
    expect(box.querySelector('.v3d-info')!.textContent).toContain(`calculated with ${ENGINE_NAME}`);
    // a new search's conformers are refined again: an earlier search's refinement isn't theirs
    (v as unknown as { replaceModel(m: Model3d, t: string): void }).replaceModel(m, 'search');
    said.length = 0;
    refine.click();
    await vi.waitFor(() => expect(said.at(-1)).toContain(`with the ${ENGINE_NAME}`));
    vi.unstubAllGlobals();
  });
});

// @vitest-environment jsdom
//
// Decision (#2958, the maintainer, 2026-12-31): a typed found m/z that is the calculated one gets a warning only when
// unusually many compounds of the project have one, as one alone is often equal by chance; one from a file always does.
//
// The compounds are 1-alkanols CnH2n+2O, [M+H]+ from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12, H 1.00782503,
// O 15.99491462) less one electron, 0.00054858 (CODATA 2018). The found values are those plus made-up errors.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { molFacts } from '../../src/si/chem';
import { allWarnings, typedAsCalculated } from '../../src/si/checks';
import { MemoryFolder } from '../../src/si/folder';
import { SiProject, valuesOf } from '../../src/si/project';

type Value = Record<string, unknown>;
const mzOf = (n: number): number => 12 * n + 1.00782503223 * (2 * n + 3) + 15.99491461957 - 0.00054857990907;

/** A project with an alcohol of each number of carbons, whose typed found m/z is the calculated one plus `off`. */
async function project(carbons: number[], off: (i: number) => number) {
  const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const p = await SiProject.create(new MemoryFolder('P'), 'P'), s = await p.addSection('data', 'Products'), facts = new Map<string, ReturnType<typeof molFacts>>();
  for (const [i, n] of carbons.entries()) {
    const m = RDKit.get_mol(`${'C'.repeat(n)}O`), mol = m.get_molblock() as string, c = await p.addCompound(s.id, undefined, `Alcohol ${i}`);
    m.delete();
    await p.setStructure(c, mol);
    await p.addField(c, { key: 'hrms' });
    valuesOf(c).hrms = { ionization: 'ESI', adduct: '[M+H]+', found: (mzOf(n) + off(i)).toFixed(4) };
    facts.set(c.id, molFacts(RDKit, mol));
  }
  const hrms = (i: number): Value => valuesOf(p.compounds[i]).hrms as Value;
  const typed = () => typedAsCalculated(p, (c) => facts.get(c.id) ?? null);
  const warned = (): string[] => { const t = typed(); return p.compounds.flatMap((c) => allWarnings(p, c, p.idReport(), facts.get(c.id) ?? null, null, null, t)).filter((w) => w.key === 'hrms:identical').map((w) => w.message); };
  return { hrms, typed, warned };
}
const from = (a: number, n: number): number[] => Array.from({ length: n }, (_, i) => a + i);

describe('decision: typed found m/z values that are the calculated ones', () => {
  it('get no warning when they are few', async () => {
    expect((await project([20], () => 0)).warned()).toEqual([]);
    expect((await project(from(20, 12), (i) => (i < 4 ? 0 : 0.0007))).warned()).toEqual([]);
  });
  it('get one each when they are too many for chance, whatever the others are', async () => {
    const { warned } = await project(from(20, 14), (i) => (i < 9 ? 0 : 0.0007));
    expect(warned()).toHaveLength(9);
    expect(warned()[0]).toMatch(/^The found m\/z is identical to the calculated one \(\d+\.\d{4}\)\. So are the typed values of 8 other compounds, more than chance explains\. /);
  });
  it('get none from an instrument so accurate that many are equal', async () => {
    // (0.2 ppm, made-up errors spread as a normal curve's; a fixed seed)
    let seed = 7;
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const error = (): number => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    let warned = 0;
    const p = await project(from(12, 30), () => 0);
    for (let run = 0; run < 100; run++) {
      for (let i = 0; i < 30; i++) p.hrms(i).found = (mzOf(12 + i) * (1 + 0.2e-6 * error())).toFixed(4);
      if (p.typed()) warned++;
    }
    expect(warned).toBeLessThanOrEqual(4);
  });
  it('count one compound entered several times with one measurement once', async () => {
    expect((await project([28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 29], () => 0)).warned()).toEqual([]);
  });
  it('are not counted from files or with fewer decimals, and are counted again after a change', async () => {
    const { hrms, typed } = await project(from(24, 9), () => 0);
    expect(typed()?.size).toBe(9);
    hrms(0).found_from = { file: 'a.mzML', mz: Number(hrms(0).found), measured: true };
    hrms(1).found = String(hrms(1).found).slice(0, -2);
    expect(typed()?.size).toBe(7);
    for (let i = 2; i < 7; i++) hrms(i).found = (mzOf(24 + i) + 0.0001).toFixed(4);
    expect(typed()).toBeNull();
  });
});

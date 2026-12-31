// @vitest-environment jsdom
//
// A found m/z that is the calculated one itself gets a warning, which can be dismissed; nothing is kept out of the Found box for it.
//
// Benzocaine C9H11NO2, [M+H]+ 166.0863 (166.08626): from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12,
// H 1.00782503, N 14.00307400, O 15.99491462) less one electron, 0.00054858 (CODATA 2018). The other found values are made up.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { molFacts } from '../src/si/chem';
import { allWarnings, isDismissed, typedAsCalculated, type SiWarning } from '../src/si/checks';
import { MemoryFolder } from '../src/si/folder';
import { chooseMatch, isCalculatedMz, readReport, updateFound } from '../src/si/ms-reports';
import { SiProject, valuesOf } from '../src/si/project';

type Value = Record<string, unknown>;
const from = (mz: number): Value => ({ found: mz.toFixed(4), found_from: { file: 'a.mzML', mz, measured: true } });

describe('isCalculatedMz', () => {
  const calc = 166.086255;
  const typed = (found: string, n: number): boolean => isCalculatedMz({ found }, n, calc);
  it('compares a typed value at the four decimals or more it has', () => {
    for (const found of ['166.0863', ' 166.0863 ', '166,0863', '+166.0863', '166.08630', '166.08626', '166.086255']) expect(typed(found, Number(found.trim().replace(',', '.'))), found).toBe(true);
    for (const found of ['166', '166.09', '166.086', '166.0862', '166.0864', '166.08631']) expect(typed(found, Number(found)), found).toBe(false);
  });
  it('compares one from a file as the file gives it, not as the box shows it', () => {
    for (const mz of [166.086255, 166.08626, 166.08624, 166.0863]) expect(isCalculatedMz(from(mz), Number(mz.toFixed(4)), calc), String(mz)).toBe(true);
    for (const mz of [166.086301, 166.08634, 166.08621, 166.0869]) expect(isCalculatedMz(from(mz), Number(mz.toFixed(4)), calc), String(mz)).toBe(false);
  });
  it('knows a calculated value kept as a 32-bit number', () => {
    // (no source needed: made-up masses)
    for (let mz = 300.123456; mz < 2000; mz += 13.713131) { const kept = Number(Math.fround(mz).toFixed(6)); expect(isCalculatedMz(from(kept), Number(kept.toFixed(4)), mz), String(mz)).toBe(true); }
  });
});

describe('the warning on a compound', () => {
  const project = async () => {
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const m = RDKit.get_mol('CCOC(=O)c1ccc(N)cc1'), mol = m.get_molblock() as string;
    m.delete();
    const p = await SiProject.create(new MemoryFolder('P'), 'P'), s = await p.addSection('data', 'Products'), c = await p.addCompound(s.id, undefined, 'Benzocaine');
    await p.setStructure(c, mol);
    await p.addField(c, { key: 'hrms' });
    const facts = molFacts(RDKit, mol);
    const said = (hrms: Value): SiWarning[] => { valuesOf(c).hrms = hrms; return allWarnings(p, c, p.idReport(), facts, null, null, { ids: new Set([c.id]), of: 1 }).filter((x) => x.key === 'hrms:identical'); };
    return { p, c, said };
  };

  it('is shown for an identical value, names the file it is from, and stays dismissed until the value changes', async () => {
    const { p, c, said } = await project(), typed = { ionization: 'ESI', adduct: '[M+H]+', found: '166.0863' };
    const [w] = said(typed);
    // ([M+H]+ of benzocaine from NIST's atomic masses, as at the top)
    expect(w.message).toBe('The found m/z is identical to the calculated one (166.0863). 1 of the project’s 1 typed values are, more than chance explains. Check that it is the measured value.');
    expect(said({ ...typed, found: '166.0869' })).toEqual([]);
    expect(said({ ...typed, ...from(166.08626) })[0].message).toBe('The found m/z, 166.08626 in a.mzML, matches the calculated one, 166.08626, to within rounding. Check that a.mzML is a measured spectrum, not a calculated one.');
    expect(said({ ...typed, found: '166.0863', found_from: { file: 'a.pdf', mz: 166.0863, measured: true, picked: true } })[0].message).toContain('Check in a.pdf that it is the measured value.');
    expect(said({ ...typed, ...from(166.08634) })).toEqual([]);
    said(typed);
    await p.dismissWarning(c, w, '');
    expect(isDismissed(c, said(typed)[0])).toBe(true);
    // (nor is it the same warning for a file's value that the box shows the same)
    expect(isDismissed(c, said({ ...typed, ...from(166.08626) })[0])).toBe(false);
    // (another adduct, whose calculated m/z is the found one as well: a new warning. C 12 … Na 22.98976928, NIST: [M+Na]+ 188.0682)
    expect(isDismissed(c, said({ ...typed, adduct: '[M+Na]+', found: '188.0682' })[0])).toBe(false);
  });

  it('is shown for a calculated spectrum’s file, which fills the box as any other does', async () => {
    const { said } = await project(), value: Value = { ionization: 'ESI', adduct: '[M+H]+', found: '' };
    // (no source needed: the second peak is made up)
    const file = await readReport(new TextEncoder().encode('BEGIN IONS\nTITLE=Calculated spectrum\nMSLEVEL=1\n166.08626 100\n167.08961 9.7\nEND IONS\n'), 'calc.mgf');
    expect(updateFound(value, chooseMatch([file], [{ mz: 166.086255, abundance: 100, formula: 'C9H12NO2', mono: true }], 5))).toBe('filled');
    // ([M+H]+ of benzocaine from NIST's atomic masses, as at the top)
    expect(value.found).toBe('166.0863');
    expect(said(value).map((w) => w.message)).toEqual(['The found m/z, 166.08626 in calc.mgf, matches the calculated one, 166.08626, to within rounding. Check that calc.mgf is a measured spectrum, not a calculated one.']);
  });
});

describe('typed values, judged together', () => {
  // (alkanols CnH2n+2O, [M+H]+: from the atomic masses at the top; with a found value each, the calculated one plus `off`)
  const mzOf = (n: number): number => 12 * n + 1.00782503223 * (2 * n + 3) + 15.99491461957 - 0.00054857990907;
  const project = async (carbons: number[], off: (i: number) => number) => {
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
    const typed = () => typedAsCalculated(p, (c) => facts.get(c.id) ?? null);
    const warned = (): string[] => { const t = typed(); return p.compounds.flatMap((c) => allWarnings(p, c, p.idReport(), facts.get(c.id) ?? null, null, null, t)).filter((w) => w.key === 'hrms:identical').map((w) => w.message); };
    return { p, typed, warned };
  };
  const sizes = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29];

  it('says nothing of one, or of as many as chance gives', async () => {
    expect((await project([20], () => 0)).warned()).toEqual([]);
    expect((await project(sizes, (i) => (i < 3 ? 0 : 0.0005))).warned()).toEqual([]);
  });
  it('says each when most are the calculated ones, and only those', async () => {
    const { warned } = await project(sizes, (i) => (i < 8 ? 0 : 0.0005));
    expect(warned()).toHaveLength(8);
    expect(warned()[0]).toMatch(/^The found m\/z is identical to the calculated one \(\d+\.\d{4}\)\. 8 of the project’s 10 typed values are, more than chance explains\. /);
  });
  it('asks for more matches at a low m/z, where they are common', async () => {
    // (near m/z 90 a value right to 0.5 ppm is most often equal to four decimals)
    expect((await project([4, 5, 4, 5, 4], () => 0)).warned()).toEqual([]);
    expect((await project([25, 26, 27, 28, 29], () => 0)).warned()).toHaveLength(5);
  });
  it('counts neither values from files nor those with fewer decimals, and follows a change', async () => {
    const { p, typed } = await project(sizes, () => 0), hrms = (i: number): Value => valuesOf(p.compounds[i]).hrms as Value;
    expect(typed()?.of).toBe(10);
    hrms(0).found_from = { file: 'a.mzML', mz: Number(hrms(0).found), measured: true };
    hrms(1).found = String(hrms(1).found).slice(0, -2);
    expect(typed()).toMatchObject({ of: 8 });
    for (let i = 2; i < 9; i++) hrms(i).found = (Number(hrms(i).found) + 0.0006).toFixed(4);
    expect(typed()).toBeNull();
  });
});

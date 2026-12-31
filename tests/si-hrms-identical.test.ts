// @vitest-environment jsdom
//
// A found m/z that is the calculated one itself gets a warning, which can be dismissed; nothing is kept out of the Found box for it.
//
// Benzocaine C9H11NO2, [M+H]+ 166.0863 (166.08626): from the atomic masses of NIST (Atomic Weights and Isotopic Compositions: C 12,
// H 1.00782503, N 14.00307400, O 15.99491462) less one electron, 0.00054858 (CODATA 2018). The other found values are made up.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { molFacts } from '../src/si/chem';
import { allWarnings, isDismissed, type SiWarning } from '../src/si/checks';
import { MemoryFolder } from '../src/si/folder';
import { chooseMatch, isCalculatedMz, readReport, updateFound } from '../src/si/ms-reports';
import { SiProject, valuesOf } from '../src/si/project';

type Value = Record<string, unknown>;
const from = (mz: number): Value => ({ found: mz.toFixed(4), found_from: { file: 'a.mzML', mz, measured: true } });

describe('isCalculatedMz', () => {
  const calc = 166.086255;
  it('compares a typed value at the four decimals or more it has', () => {
    for (const found of ['166.0863', ' 166.0863 ', '166,0863', '166.08626', '166.086255']) expect(isCalculatedMz({ found }, calc), found).toBe(true);
    for (const found of ['', '166', '166.09', '166.086', '166.0862', '166.0864', '166.08631', 'about 166.0863']) expect(isCalculatedMz({ found }, calc), found).toBe(false);
  });
  it('compares one from a file as the file gives it, not as the box shows it', () => {
    for (const mz of [166.086255, 166.08626, 166.08625, 166.0863]) expect(isCalculatedMz(from(mz), calc), String(mz)).toBe(true);
    for (const mz of [166.086301, 166.08634, 166.0869]) expect(isCalculatedMz(from(mz), calc), String(mz)).toBe(false);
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
    const said = (hrms: Value): SiWarning[] => { valuesOf(c).hrms = hrms; return allWarnings(p, c, p.idReport(), facts).filter((x) => x.key === 'hrms:identical'); };
    return { p, c, said };
  };

  it('is shown for an identical value, names the file it is from, and stays dismissed until the value changes', async () => {
    const { p, c, said } = await project(), typed = { ionization: 'ESI', adduct: '[M+H]+', found: '166.0863' };
    const [w] = said(typed);
    // ([M+H]+ of benzocaine from NIST's atomic masses, as at the top)
    expect(w.message).toBe('The found m/z is identical to the calculated one (166.0863). Check that it is the measured value.');
    expect(said({ ...typed, found: '166.0869' })).toEqual([]);
    expect(said({ ...typed, ...from(166.08626) })[0].message).toContain('a.mzML is not a calculated spectrum');
    expect(said({ ...typed, ...from(166.08634) })).toEqual([]);
    said(typed);
    await p.dismissWarning(c, w, '');
    expect(isDismissed(c, said(typed)[0])).toBe(true);
    // (another adduct, whose calculated m/z is the found one as well: a new warning. C 12 … Na 22.98976928, NIST: [M+Na]+ 188.0682)
    expect(isDismissed(c, said({ ...typed, adduct: '[M+Na]+', found: '188.0682' })[0])).toBe(false);
  });

  it('is shown for a calculated spectrum’s file, which fills the box as any other does', async () => {
    const { said } = await project(), value: Value = { ionization: 'ESI', adduct: '[M+H]+', found: '' };
    const file = await readReport(new TextEncoder().encode('BEGIN IONS\nTITLE=Calculated spectrum\nMSLEVEL=1\n166.086255 100\n167.08961 9.7\nEND IONS\n'), 'calc.mgf');
    expect(updateFound(value, chooseMatch([file], [{ mz: 166.086255, abundance: 100, formula: 'C9H12NO2', mono: true }], 5))).toBe('filled');
    // ([M+H]+ of benzocaine from NIST's atomic masses, as at the top)
    expect(value.found).toBe('166.0863');
    expect(said(value).map((w) => w.message)).toEqual(['The found m/z is identical to the calculated one (166.0863). Check that it is the measured value, and that calc.mgf is not a calculated spectrum.']);
  });
});

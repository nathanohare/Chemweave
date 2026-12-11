// Isotope labels in QM input files (coordination batch 806, part 2): a ¹³C- or D-labeled structure
// exported to Gaussian or ORCA asks for that nuclide's mass, so its frequencies are the labeled
// molecule's.
//
// Sources: nuclide masses ¹³C 13.00335483507 u and ²H 2.01410177812 u (AME2020, Chinese Physics C
// 2021, 45, 030003, as NIST "Atomic Weights and Isotopic Compositions" lists them). Input syntax:
// Gaussian's Iso= option on an atom (Gaussian 16 manual, Molecule Specification) and ORCA's
// "M = mass" after an atom's coordinates (ORCA 6.1 manual, 2.2.3 Special definitions).
// The V2000 molfile M  ISO line (BIOVIA, CTfile Formats, 2020, properties block).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { buildModel } from '../src/chem/model3d-build';
import { gaussianInput, orcaInput, qmUnwrittenIsotopes, xyzFile, type QmOptions } from '../src/chem/qm-input';
import { molfile3d } from '../src/ui/viewer3d';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
});
const molblock = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };
const opts = (program: 'gaussian' | 'orca'): QmOptions => ({ program, method: program === 'gaussian' ? 'B3LYP/def2SVP' : 'B3LYP def2-SVP', job: 'opt freq', solvent: '', charge: 0, multiplicity: 1, cores: 1, memory: 1, title: 'labeled' });

describe('QM input files of isotope-labeled structures', () => {
  it('writes a 13C label as C(Iso=13) for Gaussian and with its mass for ORCA', () => {
    const model = buildModel(molblock('[13CH3]O'), 1, 1)!;
    expect(model.atoms.filter((a) => a.z === 6).map((a) => a.mass)).toEqual([13]);
    const gjf = gaussianInput(model, 0, opts('gaussian'));
    expect(gjf.match(/^C\(Iso=13\)\s/gm)).toHaveLength(1);
    const inp = orcaInput(model, 0, opts('orca'));
    const line = inp.split('\n').find((l) => /^C\s/.test(l))!;
    expect(Number(/M = ([\d.]+)/.exec(line)![1])).toBeCloseTo(13.00335483507, 8);
    expect(xyzFile(model, 0)).not.toMatch(/Iso|M =/);
  });

  it('writes a deuterium label as H(Iso=2) and its mass', () => {
    const model = buildModel(molblock('[2H]OC'), 1, 1)!;
    expect(gaussianInput(model, 0, opts('gaussian')).match(/^H\(Iso=2\)\s/gm)).toHaveLength(1);
    const d = orcaInput(model, 0, opts('orca')).split('\n').filter((l) => /M = /.test(l));
    expect(d).toHaveLength(1);
    expect(Number(/M = ([\d.]+)/.exec(d[0])![1])).toBeCloseTo(2.01410177812, 8);
  });

  it('keeps the label in a salt, whose lone ion is placed apart (13C acetate with sodium)', () => {
    const model = buildModel(molblock('[13CH3]C(=O)[O-].[Na+]'), 1, 1)!;
    expect(gaussianInput(model, 0, opts('gaussian')).match(/^C\(Iso=13\)\s/gm)).toHaveLength(1);
  });

  it('writes a radionuclide outside the short list with its mass from the full table (36Cl)', () => {
    // 36Cl: 35.96830698 u (NIST, Atomic Weights and Isotopic Compositions)
    const model = buildModel(molblock('C[36Cl]'), 1, 1)!;
    const gjf = gaussianInput(model, 0, opts('gaussian'));
    expect(Number(/^Cl\(Iso=([\d.]+)\)\s/m.exec(gjf)![1])).toBeCloseTo(35.96830698, 6);
    const line = orcaInput(model, 0, opts('orca')).split('\n').find((l) => /^Cl\s/.test(l))!;
    expect(Number(/M = ([\d.]+)/.exec(line)![1])).toBeCloseTo(35.96830698, 6);
    expect(qmUnwrittenIsotopes(model)).toEqual([]);
  });

  it('gives Gaussian a radionuclide by its mass and a natural isotope by its mass number (14C, 13C)', () => {
    // 14C: 14.0032419884 u (NIST, Atomic Weights and Isotopic Compositions)
    const model = buildModel(molblock('[14CH3][13CH2]O'), 1, 1)!;
    const gjf = gaussianInput(model, 0, opts('gaussian'));
    expect(Number(/^C\(Iso=(\d+\.\d+)\)\s/m.exec(gjf)![1])).toBeCloseTo(14.0032419884, 8);
    expect(gjf.match(/^C\(Iso=13\)\s/gm)).toHaveLength(1);
  });

  it('names a label no table has a mass for, written plain in both programs', () => {
    const model = buildModel(molblock('C[36Cl]'), 1, 1)!;
    // (no chlorine nuclide has mass number 300: no table of nuclide masses lists one)
    const atoms = model.atoms.map((a) => (a.z === 17 ? { ...a, mass: 300 } : a));
    const odd = { ...model, atoms };
    expect(gaussianInput(odd, 0, opts('gaussian'))).not.toMatch(/Iso=/);
    expect(orcaInput(odd, 0, opts('orca'))).not.toMatch(/M = /);
    expect(qmUnwrittenIsotopes(odd)).toEqual(['300Cl']);
  });

  it('writes the labels into a 3-D molfile as an M  ISO line', () => {
    const model = buildModel(molblock('[13CH3]O'), 1, 1)!;
    const i = model.atoms.findIndex((a) => a.mass === 13) + 1;
    expect(molfile3d(model, 0)).toContain(`M  ISO  1 ${String(i).padStart(3)}  13`);
  });
});

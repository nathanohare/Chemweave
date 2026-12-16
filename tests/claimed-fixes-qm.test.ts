// Claimed QM fixes (workstream W3): ORCA methods with auxiliary basis sets, %maxcore within the
// memory asked for, multi-job outputs (Gaussian --Link1--, ORCA $new_job) kept job by job, V3000
// for large geometries and elements past bismuth in Gaussian geometries.
//
// Formats: ORCA's input (! keyword line, %maxcore in MB per core, $new_job, whose settings carry
// over to the next job) as the ORCA 6.1 manual describes it ("General Structure of the Input
// File"); Gaussian's --Link1-- jobs and its Standard orientation table as in Foresman and Frisch,
// "Exploring Chemistry with Electronic Structure Methods", 3rd ed., 2015; V2000 and V3000 counts
// lines from the BIOVIA CTfile Formats (2020), where a V2000 count has three columns (999 at most).
// Atomic numbers from the IUPAC periodic table (Po 84, U 92). Energies are made up for the tests.

import { describe, expect, it } from 'vitest';
import { methodFor, orcaInput, type QmOptions } from '../src/chem/qm-input';
import { readQmOutput } from '../src/chem/qm-output';
import type { Model3d } from '../src/chem/model3d-build';
import { skeletonMolfile } from '../src/chem/qm-bonds';
import { molfileGraph } from '../src/chem/engine-guard';

const water = { atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], conformers: [{ xyz: [0, 0, 0, 0, 0.757, 0.469, 0, -0.757, 0.469] }] } as unknown as Model3d;
const opts = (o: Partial<QmOptions>): QmOptions => ({ program: 'orca', method: 'B3LYP D3BJ def2-SVP', job: 'sp', solvent: '', charge: 0, multiplicity: 1, cores: 1, memory: 4, title: 'Water', ...o });

describe('ORCA input', () => {
  it('keeps a method with an auxiliary basis set (def2/J, def2-TZVP/C)', () => {
    expect(methodFor('orca', 'PBE0 def2-TZVP def2/J RIJCOSX')).toBe('PBE0 def2-TZVP def2/J RIJCOSX');
    expect(methodFor('orca', 'RI-MP2 def2-TZVP def2-TZVP/C')).toBe('RI-MP2 def2-TZVP def2-TZVP/C');
    expect(methodFor('orca', 'B3LYP D3BJ def2-SVP def2/JK')).toBe('B3LYP D3BJ def2-SVP def2/JK');
    // Gaussian's method/basis still gives ORCA's usual method
    expect(methodFor('orca', 'B3LYP/6-31G(d)')).toBe('B3LYP D3BJ def2-SVP');
    expect(methodFor('orca', 'M062X/def2TZVP')).toBe('B3LYP D3BJ def2-SVP');
  });

  it('never asks for more memory per core than the memory given', () => {
    // 16 cores and 4 GB: 4096 MB / 16 = 256 MB a core at most
    const per = Number(/%maxcore (\d+)/.exec(orcaInput(water, 0, opts({ cores: 16, memory: 4 })))![1]);
    expect(per * 16).toBeLessThanOrEqual(4 * 1024);
    // the usual case is as before: three quarters of 8 GB over 4 cores = 1536 MB
    expect(orcaInput(water, 0, opts({ cores: 4, memory: 8 }))).toContain('%maxcore 1536');
  });
});

// ---------------------------------------------------------------- Gaussian --Link1--

const geom = (atoms: [number, number, number, number][]) => [
  '                         Standard orientation:',
  ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)',
  ' Number     Number       Type             X           Y           Z',
  ' ---------------------------------------------------------------------',
  ...atoms.map(([z, x, y, zz], i) => `      ${i + 1}          ${z}           0        ${x.toFixed(6)}    ${y.toFixed(6)}    ${zz.toFixed(6)}`),
  ' ---------------------------------------------------------------------',
].join('\n');
const H2O: [number, number, number, number][] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]];
const NH3: [number, number, number, number][] = [[7, 0, 0, 0.1], [1, 0, 0.94, -0.27], [1, 0.81, -0.47, -0.27], [1, -0.81, -0.47, -0.27]];
const gJob = (route: string, atoms: [number, number, number, number][], body: string[], first = false) => [
  ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
  ' ----------------------------------------------------------------------', ` ${route}`,
  ' ----------------------------------------------------------------------',
  geom(atoms), ...body, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');

describe('Gaussian logs of several jobs', () => {
  it('does not put one molecule\'s energy with another molecule\'s free energy', () => {
    const text = [
      gJob('#p opt freq b3lyp/6-31g(d)', H2O, [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles', ' Sum of electronic and thermal Free Energies=        -76.390000'], true),
      gJob('#p b3lyp/6-31g(d)', NH3, [' SCF Done:  E(RB3LYP) =  -56.5479000     A.U. after    9 cycles']),
    ].join('\n');
    const r = readQmOutput(text, 'mixed.log')!;
    expect(r.scf).toBeCloseTo(-56.5479, 6);
    expect(r.free).toBeNull();
    expect(r.atoms.map((a) => a.el)).toEqual(['N', 'H', 'H', 'H']);
    expect(r.note).toMatch(/Job 1 of the log is on another molecule: not used\./);
  });
  it('the same molecule at two levels still combines, as before', () => {
    const text = [
      gJob('#p opt freq b3lyp/6-31g(d)', H2O, [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles', ' Sum of electronic and thermal Free Energies=        -76.390000'], true),
      gJob('#p m062x/def2tzvp geom=check', H2O, [' SCF Done:  E(RM062X) =  -76.4300000     A.U. after    9 cycles']),
    ].join('\n');
    const r = readQmOutput(text, 'h2o.log')!;
    expect(r.scf).toBeCloseTo(-76.43, 6);
    // (the M06-2X energy plus the B3LYP job's G − E)
    expect(r.free).toBeCloseTo(-76.43 + (-76.39 - -76.4089533), 9);
    expect(r.theory).toBe('M06-2X/def2-TZVP//B3LYP/6-31G(d)');
  });
  it('names elements past bismuth in a geometry (polonium 84, uranium 92)', () => {
    const r = readQmOutput(gJob('#p b3lyp/gen', [[84, 0, 0, 0], [92, 0, 0, 2.5]], [' SCF Done:  E(RB3LYP) =  -100.0000000     A.U. after    9 cycles'], true), 'heavy.log')!;
    expect(r.atoms.map((a) => a.el)).toEqual(['Po', 'U']);
  });
});

// ---------------------------------------------------------------- ORCA $new_job

const orcaCoords = (atoms: string[]) => ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------', ...atoms, ''];
const H2O_XYZ = ['  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000'];
const banner = (n: number) => ['', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', `                                         JOB NUMBER  ${n}`, '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', ''];

describe('ORCA outputs of several jobs ($new_job)', () => {
  const head = [
    '                                 * O   R   C   A *',
    '================================================================================',
    '                                       INPUT FILE',
    '================================================================================',
    '|  1> ! B3LYP D3BJ def2-SVP Opt Freq',
    '|  2> * xyz 0 1',
    '|  3> O 0 0 0',
    '|  4> *',
    '|  5> $new_job',
    '|  6> ! DLPNO-CCSD(T) def2-TZVP def2-TZVP/C',
    '|  7> * xyz 0 1',
    '|  8> O 0 0 0',
    '|  9> *',
    '|                                  ****END OF INPUT****',
  ];
  const text = [
    ...head,
    ...orcaCoords(H2O_XYZ),
    'FINAL SINGLE POINT ENERGY       -76.400000000',
    'Total Enthalpy                    ...    -76.380000 Eh',
    'Final Gibbs free energy         ...    -76.390000 Eh',
    ...banner(2),
    ...orcaCoords(H2O_XYZ),
    'FINAL SINGLE POINT ENERGY       -76.330000000',
    '                             ****ORCA TERMINATED NORMALLY****',
  ].join('\n');
  it('the energy and its level from the last job, the free energy from the frequency job, said so', () => {
    const r = readQmOutput(text, 'h2o.out')!;
    expect(r.scf).toBeCloseTo(-76.33, 6);
    // (the DLPNO-CCSD(T) energy plus the B3LYP job's G − E)
    expect(r.free).toBeCloseTo(-76.33 + (-76.39 - -76.4), 9);
    expect(r.theory).toBe('DLPNO-CCSD(T)/def2-TZVP//B3LYP-D3(BJ)/def2-SVP');
    expect(r.note).toMatch(/job 2 .*job 1/);
  });
  it('a later job keeps the earlier job\'s keywords it does not change', () => {
    const r = readQmOutput(text.replace('! DLPNO-CCSD(T) def2-TZVP def2-TZVP/C', '! TightSCF'), 'h2o.out')!;
    expect(r.theory).toBe('B3LYP-D3(BJ)/def2-SVP');
  });
  it('reads the same whether or not the first job has a JOB NUMBER 1 banner of its own', () => {
    // (each job is at the level its banner's number names: job 1 is the frequency job)
    const withFirst = text.replace(head.join('\n'), [...head, ...banner(1)].join('\n'));
    expect(withFirst).toContain('JOB NUMBER  1');
    const r = readQmOutput(withFirst, 'h2o.out')!;
    expect(r.scf).toBeCloseTo(-76.33, 6);
    // (the DLPNO-CCSD(T) energy plus the B3LYP job's G − E)
    expect(r.free).toBeCloseTo(-76.33 + (-76.39 - -76.4), 9);
    expect(r.theory).toBe('DLPNO-CCSD(T)/def2-TZVP//B3LYP-D3(BJ)/def2-SVP');
    expect(r.note).toMatch(/job 2 .*job 1/);
  });
});

describe('the job name from the file name', () => {
  it('takes the name without its folder and its .log/.out ending', () => {
    const log = gJob('#p b3lyp/6-31g(d)', H2O, [' SCF Done:  E(RB3LYP) =  -76.4089533     A.U. after    1 cycles'], true);
    expect(readQmOutput(log, 'ts1.log')!.name).toBe('ts1');
    expect(readQmOutput(log, 'dir/x.log')!.name).toBe('x');
    expect(readQmOutput(log, 'int2.out')!.name).toBe('int2');
  });
});

describe('the 2-D layout molfile of a large geometry', () => {
  it('writes V3000 past 999 atoms, with every atom and bond', () => {
    const atoms = Array.from({ length: 1200 }, (_, k) => ({ el: 'C', x: 1.54 * k, y: 0, z: 0 }));
    const bonds = atoms.slice(1).map((_, k) => ({ i: k, j: k + 1, order: 1, partial: false }));
    const { molblock, index } = skeletonMolfile(atoms, bonds);
    expect(index.length).toBe(1200);
    expect(molblock.split('\n')[3]).toMatch(/V3000$/);
    const g = molfileGraph(molblock)!;
    expect(g.n).toBe(1200);
    expect(g.edges.length).toBe(1199);
    expect(g.edges[1198]).toEqual([1198, 1199]);
  });
  it('keeps V2000 for a small one', () => {
    const { molblock } = skeletonMolfile([{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'O', x: 1.2, y: 0, z: 0 }], [{ i: 0, j: 1, order: 2, partial: false }]);
    expect(molblock.split('\n')[3]).toMatch(/^ {2}2 {2}1 .*V2000$/);
  });
});

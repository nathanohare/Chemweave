// The full code sweep of calculation outputs (coordinators #2582): energies, thermal corrections and geometries of one Gaussian or
// ORCA output that don't belong together. The lines are written as Gaussian 16 and ORCA 6 print them (as in tests/qm-post-hf.test.ts
// and tests/claimed-fixes-qm.test.ts); the energies and coordinates are made up.
import { describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';

type Atom = [number, number, number, number];
const WATER: Atom[] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]];
const stretched = (by: number): Atom[] => WATER.map(([z, x, y, h], i) => [z, x, i ? y * by : y, h]);
const orientation = (atoms: Atom[]) => ['                         Standard orientation:', ' ' + '-'.repeat(69), ' Center     Atomic      Atomic             Coordinates (Angstroms)', ' Number     Number       Type             X           Y           Z', ' ' + '-'.repeat(69),
  ...atoms.map(([z, x, y, h], i) => `${String(i + 1).padStart(7)}${String(z).padStart(11)}           0    ${x.toFixed(6)}    ${y.toFixed(6)}    ${h.toFixed(6)}`), ' ' + '-'.repeat(69)];
const DONE = ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.';
const job = (route: string, body: string[], done = true) => [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.', ' ' + '-'.repeat(70), ` ${route}`, ' ' + '-'.repeat(70), ...body, ...(done ? [DONE] : [])].join('\n');
const scf = (e: string) => ` SCF Done:  E(RB3LYP) =  ${e}     A.U. after    9 cycles`;

describe('a job of a Gaussian log that prints no coordinates', () => {
  const frequencies = job('#p opt freq b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ' Sum of electronic and thermal Enthalpies=           -76.380000', ' Sum of electronic and thermal Free Energies=        -76.390000']);
  const single = (says: string[]) => readQmOutput(`${frequencies}\n${job('#p b3lyp/6-311g(d) nosymm', [...says, scf('-56.5479000')])}`, 'a.log')!;
  it('gets no thermal corrections or geometry of another molecule', () => {
    for (const says of [[' Stoichiometry    H3N'], [' Stoichiometry    D3N'], [' Charge =  0 Multiplicity = 1', ' N                     0.        0.        0.1', ' H  0. 0.94 -0.27', ' H  0.81 -0.47 -0.27', ' H  -0.81 -0.47 -0.27', ''], [' Charge =  0 Multiplicity = 1', ' N                     0.        0.        0.1', ' D  0. 0.94 -0.27', ' D  0.81 -0.47 -0.27', ' T  -0.81 -0.47 -0.27', '']]) {
      const r = single(says);
      expect([r.scf, r.free, r.enthalpy, r.atoms]).toEqual([-56.5479, null, null, []]);
      expect(r.note).toContain('Job 1 of the log is on another molecule: not used.');
    }
    // (only a number of atoms, 4 for the 3 of water: it is the job left out)
    const r = single([' NAtoms=      4 NActive=      4']);
    expect([r.scf, r.atoms.length, r.note]).toEqual([-76.4089533, 3, 'Job 2 of the log is on another molecule: not used.']);
  });
  it('still gets those of the same molecule, and is named when it says nothing of its own', () => {
    const z = ' Charge =  0 Multiplicity = 1';
    for (const says of [[' Stoichiometry    H2O'], [z, ' O', ' H1  1 0.96', ' h2(Iso=2)  1 0.96 2 104.5', ' X  1 1.0 2 90. 3 0.', ' H-Bq  0. 0. 3.', '']]) {
      const r = single(says);
      expect(r.free).toBeCloseTo(-56.5479 + (-76.39 - -76.4089533), 9);
      expect(r.note).not.toContain('neither');
    }
    // (an input whose list can't be read whole names no formula)
    for (const says of [[], [' NAtoms=      3'], [z, ' O  0. 0. 0.', ' 99 what', '']]) {
      const r = single(says);
      expect(r.free).not.toBeNull();
      expect(r.note).toContain('Job 2 of the log gives neither coordinates nor a formula: check that it is on the same molecule.');
    }
  });
  it('is known by the program\'s own stoichiometry, not by a title that has the word', () => {
    const own = [' Stoichiometry    H2O', ' Framework group  C2V[C2(O),SGV(H2)]'];
    for (const title of [' Stoichiometry H3N', ' Stoichiometry Check of the amine', ' Checking the Stoichiometry H3N']) {
      const r = single([' ' + '-'.repeat(20), title, ' ' + '-'.repeat(20), ...own]);
      expect(r.free, title).not.toBeNull();
      expect(r.note, title).not.toContain('another molecule');
    }
    // (ghost atoms are none of it, and a word that is no formula says nothing)
    expect(single([' Stoichiometry    H2OBq2']).free).not.toBeNull();
    expect(single([' Stoichiometry    Unknown']).note).toContain('gives neither coordinates nor a formula');
  });
  it('is named when it takes only the geometry or the imaginary frequencies of another', () => {
    const stopped = job('#p freq b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ' ******    1 imaginary frequencies (negative Signs) ******'], false), plain = job('#p b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533')]);
    for (const first of [stopped, plain]) {
      const r = readQmOutput(`${first}\n${job('#p b3lyp/6-311g(d) nosymm', [scf('-56.5479000')])}`, 'a.log')!;
      expect([r.scf, r.atoms.length]).toEqual([-56.5479, 3]);
      expect(r.note).toContain('Job 2 of the log gives neither coordinates nor a formula: check that it is on the same molecule.');
    }
  });
  it('that stopped before any energy leaves the job before it as it is', () => {
    const r = readQmOutput(`${frequencies}\n${job('#p b3lyp/6-31g(d)', [' Charge =  0 Multiplicity = 1', ' N  0. 0. 0.', ' H  0. 0. 1.', ''], false)}`, 'a.log')!;
    expect([r.scf, r.free, r.atoms.length]).toEqual([-76.4089533, -76.39, 3]);
  });
  it('is read whatever number its formula has', () => {
    expect(single([' Stoichiometry    C999999999999']).free).toBeNull();
  });
});

describe('an optimization that stopped early', () => {
  it('has the geometry its correlated energy is of, not a later step’s (Gaussian)', () => {
    const mp2 = ' E2 =    -0.2645323017D+00 EUMP2 =    -0.76275278793D+02';
    const steps = [...orientation(WATER), scf('-76.0107465'), mp2, ...orientation(stretched(1.1)), scf('-76.0207465')];
    const stopped = readQmOutput(job('#p opt mp2/aug-cc-pvtz', steps, false), 'a.log')!;
    expect([stopped.scf, stopped.atoms[1].y, stopped.unfinished]).toEqual([-76.275278793, 0.757, true]);
    // (and an SCF energy's, where the next step stopped before its own)
    const dft = readQmOutput(job('#p opt b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ...orientation(stretched(1.1))], false), 'a.log')!;
    expect(dft.atoms[1].y).toBe(0.757);
    // (one that finished has the last printed)
    const done = readQmOutput(job('#p opt b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ...orientation(stretched(1.001))]), 'a.log')!;
    expect(done.atoms[1].y).toBeCloseTo(0.7578, 4);
  });
  const coords = (h: string) => ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------', '  O      0.000000    0.000000    0.117000', `  H      0.000000    ${h}   -0.469000`, `  H      0.000000   -${h}   -0.469000`, ''];
  const orca = (input: string[], body: string[]) => ['                                 * O   R   C   A *', ...input.map((l, i) => `|  ${i + 1}> ${l}`), '|  9>                          ****END OF INPUT****', ...body].join('\n');
  it('has the geometry its energy is of (ORCA)', () => {
    const r = readQmOutput(orca(['! B3LYP def2-SVP Opt', '* xyz 0 1', 'O 0 0 0', '*'], [...coords('0.757000'), 'FINAL SINGLE POINT ENERGY       -76.400000000', ...coords('0.800000')]), 'a.out')!;
    expect([r.scf, r.atoms[1].y]).toEqual([-76.4, 0.757]);
  });
  it('of an ORCA input of two jobs has the first one’s level and charge, not the second’s', () => {
    const input = ['! B3LYP def2-SVP Opt', '* xyz 0 1', 'O 0 0 0', '*', '$new_job', '! DLPNO-CCSD(T) def2-TZVP', '* xyz 1 2', 'O 0 0 0', '*'];
    const body = [...coords('0.757000'), 'FINAL SINGLE POINT ENERGY       -76.400000000'];
    const r = readQmOutput(orca(input, body), 'a.out')!;
    expect([r.theory, r.charge, r.multiplicity, r.movesGeometry]).toEqual(['B3LYP/def2-SVP', 0, 1, true]);
    // (one that ran to its end, its banners not found: its energy is the last job's)
    const all = readQmOutput(orca(input, [...body, '                             ****ORCA TERMINATED NORMALLY****']), 'a.out')!;
    expect([all.theory, all.charge]).toEqual(['DLPNO-CCSD(T)/def2-TZVP', 1]);
  });
});

describe('a job with ghost atoms', () => {
  // (a ghost atom has the atomic number 0 in the orientation: Gaussian 16 User's Reference, Counterpoise)
  const ghosts = (atoms: Atom[]): Atom[] => [...atoms, [0, 0, 0, 3]];
  const free = [' Sum of electronic and thermal Enthalpies=           -76.380000', ' Sum of electronic and thermal Free Energies=        -76.390000'];
  const after = (atoms: Atom[], done = true) => readQmOutput(`${job('#p freq b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ...free])}\n${job('#p b3lyp/6-311g(d)', [...orientation(atoms), scf('-76.4500000')], done)}`, 'a.log')!;
  it('is compared by the molecule\'s own atoms', () => {
    for (const done of [true, false]) {
      expect(after(ghosts(WATER), done).free).toBeCloseTo(-76.45 + (-76.39 - -76.4089533), 9);
      // (moved: the frequencies are of another geometry)
      const moved = after(ghosts(stretched(1.2)), done);
      expect([moved.free, moved.enthalpy]).toEqual([null, null]);
      expect(moved.note).toContain('at another geometry');
    }
  });
});

describe('an ORCA output with many job banners', () => {
  it('has the atoms of an input read once', () => {
    const atoms = Array.from({ length: 4000 }, (_, i) => `|  ${i + 3}> ${i % 3 ? 'H' : 'O'} 0 0 ${i}`), banner = (n: number) => `$$$$$$$$$$$$$$$$  JOB NUMBER  ${n} $$$$$$$$$$$$$$`;
    const text = ['                                 * O   R   C   A *', '|  1> ! B3LYP def2-SVP', '|  2> * xyz 0 1', ...atoms, '|  9999> *', ...Array.from({ length: 3000 }, () => banner(1)), 'FINAL SINGLE POINT ENERGY       -76.400000000'].join('\n');
    const from = performance.now();
    expect(readQmOutput(text, 'a.out')?.scf).toBe(-76.4);
    // budget: 12 million lines read again took over 5 s
    expect(performance.now() - from).toBeLessThan(3000);
  });
});

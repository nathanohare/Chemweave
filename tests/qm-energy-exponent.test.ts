// @vitest-environment jsdom
//
// Energies printed with an exponent: Gaussian's semiempirical methods (AM1, PM6, PM7) give their
// energy, a heat of formation in hartree, in exponent form when it is small ("SCF Done:  E(RPM6) =
// -0.950000000000E-01"), and Fortran may write the exponent with D. The lines are in the form
// Gaussian 16 prints them (Foresman and Frisch, "Exploring Chemistry with Electronic Structure
// Methods", 3rd ed., Gaussian Inc., 2015, chapter 4); the numbers are made up for the test, and the
// values checked are the same numbers as written, read with their exponent.

import { describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';

const gaussian = (route: string, body: string[]) => [
  ' Entering Gaussian System, Link 0=g16',
  ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------',
  ` ${route}`,
  ' ----------------------------------------------------------------------',
  ...body,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
].join('\n');

describe('energies written with an exponent', () => {
  it('reads a PM6 job\'s SCF energy with its E exponent', () => {
    const r = readQmOutput(gaussian('#p pm6', [' SCF Done:  E(RPM6) = -0.950000000000E-01 A.U. after   12 cycles']), 'benzene.log')!;
    expect(r.scf).toBeCloseTo(-0.095, 12);
  });

  it('reads an AM1 job\'s SCF energy with a D exponent', () => {
    const r = readQmOutput(gaussian('#p am1', [' SCF Done:  E(RAM1) =  0.123456789012D-01 A.U. after   10 cycles']), 'benzene.log')!;
    expect(r.scf).toBeCloseTo(0.0123456789012, 14);
  });

  it('reads the thermal enthalpy and free energy with their exponent', () => {
    const r = readQmOutput(gaussian('#p pm7 freq', [
      ' SCF Done:  E(RPM7) = -0.950000000000E-01 A.U. after   12 cycles',
      ' Sum of electronic and thermal Enthalpies=           -0.250000E-01',
      ' Sum of electronic and thermal Free Energies=        -0.600000E-01',
    ]), 'benzene.log')!;
    expect(r.enthalpy).toBeCloseTo(-0.025, 12);
    expect(r.free).toBeCloseTo(-0.06, 12);
  });

  it('still reads an ordinary energy with no exponent', () => {
    const r = readQmOutput(gaussian('#p b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -232.248636270     A.U. after   11 cycles']), 'benzene.log')!;
    expect(r.scf).toBeCloseTo(-232.24863627, 9);
  });

  it('reads ORCA\'s energies with an exponent too', () => {
    const r = readQmOutput([
      '                                 * O   R   C   A *',
      'FINAL SINGLE POINT ENERGY        -0.950000000000E-01',
      'Total Enthalpy                    ...     -0.250000E-01 Eh',
      'Final Gibbs free energy         ...     -0.600000E-01 Eh',
      '                             ****ORCA TERMINATED NORMALLY****',
    ].join('\n'), 'benzene.out')!;
    expect(r.scf).toBeCloseTo(-0.095, 12);
    expect(r.enthalpy).toBeCloseTo(-0.025, 12);
    expect(r.free).toBeCloseTo(-0.06, 12);
  });
});

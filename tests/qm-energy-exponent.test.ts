// @vitest-environment jsdom
//
// Energies printed with an exponent. Gaussian's semiempirical methods (AM1, PM6, PM7) print their
// SCF energy in exponent form ("SCF Done:  E(RPM6) = -0.950000000000E-01"), and Fortran may write
// the exponent with D (as Gaussian's post-SCF lines do: "EUMP2 = -0.76275278793D+02"). These tests
// check the parser, not chemistry: every number here is a made-up parser input, and the value
// checked is the same number as written, read with its exponent. The composite (0 K) lines with an
// exponent are made up too (Gaussian prints them as plain decimals); they show that every energy
// line is read the same way.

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

  it('reads an exponent written in lower case, and a number with no digit before its point', () => {
    expect(readQmOutput(gaussian('#p pm7', [' SCF Done:  E(RPM7) = -0.950000000000d-01 A.U. after   12 cycles']), 'a.log')!.scf).toBeCloseTo(-0.095, 12);
    expect(readQmOutput(gaussian('#p pm7', [' SCF Done:  E(RPM7) = -.950000000000E-01 A.U. after   12 cycles']), 'b.log')!.scf).toBeCloseTo(-0.095, 12);
  });

  it('reads a semiempirical job\'s thermal enthalpy and free energy beside its exponent SCF energy', () => {
    const r = readQmOutput(gaussian('#p pm7 freq', [
      ' SCF Done:  E(RPM7) = -0.950000000000E-01 A.U. after   12 cycles',
      ' Sum of electronic and thermal Enthalpies=           -0.025000',
      ' Sum of electronic and thermal Free Energies=        -0.060000',
    ]), 'benzene.log')!;
    expect(r.scf).toBeCloseTo(-0.095, 12);
    expect(r.enthalpy).toBeCloseTo(-0.025, 12);
    expect(r.free).toBeCloseTo(-0.06, 12);
  });

  it('reads a composite method\'s (0 K), enthalpy and free energy lines with an exponent', () => {
    const r = readQmOutput(gaussian('#p g4', [
      ' SCF Done:  E(RB3LYP) =  -76.4000000     A.U. after   10 cycles',
      ' G4(0 K)=              -0.76382524D+02 G4 Energy=              -0.76379689D+02',
      ' G4 Enthalpy=           -0.76378745D+02 G4 Free Energy=        -0.76400165E+02',
    ]), 'water.log')!;
    expect(r.scf).toBeCloseTo(-76.382524, 9);
    expect(r.enthalpy).toBeCloseTo(-76.378745, 9);
    expect(r.free).toBeCloseTo(-76.400165, 9);
  });

  it('reads a post-SCF line with a lower-case d exponent', () => {
    const r = readQmOutput(gaussian('#p mp2/cc-pvdz', [' SCF Done:  E(RHF) =  -76.0600000     A.U. after    9 cycles', ' E2 =    -0.2645323017d+00 EUMP2 =    -0.76275278793d+02']), 'water.log')!;
    expect(r.scf).toBeCloseTo(-76.275278793, 9);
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

  it('reads no energy from a number too big to hold (an exponent past 308), never an infinite one', () => {
    // (IEEE 754 doubles stop at about 1.8E+308: Number('-1.0E+309') is -Infinity; a made-up input)
    const g = readQmOutput(gaussian('#p pm6', [' SCF Done:  E(RPM6) = -0.100000000000E+310 A.U. after   12 cycles']), 'a.log')!;
    expect(g.scf).toBeNull();
    const o = readQmOutput([
      '                                 * O   R   C   A *',
      'FINAL SINGLE POINT ENERGY        -1.0E+309',
      'Total Enthalpy                    ...     -1.0D+309 Eh',
      '                             ****ORCA TERMINATED NORMALLY****',
    ].join('\n'), 'b.out')!;
    expect(o.scf).toBeNull();
    expect(o.enthalpy).toBeNull();
  });
});

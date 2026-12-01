// Gaussian TD-DFT, TD-HF and CIS jobs (issue 398): the energy of an excited-state job is the total
// energy of its state of interest, which Gaussian prints as "Total Energy, E(TD-HF/TD-DFT) =" after
// the excited states, not the ground state's "SCF Done" energy. The lines are written in the form
// Gaussian 16 prints them (Gaussian 16 User's Reference, the TD and CIS keywords; Foresman and
// Frisch, "Exploring Chemistry with Electronic Structure Methods", 3rd ed., Gaussian Inc., 2015,
// chapter on excited states); the numbers are made up for the test, each different so the right
// one is checked. A route longer than a line is wrapped at a column, each continuation line starting
// with a space, mid-word or at a space (Foresman and Frisch, as above, the route section).

import { describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';

const log = (route: string | string[], body: string[], scf = ' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles') => [
  ' Entering Gaussian System, Link 0=g16',
  ' Gaussian, Inc.  All Rights Reserved.',
  ' ----------------------------------------------------------------------',
  ...(Array.isArray(route) ? route : [route]).map((l) => ` ${l}`),
  ' ----------------------------------------------------------------------',
  scf,
  ...body,
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
].join('\n');

const states = (total: string) => [
  ' Excited State   1:      Singlet-A\"     4.0000 eV  309.96 nm  f=0.0001  <S**2>=0.000',
  '       8 ->  9         0.70000',
  ' This state for optimization and/or second-order correction.',
  ` Total Energy, E(TD-HF/TD-DFT) =  ${total}`,
  ' Copying the excited state density for this state as the 1-particle RhoCI density.',
];

describe('Gaussian excited-state energies', () => {
  it('takes the TD-DFT excited state\'s total energy, not the ground-state SCF energy', () => {
    const r = readQmOutput(log('#p td=(nstates=6,root=1) b3lyp/6-31g(d)', states('-114.353000000')), 'h2co-s1.log')!;
    expect(r.scf).toBeCloseTo(-114.353, 9);
    expect(r.energyFrom).toBe('TD-DFT excited-state');
    expect(r.missing).toBeUndefined();
    expect(r.theory).toBe('TD-B3LYP/6-31G(d)');
  });

  it('takes the last step\'s excited-state energy of a TD optimization and its frequencies', () => {
    const body = [
      ...states('-114.350000000'),
      ' SCF Done:  E(RB3LYP) =  -114.490000000     A.U. after    8 cycles',
      ...states('-114.360000000'),
      ' Sum of electronic and thermal Enthalpies=          -114.330000',
      ' Sum of electronic and thermal Free Energies=       -114.355000',
    ];
    const r = readQmOutput(log('#p opt freq td(root=1) m062x/def2tzvp', body), 'h2co-s1.log')!;
    expect(r.scf).toBeCloseTo(-114.36, 9);
    expect(r.free).toBeCloseTo(-114.355, 6);
  });

  it('reads TDA and TD-HF, and CIS (its own method)', () => {
    expect(readQmOutput(log('#p tda=(nstates=3) pbe0/def2svp', states('-114.340000000')), 'a.log')!.scf).toBeCloseTo(-114.34, 9);
    const hf = readQmOutput(log('#p td hf/6-31g(d)', states('-113.700000000')), 'b.log')!;
    expect(hf.scf).toBeCloseTo(-113.7, 9);
    expect(hf.energyFrom).toBe('TD-HF excited-state');
    const cis = readQmOutput(log('#p cis(nstates=3,root=1)/6-31g(d)', [' Total Energy, E(CIS/TDA) =  -113.650000000'], ' SCF Done:  E(RHF) =  -113.860000000     A.U. after   10 cycles'), 'c.log')!;
    expect(cis.scf).toBeCloseTo(-113.65, 9);
    expect(cis.energyFrom).toBe('CIS excited-state');
  });

  it('says the excited-state energy is missing rather than passing off the ground state\'s', () => {
    const r = readQmOutput(log('#p td=(nstates=6) b3lyp/6-31g(d)', []), 'cut.log')!;
    expect(r.missing).toBe('TD-DFT excited-state');
    expect(r.energyFrom).toBeUndefined();
  });

  it('leaves a ground-state job alone', () => {
    const r = readQmOutput(log('#p opt freq b3lyp/6-31g(d)', []), 'h2co.log')!;
    expect(r.scf).toBeCloseTo(-114.5, 9);
    expect(r.energyFrom).toBeUndefined();
    expect(r.missing).toBeUndefined();
    expect(r.theory).toBe('B3LYP/6-31G(d)');
  });

  it('reads a TD route written with the method first, and a TD keyword after a comma', () => {
    const r = readQmOutput(log('#p b3lyp/6-31g(d) td=(nstates=2)', states('-114.364000000')), 'a.log')!;
    expect(r.scf).toBeCloseTo(-114.364, 9);
    expect(r.theory).toBe('TD-B3LYP/6-31G(d)');
    const c = readQmOutput(log('#p b3lyp/6-31g(d,p),td', states('-114.366000000')), 'b.log')!;
    expect(c.scf).toBeCloseTo(-114.366, 9);
    expect(c.theory).toBe('TD-B3LYP/6-31G(d,p)');
  });

  it('takes the state of interest\'s energy when other excited states come after it', () => {
    const second = [' Excited State   2:      Singlet-A1     5.1000 eV  243.11 nm  f=0.0300  <S**2>=0.000', '       7 ->  9         0.69000'];
    const r = readQmOutput(log('#p td(nstates=3) b3lyp/6-31g(d)', [...states('-114.364000000'), ...second]), 'a.log')!;
    expect(r.scf).toBeCloseTo(-114.364, 9);
  });

  it('finds the TD keyword in a route wrapped over lines', () => {
    // a line ending at a space before td's next keyword (trailing space gone), a td glued after a
    // bracket, after a basis set, and a td keyword at the start of a continuation line
    const routes: string[][] = [
      ['#p opt b3lyp/6-31g(d) td', 'scrf=(smd,solvent=thf)'],
      ['#p opt b3lyp/6-31g(d) scrf=(smd,solvent=thf)', 'td=(nstates=6)'],
      ['#p opt b3lyp/6-31g(d)', 'td(nstates=3)'],
      ['#p opt b3lyp/6-31g(d)', ' td(nstates=3)'],
    ];
    for (const route of routes) {
      const r = readQmOutput(log(route, states('-114.353000000')), 'wrapped.log')!;
      expect(r.scf, route.join('|')).toBeCloseTo(-114.353, 9);
      expect(r.energyFrom, route.join('|')).toBe('TD-DFT excited-state');
      expect(r.theory, route.join('|')).toMatch(/^TD-B3LYP\/6-31G\(d\)(?:, SMD\(THF\))?$/);
    }
  });

  it('reads CIS as a route word before the method, and labels the level CIS', () => {
    const r = readQmOutput(log('#p cis(nstates=2) hf/6-31g(d)', [' Total Energy, E(CIS/TDA) =  -113.912300000'], ' SCF Done:  E(RHF) =  -113.860000000     A.U. after   10 cycles'), 'c.log')!;
    expect(r.scf).toBeCloseTo(-113.9123, 9);
    expect(r.energyFrom).toBe('CIS excited-state');
    expect(r.theory).toBe('CIS/6-31G(d)');
  });

  it('says a CIS(D) energy is missing in each of its spellings, rather than taking a CIS or SCF energy', () => {
    for (const route of ['#p cis(d)/6-31g(d)', '#p cis=(d)/6-31g(d)', '#p cis(nstates=3,d)/6-31g(d)', '#p cis=(nstates=3,d) hf/6-31g(d)']) {
      const r = readQmOutput(log(route, [' Total Energy, E(CIS/TDA) =  -113.650000000'], ' SCF Done:  E(RHF) =  -113.860000000     A.U. after   10 cycles'), 'c.log')!;
      expect(r.missing, route).toBe('CIS(D)');
      expect(r.energyFrom, route).toBeUndefined();
    }
  });

  it('names the TD level only when the excited state\'s energy is taken', () => {
    // a TD double hybrid: the energy read is the ground state's double-hybrid energy, so no TD-
    const dh = readQmOutput(log('#p td b2plyp/6-31g(d)', [' E2(B2PLYP) =    -0.1000000000D+00 E(B2PLYP) =    -0.11460000000D+03']), 'dh.log')!;
    expect(dh.energyFrom).toBe('B2PLYP');
    expect(dh.theory).toBe('B2PLYP/6-31G(d)');
    // the excited state's energy missing: the ground state's SCF energy, at the ground-state level
    const cut = readQmOutput(log('#p td=(nstates=6) b3lyp/6-31g(d)', []), 'cut.log')!;
    expect(cut.theory).toBe('B3LYP/6-31G(d)');
  });

  it('reads TD-HF from an hf route word with no basis set after a slash', () => {
    const r = readQmOutput(log('#p td=(nstates=3) hf', states('-113.700000000')), 'hf.log')!;
    expect(r.energyFrom).toBe('TD-HF excited-state');
  });

  it('takes a TD job\'s excited-state energy after a ground-state opt and freq job, and says so', () => {
    const job = (route: string, body: string[], first: boolean) => [
      ...(first ? [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.'] : []),
      ' ----------------------------------------------------------------------', ` ${route}`,
      ' ----------------------------------------------------------------------',
      ...body, ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    const text = [
      job('#p opt freq b3lyp/6-31g(d)', [' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after   12 cycles', ' Sum of electronic and thermal Enthalpies=          -114.470000', ' Sum of electronic and thermal Free Energies=       -114.495000'], true),
      job('#p td=(nstates=6) b3lyp/6-31g(d) geom=check guess=read', [' SCF Done:  E(RB3LYP) =  -114.500000000     A.U. after    1 cycles', ...states('-114.350000000')], false),
    ].join('\n');
    const r = readQmOutput(text, 'h2co.log')!;
    expect(r.scf).toBeCloseTo(-114.35, 9);
    expect(r.energyFrom).toBe('TD-DFT excited-state');
    expect(r.free).toBeCloseTo(-114.495, 6);
    expect(r.enthalpy).toBeCloseTo(-114.47, 6);
    expect(r.theory).toBe('TD-B3LYP/6-31G(d)//B3LYP/6-31G(d)');
    expect(r.note).toBe('The TD-DFT excited-state energy is from job 2 of the log (TD-B3LYP/6-31G(d)); the enthalpy and free energy are from job 1 (B3LYP/6-31G(d)).');
  });
});

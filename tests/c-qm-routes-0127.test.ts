// Gaussian logs as Gaussian 16 writes them: a route whose method and basis set are two words, and functionals the reader has
// no name for. Made here, line by line; the numbers are only numbers.
import { describe, expect, it } from 'vitest';
import { gaussianTheory, readQmOutput } from '../src/chem/qm-output';

/** A frequency job's log: its route, broken after 70 characters as Gaussian breaks it, and the lines every DFT frequency job prints. */
const freqLog = (route: string, ...more: string[]): string => [
  ' Entering Gaussian System, Link 0=g16', ` ${'-'.repeat(Math.min(70, route.length))}`, ...(route.match(/.{1,70}/g) ?? []).map((l) => ` ${l}`.trimEnd()), ` ${'-'.repeat(Math.min(70, route.length))}`,
  ' Charge =  0 Multiplicity = 1', '                         Standard orientation:', ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)', ' Number     Number       Type             X           Y           Z', ' ---------------------------------------------------------------------',
  '      1          2           0        0.000000    0.000000    0.000000', ' ---------------------------------------------------------------------',
  ' SCF Done:  E(RX) =  -232.227201096     A.U. after    1 cycles', ' DoSCS=F DFT=T ScalE2(SS,OS)=  1.000000  1.000000', ...more,
  ' Harmonic frequencies (cm**-1), IR intensities (KM/Mole)', ' Frequencies --    410.1000               410.2000               620.3000',
  ' Sum of electronic and thermal Enthalpies=             -232.120521', ' Sum of electronic and thermal Free Energies=         -232.153263',
  ' Normal termination of Gaussian 16 at Tue Jan  1 10:00:00 2019.', ''].join('\n');

describe('the free energy of a DFT frequency job', () => {
  it('is read where the method and the basis set are two words', () => {
    for (const pad of Array.from({ length: 24 }, (_, i) => 'x'.repeat(i + 1))) {
      const route = `# opt=(maxcycles=200) freq=noraman title=${pad} m062x def2tzvpp empiricaldispersion=gd3 geom=connectivity`;
      const r = readQmOutput(freqLog(route), 'benzene.log')!;
      expect(r.missing, pad).toBeUndefined();
      expect([r.scf, r.enthalpy, r.free], pad).toEqual([-232.227201096, -232.120521, -232.153263]);
      expect(r.theory, pad).toBe('M06-2X-D3/def2-TZVPP');
    }
    // (a second job of the log, Link1, with a route of its own)
    const two = readQmOutput(freqLog('# b3lyp 6-31g(d) opt') + freqLog(`# opt=(maxcycles=200) freq=noraman title=${'x'.repeat(16)} m062x def2tzvpp geom=check`), 'benzene.log')!;
    expect([two.free, two.theory]).toEqual([-232.153263, 'M06-2X/def2-TZVPP']);
  });
  it('is read for a functional the reader has no name for', () => {
    for (const m of ['bhandhlyp', 'b98', 'pw6b95d3', 'vsxc']) {
      const r = readQmOutput(freqLog(`# opt freq ${m}/6-31g(d)`), 'benzene.log')!;
      expect([r.missing, r.free], m).toEqual([undefined, -232.153263]);
    }
  });
});

describe('a correlated method as a word of its own', () => {
  it('is not its reference, and one that is not read is still said to be missing', () => {
    const cc = readQmOutput(freqLog('# rohf ccsd(t,maxcyc=100) cc-pvtz freq', ' CCSD(T)= -0.23212341577D+03'), 'a.log')!;
    expect([cc.scf, cc.theory]).toEqual([-232.12341577, 'CCSD(T)/cc-pVTZ']);
    for (const m of ['ccd', 'cisd', 'bd(t)', 'eomccsd(nstates=3)', 'bd=t', 'ccd=(maxcycles=100)', 'eomccsd=(nstates=3)']) {
      const r = readQmOutput(freqLog(`# rohf ${m} cc-pvdz freq`, ' E2 =    -0.2645323017D+00 EUMP2 =    -0.23275278793D+03'), 'a.log')!;
      expect([!!r.missing, r.free, r.theory], m).toEqual([true, null, '']);
    }
  });
  it('has its own energy under its own name, wherever the route is broken', () => {
    for (let i = 1; i < 40; i++) {
      const r = readQmOutput(freqLog(`# opt freq=noraman title=${'x'.repeat(i)} mp2 cc-pvtz geom=connectivity`, ' E2 =    -0.2645323017D+00 EUMP2 =    -0.23275278793D+03'), 'a.log')!;
      expect([r.scf, r.energyFrom, r.theory], String(i)).toEqual([-232.75278793, 'MP2', 'MP2/cc-pVTZ']);
    }
  });
  it('is no caption for the energy of its reference', () => {
    // (a job that stopped after the Hartree-Fock step)
    const r = readQmOutput(freqLog('# rohf ccsd(t) cc-pvtz'), 'a.log')!;
    expect([r.missing, r.theory]).toEqual(['CCSD(T)', '']);
    for (const m of ['ccsd = t', 'ccsd =(t)', 'ccsd (t)', 'ccsd= (t,maxcyc=100)']) {
      const t = readQmOutput(freqLog(`# rohf ${m} cc-pvtz`, ' E(CORR)=     -0.23202341577D+03', ' CCSD(T)= -0.23212341577D+03'), 'a.log')!;
      expect([t.theory === '' || t.theory.startsWith('CCSD(T)'), t.energyFrom, t.scf], m).toEqual([true, 'CCSD(T)', -232.12341577]);
    }
  });
});

describe('the level of theory of a Gaussian route', () => {
  it('is read from two words, and is no other keyword', () => {
    expect(gaussianTheory('#p b3lyp 6-311+g(d,p) scrf=(smd,solvent=thf)')).toBe('B3LYP/6-311+G(d,p), SMD(THF)');
    expect(gaussianTheory('# mp2 aug-cc-pvtz opt')).toBe('MP2/aug-cc-pVTZ');
    expect(gaussianTheory('# pm7 opt freq')).toBe('PM7');
    expect(gaussianTheory('# opt freq scan geom=check')).toBe('');
  });
});

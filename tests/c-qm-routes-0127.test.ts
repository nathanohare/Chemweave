// Gaussian logs as Gaussian 16 writes them: a route whose method and basis set are two words, functionals the reader has
// no name for, and functionals' names as papers write them. Made here, line by line; the numbers are only numbers.
import { describe, expect, it } from 'vitest';
import { gaussianTheory, readQmOutput } from '../src/chem/qm-output';

/** A frequency job's log: its route (one or more lines), and the lines every DFT frequency job prints. */
const freqLog = (...route: string[]): string => [
  ' Entering Gaussian System, Link 0=g16', ' ------------------------', ...route.map((l) => ` ${l}`), ' ------------------------',
  ' Charge =  0 Multiplicity = 1', '                         Standard orientation:', ' ---------------------------------------------------------------------',
  ' Center     Atomic      Atomic             Coordinates (Angstroms)', ' Number     Number       Type             X           Y           Z', ' ---------------------------------------------------------------------',
  '      1          2           0        0.000000    0.000000    0.000000', ' ---------------------------------------------------------------------',
  ' SCF Done:  E(RX) =  -232.227201096     A.U. after    1 cycles', ' DoSCS=F DFT=T ScalE2(SS,OS)=  1.000000  1.000000',
  ' Harmonic frequencies (cm**-1), IR intensities (KM/Mole)', ' Frequencies --    410.1000               410.2000               620.3000',
  ' Sum of electronic and thermal Enthalpies=             -232.120521', ' Sum of electronic and thermal Free Energies=         -232.153263',
  ' Normal termination of Gaussian 16 at Tue Jan  1 10:00:00 2019.', ''].join('\n');

describe('the free energy of a DFT frequency job', () => {
  it('is read where the method and the basis set are two words', () => {
    for (const route of [['# opt freq=noraman m062x geom=connectivity def2tzvpp emp', 'iricaldispersion=gd3'], ['#opt=(maxcycles=200) freq def2tzvpp empiricaldispersion=gd3 m0', '62x'], ['# opt freq empiricaldispersion=gd3 m062x', 'def2tzvpp']]) {
      const r = readQmOutput(freqLog(...route), 'benzene.log')!;
      expect(r.missing, route.join('|')).toBeUndefined();
      expect([r.scf, r.enthalpy, r.free], route.join('|')).toEqual([-232.227201096, -232.120521, -232.153263]);
      expect(r.theory, route.join('|')).toBe('M06-2X-D3/def2-TZVPP');
    }
  });
  it('is read for a functional the reader has no name for', () => {
    for (const m of ['bhandhlyp', 'b98', 'pw6b95d3', 'vsxc']) {
      const r = readQmOutput(freqLog(`# opt freq ${m}/6-31g(d)`), 'benzene.log')!;
      expect([r.missing, r.free], m).toEqual([undefined, -232.153263]);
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
  it('has the names papers give the functionals', () => {
    expect(['pbepbe', 'tpsstpss', 'm06hf', 'm052x', 'mn15l', 'hseh1pbe', 'lc-wpbe', 'mpw1pw91', 'ub2plypd3'].map((m) => gaussianTheory(`# ${m}/def2svp`).split('/')[0]))
      .toEqual(['PBE', 'TPSS', 'M06-HF', 'M05-2X', 'MN15-L', 'HSE06', 'LC-ωPBE', 'mPW1PW91', 'B2PLYP-D3']);
  });
});

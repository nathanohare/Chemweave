// Gaussian composite methods: the energies and the method named from the route.

import { expect, it } from 'vitest';
import { gaussianTheory, readQmOutput } from '../src/chem/qm-output';

// Gaussian 16 User's Reference, G3, G4 and CBS Methods keyword entries.
// Composite summary format: Exploring Chemistry with Electronic Structure Methods, 3rd ed. (2015), chs. 6–7.
// The numbers are synthetic markers for which field the parser picked, with no molecule attached.
function gaussianLog(route: string, summary: string[] = []): string {
  return [
    ' Entering Gaussian System',
    ' ----------------------------------------------------------------------',
    ` #p ${route}`,
    ' ----------------------------------------------------------------------',
    ' SCF Done: E(RHF) = -1.0 A.U.',
    ' Sum of electronic and thermal Enthalpies= -2.0',
    ' Sum of electronic and thermal Free Energies= -3.0',
    ...summary,
    ' Normal termination of Gaussian 16',
  ].join('\n');
}

it.each([
  ['G3MP2B3', 'G3MP2B3'],
  ['CBS-4O', 'CBS-4O'],
  ['CBS-4O', 'CBS-4'],
  ['CBS-LQ', 'CBS-Lq'],
])('reads the %s composite energies from a %s summary', (method, banner) => {
  const result = readQmOutput(gaussianLog(method, [
    ` ${banner} (0 K)= -4.0`,
    ` ${banner} Enthalpy= -5.0 ${banner} Free Energy= -6.0`,
  ]));
  expect(result).toMatchObject({
    theory: method,
    energyFrom: `${method} (0 K)`,
    scf: -4,
    enthalpy: -5,
    free: -6,
  });
  expect(result?.missing).toBeUndefined();
});

it('keeps only the SCF fallback when the composite summary is missing', () => {
  expect(readQmOutput(gaussianLog('G3MP2B3'))).toMatchObject({ theory: '', scf: -1, enthalpy: null, free: null, missing: 'G3MP2B3' });
});

it.each([
  ['cbs-q', 'CBS-Q'],
  ['ccsd/cc-pvdz freq', 'CCSD'],
  ['cisd/cc-pvdz freq', 'CISD'],
])('drops the lower-level enthalpy and free energy when the %s energy is missing', (route, method) => {
  // (the log has the frequency job's sums but not the method's own energy)
  expect(readQmOutput(gaussianLog(route))).toMatchObject({ scf: -1, enthalpy: null, free: null, missing: method });
});

it('reads CBS-Q as a composite method', () => {
  expect(readQmOutput(gaussianLog('CBS-Q', [' CBS-Q (0 K)= -4.0', ' CBS-Q Enthalpy= -5.0 CBS-Q Free Energy= -6.0'])))
    .toMatchObject({ theory: 'CBS-Q', energyFrom: 'CBS-Q (0 K)', scf: -4, enthalpy: -5, free: -6 });
});

it.each(['G4,NoSymm', 'NoSymm,G4', 'G4=(NoOpt)'])('labels a Gaussian route containing %s', (route) => {
  expect(gaussianTheory(`#p ${route}`)).toBe('G4');
  expect(readQmOutput(gaussianLog(route, [' G4(0 K)= -4.0']))).toMatchObject({ theory: 'G4', scf: -4, energyFrom: 'G4 (0 K)' });
});

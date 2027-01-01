// @vitest-environment jsdom
//
// What a spectrum's file is taken for by its name: a nucleus written the other way round ("C13") or by its
// element, and a measurement that is no NMR spectrum, were all taken for a ¹H NMR spectrum and printed so.
// File names are made up. The nuclei are IUPAC's (Pure Appl. Chem. 2001, 73, 1795–1818).

import { describe, expect, it } from 'vitest';
import { guessSpectrum } from '../src/ui/si-mode';
import { nmrNucleus } from '../src/si/spectra';

const guesses = (list: Record<string, string>) => { for (const [name, want] of Object.entries(list)) expect(guessSpectrum(name), name).toBe(want); };

describe('the type a spectrum file gets from its name', () => {
  it('reads a nucleus with its mass number after it, or named by its element', () => {
    guesses({ '3a_C13.pdf': '13C', '3a-C-13.pdf': '13C', '3a F19.pdf': '19F', '3a_P31.pdf': '31P', 'C13 NMR 3a.pdf': '13C', '3a_B11 NMR.pdf': '11B', '3a_Si29.pdf': 'Other NMR',
      '3a CNMR.pdf': '13C', '3a_C-NMR.pdf': '13C', '3a_F NMR.pdf': '19F', '3a HNMR.pdf': '1H', '3a_carbon.pdf': '13C', '3a carbon NMR.pdf': '13C', '3a_phosphorus.pdf': '31P', '3a_DEPT135.pdf': '13C' });
    expect(nmrNucleus({ type: 'Other NMR', file: '3a_Si29.pdf' })).toBe('29Si');
  });
  it('takes no mass spectrum or other measurement for a proton spectrum', () => {
    guesses({ '3a_HRMS.pdf': 'Other', '3a_LC-MS.pdf': 'Other', '3a_LCMS.pdf': 'Other', '3a_MS.pdf': 'Other', '3a_UV-vis.pdf': 'Other', '3a_FTIR.pdf': 'IR' });
  });
  it('leaves compounds’ numbers, wells and formulas as they were', () => {
    guesses({ 'C13.pdf': '1H', 'SI_C13.pdf': '1H', 'plate2_B11.pdf': '1H', '3c NMR.pdf': '1H', '3C NMR.pdf': '1H', 'C13H10O 3a.pdf': '1H', '3a_carbonate.pdf': '1H', 'MS-1-45.pdf': '1H', 'MS-1-45_13C.pdf': '13C', '3a_1H_C13.pdf': '1H', '3a spectrum.pdf': '1H', '3a_proton.pdf': '1H', '3a_HSQC.pdf': '2D NMR' });
  });
});

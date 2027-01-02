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
    guesses({ '3a_C13.pdf': '13C', '3a-C-13.pdf': '13C', '3a F19.pdf': '19F', 'ABC-2-45_P31.pdf': '31P', 'C13 NMR 3a.pdf': '13C', '3a_C13NMR.pdf': '13C', '3a_B11 NMR.pdf': '11B', '3a_Si29.pdf': 'Other NMR', '3a_tin NMR.pdf': 'Other NMR',
      '3a CNMR.pdf': '13C', '3a_cnmr.pdf': '13C', '3a_C-NMR.pdf': '13C', '3a_F NMR.pdf': '19F', '3a HNMR.pdf': '1H', '3a_carbon.pdf': '13C', '3a carbon NMR.pdf': '13C', 'S12_phosphorus.pdf': '31P', '3a_DEPT135.pdf': '13C', '3a_DEPTQ.pdf': '13C' });
    expect(nmrNucleus({ type: 'Other NMR', file: '3a_Si29.pdf' })).toBe('29Si');
  });
  it('takes no mass spectrum or other measurement for a proton spectrum', () => {
    guesses({ '3a_HRMS.pdf': 'Other', 'HRMS_3a.pdf': 'Other', '3a_HRESIMS.pdf': 'Other', '3a_LC-MS.pdf': 'Other', '3a_LCMS.pdf': 'Other', '3a_MS.PDF': 'Other', '3a_UV-vis.pdf': 'Other', '3a_FTIR.pdf': 'IR' });
  });
  it('reads what stands after a compound’s number that looks like a nucleus, before a decoupled one and a second file’s number', () => {
    guesses({ '1h_HRMS.pdf': 'Other', '1h_C13.pdf': '13C', '11b_HRMS.pdf': 'Other', '11b_C13.pdf': '13C', '1h_F19.pdf': '19F', '1h_FTIR.pdf': 'IR', '3a_P31{1H} NMR.pdf': '31P', '3a_C13{1H} NMR.pdf': '13C', '3a_C13{1H}.pdf': '13C', '3a_C13 (2).pdf': '13C', '3a_HRMS (2).pdf': 'Other', '3a_carbon(3).pdf': '13C',
      '1h.pdf': '1H', '11b.pdf': '11B', '1h_1H.pdf': '1H', '1h_13C.pdf': '13C', '3a_13C{1H}.pdf': '13C', '3a_{1H}13C.pdf': '13C', '3a_1H (2).pdf': '1H' });
    expect(nmrNucleus({ type: 'Other NMR', file: '2h_Si29 (2).pdf' })).toBe('29Si');
  });
  it('leaves what may be a compound’s letter, a fraction, a reagent, a treatment or initials as it was', () => {
    for (const name of ['C13.pdf', 'SI_C13.pdf', 'plate2_B11.pdf', 'col2_F19.pdf', '3a_F19-23.pdf', '3a_F19_column.pdf', '3c NMR.pdf', '3C NMR.pdf', 'isomer B NMR.pdf', 'Compound_C_NMR.pdf', 'Vitamin C NMR.pdf', 'SI_NMR_3a.pdf', 'NMR_3a.pdf', '3a_NMR.pdf', '3a_H2.pdf', '3a_D2.pdf',
      'C13H10O 3a.pdf', '3a_carbonate.pdf', '3a_boron_enolate.pdf', 'boron_ester_3a_proton.pdf', '3a_Pd_on_carbon_proton.pdf', '3a_activated_carbon.pdf', '3a_after_UV.pdf', '3a_LCMS_purified.pdf', 'MS-1-45.pdf', 'jdoe_MS.pdf', 'EPR-1-45.pdf', '3a_1H_C13.pdf', '3a spectrum.pdf', '3a_proton.pdf']) expect(guessSpectrum(name), name).toBe('1H');
    guesses({ 'MS-1-45_13C.pdf': '13C', '3a_HSQC.pdf': '2D NMR' });
  });
});

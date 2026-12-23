// @vitest-environment jsdom
//
// The charge of a complex ion over an arrow told from the 2 of a metal dimer (coordinators #1976).
//
// Outside facts used: the ions and their charges, and the dimers, are those of N. G. Connelly et al., Nomenclature of Inorganic
// Chemistry (IUPAC Recommendations 2005), IR-9, and N. N. Greenwood, A. Earnshaw, Chemistry of the Elements, 2nd edition, 1997:
// cyano complexes of Fe, Co and Pt, oxalato complexes of Pt and Cr, and the chloro-bridged dimers of Rh, Ir, Ru and Pd. The
// others are written as examples of how such a formula is typed.

import { describe, expect, it } from 'vitest';
import { textRuns } from '../src/chem/arrow-text';

/** A text typed over an arrow: a lowered run after _ and a raised one after ^. */
const shown = (text: string) => textRuns(text).map((r) => (r.sub ? `_${r.text}` : r.sup ? `^${r.text}` : r.text)).join('|');
const AFTER = ['', ' in MeOH', ', 25 °C', ' (aq)'];

describe('a bracket with a number and a minus over an arrow', () => {
  it('is a charge for a complex with cyanide, oxalate or other ligands of ions', () => {
    for (const ion of ['[PtCl2(C2O4)]2-', '[Pt(CN)4Cl2]2-', '[Fe(CN)5Cl]3-', '[Co(CN)5I]3-', '[Co(NCS)2Cl2]2-', '[Fe(CN)5(OH)]3-', '[Cr(C2O4)2(OH)2]3-', '[IrCl(CN)5]3-', '[Cp2TiCl2]2-', '[CpFe(CN)2]2-', '[C5H5]2-', '[PtCl2Br2]2-', '[Pt(OH)2Cl4]2-', '[TiCl2F4]2-', '[PtCl2(NO2)2]2-', '[PtCl2(N3)2]2-', '[PtCl2(SO3)2]2-', '[PtCl2(F)2]2-', '[TiCl2(F)4]2-'])
      for (const after of AFTER) expect(shown(ion + after), ion + after).toContain(`]|^${ion.slice(-2)}`);
  });

  it('is still a count for a metal dimer', () => {
    for (const dimer of ['[Rh(cod)Cl]', '[Rh(CO)2Cl]', '[Rh(C2H4)2Cl]', '[Rh(PF3)2Cl]', '[Ir(cod)(OMe)]', '[Ir(cod)(OH)]', '[Ir(ppy)2Cl]', '[Cp2TiCl]', '[CpFe(CO)2]', '[Pd(C3H5)Cl]', '[Pd(OAc)2]', '[PdCl2(PPh3)]', '[PdCl2(NCMe)]', '[TiCl2(OiPr)2]', '[Pd(C6F5)(PPh3)Cl]', '[Rh(C6F5)2Cl]', '[Pd(PPh3)Cl(SCN)]', '[Pd(IPr)Cl2]', '[Pd(ICy)Cl2]', '[Pd(ICy)(CN)Cl2]', '[NPCl2]'])
      for (const after of AFTER) {
        // (a dash straight after the number, as before a ligand's name)
        const got = shown(`${dimer}2-${after}`);
        expect(got, dimer + after).toContain(']|_2|-');
        expect(got, dimer + after).not.toContain('^');
      }
  });
});

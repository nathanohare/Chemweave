// A formula in text that starts with a count of R groups, R3SiCl or R2NH, has the count lowered and not raised as a numbered group's
// (R²OH). Whether it is a count follows from the atom's plain number of bonds (IUPAC Red Book 2005, ch. IR-6 and IR-7, the parent hydrides;
// Gold Book, "onium ions").
import { describe, expect, it } from 'vitest';
import { rNumberDigits } from '../src/chem/r-numbers';
import { formulaParts } from '../src/richtext';

const shown = (t: string): string => formulaParts(t).map((p) => (p.pos === 'sup' ? `^${p.text}` : p.pos === 'sub' ? `_${p.text}` : p.text)).join('');

describe('the number after an R that starts a formula', () => {
  it('is lowered where it counts the groups', () => {
    for (const [t, want] of [['R3SiCl', 'R_3SiCl'], ['R2NH', 'R_2NH'], ['R3N', 'R_3N'], ['R3P', 'R_3P'], ['R2C=O', 'R_2C=O'], ['R3COH', 'R_3COH'], ['R2CHOH', 'R_2CHOH'], ['R2S', 'R_2S'], ['R2BCl', 'R_2BCl'], ['R2Zn', 'R_2Zn'], ['R2CuLi', 'R_2CuLi'], ['R2SiCl2', 'R_2SiCl_2'], ['R3P=O', 'R_3P=O'], ['R2SO2', 'R_2SO_2'],
      ['R4N+', 'R_4N^+'], ['R4NBr', 'R_4NBr'], ['R3O+', 'R_3O^+'], ['R1, R2C=O', 'R^1, R_2C=O']]) expect(shown(t), t).toBe(want);
  });
  it('stays raised where it names a group', () => {
    for (const t of ['R2OH', 'R3OH', 'R2NH2', 'R2SH', 'R2MgBr', 'R2CO2H', 'R2CHO', 'R2COCl', 'R2CN', 'R2CH2Br', 'R3CH2NH2', 'R2NHBoc', 'R2NMe2', 'R2B(OH)2', 'R2SO2Cl', 'R2SO3H', 'R2X', 'R2Br', 'R2Li', 'R2OMe', 'R4NH2', 'R2 = Me', 'R2-R4 = H', 'R2 and R3', 'R1R2NH', 'R2NR1']) expect(rNumberDigits(t, true)[0], t).toBe(1);
  });
});

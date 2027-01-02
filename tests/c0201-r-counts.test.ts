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
      ['R4N+', 'R_4N^+'], ['R4NBr', 'R_4NBr'], ['R3O+', 'R_3O^+'], ['R3N + RX → R4N+ X-', 'R_3N + RX → R_4N^+ X^-'], ['R2NPiv', 'R_2NPiv'], ['R2NAllyl', 'R_2NAllyl'], ['R3P·BH3', 'R_3P·BH_3'], ['R3N-BH3', 'R_3N-BH_3'], ['[R4N]+', '[R_4N]^+'], ['R3N, R2NH', 'R_3N, R_2NH']]) expect(shown(t), t).toBe(want);
  });
  it('stays raised where it names a group', () => {
    for (const t of ['R2OH', 'R3OH', 'R2NH2', 'R2SH', 'R2MgBr', 'R2CO2H', 'R2CHO', 'R2COCl', 'R2CN', 'R2CH2Br', 'R3CH2NH2', 'R2NHBoc', 'R2NMe2', 'R2B(OH)2', 'R2SO2Cl', 'R2SO3H', 'R2X', 'R2Br', 'R2Li', 'R2OMe', 'R4NH2', 'R2 = Me', 'R2-R4 = H', 'R2 and R3', 'R1R2NH', 'R2NR1']) expect(rNumberDigits(t, true)[0], t).toBe(1);
  });
  it('stays raised in a list of groups with their values', () => {
    for (const [t, want] of [['R1O, R2O = OMe', 'R^1O, R^2O = OMe'], ['R1O/R2O', 'R^1O/R^2O'], ['R2O = OBn', 'R^2O = OBn'], ['R1S, R2S = alkyl', 'R^1S, R^2S = alkyl'], ['R2CO = Ac, Bz', 'R^2CO = Ac, Bz'], ['R1SO2, R2SO2 = Ts, Ms', 'R^1SO_2, R^2SO_2 = Ts, Ms']]) expect(shown(t), t).toBe(want);
  });
  it('stays raised where the same text names another group, or this one', () => {
    for (const [t, want] of [['(R2O)2P(=O)R1', '(R^2O)_2P(=O)R^1'], ['(R2O)2PCl', '(R^2O)_2PCl'], ['X = R2O, R2S, R2NH (R2 = Me)', 'X = R^2O, R^2S, R^2NH (R^2 = Me)'], ['R1, R2C=O', 'R^1, R^2C=O'], ['R3SiCl, R1OH', 'R^3SiCl, R^1OH']]) expect(shown(t), t).toBe(want);
  });
  it('is read fast in a long text', () => {
    // budget: 2 s for 50,000 characters, 30 ms when written
    const t0 = performance.now();
    for (const t of ['R2O ', 'R2', 'R2NH, ', 'R2CH2']) rNumberDigits(t.repeat(50000 / t.length), true);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

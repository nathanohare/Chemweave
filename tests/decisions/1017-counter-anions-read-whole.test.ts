// Decision (#1017, after #1016): in an HRMS adduct, a counter-anion written by its usual short name
// is read whole: OTs is tosylate, never O + Ts; AcO is acetate, never actinium; OTf, NTf2 likewise.
// A loss of one counts as charge −1 when no charge is written. Formulas from the names' textbook
// structures (tosylate C7H7SO3⁻, acetate C2H3O2⁻, triflate CF3SO3⁻).
import { describe, expect, it } from 'vitest';
import { formulaMass, parseAdduct } from '../../src/chem/hrms';

describe('decision: counter-anions in adducts are read whole (#1017)', () => {
  it('reads OTs, OTf and AcO as one group each', () => {
    for (const [text, formula] of [['[M-OTs]+', 'C7H7SO3'], ['[M-OTf]+', 'CF3SO3'], ['[M+AcO]-', 'C2H3O2']] as const) {
      const a = parseAdduct(text);
      // one part, weighed as the whole group's formula (the same reader weighs both)
      expect(a.parts, text).toHaveLength(1);
      expect(a.parts[0].count, text).toBe(1);
      expect(a.parts[0].mass, text).toBeCloseTo(formulaMass(formula)!, 6);
    }
  });

  it('a counter-anion loss with no charge written is +1', () => {
    expect(parseAdduct('M-OTf').z).toBe(1);
  });
});

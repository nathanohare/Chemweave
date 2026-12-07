// Decision (#1017, after #1016): in an HRMS adduct, a counter-anion written by its usual short name
// is read whole: OTs is tosylate, never O + Ts; AcO is acetate, never actinium; OTf, NTf2 likewise.
// Losing one, with no charge written, leaves the ion +1. Formulas from the names' textbook
// structures (tosylate C7H7SO3⁻, acetate C2H3O2⁻, triflate CF3SO3⁻); monoisotopic masses summed from
// the atomic masses of 1H 1.00782503207, 12C 12, 16O 15.99491461956, 19F 18.99840322 and
// 32S 31.97207100 (Wang et al., "The AME2020 atomic mass evaluation", Chinese Phys. C 2021, 45, 030003).
import { describe, expect, it } from 'vitest';
import { parseAdduct } from '../../src/chem/hrms';

describe('decision: counter-anions in adducts are read whole (#1017)', () => {
  it('reads OTs, OTf and AcO as one group each', () => {
    // C7H7SO3 = 7 × 12 + 7 × 1.00782503207 + 31.97207100 + 3 × 15.99491461956 = 171.01159008
    // CF3SO3 = 12 + 3 × 18.99840322 + 31.97207100 + 3 × 15.99491461956 = 148.95202452
    // C2H3O2 = 2 × 12 + 3 × 1.00782503207 + 2 × 15.99491461956 = 59.01330434
    for (const [text, mass] of [['[M-OTs]+', 171.01159008], ['[M-OTf]+', 148.95202452], ['[M+AcO]-', 59.01330434]] as const) {
      const a = parseAdduct(text);
      // one part, weighing the whole group (O + Ts or Ac + O would weigh something else)
      expect(a.parts, text).toHaveLength(1);
      expect(a.parts[0].count, text).toBe(1);
      expect(a.parts[0].mass, text).toBeCloseTo(mass, 4);
    }
  });

  it('a counter-anion loss with no charge written is +1', () => {
    expect(parseAdduct('M-OTf').z).toBe(1);
  });
});

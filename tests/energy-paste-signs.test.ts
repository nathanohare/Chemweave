// The Energy Diagram window's paste checks read a number's sign with a character class listing plus,
// hyphen, minus sign and en dash. Written as the range "+-−" it also matched letters and punctuation
// (CodeQL "overly permissive regular expression range"), so text such as "A1" counted as a number.
import { describe, it, expect } from 'vitest';
import { isDecimalCommaNumber, looksNumeric } from '../src/ui/energy-dialog';

describe('Energy Diagram paste: signs', () => {
  it('accepts a plus, hyphen, minus sign or en dash in front of a number', () => {
    for (const sign of ['+', '-', '−', '–', '']) {
      expect(looksNumeric(`${sign}12.5`)).toBe(true);
      expect(isDecimalCommaNumber(`${sign}1,5`)).toBe(true);
    }
  });

  it('does not accept letters or other punctuation in the sign position', () => {
    for (const ch of ['A', 'x', '/', '=', '@', '•']) {
      expect(looksNumeric(`${ch}1`)).toBe(false);
      expect(isDecimalCommaNumber(`${ch}1,5`)).toBe(false);
    }
  });
});

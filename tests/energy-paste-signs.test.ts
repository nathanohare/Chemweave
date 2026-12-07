// The Energy Diagram window splits a pasted line without tabs at its commas when some part is a number
// ("A1,5" is the name A1 and the energy 5), but keeps a number with a decimal comma ("-1,5") whole.
// The check for a signed decimal-comma number listed its signs as the range "+-−", which also matched
// letters and punctuation (CodeQL "overly permissive regular expression range"), so "A1,5" was kept as
// one cell instead of being split into a name and an energy.
import { describe, it, expect } from 'vitest';
import { isDecimalCommaNumber, looksNumeric, splitPasteLine } from '../src/ui/energy-dialog';

describe('Energy Diagram paste: signs', () => {
  it('accepts a plus, hyphen, minus sign or en dash in front of a number', () => {
    for (const sign of ['+', '-', '−', '–', '']) {
      expect(looksNumeric(`${sign}12.5`)).toBe(true);
      expect(isDecimalCommaNumber(`${sign}1,5`)).toBe(true);
      expect(splitPasteLine(`${sign}1,5`)).toEqual([`${sign}1,5`]);
    }
  });

  it('does not accept letters or other punctuation in the sign position', () => {
    for (const ch of ['A', 'x', '/', '=', '@', '•']) {
      expect(looksNumeric(`${ch}1`)).toBe(false);
      expect(isDecimalCommaNumber(`${ch}1,5`)).toBe(false);
    }
  });

  it('splits a name and an energy written with a comma into two cells', () => {
    expect(splitPasteLine('A1,5')).toEqual(['A1', '5']);
    expect(splitPasteLine('TS1, -3.2')).toEqual(['TS1', '-3.2']);
    expect(splitPasteLine('x1,5')).toEqual(['x1', '5']);
  });

  it('splits tab-separated lines at the tabs', () => {
    expect(splitPasteLine('SM\t0.0')).toEqual(['SM', '0.0']);
  });
});

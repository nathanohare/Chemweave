// A lowered count after an ion's brackets, [C60]₂+, is how many of it, not the charge.
import { describe, expect, it } from 'vitest';
import { parseMFormulaAndCharge } from '../src/si/chem';
import { newCompound, parseData, parseHrms } from '../src/si/si-import';
import { newPara, paraText, R } from '../src/si/si-import-read';

// Masses: ¹²C is exactly 12 (IUPAC), the electron 0.000549 (NIST CODATA), so the C120 cation is 120 × 12 − 0.000549 =
// 1439.9995. Fullerene C60: PubChem CID 123591. Cyclooctadiene (COD) is C8H12: NIST Chemistry WebBook.
const ion = (s: string): string => parseHrms(`HRMS (ESI) m/z calcd ${s}`)[2];
const stored = (s: string) => {
  const c = newCompound('1', 'Example');
  parseData(s, c);
  return c.values.hrms;
};

describe('HRMS: a lowered count after brackets', () => {
  it('counts the dimer and keeps the charge printed', () => {
    for (const s of ['[C60]₂+', '[C60]₂⁺', '{C60}₂+', '(C60)₂+', '[{C60}₂]+', '[[C60]₂]+', '[C60]₂ +']) expect(ion(`for ${s} 1439.9995`), s).toBe('C120+');
    expect(ion('for [C60]₂− 1440.0005')).toBe('C120−');
    for (const s of ['[C60]₂²+', '[C60]₂2+', '{C60}₂²⁺']) expect(ion(`for ${s} 719.9995`), s).toBe('C120²+');
    expect(ion('for [C60]₂•+ 1439.9995')).toBe('C120+');
    expect(ion('for {Rh(COD)Cl}₂⁺ 491.9')).toBe('Rh2C16H24Cl2+');
    expect(ion('for [Rh(COD)Cl]₂+ 491.9')).toBe('Rh2C16H24Cl2+');
  });
  it('stores the formula and the calculated mass', () => {
    const c = newCompound('1', 'Example');
    // (no source needed: 120 × 12, how the unit of mass is defined, less an electron, 0.00055)
    parseData('HRMS (ESI) m/z: calcd for [C60]₂+ 1439.9995; found 1439.9991.', c);
    expect(c.values.hrms).toMatchObject({ adduct: '[M]+', formula: 'C120' });
    expect(c.hrms_calcd).toBe('1439.9995');
  });
  it('counts a neutral multimer, with no charge after the count', () => {
    for (const s of ['[C60]₂', '(C60)₂', '{C60}₂', '[{C60}₂]']) {
      for (const after of [' 1439.9995', ': 1439.9995', ', found 1439.9991', ' found 1439.9991', ' [M]+ 1439.9995']) expect(ion(`for ${s}${after}`), s + after).toBe('C120');
    }
    expect(stored('HRMS (ESI) m/z: [M]+ calcd for [C60]₂ 1439.9995; found 1439.9991.')).toMatchObject({ adduct: '[M]+', formula: 'C120' });
    expect(stored('HRMS (EI) m/z: calcd for [C60]₂ 1440.0000; found 1439.9991.')).toMatchObject({ formula: 'C120' });
    expect(ion('for [Rh(COD)Cl]₂ 491.9366')).toBe('Rh2C16H24Cl2');
    // (an adduct's letter after a space goes on: not counted as a neutral)
    expect(ion('for [C10H12O2]₂ Na+ 351.1567')).toBe('C10H12O2');
  });
  it('counts the group in a formula typed for M', () => {
    const m = (s: string) => { const [counts, charge] = parseMFormulaAndCharge(s); return [Object.fromEntries(counts), charge]; };
    expect(m('[C60]₂+')).toEqual([{ C: 120 }, 1]);
    expect(m('[C60]₂−')).toEqual([{ C: 120 }, -1]);
    expect(m('[C10H16N2]₂+')).toEqual([{ C: 20, H: 32, N: 4 }, 1]);
    for (const s of ['[C60]₂2+', '[C60]₂++', '[C60]₂²⁺', '[C60]₂ 2+']) expect(m(s), s).toEqual([{ C: 120 }, 2]);
    expect(m('[C60]2+')).toEqual([{ C: 60 }, 2]);
  });
  it('leaves a charge on the line, and a count with no formula to count, as they were', () => {
    expect(ion('for [C60]2+ 360.0000')).toBe('C60²+');
    expect(ion('for [C60]²+ 360.0000')).toBe('C60²+');
    // (a group that isn't known: no formula, never a charge of 2)
    expect(ion('for [C10H12(Unknown)]₂+ 500.0000')).toBe('');
    // (an adduct after the count is not a charge)
    expect(ion('for [C10H12O2]₂Na+ 351.1567')).toBe('C10H12O2');
  });
  it('takes a lowered number as the charge where the m/z printed says so', () => {
    // (hexacyanoferrate FeC6N6, m/z 52.99 as its 4− ion: IUPAC atomic masses)
    expect(stored('HRMS (ESI) m/z: found 52.9880, calcd for [Fe(CN)₆]₄−.')).toMatchObject({ adduct: '[M]4−' });
    expect(ion('for [C60]₂+ 360.0000')).toBe('C60²+');
  });
  it('reads a subscript of a Word or PDF file as a count too', () => {
    const text = paraText(newPara([R('HRMS (ESI) m/z: calcd for [C60]'), R('2', false, false, 'sub'), R('+', false, false, 'super'), R(' 1439.9995; found 1439.9991.')]));
    expect(stored(text)).toMatchObject({ adduct: '[M]+', formula: 'C120' });
    // (a subscript that no charge follows is read as before, a name's hyphen too)
    expect(paraText(newPara([R('3,4-(OMe)'), R('2', false, false, 'sub'), R('-phenyl')]))).toBe('3,4-(OMe)2-phenyl');
    expect(paraText(newPara([R('[Rh(cod)Cl]'), R('2', false, false, 'sub'), R(' (5 mg)')]))).toBe('[Rh(cod)Cl]2 (5 mg)');
  });
  it('keeps a subscript only after "calcd", where the HRMS reader needs it', () => {
    const two = R('2', false, false, 'sub');
    const neutral = paraText(newPara([R('HRMS (ESI) m/z: [M]+ calcd for [C60]'), two, R(' 1439.9995; found 1439.9991.')]));
    expect(stored(neutral)).toMatchObject({ formula: 'C120' });
    for (const [before, after] of [['[Rh(cod)Cl]', ' – dimer (2a)'], ['Reaction of [Cp*Mo(CO)3]', ' + PPh3 (4)'], ['N(CH3)', ' – ), 2.1'], ['[M]', '+'],
      ['Anal. Calcd for [Rh(cod)Cl]', ': C, 38.97']]) expect(paraText(newPara([R(before), two, R(after)])), before).toBe(`${before}2${after}`);
  });
  it('a thousand lines take time in step with their number', () => {
    const lines = 'calcd for [C60]₂+ 1439.9995 '.repeat(1000);
    const t = Date.now();
    parseHrms(lines);
    paraText(newPara(Array.from({ length: 1000 }, () => [R('calcd for [C60]'), R('2', false, false, 'sub'), R('+ ', false, false, 'super')]).flat()));
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

it('leaves the brackets of an adduct of two molecules to the adduct', () => {
  // (aspirin, C9H8O4, PubChem CID 2244: monoisotopic mass 180.0423; 2 × 180.0423 + Na 22.9898 − 0.0005 = 383.0738)
  for (const f of ['[C9H8O4]₂ + Na', '(C9H8O4)₂Na+', '[C9H8O4]₂Na+']) {
    const c = newCompound('1', 'Example');
    parseData(`HRMS (ESI) m/z: [2M+Na]+ calcd for ${f} 383.0737; found 383.0730.`, c);
    expect(c.values.hrms, f).toMatchObject({ adduct: '[2M+Na]+', formula: 'C9H8O4' });
  }
});
it('reads a long text of brackets in a moment', () => {
  const start = performance.now();
  for (const t of ['[]'.repeat(3000) + '₂', '['.repeat(3000) + ']₂'.repeat(3000), '[C60]₂'.repeat(3000) + 'x']) expect(() => parseMFormulaAndCharge(t)).toThrow();
  parseHrms(`HRMS calcd for ${'[C60]₂'.repeat(3000)} 1`);
  expect(performance.now() - start).toBeLessThan(3000);
});

it('counts a group with a charge of its own printed after it', () => {
  // (no source needed: 120 × 12 less four electrons, by four, is 359.9995)
  const c = newCompound('1', 'Example');
  parseData('HRMS (ESI) m/z calcd for [C60]₂⁴⁺ 359.9995; found 359.9990.', c);
  expect(c.values.hrms).toMatchObject({ adduct: '[M]4+', formula: 'C120⁴⁺' });
});
it('reads thousands of lowered numbers in one paragraph in a moment', () => {
  const runs = Array.from({ length: 20000 }, () => [R('calcd for [C60]'), { ...R('2'), valign: 'sub' as const }, R('+ 1; ')]).flat();
  const start = performance.now();
  expect(paraText(newPara(runs)).length).toBeGreaterThan(20000);
  expect(performance.now() - start).toBeLessThan(2000);
});

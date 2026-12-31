// Import SI: what is said after a melting point and other values is kept as text, not dropped.
// no source needed: the values are only typed in; what is checked is the words after them
import { describe, expect, it } from 'vitest';
import { newCompound, parseData } from '../src/si/si-import';

const read = (text: string) => { const c = newCompound('1', 'Example', {}); parseData(text, c); return c; };

describe('text after a value in Import SI', () => {
  it.each([
    ['mp 120 °C, 10:1 dr. The minor isomer decomposes.', '120', ['10:1 dr. The minor isomer decomposes.']],
    ['mp 120 °C, stored cold.', '120', ['stored cold.']],
    ['mp 120 °C. The compound is unstable.', '120', ['The compound is unstable.']],
    ['mp 120–122 °C dec.', '120–122', ['dec.']],
    ['mp 120 °C (EtOAc) with decomposition', '120', ['with decomposition']],
    ['mp 120 °C (EtOAc), lit. 119 °C.', '120', ['lit. 119 °C.']],
    // (nothing after it, nothing kept: its unit in another writing, a citation's number and the next value's first words are none)
    ['mp 120–122 oC.', '120–122', []],
    ['mp 120–122 ºC.', '120–122', []],
    ['mp 120–122 deg C; Rf 0.3 (EtOAc).', '120–122', []],
    ['mp 120 °C.5', '120', []],
    ['mp 120 °C. The enantiomeric excess was determined to be 94%.', '120', []],
    ['mp 120 °C. Specific rotation [α]D20 +12.3 (c 1.0, CHCl3).', '120', []],
    ['mp 120–122 °C.', '120–122', []],
    ['mp 120 °C; Rf 0.3 (EtOAc).', '120', []],
  ])('is kept after a melting point: %s', (text, mp, left) => {
    const c = read(text);
    expect(c.values.mp?.value).toBe(mp);
    expect(c.unrecognised).toEqual(left);
  });
  // no source needed: the numbers are only typed in, and none is checked
  it.each([
    'HRMS (ESI) m/z: [M+H]+ calcd for C7H7O2 123.0441, found 123.0440.',
    'Anal. Calcd for C7H6O2: C, 68.85; H, 4.95. Found: C, 68.80; H, 5.00.',
    'CCDC 1234567.',
  ])('is kept after %s', (value) => {
    expect(read(value).unrecognised).toEqual([]);
    const c = read(`${value} The sample was dried first.`);
    expect(c.unrecognised).toEqual(['The sample was dried first.']);
    expect(c.values).toEqual(read(value).values);
  });
  it('an ee that can’t be read beside a yield is kept to its end', () => {
    const c = read('Yield 90%, ee (HPLC, AD-H), −94% (S,S) major');
    expect(c.values.yield?.percent).toBe('90');
    expect(c.unrecognised).toEqual(['ee (HPLC, AD-H), −94% (S,S) major']);
  });
  it('sentences with a number are kept too, not those that give its values', () => {
    const hrms = 'HRMS (ESI) calcd for C7H7O2 123.0441, found 123.0440.';
    expect(read(`${hrms} The compound is unstable. Stored at 4 °C.`).unrecognised).toEqual(['The compound is unstable', 'Stored at 4 °C.']);
    const c = read(`${hrms} Adduct: [M+H]+.`);
    expect([c.values.hrms?.adduct, c.unrecognised]).toEqual(['[M+H]+', []]);
  });
  it('a sentence after the IR bands is not one of them', () => {
    const c = read('IR (neat) 3300, 1700 cm−1. The compound is unstable.');
    expect(c.values.ir?.bands).toBe('3300, 1700');
    expect(c.unrecognised).toEqual(['The compound is unstable']);
  });
  it.each([
    ['White solid (45 mg, 90%, 5:1 rr (determined by 1H NMR, crude), 10:1 dr).', ['5:1 rr (determined by 1H NMR, crude)']],
    ['Yield 90%, ee (HPLC, AD-H), −94% (S,S) major, 10:1 dr.', ['ee (HPLC, AD-H), −94% (S,S) major']],
  ])('lists what is read once: %s', (text, left) => {
    const c = read(text);
    expect(c.values.dr?.value).toBe('10:1');
    expect(c.unrecognised).toEqual(left);
  });
});

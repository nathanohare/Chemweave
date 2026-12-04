// Number formats as Excel writes them, and the masses behind HRMS m/z.

import { describe, it, expect } from 'vitest';
import { formatValue, generalNumber, changeDecimals, describeFormat, decimalsOf } from '../src/sheet/numfmt';
import { CellError } from '../src/sheet/values';
import { BUILTIN_FORMATS } from '../src/io/xlsx';
import { parseAdduct, ionMz, formulaMass, ELECTRON, MONOISOTOPIC } from '../src/chem/hrms';

const show = (v: number | string | boolean | null, f?: string) => formatValue(v, f).text;

describe('number formats', () => {
  it('shows General numbers as Excel does', () => {
    expect(generalNumber(0.1 + 0.2)).toBe('0.3');
    expect(generalNumber(180.159)).toBe('180.159');
    expect(generalNumber(1 / 3)).toBe('0.333333333');
    expect(generalNumber(123456789012)).toBe('1.23457E+11');
    expect(generalNumber(0.0000001)).toBe('1E-07');
    expect(generalNumber(-42)).toBe('-42');
    expect(show(12345.678)).toBe('12345.678');
  });
  it('fixes decimal places, rounding half away from zero', () => {
    expect(show(180.159, '0.00')).toBe('180.16');
    expect(show(1.005, '0.00')).toBe('1.01');
    expect(show(2, '0.000')).toBe('2.000');
    expect(show(-0.5, '0')).toBe('-1');
    expect(show(0.5, '#.00')).toBe('.50');
    expect(show(3.1, '0.##')).toBe('3.1');
    expect(show(3, '0.##')).toBe('3.');
  });
  it('groups thousands and shows percentages', () => {
    expect(show(1234567.891, '#,##0.00')).toBe('1,234,567.89');
    expect(show(0.256, '0%')).toBe('26%');
    expect(show(0.256, '0.0%')).toBe('25.6%');
    expect(show(-0.05, '0%')).toBe('-5%');
  });
  it('shows scientific notation', () => {
    expect(show(0.00123, '0.00E+00')).toBe('1.23E-03');
    expect(show(6.02214076e23, '0.00E+00')).toBe('6.02E+23');
    expect(show(9.999, '0.00E+00')).toBe('1.00E+01');
    expect(show(0, '0.00E+00')).toBe('0.00E+00');
  });
  it('keeps literal text and uses sections for negatives and zero', () => {
    expect(show(25, '0 "mg"')).toBe('25 mg');
    expect(show(25, '0\\ °C')).toBe('25 °C');
    expect(show(-3, '0;(0)')).toBe('(3)');
    expect(show(0, '0;-0;"–"')).toBe('–');
    expect(formatValue(-3, '0;[Red]-0').color).toBe('#ff0000');
    expect(show('abc', '0.00;-0.00;0;"Note: "@')).toBe('Note: abc');
    // empty sections show nothing
    expect(show(-3, '0;;')).toBe('');
    expect(show(0, '0;;')).toBe('');
    expect(show(3, '0;;')).toBe('3');
    for (const v of [3, -3, 0, 'CCO']) expect(show(v, ';;;')).toBe('');
  });
  it('shows dates and times from Excel date numbers', () => {
    expect(show(45000, 'yyyy-mm-dd')).toBe('2023-03-15');
    expect(show(45000.75, 'd mmm yyyy h:mm AM/PM')).toBe('15 Mar 2023 6:00 PM');
    expect(show(45000.5, 'hh:mm:ss')).toBe('12:00:00');
  });
  it('lines up and shows text, TRUE and errors', () => {
    expect(formatValue(5).align).toBe('right');
    expect(formatValue('x').align).toBe('left');
    expect(formatValue(true)).toEqual({ text: 'TRUE', align: 'center' });
    expect(formatValue(new CellError('#DIV/0!')).text).toBe('#DIV/0!');
    expect(formatValue(new CellError('#BUSY!')).text).toBe('…');
    expect(show(5, '@')).toBe('5');
  });
  it('adds and removes decimal places as the ribbon buttons do', () => {
    expect(changeDecimals(undefined, 1, '180.159')).toBe('0.0000');
    expect(changeDecimals(undefined, -1, '180.159')).toBe('0.00');
    expect(changeDecimals('0.00', 1)).toBe('0.000');
    expect(changeDecimals('0.0', -1)).toBe('0');
    expect(changeDecimals('0', 1)).toBe('0.0');
    expect(changeDecimals('0.0%', 1)).toBe('0.00%');
    expect(changeDecimals('0.00E+00', -1)).toBe('0.0E+00');
    expect(changeDecimals('#,##0.00;[Red]-#,##0.00', 1)).toBe('#,##0.000;[Red]-#,##0.000');
    expect(changeDecimals('0 "mg"', 1)).toBe('0.0 "mg"');
  });
  it('describes formats in plain words', () => {
    expect(describeFormat(undefined)).toBe('General');
    expect(describeFormat('0.00')).toBe('Number, 2 decimal places');
    expect(describeFormat('0.0%')).toBe('Percentage, 1 decimal place');
    expect(describeFormat('0.00E+00')).toBe('Scientific, 2 decimal places');
    expect(describeFormat('@')).toBe('Text');
    expect(decimalsOf('#,##0.000')).toBe(3);
  });
});

describe('HRMS m/z', () => {
  // aspirin, C9H8O4: monoisotopic mass from the masses of its atoms
  const M = 9 * MONOISOTOPIC.C + 8 * MONOISOTOPIC.H + 4 * MONOISOTOPIC.O;
  it('weighs formulas with monoisotopic masses', () => {
    expect(M).toBeCloseTo(180.04225873, 7);
    expect(formulaMass('H2O')).toBeCloseTo(18.0105646837, 9);
    expect(formulaMass('NH4')).toBeCloseTo(18.0343741333, 9);
    expect(formulaMass('HCOO')).toBeCloseTo(44.997654, 5);
    expect(formulaMass('Xy')).toBeNull();
  });
  it('reads adducts in the usual ways', () => {
    expect(parseAdduct('[M+H]+')).toMatchObject({ n: 1, z: 1, label: '[M+H]+' });
    expect(parseAdduct('M+Na')).toMatchObject({ z: 1, label: '[M+Na]+' });
    expect(parseAdduct('[M-H]-')).toMatchObject({ z: -1 });
    expect(parseAdduct('M−H')).toMatchObject({ z: -1, label: '[M-H]-' });
    expect(parseAdduct('[M+2H]2+')).toMatchObject({ z: 2 });
    expect(parseAdduct('[2M+NH4]+')).toMatchObject({ n: 2, z: 1 });
    expect(parseAdduct('[M]+')).toMatchObject({ z: 1, parts: [] });
    expect(parseAdduct('[M+H-H2O]+').parts).toHaveLength(2);
    expect(() => parseAdduct('[M+H2O]')).toThrow(/charge/);
    expect(() => parseAdduct('hello')).toThrow(/adduct/);
  });
  it('reads raised charges after the bracket but never a mass number inside it as a count', () => {
    expect(parseAdduct('[M+Na]⁺')).toMatchObject({ z: 1, label: '[M+Na]+' });
    expect(parseAdduct('[M+2H]²⁺')).toMatchObject({ z: 2 });
    expect(parseAdduct('M+Na⁺')).toMatchObject({ z: 1, label: '[M+Na]+' });
    // (⁷Li is a mass number, not seven lithium atoms: the isotope is weighed, ⁷Li 7.0160034 u and
    // ⁶Li 6.0151229 u, NIST "Atomic Weights and Isotopic Compositions")
    for (const t of ['[M+⁷Li]+', 'M+⁷Li⁺', '[M + ⁷Li]⁺']) {
      const a = parseAdduct(t);
      expect([a.n, a.z, a.label, a.parts.length, a.parts[0].count], t).toEqual([1, 1, '[M+⁷Li]+', 1, 1]);
      expect(a.parts[0].mass, t).toBeCloseTo(7.0160034, 5);
    }
    expect(parseAdduct('[M+⁶Li]+').parts[0].mass).toBeCloseTo(6.0151229, 5);
    expect(() => parseAdduct('[M+⁹⁹Li]+')).toThrow(/not an isotope/);
    // (a raised number before M is the number of M; a radical mark before the charge is read)
    expect(parseAdduct('²M+H')).toMatchObject({ n: 2, z: 1, label: '[2M+H]+' });
    expect(parseAdduct('[M]•⁺')).toMatchObject({ n: 1, z: 1, parts: [] });
    // (a radical cation written M+• with a plain sign, as before)
    for (const t of ['M+•', 'M+.', 'M+·', '[M]+•']) expect(parseAdduct(t), t).toMatchObject({ n: 1, z: 1, parts: [] });
    expect(parseAdduct('M-•')).toMatchObject({ z: -1, parts: [] });
    expect(parseAdduct('M+H+•')).toMatchObject({ z: 1, label: '[M+H]+' });
    // (a raised number after an element without brackets is the charge, never its count)
    expect(parseAdduct('M+H²⁺')).toMatchObject({ z: 2, label: '[M+H]2+' });
  });
  it('gives m/z with the electron mass taken into account', () => {
    expect(ionMz(M, '[M+H]+')).toBeCloseTo(181.0495352, 6);
    expect(ionMz(M, '[M+Na]+')).toBeCloseTo(203.0314794, 6);
    expect(ionMz(M, '[M-H]-')).toBeCloseTo(179.0349823, 6);
    expect(ionMz(M, '[M+2H]2+')).toBeCloseTo(91.0284058, 6);
    expect(ionMz(M, '[2M+Na]+')).toBeCloseTo(2 * M + MONOISOTOPIC.Na - ELECTRON, 9);
    expect(ionMz(M, '[M]+')).toBeCloseTo(M - ELECTRON, 9);
  });
  // [M−H]⁺ (hydride loss, issue #891). Expected values from published masses, not from the code:
  // C 12 (the unified atomic mass unit's definition), H 1.00782503223 u (Atomic Mass Evaluation 2016,
  // Wang et al., Chin. Phys. C 41, 030003 (2017); AME2020 has the same value; NIST "Atomic Weights and
  // Isotopic Compositions"), electron 0.000548579909065 u (CODATA 2018, Tiesinga et al., Rev. Mod.
  // Phys. 93, 025010 (2021)). Tropylium C7H7⁺ (from cycloheptatriene C7H8) = 7 C + 7 H − e⁻; trityl C19H15⁺ (from
  // triphenylmethane C19H16) = 19 C + 15 H − e⁻.
  it('reads [M−H]+ as a cation, apart from [M−H]-: the written charge decides', () => {
    for (const t of ['[M-H]+', '[M−H]+', '[M–H]+', '[M - H]+']) expect(parseAdduct(t), t).toMatchObject({ n: 1, z: 1, label: '[M-H]+' });
    expect(parseAdduct('[M-H]+').parts).toEqual([expect.objectContaining({ sign: -1, count: 1, formula: 'H' })]);
    expect(parseAdduct('[M-H]-')).toMatchObject({ z: -1, label: '[M-H]-' });
    expect(parseAdduct('M-H')).toMatchObject({ z: -1 });   // no charge written: M−H is an anion
  });
  it('reads a charge raised as ⁺ or ⁻, as the docs and tooltips show it', () => {
    expect(parseAdduct('[M−H]⁺')).toMatchObject({ z: 1, label: '[M-H]+' });
    expect(parseAdduct('[M+H]⁺')).toMatchObject({ z: 1, label: '[M+H]+' });
    expect(parseAdduct('[M−H]⁻')).toMatchObject({ z: -1, label: '[M-H]-' });
    expect(parseAdduct('[M+2H]²⁺')).toMatchObject({ z: 2, label: '[M+2H]2+' });
    expect(parseAdduct('[2M+Na]⁺')).toMatchObject({ n: 2, z: 1 });
    expect(ionMz(7 * 12 + 8 * 1.00782503223, '[M−H]⁺')).toBeCloseTo(91.0542266, 6);
  });
  it('gives the m/z of [M−H]+ as M − H − e⁻', () => {
    const cycloheptatriene = 7 * 12 + 8 * 1.00782503223;
    const triphenylmethane = 19 * 12 + 16 * 1.00782503223;
    expect(ionMz(cycloheptatriene, '[M-H]+')).toBeCloseTo(7 * 12 + 7 * 1.00782503223 - 0.000548579909065, 6);
    expect(ionMz(triphenylmethane, '[M-H]+')).toBeCloseTo(19 * 12 + 15 * 1.00782503223 - 0.000548579909065, 6);
    expect(ionMz(triphenylmethane, '[M−H]+')).toBeCloseTo(243.11683, 5);
    // [M−H]- is unchanged: M − H + e⁻ (the anion C7H7⁻)
    expect(ionMz(cycloheptatriene, '[M-H]-')).toBeCloseTo(7 * 12 + 7 * 1.00782503223 + 0.000548579909065, 6);
  });
});

describe('fractions and times with tenths', () => {
  it('shows fractions as Excel does', () => {
    expect(show(1234.567, '# ?/?')).toBe('1234 4/7');
    expect(show(3.14159, '# ???/???')).toBe('3  16/113');
    expect(show(3.375, '# ?/8')).toBe('3 3/8');
    expect(show(0.3, '# ??/16')).toBe('  5/16');
    expect(show(-2.25, '# ?/4')).toBe('-2 1/4');
    expect(show(0.5, '?/?')).toBe('1/2');
    // (no fraction left: its room blank; a fraction of a whole one rounded up to the next)
    expect(show(5, '# ?/?')).toBe('5    ');
    expect(show(2.9999, '# ?/?')).toBe('3    ');
    // (a / in quoted text is text)
    expect(show(1, '"a/b" 0')).toBe('a/b 1');
  });
  it('shows minutes and seconds with tenths (Excel format 47) and elapsed seconds with hundredths', () => {
    expect(show(0.0005, 'mm:ss.0')).toBe('00:43.2');
    expect(show(0.00123, '[ss].00')).toBe('106.27');
    expect(show(0.5, 'h:mm:ss.000')).toBe('12:00:00.000');
    // (tenths that round up carry into the seconds and minutes)
    const S = 1 / 86400;
    expect(show(43.96 * S, 'mm:ss.0')).toBe('00:44.0');
    expect(show(59.96 * S, 'mm:ss.0')).toBe('01:00.0');
    expect(show(3599.96 * S, '[mm]:ss.0')).toBe('60:00.0');
    expect(show(106.999 * S, '[ss].00')).toBe('107.00');
    // (minutes after elapsed hours)
    expect(show(1.5, '[h]:mm')).toBe('36:00');
    expect(show((25 * 3600 + 7 * 60 + 5) * S, '[h]:mm:ss')).toBe('25:07:05');
    // (seconds after elapsed minutes, and m before s as minutes, not the month)
    expect(show((75 * 60 + 9) * S, '[mm]:ss')).toBe('75:09');
    expect(show((3 * 60 + 9) * S, 'm:ss')).toBe('3:09');
    // (Excel's built-in 47, as read from a file)
    expect(show(0.0005, BUILTIN_FORMATS[47])).toBe('00:43.2');
    // (a number with tenths and a unit is still a number)
    expect(show(12.5, '0.0 "s"')).toBe('12.5 s');
  });
  it('puts a fraction among its text, signs and placeholders as Excel does', () => {
    expect(show(1.5, '# ?/?" in"')).toBe('1 1/2 in');
    expect(show(1.5, '$# ?/?')).toBe('$1 1/2');
    expect(show(-1.5, '# ?/?;(# ?/?)')).toBe('(1 1/2)');
    expect(show(-1.5, '# ?/?;-# ?/?')).toBe('-1 1/2');
    expect(show(0, '# ?/?')).toBe('0    ');
    expect(show(-0.0001, '# ?/?')).toBe('0    ');
    expect(show(0.5, '# ?/?')).toBe(' 1/2');
    expect(show(1.5, '?/?')).toBe('3/2');
    expect(show(1.5, '0 0/0')).toBe('1 1/2');
    expect(show(0.25, '0/0')).toBe('1/4');
    expect(show(1.5, '# ??/00')).toBe('1  1/02');
    expect(show(5, '# 0/8')).toBe('5 0/8');
    expect(show(1234.5, '#,##0 ?/?')).toBe('1,234 1/2');
    expect(show(5.5, '000 ?/?')).toBe('005 1/2');
    expect(show(0, '000 ?/?')).toBe('000    ');
    expect(show(5, '# 00/00')).toBe('5 00/01');
    // (a date's digits after its / stay the date's)
    expect(show(45000, 'm/d/1900')).toBe('3/15/1900');
  });
  it('shows minutes for m after h with quoted text between (coordinators #384)', () => {
    // 6:50 as [h]"h "mm"m" shows 6h 50m: the duration format given in Microsoft Q&A 5658300,
    // https://learn.microsoft.com/en-us/answers/questions/5658300 ; m right after h (or right before s)
    // is minutes (ECMA-376 Part 1, 18.8.31 numFmts), the quoted text being no code
    expect(show(6 / 24 + 50 / 1440, '[h]"h "mm"m"')).toBe('6h 50m');
    expect(show(6 / 24 + 50 / 1440, 'h"h "mm"m"')).toBe('6h 50m');
    expect(show(2.5 / 24, 'h" hours "m" minutes"')).toBe('2 hours 30 minutes');
    expect(show(50 / 1440 + 15 / 86400, 'mm" min "ss" s"')).toBe('50 min 15 s');
    // (a date's month stays the month; mmm, mmmm and mmmmm are the month's name even after h, as in
    // Microsoft's "Review guidelines for customizing a number format": only m and mm become minutes)
    expect(show(45000, 'd" "mmm" "yyyy')).toBe('15 Mar 2023');
    expect(show(45000 + 6 / 24 + 50 / 1440, 'hh"h "mmmm')).toBe('06h March');
    expect(show(45000 + 6 / 24 + 50 / 1440, 'h" hrs on "mmm d')).toBe('6 hrs on Mar 15');
    expect(show(45000 + 6 / 24 + 50 / 1440, 'h:mmm')).toBe('6:Mar');
  });
  it('leaves fractions and times as they are on More or Fewer Decimals, and names them', () => {
    expect(changeDecimals('# ?/?', 1)).toBe('# ?/?');
    expect(changeDecimals('mm:ss.0', 1)).toBe('mm:ss.0');
    expect(describeFormat('# ?/?')).toBe('Fraction');
    expect(describeFormat('mm:ss.0')).toBe('Date or time');
  });
});

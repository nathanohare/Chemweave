// Import SI: optical rotations in the ways papers print them. The texts are made up and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
/** The rotation's boxes of a compound with this in its data, and what was not recognized. */
const read = (t: string): [Record<string, string> | undefined, string] => {
  const c = I.analyse(['**Compound (1)**', `White solid. ${t}. IR (neat) 1715 cm^{−1}.`].map(para)).compounds[0];
  return [c.values.rotation, c.unrecognised.join(' | ')];
};
const ALL = { value: '+12.5', temperature: '20', c: '1.0', solvent: 'CHCl3' };

describe('an optical rotation in Import SI', () => {
  it('is not read from the number before a power of ten or an arrow, or with a comma that can be the thousands’', () => {
    for (const v of ['−1.2 × 10^{2}', '−1.2 × 102', '−1.2·10^{2}', '+112 → +52.7', '+112 to +52.7', '−1,250']) {
      const [r, left] = read(`[α]_{D}^{20} = ${v} (c 0.1, CHCl3)`);
      expect(r, v).toBeUndefined();
      expect(left, v).toContain('c 0.1, CHCl3');
    }
    expect(read('[α]_{D}^{20} +12,5 (c 1,0; CHCl3)')[0]).toEqual(ALL);
    expect(read('[α]_{D}^{20} +0,125 (c 1,0; CHCl3)')[0]).toEqual({ ...ALL, value: '+0.125' });
  });
  it('keeps its concentration and solvent after a unit written out or an error', () => {
    for (const u of [' deg cm^{3} g^{−1} dm^{−1}', ' deg cm3 g−1 dm−1', '° cm³ g⁻¹ dm⁻¹', ' deg·mL·g^{−1}·dm^{−1}', ' deg mL g^{−1} dm^{−1}', ' deg·mL/(g·dm)', ' deg cm^{3} dm^{−1} g^{−1}', ' × 10^{−1} deg cm^{2} g^{−1}', ' 10⁻¹ deg cm² g⁻¹', ' × 10^{−1} ° cm^{2} g^{−1}', '·10^{−1}·deg·cm^{2}·g^{−1}', ' × 10^{−1} deg cm^{2}/g', '°', ' deg']) expect(read(`[α]_{D}^{20} = +12.5${u} (c 1.0, CHCl3)`), u).toEqual([ALL, '']);
    const [r, left] = read('[α]_{D}^{20} = +12.5 ± 0.5 (c 1.0, CHCl3)');
    expect(r).toEqual(ALL);
    expect(read('[α]_{D}^{20} = +12,5 ± 0,5 (c 1,0, CHCl3)')[0]).toEqual(ALL);
    expect(left).toContain('± 0.5');
    expect(read('[α]_{D}^{20} = +12.5 deg cm^{3} g^{−1} dm^{−1} (c = 1.0 g/100 cm^{3}, CHCl3)')[0]).toMatchObject({ value: '+12.5', temperature: '20', solvent: 'CHCl3' });
  });
  it('is read where its brackets stand before the value, are square, or its temperature stands apart', () => {
    for (const t of ['[α]_{D}^{20} (c 1.0, CHCl3) = +12.5', '[α]_{D}^{20} (c 1.0, CHCl3): +12.5°', '[α]^{20}_{D} (c = 1.0, CHCl3) +12.5', '[α]D 20 (c 1.0, CHCl3) = +12.5', '[α]_{D} (20 °C) = +12.5 (c 1.0, CHCl3)', '[α]_{D} = +12.5 at 20 °C (c 1.0, CHCl3)', '[α]_{D}^{20} = +12.5 [c 1.0, CHCl3]']) expect(read(t), t).toEqual([ALL, '']);
    expect(read('[α]_{D} (22.5 °C) +12.5 (c 1.0, CHCl3)')).toEqual([{ ...ALL, temperature: '22.5' }, '']);
  });
  it('is read as of old where a reference’s number stands after its brackets', () => {
    for (const t of ['[α]_{D}^{20} +12.5 (c 1.0, CHCl3)^{14}', '[α]_{D}^{20} = +12.5 (c 1.0, CHCl3) 12', '[α]_{D}^{20} 12.5 (c 1.0, CHCl3)^{14}']) expect(read(t)[0], t).toMatchObject({ temperature: '20', c: '1.0', solvent: 'CHCl3' });
  });
  it('has none of a reference’s raised number, a sign apart from it, or a temperature in its value', () => {
    for (const t of ['[α]_{D}^{20} = +12.5^{14} (c 1.0, CHCl3)', '[α]_{D}^{20} +12.5°^{14,15} (c 1.0, CHCl3)', '[α]_{D}^{20}+ 12.5 (c 1.0, CHCl3)']) expect(read(t), t).toEqual([ALL, '']);
    expect(read('[α]_{D}^{20} = −12^{14} (c 1.0, CHCl3)')[0]).toEqual({ ...ALL, value: '-12' });
    expect(read('[α]_{D}^{20}- 12.5 (c 1.0, CHCl3)')[0]).toEqual({ ...ALL, value: '-12.5' });
    for (const t of ['[α]D 20 (c 1.0, CHCl3) −12.5', '[α]D 20 (c 1.0, CHCl3) 12.5']) expect(read(t)[0], t).toBeUndefined();
  });
  it('keeps its wavelength where the raised temperature stands apart, and no concentration with a comma that can be the thousands’', () => {
    for (const t of ['[α]²⁰ ₅₄₆ +12.5 (c 1.0, CHCl3)', '[α] ²⁰ ₅₄₆ = +12.5 (c 1.0, CHCl3)', '[α]^{20} _{546} +12.5 (c 1.0, CHCl3)']) expect(read(t)[0], t).toEqual({ ...ALL, wavelength: '546' });
    const [r, left] = read('[α]_{D}^{20} +12.5 (c 1,000 mg/L, CHCl3)');
    expect(r).toEqual({ value: '+12.5', temperature: '20', solvent: 'CHCl3' });
    expect(left).toContain('c 1,000 mg/L');
  });
  it('is never the literature’s, also where the compound’s own can’t be read', () => {
    for (const t of ['[α]_{D}^{20} −1,250 (c 1.0, CHCl3); lit. [α]_{D}^{20} −12.5 (c 1.0, CHCl3)', '[α]_{D}^{20} +112 → +52.7 (c 1.0, H2O), lit.^{14} [α]_{D}^{20} +52.7 (c 1.0, H2O)', 'Lit. [α]_{D}^{20} −12.5 (c 1.0, CHCl3)']) expect(read(t)[0], t).toBeUndefined();
    expect(read('[α]_{D}^{20} +12.5 (c 1.0, CHCl3); lit. [α]_{D}^{20} −13.0 (c 1.0, CHCl3)')[0]).toEqual(ALL);
  });
  it('is never the literature’s in a first paragraph, or with its words another way, and is the compound’s own in the next sentence', () => {
    const first = (t: string): [Record<string, string> | undefined, string] => {
      const c = I.analyse(['**Compound (1)**', `${t}. IR (neat) 1715 cm^{−1}.`].map(para)).compounds[0];
      return [c.values.rotation, c.unrecognised.join(' | ')];
    };
    const value = '[α]_{D}^{20} −12.5 (c 1.0, CHCl3)', own = { ...ALL, value: '-12.5' };
    for (const before of ['Lit. ', 'Lit.^{14} ', 'Literature values: ', 'Reported optical rotation: ', 'Literature optical rotation: ', 'White solid. Literature values (ref 3): ', 'White solid. Previously reported data: ', 'White solid, reported ', 'Lit. for (S)-1: ', 'White solid. Lit. for 95% ee: ', 'White solid. Lit.^{5} for 98% ee: ', 'White solid. Lit. (J. Example 2010, 12, 100): ', 'Lit. value for compound 3b: ', 'cf. ', 'White solid (lit. ']) {
      const [r, left] = first(before + value);
      expect(r, before).toBeUndefined();
      expect(left, before).toContain('−12.5 (c 1.0, CHCl3)');
    }
    for (const before of ['White solid. The data agreed with the literature. ', 'White solid. The data agreed with those reported. ', 'mp 100–102 °C (lit. 101 °C), ', 'mp 100–102 °C, lit. 101 °C, ', 'Known compound; ', 'mp 99–101 °C (lit.), ', 'mp 99–101 °C (lit.^{5}), ', 'mp 99–101 °C (lit. 100), ', 'mp 99–101 °C (ref. 5), ', 'White solid (as reported), ', 'mp 99–101 °C, as reported, ', 'White solid. NMR data identical to reference 5, ', 'Known compound (lit.^{5}): ', 'Spectral data matched the literature: ', 'Data in agreement with literature values: ', 'Not previously reported: ']) expect(read(before.replace('White solid. ', '') + value)[0], before).toEqual(own);
  });
  it('has no reference’s number after its brackets, and no part of a number', () => {
    for (const t of ['[α]_{D}^{20} (c 1.0, CHCl3) −12^{14}', '[α]_{D} (20 °C) −12^{14} (c 1.0, CHCl3)', ...['3b', '14a', '14, 15', '14 '].map((x) => `[α]_{D}^{20} −12^{${x}} (c 1.0, CHCl3)`)]) expect(read(t), t).toEqual([{ ...ALL, value: '-12' }, '']);
    const [r, left] = read('[α]_{D}^{20} −12.5 (c=1,250 mg/L, CHCl3)');
    expect(r).toEqual({ value: '-12.5', temperature: '20', solvent: 'CHCl3' });
    expect(left).toContain('c=1,250 mg/L');
    for (const t of ['[α]D 20 [c 1.0, CHCl3] −12.5', '[α]_{D}^{20} −1.2° × 10^{2} (c 1.0, CHCl3)']) expect(read(t)[0], t).toBeUndefined();
    expect(read('[α]λ=546^{20} −12.5 (c 1.0, CHCl3)')[0]).toEqual({ ...ALL, value: '-12.5', wavelength: '546' });
  });
});

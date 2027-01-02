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
  it('is left out, and the import says so, where its clause or a lead-in before it speaks of the literature', () => {
    const first = (t: string): [Record<string, string> | undefined, string, I.ImportedCompound] => {
      const c = I.analyse(['**Compound (1)**', `${t}. IR (neat) 1715 cm^{−1}.`].map(para)).compounds[0];
      return [c.values.rotation, c.unrecognised.join(' | '), c];
    };
    const value = '[α]_{D}^{20} −12.5 (c 1.0, CHCl3)', own = { ...ALL, value: '-12.5' };
    for (const before of ['Lit. ', 'Lit.^{14} ', 'Literature values: ', 'Reported optical rotation: ', 'White solid. Literature values (ref 3): ', 'White solid, reported ', 'Lit. for (S)-1: ', 'White solid. Lit. (J. Example 2010, 12, 100): ', 'cf. ', 'White solid (lit. ', 'According to the literature: ', 'Literature data: mp 99–101 °C; ', 'lit., ', '(lit.) ', 'To a flask was added ethanol (5 mL). White solid. Literature data: ']) {
      const [r, left, c] = first(before + value);
      expect(r, before).toBeUndefined();
      // (kept as text, in the procedure where no data come before it)
      expect(left + c.procedure.replace(/[_^{}]/g, ''), before).toContain('−12.5 (c 1.0, CHCl3)');
    }
    // (said of another value in its own brackets, in an earlier sentence, or of how the compound was made)
    for (const before of ['mp 99–101 °C (lit. 100 °C). ', 'mp 100–102 °C (lit. 101 °C), ', 'White solid. The data agreed with the literature. ', 'The data matched those reported. ', 'White solid. Known compound; ', 'To a flask was added ethanol (5 mL) by a known procedure. White solid. ',
      'Prepared according to a known procedure from the bromide (1.0 mmol). White solid (20 mg, 50%). ', 'Following the published procedure, the title compound was obtained as a white solid (20 mg, 50%). ', 'By the published procedure: white solid. ', 'mp 99–101 °C [lit. (J. Example 2010, 12, 100): 100 °C]. ']) {
      const [r, , c] = first(before + value);
      expect(r, before).toEqual(own);
      expect(c.warnings.filter((w) => /rotation/.test(w)), before).toEqual([]);
    }
    for (const before of ['White solid, mp 99–101 °C, lit. 100 °C, ', 'White solid (known compound) ', 'Data for the natural product: ', 'Lit.: mp 100 °C. ']) expect(first(before + value)[0], before).toBeUndefined();
    const [r, , c] = first(`White solid. ${value}; lit. −13.0`);
    expect(r).toEqual(own);
    expect(c.warnings).toEqual([]);
  });
  it('has no reference’s number after its brackets, and no part of a number', () => {
    for (const t of ['[α]_{D}^{20} (c 1.0, CHCl3) −12^{14}', '[α]_{D} (20 °C) −12^{14} (c 1.0, CHCl3)', ...['3b', '14a', '14, 15', '14 ', '(14)', '[14]', '14.', '14:', '14;15', '14*'].map((x) => `[α]_{D}^{20} −12^{${x}} (c 1.0, CHCl3)`)]) expect(read(t), t).toEqual([{ ...ALL, value: '-12' }, '']);
    expect(read('[α]_{D} +5.0, ε 10^{−3}, m/z 149^{2+}')[1]).toMatch(/10−3.*149²\+/);
    const [r, left] = read('[α]_{D}^{20} −12.5 (c=1,250 mg/L, CHCl3)');
    expect(r).toEqual({ value: '-12.5', temperature: '20', solvent: 'CHCl3' });
    expect(left).toContain('c=1,250 mg/L');
    for (const t of ['[α]_{D} 25^{o}C −12.5 (c 1.0, CHCl3)', '[α]_{D}^{20} lit. −13.0 (c 1.0, CHCl3)', '[α]_{D} (c 1.0, CHCl3) 20', '[α]_{D} (c 1.0, CHCl3) 589', '[α]_{D}^{20} (c 1.0, CHCl3) ‒12.5', '[α]D 20 [c 1.0, CHCl3] −12.5', '[α]_{D}^{20} −1.2° × 10^{2} (c 1.0, CHCl3)']) expect(read(t)[0], t).toBeUndefined();
    expect(read('[α]λ=546^{20} −12.5 (c 1.0, CHCl3)')[0]).toEqual({ ...ALL, value: '-12.5', wavelength: '546' });
  });
  it('is not read where a citation, the other enantiomer or a second value stands beside it, or the literature paragraphs before', () => {
    const B = '(c 1.0, CHCl3)', first = (...t: string[]): I.ImportedCompound => I.analyse(['**Compound (1)**', ...t].map(para)).compounds[0];
    for (const t of ['[α]_{D}^{20} −12.5 (lit., J. Example 2015, 80, 1234–1240)', '[α]_{D}^{20} −12.5 (lit. for ent-1, c 1.0, CHCl3)', `[α]_{D}^{20} −12.5, −13.0 ${B}`, `[α]_{D}^{20} −12.5–+13.0 ${B}`, `[α]_{D}^{20} −12.5; −13.0 ${B}`]) {
      const c = first(`White solid. ${t}. IR (neat) 1715 cm^{−1}.`);
      expect([c.values.rotation, c.warnings.filter((w) => /optical rotation/.test(w)).length], t).toEqual([undefined, 1]);
      expect(c.unrecognised.join(' '), t).toContain('12.5');
    }
    const c = first('White solid. Literature data:', 'mp 99–101 °C.', `[α]_{D}^{20} = −12.5 ${B}.`);
    expect([c.values.rotation, c.warnings.filter((w) => /optical rotation/.test(w)).length]).toEqual([undefined, 1]);
    // (the literature's value after the compound's own is no doubt)
    for (const t of [`[α]_{D}^{20} +12.5 ${B} (lit. +13.0)`, `[α]_{D}^{20} +12.5 ${B}, lit. +13.0 (c 1.0, CHCl3)`, `[α]_{D}^{20} +12.5 ${B} (lit.^{14} +13.0)`]) expect(read(t)[0], t).toEqual(ALL);
    expect(read('[α] −12^{14} (c 1.0, CHCl3)')[0]).toEqual({ value: '-12', c: '1.0', solvent: 'CHCl3' });
    expect(read('[α]D 20 (c 1,0, MeOH) = 12,5')[0]).toEqual({ value: '12.5', temperature: '20', c: '1.0', solvent: 'MeOH' });
  });
  it('is read only in its plain form; any other leaves the box empty, and the import says so', () => {
    const B = '(c 1.0, CHCl3)';
    for (const t of [`[α]_{D}−12.5: −13.0 ${B}`, `[α]_{D}−12.5 −13.0 ${B}`, `[α]D 20 ${B} 12.5°`, `[α]_{D}^{20} was −12.5 ${B}`, `[α]_{D}^{298 K} −12.5 ${B}`, '[α]_{D}^{20} −12.5 (lit.)', '[α]_{D}^{20} −12.5 (lit., c 1.0, CHCl3)', '[α]_{D}^{20} −12.5 (c 1.0, CHCl3, lit.)', `[α]_{D}^{20} −12·5 ${B}`.replace('12·5', '0·5 12.5'), `[α]_{D}^{20} +1 212.5 ${B}`, '[α]_{D}^{20} +112.5 (10 min) → +52.7 (24 h) (c 1.0, H2O)']) {
      const c = I.analyse(['**Compound (1)**', `White solid. ${t}. IR (neat) 1715 cm^{−1}.`].map(para)).compounds[0];
      expect([c.values.rotation, c.warnings.filter((w) => w.startsWith('An optical rotation is written')).length], t).toEqual([undefined, 1]);
      expect(c.unrecognised.join(' '), t).toContain('12.5');
    }
    const parted = I.analyse(['**Compound (1)**', 'White solid. Literature data:', `[α]_{D}^{20} −12.5 ${B}.`].map(para)).compounds[0];
    expect([parted.values.rotation, parted.warnings.length]).toEqual([undefined, 1]);
    for (const deg of ['^{o}', ' ◦', '˚', ' degrees']) expect(read(`[α]_{D}^{20} +12.5${deg} ${B}`)[0], deg).toEqual(ALL);
    const own = { ...ALL, value: '-12.5' };
    for (const t of [`[α] _{D}^{20}− 12.5 ${B}`, `[α] D 20 − 12.5 ${B}`, `[α] 20 D − 12.5 ${B}`, `[α]_{D}^{22 °C} −12.5 ${B}`.replace('22', '20'), '[α]_{D}^{20} −12.5 (c 1.0, CHCl3; lit. −13.0)', `Prepared with CF3COOH. [α]_{D}^{20} −12.5 ${B}`]) expect(read(t)[0], t).toEqual(own);
    expect(read(`[α]_{D}^{rt} −12.5 ${B}`)[0]).toEqual({ value: '-12.5', c: '1.0', solvent: 'CHCl3' });
    expect(read('[α]_{D}^{20} −12.^{14}')[0]).toEqual({ value: '-12', temperature: '20' });
    expect(read('[α]_{D}^{20} −12.5 (c1,250 MeOH)')).toEqual([{ value: '-12.5', temperature: '20' }, 'c1,250 MeOH']);
  });
});

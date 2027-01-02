/** Values and NMR lists read from text: ranges with labels, remarks and references in a list, vapor pressures, melting points after water lost, HRMS
 *  formulas and eluents. */
import { describe, expect, it } from 'vitest';
import { normalBoilingText, readBoilingPoint } from '../src/chem/boiling-point';
import { readMeltingPoint, readPressureAt } from '../src/chem/bench';
import { parsePeakReport } from '../src/chem/nmr/check';
import { densityCell, tempCell } from '../src/kb/compounds';
import { peaks } from '../src/si/nmr';
import { parseCompound, parseData, parseEe } from '../src/si/si-import';

const C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI reader take from the same text. */
const both = (text: string): number[][] => [parsePeakReport(text).lists.flatMap((l) => l.peaks.map((p) => p.value)), peaks(text).map((p) => p.shift)];
const same = (list: string, shifts: number[]): void => { expect(both(C + list), list).toEqual([shifts, shifts]); };
const read = (text: string): ReturnType<typeof parseCompound> => { const c = parseCompound('1', 'Example', []); parseData(text, c); return c; };

// (no source needed: every shift, temperature and pressure is a made-up number that is read as typed)
describe('typed carbon lists', () => {
  it('reads a range with a bracket after its ends as a range, not as a shift below zero', () => {
    for (const t of ['29.3 (2C, CH2)–29.7 (2C, CH2)', '29.3 (C2)–29.7 (C2)', '29.3 (2C)-29.7', '29.3 (C2) – 29.7 (C3)', '29.3 (several CH2)–29.7']) {
      const [check, si] = both(`${C}170.5, ${t}, 14.1`);
      // (Check NMR Data shows a range by its middle, the SI reader by its first end)
      expect(check, t).toEqual([170.5, 29.5, 14.1]);
      expect(si, t).toEqual([170.5, 29.3, 14.1]);
    }
    // (a small shift and one below zero stay two)
    expect(both(`${C}170.5, 0.3 (CH3) -0.5 (CH3)`)[0]).toContain(-0.5);
    expect(both(`${C}18.3, 5.3 (SiCH3)–5.4 (SiCH3)`)[0]).toEqual([18.3, 5.3, -5.4]);
    expect(both(`${C}170.5, 29.3 (2C)–29.7 (2C) and 14.1`)[1]).toEqual([170.5, 29.3, 14.1]);
  });
  it('reads the shift the list is referenced to as no shift', () => { for (const t of ['ref. δ 77.16', '(ref. δ 77.16 ppm)', 'ref δ 77.16', 'reference: δ 77.16']) same(`170.5, 21.0 ${t}`, [170.5, 21]); });
  it("reads the literature's list in square brackets as none of the compound's", () => {
    expect(both('13C NMR [101 MHz, CDCl3] lit. [170.5, 21.0]')).toEqual([[], []]);
    same('170.5, 21.0; lit. [170.7, 21.1]', [170.5, 21]);
    // (references cited are none)
    for (const t of ['lit.[2,3] 170.4, 21.1', 'Lit. [21,22] 170.4, 21.1']) expect(both(`${C}170.5, 21.0; ${t}`)[1], t).toEqual([170.5, 21]);
  });
  it('reads the times of a delay as no shifts', () => { for (const t of ['2.0 s to 3.0 s delay', 'delay time 2.0–3.0 s', '2.0-3.0 s d1', '100 ms to 2 s delay']) same(`170.5, 21.0, ${t}`, [170.5, 21]); });
  it('reads the numbers of a remark in square brackets as no shifts', () => {
    for (const t of ['[note 99.9, 88.8]', '[13C NMR of the other sample gave 99.9, 88.8]', '[δ 99.9, 88.8 were found by others]']) same(`170.5, 21.0 ${t}`, [170.5, 21]);
    // (a report that stands in square brackets as a whole is one)
    const list = '[13C NMR (101 MHz, CDCl3) data of the major isomer: δ 170.5, 21.0]', proton = '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).';
    for (const t of [list, `${proton}\n${list}`, `${list} ${proton}`]) expect(parsePeakReport(t).lists.find((l) => l.nuc === '13C')?.peaks.map((p) => p.value), t).toEqual([170.5, 21]);
    expect(both(`${C}[signals for the major isomer: 170.5, 128.4, 21.0]; minor isomer 170.2, 20.8.`)[0]).toContain(128.4);
  });
});

describe('boiling points and vapor pressures', () => {
  it('takes no vapor pressure for a boiling point', () => {
    for (const t of ['vapor pressure: 20 °C, 5 mm Hg; 25 °C, 10 mm Hg', 'vap. pressure: 25 °C, 10 mm Hg', 'vap. press. 25 °C, 10 mm Hg', 'vapor pressures: 20 °C, 5 mm Hg; 25 °C, 10 mm Hg (est)', 'vapor pressure: 20 °C, ca. 5 mm Hg and 25 °C, 10 mm Hg']) {
      expect(readBoilingPoint([t]), t).toBeNull();
      expect(tempCell(t, 'bp')?.value, t).toBeNull();
    }
    // (the last of the list at 1 atm is where it boils)
    expect(readBoilingPoint(['vapor pressure: 20 °C, 5 mm Hg; 118 °C, 760 mm Hg'])?.c).toBe(118);
    // (nor is the last pressure the next boiling point's)
    for (const t of ['. Boiling point 118 °C', '. Bp 118 °C']) expect(readBoilingPoint([`vapor pressure: 20 °C, 5 mm Hg; 25 °C, 10 mm Hg${t}`]), t).toEqual({ c: 118, estimate: false });
  });
  it('reads the temperature written before a vapor pressure', () => { for (const t of ['25 °C, 10 mm Hg', 'vapor pressure: 25 °C, 10 mm Hg']) expect(readPressureAt([t])?.at, t).toBe(25); });
  it('takes the boiling point nearest 760 mmHg', () => {
    const t = '82 °C at 700 mmHg; 84 °C at 760 mmHg';
    expect(readBoilingPoint([t])?.c).toBe(84);
    expect(tempCell(t, 'bp')?.value).toBe(84);
    // (a limit is taken only where nothing else is given)
    expect(tempCell('82 °C at 700 mmHg; >84 °C at 760 mmHg', 'bp')?.value).toBe(82);
    expect(normalBoilingText(['82 °C at 700 mmHg', '84 °C at 760 mmHg'])).toBe('84 °C at 760 mmHg');
  });
});

describe('melting points and densities', () => {
  it('reads where a compound melts after its water is lost', () => {
    for (const [t, v] of [['loses water, melts at >300 °C', '>300'], ['loses water and melts at >300 °C', '>300'], ['loses water, melts afterwards at 200 °C', '200']]) {
      expect(read(`mp 120 °C (${t}).`).values.mp.value, t).toBe(v);
      expect(String(tempCell(`120 °C (${t})`)?.value), t).toBe(v);
    }
    expect(read('mp 120 °C (loses 1/2 H2O, melts at >300 °C).').values.mp.value).toBe('>300');
    // (what stands after it is read as before, and the literature's or a denied one is none)
    expect(read('mp 120 °C (loses water, melts at >300 °C) (EtOH).').values.mp).toMatchObject({ value: '>300', solvent: 'EtOH' });
    expect(read('mp 120 °C (loses water, melts at 200 °C), lit. 199 °C.').unrecognised.join()).toContain('lit. 199 °C');
    for (const t of ['loses water', 'loses water; lit. mp 118 °C', 'loses water on heating; no melting below 300 °C']) expect(read(`mp 120 °C (${t}).`).values.mp.value, t).toBe('120');
  });
  it('takes no heating rate for a melting point', () => { for (const t of ['10 K·H⁻¹, 180 °C', '10 K PER H; 180 °C']) { expect(readMeltingPoint([t]), t).toEqual({ c: 180 }); expect(tempCell(t)?.value, t).toBe(180); }
    for (const t of ['10 K/min, 180 °C', '10 K·H⁻¹, 180 °C', '10 °C/min, 180 °C']) expect(read(`mp ${t}.`).values.mp.value, t).toBe('180'); });
  it("takes no gas's density against air for a liquid's", () => { expect(densityCell('1.2 (air (25 °C, 1.013 bar) = 1)')?.value).toBeNull(); });
});

// Monoisotopic masses from the atomic masses of the AME2020 evaluation (Wang et al., Chin. Phys. C 2021, 45, 030003).
describe('HRMS formulas', () => {
  it('reads the formula before "requires" and before "calcd"', () => {
    for (const t of ['C10H12O requires 148.0888', '(C10H12O) calcd 148.0888']) expect(read(`HRMS (EI) m/z ${t}, found 148.0890.`).values.hrms.formula, t).toBe('C10H12O');
    expect(read('HRMS (ESI) C10H13O [M+H]+ requires 149.0961, found 149.0960.').values.hrms.formula).toBe('C10H12O');
    expect(read('HRMS (EI) C6Cl6 requires 281.8131, found 281.8130.').values.hrms.formula).toBe('C6Cl6');
    for (const [t, f] of [['C10H12O requires M+ 148.0888', 'C10H12O'], ['C10H13O requires [M+H]+ 149.0961', 'C10H12O']]) expect(read(`HRMS (ESI) ${t}, found ${/\d+\.\d+/.exec(t)![0]}.`).values.hrms.formula, t).toBe(f);
    // (a solvent or a column in brackets is none)
    for (const t of ['(ESI) (CHCl3)', '(ESI) (CH3OH)', '(ESI, C18)']) { const c = read(`HRMS ${t} calcd 163.1117, found 163.1120.`); expect([c.values.hrms.formula, c.warnings], t).toEqual([undefined, []]); }
  });
  it('reads a condensed formula with a halogen in brackets before a bond', () => {
    for (const [f, mz, m] of [['CH3CH(F)-CH3 [M+H]+', '63.0605', 'C3H7F'], ['CH3C(I)=CH2 [M]+', '167.9430', 'C3H5I']]) {
      const c = read(`HRMS (ESI) calcd for ${f} ${mz}, found ${mz}.`);
      expect([c.values.hrms.formula, c.warnings], f).toEqual([m, []]);
    }
    // (a group lost is no bond)
    expect(read('HRMS (EI) calcd for C10H12O-CH3 [M-CH3]+ 133.0653, found 133.0650.').values.hrms.formula).toBe('C10H12O');
  });
});

describe('eluents', () => {
  it('are not saved, with a second solvent after "and" or "&" or without', () => {
    for (const e of ['5% iPrOH and hexane', '5% iPrOH & 95% hexane', '95% hexane and iPrOH']) expect(parseEe(`94% ee (HPLC, OD-H, ${e}, 1.0 mL/min)`), e).toEqual({ value: '94% ee', method: 'HPLC', column: 'OD-H', flow: '1.0' });
    expect(parseEe('94% ee (HPLC, 5% iPrOH and detected at 254 nm)').eluent).toBeUndefined();
  });
});

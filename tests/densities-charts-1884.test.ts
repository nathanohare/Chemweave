// @vitest-environment jsdom
// Gas densities written in unusual ways, read by the Lab Calculator (readDensity) and the Knowledge
// Base (densityCell), and what Insert ▸ All Charts is drawn from. The densities are made up to test
// how a text is read, not data: each is a number with the words round it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { readDensity, readFlashPoint, readTemperature } from '../src/chem/bench';
import { densityText, isGasDensity } from '../src/chem/source-values';
import { densityCell, tempCell } from '../src/kb/compounds';
import { CHART_NAMES } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { ChartGallery, holds } from '../src/ui/chart-gallery';
import type { SheetView } from '../src/ui/sheet-view';

const lab = (t: string) => readDensity([t]);
const kb = (t: string) => densityCell(t)?.value ?? null;
/** Neither reader takes the text's number for a liquid's density. */
const none = (texts: string[]) => { for (const t of texts) expect({ t, lab: lab(t), kb: kb(t) }).toEqual({ t, lab: null, kb: null }); };
/** Both read `v`. */
const both = (v: number, texts: string[]) => { for (const t of texts) expect({ t, lab: lab(t), kb: kb(t) }).toEqual({ t, lab: v, kb: v }); };

describe('a density with its temperature as "deg. C"', () => {
  it('keeps the unit or the state after it', () => {
    none(['1.25, 20 deg. C (g/L)', '1.25, 20 deg. C, GAS', '1.25, 20 deg. C, vapor', '1.25, 20 deg. C (kg/m3)', '1.25 at 20 deg. C (g/L)', '1.25, 68 deg. F (g/L)', '1.25, 20 deg. Celsius (g/L)', '1.25,20DEG. C (g/L)', '1.25 at 20 degrees. C (gas)']);
  });
  it('is still a liquid\'s where nothing says otherwise', () => {
    both(0.98, ['0.98, 20 deg. C', '0.98 at 20 deg. C', '0.98 g/mL at 20 deg. C. Colorless']);
    // (the note shows the source's own text)
    expect(densityCell('0.98 g/mL at 40 deg. C')?.note).toBe('0.98 g/mL at 40 deg. C');
  });
});

describe('a density with the word gas or vapor after its temperature', () => {
  it('is a gas\'s with its own temperature or pressure after the word', () => {
    none(['1.25, 293 K, vapor 25 °C', '1.25, 293 K, gas 20 °C', '1.25, 293 K, gas-phase', '1.25, 293 K, gas phase', '1.25, 293 K, GAS 101.3 kPa', '1.25, 293 K, GAS 760 mm Hg', '1.25, 293 K, gas at 1 atm', '1.25, 293 K, vapour', '1.25, 293 K, as a gas']);
  });
  it('is a gas\'s with no degree sign', () => {
    none(['0.637, 20 C, GAS', '0.637, 68 F, GAS', '0.637, 20 Celsius, GAS', '0.637, 20 DEG C, GAS', '0.637 g/mL, 20 C, vapor']);
  });
  it('is a gas\'s with either in brackets', () => {
    none(['1.25 (20 °C) (gas)', '1.25 (20 °C) (vapor)', '1.25 (20 °C), gas', '1.25 (20 °C, 1 atm) (gas)', '1.25 g/mL (20 °C) (vapor)']);
  });
  it('is a gas\'s after two temperatures, "at", or a semicolon', () => {
    none(['0.637,20 °C/4 °C, gas', '0.637 at 20 °C, gas', '0.637,20 °C; gas', '0.637 at STP, gas', '0.637 gas']);
  });
  it('is a gas\'s compared with air', () => {
    none(['1.59, 20 °C, vs. air', '1.59, 20 °C, vs air', '1.59, 20 °C, relative to air', '1.59, 20 °C, compared with air', '1.59 vs. air', '1.59 (20 °C) (vs. air)', '1.59, 20 °C, vapor vs. air']);
  });
  it('is a gas\'s with the word before it', () => {
    none(['Gas density: 1.2', 'Gas specific gravity: 1.2', 'Gaseous density = 1.2']);
  });
});

describe('a gas\'s density', () => {
  it('is told by its label, its unit, its state or what it is compared with, whatever stands between', () => {
    none([
    '0.5547 /Gas/', '0.5547 at 0 °C /Gas/', '1.25, 20 °C /vapor/', 'Gas-phase density: 1.2', 'Gas phase: 1.2', 'Gas density, 20 °C: 1.2', 'Gas at 20 °C: 1.2', 'Density of gas at 20 °C: 1.2',
    '1.25, 20 °C, gas at standard conditions', '1.25, 20 °C, vapor at normal conditions', '1.25 at 25 °C/1 atm, gas', '1.25 (25 °C/760 mm Hg) gas', '1.25, 20 °C, 1,013 hPa, gas',
    '1.25 at STP (g/L)', '1.25 (NTP) g/L', '1.25, 20 °C. (g/L)', '1.25, 20 °C; (gas)', '1.25, 20±1 °C, gas', '1.25, 20-25 °C, gas', '1.25 at 15.6/15.6 °C, gas', '1.25, 20 °C - gas',
    '1.25, 20 °C: gas', '1.25 at 101.3 kPa (g/L)', '1.25 at 1 atm (g/L)', '1.25 at 760 mm Hg (g/L)', '1.25 @ 101.325 kPa g/L', '1.25 at 101 kPa (kg/m3)', '1.25 at 20 °C/1 atm (g/L)',
    '1.25 at room temperature (g/L)', '1.25 at 0 °C, 1 atmosphere (g/L)', '1.25 at 0 °C, 760 mm of Hg (g/L)', '1.25 (0 °C, 100 kPa abs) g/L', '1.25 (0 °C, 1.013 x 10^5 Pa) g/L',
    '1.25 at 1 atm. (g/L)', '1.25 at 20 °C (lit.) g/L', '1.25 at 20 °C (USCG, 1999) g/L', '1.25 at 20 deg. C. (g/L)', '1.25 at 20 deg . C (g/L)', '1.25 at 20 degs. C (g/L)',
    '1.25 at 20 deg. centigrade (g/L)', '1.25 at 68 deg. Fahr. (g/L)', '1.25 at 20 ºC (g/L)', '1.25 at 20 ℃ (g/L)', '0.637, 20 oC, GAS', '1.25 at 20 deg. C. Gas', '0.637, 20 C. GAS',
    '0.637 at 20 °C. Gas', '1.25 at 20 °C (lit.) Gas', '1.25 (20 °C; 1 atm) g/L', '1.25 (20 °C; g/L)', '0.637, -20 to 25 °C, gas', '0.637, t = 20 °C, gas', '0.637 at 68 °F (USCG, 1999) (gas)',
    '0.637 at 20 °C (NTP, 1992), gas', '0.637 at boiling point, gas', '0.637 at its boiling point (vapor)', '0.637 at normal conditions (gas)', '1.2 (vapor at boiling point)',
    '0.637 at 15 °C, 1 atm, dry gas', '0.637, 20 °C {GAS}', '0.637, 20 °C, \'gas\'', '0.637 g/mL /gas/', '0.637, 20 °C, Gas*', '1.2 (vapors)', '1.2 (gases)', '1.2, vapors',
    '1.6 (air equals 1)', '1.2 (air: 1)', '1.2 (air)', '1.2 (referred to air)', 'Relative density 2.5 against air', '1.59, 20 °C, rel. to air', '1.59, 20 °C, taking air as 1',
    '1.2 (H2 = 1)', '35.5 (H2 = 1)', '1.6 times that of air', '1.2 with respect to air', '1.59 vs. atmospheric air', 'Heavier than air: 1.6', 'Density in the gas phase: 2.5',
    'Density [gas]: 2.5', 'Density: gas 2.5', 'Density gas 2.5', 'Density relative to air: 2.5', 'Relative density (Air): 2.5', 'Sp gr (air): 2.5', 'Vap. density: 1.2', 'VD: 1.2',
    'RVD: 2.5', 'Density (g/L): 1.25', 'Density, g/L: 1.25', 'g/L: 1.25', '1.25 gL-1', '1.25 g.L-1', '1.25 kg.m-3', '1.25 g⁄L', '1.25 g∕L', '1.977 g/L; 1.53 (air = 1)', '1.59, 20 °C, vapor density',
    '1.5 g/mL; gas phase', '1.2 g/L', '1.2 g/100 mL', '1.2/100 mL', '1.2 (GAS), 25 °C',
    ]);
  });
  it('is told by air = 1 however it is written', () => {
    none(['1.19 (Air = 1.00)', '2.49 (Air = 1.0)', '0.5549 (Air = 1.0000)', '1.5 (air = 1.0) at 20 °C', 'Density: 1.5392 g/L at 0 °C, 760 mm Hg; 1.19 (Air = 1.00)', 'Vapor density, air = 1: 3.4', 'Relative vapor density, air = 1: 3.4 at 20 °C', 'Vapor density; air = 1: 3.4', 'Density, air = 1: 0.55']);
    for (const t of ['Relative density, air = 1: 1.5', '1.25 g/L; 2.5 times heavier than air', '0.0899 g/L; 14.4 times lighter than air', '1.25 g/L at 0 °C; 1.5']) expect(kb(t), t).toBeNull();
  });
});

describe('a gas\'s density with other things said of it', () => {
  it('is told by a unit after a source\'s tag', () => {
    none(['1.25 (20 °C) (lit.) g/L', '1.25 (20 °C) (USCG, 1999) g/L', '1.25 (20 °C) (NTP, 1992) kg/m3', '1.25 (0 °C) (est.) (g/L)']);
    both(1.05, ['1.05 (20 °C) (lit.) g/mL']);
  });
  it('is told by a unit written with a raised -1 or -3 in any letters', () => {
    none(['1.25 g.l-1', '1.25 gl-1', '1.25 G.L-1', '1.25 g.M-3', '1.25 gdm-3', '1.25 g·dm-3', '1.25 g L-1']);
    // (the Lab Calculator leaves these unread)
    for (const t of ['1.05 g.cm-3', '1.05 gcm-3', '1.05 GCM-3', '1.05 g mL-1']) expect(kb(t), t).toBe(1.05);
  });
  it('is told by a remark that ends in gas', () => {
    none(['1.25 (colorless, flammable gas)', '1.25 (colorless, odorless gas)', '1.25 (pale yellow-green gas)', '1.25, 20 °C, colorless gas', '1.25 g/cm3 (sat. vapor)', '14.4 times lighter than air', '2.5 times heavier than air']);
    both(0.98, ['0.98 (stored under inert gas)', '0.98 at 25 °C, reddish vapor', '0.98 (liquid under its own vapor)', '0.98 (colorless liquid)']);
  });
  it('is told by its label, with a remark or a temperature in it', () => {
    none(['Vapor density, lit.: 1.2', 'Gas density, est.: 1.2', 'Density (air, 20 °C): 1.5', 'Density compared with air: 1.5', 'Density (g/L, 20 °C): 1.25', 'Density (lb/gal): 8.3', 'Density (kg/m^3): 1.2', 'Relative density (g/L): 1.25', '1.25 at 1.013e5 Pa (g/L)', '1.25 at 760 mm. Hg (g/L)', '1.25 deg. C']);
    expect(kb('Density (g/mL, 20 °C): 1.05')).toBe(1.05);
    both(1.05, ['Specific gravity (water = 1): 1.05']);
  });
  it('is not the value before it, where the gas has one of its own', () => {
    both(0.637, ['0.637 at 20 °C; vapor; 3.4', '0.637 g/mL at 20 °C; gas; 1.2 (20 °C)', '0.637 g/mL; vapor; 2.1', '0.637 g/mL; vapor; 1.6 (air = 1)']);
    both(1.27, ['0.637 at 20 °C; gas; 1.27 (liquid)']);
    both(0.637, ['0.637; vapor; density 3.4', '0.637 at 20 °C; vapor; about 3.4']);
    none(['0.637 at 20 °C; gas;', '0.637 at 20 °C; gas; odorless', '1.25; gas; 20 °C', '0.637 at 20 °C; vapor; 101.3 kPa', '1.25. Gas. 20 °C', '1.25; gas; 760 mm Hg']);
    both(0.79, ['1.25 g/L at 0 °C; 0.79 (water = 1)']);
    expect(kb('1.2 (g/100 mL); 0.98 at 20 °C')).toBe(0.98);
    expect(kb('Solubility (g/L) low, density: 1.05')).toBe(1.05);
  });
});

describe('a density with a power of ten', () => {
  it('is not read as the range "10-3"', () => {
    none(['1.2X10-3 g/cu cm at 25 °C', '1.2×10−3 g/cm3', '1.25 x 10-3 g/cm3', 'Specific gravity: 1.2X10-3', '1.54X10+3 g/cu cm @ 22 °C',]);
    none(['1.2  x  10-3 g/cu cm', '1.2\tx 10-3 g/cm3', '1.2*10-3 g/cm3', '1.2 * 10^-3 g/cm3', '1.2·10-3 g/cm3', '1.2e-3 g/cm3', '1.2e+3 g/cu cm', 'Specific gravity: 1.2 * 10-3', 'Specific gravity: 1.2e-3']);
    // (a real range still is)
    expect(lab('0.8-0.9 g/mL')).toBe(0.8);
  });
});

describe('a liquid\'s density', () => {
  it('stays one whatever is said of the vapor beside it', () => {
    both(1.05, [
    '1.05', '1.05 g/mL, vapor density at 25 °C: 3.2', '1.05 g/mL, gas density at 25 °C: 3.2', '1.05 g/mL, relative vapor density (air = 1) at 20 °C: 3.2', '1.05 g/mL, vapor density relative to air: 3.2',
    '1.05 g/mL, vapor density approximately 3.2', '1.05 g/mL, vapor density - 3.2', '1.05 g/mL, gas density at STP: 3.2 g/L', '1.05 g/mL at 20 °C, vapor density at 25 °C = 1.59',
    'Evaporates quickly. 1.05 g/mL', 'Vaporizes readily. 1.05 g/mL', 'Low vapor pressure. 1.05 g/mL', 'Vapor pressure >1 atm. 1.05 g/mL at -33 °C', 'Vapor-degreasing grade: 1.05 g/mL',
    'Density at saturation vapor pressure: 1.05 g/mL', '1.92 g/L; 1.05 g/mL', '2.849 g/L at 25 °C; 1.05 g/cu cm (liquid)', 'Liquid density (174 K): 1.05 g/cu cm. Vapor density (25 °C, 1 atm): 2.849 g/L',
    '1.05 (water = 1), 3.2 (air = 1)', '1.05 g/mL (liquid), 3.2 (vapor)', '1.05 g/mL, 20 °C, gas-free', '1.05 g/mL, 20 °C, vapor tight', '1.05 g/mL, 20 °C, gas evolution',
    '1.05 g/mL at 25 °C; vapour; 3.4 (air = 1)', '0.637 g/L at 0 °C; 1.05 g/mL at 20 °C', '1.05 g/cm3 at 20 °C. Vapor (air = 1): 3.5', '1.05 g/mL. Gas: 2.1', 'Density 1.05 g/mL. Vapor: 2.4 (air = 1)',
    '1.05 g/mL, vapor 2.1 (air = 1)', '1.05 g/mL at 20 °C, vapor/air mixtures are explosive', '1.05 g/mL, vapor (air = 1): 1.6', '1.05 g/mL, gas (air = 1) 1.6', '1.05 g/mL, vapor density (air=1) approximately 3.2',
    '1.05 g/mL, vapor density: approx. 1.6', '1.05 g/mL, vapor density, air = 1: 1.6', '1.05 g/mL, vapor density [air = 1]: 1.6', '1.05 g/mL, vapor density relative to air 1.6',
    '1.05 g/mL, vapor density greater than 1', '1.05 g/mL, vapor density heavier than air', '1.05 g/mL, vapor density: no data', 'Vapor pressure 5 mm Hg at 20 °C and density 1.05 g/mL',
    'Evaporates readily: density 1.05 g/mL', 'Evaporation residue: 1.05 g/mL', 'Density (vapor-deposited film): 1.05 g/cm3', '1.05 g/mL at 20 °C, gas (liquefied)', '1.05 g/mL;gas;2.0 g/L',
    '1.977 mg/mL; 1.05 g/mL', '1.05 g/mL and vapor density 3.2', '1.05 g/mL, vapor density is 3.2', '1.05 g/cu cm at 20 °C, vapor 3.66 (air=1)', '1.05 g/cu cm at 20 °C (gas chromatography)',
    '1.05 g/mL (gas pycnometer)', '1.05 g/mL at -42 °C (liquid), 2.0 g/L (gas)', 'Liquid: 1.05 g/mL at -42 °C, gas: 1.8 g/L', '1.05 g/mL (vapor density (air = 1): 3.2)', '0.637, 20 C, GAS, 1.05 g/mL (liquid)',
    '1.05 to 1.05 g/mL', '1.05 kg/L', 'Density in air: 1.05 g/mL', 'Gas oil: 1.05 g/mL', '1.05 g/mL, 20 °C, vapor at 25 °C: 3.2',
    ]);
  });
  it('stays one beside a vapor\'s value after a comma, and where its own label says liquid', () => {
    both(0.79, ['Relative density (water = 1): 0.79, relative density of vapour (air = 1): 1.1', '0.79 g/cu cm at 20 °C, relative density of the vapor (air = 1) 1.6', '0.79 at 20 °C (water = 1), density of vapor 1.6 (air = 1)', '0.79 g/mL at 20 °C, vapour/air mixture relative density (air = 1): 1.02', '0.79 at 68 °F, sat. vapor-air mix. 1.02 (air = 1)', '0.79 g/mL (20 °C), density of the vapor relative to air 1.6',
      'Density of liquid at -34 °C: 0.79 g/mL, of gas at 0 °C: 3.2 g/L', 'Liquid: 0.79 g/cu cm, of the vapor at 100 °C: 2.0 g/L', 'Density (air-dried): 0.79 g/cu cm', 'Density (air-free water): 0.79 g/mL', 'Flammable gas. 0.79 g/cu cm at -42 °C', '0.79 at 20 °C (gas, liquefied under pressure)']);
    expect(kb('1.977 g/L; (liq at 0 °C) 0.79')).toBe(0.79);
  });
  it('is read with a source\'s name in it that ends in "Pa"', () => {
    both(1.345, ['1.345 at 68 °F (EPA, 1998) - Denser than water; will sink']);
  });

  it('stays one beside other words that start with gas or vapor', () => {
    for (const w of ['vapor pressure: 3 mmHg', 'vapor pressure 6 kPa', 'Gas Chromatography grade']) both(1.05, [`1.05 g/mL, 20 °C, ${w}`]);
    for (const w of ['gas-free', 'vapor-tight container', 'gas evolution on contact with water']) expect(kb(`1.05 g/mL, 20 °C, ${w}`), w).toBe(1.05);
  });
  it('stays one beside a vapor density of its own number', () => {
    both(1.05, ['1.05 g/mL, 20 °C, vapor density: 3.2', '1.05 g/mL, 20 °C, vapor density: >1', '1.05 g/mL, 20 °C, vapor density (air = 1): 3.2', '1.05 g/mL, 20 °C, vapor density = 1.59', '1.05 g/mL, 20 °C, relative vapor density: 3.2', '1.05 g/mL at 20 °C (vapor density 3.2, air = 1)']);
    expect(kb('1.05 g/mL, 20 °C, vapor at 25 °C: 3.2')).toBe(1.05);
  });
  it('is found beside a gas\'s', () => {
    both(0.789, ['1.92 (20 °C, 1 atm) g/L; 0.789 g/mL', '1.92 (at 20 °C, 1 atm) g/L; 0.789 g/mL', '1.59, 20 C, GAS; 0.789 g/mL', '1.25, 20 deg. C (g/L); 0.789 g/mL', '0.789 g/mL; 1.59 (gas)']);
  });
  it('is read quickly from a very long text', () => {
    const t0 = performance.now();
    for (const x of ['1', ' ', ' 1', '1 °C ', '(', '1,', 'gas ', 'at 1 atm, ', '1.2 g/mL vs air, ', 'vapor 1.2 g/mL, ', '1.2 g/L, ', '99 g/mL, ', '20 °C (NTP, 1992) ', 'deg. ', '; ', 'vapor density (']) {
      for (const f of [lab, kb, densityText, (t: string) => isGasDensity(t, t)]) f(`1.05 g/mL, 20 °C, vapor density: ${x.repeat(20_000 / x.length)}`);
    }
    expect(performance.now() - t0).toBeLessThan(8000);
  });
});

describe('a temperature written "deg. C"', () => {
  it('is read, not passed over for a later one', () => {
    const flash = 'Flash point 25 deg. C (closed cup), 40 °C (open cup)';
    expect(readFlashPoint([flash])).toBe(25);
    expect(tempCell(flash, 'flash')?.value).toBe(25);
    for (const t of ['80 deg. C at 760 mm Hg; 120 °C at 1 atm', '80 degs. C', '80 deg.C', '80 deg. centigrade', '80 ºC', '80 ℃']) {
      expect(readTemperature([t]), t).toBe(80);
      expect(tempCell(t, 'bp')?.value, t).toBe(80);
      expect(readBoilingPoint([t])?.c, t).toBe(80);
    }
  });
});

describe('Insert ▸ All Charts', () => {
  const galleries: ChartGallery[] = [];
  afterEach(() => { for (const g of galleries.splice(0)) g.close(); });
  /** What the gallery would chart with `range` selected (null: example numbers). */
  const source = (wb: Workbook, range: { r1: number; c1: number; r2: number; c2: number }) => {
    const g = new ChartGallery(() => ({ wb, sheet: wb.sheet, sel: { range } }) as unknown as SheetView, () => {});
    galleries.push(g);
    return (g as unknown as { source(): { range: unknown; words: boolean } | null }).source();
  };
  const FAR = 999_999;

  it('goes through the filled cells of a selection, not the empty ones between them', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    s.setInput(0, 0, 'first');
    s.setInput(FAR, 25, 'last');
    // (stopped after 1,000 cells: going through all 26 million would only fill the memory)
    const value = s.value.bind(s);
    let n = 0;
    const looked = vi.spyOn(s, 'value').mockImplementation((r, c) => { if (++n > 1000) throw new Error('every cell is gone through'); return value(r, c); });
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })?.words).toBe(true);
    expect(looked.mock.calls.length).toBeLessThan(100);
    looked.mockRestore();
    s.setInput(FAR, 25, '5');
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })?.range).toEqual({ r1: 0, c1: 0, r2: FAR, c2: 25 });
    // (a number past the rows a picture shows: no picture of empty axes)
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })?.words).toBe(true);
    s.setInput(1, 1, '5');
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })?.words).toBe(false);
  });

  it('finds a number wherever it comes from: typed, spilled or a formula\'s, and only inside the block', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    s.setInput(0, 0, 'text');
    s.setInput(0, 3, '=SEQUENCE(3)');
    const big = { r1: 1, r2: 500_000 };
    expect(holds(s, { ...big, c1: 0, c2: 2 }, 'number')).toBe(false);
    expect(holds(s, { ...big, c1: 0, c2: 3 }, 'number')).toBe(true);
    expect(holds(s, { r1: 0, r2: 0, c1: 0, c2: 0 }, 'number')).toBe(false);
    expect(holds(s, { r1: 2, r2: 2, c1: 3, c2: 3 }, 'number')).toBe(true);
  });

  it('draws example numbers for one cell of a table of nothing but text, but its own names where a chart can show them', () => {
    vi.useFakeTimers();
    // (a stand-in for the canvas, which jsdom has none of: everything drawn is let go, text is 6 a letter)
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 6 }) : k === 'canvas' ? document.createElement('canvas') : () => ctx), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    try {
      const wb = new Workbook(['S']);
      const s = wb.sheet;
      [['Class', 'Solvent'], ['Alcohol', 'Ethanol'], ['Alcohol', 'Methanol'], ['Ether', 'THF']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t)));
      const examples = (range: object) => {
        const g = new ChartGallery(() => ({ wb, sheet: s, sel: { range } }) as unknown as SheetView, () => {});
        g.toggle();
        vi.runAllTimers();
        const out = [...document.querySelectorAll<HTMLElement>('.chart-gallery .cg-item')].filter((b) => /example numbers/.test(b.title)).map((b) => b.textContent);
        g.close();
        document.body.replaceChildren();
        return out;
      };
      for (const range of [{ r1: 1, c1: 1, r2: 1, c2: 1 }, { r1: 0, c1: 0, r2: 3, c2: 1 }]) {
        const of = examples(range);
        expect(of).toContain(CHART_NAMES.column);
        for (const k of ['treemap', 'sankey', 'decomp'] as const) expect(of, k).not.toContain(CHART_NAMES[k]);
      }
      s.setInput(2, 1, '7');
      expect(examples({ r1: 1, c1: 1, r2: 1, c2: 1 })).not.toContain(CHART_NAMES.column);
    } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
  });
});

// @vitest-environment jsdom
// Gas densities written in unusual ways, read by the Lab Calculator (readDensity) and the Knowledge
// Base (densityCell), and what Insert ▸ All Charts is drawn from. The densities are made up to test
// how a text is read, not data: each is a number with the words round it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDensity } from '../src/chem/bench';
import { densityText, gasDensityAside, gasFollows } from '../src/chem/source-values';
import { densityCell } from '../src/kb/compounds';
import { Workbook } from '../src/sheet/workbook';
import { ChartGallery, numberIn } from '../src/ui/chart-gallery';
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

describe('a liquid\'s density', () => {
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
    for (const x of ['1', ' ', ' 1', '1 °C ', '(', '1,', 'gas ', 'at 1 atm, ', 'deg. ', '; ', 'vapor density (']) {
      for (const f of [lab, kb, gasFollows, gasDensityAside, densityText]) f(`1.05 g/mL, 20 °C, vapor density: ${x.repeat(20_000 / x.length)}`);
    }
    expect(performance.now() - t0).toBeLessThan(8000);
  });
});

describe('Insert ▸ All Charts', () => {
  const galleries: ChartGallery[] = [];
  afterEach(() => { for (const g of galleries.splice(0)) g.close(); });
  /** What the gallery would chart with `range` selected (null: example numbers). */
  const source = (wb: Workbook, range: { r1: number; c1: number; r2: number; c2: number }) => {
    const g = new ChartGallery(() => ({ wb, sheet: wb.sheet, sel: { range } }) as unknown as SheetView, () => {});
    galleries.push(g);
    return (g as unknown as { source(): { range: unknown } | null }).source();
  };
  const FAR = 999_999;

  it('goes through the filled cells of a selection, not the empty ones between them', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    s.setInput(0, 0, 'first');
    s.setInput(FAR, 25, 'last');
    const looked = vi.spyOn(s, 'value');
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })).toBeNull();
    expect(looked.mock.calls.length).toBeLessThan(100);
    looked.mockRestore();
    s.setInput(FAR, 25, '5');
    expect(source(wb, { r1: 0, c1: 0, r2: FAR, c2: 25 })?.range).toEqual({ r1: 0, c1: 0, r2: FAR, c2: 25 });
  });

  it('finds a number wherever it comes from: typed, spilled or a formula\'s, and only inside the block', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    s.setInput(0, 0, 'text');
    s.setInput(0, 3, '=SEQUENCE(3)');
    const big = { r1: 1, r2: 500_000 };
    expect(numberIn(s, { ...big, c1: 0, c2: 2 })).toBe(false);
    expect(numberIn(s, { ...big, c1: 0, c2: 3 })).toBe(true);
    expect(numberIn(s, { r1: 0, r2: 0, c1: 0, c2: 0 })).toBe(false);
    expect(numberIn(s, { r1: 2, r2: 2, c1: 3, c2: 3 })).toBe(true);
  });

  it('shows the example numbers for one cell of a table of nothing but text', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    [['Name', 'Color'], ['Water', 'none'], ['Bromine', 'red']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t)));
    const one = { r1: 1, c1: 1, r2: 1, c2: 1 };
    expect(source(wb, one)).toBeNull();
    expect(source(wb, { r1: 0, c1: 0, r2: 2, c2: 1 })).toBeNull();
    s.setInput(2, 1, '7');
    expect(source(wb, one)?.range).toEqual({ r1: 0, c1: 0, r2: 2, c2: 1 });
  });
});

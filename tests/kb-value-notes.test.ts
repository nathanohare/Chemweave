// Physical Constants cells keep the value alone, as a plain number where it is one (so it sorts and
// pastes as a number), and the source's own words behind an "i" on the cell (coordinators #564
// item 1). The texts below are written in the shapes the public sources use (HSDB, NOAA CAMEO's
// "(NTP, 1992)"); they test the reading of a value, not chemistry, so no value here is a fact about
// a compound. Unit conversions follow their definitions: °C = (°F − 32) × 5/9, °C = K − 273.15,
// 1 kg/m³ = 0.001 g/mL, 1 kg/L = 1 g/mL (NIST SP 811, Appendix B.8).

import { describe, expect, it } from 'vitest';
import { ESTIMATE_NOTE, PHYSICAL_CONSTANTS, boilingAtOneAtm, constantsRow, densityCell, tempCell, type CompoundRecord } from '../src/kb/compounds';
import { findRows, sortRows, tableTsv } from '../src/kb/tables';

describe('temperatures', () => {
  it('reads a plain °C value as a number with no note', () => {
    expect(tempCell('-95 °C')).toEqual({ value: -95, note: null });
    expect(tempCell('56.1 °C', 'bp')).toEqual({ value: 56.1, note: null });
  });

  it('converts °F and K to °C and keeps the source text as the note', () => {
    expect(tempCell('77 °F (NTP, 1992)')).toEqual({ value: 25, note: '77 °F (NTP, 1992)' });
    expect(tempCell('25 °F')).toEqual({ value: -3.9, note: '25 °F' });
    expect(tempCell('300.15 K')).toEqual({ value: 27, note: '300.15 K' });
  });

  it('keeps a note: "decomposes", a pressure, a crystal form', () => {
    expect(tempCell('-80 °C (Freezing point)')).toEqual({ value: -80, note: '-80 °C (Freezing point)' });
    expect(tempCell('200 °C (decomposes)')?.note).toBe('200 °C (decomposes)');
  });

  it('drops a source year tag that the Sources column already gives', () => {
    expect(tempCell('-80 °C (NTP, 1992)')).toEqual({ value: -80, note: null });
  });

  it('takes the boiling point at normal pressure first, without a note for it', () => {
    expect(tempCell('80 °C at 760 mm Hg', 'bp')).toEqual({ value: 80, note: null });
    expect(tempCell('62 °C at 18 mm Hg; 161 °C at 730 mm Hg', 'bp')?.value).toBe(161);
    expect(tempCell('151-152 °C AT 755 MM HG; 60-64 °C AT 2-4 MM HG', 'bp')?.value).toBe('151–152');
  });

  it('works out a boiling point measured only at a lower pressure at 1 atm, marked as an estimate, with the measurement in the note', () => {
    // The formula, worked by hand: Tb = T·(1 + L/(ΔS/R)), L = ln(760/P), ΔS/R = 88/8.314 + 0.63·L.
    // 120 °C at 10 mmHg: L = ln 76 = 4.3307, ΔS/R = 10.5846 + 2.7283 = 13.3129, and
    // 393.15 K × (1 + 4.3307/13.3129) = 521.04 K = 247.9 °C.
    expect(boilingAtOneAtm(120, 10)).toBeCloseTo(247.9, 1);
    // Against measured vapor pressures not in the fit (CRC Handbook of Chemistry and Physics, Vapor
    // Pressure of Water and of Organic Compounds): water boils at 50 °C under 12.35 kPa (92.6 mmHg)
    // and at 100 °C under 1 atm; benzene's vapor pressure is 10.0 kPa (75.0 mmHg) at 20 °C, and it
    // boils at 80.1 °C. The estimate is within 10 °C of both.
    expect(Math.abs(boilingAtOneAtm(50, 92.6) - 100)).toBeLessThan(10);
    expect(Math.abs(boilingAtOneAtm(20, 75.0) - 80.1)).toBeLessThan(10);
    expect(boilingAtOneAtm(100, 760)).toBeCloseTo(100, 6);
    const c = tempCell('120 °C at 10 mm Hg', 'bp')!;
    expect(c.value).toBe(248);
    expect(c.estimate).toBe(true);
    expect(c.note).toMatch(/^Measured: 120 °C at 10 mm Hg\. Shown: estimated at 1 atm/);
    // a range: each end by the same formula (L = ln 95 = 4.5539, ΔS/R = 13.4535; 385.65 K × 1.33849 =
    // 516.19 K = 243.0 °C, and 386.65 K × 1.33849 = 517.53 K = 244.4 °C)
    expect(tempCell('112.5-113.5 @ 8 mm Hg', 'bp')?.value).toBe('243–244');
    // the caveat is never cut, however long the measurement
    const long = tempCell(`120 °C at 10 mm Hg; ${'x'.repeat(400)}`, 'bp')!;
    expect(long.note!.endsWith(ESTIMATE_NOTE)).toBe(true);
    // below 1 mmHg, or for a compound that decomposes: no number, only the measurement
    expect(tempCell('122-133 °C at 0.001 mm Hg', 'bp')).toEqual({ value: null, note: '122-133 °C at 0.001 mm Hg' });
    expect(tempCell('150 °C at 10 mm Hg (decomposes)', 'bp')?.value).toBeNull();
    // 760 mmHg, or no pressure: measured, not estimated
    expect(tempCell('80 °C at 760 mm Hg', 'bp')?.estimate).toBeUndefined();
    // the boiling point, not a temperature that is a condition of another property
    expect(tempCell('Boiling point: 87 °C @ 0.67 kPa; Specific gravity: 1.028 @ 25 °C', 'bp')?.estimate).toBe(true);
    expect(tempCell('Specific gravity: 0.857 at 15.5 °C/15.5 °C; BP: 175-176 °C', 'bp')?.value).toBe('175–176');
    // a value over another in a different unit or a pressure is not a condition
    expect(tempCell('205 °C/101 kPa', 'bp')?.value).toBe(205);
    expect(tempCell('Flash Point: 107.78 °C /226 °F (closed cup)', 'flash')?.value).toBe(107.78);
    expect(tempCell('Melting point: -73 °C /5-Decene (E)/')?.value).toBe(-73);
  });

  it('reads thousands commas, a tolerance and a minus sign written apart', () => {
    expect(tempCell('1,538 °C')?.value).toBe(1538);
    expect(tempCell('2,861 °C', 'bp')?.value).toBe(2861);
    expect(tempCell('-192.7 + or - 2 °C')?.value).toBe(-192.7);
    expect(tempCell('720 +/- 10 °C')).toEqual({ value: 720, note: '720 +/- 10 °C' });
    expect(tempCell('326 ± 4 °C', 'bp')?.value).toBe(326);
    expect(tempCell('- 5 °C')?.value).toBe(-5);
  });

  it('keeps a < or > bound when the source\'s own °C is taken, and reads >= and </=', () => {
    expect(tempCell('<-40 °F (-40 °C) (Closed cup)', 'flash')?.value).toBe('<−40');
    expect(tempCell('>212 °F (100 °C) (closed cup)', 'flash')?.value).toBe('>100');
    expect(tempCell('>= 280 °C', 'bp')?.value).toBe('>280');
    expect(tempCell('</= 100 °C')?.value).toBe('<100');
  });

  it('takes the source\'s own °C after a °F or K value however it is joined', () => {
    expect(tempCell('98 °F, 37 °C (closed cup)', 'flash')?.value).toBe(37);
    expect(tempCell('588 K (315 °C)')?.value).toBe(315);
    expect(tempCell('ca.78 °C (172 °F)')?.value).toBe('~78');
  });

  it('notes a second temperature that is not the same value in another unit', () => {
    expect(tempCell('24 °C; 60 °C', 'flash')?.note).toBe('24 °C; 60 °C');
    expect(tempCell('92 °F (-12 °C) (CLOSED CUP)', 'flash')?.note).not.toBeNull();
    expect(tempCell('100 °C (212 °F)')).toEqual({ value: 100, note: null });
  });

  it('takes a closed-cup flash point before an open-cup one', () => {
    expect(tempCell('88 °C (OPEN CUP); 13 °C (CLOSED CUP)', 'flash')?.value).toBe(13);
  });

  it('shows a range or a bound as short text that still sorts by its first number', () => {
    expect(tempCell('118-119 °C')).toEqual({ value: '118–119', note: null });
    expect(tempCell('greater than 572 °F (NTP, 1992)')?.value).toBe('>300');
    expect(tempCell('less than 32 °F')?.value).toBe('<0');
    expect(tempCell('-10 to -5 °C')?.value).toBe('−10 to −5');
    // "170-2" is not a range from 170 down to 2: the first number, with the text as the note
    expect(tempCell('170-2 °C')).toEqual({ value: 170, note: '170-2 °C' });
  });

  it('takes a flash point\'s own °C, and leaves the usual closed cup out of the note', () => {
    expect(tempCell('261 °F (127 °C) (closed cup)', 'flash')).toEqual({ value: 127, note: null });
    expect(tempCell('24 °C (75 °F) - closed cup', 'flash')).toEqual({ value: 24, note: null });
    expect(tempCell('19 °C (66 °F) - open cup', 'flash')?.note).toBe('19 °C (66 °F) - open cup');
  });

  it('gives no value, only the note, when there is no temperature', () => {
    expect(tempCell('Decomposes', 'bp')).toEqual({ value: null, note: 'Decomposes' });
    expect(tempCell('260-268 mm Hg at 760 mm Hg', 'bp')?.value).toBeNull();
    expect(tempCell(undefined)).toBeNull();
  });
});

describe('densities', () => {
  it('reads g/cm³, g/mL and a specific gravity as g/mL, near room temperature without a note', () => {
    expect(densityCell('0.7845 g/cu cm at 20 °C')).toEqual({ value: 0.7845, note: null });
    expect(densityCell('1.4099 at 20 °C/4 °C')).toEqual({ value: 1.4099, note: null });
    expect(densityCell('Specific gravity: 0.978 at 20 °C')).toEqual({ value: 0.978, note: null });
    expect(densityCell('1.4 at 68 °F (NTP, 1992) - Denser than water; will sink')).toEqual({ value: 1.4, note: null });
  });

  it('converts kg/m³, leaves g/L to the note (sources also write it for g/mL), and keeps a note for an unusual temperature', () => {
    expect(densityCell('1.639 g/L')).toEqual({ value: null, note: '1.639 g/L' });
    expect(densityCell('1.368 g/L at 242 °C')?.value).toBeNull();
    expect(densityCell('1892 kg/cu m (solid at 17 °C)')?.value).toBe(1.892);
    expect(densityCell('1.070 g/mL at 103 °C')?.note).toBe('1.070 g/mL at 103 °C');
  });

  it('does not take a number from a name, a vapor density or "(water = 1)"', () => {
    expect(densityCell('4-Aminophenol crystals exist in two forms')?.value).toBeNull();
    expect(densityCell('VAPOR DENSITY: 6.9 (AIR= 1)')?.value).toBeNull();
    expect(densityCell('0.9 (WATER= 1)')?.value).toBe(0.9);
    expect(densityCell('1.0493 at 0 °C/4 °C (air = 1)')?.value).toBeNull();
    expect(densityCell('0.637 (GAS); 1.434 @ 20 °C (LIQ)')?.value).toBe(1.434);
  });

  it('does not take another quantity, a critical density or a power of ten as the density', () => {
    expect(densityCell('Enthalpy of formation: -410.9 kJ/mol')?.value).toBeNull();
    expect(densityCell('Critical density 0.29 g/cu cm; 0.958 at 20 °C')?.value).toBe(0.958);
    expect(densityCell('1.54X10+3 g/cu cm')?.value).toBeNull();
    expect(densityCell('12,816 at 20/4 °C')?.value).toBeNull();
    expect(densityCell('3 .203')?.value).toBeNull();
    expect(densityCell('The addition to the 5,6-double bond')?.value).toBeNull();
    expect(densityCell('1.75 deg 25 °C/4 °C 9 (anhydride)')?.value).toBe(1.75);
    expect(densityCell('Boiling range 72-88 °C; Density 1.232 g/mL at 20 °C')?.value).toBe(1.232);
    expect(densityCell('Relative density (water=1): 1.7')?.value).toBe(1.7);
  });

  it('reads g/cm³ and kg/m³ written with a superscript, and a room temperature without "at"', () => {
    expect(densityCell('1200 kg/m³')?.value).toBe(1.2);
    expect(densityCell('1.2 g/cm³ at 20 °C')).toEqual({ value: 1.2, note: null });
    expect(densityCell('1.51 g/cu cm (20 °C)')).toEqual({ value: 1.51, note: null });
  });
});

describe('the Physical Constants table', () => {
  const rec = (over: Partial<CompoundRecord>): CompoundRecord => ({ name: 'Testane', cid: 1, formula: 'C5H12', mw: 72.15, smiles: 'CCCCC', vp: null, bp: null, mp: null, density: null, flash: null, ...over });
  const S = 'Hazardous Substances Data Bank (HSDB)';

  it('keeps each value plain and its note in the row, behind the column\'s "i"', () => {
    const row = constantsRow(rec({ mp: { text: '25 °F (NTP, 1992)', source: S }, bp: { text: '36 °C', source: S } }));
    expect(row.mp).toBe(-3.9);
    expect(row.mpNote).toBe('25 °F (NTP, 1992)');
    expect(row.bp).toBe(36);
    expect(row.bpNote).toBeNull();
    const mp = PHYSICAL_CONSTANTS.columns.find((c) => c.key === 'mp')!;
    expect(mp.note).toBe('mpNote');
    expect(mp.label).toBe('mp (°C)');
  });

  it('copies the values as plain numbers, without the notes', () => {
    const t = { ...PHYSICAL_CONSTANTS, rows: [constantsRow(rec({ mp: { text: '-80 °C (Freezing point)', source: S } }))] };
    const tsv = tableTsv(t, findRows(t, ''));
    expect(tsv.split('\n')[1].split('\t')[3]).toBe('-80');
    expect(tsv).not.toContain('Freezing');
  });

  it('finds a row by its note and sorts °F values among °C ones by temperature', () => {
    const a = constantsRow(rec({ name: 'A', cid: 2, mp: { text: '50 °F (NTP, 1992)', source: S } })); // 10 °C
    const b = constantsRow(rec({ name: 'B', cid: 3, mp: { text: '20 °C (decomposes)', source: S } }));
    const t = { ...PHYSICAL_CONSTANTS, rows: [b, a] };
    expect(findRows(t, 'decomposes').map((m) => m.row.name)).toEqual(['B']);
    const mp = t.columns.find((c) => c.key === 'mp')!;
    expect(sortRows(findRows(t, ''), mp, false).map((m) => m.row.name)).toEqual(['A', 'B']);
  });

  it('shows most shipped values as plain numbers', () => {
    const rows = PHYSICAL_CONSTANTS.rows;
    const vals = rows.flatMap((r) => [r.mp, r.bp, r.density, r.flash]).filter((v) => v !== null);
    expect(vals.filter((v) => typeof v === 'number').length / vals.length).toBeGreaterThan(0.8);
    // no value cell holds a note any more: only a number, a range, or a bound
    for (const v of vals) if (typeof v === 'string') expect(v).toMatch(/^[<>~]?−?\d+(?:\.\d+)?(?:(?:–| to )−?\d+(?:\.\d+)?)?$/);
    // every density is in the range of real liquids and solids (osmium, the densest element, is 22.6 g/cm³; CRC Handbook)
    for (const r of rows) if (typeof r.density === 'number') expect(r.density).toBeGreaterThan(0.05), expect(r.density).toBeLessThan(25);
  });

  it('reads every shipped temperature within physical limits (above absolute zero, below about 6,000 °C, tungsten\'s bp being 5,555 °C; CRC Handbook)', async () => {
    const extra = (await import('../src/kb/compounds-extra')).extraConstantRows();
    for (const r of [...PHYSICAL_CONSTANTS.rows, ...extra]) for (const k of ['mp', 'bp', 'flash']) {
      const v = r[k];
      if (v === null) continue;
      const n = typeof v === 'number' ? v : Number(String(v).replace(/^[<>~]/, '').replace('−', '-').split(/–| to /)[0]);
      expect(n, `${r.name} ${k} ${v}`).toBeGreaterThan(-273.15);
      expect(n, `${r.name} ${k} ${v}`).toBeLessThan(6000);
    }
  });
});

describe('a boiling point measured at a pressure in mbar, or in brackets (outside review of #976)', () => {
  it('is not shown as a normal boiling point', () => {
    // (1 mbar = 100 Pa = 0.750062 mmHg, NIST SP 811 appendix B.8: both pressures are under 1 mmHg,
    // so no estimate at 1 atm is given, only the measurement behind the "i")
    expect(tempCell('97 °C @ 0.013 mbar', 'bp')).toMatchObject({ value: null });
    expect(tempCell('138-140 °C (0.05 mm Hg)', 'bp')).toMatchObject({ value: null });
    // (20 hPa = 15 mmHg: estimated at 1 atm, like "at 15 mm Hg")
    expect(tempCell('120 °C at 20 hPa', 'bp')?.value).toBe(tempCell('120 °C at 15.00124 mm Hg', 'bp')?.value);
    expect(tempCell('120 °C at 20 hPa', 'bp')?.estimate).toBe(true);
  });
});

describe('a boiling point at a pressure the reading can\'t take (review of batch #801)', () => {
  it('is given only behind the "i", not as a value at normal pressure', () => {
    for (const text of ['120 °C at 1X10-3 mmHg', '68 °F at 1e-07 mmHg', '170 °C at l.0 mm Hg', '119-120 °C (decomp) at 0.09 mm Hg', '97 °C under 0.1 mbar', '80 °C in vacuo', '97 °C at 10⁻³ mmHg', '97 °C at 10⁻³ Torr'])
      expect(tempCell(text, 'bp')?.value, text).toBeNull();
    // a length in brackets is not a pressure; a vapor pressure given after the boiling point is not its pressure
    expect(tempCell('120 °C (3 mm capillary)', 'bp')?.value).toBe(120);
    expect(tempCell('56 °C (vapor pressure 230 mm Hg at 25 °C)', 'bp')?.value).toBe(56);
    // (at …) in brackets is read: 0.05 mmHg is below 1 mmHg, so no estimate
    expect(tempCell('138 °C (at 0.05 mm Hg)', 'bp')?.value).toBeNull();
  });
});

describe('boiling point pressures (outside review of #1078)', () => {
  it('reads mm of mercury and psia, and leaves a gauge pressure (psig) only behind the "i"', () => {
    // (10 mmHg: estimated at 1 atm, as "at 10 mm Hg" is; 14.7 psi = 760 mmHg, NIST SP 811 appendix B.8;
    // water boils at 100 °C at 1 atm, NIST Chemistry WebBook, water)
    expect(tempCell('120 °C at 10 mm of mercury', 'bp')).toMatchObject({ value: tempCell('120 °C at 10 mm Hg', 'bp')!.value, estimate: true });
    expect(tempCell('100 °C at 14.7 psia', 'bp')?.value).toBe(100);
    expect(tempCell('100 °C at 14.7 psig', 'bp')?.value).toBeNull();
  });

  it('gives each reading only its own pressure: a later one at a vacuum leaves an earlier one shown', () => {
    expect(tempCell('260 °C, 186 °C at 0.05 mm Hg', 'bp')?.value).toBe(260);
    expect(tempCell('180 C, 90 C at 0.5 mm Hg', 'bp')?.value).toBe(180);
  });

  it('reads a vacuum said before the reading', () => {
    expect(tempCell('Sublimes in high vacuum between 140 and 170 °C', 'bp')?.value).toBeNull();
  });

  it('reads the pressure after a °C in brackets for the °F before it', () => {
    expect(tempCell('212 °F (100 °C) at 760 mm Hg', 'bp')?.value).toBe(100);
    expect(tempCell('212 F (100 C) at 760 mm Hg', 'bp')?.value).toBe(100);
  });
});

describe('boiling point pressures, from the review of the #1078 fixes', () => {
  it('gives the pressure after a reading in two units to that reading, whichever unit is first', () => {
    // (0.1 mbar and 0.05 mmHg are under 1 mmHg: no estimate; 1 mbar = 0.750062 mmHg, NIST SP 811 appendix B.8)
    for (const text of ['100 °C (212 °F) at 0.05 mm Hg', '212 °F (100 °C) under 0.1 mbar', '212 °F [100 °C] at 0.05 mm Hg', '373 K (100 °C) under 0.1 mbar', '100 °C (212 °F) in vacuo'])
      expect(tempCell(text, 'bp')?.value, text).toBeNull();
    // (10 mmHg: estimated at 1 atm, as the same reading in one unit is)
    expect(tempCell('195 °C (383 °F) at 10 mm Hg', 'bp')).toMatchObject({ value: tempCell('195 °C at 10 mm Hg', 'bp')!.value, estimate: true });
    expect(tempCell('212 °F [100 °C] at 10 mm Hg', 'bp')).toMatchObject({ value: tempCell('100 °C at 10 mm Hg', 'bp')!.value, estimate: true });
  });

  it('stops a reading\'s pressure at a later reading in kelvin too', () => {
    expect(tempCell('260 °C, 459 K at 0.05 mm Hg', 'bp')?.value).toBe(260);
  });

  it('leaves a gauge pressure written out only behind the "i", and reads millimeters of mercury', () => {
    expect(tempCell('118 °C at 30 psi gauge', 'bp')?.value).toBeNull();
    expect(tempCell('118 °C at 30 psi (gauge)', 'bp')?.value).toBeNull();
    expect(tempCell('120 °C at 10 millimeters of mercury', 'bp')).toMatchObject({ value: tempCell('120 °C at 10 mm Hg', 'bp')!.value, estimate: true });
  });

  it('still reads a vacuum said before a reading after a comma', () => {
    // (a comma can end a phrase about the measurement, so the reading stays behind the "i")
    expect(tempCell('Distilled under reduced pressure, 120 °C', 'bp')?.value).toBeNull();
  });
});

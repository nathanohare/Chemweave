// Physical Constants cells keep the value alone, as a plain number where it is one (so it sorts and
// pastes as a number), and the source's own words behind an "i" on the cell (coordinators #564
// item 1). The texts below are written in the shapes the public sources use (HSDB, NOAA CAMEO's
// "(NTP, 1992)"); they test the reading of a value, not chemistry, so no value here is a fact about
// a compound. Unit conversions follow their definitions: °C = (°F − 32) × 5/9, °C = K − 273.15,
// 1 kg/m³ = 0.001 g/mL, 1 kg/L = 1 g/mL (NIST SP 811, Appendix B.8).

import { describe, expect, it } from 'vitest';
import { PHYSICAL_CONSTANTS, constantsRow, densityCell, tempCell, type CompoundRecord } from '../src/kb/compounds';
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
    expect(tempCell('120 °C at 10 mm Hg', 'bp')).toEqual({ value: 120, note: '120 °C at 10 mm Hg' });
  });

  it('drops a source year tag that the Sources column already gives', () => {
    expect(tempCell('-80 °C (NTP, 1992)')).toEqual({ value: -80, note: null });
  });

  it('takes the boiling point at normal pressure first, without a note for it', () => {
    expect(tempCell('80 °C at 760 mm Hg', 'bp')).toEqual({ value: 80, note: null });
    expect(tempCell('62 °C at 18 mm Hg; 161 °C at 730 mm Hg', 'bp')?.value).toBe(161);
    expect(tempCell('151-152 °C AT 755 MM HG; 60-64 °C AT 2-4 MM HG', 'bp')?.value).toBe('151–152');
    expect(tempCell('112.5-113.5 @ 8 mm Hg', 'bp')?.value).toBe('112.5–113.5');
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
  });
});

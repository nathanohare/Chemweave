/**
 * Batch 14 of the low findings (coordinators #2678): melting points, boiling points, densities and vapor
 * pressures as sources write them, and NMR lists with other numbers beside the shifts.
 */
import { describe, expect, it } from 'vitest';
import { readDensity, readPressureAt } from '../src/chem/bench';
import { boilingAtOneAtm, readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakReport } from '../src/chem/nmr/check';
import { headerSolventOf } from '../src/chem/nmr/known-peaks';
import { densityCell } from '../src/kb/compounds';
import { parseUserTable } from '../src/kb/tables';
import { readPeaks } from '../src/si/nmr';
import { newCompound, newPlan, parseCompound, parseData, parseMp } from '../src/si/si-import';
import { pdfSpectra } from '../src/si/si-import-spectra';
import type { PdfPages } from '../src/si/si-import-pdf';

// Every number below is only read back from the text it stands in, or put in another unit: °F = °C × 9/5 + 32 and
// K = °C + 273.15 (BIPM, SI Brochure, 9th ed., 2019), 1 bar = 100 kPa (the same, table 8).

describe('melting points beside the temperature water is lost at', () => {
  it('know the same temperature in °F given as a range or after how it was measured', () => {
    expect(parseMp('mp: 120–122 °C (loses H2O), 248–252 °F.').value).toBe('120–122');
    expect(parseMp('mp: 120 °C (loses H2O) (DSC), 248 °F.').value).toBe('120');
    // (another temperature after it is the melting point)
    expect(parseMp('mp: 120–122 °C (loses H2O), 210–212 °C.').value).toBe('210–212');
  });
  it('pass over one given in °F or K', () => {
    expect(parseMp('mp: 248 °F (loses H2O), 210 °C.')).toEqual({ value: '210' });
    expect(parseMp('mp: 393 K (loses H2O), 210 °C.')).toEqual({ value: '210' });
    expect(parseMp('mp: 248 °F (loses H2O), 120 °C.').value).toBe('120');
    expect(parseMp('mp 393 K (EtOH)')).toEqual({ value: '119.9', solvent: 'EtOH' });
  });
  it('are read in kelvins', () => {
    // (450 K − 273.15 = 176.85)
    expect(Number(parseMp('mp: loses H2O at 120 °C, 450 K').value)).toBeCloseTo(176.85, 0);
    // (a heating rate is none)
    expect(parseMp('mp: loses H2O at 120 °C, 5 K/min, melts at 210 °C').value).toBe('210');
    expect(parseMp('mp 120 °C (loses H2O), 10 K/min').value).toBe('120');
  });
});

describe('densities', () => {
  const both = (text: string) => [densityCell(text)?.value ?? null, readDensity([text])];
  it('of a solution are left out however its temperature is written', () => {
    for (const t of ['AT 25: 1.08', 'at 25: ~1.08', '@ 25: approx. 1.08', 'at 25: 1.08']) expect(both(`Specific gravity (10% solution) ${t}`), t).toEqual([null, null]);
    expect(both('Specific gravity at 25: ~1.08')).toEqual(['~1.08', 1.08]);
  });
  it('before a vapor density with its number after a comma are kept', () => {
    for (const gas of ['nitrogen', 'air', 'Ar']) expect(both(`0.98 g/mL (vapor density relative to ${gas}, 1.53)`), gas).toEqual([0.98, 0.98]);
  });
  it('against argon, helium or a gas called so are a vapor’s', () => {
    for (const gas of ['Ar', 'He', 'nitrogen gas', 'krypton', 'nitrogen, 25 °C']) expect(both(`1.53 (vapor density relative to ${gas})`), gas).toEqual([null, null]);
    expect(both('0.98 (relative to water)')).toEqual([0.98, 0.98]);
  });
  it('are not taken from a gauge or absolute pressure in bars', () => {
    for (const u of ['barg', 'bara']) expect(both(`Specific gravity at 20 °C, 1.013 ${u}: 0.98`)[0], u).toBe(0.98);
    for (const u of ['barg', 'bara']) expect(both(`Specific gravity at 20 °C, 1.013 ${u}: 0.98`)[1], u).not.toBe(1.013);
    expect(densityCell('Density: 1.013–1.05 bar, 0.98')?.value ?? null).toBe(densityCell('Density: 1.013-1.05 bar, 0.98')?.value ?? null);
    expect(densityCell('Density: 1.013–1.05 g/mL')?.value).toBe('1.013–1.05');
  });
  it('of the pure compound are read beside a solution’s', () => {
    expect(both('0.98 g/mL (pure, 20 °C, 1 atm), 1.07 g/mL (1 M)')).toEqual([0.98, 0.98]);
    expect(both('0.98 g/mL (pure), 1.07 (1 M)')).toEqual([0.98, 0.98]);
  });
  it('said not to be the pure compound’s are not taken for it', () => {
    expect(both('1.07 g/mL (not pure), 1.02 g/mL (1 M)')).toEqual([null, null]);
  });
});

describe('boiling points and vapor pressures', () => {
  it('read a pressure in powers of ten right after a period or a comma', () => {
    // (1.0×10³ Pa = 7.50062 mmHg, NIST SP 811, appendix B.8)
    expect(readBoilingPoint(['b.p.1.0×10³ Pa: 100 °C'])?.c).toBeCloseTo(boilingAtOneAtm(100, 7.50062), 1);
    expect(readBoilingPoint(['20 °C,1.013×10⁵ Pa: 100 °C'])).toMatchObject({ c: 100, estimate: false });
    // (nor from inside a longer number)
    expect(readBoilingPoint(['1,013×10² Pa: 100 °C'])).toBeNull();
  });
  it('keep a pressure’s own sign, not the temperature’s', () => {
    for (const t of ['-10 ℃', '-10 ± 1 °C', '-.5 °C', '-10 to +20 °C', '-10 º C', '-20 to -10 °C']) expect(readPressureAt([`${t}: 2 kPa`])?.kPa, t).toBe(2);
    for (const [t, v] of [['-10 °C: -5 kPa', -5], ['-5 kPa', -5], ['-5 to -3 kPa', -3], ['-5e-3 kPa', -0.005], ['20 °C - 5 kPa', 5]] as const) expect(readPressureAt([t])?.kPa, t).toBe(v);
  });
});

describe('NMR', () => {
  const both = (text: string) => [parsePeakReport(text).lists.flatMap((l) => l.peaks.map((p) => p.value)), readPeaks(text).peaks.map((p) => p.shift)];
  const H = '1H NMR (400 MHz, CDCl3) δ 7.25 (s, 1H)', C = '13C NMR (101 MHz, CDCl3) δ 170.5';
  it('a column headed by its nucleus in words holds that one’s shifts', () => {
    const of = (h: string) => parseUserTable(`Name\t${h}\nx\t20.5`, 'T', 't')?.columns[1].shift ?? null;
    expect(of('δ Carbon, 1H-decoupled (ppm)')).toBe('13C');
    expect(of('δ Fluorine, 1H-decoupled (ppm)')).toBeNull();
    expect(of('δ Proton, 13C-decoupled (ppm)')).toBe('1H');
  });
  it('a lock beside water names no solvent, however water’s temperature is written', () => {
    for (const t of ['25 deg C', '77 °F', 'room temp.', 'room temperature', '25 °C']) expect(headerSolventOf(`water (${t}), C6D6 external lock`, ''), t).toBeNull();
  });
  it('a shift of the product’s with a group and a count is read', () => {
    for (const d of ['ArH, 2H', 'OH, br s, 1H', 's, 1H']) expect(both(`${H}; Product 4.25 (${d}).`), d).toEqual([[7.25, 4.25], [7.25, 4.25]]);
  });
  it('a relaxation time is no proton’s shift', () => {
    for (const t of ['T1 (2.50, spin-lattice)', 'T1 (2.50, 200 ms)', 'T-1 (2.50, inversion recovery)', 'T₁ (2.50, spin–lattice)', 'T2 (0.80, CPMG)']) expect(both(`${H}, ${t}`), t).toEqual([[7.25], [7.25]]);
    expect(both('1H NMR (400 MHz, CDCl3) δ: T1 (2.50, s, inversion recovery), 7.25 (s, 1H)')).toEqual([[7.25], [7.25]]);
    // (an atom called T1 has a shift)
    expect(both(`${H}, T1 (7.26, d, 1H)`)).toEqual([[7.25, 7.26], [7.25, 7.26]]);
  });
  it('nor a carbon’s', () => {
    expect(both(`${C}; T1 (12.50, inversion recovery)`)).toEqual([[170.5], [170.5]]);
  });
  it('the number of a figure after the list is no shift', () => {
    for (const t of ['See Figure 2.1 (s).', 'Figure 2.1 (s)']) expect(both(`${H}. ${t}`), t).toEqual([[7.25], [7.25]]);
  });
});

describe('Import SI', () => {
  it('keeps how a dr was measured after an abbreviation', () => {
    for (const how of ['det. NMR', 'e.g. NMR', 'ref. NMR']) {
      const c = parseCompound('1', 'Example', []);
      parseData(`dr = 6:1 before recrystallization, 10:1 after (${how}).`, c);
      expect(c.values.dr, how).toEqual({ value: '10:1', method: how });
    }
  });

  const cids = async (list: [text: string, x0: number, y: number][], ...ids: string[]) => {
    const spans = list.map(([text, x0, y]) => ({ text, x0, x1: x0 + 5 * text.length, y0: y - 8, y1: y + 2, size: 10, bold: false, italic: false, font: 'Helvetica' }));
    const pdf = { spans: async () => spans, size: async () => [600, 800], cut: async () => ({ data: new Uint8Array([1]), ext: '.png' }) } as unknown as PdfPages;
    return (await pdfSpectra(pdf, { ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) }, [1])).map((s) => s.cid);
  };
  const head = ['1H NMR (500 MHz, CDCl3)', 60, 40] as [string, number, number];
  const three = [['1', 45, 200], ['2', 45, 300], ['3', 45, 400]] as [string, number, number][];
  it('takes a label with two letters, a capital or a prime for the next of a column of labels', async () => {
    for (const id of ['4aa', '4A', '4a′', '4a']) expect(await cids([head, ...three, [id, 45, 500]], '1', '2', '3', id), id).toEqual(['']);
  });
  it('keeps the compound’s label that stands away from an axis with the same numbers', async () => {
    expect(await cids([head, ...three, ['4a', 300, 250]], '1', '2', '3', '4a')).toEqual(['4a']);
  });
});

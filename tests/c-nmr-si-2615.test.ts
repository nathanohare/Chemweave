// More of what was read wrong from typed or pasted text: NMR lists, ratios and melting points of
// Import SI, and the boiling points, densities and vapor pressures of PubChem's sources (coordinators #2615).
import { describe, expect, it } from 'vitest';
import { readDensity, readPressureAt } from '../src/chem/bench';
import { boilingAtOneAtm, readBoilingPoint } from '../src/chem/boiling-point';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { parsePeakReport } from '../src/chem/nmr/check';
import { densityCell, tempCell } from '../src/kb/compounds';
import { findRows, parseUserTable } from '../src/kb/tables';
import { peaks } from '../src/si/nmr';
import { newCompound, newPlan, parseCompound, parseData, parseMp } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { pdfSpectra } from '../src/si/si-import-spectra';

// no source needed: every number here is the example text's own, read back, its °C from K or °F, or carried to
// 1 atm by the app's own equation, which tests/kb-bp-calibration.test.ts checks.

const check = (text: string): number[][] => parsePeakReport(text).lists.map((l) => l.peaks.map((p) => p.value));
const si = (text: string): number[] => peaks(text).map((p) => p.shift);
/** Both readers give one list with these shifts. */
const reads = (text: string, shifts: number[]): void => {
  expect(check(text), text).toEqual([shifts]);
  expect(si(text), text).toEqual(shifts);
};
const imported = (line: string): { values: Record<string, Record<string, unknown>>; unread: string } => {
  const c = parseCompound('1', 'Example', []);
  parseData(line, c);
  return { values: c.values as Record<string, Record<string, unknown>>, unread: c.unrecognised.join(' | ') };
};
/** Both density readers give this value (null: none). */
const density = (text: string, v: number | null): void => {
  expect(readDensity([text]), text).toBe(v);
  expect(densityCell(text)?.value ?? null, text).toBe(v);
};

describe('NMR lists', () => {
  it('takes no relaxation time for a proton shift', () => {
    reads('1H NMR δ 7.26 (s, 1H); T1 (2.50, inversion recovery)', [7.26]);
    reads('1H NMR δ 7.26 (s, 1H); T2 (0.80, CPMG)', [7.26]);
    reads('1H NMR δ H1 (7.26, d, J = 8.0 Hz), H2 (2.50, s)', [7.26, 2.5]);
  });

  it('leaves out the last literature shift before a final period', () => {
    reads('13C NMR δ 170.5; 60.2; 21.3; lit. 170.3; 60.1; 21.1.', [170.5, 60.2, 21.3]);
    reads('13C NMR δ 170.5; 60.2; 21.3; lit. 170.3; 60.1; 21.1', [170.5, 60.2, 21.3]);
  });

  it('keeps a proton shift with its details after the word Product', () => {
    reads('1H NMR δ 7.25 (s, 1H); Product 4.25 (q, 2H), 1.25 (t, 3H)', [7.25, 4.25, 1.25]);
    expect(si('1H NMR δ 7.25 (s, 1H). See compound 4 (s-cis form).')).toEqual([7.25]);
  });

  it('takes no external lock for the solvent beside water or an acid at a temperature', () => {
    for (const t of ['water (25 °C)', 'TFA (298 K)', 'water', 'H2O (rt)']) expect(reportSolvent(`1H NMR (400 MHz, ${t}, C6D6 external lock) δ 7.26 (s, 1H)`)?.solvent ?? null, t).not.toBe('C6D6');
    // (what is only dissolved in the lock's solvent still leaves it the solvent)
    expect(reportSolvent('1H NMR (400 MHz, 5% TFA, CDCl3 lock) δ 7.26 (s, 1H)')?.solvent).toBe('CDCl3');
  });

  it('finds a carbon column whose heading says what was decoupled after a comma', () => {
    const found = (head: string, q: string): number => findRows(parseUserTable(`Compound\t${head}\nA\t128.4\nB\t60.2`, 'T', 't')!, q).length;
    expect(found('δ 13C, 1H-decoupled (ppm)', '128.6')).toBe(1);
    expect(found('13C, 1H-decoupled (ppm)', '128.6')).toBe(1);
    expect(found('δ 13C (1H-decoupled) (ppm)', '128.6')).toBe(1);
    expect(found('δ 31P, 1H and 13C decoupled (ppm)', '128.6')).toBe(0);
  });
});

describe('boiling points', () => {
  it('reads the pressure after a distillation column', () => {
    const bp = readBoilingPoint(['distillation column, pressure 10 mm: 118 °C']);
    expect(bp?.from).toMatchObject({ c: 118 });
    expect(bp?.c).toBeCloseTo(boilingAtOneAtm(118, 10), 5);
    expect(tempCell('distillation column, pressure 10 mm: 118 °C', 'bp')).toMatchObject({ estimate: true });
    // (a column's length is still none)
    expect(readBoilingPoint(['column 10 mm: 118 °C'])).toMatchObject({ c: 118, estimate: false });
  });

  it('reads a pressure with five or more decimals and a power of ten', () => {
    for (const t of ['1.01325 × 10⁵ Pa: 100 °C', '1.013250 x 10^5 Pa: 100 °C']) {
      expect(readBoilingPoint([t]), t).toMatchObject({ c: 100, estimate: false });
      expect(tempCell(t, 'bp')?.value, t).toBe(100);
    }
  });

  it('carries each end of a range from its own pressure to 1 atm', () => {
    const [a, b] = [boilingAtOneAtm(100, 10), boilingAtOneAtm(120, 20)].map(Math.round);
    expect(tempCell('100–120 °C at 10–20 mm Hg', 'bp')?.value).toBe(`${a}–${b}`);
    expect(tempCell('10-20 mm Hg: 100-120 °C', 'bp')?.value).toBe(`${a}–${b}`);
    expect(tempCell('100–120 °C at 10 mm Hg', 'bp')?.value).toBe(`${a}–${Math.round(boilingAtOneAtm(120, 10))}`);
  });
});

describe('densities and vapor pressures', () => {
  it('takes no density of a solution whose strength has four decimals', () => {
    density('1.012 g/mL (0.1000 M in water)', null);
    expect(readDensity(['1.012 g/mL (0.1000 M in water)', '0.789 g/mL'])).toBe(0.789);
  });

  it('reads the pure density before a solution’s after a comma', () => {
    density('0.98 g/mL (pure), 1.07 g/mL (1 M)', 0.98);
    density('0.98 g/mL (pure, 20 °C), 1.07 g/mL (10% aq.)', 0.98);
    density('1.07 g/mL at 20 °C, 10% aq.', null);
  });

  it('takes no solution’s specific gravity at a temperature with no unit', () => {
    density('Specific gravity (10% solution) at 25: 1.08', null);
    density('Specific gravity (10% solution) at 25 °C: 1.08', null);
    density('Specific gravity at 25: 1.08', 1.08);
  });

  it('takes no vapor density against another gas for a density', () => {
    density('1.53 (vapor density relative to nitrogen)', null);
    density('1.53 (vapor density relative to air)', null);
    density('0.98 (vapor density relative to nitrogen 1.53)', 0.98);
  });

  it('takes no pressure in bars for a density', () => {
    for (const u of ['bars', 'bar', 'hPa', 'Pa', 'torr', 'psi']) expect(densityCell(`Specific gravity at 20 °C, 1.013 ${u}: 0.98`)?.value, u).toBe(0.98);
  });

  it('keeps a vapor pressure positive after a temperature below zero', () => {
    expect(readPressureAt(['-10 °C: 2 kPa'])).toMatchObject({ kPa: 2, at: -10 });
    expect(readPressureAt(['-5 kPa'])).toMatchObject({ kPa: -5 });
  });
});

describe('Import SI', () => {
  it('gives no spectrum of a page the compound beside a row of labels', async () => {
    type Spot = [text: string, x0: number, y: number];
    const cids = async (list: Spot[], ...ids: string[]) => {
      const spans = list.map(([text, x0, y]) => ({ text, x0, x1: x0 + 5 * text.length, y0: y - 8, y1: y + 2, size: 10, bold: false, italic: false, font: 'Helvetica' }));
      const pdf = { spans: async () => spans, size: async () => [600, 800], cut: async () => ({ data: new Uint8Array([1]), ext: '.png' }) } as unknown as PdfPages;
      return (await pdfSpectra(pdf, { ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) }, [1])).map((s) => s.cid);
    };
    const labels: Spot[] = ['1', '2', '3', '4a'].map((t, i): Spot => [t, 45, 150 + 150 * i]);
    const heads: Spot[] = [0, 1, 2, 3].map((i): Spot => ['1H NMR (500 MHz, CDCl3)', 60, 60 + 150 * i]);
    expect(await cids([...heads, ...labels], '1', '2', '3', '4a')).toEqual(['', '', '', '']);
    expect(await cids([heads[0], ...labels.slice(0, 3), ['12a', 300, 250]], '1', '2', '3', '12a')).toEqual(['12a']);
  });

  it('takes no yield after a purification for the ee', () => {
    expect(imported('ee 90% before recrystallization, 72% after chromatography (isolated yield).').values.ee?.value ?? '').not.toContain('72');
    expect(imported('ee 90% before recrystallization, 97% after.').values.ee?.value).toContain('97');
  });

  it('keeps a sentence after a dr', () => {
    const { values, unread } = imported('dr = 6:1 before recrystallization, 10:1 after. Product decomposed.');
    expect(values.dr?.value).toBe('10:1');
    expect(unread).toContain('Product decomposed');
    expect(imported('dr = 6:1 before recrystallization, 10:1 after (NMR). Product decomposed.')).toMatchObject({ values: { dr: { value: '10:1', method: 'NMR' } } });
  });

  it('reads a melting point in °F or K as °C', () => {
    expect(parseMp('mp: 120 °C (loses H2O), 248 °F.').value).toBe('120');
    expect(parseMp('mp 248 °F').value).toBe('120');
    expect(parseMp('mp 248–250 °F').value).toBe('120–121.1');
    expect(parseMp('mp 393 K').value).toBe('119.9');
    expect(parseMp('mp 120 °C (EtOH)')).toEqual({ value: '120', solvent: 'EtOH' });
    expect(parseMp('mp 120 (KBr)').value).toBe('120');
  });
});

// More of what was read wrong from typed or pasted text: NMR lists, ratios and melting points of
// Import SI, and the boiling points, densities and vapor pressures of PubChem's sources (coordinators #2615).
import { describe, expect, it } from 'vitest';
import { readDensity, readPressureAt } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { parsePeakReport } from '../src/chem/nmr/check';
import { densityCell, tempCell } from '../src/kb/compounds';
import { findRows, parseUserTable } from '../src/kb/tables';
import { peaks } from '../src/si/nmr';
import { newCompound, newPlan, parseCompound, parseData, parseMp } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { pdfSpectra } from '../src/si/si-import-spectra';

// no source needed: every number here is the example text's own, read back, or its °C from K or °F. Those carried to
// 1 atm were calculated by hand from the equation of P. W. Atkins and J. de Paula, Physical Chemistry (Clausius–Clapeyron with
// Trouton's 88 J/(mol·K)) and its correction of 0.61: Tb = T(1 + L/(10.585 + 0.61L)), L = ln(760/P), T in kelvin.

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
    // (an atom called T1 has its shift)
    reads('1H NMR δ T1 (7.65, 1H, s), T2 (7.50, 1H, d, J = 8.0 Hz), 2.35 (s, 3H)', [7.65, 7.5, 2.35]);
  });

  it('leaves out the last literature shift before a final period', () => {
    reads('13C NMR δ 170.5; 60.2; 21.3; lit. 170.3; 60.1; 21.1.', [170.5, 60.2, 21.3]);
    reads('13C NMR δ 170.5; 60.2; 21.3; lit. 170.3; 60.1; 21.1', [170.5, 60.2, 21.3]);
  });

  it('keeps a proton shift with its details after the word Product', () => {
    reads('1H NMR δ 7.25 (s, 1H); Product 4.25 (q, 2H), 1.25 (t, 3H)', [7.25, 4.25, 1.25]);
    for (const t of ['See compound 4 (s-cis form)', 'See Figure 2.1 (s)', 'See compound 3.1 (s)', 'see product 3.1 (s)', 'Table 2.1 (s, 3H)', 'Product 3.1 (mp 120 °C)']) expect(si(`1H NMR δ 7.25 (s, 1H). ${t}.`), t).toEqual([7.25]);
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
    for (const more of ['CD3OD, ppm', 'D2O, ppm', '(CD3)2CO, ppm', '(CD3)2SO, ppm', '101MHz, ppm']) expect(found(`δ 13C, 1H-decoupled (${more})`, '128.6'), more).toBe(1);
    expect(found('δ 13C (1H-decoupled) (ppm)', '128.6')).toBe(1);
    // (a nucleus named in capitals, or by its letters after the δ, is still one)
    for (const h of ['CARBON shift, 1H-decoupled (ppm)', 'CARBON shift, 101MHz (ppm)', 'δCO (ppm)', 'δCO, 1H-decoupled (ppm)']) expect(found(h, '128.6'), h).toBe(1);
    expect(found('δ 31P, 1H and 13C decoupled (ppm)', '128.6')).toBe(0);
  });
});

describe('boiling points', () => {
  it('reads the pressure after a distillation column', () => {
    const bp = readBoilingPoint(['distillation column, pressure 10 mm: 118 °C']);
    expect(bp?.from).toMatchObject({ c: 118 });
    // (L = 4.331: 391.15 × (1 + 4.331/13.226) = 519.2 K)
    expect(bp?.c).toBeCloseTo(246.1, 1);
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
    // (100 °C at 10 mmHg: 495.3 K; 120 °C at 20 mmHg, L = 3.638: 504.8 K; 120 °C at 10 mmHg: 521.9 K)
    expect(tempCell('100–120 °C at 10–20 mm Hg', 'bp')?.value).toBe('222–232');
    expect(tempCell('10-20 mm Hg: 100-120 °C', 'bp')?.value).toBe('222–232');
    expect(tempCell('100–120 °C at 10 mm Hg', 'bp')?.value).toBe('222–249');
    // (a narrow range was measured at one pressure that wavered: both ends at its first, 118 and 120 °C at 10 mmHg)
    expect(tempCell('118-120 °C at 10-12 mm Hg', 'bp')?.value).toBe('246–249');
    expect(tempCell('-80 to -78 °C at 380 mm Hg', 'bp')?.value).toMatch(/^−\d+ to −\d+$|^−\d+–−\d+$/);
    // (110 °C was measured at 1 atm, and 70 °C at 40 mmHg comes out higher than that: no estimate)
    expect(tempCell('70-110 °C at 40-760 mm Hg', 'bp')?.value ?? null).toBeNull();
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
    density('1.53 (vapor density relative to N₂)', null);
    density('1.53 (vapor density relative to air)', null);
    density('0.98 (vapor density relative to nitrogen 1.53)', 0.98);
  });

  it('takes no pressure in bars for a density', () => {
    for (const u of ['bars', 'bar', 'hPa', 'Pa', 'torr', 'psi']) expect(densityCell(`Specific gravity at 20 °C, 1.013 ${u}: 0.98`)?.value, u).toBe(0.98);
  });

  it('keeps a vapor pressure positive after a temperature below zero', () => {
    expect(readPressureAt(['-10 °C: 2 kPa'])).toMatchObject({ kPa: 2, at: -10 });
    expect(readPressureAt(['-20 to -10 °C: 2 kPa'])?.kPa).toBe(2);
    // (a number below zero that is said to be a pressure stays so)
    for (const [t, v] of [['-5 kPa', -5], ['-5 ± 1 kPa', -5], ['-5 to -3 kPa', -3], ['-.5 kPa', -0.5]] as const) expect(readPressureAt([t])?.kPa, t).toBe(v);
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
    for (const t of ['isolated yield', 'isolated yield, 45 mg', 'combined isolated yield']) expect(imported(`ee 90% before recrystallization, 72% after chromatography (${t}).`).values.ee?.value ?? '', t).not.toContain('72');
    for (const t of ['', ' recrystallization (65% yield)', ' recrystallization (yield 60%)', ' recrystallization in 70% yield', ' recrystallization with no loss of yield']) expect(imported(`ee 90% before recrystallization, 97% after${t}.`).values.ee?.value, t).toContain('97');
  });

  it('keeps a sentence after a dr', () => {
    const { values, unread } = imported('dr = 6:1 before recrystallization, 10:1 after. Product decomposed.');
    expect(values.dr?.value).toBe('10:1');
    expect(unread).toContain('Product decomposed');
    expect(imported('dr = 6:1 before recrystallization, 10:1 after (NMR). Product decomposed.')).toMatchObject({ values: { dr: { value: '10:1', method: 'NMR' } } });
    expect(imported('dr 6:1 before chromatography, 97:3 after recrystallization from i. PrOH.').unread).toContain('from i. PrOH');
  });

  it('reads a melting point in °F or K as °C', () => {
    expect(parseMp('mp: 120 °C (loses H2O), 248 °F.')).toMatchObject({ value: '120' });
    // (what it loses is no solvent it was crystallized from)
    expect(parseMp('mp: 120 °C (loses H2O), 248 °F.').solvent).toBeUndefined();
    expect(parseMp('mp 120 °C (EtOH)').solvent).toBe('EtOH');
    // (68 °F is 20 °C, not −20 °C)
    expect(parseMp('mp: −20 °C (Tg, DSC), 68 °F.').value).toBe('20');
    // (a number with far too many decimals is still read)
    expect(parseMp(`mp 393.${'0'.repeat(120)} K`).value).toMatch(/^119\.85/);
    expect(parseMp('mp 248 °F').value).toBe('120');
    expect(parseMp('mp 248–250 °F').value).toBe('120–121.1');
    expect(parseMp('mp 393 K').value).toBe('119.9');
    expect(parseMp('mp 120 °C (EtOH)')).toEqual({ value: '120', solvent: 'EtOH' });
    expect(parseMp('mp 120 (KBr)').value).toBe('120');
  });
});

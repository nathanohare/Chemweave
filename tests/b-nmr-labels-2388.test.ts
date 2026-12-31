/**
 * Batches 16 and 17 of the low findings (coordinators #2388, #2181, #2169, #2185, #2455): labels, ranges in words, the literature's
 * lists and pH values in a typed ¹H or ¹³C list, read alike by Check NMR Data and an SI Project; headings written "RMN 13C"; and
 * raised signs in LaTeX titles.
 */
import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { delatex } from '../src/document/references';
import { couplings, readPeaks } from '../src/si/nmr';
import { parseCompound, parseData, type ImportedCompound } from '../src/si/si-import';
import { newPara } from '../src/si/si-import-read';

// The numbers only try how a list is typed: they are round values inside the usual ranges of each group (carbons 0 to 220 ppm, protons 0 to 12 ppm:
// E. Pretsch, P. Bühlmann, M. Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer, 2009), of no measured compound.
const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ';
type Shifts = (number | [number, number])[];
const check = (text: string): Shifts => parsePeakReport(text).lists.flatMap((l) => l.peaks.map((p) => (p.lo === p.hi ? p.lo : [p.lo, p.hi] as [number, number])));
const si = (text: string): Shifts => readPeaks(text).peaks.map((p) => (p.end === null ? p.shift : [Math.min(p.shift, p.end), Math.max(p.shift, p.end)]));
/** Both readers give these shifts. */
const read = (text: string, shifts: Shifts) => {
  expect(check(text), `Check NMR Data: ${text}`).toEqual(shifts);
  expect(si(text), `SI Project: ${text}`).toEqual(shifts);
};
const compound = (text: string): ImportedCompound => {
  const c = { values: {}, spectra: [], unrecognised: [], notes: [], warnings: [] } as unknown as ImportedCompound;
  parseData(text, c);
  return c;
};

describe('Labels and literature values in typed NMR lists (coordinators #2388)', () => {
  it('whole numbers after labels are shifts, also after a shift with decimals or with no commas', () => {
    read(`${C}170.5, C-1 145, C-2 136`, [170.5, 145, 136]);
    read(`${C}C1 145 C2 136 C3 21`, [145, 136, 21]);
    read(`${C}170.5, C-1 145, C-3 136 ppm, 14.1`, [170.5, 145, 136, 14.1]);
    // (not where the labels don't go up)
    expect(check(`${C}170.5, C-7 145, C-1 12`)).toEqual([170.5]);
  });
  it('a range in words is one range, after "from", with a capital and above 100 ppm', () => {
    read(`${H}from 7.26 to 7.20 (m, 2H), 1.20 (s, 3H)`, [[7.2, 7.26], 1.2]);
    read(`${H}7.26 To 7.20 (m, 2H), 1.20 (s, 3H)`, [[7.2, 7.26], 1.2]);
    read(`${C}169.0 to 168.0, 14.1`, [[168, 169], 14.1]);
    // (two far apart are none)
    expect(check(`${C}169.0 to 128.0, 14.1`)).toEqual([169, 128, 14.1]);
  });
  it('a multiplicity before a bracket that starts with a label and a coupling is read', () => {
    read(`${H}4.12 q (OCH2, J = 7.1 Hz, 2H), 1.20 (s, 3H)`, [4.12, 1.2]);
    for (const j of ['J(H,H)', '³J(H,H)', '3J(H-H)', 'JHH']) read(`${H}4.12 q (OCH2, ${j} = 7.1 Hz, 2H), 1.20 (t, 3H)`, [4.12, 1.2]);
    expect(parsePeakReport(`${H}4.12 q (OCH2, J = 7.1 Hz, 2H)`).lists[0].peaks[0]).toMatchObject({ mult: 'q', j: [7.1], n: 2 });
  });
  it('couplings with their own Hz before the J are read', () => {
    expect(parsePeakReport(`${H}7.26 (ddd, 10.2 Hz, 7.5 Hz, J = 2.0 Hz, 1H)`).lists[0].peaks[0].j).toEqual([10.2, 7.5, 2]);
    expect(parsePeakReport(`${H}7.26 (ddd, J = 10.2 Hz, 7.5 Hz, 2.0 Hz, 1H)`).lists[0].peaks[0].j).toEqual([10.2, 7.5, 2]);
  });
  it('a literature list before the measured one is left out, with no δ or the sample’s name between', () => {
    read('13C NMR (101 MHz, CDCl3) lit. 175.0, 61.0; found: 170.5, 60.5', [170.5, 60.5]);
    read('13C NMR (101 MHz, CDCl3) lit. δ 175.0. Sample found δ 170.5, 60.5', [170.5, 60.5]);
    read('13C NMR (101 MHz, CDCl3) lit. 175.0, 61.0; found 170.5, 60.5', [170.5, 60.5]);
    read(`${C}170.5, 60.5; lit. δ 175.0, 61.0`, [170.5, 60.5]);
    // (a mass found after the list is no shift: ethyl benzoate, C9H10O2, [M+Na]⁺ 173.0573)
    read('13C NMR (101 MHz, CDCl3) lit. 166.6, 60.9, 14.3; HRMS calcd 173.0573, found: 173.0570', [166.6, 60.9, 14.3]);
    for (const ms of ['ESI-MS calculated for C9H10O2Na 173.0573', 'MS (ESI) calculated 173.0573', 'LC-MS calcd 173.0573']) read(`13C NMR (101 MHz, CDCl3) lit. 166.6, 60.9, 14.3; ${ms}, found: 173.0570`, [166.6, 60.9, 14.3]);
  });
  it('a literature list of whole numbers with semicolons is left out', () => {
    read(`${C}170.5, 60.5; lit. 175; 61`, [170.5, 60.5]);
    // (one compared value, then the list's next shift)
    read(`${C}170.5, lit. 171, 60.5`, [170.5, 60.5]);
  });
  it('the literature’s couplings in a peak’s details or in the next bracket are not the peak’s', () => {
    const inside = `${H}7.26 (d, J = 8.0 Hz, lit. 7.30, d, J = 8.1 Hz, 1H), 1.20 (s, 3H)`, after = `${H}7.26 (s, 1H) (reported δ 7.30, d, J = 8.1 Hz), 1.20 (s, 3H)`;
    expect(parsePeakReport(inside).lists[0].peaks[0]).toMatchObject({ j: [8], n: 1 });
    expect(couplings(inside).map((x) => x.value)).toEqual([8]);
    expect(couplings(after)).toEqual([]);
    read(after, [7.26, 1.2]);
    const nested = `${H}7.26 (d, J = 8.0 Hz, 1H, lit. δ 7.30 (d, J = 8.1 Hz)), 1.20 (s, 3H)`;
    read(nested, [7.26, 1.2]);
    expect(couplings(nested).map((x) => x.value)).toEqual([8]);
    expect(couplings(`${H}7.26 (quint, J = 7.0 Hz, 2H; lit. 7.30, quint, J = 7.1 Hz)`).map((x) => x.value)).toEqual([7]);
    // (a measured one after the literature's stays)
    expect(couplings(`${H}7.26 (d, lit. 7.30, d, J = 8.1 Hz; J = 8.0 Hz, 1H)`).map((x) => x.value)).toEqual([8]);
  });
  it('a decimal point typed as any raised dot is one', () => {
    for (const dot of ['·', '∙', '⋅', '•', '・', '˙']) read(`${C}170${dot}5, 128${dot}4, 14${dot}1`, [170.5, 128.4, 14.1]);
    // (not one that parts two shifts)
    expect(si(`${C}170.5•128.4•14.1`)).toEqual([170.5, 128.4, 14.1]);
    expect(si(`${C}128•130, 14.1`)).toEqual([128, 130, 14.1]);
  });
  it('a label glued to the δ before a labeled shift in a bracket is no shift', () => {
    read('13C NMR (101 MHz, CDCl3) δC1, 14, C2 (21.0)', [14, 21]);
  });
  it('whole numbers after a count, with no header or δ, are all read', () => {
    read('13C NMR: 171 (2×C); 97', [171, 97]);
    read('13C NMR: 177 ppm (2C); 97', [177, 97]);
    read('13C{1H} NMR (CDCl3): 171 (2×C); 97', [171, 97]);
  });
  it('a pH after protons labeled o and m in brackets is no shift', () => {
    read(`${H}7.35 (d, 2H, oH), 7.20 (d, 2H, mH), pH 7.4`, [7.35, 7.2]);
    // (one with a proton's multiplicity is the para proton's)
    read(`${H}7.35 (d, 2H, oH), 7.20 (d, 2H, mH), pH 7.05 (m)`, [7.35, 7.2, 7.05]);
    // (a proton's own label before its shift is read)
    expect(si(`${H}oH 7.50, mH 7.35, pH 7.20`)).toEqual([7.5, 7.35, 7.2]);
  });
  it('the second pH of several buffers is no shift', () => {
    read(`${C}170.5, 14.1; in buffers of pH 7.4, 9.0`, [170.5, 14.1]);
    // (a shift after the one pH is read)
    read('1H NMR (400 MHz, D2O) δ 7.26 (s, 1H); in buffers of pH 7.4, 4.79 (s, 1H)', [7.26, 4.79]);
  });
});

describe('Import SI and references (coordinators #2169, #2185, #2455)', () => {
  it('a heading written "RMN 13C" or "NMR 13C" starts a spectrum', () => {
    const c = compound('mp 120 °C. RMN 1H (400 MHz, CDCl3) δ 7.26 (s, 1H). NMR 13C (101 MHz, CDCl3) δ 170.5.');
    expect((c.values.nmr as unknown as { nucleus: string; text: string }[]).map((r) => [r.nucleus, r.text])).toEqual([
      ['1H', '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).'], ['13C', '13C NMR (101 MHz, CDCl3) δ 170.5.'],
    ]);
    // (also at the start of a paragraph, and after the procedure)
    for (const text of ['RMN 13C (101 MHz, CDCl3) δ 170.5.', 'The product was purified by column chromatography. NMR 13C (101 MHz, CDCl3) δ 170.5.'])
      expect((parseCompound('1', 'Example', [newPara([{ text }])]).values.nmr as unknown as { text: string }[])?.[0]?.text, text).toBe('13C NMR (101 MHz, CDCl3) δ 170.5.');
    // (an experiment's name in a sentence is no heading)
    expect(compound('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H). NMR 2D experiments confirmed the structure.').values.nmr).toHaveLength(1);
  });
  it('the ee of a starting material with how it was measured is not the product’s', () => {
    const c = compound('94% ee (Chiralpak AD-H) in starting material, 99% ee product.');
    expect(c.values.ee).toEqual({ value: '99% ee' });
    expect(c.unrecognised).toEqual(['94% ee (Chiralpak AD-H) in starting material']);
    expect(compound('er 96:4 (SFC, OD-H) in the recovered starting material, er 99:1.').values.ee).toEqual({ value: '99:1 er' });
    for (const of of ['in the recovered starting material 1a', 'of starting material 1a', 'for the starting material (S)-1a', 'in the starting material rac-12']) {
      expect(compound(`94% ee (HPLC) ${of}.`).values.ee, of).toBeUndefined();
      expect(compound(`94% ee (HPLC) ${of}, 99% ee product.`).values.ee, of).toEqual({ value: '99% ee' });
    }
    expect(compound('99% ee (Chiralpak AD-H) in precursor-directed synthesis.').values.ee).toMatchObject({ value: '99% ee' });
  });
  it('a sign raised without braces or math signs has no caret left', () => {
    expect(['R^\\bullet', 'x^\\ast y', 'R^{\\bullet}', '10^\\circ C', '$10^\\circ$C'].map(delatex)).toEqual(['R•', 'x∗ y', 'R•', '10° C', '10°C']);
  });
});

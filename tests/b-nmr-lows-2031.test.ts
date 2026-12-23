// no source needed: the shifts, couplings and solvents below are made-up numbers in the shape of a report's text; the tests are of how the text is read
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings, peaks, solventOf } from '../src/si/nmr';

const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI Project read, list by list for the first. */
const checked = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const listed = (t: string) => peaks(t).map((p) => p.shift);
const both = (t: string, shifts: number[]) => { expect(checked(t), t).toEqual([shifts]); expect(listed(t), t).toEqual(shifts); };

describe('how NMR reports are read, third part', () => {
  it('an m/z, an exact mass and an αD after the list are no shifts', () => {
    for (const after of ['m/z 123.0443', 'exact mass 123.0443', 'Exact mass: 123.0443', 'αD 25.3', 'αD = +25.3', 'αD −25.3', 'α20D +25.3']) both(`${C}171.4, 60.5; ${after}`, [171.4, 60.5]);
  });
  it('a label with its shift, unit and group in brackets gives the shift', () => {
    both(`${C}C1 (170.5 ppm, C=O), C2 (128.4 ppm, CH)`, [170.5, 128.4]);
    expect(peaks(`${C}C1 (170.5 ppm, C=O)`)[0].details).toBe('C=O');
    both('13C NMR (101 MHz, CDCl3): C1 (170.5 ppm), C2 (128.4 ppm)', [170.5, 128.4]);
    both(`${C}C-1 (170,5 ppm), C-2 (128,4 ppm)`, [170.5, 128.4]);
    expect(listed(`${C}C-1 (170,5 ppm, C=O), C-2 (128,4 ppm, CH)`)).toEqual([170.5, 128.4]);
  });
  it('the atoms of another nucleus give their shifts in its own list only', () => {
    expect(listed('29Si NMR (79 MHz, CDCl3) δ Si1 (−5.2 ppm), Si2 (7.1 ppm)')).toEqual([-5.2, 7.1]);
    expect(listed(`${C}C1 (170.5), T1 (2.50)`)).toEqual([170.5]);
  });
  it('a proton range with decimal commas and no brackets is one range', () => {
    expect(peaks(`${H}7,26–7,20, 2.10 (s, 3H)`)).toMatchObject([{ shift: 7.26, end: 7.2 }, { shift: 2.1 }]);
    expect(peaks(`${H}7,26–7,20 m (5H)`)).toMatchObject([{ shift: 7.26, end: 7.2 }]);
    expect(peaks(`${H}7,26–7,20 m, 2,10 s`)).toMatchObject([{ shift: 7.26, end: 7.2 }, { shift: 2.1 }]);
    // (whole numbers stay as they are)
    both(`${C}171,60,21`, [171, 60, 21]);
  });
  it('a heading written NMR 13C or RMN de 13C starts the list', () => {
    both('Rf = 0,35; 1,25 g. RMN 13C (101 MHz, CDCl3) δ 171, 60, 21', [171, 60, 21]);
    both('Rf = 0.35. RMN de ¹³C (101 MHz, CDCl3): 171.4, 60.5', [171.4, 60.5]);
    both('Rf = 0,35. NMR 13C (101 MHz, CDCl3): 171,4, 60,5', [171.4, 60.5]);
  });
  it('the fragments of a mass spectrum after a 13C list are no shifts in the SI Project', () => {
    both(`${C}196.0, 137.1, 132.4; 310, 105, 77`, [196, 137.1, 132.4]);
    both(`${C}196.0, 137.1, 132.4, 310, 205, 77`, [196, 137.1, 132.4]);
    both(`${C}196.0, 137.1, 132.4, 1234, 310, 105, 77`, [196, 137.1, 132.4]);
  });
  it('Check NMR Data reads the shifts of carbenes up to 400', () => {
    both(`${C}340.4 (C=Cr), 216.0, 60.5`, [340.4, 216, 60.5]);
    both(`${C}350, 216, 60, 21`, [350, 216, 60, 21]);
    both(`${C}171.4, 60.5, 401.2`, [171.4, 60.5]);
    both(`${C}223, 216, 355, 60`, [223, 216, 355, 60]);
    both(`${C}171.4 (C=O), 340.4 (C=Cr), 60.5`, [171.4, 340.4, 60.5]);
    // (never a mass or a wavelength after the list)
    for (const after of ['Mass: 311.2', 'LCMS: 311.2 [M+H]+', 'MW = 310.4', 'λ 365.5', '310 (100), 105 (40), 77 (20)', '310 (M+), 105, 77']) both(`${C}171.4, 60.5. ${after}`, [171.4, 60.5]);
    both(`${C}171.4, 60.5, 330 nm`, [171.4, 60.5]);
  });
  it('a heading Carbon-13 NMR has the limits of a 13C list', () => {
    both('Carbon-13 NMR (101 MHz, CDCl3) δ 171.4, 60.5, 1234', [171.4, 60.5]);
    expect(checked('1H NMR δ 7.26 (s, 1H). Carbon-13 NMR (101 MHz, CDCl3) δ 187.0, 21.4')).toEqual([[7.26], [187, 21.4]]);
  });
  it('literature shifts after the measured ones are left out', () => {
    both(`${H}7.26 (s, 1H), 2.10 (s, 3H); cf. lit. CDCl3: δ 7.30 (s, 1H), 2.15 (s, 3H)`, [7.26, 2.1]);
    both(`${H}7.26 (s, 1H). In agreement with literature values δ 7.27 (s, 1H)`, [7.26]);
    // (one among them goes alone)
    both(`${H}5.30 (s, 1H), lit. value δ 5.32 (s), 2.10 (s, 3H)`, [5.3, 2.1]);
    // (nor the second end of a literature range, joined by a hyphen, a dash or a word)
    for (const range of ['5.32-5.35', '5.32–5.35', '5.32 – 5.35', '5.35 to 5.32']) both(`${H}5.30 (s, 1H), lit. δ ${range} (m, 1H), 2.10 (s, 3H)`, [5.3, 2.1]);
    both(`${H}5.30 (s, 1H) [lit. δ 5.32], 2.10 (s, 3H)`, [5.3, 2.1]);
    both(`${H}5.30 (s, 1H); lit. δ 5.32 (s, 1H); 2.10 (s, 3H)`, [5.3, 2.1]);
    // (a CF3 group is no "cf.")
    both(`${C}171.4 (C=O), CF3 δ 123.1 (q, J = 272 Hz), 60.5, 21.0`, [171.4, 123.1, 60.5, 21]);
    both(`${C}124.1 CF3, δ 21.0 CH3, δ 14.1 CH3`, [124.1, 21, 14.1]);
    expect(listed(`${H}7.26 (s, 1H); lit. δ 7.30 (s, 1H). ¹³C NMR (101 MHz, CDCl3) δ 171.4, 60.5`)).toEqual([7.26, 171.4, 60.5]);
    // (up to the next list, and never a list's own shifts)
    expect(listed(`${C}171.4, 60.5; lit. δ 171.5, 60.6. 13C NMR δ 20.1`)).toEqual([171.4, 60.5, 20.1]);
    both(`${H.replace('δ ', '')}cf. lit. CDCl3: δ 7.26 (s, 1H)`, [7.26]);
  });
  it('a ratio of isomers beside the list is no shift', () => {
    for (const ratio of ['3:1 dr', '95:5 e.r.', '2:1 mixture of rotamers', 'cis/trans = 4:1', '4:1 cis/trans', '3:1 E:Z', 'anti:syn = 5:1', '3:1 rotamers']) both(`${C}171.4, 60.5, ${ratio}`, [171.4, 60.5]);
  });
  it('whole-number shifts between ones with a label in brackets are read', () => {
    both(`${C}14 (C2), 21, 128.4 (C3), 130`, [14, 21, 128.4, 130]);
    both('13C NMR (101 MHz, CDCl3): 197 (q, JCF = 32.1 Hz), 135; 131', [197, 135, 131]);
  });
  it('the locants of a name in the list are no shifts', () => {
    both(`${C}21.0, 1,2,3-trichlorobenzene, 60.5`, [21, 60.5]);
  });
  it('whole-number shifts after labels with commas are read', () => {
    both('13C NMR (101 MHz, CDCl3) δC1, 171, C2, 60', [171, 60]);
    both('13C NMR (101 MHz, CDCl3) δC1, 171, C2, 60, C3, 21; HRMS (ESI) 123.0443', [171, 60, 21]);
    both('13C NMR (101 MHz, CDCl3) δC 171, 128, 60', [171, 128, 60]);
  });
  it('every coupling is read with a semicolon or another J between', () => {
    const js = (t: string) => [parsePeakLists(t)[0].peaks[0].j, couplings(t).map((c) => c.value)];
    expect(js(`${H}7.26 (dd, J = 8,0(2); 2,0(1) Hz, 1H)`)).toEqual([[8, 2], [8, 2]]);
    expect(js(`${H}7.26 (ddd, J = 9.0 Hz; 8.0; 2.0 Hz, 1H)`)).toEqual([[9, 8, 2], [9, 8, 2]]);
    expect(js(`${H}7.26 (dd, 2JHH = 11.0(1), 3JHH = 4.5(1) Hz, 1H)`)).toEqual([[11, 4.5], [11, 4.5]]);
    expect(js(`${H}7.26 (ddd, J1 = 11.0, J2 = 4.5, J3 = 2.0 Hz, 1H)`)).toEqual([[11, 4.5, 2], [11, 4.5, 2]]);
  });
  it('a condition after the reference in a header, a solvent the sample shares with the literature, and a small shift of one isomer are read as they are', () => {
    expect(listed('13C NMR (101 MHz, CDCl3, δ 77.16, 25.0 °C)')).toEqual([]);
    expect(checked('13C NMR (101 MHz, CDCl3, δ 77.16, 25.0 °C)').flat()).toEqual([]);
    both('13C NMR (101 MHz, CDCl3, δ 170.5, 128.4)', [170.5, 128.4]);
    expect(solventOf('1H NMR (400 MHz), in accord with lit. in CDCl3: δ 7.26 (s, 1H)')).toBe('CDCl3');
    for (const with_ of ['agreement with the', 'agreement with that of the']) expect(solventOf(`1H NMR (400 MHz), in ${with_} lit. in CDCl3: δ 7.26 (s, 1H)`)).toBe('CDCl3');
    expect(listed(`${H}7.26 (s, 1H), minor isomer 2 (s), major: 2.10 (s, 3H)`)).toEqual([7.26, 2, 2.1]);
  });
});

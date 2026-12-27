import { describe, expect, it } from 'vitest';
import { parsePeakLists, parsePeakReport } from '../src/chem/nmr/check';
import { isAcidity, isCited, lastNumberEnd, preambleEnd, reportHeaders, withoutDecimalRatios, withoutLiteratureList } from '../src/chem/nmr/frequency';
import { withoutEarlyReference } from '../src/chem/nmr/known-peaks';
import { plainReport, withJoinedLabels, withoutGroupLabels, withRoundBrackets } from '../src/chem/nmr/shift-labels';
import { dataPart, readPeaks } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3)';
const H = '1H NMR (400 MHz, CDCl3)';

function both(text: string, expected: number[]): void {
  expect(readPeaks(text).peaks.map((p) => p.shift), text).toEqual(expected);
  expect(parsePeakLists(text).flatMap((l) => l.peaks.map((p) => p.value)), text).toEqual(expected);
}

describe('First reading of an NMR report', () => {
  it('finds the list after a header, with or without a shift marker', () => {
    // Ethyl acetate in CDCl3, Organometallics 2010, 29, 2176–2179, doi:10.1021/om100106e, Tables 1–2.
    for (const text of [
      `${C} δ 171.36, 60.49`,
      `${C}: 171.36, 60.49`,
      '¹³C NMR (101 MHz, CDCl₃) 𝛿 171.36, 60.49',
      '13C NMR (δ, ppm, 101 MHz, CDCl3, 25 °C): 171.36, 60.49',
    ]) {
      both(text, [171.36, 60.49]);
      expect(readPeaks(text).note, text).toBeNull();
    }
    expect(dataPart('13C NMR (CDCl3)')).toBe('');
    for (const heading of ['¹³C NMR', '13C APT-NMR', 'Carbon NMR', 'RMN 13C']) {
      const two = `${H}: 4.12 (q, 2H). [Example note] ${heading} (101 MHz, CDCl3) δ 171.36, 60.49 C`;
      expect(readPeaks(two).peaks.map((p) => p.shift), two).toEqual([4.12, 171.36, 60.49]);
    }
    const range = readPeaks(`${H} δ 4.12–2.05 (m, 2H)`);
    expect(range).toEqual({ peaks: [{ shift: 4.12, end: 2.05, details: 'm, 2H' }], note: null });
  });

  it('retains the first shift, the last number, and a late header', () => {
    // Shift tokens from doi:10.1021/om100106e, Tables 1–2. Signs, ranges, assignments and settings are parser inputs.
    const list = '13C NMR 171.36, C2 (60.49)';
    const bracketed = '13C NMR C1 (−171,36–−60,49 ppm, C=O), C2 (60.49)';
    const whole = '1H NMR 4 (q, 2H)';
    expect(preambleEnd(list)).toBe(list.indexOf('171.36'));
    expect(preambleEnd(bracketed)).toBe(bracketed.lastIndexOf('('));
    expect(preambleEnd(whole)).toBe(whole.indexOf('4'));
    const late = '13C NMR δ 171.36 (C=O), 60.49 (CH2) (101 MHz, CDCl3), 25 °C';
    expect(lastNumberEnd(late)).toBe(late.indexOf('60.49') + '60.49'.length);
    expect(reportHeaders(late)[0]).toMatchObject({ freq: '101', late: true });
  });

  it('distinguishes a bare C assignment from a temperature', () => {
    // Ethyl acetate shifts from doi:10.1021/om100106e, Table 2. The temperatures are made-up conditions.
    both(`${C} δ 171.36, 60.49 C`, [171.36, 60.49]);
    for (const tail of ['at 25 C', 'at 25 or 50 C', '298 K']) {
      both(`${C} δ 171.36, 60.49, ${tail}`, [171.36, 60.49]);
    }
  });

  it('reports shifts shortened before or after the decimal point', () => {
    // Shift magnitudes from doi:10.1021/om100106e, Table 2. The digit strings exercise padding, signs and rounding.
    for (const [typed, shift] of [['0000060.49', 60.49], ['0000014', 14], ['171.360000000', 171.36], ['171,360000000', 171.36], ['−0000021.04', -21.04]] as const) {
      const text = `${C} δ ${typed}, 14.19`;
      both(text, [shift, 14.19]);
      expect(readPeaks(text).note, typed).toContain('was read as');
      expect(parsePeakLists(text)[0]?.longNote, typed).toContain('was read as');
    }
    const text = `${C} δ 123456789012`;
    const note = '123456789012 was left out: too many digits for a shift.';
    expect(readPeaks(text).note).toBe(note);
    expect(parsePeakReport(text).leftOut).toEqual([note]);
  });

  it('blanks a literature bracket before the measured list', () => {
    const bracket = '(126 MHz, CDCl3)';
    // Shift tokens from doi:10.1021/om100106e, Table 2. The comparisons and reference numbers are made up.
    const list = '; δ 171.36, 60.49';
    const base = `${C}; `;
    for (const word of ['CF.', 'Compare', 'LIT.', 'Literature', 'Reported', 'Reported 12', 'Literature ¹²', 'REF. 12', 'lit. data']) {
      const before = `${base}${word} `;
      expect(withoutLiteratureList(before + bracket + list), word).toBe(before + ' '.repeat(bracket.length) + list);
    }
    // A bracketed reference number right after the word is blanked too.
    const cited = `${base}LIT.[12] ${bracket}${list}`;
    expect(withoutLiteratureList(cited)).toBe(`${base}LIT.${' '.repeat('[12]'.length + 1 + bracket.length)}${list}`);
    for (const b of ['(Cf. 126 MHz, CDCl3)', '[COMPARE 126 MHz, CDCl3]', '(Literature 126 MHz, CDCl3)', '[LIT. 126 MHz, CDCl3]']) {
      expect(withoutLiteratureList(base + b + list), b).toBe(base + ' '.repeat(b.length) + list);
    }
    expect(withoutLiteratureList(`${base}cf. ${bracket}`)).toBe(`${base}cf. ${bracket}`);
  });

  it('removes an early reference or just the comparison beside an early shift', () => {
    // Residual CDCl3 and ethyl acetate 13C shifts, doi:10.1021/om100106e, Table 2.
    const reference = '(CDCl3, δ 77.16)';
    const measured = '(δ 171.36, lit. 171.36)';
    expect(withoutEarlyReference(`13C NMR ${reference} (101 MHz, CDCl3)`)).toBe(`13C NMR ${' '.repeat(reference.length)} (101 MHz, CDCl3)`);
    expect(withoutEarlyReference(`13C NMR ${measured} (101 MHz, CDCl3)`)).toBe(`13C NMR (δ 171.36${' '.repeat(', lit. 171.36'.length)}) (101 MHz, CDCl3)`);
  });

  it('blanks two or three decimal solvent proportions with either separator', () => {
    for (const ratio of ['9.5:0.5', '9.5 / 0.5', '9.5:0.5:0.1', '9.5/0.5/0.1', '9.5:0.5/0.1']) {
      const blank = ' '.repeat(ratio.length);
      expect(withoutDecimalRatios(`CDCl₃/CD₃OD ${ratio}, δ`), ratio).toBe(`CDCl₃/CD₃OD ${blank}, δ`);
      expect(withoutDecimalRatios(`${ratio} CDCl3/CD3OD, δ`), ratio).toBe(`${blank} CDCl3/CD3OD, δ`);
    }
  });

  it('distinguishes acidity readings from proton labels and shifts', () => {
    // Acidity values are made-up parser inputs. Proton shift tokens from doi:10.1021/om100106e, Table 1.
    for (const label of ['pH (', 'pH* ', 'pD = ', 'pD* ', 'pKa1 = ', 'pKₐ₂ ≈ ', 'pH of ca. ']) {
      const text = `${label}7.4${label.endsWith('(') ? ')' : ''}`;
      expect(isAcidity(text, label.length), text).toBe(true);
    }
    for (const text of ['(D2O, pH 7.4, 9.0)', 'pH 7.4, 9.0 BUFFERS', 'pH 7.4 ± 9.0', 'pH 7.4 and 9.0', 'pD 7.4/9.0']) {
      const second = text.indexOf('9.0');
      expect(isAcidity(text, second), text).toBe(true);
    }
    for (const text of ['PH 4.12', 'pH 4.12 (q, 2H)', 'oH 2.05, pH 4.12', 'pH 7.4, 4.12 (q, 2H)'])
      expect(isAcidity(text, text.indexOf('4.12')), text).toBe(false);
  });

  it('recognizes each family of cited items regardless of case', () => {
    for (const name of ['Compound', 'COMPOUNDS', 'CMPD.', 'Cmpds', 'Product', 'PRODUCTS', 'Entry', 'Entries', 'TABLE', 'Tables 1–3,', 'Fig.', 'FIGS', 'Figure', 'Figures', 'Scheme', 'Schemes', 'Ref.', 'Refs', 'Reference', 'References']) {
      const text = `See ${name} 5`;
      expect(isCited(text, text.length - 1), name).toBe(true);
    }
    for (const number of ['171.36', '171,36', '1234']) expect(isCited(`See Product ${number}`, 'See Product '.length)).toBe(false);
  });

  it('normalizes bracketed label and range spellings', () => {
    // Shift tokens from doi:10.1021/om100106e, Tables 1–2. The label and range combinations are made up.
    for (const [written, expected] of [
      ['δ N(CH₃)₂ (2.05, s)', 'δ NMe2 (2.05, s)'],
      ['δ N(CH3)2 [2.05, s]', 'δ NMe2 [2.05, s]'],
      ['δ 2×CH₃ [2.05, s]', 'δ CH₃ [2.05, s]'],
      ['δ 2xCH2 (4.12, q)', 'δ CH2 (4.12, q)'],
      ['δ 7′-OMe (2.05, s)', 'δ OMe (2.05, s)'],
      ['δ =CH₂ (4.12, q)', 'δ CH₂ (4.12, q)'],
      ['δ Cp* (2.05, s)', 'δ Cp (2.05, s)'],
      ['δ Cq 3 (171.36)', 'δ Cq-3 (171.36)'],
      ['δ CH₃ 2 (21.04)', 'δ CH₃-2 (21.04)'],
      ['δ H 2/H 6 (4.12, q, 2H)', 'δ H 2 (4.12, q, 2H)'],
      ['δ C-2,6 [60.49]', 'δ C-2 [60.49]'],
      ['δ H-2 (4.12 to 2.05, 2H, m)', 'δ H-2 (4.12–2.05, 2H, m)'],
      ['δ H-2 [4.12 to 2.05 ppm, 2H, m]', 'δ H-2 [4.12–2.05 ppm, 2H, m]'],
    ]) expect(plainReport(written), written).toBe(expected);
  });

  it('reads spaced, grouped and square-bracketed assignments', () => {
    // Shift tokens from doi:10.1021/om100106e, Tables 1–2. Signs and assignments are made up.
    expect(withJoinedLabels('δ C 1″ (−60,49 ppm)')).toBe('δ C1″ (−60,49 ppm)');
    for (const join of ['/', '&', ' and ', ', ', ',', '–', '—', '-']) {
      expect(withJoinedLabels(`δ H-2${join}H-6 (4.12, 2H, q)`), join).toBe('δ H-2 (4.12, 2H, q)');
    }
    expect(withJoinedLabels('δ H-2,6 (4.12, 2H, q)')).toBe('δ H-2 (4.12, 2H, q)');
    const square = 'C1″ [171.36(C=O)], H-2 [4.12, 2H, q], NH [2,05, s]';
    expect(withRoundBrackets(square)).toBe('C1″ (171.36, C=O), H-2 (4.12, 2H, q), NH (2,05, s)');
    expect(withoutGroupLabels('C=O (171.36), CH₂ (60.49, CH2)', 'C')).toBe('171.36, 60.49 (CH2)');
    expect(withoutGroupLabels('NH (4.12, 2H), OMe (2.05, s)', 'H')).toBe('4.12 (2H), 2.05 (s)');
  });
});

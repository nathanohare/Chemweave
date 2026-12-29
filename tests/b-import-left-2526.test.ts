// @vitest-environment jsdom
//
// What was left of Import SI, HRMS, references and spreadsheet charts. One describe for each line of
// changes/b-import-left-2526.md, in its order.

import { describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { firstNumber } from '../src/document/sort';
import { chartXml } from '../src/io/xlsx-chart';
import { cellNumbers } from '../src/kb/tables';
import { Doc } from '../src/model';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { parseValues, sentenceRecords } from '../src/si/ms-parse';
import { findId } from '../src/si/si-import-spectra';

describe('Manuscript Check on a sentence with a person in brackets', () => {
  it('reads the values after the name', () => {
    const [rec] = sentenceRecords('3a was obtained in 90% yield, 90:10 dr (Dr. Example), 94% ee.');
    expect(rec).toMatchObject({ ids: ['3a'], yield: '90', dr: '90:10', ee: '94' });
  });
  it('still ends a sentence at "dr."', () => {
    expect(sentenceRecords('3a was formed in 90% yield and 90:10 dr. The amide 3b gave 80% yield.').map((r) => [r.ids[0], r.yield, r.dr])).toEqual([['3a', '90', '90:10'], ['3b', '80', undefined]]);
  });
});

describe('an er with how it was measured before its ratio', () => {
  it.each(['er [HPLC] 97:3', 'er (HPLC), 97:3', 'er (chiral HPLC) – 97:3', 'er [S/R] = 97:3', 'er (HPLC): 97:3'])('is read in %s', (text) => {
    expect(parseValues(text)).toMatchObject({ er: '97:3', ee_from_er: 94 });
  });
  it('is not read from an eluent, or from the dr after it', () => {
    expect(parseValues('er [hexanes] 90:10').er).toBeUndefined();
    expect(parseValues('97:3 er (HPLC), 10:1 dr')).toMatchObject({ er: '97:3', dr: '10:1' });
  });
});

describe('a two-dimensional spectrum of a compound beside one called 2D', () => {
  it.each(['2D H-H COSY of 3A', '2D H–C HSQC of 3A', '2D 1H-13C HMBC of 3A', '2D DEPT of 3A', '2D, NMR of 3A', '2D NMR of 3A'])('%s is 3A’s', (text) => {
    expect(findId(text, ['2D', '3A'])).toBe('3A');
  });
  it('leaves a compound 2D its own', () => {
    expect(['1H NMR of 2D', '2D, 1H NMR (400 MHz)', '2D: white solid'].map((t) => findId(t, ['2D', '3A']))).toEqual(['2D', '2D', '2D']);
  });
});

describe('Electron Count of a mixed oxo and sulfido label', () => {
  it('keeps the type set for its sulfides before they were read as X2', () => {
    const doc = new Doc();
    let m = 0;
    doc.edit('label', () => { m = doc.addAtom(0, 0, 42, { label: '[MoO2S2]2-', ecount: { types: { 'S|X': 'L' } } }).id; });
    const types = () => Object.fromEntries(countElectrons(doc, m)[0].ligands.map((l) => [l.name, l.type]));
    expect(types()).toEqual({ O: 'X2', S: 'L' });
    // (one set since is kept by the type they have now, and wins)
    doc.edit('type', () => { doc.updateAtom(m, { ecount: { types: { 'S|X': 'L', 'S|X2': 'X' } } }); });
    expect(types()).toEqual({ O: 'X2', S: 'X' });
  });
});

describe('Sort by Number on a range of compounds in capitals', () => {
  it('sorts 3E–3G at 3, as 3e–3g', () => {
    expect(['3E–3G', '3e–3g', '1.2E–5', '3E–5', '3E-3'].map(firstNumber)).toEqual([3, 3, 1.2e-5, 3e-5, 3e-3]);
    expect(cellNumbers('3E–3G')).toEqual(cellNumbers('3e–3g'));
  });
});

describe('a scatter chart whose x values are all words', () => {
  const made = (xs: string[]) => {
    const wb = new Workbook();
    wb.edit('fill', () => [['', 'Yield'], ...xs.map((x, i) => [x, String(80 + i)])].forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, v))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: xs.length, c2: 1 }, 'scatter');
    c.series = c.series.slice(-1).map((s) => ({ ...s, x: '=A2:A4', y: '=B2:B4' }));
    const data = chartData(wb, wb.sheet, c);
    return { xs: data[0].xs, xml: /<c:xVal>.*<\/c:xVal>/.exec(chartXml(c, data))![0] };
  };
  it('has its points at 1, 2 and 3, and is saved with the words', () => {
    // (c:xVal holds a c:strRef: ECMA-376 Part 1, 21.2.2.234)
    const { xs, xml } = made(['THF', 'DMF', 'MeCN']);
    expect(xs).toEqual([1, 2, 3]);
    expect(xml).toMatch(/^<c:xVal><c:strRef>.*<c:v>THF<\/c:v>.*<c:v>MeCN<\/c:v>/);
  });
  it('is as before with a number among them', () => {
    const { xs, xml } = made(['1', 'n/a', '4']);
    expect(xs).toEqual([1, NaN, 4]);
    expect(xml).toContain('<c:numRef>');
  });
});

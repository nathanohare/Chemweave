// @vitest-environment jsdom
//
// What was left of Import SI, HRMS, references and spreadsheet charts. One describe for each line of
// changes/b-import-left-2526.md, in its order.

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { firstNumber } from '../src/document/sort';
import { writeXlsx } from '../src/io/xlsx';
import { chartXml } from '../src/io/xlsx-chart';
import { cellNumbers } from '../src/kb/tables';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { chartOfColumns, newDashboard, resolveSource } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { Workbook } from '../src/sheet/workbook';
import { parseValues, sentenceRecords } from '../src/si/ms-parse';
import { findId } from '../src/si/si-import-spectra';
import { StylePanel } from '../src/ui/style-panel';

describe('Manuscript Check on a sentence with a person in brackets', () => {
  it('reads the values after the name', () => {
    const [rec] = sentenceRecords('3a was obtained in 90% yield, 90:10 dr (Dr. Example), 94% ee.');
    expect(rec).toMatchObject({ ids: ['3a'], yield: '90', dr: '90:10', ee: '94' });
  });
  it.each(['(Dr. J. Example)', '(J. Example)', '(Example et al. Tetrahedron)', '(Prof. Dr. Example)'])('reads them after %s', (who) => {
    expect(sentenceRecords(`3a was obtained in 90% yield, 90:10 dr ${who}, 94% ee.`)[0]).toMatchObject({ ids: ['3a'], yield: '90', ee: '94' });
  });
  it('starts the next sentence at a compound’s number after such brackets', () => {
    for (const end of ['.', ';']) expect(sentenceRecords(`3a was obtained in 90% yield (analysis: Ms. Example)${end} 3b gave 80% yield.`).map((r) => [r.ids[0], r.yield])).toEqual([['3a', '90'], ['3b', '80']]);
  });
  it('ends a sentence at a mesyl group, and at a sentence in brackets', () => {
    expect(sentenceRecords('The mesylate 3a was obtained in 90% yield when R = Ms. Compound 3b was obtained in 80% yield.').map((r) => r.ids[0])).toEqual(['3a', '3b']);
    expect(sentenceRecords('(The amide 3a was obtained in 90% yield. The amide 3b gave 80% yield.)').map((r) => r.ids[0])).toEqual(['3a', '3b']);
  });
  it('reads a long run of titles and brackets at once', () => {
    const t0 = performance.now();
    sentenceRecords('Dr. A '.repeat(40000));
    sentenceRecords('(Dr. '.repeat(40000));
    expect(performance.now() - t0).toBeLessThan(4000);
  });
  it('still ends a sentence at "dr."', () => {
    expect(sentenceRecords('3a was formed in 90% yield and 90:10 dr. The amide 3b gave 80% yield.').map((r) => [r.ids[0], r.yield, r.dr])).toEqual([['3a', '90', '90:10'], ['3b', '80', undefined]]);
  });
});

describe('an er with how it was measured before its ratio', () => {
  it.each(['er [HPLC] 97:3', 'er (HPLC), 97:3', 'er (chiral HPLC) – 97:3', 'er [S/R] = 97:3', 'er (HPLC): 97:3', 'er [HPLC] 97/3', 'er (HPLC), 97/3', 'er (HPLC), 97 to 3', 'er (HPLC [Chiralpak]) 97:3'])('is read in %s', (text) => {
    expect(parseValues(text)).toMatchObject({ er: '97:3', ee_from_er: 94 });
  });
  it.each(['er (HPLC), 90:10 hexanes/iPrOH', 'er (HPLC) - 2:1 THF/H2O', 'er (HPLC), 1:1 mixture of rotamers', 'er (HPLC), 90/10 hexanes/iPrOH', 'er (crude), 80:20', 'er (Chiralpak IA), 90:10 hexanes/iPrOH', 'Er [III] 97:3', 'er (HPLC] 97:3'])('is not read in %s', (text) => {
    expect(parseValues(text).er).toBeUndefined();
  });
  it('is not read from an eluent, or from the dr after it', () => {
    expect(parseValues('er [hexanes] 90:10').er).toBeUndefined();
    expect(parseValues('97:3 er (HPLC), 10:1 dr')).toMatchObject({ er: '97:3', dr: '10:1' });
  });
});

describe('a two-dimensional spectrum of a compound beside one called 2D', () => {
  it.each(['2D H-H COSY of 3A', '2D H–C HSQC of 3A', '2D 1H-13C HMBC of 3A', '2D DEPT of 3A', '2D, NMR of 3A', '2D NMR of 3A', '2D 1H-1H COSY of 3A', '2D ¹H–¹³C HSQC of 3A', '2D (1H-1H) COSY of compound 3A', '2D HETCOR of 3A'])('%s is 3A’s', (text) => {
    expect(findId(text, ['2D', '3A'])).toBe('3A');
  });
  it.each(['2D, NMR (400 MHz, CDCl3)', 'Compound 2D, NMR spectra', '2D, COSY', '2D DEPT-135 (101 MHz, CDCl3)', '2D H-H COSY'])('%s stays 2D’s', (text) => {
    expect(findId(text, ['2D', '3A'])).toBe('2D');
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
    // (a label with no oxide in it is not changed by one)
    doc.edit('label', () => { doc.updateAtom(m, { label: '[MoS4]2-', ecount: { types: { 'S|X': 'L' } } }); });
    expect(types()).toEqual({ S: 'X2' });
  });
});

describe('the Side Panel on a type set before the sulfides were read as X2', () => {
  it('goes back to the automatic type in one step', () => {
    const doc = new Doc();
    let m = 0;
    doc.edit('label', () => { m = doc.addAtom(0, 0, 42, { label: '[MoO2S2]2-', ecount: { types: { 'S|X': 'L', 'S|X2': 'X' } } }).id; });
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(document.createElement('h2'));
    const sel = { atoms: new Set([m]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as unknown as Selection;
    new StylePanel(section, body, doc, () => sel, () => {}).refresh(true);
    const type = body.querySelector<HTMLSelectElement>('.ec-panel-table select[aria-label="Type of S"]')!;
    type.value = 'X2';
    type.dispatchEvent(new Event('change'));
    expect(countElectrons(doc, m)[0].ligands.map((l) => [l.name, l.type])).toEqual([['O', 'X2'], ['S', 'X2']]);
    doc.undo();
    expect(doc.atoms.get(m)!.ecount).toEqual({ types: { 'S|X': 'L', 'S|X2': 'X' } });
  });
});

describe('Sort by Number on a range of compounds in capitals', () => {
  it('sorts 3E–3G at 3, as 3e–3g', () => {
    expect(['3E–3G', '3e–3g', '1.2E–5', '3E–5', '3E-3'].map(firstNumber)).toEqual([3, 3, 1.2e-5, 3e-5, 3e-3]);
    // (a power with its unit stays one)
    expect(['5E–5M NaOH', '2E–2M'].map(firstNumber)).toEqual([5e-5, 0.02]);
    expect(cellNumbers('5E–5M')).toEqual(cellNumbers('5E-5M'));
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
  it('is saved with the words where one of them is digits typed as text', () => {
    const { xs, xml } = made(["'12", 'n/a', "'7"]);
    expect(xs).toEqual([1, 2, 3]);
    expect(xml).toMatch(/^<c:xVal><c:strRef>.*<c:v>12<\/c:v>.*<c:v>n\/a<\/c:v>/);
  });
  it('keeps them in the cells a dashboard’s chart is saved with', async () => {
    const wb = new Workbook(['Screen', 'Board']), sheet = wb.sheets[0];
    wb.edit('fill', () => {
      [['Solvent', 'Yield'], ['THF', '80'], ['DMF', '81'], ['MeCN', '82']].forEach((row, i) => row.forEach((v, j) => sheet.setInput(i, j, v)));
      sheet.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 1 }, []), name: 'Screen1' }]);
    });
    const chart = chartOfColumns(resolveSource(wb, { table: 'Screen1' })!, 'scatter', 'Solvent', ['Yield'], 11);
    wb.sheets[1].dashboard = { ...newDashboard(), tiles: [{ id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 6, chart }] };
    const files = unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null }));
    const saved = strFromU8(files['xl/charts/chart1.xml']);
    expect(saved).toMatch(/<c:xVal><c:strRef>.*<c:v>THF<\/c:v>.*<\/c:xVal>/);
    // (the stand-in's own cells hold the words, not 1, 2, 3)
    expect(strFromU8(files['xl/worksheets/sheet2.xml']).match(/<c [^>]*t="s"/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it('is as before with a number among them', () => {
    const { xs, xml } = made(['1', 'n/a', '4']);
    expect(xs).toEqual([1, NaN, 4]);
    expect(xml).toContain('<c:numRef>');
  });
});

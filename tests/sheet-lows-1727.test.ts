// @vitest-environment jsdom
//
// Low-severity bugs of charts, formulas over several sheets and conditional formatting (batches 1648 and 1727). No
// chemistry values: file parts are written here as ECMA-376 Part 1 has them.

// (a histogram of 4321 can't be drawn here, for the test of what All Charts says of a chart that can't)
vi.mock('../src/sheet/chart-stats', async (original) => {
  const real = await original<typeof import('../src/sheet/chart-stats')>();
  return { ...real, histogram: (xs: number[], b?: Parameters<typeof real.histogram>[1]) => { if (xs.includes(4321)) throw new RangeError('no bins'); return real.histogram(xs, b); } };
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { keyOf } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { fileValues, keepFileValues } from '../src/io/xlsx-cached';
import { breakSheetInFormula, renameSheetInFormula } from '../src/sheet/formula';
import { condFormatsXml, readCondFormats } from '../src/io/xlsx-format';
import { refreshChartCaches } from '../src/io/xlsx-chart';
import { ChartGallery } from '../src/ui/chart-gallery';
import { SheetMode } from '../src/ui/sheet-mode';
import { drawChart } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

describe('Excel ▸ conditional formatting written with true and false', () => {
  // (xsd:boolean is 1, 0, true or false: ECMA-376 Part 1, 18.3.1.10 cfRule and 18.3.1.28 dataBar)
  it('is read as it is with 1 and 0', () => {
    const rules = (yes: string, no: string) => readCondFormats(parse(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><conditionalFormatting sqref="A1:A9">` +
      `<cfRule type="top10" dxfId="0" priority="1" percent="${yes}" bottom="${yes}" rank="20" stopIfTrue="${yes}"/><cfRule type="aboveAverage" dxfId="0" priority="2" aboveAverage="${no}"/>` +
      `<cfRule type="dataBar" priority="3"><dataBar showValue="${no}"><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule></conditionalFormatting></worksheet>`).documentElement, [{}], () => '#638ec6').rules.map((r) => ({ ...r, id: 0 }));
    const words = rules('true', 'false');
    expect(words).toEqual(rules('1', '0'));
    expect(words[0]).toMatchObject({ rule: { percent: true, bottom: true } });
    expect(words[1]).toMatchObject({ rule: { below: true } });
    expect(words[2]).toMatchObject({ rule: { barOnly: true } });
    // (Stop If True is saved on a data bar as on the others)
    expect(condFormatsXml([{ ...words[2], stop: true }], () => 0)).toMatch(/<cfRule type="dataBar"[^>]* stopIfTrue="1">/);
  });
});

describe('Excel ▸ a scatter chart with text among its x values', () => {
  it('keeps the numbers beside it as numbers in the file', () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const part = (tag: string) => `<c:chartSpace xmlns:c="${C}"><c:ser><c:${tag}><c:numRef><c:f>Data!$A$1:$A$3</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="3"/><c:pt idx="0"><c:v>5</c:v></c:pt></c:numCache></c:numRef></c:${tag}></c:ser></c:chartSpace>`;
    const cells = [5, 'n/a', 20];
    const read = (tag: string) => parse(refreshChartCaches(part(tag), (_r: string, words: boolean) => cells.map((v) => (words ? String(v) : typeof v === 'number' ? v : null))));
    const x = read('xVal');
    expect(x.getElementsByTagNameNS(C, 'strRef').length).toBe(0);
    expect([...x.getElementsByTagNameNS(C, 'pt')].map((p) => [p.getAttribute('idx'), p.textContent])).toEqual([['0', '5'], ['2', '20']]);
    // (labels when none of them is a number, as Excel writes those; categories with any text become labels too)
    cells.fill('n/a');
    expect(read('xVal').getElementsByTagNameNS(C, 'strRef').length).toBe(1);
    cells[0] = 5;
    expect(read('cat').getElementsByTagNameNS(C, 'strRef').length).toBe(1);
  });
});

describe('Formulas over several sheets (Jan:Mar!B1)', () => {
  const book = () => {
    const wb = new Workbook(['Jan', 'Feb', 'Mar', 'Sum']);
    wb.edit('Fill', () => ['=SUM(Jan:Mar!B1)', "=SUM('Jan:Mar'!B1)", '=SUM(Feb:Mar!B1)'].forEach((f, r) => wb.sheets[3].setInput(r, 0, f)));
    return wb;
  };
  const inputs = (wb: Workbook) => [0, 1, 2].map((r) => wb.sheetNamed('Sum')!.cell(r, 0)!.input.replace(/'/g, ''));
  it('follow a renamed first or last sheet, typed without quotes too', () => {
    const wb = book();
    wb.edit('Rename', () => wb.sheets[2].rename('Apr'));
    expect(inputs(wb)).toEqual(['=SUM(Jan:Apr!B1)', '=SUM(Jan:Apr!B1)', '=SUM(Feb:Apr!B1)']);
    // (a cell of this sheet before the colon is no sheet)
    expect(renameSheetInFormula('=A1:B2+Mar!B1', 'Mar', 'Apr')).toBe('=A1:B2+Apr!B1');
  });
  it('go on from the next sheet when their first or last sheet is deleted', () => {
    const wb = book();
    wb.edit('Delete', () => wb.removeSheet(wb.sheetNamed('Mar')!));
    expect(inputs(wb)).toEqual(['=SUM(Jan:Feb!B1)', '=SUM(Jan:Feb!B1)', '=SUM(Feb!B1)']);
    wb.undo();
    expect(inputs(wb)).toEqual(['=SUM(Jan:Mar!B1)', '=SUM(Jan:Mar!B1)', '=SUM(Feb:Mar!B1)']);
    // (one inside the span: the span stays)
    wb.edit('Delete', () => wb.removeSheet(wb.sheetNamed('Feb')!));
    // (the other end is no sheet: nothing left)
    expect(breakSheetInFormula('=SUM(Jan:Ghost!B1)', 'Jan', ['Jan', 'Feb'])).toContain('#REF!');
    expect(inputs(wb)).toEqual(['=SUM(Jan:Mar!B1)', '=SUM(Jan:Mar!B1)', '=SUM(Mar!B1)']);
  });
  it('are an error as a whole, so COUNT, IFERROR and the like take nothing for their answer, and the file\'s values are saved', () => {
    const wb = new Workbook(['Jan', 'Feb', 'Mar', 'Sum']), s = wb.sheets[3];
    const forms = ['COUNT(Jan:Mar!A1)', "COUNTA('Jan:Mar'!A1)", 'IFERROR(SUM(Jan:Mar!A1),0)', 'IF(ISERROR(Jan:Mar!A1),1,2)', 'OR(TRUE,Jan:Mar!A1)', 'COUNT(Span)', 'SUMPRODUCT(Jan:Mar!A1)', 'ROWS(Jan:Mar!A1:A3)'];
    wb.edit('Fill', () => {
      [10, 20, 30].forEach((v, i) => wb.sheets[i].setInput(0, 0, String(v)));
      forms.forEach((f, r) => s.setInput(r, 0, `=${f}`));
      // (one the formula never comes to stops nothing, nor does one with an end that is no sheet)
      s.setInput(20, 0, '=IF(TRUE,5,Jan:Mar!A1)');
      s.setInput(21, 0, '=IFERROR(Jan:Ghost!A1,7)');
    });
    wb.edit('Name', () => wb.setNames([{ name: 'Span', formula: '=Jan:Mar!$A$1' }] as never));
    forms.forEach((f, r) => expect(isError(s.values.get(keyOf(r, 0))), f).toBe(true));
    expect([20, 21].map((r) => s.values.get(keyOf(r, 0)))).toEqual([5, 7]);
    keepFileValues(wb, new Map([[s, new Map(forms.map((_, r) => [keyOf(r, 0), { v: 100 + r }]))]]));
    expect(forms.map((_, r) => fileValues(wb)(s, keyOf(r, 0)))).toEqual(forms.map((_, r) => 100 + r));
  });
  it('lose a kept total that reads another one when a sheet of that one\'s span is deleted', () => {
    const wb = new Workbook(['Jan', 'Feb', 'Mar', 'SiteA', 'SiteB', 'Total']), at = (n: string) => wb.sheetNamed(n)!, k = keyOf(0, 0);
    wb.edit('Fill', () => {
      [10, 20, 30].forEach((v, i) => wb.sheets[i].setInput(0, 0, String(v)));
      at('SiteA').setInput(0, 0, '=SUM(Jan:Mar!A1)');
      at('SiteB').setInput(0, 0, '4');
      at('Total').setInput(0, 0, '=SUM(SiteA:SiteB!A1)');
      at('Total').setInput(1, 0, '=SiteA!A1*2');
    });
    keepFileValues(wb, new Map([[at('SiteA'), new Map([[k, { v: 60 }]])], [at('Total'), new Map([[k, { v: 64 }], [keyOf(1, 0), { v: 120 }]])]]));
    const kept = () => [0, 1].map((r) => fileValues(wb)(at('Total'), keyOf(r, 0)));
    expect(kept()).toEqual([64, 120]);
    wb.edit('Delete', () => wb.removeSheet(at('Jan')));
    expect(kept()).toEqual([undefined, undefined]);
  });
  it('that read another workbook keep their sheets\' names when a sheet here has the same one', () => {
    for (const f of ["=SUM('C:\\Data\\Book.xlsx'!A1)", "=SUM('[1]Jan:Feb'!A1)", "=SUM('C:\\Data\\[Book.xlsx]Jan:Feb'!A1)"]) for (const n of ['Jan', 'Feb', 'C']) expect(renameSheetInFormula(f, n, 'X')).toBe(f);
  });
});

describe('Insert ▸ All Charts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // (a stand-in for the canvas, which jsdom has none of: everything drawn is let go, text is 6 a letter)
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : k === 'canvas' ? document.createElement('canvas') : () => ctx), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.replaceChildren(); });
  /** What the pane's "i" says of the pictures, with this cell selected. */
  const says = (cells: string[][], r: number, c: number, r2 = r) => {
    const wb = new Workbook(['S']);
    wb.edit('Fill', () => cells.forEach((row, i) => row.forEach((t, j) => { if (t) wb.sheet.setInput(i, j, t); })));
    const g = new ChartGallery(() => ({ sheet: wb.sheet, wb, sel: { range: { r1: r, c1: c, r2, c2: c } } }) as never, () => undefined);
    g.toggle();
    vi.runAllTimers();
    const tip = document.querySelector('.chart-gallery .fb-title')!.innerHTML + [...document.querySelectorAll('.chart-gallery .fb-head [data-info], .chart-gallery .fb-head [title], .chart-gallery .fb-head [aria-label]')].map((e) => [...e.attributes].map((a) => a.value).join(' ')).join(' ');
    g.toggle();
    document.body.replaceChildren();
    return /example numbers/.test(tip) ? 'example' : /cells selected/.test(tip) ? 'cells' : tip;
  };
  it('shows the numbers beside an empty cell, which a click would chart, and examples for a column of text', () => {
    expect(says([['1'], ['2']], 1, 1)).toBe('cells');
    expect(says([['1'], ['2']], 0, 0)).toBe('cells');
    expect(says([['a'], ['b'], ['c']], 1, 0)).toBe('example');
    // (several of them selected too)
    expect(says([['a'], ['b'], ['c']], 0, 0, 2)).toBe('example');
    expect(says([['a'], ['2'], ['3']], 0, 0, 2)).toBe('cells');
  });
  it('says on a chart whose picture could not be drawn from the cells that it is of example numbers', () => {
    const titles = (cells: string[][]) => {
      const wb = new Workbook(['S']);
      wb.edit('Fill', () => cells.forEach((row, i) => row.forEach((t, j) => wb.sheet.setInput(i, j, t))));
      const g = new ChartGallery(() => ({ sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: 2, c2: 0 } } }) as never, () => undefined);
      g.toggle();
      vi.runAllTimers();
      const out = [...document.querySelectorAll<HTMLElement>('.cg-item')].filter((b) => /example numbers/.test(b.title)).map((b) => b.textContent);
      g.toggle();
      document.body.replaceChildren();
      return out;
    };
    // (a histogram that can't be made of the first cells' numbers)
    expect(titles([['4321'], ['4322'], ['5']])).toEqual(['Histogram']);
    expect(titles([['1'], ['2'], ['5']])).toEqual([]);
  });
  it('closes when another tab shows', () => {
    const close = vi.fn();
    SheetMode.prototype.leave.call({ tab: { book: {} }, finishBoxes: () => undefined, chartGallery: { close }, view: { commitEdit: () => undefined, state: () => ({}) } } as never);
    expect(close).toHaveBeenCalled();
  });
});

describe('Sankey charts and decomposition trees ▸ long names and amounts', () => {
  /** The text a chart draws, with how wide each is (6 a letter). */
  const texts = (kind: 'sankey' | 'decomp', cats: string[][], ys: number[]) => {
    const out: string[] = [];
    const ctx = new Proxy({} as Record<string | symbol, unknown>, { get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : k === 'fillText' ? (s: string) => { out.push(s); } : k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
    const data = cats.map((c, i) => ({ name: '', cats: c, xs: c.map((_, j) => j + 1), ys: i ? [] : ys, color: '#4472c4', index: i })) as SeriesData[];
    drawChart(ctx as unknown as CanvasRenderingContext2D, { id: 1, kind, at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: cats.map(() => ({ y: '' })) } as unknown as Chart, data, 400, 300);
    return out;
  };
  it('are cut to the room they have', () => {
    const long = 'A category with a very long name indeed that goes on and on across the chart';
    const got = texts('sankey', [[long, 'B'], ['C', long]], [2, 1]);
    const cut = got.filter((t) => t.startsWith('A category'));
    expect(cut.length).toBe(2);
    for (const t of cut) { expect(t.length * 6).toBeLessThanOrEqual(200); expect(t).toMatch(/…|\(/); }
    // (short ones are whole)
    expect(got.filter((t) => /^[BC] \(/.test(t)).length).toBe(2);
  });
  it('an amount in a decomposition tree is rounded to fit its bar, never cut', () => {
    const got = texts('decomp', [['A'], ['B'], ['C'], ['D'], ['E'], ['F']], [98765432101.5]);
    const amounts = got.filter((t) => /^[\d.]/.test(t));
    expect(amounts.length).toBeGreaterThan(0);
    for (const t of amounts) { expect(t).not.toContain('…'); expect(Math.abs(Number(t) / 98765432101.5 - 1)).toBeLessThan(0.05); }
    expect(new Set(amounts)).toEqual(new Set(['98765432102']));
  });
});

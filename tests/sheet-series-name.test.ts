// @vitest-environment jsdom
//
// Add Series: a series name that reads both as a cell and as a formula (C10, CO2, B2).

import { describe, expect, it, vi } from 'vitest';

// (Add Series' dialog, answered as a person would fill it in)
const answer: { got: Record<string, string> | null; fields: { name: string; label: string; help?: string }[] } = { got: null, fields: [] };
vi.mock('../src/ui/ask', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ui/ask')>()),
  ask: vi.fn(async (_title: string, fields: { name: string; label: string; help?: string }[]) => { answer.fields = fields; return answer.got; }),
}));
import { seriesNameIsCell, seriesCellFilled, nameIsRef, type Chart } from '../src/sheet/chart';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { Workbook } from '../src/sheet/workbook';
import { isotopeCell, listedPeaks, readsAsFormula, anyElement } from '../src/sheet/isotopes';

describe('Add Series: a name that could be a cell', () => {
  const empty = (): boolean => false;
  const filledAt = (row: number, col: number) => (r: number, c: number): boolean => r === row && c === col;

  it('is the name as typed when it reads as a formula and that cell is empty', () => {
    expect(seriesNameIsCell('C10', empty)).toBe(false);
    expect(seriesNameIsCell('CO2', empty)).toBe(false);
    expect(seriesNameIsCell('B2', empty)).toBe(false);
    expect(seriesNameIsCell(' C10 ', empty)).toBe(false);
  });

  it('is the cell when that cell has something in it', () => {
    // C10: column C (index 2), row 10 (index 9)
    expect(seriesNameIsCell('C10', filledAt(9, 2))).toBe(true);
    expect(seriesNameIsCell('CO2', filledAt(1, 92))).toBe(true); // CO = column 93, index 92
    expect(seriesNameIsCell('C10', filledAt(9, 3))).toBe(false);
  });

  it('is the cell when written with = or $, or when it is no formula', () => {
    expect(seriesNameIsCell('=C10', empty)).toBe(true);
    expect(seriesNameIsCell('$C$10', empty)).toBe(true);
    expect(seriesNameIsCell('C$10', empty)).toBe(true);
    expect(seriesNameIsCell('A1', empty)).toBe(true); // (no element A)
    expect(seriesNameIsCell('XY12', empty)).toBe(true);
  });

  it('is never a cell when it is no cell address', () => {
    expect(seriesNameIsCell('Yield', () => true)).toBe(false);
    expect(seriesNameIsCell('Run 2', () => true)).toBe(false);
    expect(seriesNameIsCell('', () => true)).toBe(false);
  });
});

describe('Add Series: outside reviews of #921', () => {
  const empty = (): boolean => false;

  it('a formula with an element that has no stable isotope (T, Tc) is still a formula', () => {
    // T2 (tritium gas) and TcO2 (technetium dioxide) are formulas, and also cells
    expect(seriesNameIsCell('T2', empty)).toBe(false);
    expect(seriesNameIsCell('TcO2', empty)).toBe(false);
  });

  it('a cell on another sheet is a cell', () => {
    expect(seriesNameIsCell('Sheet2!$C$10', empty)).toBe(true);
    expect(seriesNameIsCell('=Sheet2!C10', empty)).toBe(true);
    expect(seriesNameIsCell("'My Data'!C10", empty)).toBe(true);
  });

  it('a cell holding a formula that gives "" for now has something in it', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    wb.edit('fill', () => { s.setInput(9, 2, '=IF(A1="","",A1)'); });
    expect(s.value(9, 2) ?? '').toBe('');
    expect(seriesCellFilled(s, 9, 2)).toBe(true);
    expect(seriesNameIsCell('C10', (r, c) => seriesCellFilled(s, r, c))).toBe(true);
    // (an empty cell has nothing)
    expect(seriesCellFilled(s, 9, 3)).toBe(false);
  });
});

describe('Add Series: second reviews of the #921 fixes', () => {
  const empty = (): boolean => false;

  it('a name with "!" is a cell only when that sheet exists', () => {
    const sheets = (n: string) => n === 'Sheet2' || n === "Lab's Data";
    expect(seriesNameIsCell('Sample!A1', empty, sheets)).toBe(false);
    expect(seriesNameIsCell('Run 1!B2', empty, sheets)).toBe(false);
    expect(seriesNameIsCell('Sheet2!B2', empty, sheets)).toBe(true);
    expect(seriesNameIsCell("'Lab''s Data'!B2", empty, sheets)).toBe(true);
  });

  it('a cell of a property column has something in it', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    // column C works out =IF(A2="","",A2) on each row with data, which gives "" while A is empty
    wb.edit('fill', () => { for (let r = 1; r <= 9; r++) s.setInput(r, 1, 'x'); s.setColDef(2, { formula: '=IF(A2="","",A2)', firstRow: 1 }); });
    expect(s.cell(9, 2)?.input).toBeUndefined();
    expect(s.effectiveInput(9, 2)).toBeTruthy();
    expect(seriesCellFilled(s, 9, 2)).toBe(true);
  });

  it('Insert ▸ Isotope Pattern reads TcO2 and T2 as formulas too, not cells', () => {
    expect(isotopeCell('TcO2', empty)).toBeNull();
    expect(isotopeCell('T2', empty)).toBeNull();
    // (a cell with something in it is still the cell)
    expect(isotopeCell('T2', (r, c) => r === 1 && c === 19)).not.toBeNull();
  });
});

describe('Add Series and Isotope Pattern: re-check of the #921 fixes', () => {
  it('a name written with = is a cell even on a sheet not there (#REF!, as in Excel)', () => {
    expect(seriesNameIsCell('=Sheet9!C10', () => false, () => false)).toBe(true);
    expect(seriesNameIsCell('Sheet9!C10', () => false, () => false)).toBe(false);
  });

  it('Insert ▸ Isotope Pattern reads TcO2 as a formula and says it has no isotope pattern', () => {
    expect(readsAsFormula('TcO2', anyElement)).toBe(true);
    expect(readsAsFormula('T2', anyElement)).toBe(true);
    const got = listedPeaks({ formula: 'TcO2' }, '[M]+');
    expect('detail' in got && got.detail).toBe('There is no isotope pattern for Tc: this element has no stable isotopes found in nature');
  });
});


describe('the chart panel\'s series Name field (outside review)', () => {
  /** A chart on a sheet whose cell CO2 (row 2, column CO) and B1 hold something, its panel, and the chart after each change. */
  function setup() {
    const wb = new Workbook(['Data']);
    const s = wb.sheets[0];
    // CO is column 93 (index 92); B1 a series' heading
    wb.edit('fill', () => { s.setInput(1, 92, '7'); s.setInput(0, 1, 'Yield'); s.setInput(1, 1, '1'); s.setInput(2, 1, '2'); });
    let chart: Chart = { id: 'c1', kind: 'column', x: 0, y: 0, w: 300, h: 200, legend: 'right', series: [{ y: '=Data!$B$2:$B$3', name: '=Data!$B$1' }] } as unknown as Chart;
    const charts = new SheetCharts({ view: { sheet: s, wb }, flash: () => {} } as never);
    charts.target = { get: () => chart, set: (c) => { chart = c; }, remove: () => {} };
    const typeName = (v: string) => {
      // (the row's label, less the "i" beside it)
      const el = charts.panel(chart).find((r) => r.firstElementChild?.firstChild?.textContent === 'Name');
      const input = el!.querySelector('input')!;
      input.value = v;
      input.dispatchEvent(new Event('change'));
      return chart.series[0];
    };
    const addSeries = async (name: string) => {
      answer.got = { name, y: 'B2:B3', x: '' };
      await charts.addSeries();
      return chart.series[chart.series.length - 1];
    };
    return { typeName, addSeries, get chart() { return chart; } };
  }

  it('keeps a formula typed there, such as CO2 or H2, as the name, even when that cell has something in it', () => {
    const { typeName } = setup();
    expect(typeName('CO2').name).toBe('CO2');
    expect(nameIsRef(typeName('CO2'))).toBe(false);
    expect(nameIsRef(typeName('H2'))).toBe(false);
  });

  it('takes a cell written with = or $ as the cell', () => {
    const { typeName } = setup();
    expect(nameIsRef(typeName('=B1'))).toBe(true);
    expect(nameIsRef(typeName('$B$1'))).toBe(true);
  });

  it('keeps a series name that is a reference (as a file has it) a reference', () => {
    const { typeName } = setup();
    // (the field shows the reference as stored; changed back to it, it is still the cell)
    expect(nameIsRef(typeName('=Data!$B$1'))).toBe(true);
  });

  it('Add Series keeps CO2 or H2 typed as the name the same way, even when that cell has something in it', async () => {
    const { addSeries } = setup();
    const got = await addSeries('CO2');
    expect(got.name).toBe('CO2');
    expect(nameIsRef(got)).toBe(false);
    expect(answer.fields.find((f) => f.name === 'name')?.label).toBe('Name');
    expect(answer.fields.find((f) => f.name === 'name')?.help).toBeTruthy();
    // (a cell written as one is the cell)
    expect(nameIsRef(await addSeries('=B1'))).toBe(true);
    expect(nameIsRef(await addSeries('$B$1'))).toBe(true);
  });
});

// @vitest-environment jsdom
//
// Medium-severity Excel round-trip bugs from the outside reviews (coordinators #423): what was
// changed in Excel must win over this program's saved copy (a formula put in a structure's cell, a
// cell added on a dashboard, an AutoFilter, a PivotTable, a long drop-down list), table ids stay
// unique, dashboards keep uneven error bars, polynomial trendlines keep their order, and chemistry
// reached through a defined name is not handed to Excel as a live formula.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, resolveSource, chartOfColumns, type ChartTile } from '../src/sheet/dashboard';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { samePivot } from '../src/io/xlsx-pivot';
import { fitPoints, fitAt } from '../src/sheet/fit';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { newValidation } from '../src/sheet/validation';
import { parseRange } from '../src/sheet/refs';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { f[name] = strToU8(fn(text(f, name))); };
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const reopen = (f: Files) => readXlsx(zipSync(f));

describe('a formula put in Excel where a chemistry formula was saved as its value (coordinators #423)', () => {
  it('is kept, even when it shows the same value', async () => {
    const wb = new Workbook(['Data']);
    // (no chemistry engine here: the chemistry formula is saved as the error it shows, #VALUE!)
    wb.edit('x', () => wb.sheet.setInput(0, 0, '=MW("CCO")'));
    const f = await saved(wb);
    expect(text(f, 'xl/worksheets/sheet1.xml')).toContain('<c r="A1" t="e"><v>#VALUE!</v></c>');
    // Excel: A1 given a formula of its own with the same value
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace('<c r="A1" t="e"><v>#VALUE!</v></c>', '<c r="A1" t="e"><f>VALUE("x")</f><v>#VALUE!</v></c>'));
    const { book } = await reopen(f);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('=VALUE("x")');
    // and left alone, the chemistry formula comes back
    const again = await reopen(await saved(wb));
    expect(again.book.sheets[0].cell(0, 0)?.input).toBe('=MW("CCO")');
  });
});

describe('a dashboard opened again after Excel (coordinators #423)', () => {
  function screen(): Workbook {
    const wb = new Workbook(['Screen']);
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Yield');
      for (let i = 1; i <= 4; i++) { s.setInput(i, 0, `Cat ${i}`); s.setInput(i, 1, String(40 + i)); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 1 }, []), name: 'Screen1' }]);
    });
    return wb;
  }
  const withDash = () => {
    const wb = screen();
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] }));
    return wb;
  };

  it('puts cells added in Excel on a sheet beside it, and says so', async () => {
    const f = await saved(withDash());
    edit(f, 'xl/worksheets/sheet2.xml', (t) => t.replace('</sheetData>', '<row r="40"><c r="C40" t="inlineStr"><is><t>my note</t></is></c></row></sheetData>'));
    const { book, warnings } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['Screen', 'Dash', 'Dash (Excel)']);
    expect(book.sheets[1].dashboard).toBeTruthy();
    expect(book.sheets[2].cell(39, 2)?.input).toBe('my note');
    expect(warnings.join(' ')).toMatch(/The dashboard Dash was changed in Excel \(1 cell added or changed\)\. .* on the sheet Dash \(Excel\)/);
  });

  it('adds no sheet when nothing was changed there', async () => {
    const { book } = await reopen(await saved(withDash()));
    expect(book.sheets.map((s) => s.name)).toEqual(['Screen', 'Dash']);
  });

  it('keeps uneven error bars uneven in the stand-in Excel is given', () => {
    const wb = screen();
    const s = wb.sheet;
    wb.edit('err', () => { for (let i = 1; i <= 4; i++) { s.setInput(i, 2, '1'); s.setInput(i, 3, '3'); } });
    const res = resolveSource(wb, { table: 'Screen1' })!;
    const chart = chartOfColumns(res, 'column', 'Catalyst', ['Yield'], 311);
    chart.series = [{ ...chart.series[0], errors: { kind: 'cells', plus: '=Screen!$C$2:$C$5', minus: '=Screen!$D$2:$D$5' } }];
    const tile: ChartTile = { id: 310, kind: 'chart', x: 0, y: 0, w: 8, h: 4, chart };
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [tile] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    const e = sheet.charts[0].series[0].errors!;
    const col = (ref: string) => { const R = parseRange(ref.replace(/^=Dash!/, ''))!; return Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => sheet.value(R.r1 + i, R.c1)); };
    expect(col(e.plus!)).toEqual([1, 1, 1, 1]);
    expect(col(e.minus!)).toEqual([3, 3, 3, 3]);
  });
});

describe('tables made in Excel (coordinators #423)', () => {
  it('get ids no saved table has', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('t', () => {
      for (let r = 0; r < 4; r++) { s.setInput(r, 0, r ? String(r) : 'A'); s.setInput(r, 3, r ? String(r) : 'B'); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 3, c2: 0 }, []), name: 'Mine', id: 7 }, { ...newTable({ r1: 0, c1: 3, r2: 3, c2: 3 }, []), name: 'Other', id: 8 }]);
    });
    const f = await saved(wb);
    // Excel renamed the second: it is no longer the one saved here
    const part = Object.keys(f).find((n) => /^xl\/tables\/table\d+\.xml$/.test(n) && text(f, n).includes('name="Other"'))!;
    edit(f, part, (t) => t.replace(/name="Other" displayName="Other"/, 'name="Renamed" displayName="Renamed"'));
    const { book } = await reopen(f);
    const ids = book.sheets[0].tables.map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain(7);
    expect(ids.filter((id) => id <= 7)).toEqual([7]);
    // and a new table made here takes yet another
    expect(ids).not.toContain(newTable({ r1: 10, c1: 0, r2: 11, c2: 0 }, []).id);
  });
});

describe('polynomial trendlines (coordinators #423)', () => {
  it('keep orders 4 to 6 through an Excel file', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('d', () => {
      for (let r = 0; r < 8; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, String((r + 1) ** 4)); }
      s.setCharts([{ id: 1, kind: 'scatter', series: [{ x: '=Data!$A$1:$A$8', y: '=Data!$B$1:$B$8', fit: { kind: 'poly4' } }], x: {}, y: {}, at: { row: 0, col: 4, dx: 0, dy: 0 }, w: 300, h: 200 } as never]);
    });
    const f = await saved(wb);
    const chartPart = Object.keys(f).find((n) => /^xl\/charts\/chart\d+\.xml$/.test(n))!;
    expect(text(f, chartPart)).toMatch(/<c:trendlineType val="poly"\/><c:order val="4"\/>/);
    // changed in Excel to order 5 (so the chart is Excel's)
    edit(f, chartPart, (t) => t.replace('<c:order val="4"/>', '<c:order val="5"/>'));
    const { book } = await reopen(f);
    expect(book.sheets[0].charts[0].series[0].fit?.kind).toBe('poly5');
  });
});

describe('chemistry reached through a defined name (coordinators #423)', () => {
  it('is saved as its value, not as a formula Excel can\'t work out', async () => {
    const wb = new Workbook(['Data']);
    wb.edit('n', () => {
      wb.setNames([{ name: 'Mass', formula: '=MW("CCO")' }, { name: 'Twice', formula: '=Mass*2' }, { name: 'Plain', formula: '=2' }]);
      wb.sheet.setInput(0, 0, '=Twice+1');
      wb.sheet.setInput(1, 0, '=Plain+1');
    });
    const sheet = text(await saved(wb), 'xl/worksheets/sheet1.xml');
    expect(sheet).not.toMatch(/<c r="A1"[^>]*>(?:(?!<\/c>).)*<f>/);
    expect(sheet).toMatch(/<c r="A2"[^>]*><f>Plain\+1<\/f>/);
  });
});

describe('an AutoFilter changed in Excel (coordinators #423)', () => {
  const filtered = () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('d', () => {
      s.setInput(0, 0, 'Yield');
      for (let r = 1; r <= 6; r++) s.setInput(r, 0, String(r * 10));
      s.setFilter({ range: { r1: 0, c1: 0, r2: 6, c2: 0 }, conditions: { 0: { kind: 'compare', op: '>', value: 20 } } });
    });
    return wb;
  };

  it('is Excel\'s on opening, not the copy saved here', async () => {
    const f = await saved(filtered());
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/val="20"/, 'val="40"'));
    const { book } = await reopen(f);
    expect(book.sheets[0].filter?.conditions[0]).toMatchObject({ kind: 'compare', op: '>', value: 40 });
  });

  it('left alone in Excel, is the copy saved here', async () => {
    const wb = filtered();
    wb.edit('c', () => wb.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 6, c2: 0 }, conditions: { 0: { kind: 'contains', text: '5' } } }));
    const { book } = await reopen(await saved(wb));
    expect(book.sheets[0].filter?.conditions[0]).toEqual({ kind: 'contains', text: '5' });
  });
});

describe('PivotTables changed in Excel (coordinators #423)', () => {
  const pt = (over: Partial<PivotTable> = {}): PivotTable => ({
    id: newPivotId(), name: 'PivotTable1', source: '=Sheet1!$A$1:$C$6', at: { row: 0, col: 6 },
    rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true, ...over,
  });
  it('differ from the saved copy when their source or hidden items changed', () => {
    expect(samePivot(pt(), pt({ source: 'Sheet1!A1:C6' }))).toBe(true);
    expect(samePivot(pt(), pt({ source: '=Sheet1!$A$1:$C$9' }))).toBe(false);
    expect(samePivot(pt(), pt({ hidden: { Catalyst: ['Pd'] } }))).toBe(false);
    expect(samePivot(pt({ hidden: { Catalyst: ['Pd', 'Cu'], Solvent: [] } }), pt({ hidden: { Catalyst: ['Cu', 'Pd'] } }))).toBe(true);
  });
});

describe('a long drop-down list edited in Excel (coordinators #423)', () => {
  it('opens with the items Excel left on the hidden list sheet', async () => {
    const wb = new Workbook(['Data']);
    const items = Array.from({ length: 40 }, (_, i) => `Reagent number ${i + 1}`);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: items.join(', ') })]));
    const f = await saved(wb);
    const listPart = Object.entries(f).find(([n, b]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n) && n !== 'xl/worksheets/sheet1.xml' && strFromU8(b).includes('<sheetData>'))![0];
    // Excel: the third item retyped
    edit(f, listPart, (t) => t.replace(/<c r="A3"[^>]*>.*?<\/c>/, '<c r="A3" t="inlineStr"><is><t>Fresh reagent</t></is></c>'));
    const { book } = await reopen(f);
    const v = book.sheets[0].validations[0];
    expect(v.value1).toContain('Fresh reagent');
    expect(v.value1).not.toContain('Reagent number 3,');
    // and unchanged, the list as typed
    const again = await reopen(await saved(wb));
    expect(again.book.sheets[0].validations[0].value1).toBe(items.join(', '));
  });
});

describe('review round on the fixes above (coordinators #423)', () => {
  it('a PivotTable left alone in Excel keeps its id, its typed source and its hidden items', async () => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('d', () => {
      s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Solvent'); s.setInput(0, 2, 'Yield');
      ['Pd', 'Cu', 'Pd', 'Ni', 'Cu'].forEach((c, i) => { s.setInput(i + 1, 0, c); s.setInput(i + 1, 1, i % 2 ? 'THF' : 'DMF'); s.setInput(i + 1, 2, String(50 + i)); });
      // a source with spare rows below the data, a hidden item no longer in it, and one on a field not on an axis
      s.setPivots([{ id: 41, name: 'PivotTable1', source: '=Runs!$A$1:$C$20', at: { row: 0, col: 6 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [],
        hidden: { Catalyst: ['Ni', 'Zn'], Solvent: ['DMF'] }, layout: 'compact', subtotals: true, grandRows: true, grandCols: true }]);
    });
    const { book } = await reopen(await saved(wb));
    const p = book.sheets[0].pivots[0];
    expect(p.id).toBe(41);
    expect(p.source).toBe('=Runs!$A$1:$C$20');
    expect(p.hidden).toEqual({ Catalyst: ['Ni', 'Zn'], Solvent: ['DMF'] });
  });

  it('a chemistry formula replaced in Excel is not moved onto another cell of the same value', async () => {
    const wb = new Workbook(['Data']);
    // (no chemistry engine here: =MW("CCO") shows #VALUE!, and so does the typed error in A5)
    wb.edit('x', () => { wb.sheet.setInput(0, 0, '=MW("CCO")'); wb.sheet.setInput(4, 0, '=VALUE("y")'); });
    const f = await saved(wb);
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace('<c r="A1" t="e"><v>#VALUE!</v></c>', '<c r="A1" t="e"><f>A5</f><v>#VALUE!</v></c>'));
    const { book } = await reopen(f);
    expect(book.sheets[0].cell(0, 0)?.input).toBe('=A5');
    expect(book.sheets[0].cell(4, 0)?.input).toBe('=VALUE("y")');
  });

  it('a dashboard changed in Excel: its whole sheet goes beside it, named within 31 characters, the active sheet kept', async () => {
    const long = 'Catalyst yield dashboard 2026ab';
    const wb = new Workbook(['Data']);
    wb.edit('d', () => {
      wb.sheet.setInput(0, 0, '5');
      wb.addSheet(long).setDashboard({ ...newDashboard(), tiles: [{ id: 320, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] });
      wb.addSheet(`${long.slice(0, 23)} (Excel)`);
      wb.addSheet('Last');
    });
    wb.active = 3;
    const f = await saved(wb);
    edit(f, 'xl/worksheets/sheet2.xml', (t) => t.replace('</sheetData>', '<row r="40"><c r="C40"><f>A1*2</f><v>0</v></c></row></sheetData>'));
    const { book } = await reopen(f);
    const extra = book.sheets[2];
    expect(extra.name.length).toBeLessThanOrEqual(31);
    expect(extra.name).toMatch(/\(Excel 2\)$/);
    expect(book.sheets[book.active].name).toBe('Last');
    // the formula reads the cells it read in Excel, on the same sheet
    expect(extra.cell(39, 2)?.input).toBe('=A1*2');
  });

  it('a PivotTable made in Excel gets an id no saved PivotTable has', async () => {
    const wb = new Workbook(['A', 'B']);
    const fill = (s: Workbook['sheet']) => { s.setInput(0, 0, 'Catalyst'); s.setInput(0, 1, 'Yield'); s.setInput(1, 0, 'Pd'); s.setInput(1, 1, '5'); };
    const mk = (id: number, sheet: string): PivotTable => ({ id, name: 'PivotTable1', source: `=${sheet}!$A$1:$B$2`, at: { row: 0, col: 4 }, rows: ['Catalyst'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true });
    wb.edit('p', () => { fill(wb.sheets[0]); fill(wb.sheets[1]); wb.sheets[0].setPivots([mk(902, 'A')]); wb.sheets[1].setPivots([mk(901, 'B')]); });
    const f = await saved(wb);
    // Excel: the first sheet's PivotTable given another name (so it is Excel's, not the saved one)
    const part = Object.keys(f).find((n) => /^xl\/pivotTables\/pivotTable\d+\.xml$/.test(n) && text(f, n).includes('A1') === false) ?? Object.keys(f).find((n) => /^xl\/pivotTables\/pivotTable1\.xml$/.test(n))!;
    edit(f, part, (t) => t.replace('name="PivotTable1"', 'name="Renamed"'));
    const { book } = await reopen(f);
    const ids = book.sheets.flatMap((s) => s.pivots.map((p) => p.id));
    expect(new Set(ids).size).toBe(2);
  });

  it('a polynomial of order 6 fits x values far from zero (kelvin) as well as near it', () => {
    // y = 1e-6·(x − 305)⁶ + 3: exactly a polynomial of order 6, so the fit gives it back
    const xs = Array.from({ length: 12 }, (_, i) => 300 + i), ys = xs.map((x) => 1e-6 * (x - 305) ** 6 + 3);
    const f = fitPoints('poly6', xs, ys)!;
    expect(f.r2).toBeGreaterThan(0.999999);
    for (const x of xs) expect(fitAt(f, x)).toBeCloseTo(1e-6 * (x - 305) ** 6 + 3, 6);
  });

  it('SIGMA, a chemistry function, is saved as its value', async () => {
    const wb = new Workbook(['Data']);
    wb.edit('x', () => wb.sheet.setInput(0, 0, '=SIGMA("NO2")'));
    const f = await saved(wb);
    expect(text(f, 'xl/worksheets/sheet1.xml')).not.toContain('<f>SIGMA');
  });

  it('a drop-down list whose source is the whole hidden list sheet opens at once', async () => {
    const wb = new Workbook(['Data']);
    const items = Array.from({ length: 40 }, (_, i) => `Reagent number ${i + 1}`);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: items.join(', ') })]));
    const f = await saved(wb);
    edit(f, 'xl/worksheets/sheet1.xml', (t) => t.replace(/(<formula1>[^<!]*!)\$A\$1:\$A\$40/, (_m, head: string) => `${head}$A$1:$XFD$1048576`));
    const t0 = Date.now();
    const { book } = await reopen(f);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(book.sheets[0].validations[0].value1).toContain('Reagent number 40');
  });
});

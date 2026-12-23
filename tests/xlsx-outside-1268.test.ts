// @vitest-environment jsdom
//
// Outside-review fixes for Excel files, charts and in-cell pictures (batch B). Every file here is built in the
// test (written by Chemweave, then changed the way Excel changes it). No new source module is imported at the top.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { moveFormula, gridOf, readGridName, restoreSheet, STILL, type Mover } from '../src/io/xlsx-relocate';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { Package, REL } from '../src/io/ooxml';
import { pointerOf } from '../src/io/xlsx-rich';
import { pickBlock } from '../src/sheet/block-pick';
import { newDashboard } from '../src/sheet/dashboard';
import { newChartBox } from '../src/sheet/chart-box';
import { VectorContext } from '../src/render/vector';
import { drawChart, chartFits, percentData } from '../src/render/chart-draw';
import { SheetCharts, canStack, withKind } from '../src/ui/sheet-chart-ui';
import { keyOf, MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import type { Chart, SeriesData } from '../src/sheet/chart';

// The keyOf calls made while one sheet's part is put back, or a block of formatting is set (counted: the real one
// still runs). `cap`: a run that goes on past it is stopped, so a slow version of the code fails quickly.
const keyCalls = vi.hoisted(() => ({ n: 0, cap: Infinity }));
vi.mock('../src/sheet/refs', async (orig) => {
  const real = await orig<typeof import('../src/sheet/refs')>();
  return { ...real, keyOf: (...a: Parameters<typeof real.keyOf>) => { if (++keyCalls.n > keyCalls.cap) throw new Error('too many keyOf calls'); return real.keyOf(...a); } };
});

const popup = vi.hoisted(() => ({ items: [] as [string, () => void, boolean?][] }));
vi.mock('../src/ui/sheet-view', async (orig) => {
  const real = await orig<typeof import('../src/ui/sheet-view')>();
  return { ...real, popupMenu: (_x: number, _y: number, items: [string, () => void, boolean?][]) => { popup.items = items.filter(Boolean); } };
});

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const reopen = (f: Files) => readXlsx(zipSync(f));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// ---------------------------------------------------------------- a range with one fixed and one relative end

describe('Excel outside ▸ a range that lost its fixed end keeps no wrong relative end', () => {
  // (Excel took row 2 out: 0-based row 1. The grid lists row 2 as taken out and row 3 as now row 2.)
  const gone = (listedFive?: number): Mover => ({
    row: (r) => (r === 1 ? null : r > 1 ? r - 1 : r),
    col: (c) => c,
    rowGone: (r) => r === 1,
    colGone: () => false,
    rowListed: (r) => (r === 1 ? null : r === 2 ? 1 : r === 4 ? listedFive : undefined),
  });

  it('keeps Excel\'s value rather than a range that still ends one row too low', () => {
    // no source needed: spreadsheet formula text, not chemistry. MW() is Chemweave's molecular weight function.
    const out = moveFormula('=SUMPRODUCT(MW($A$2:A5))', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, gone());
    expect(out === null || out === '=SUMPRODUCT(MW($A$2:A4))').toBe(true);
    expect(out).not.toBe('=SUMPRODUCT(MW($A$2:A5))');
  });

  it('moves the relative end as the grid says when the grid lists it', () => {
    expect(moveFormula('=SUMPRODUCT(MW($A$2:A5))', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, gone(3))).toBe('=SUMPRODUCT(MW($A$2:A4))');
    expect(moveFormula('=SUMPRODUCT(MW(A5:$A$2))', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, gone(3))).not.toBe('=SUMPRODUCT(MW(A5:$A$2))');
  });
});

// ---------------------------------------------------------------- Formula Style off and the grid name

describe('Excel outside ▸ rows with Formula Style off do not crowd out the grid name', () => {
  it('lists the rows a formula points at even when hundreds of rows are off', () => {
    const off = Array.from({ length: 900 }, (_, i) => 20 + i);
    const ms = { name: 'S', id: 1, defs: [], chemCols: [], chemOffRows: off, cells: [{ r: 0, c: 1, wrote: 1, formula: '=SUM($A$2:$A$9000)' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'S')!;
    expect(g.rows).toContain(1);
    expect(g.rows).toContain(8999);
    // (and the name still fits what Excel takes)
    expect(g.rows.length + g.cols.length).toBeLessThan(900);
  });
});

describe('Excel outside ▸ Formula Style off on a column with formatted cells', () => {
  it('turns off the cells of that column that have formatting of their own', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { s.setCell(0, 2, { input: 'C9H8O4', style: { bold: true } }); s.setCell(1, 3, { input: 'x', style: { bold: true } }); });
    const ms = { name: 'S', id: 1, cells: [], defs: [], chemCols: [], chemOffCols: [2] } as unknown as ModelSheet;
    restoreSheet(s, ms, new Map(), STILL, new Map(), (a, b) => a === b, '');
    expect(s.cell(0, 2)?.style?.chem).toBe(false);
    expect(s.cell(0, 2)?.style?.bold).toBe(true);
    expect(s.cell(1, 3)?.style?.chem).toBeUndefined();
  });
});

describe('Excel outside ▸ many rows with Formula Style off on a wide sparse sheet', () => {
  it('does not visit every column of every row', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => s.setCell(1600, MAX_COLS - 1, { input: 'x' }));
    const rows = Array.from({ length: 1500 }, (_, i) => 10 + i);
    const ms = { name: 'S', id: 1, cells: [], defs: [], chemCols: [], chemOffRows: rows } as unknown as ModelSheet;
    keyCalls.n = 0; keyCalls.cap = 2_000_000;
    try { restoreSheet(s, ms, new Map(), STILL, new Map(), (a, b) => a === b, ''); } finally { keyCalls.cap = Infinity; }
    expect(keyCalls.n).toBeLessThan(200_000);
    expect(s.rowStyles.get(10)?.chem).toBe(false);
  });
});

describe('Excel outside ▸ putting back many equal structures', () => {
  it('does not refilter the list of candidates for each structure', () => {
    const N = 1500;
    const wb = new Workbook(['S']);
    const s: Sheet = wb.sheets[0];
    const raw = new Map<number, string>();
    // no source needed: SMILES for ethanol (a stand-in value, compared as text)
    wb.build(() => { for (let r = 0; r < N; r++) { s.setCell(r, 0, { input: 'CCO', style: { numFmt: ';;;' } }); raw.set(keyOf(r, 0), 'CCO'); } });
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    // (saved far below, where Excel no longer has them: each is looked for by its value)
    const cells = Array.from({ length: N }, (_, j) => ({ r: 100000 + j, c: 0, wrote: 'CCO', structure: empty }));
    const ms = { name: 'S', id: 1, cells, defs: [], chemCols: [] } as unknown as ModelSheet;
    keyCalls.n = 0; keyCalls.cap = 3_000_000;
    try { expect(restoreSheet(s, ms, raw, STILL, new Map(), (a, b) => a === b, ';;;').structures).toBe(N); } finally { keyCalls.cap = Infinity; }
    expect(keyCalls.n).toBeLessThan(60_000);
  });
});

// ---------------------------------------------------------------- stacked lines

describe('Excel outside ▸ stacked line charts can be turned on and off', () => {
  const line = (over: Partial<Chart> = {}): Chart => ({ ...newChartBox('line').chart, ...over });

  it('lets a line chart be stacked, and keeps stacking when its kind is chosen again', () => {
    expect(canStack('line')).toBe(true);
    // (a stacked column chart made a line chart is plain lines: tests/outside-1277-1279.test.ts)
    expect(withKind(line({ stacked: true }), 'line').stacked).toBe(true);
    expect(withKind(line({ stacked: true, percent: true }), 'line').percent).toBe(true);
  });

  it('shows the Stacked boxes of a line chart, and they turn stacking back on after it was turned off', () => {
    let chart = line({ stacked: true });
    const wb = new Workbook(['Data']);
    const charts = new SheetCharts({ view: { sheet: wb.sheet, wb }, flash: () => {} } as never);
    charts.target = { get: () => chart, set: (c) => { chart = c; }, remove: () => {} };
    const box = (label: string) => charts.panel(chart).find((r) => r.firstElementChild?.firstChild?.textContent === label)?.querySelector('input');
    expect(box('Stacked')).toBeTruthy();
    const off = box('Stacked')!;
    off.checked = false;
    off.dispatchEvent(new Event('change'));
    expect(chart.stacked).toBeUndefined();
    const on = box('Stacked')!;
    expect(on).toBeTruthy();
    on.checked = true;
    on.dispatchEvent(new Event('change'));
    expect(chart.stacked).toBe(true);
  });

  it('words the Change Chart Type items without a list of kinds, and enables them for a line chart', () => {
    const chart = line();
    const wb = new Workbook(['Data']);
    const charts = new SheetCharts({ view: { sheet: wb.sheet, wb }, flash: () => {} } as never);
    charts.target = { get: () => chart, set: () => {}, remove: () => {} };
    popup.items = [];
    charts.typeMenu(0, 0);
    const stacked = popup.items.filter((i) => /Stacked/.test(i[0]));
    expect(stacked.map((i) => i[0])).toEqual(['Stacked', '100% Stacked']);
    expect(stacked.every((i) => i[2] === true)).toBe(true);
  });
});

describe('Excel outside ▸ fitted lines on a stacked line chart', () => {
  // A stays at 4; B halves each step (4, 2, 1): its first-order rate constant is ln 2 = 0.693 per step (k = ln 2 / half-life, a halving each step)
  const data: SeriesData[] = [
    { name: 'A', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [4, 4, 4], color: '#4472c4', index: 0 },
    { name: 'B', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [4, 2, 1], color: '#ed7d31', index: 1 },
  ];
  const chartWith = (over: Partial<Chart>): Chart => {
    const c = { ...newChartBox('line').chart, ...over } as Chart;
    return { ...c, series: [{ ...c.series[0] }, { ...(c.series[1] ?? c.series[0]), fit: { kind: 'order1', showEq: true } }] } as Chart;
  };

  it('fits the series\' own values on the canvas, as the chart pane does', () => {
    const c = chartWith({ stacked: true });
    const hits = drawChart(new VectorContext(), c, data, c.w, c.h);
    expect(hits.fits[1]!.coef[1]).toBeCloseTo(Math.LN2, 6);
    expect(hits.fits[1]).toEqual(chartFits(c, data)[1]);
  });

  it('fits the percent values of a 100% stacked chart, as the pane does', () => {
    const c = chartWith({ stacked: true, percent: true });
    const hits = drawChart(new VectorContext(), c, data, c.w, c.h);
    // (B's shares are 0.5, 0.333 and 0.2: first-order k = ln(0.5 / 0.2) / 2 = 0.458, not the 0.693 of its own values)
    expect(hits.fits[1]!.coef[1]).toBeCloseTo(Math.log(0.5 / 0.2) / 2, 3);
    expect(hits.fits[1]).toEqual(chartFits(c, percentData(data))[1]);
  });
});

describe('Excel outside ▸ data labels on a stacked line chart use the axis number format', () => {
  it('shows the label as the value axis formats it', () => {
    const data: SeriesData[] = [{ name: 'A', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [4, 4, 4], color: '#4472c4', index: 0 }];
    const base = newChartBox('line').chart;
    const c = { ...base, stacked: true, y: { numFmt: '0.0', min: 0, max: 40, step: 10 }, series: [{ ...base.series[0], labels: true }] } as Chart;
    const v = new VectorContext();
    drawChart(v, c, data, c.w, c.h);
    const texts = v.items.filter((i) => i.kind === 'text').map((i) => (i as { text: string }).text);
    expect(texts).toContain('4.0');
  });
});

// ---------------------------------------------------------------- pictures in cells

describe('Excel outside ▸ pictures in cells copied across hidden rows', () => {
  it('keeps the picture when a block is picked from the rows shown', () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setCell(0, 0, { input: 'structure', rich: { vm: 1, input: 'structure' } }); wb.sheet.setInput(1, 0, 'hidden'); wb.sheet.setInput(2, 0, 'shown'); });
    const s = wb.sheet;
    const R = { r1: 0, c1: 0, r2: 2, c2: 0 };
    const picked = pickBlock(s.copy(R), R, [0, 2], [0]);
    wb.edit('paste', () => s.paste({ row: 5, col: 0 }, picked));
    expect(pointerOf(s.cell(5, 0))).toBe(1);
    expect(s.cell(6, 0)?.input).toBe('shown');
  });
});

describe('Excel outside ▸ a cell holding only a picture', () => {
  const only = () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setCell(0, 0, { rich: { vm: 1 } }));
    return wb;
  };

  it('Copy and Paste carry it', () => {
    const wb = only();
    const block = wb.sheet.copy({ r1: 0, c1: 0, r2: 0, c2: 0 });
    wb.edit('paste', () => wb.sheet.paste({ row: 3, col: 0 }, block));
    expect(pointerOf(wb.sheet.cell(3, 0))).toBe(1);
  });

  it('Cut and Paste moves it', () => {
    const wb = only();
    wb.edit('move', () => wb.sheet.move({ r1: 0, c1: 0, r2: 0, c2: 0 }, { row: 4, col: 0 }));
    expect(pointerOf(wb.sheet.cell(4, 0))).toBe(1);
    expect(wb.sheet.cell(0, 0)?.rich).toBeUndefined();
  });

  it('Fill Down carries it', () => {
    const wb = only();
    wb.edit('fill', () => wb.sheet.fill({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 2, c2: 0 }));
    expect(pointerOf(wb.sheet.cell(2, 0))).toBe(1);
  });
});

// ---------------------------------------------------------------- XLS values

describe('Excel outside ▸ XLS formulas that read a cell Chemweave can\'t work out', () => {
  // BIFF8 records built here ([MS-XLS] 2.4.127 Formula, 2.5.198.17 Ftab: function 211 is LENB; ptgInt 0x1e, ptgRef 0x44, ptgAdd 0x03, ptgFunc 0x21)
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const f64 = (v: number) => [...new Uint8Array(new Float64Array([v]).buffer)];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const formula = (r: number, c: number, cached: number, tokens: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(tokens.length), ...tokens]);

  it('keeps the value Excel saved for a formula over a cell that uses a function this program lacks', async () => {
    const lenb = [0x1e, ...u16(5), 0x21, 211, 0];
    const plus = [0x44, ...u16(0), ...u16(0xc000), 0x1e, ...u16(1), 0x03];
    const rows = [...formula(0, 0, 1, lenb), ...formula(0, 1, 2, plus)];
    const g = (at: number) => [...BOF(0x0005), ...rec(0x0085, [...u32(at), 0, 0, 5, 0, ...latin('Sheet')]), ...EOF];
    const { book } = readXls(writeCfb([['Workbook', new Uint8Array([...g(g(0).length), ...BOF(0x0010), ...rows, ...EOF])]]));
    expect(book.sheets[0].cell(0, 1)?.input).toBe('=A1+1');
    const f = unzipSync(await writeXlsx(book, plain));
    expect(strFromU8(f['xl/worksheets/sheet1.xml'])).toContain('<f>A1+1</f><v>2</v>');
  });
});

describe('Excel outside ▸ kept Excel values after a defined name changes', () => {
  it('drops the kept value when a name that is a constant is given another meaning', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { wb.names.push({ name: 'Factor', formula: '=2' }); s.setInput(0, 0, '=LENB(5)*Factor'); });
    const k = keyOf(0, 0);
    keepFileValues(wb, new Map([[s, new Map([[k, { v: 2 }]])]]));
    expect(fileValues(wb)(s, k)).toBe(2);
    wb.names[0] = { name: 'Factor', formula: '=3' };
    expect(fileValues(wb)(s, k)).toBeUndefined();
  });
});

describe('Excel outside ▸ kept XLS values with many running ranges', () => {
  it('does not scan each growing range again', () => {
    const N = 1200;
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { for (let i = 0; i < N; i++) { s.setInput(i, 0, String(i)); s.setInput(i, 1, `=LENB(A$1:A${i + 1})`); } });
    const list = new Map<number, { v: number }>();
    for (let i = 0; i < N; i++) list.set(keyOf(i, 1), { v: i });
    keyCalls.n = 0; keyCalls.cap = 3_000_000;
    try { keepFileValues(wb, new Map([[s, list]])); } finally { keyCalls.cap = Infinity; }
    expect(keyCalls.n).toBeLessThan(50_000);
    expect(fileValues(wb)(s, keyOf(5, 1))).toBe(5);
  });
});

// ---------------------------------------------------------------- dashboards

describe('Excel outside ▸ a dashboard that got only notes, pictures or an in-cell picture in Excel', () => {
  async function dashboardFile(): Promise<{ f: Files; donor: Files }> {
    const plainBook = new Workbook(['Screen', 'Dash']);
    plainBook.build(() => {
      plainBook.sheets[1].setObjects([{ id: 7001, kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 120, h: 80, src: PNG } as never]);
      plainBook.sheets[1].setNote(2, 2, { text: 'check', author: 'Researcher' } as never);
    });
    const donor = await saved(plainBook);
    const wb = new Workbook(['Screen']);
    wb.build(() => {
      wb.sheet.setInput(0, 0, 'Catalyst');
      wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] });
    });
    return { f: await saved(wb), donor };
  }

  it('copies the stand-in\'s cells to the sheet beside it, so the warning is true', async () => {
    const { f, donor } = await dashboardFile();
    for (const k of Object.keys(donor)) if (/^xl\/(drawings|media|comments|threadedComments)/.test(k) || /vmlDrawing/.test(k) || k === 'xl/worksheets/_rels/sheet2.xml.rels') f[k] = donor[k];
    // (Excel's sheet: the stand-in's own cells as saved, with the drawing and the comment added)
    const standIn = /<sheetData>.*<\/sheetData>/s.exec(text(f, 'xl/worksheets/sheet2.xml'))![0];
    f['xl/worksheets/sheet2.xml'] = strToU8(text(donor, 'xl/worksheets/sheet2.xml').replace(/<sheetData\s*\/>|<sheetData>.*?<\/sheetData>/s, () => standIn));
    f['[Content_Types].xml'] = donor['[Content_Types].xml'];
    const { book } = await reopen(f);
    expect(book.sheets.map((s) => s.name)).toEqual(['Screen', 'Dash', 'Dash (Excel)']);
    expect(book.sheets[2].objects).toHaveLength(1);
    expect(book.sheets[2].cell(0, 0)?.input).toBe('Screen');
  });

  it('keeps an in-cell picture put on the stand-in, on the sheet beside it', async () => {
    // the book with two pictures in cells (laid out as Excel 365 writes them), then a dashboard sheet added to it
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    const list = `<sheet name="Sheet1" sheetId="1" r:id="${pkg.relate('xl/workbook.xml', `${R}/worksheet`, 'worksheets/sheet1.xml')}"/>`;
    pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${R}"><sheetData><row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c></row></sheetData></worksheet>`);
    const parts = [
      { path: 'xl/metadata.xml', rel: `${R}/sheetMetadata`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
        xml: `<metadata xmlns="${MAIN}" xmlns:xlrd="${RD}"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000"/></metadataTypes>` +
          '<futureMetadata name="XLRICHVALUE" count="1"><bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="0"/></ext></extLst></bk></futureMetadata>' +
          '<valueMetadata count="1"><bk><rc t="1" v="0"/></bk></valueMetadata></metadata>' },
      { path: 'xl/richData/rdrichvaluestructure.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', type: 'application/vnd.ms-excel.rdrichvaluestructure+xml',
        xml: `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>` },
      { path: 'xl/richData/rdrichvalue.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', type: 'application/vnd.ms-excel.rdrichvalue+xml',
        xml: `<rvData xmlns="${RD}" count="1"><rv s="0"><v>0</v><v>5</v></rv></rvData>` },
      { path: 'xl/richData/richValueRel.xml', rel: 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', type: 'application/vnd.ms-excel.richvaluerel+xml',
        xml: `<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${R}"><rel r:id="rId1"/></richValueRels>` },
    ];
    for (const p of parts) { pkg.add(p.path, p.xml, p.type); pkg.relate('xl/workbook.xml', p.rel, p.path.replace(/^xl\//, '')); }
    pkg.add('xl/media/image1.png', png, 'image/png');
    pkg.relate('xl/richData/richValueRel.xml', `${R}/image`, '../media/image1.png', false, 'rId1');
    pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}</sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    const { book } = await readXlsx(pkg.build());
    book.build(() => { book.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] }); });
    const f = await saved(book);
    // Excel's sheet: a picture put in cell C3 of the stand-in
    const sheet = 'xl/worksheets/sheet2.xml';
    f[sheet] = strToU8(text(f, sheet).replace('</sheetData>', '<row r="3"><c r="C3" t="e" vm="1"><v>#VALUE!</v></c></row></sheetData>'));
    const back = (await reopen(f)).book;
    const side = back.sheets.find((s) => s.name === 'Dash (Excel)');
    expect(side).toBeTruthy();
    expect(pointerOf(side!.cell(2, 2))).toBe(1);
  });
});

// ---------------------------------------------------------------- review findings (second round)

describe('Excel outside ▸ a block with a relative end is moved only through rows the grid lists', () => {
  // (Excel took row 3 out: 0-based row 2; the rows after it are one up. Only the rows named in `listed` are in the grid's name.)
  const took = (...listed: number[]): Mover => ({
    row: (r) => (r === 2 ? null : r > 2 ? r - 1 : r),
    col: (c) => c,
    rowGone: (r) => r === 2,
    colGone: () => false,
    rowListed: (r) => (!listed.includes(r) ? undefined : r === 2 ? null : r > 2 ? r - 1 : r),
  });
  // no source needed: spreadsheet formula text, not chemistry. MW() is Chemweave's molecular weight function.
  const move = (f: string, m: Mover, from = 0, to = 0) => moveFormula(f, 'Calc', { row: from, col: 1 }, { row: to, col: 1 }, m);

  it('keeps Excel\'s value when the fixed end stayed but a row between was taken out, and the end is not listed', () => {
    expect(move('=SUMPRODUCT(MW($A$2:A5))', took(1, 2))).toBeNull();
    expect(move('=SUMPRODUCT(MW($A$2:A5))', took(1, 2, 4))).toBe('=SUMPRODUCT(MW($A$2:A4))');
  });

  it('does not take the end with the formula\'s own cell when rows were taken out above and below it', () => {
    // rows 2 and 7 taken out, the formula's cell from row 10 to row 8, row 3 listed: the end A5 is not known
    const two: Mover = {
      row: (r) => (r === 1 || r === 6 ? null : r < 1 ? r : r < 6 ? r - 1 : r - 2),
      col: (c) => c,
      rowGone: (r) => r === 1 || r === 6,
      colGone: () => false,
      rowListed: (r) => (r === 1 || r === 6 ? null : r === 2 ? 1 : undefined),
    };
    expect(move('=SUMPRODUCT(MW($A$2:A5))', two, 9, 7)).toBeNull();
  });

  it('keeps a fully relative block\'s end where the grid lists it, and not otherwise', () => {
    expect(move('=SUM(A2:A5)', took(1, 4))).toBe('=SUM(A2:A4)');
    expect(move('=SUM(A2:A5)', took(1))).toBeNull();
  });

  it('still moves listed single cells and fixed blocks as before, and relative blocks with a mover that lists nothing', () => {
    expect(move('=SUMPRODUCT(MW($A$2:$A$5))', took())).toBe('=SUMPRODUCT(MW($A$2:$A$4))');
    expect(move('=MW($A$5)', took())).toBe('=MW($A$4)');
    const down: Mover = { row: (r) => r + 2, col: (c) => c };
    expect(move('=SUM(A2:A5)', down, 0, 2)).toBe('=SUM(A4:A7)');
    expect(move('=SUM(A2:A5)', STILL, 0, 2)).toBe('=SUM(A4:A7)');
  });

  it('lists the relative ends of blocks in the grid, so a file Excel changed can say where they went', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 0, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW($A$2:A5))' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    expect(g.rows).toEqual(expect.arrayContaining([1, 4]));
    // (read back: the end Excel moved to row 4 is found through the name)
    const area = (c: number) => `Calc!$${String.fromCharCode(65 + c)}:$${String.fromCharCode(65 + c)}`;
    const name = [...g.cols.map(area), ...g.rows.map((r) => `Calc!$${r === 4 ? 4 : r + 1}:$${r === 4 ? 4 : r + 1}`)].join(',');
    const m = readGridName(name, g);
    expect(m.rowListed?.(4)).toBe(3);
  });
});

describe('Excel outside ▸ Formula Style off rows and columns take the room left after other sheets\' places', () => {
  it('lists the rows and columns that formulas on other sheets point at, and the off columns before the off rows', () => {
    const off = Array.from({ length: 900 }, (_, i) => 20 + i);
    const ms = { name: 'S', id: 1, defs: [], chemCols: [], chemOffRows: off, chemOffCols: [7, 8], cells: [] } as unknown as ModelSheet;
    // (another sheet's formula reads =MW(S!$D$5001:$D$5002) and S!$A$500)
    const g = gridOf(ms, 'S', { cols: new Set([3]), rows: new Set([5000, 5001, 499]) })!;
    expect(g.cols).toEqual(expect.arrayContaining([3, 7, 8]));
    expect(g.rows).toEqual(expect.arrayContaining([5000, 5001, 499]));
    // (the off rows take what is left, and the name still fits what Excel takes)
    expect(g.rows.filter((r) => r >= 20 && r < 920).length).toBeLessThan(900);
  });
});

describe('Excel outside ▸ Formula Style off rows on a sheet with thousands of cells', () => {
  it('sets the row\'s formatting and the cells in it, not every place of the row', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => {
      for (let r = 0; r < 5000; r++) s.setCell(r, 0, { input: String(r) });
      s.setCell(6000, MAX_COLS - 1, { input: 'x' });
    });
    const rows = Array.from({ length: 1500 }, (_, i) => 10 + i);
    const ms = { name: 'S', id: 1, cells: [], defs: [], chemCols: [], chemOffRows: rows } as unknown as ModelSheet;
    keyCalls.n = 0; keyCalls.cap = 2_000_000;
    try { restoreSheet(s, ms, new Map(), STILL, new Map(), (a, b) => a === b, ''); } finally { keyCalls.cap = Infinity; }
    expect(keyCalls.n).toBeLessThan(100_000);
    expect(s.rowStyles.get(10)?.chem).toBe(false);
    expect(s.cell(10, 0)?.style?.chem).toBe(false);
    expect(s.cell(10, 0)?.input).toBe('10');
    expect(s.cell(2000, 0)?.style?.chem).toBeUndefined();
  });
});

describe('Excel outside ▸ equal structures whose SMILES is in another column', () => {
  it('finds each one\'s nearest cell without looking through them all', () => {
    const N = 1500;
    const wb = new Workbook(['S']);
    const s: Sheet = wb.sheets[0];
    const raw = new Map<number, string>();
    // no source needed: SMILES for ethanol (a stand-in value, compared as text)
    wb.build(() => { for (let r = 0; r < N; r++) { s.setCell(r, 3, { input: 'CCO' }); raw.set(keyOf(r, 3), 'CCO'); } });
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const cells = Array.from({ length: N }, (_, j) => ({ r: 100000 + j, c: 0, wrote: 'CCO', shown: true, structure: empty }));
    const ms = { name: 'S', id: 1, cells, defs: [], chemCols: [] } as unknown as ModelSheet;
    keyCalls.n = 0; keyCalls.cap = 3_000_000;
    let out;
    try { out = restoreSheet(s, ms, raw, STILL, new Map(), (a, b) => a === b, ''); } finally { keyCalls.cap = Infinity; }
    expect(keyCalls.n).toBeLessThan(60_000);
    expect(out.structures).toBe(N);
  });
});

describe('Excel outside ▸ kept Excel values change with the names a formula uses only', () => {
  it('keeps the value of a formula that uses no name when another name is added or changed', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { wb.names.push({ name: 'Factor', formula: '=2' }); s.setInput(0, 0, '=LENB(5)'); s.setInput(1, 0, '=LENB(5)*Factor'); });
    keepFileValues(wb, new Map([[s, new Map([[keyOf(0, 0), { v: 1 }], [keyOf(1, 0), { v: 2 }]])]]));
    wb.names.push({ name: 'Other', formula: '=7' });
    expect(fileValues(wb)(s, keyOf(0, 0))).toBe(1);
    expect(fileValues(wb)(s, keyOf(1, 0))).toBe(2);
    wb.names[0] = { name: 'Factor', formula: '=3' };
    expect(fileValues(wb)(s, keyOf(0, 0))).toBe(1);
    expect(fileValues(wb)(s, keyOf(1, 0))).toBeUndefined();
  });
});

describe('Excel outside ▸ a kept value read through a formula that has none', () => {
  it('is dropped when the cell at the start of the chain is edited', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, '5'); s.setInput(0, 1, '=LENB(A1)'); s.setInput(0, 2, '=IF(ISERROR(B1),1,1)'); s.setInput(0, 3, '=LENB(C1)'); });
    keepFileValues(wb, new Map([[s, new Map([[keyOf(0, 1), { v: 1 }], [keyOf(0, 3), { v: 1 }]])]]));
    expect(fileValues(wb)(s, keyOf(0, 3))).toBe(1);
    wb.build(() => s.setInput(0, 0, '678'));
    expect(fileValues(wb)(s, keyOf(0, 1))).toBeUndefined();
    expect(fileValues(wb)(s, keyOf(0, 3))).toBeUndefined();
  });
});

describe('Excel outside ▸ values Excel saved for formulas on a dashboard\'s stand-in', () => {
  it('go with the cells to the sheet beside it', async () => {
    const wb = new Workbook(['Screen']);
    wb.build(() => {
      wb.sheet.setInput(0, 0, 'Catalyst');
      wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] });
    });
    const f = await saved(wb);
    const sheet = 'xl/worksheets/sheet2.xml';
    // Excel's sheet: a formula typed on the stand-in, with the value Excel saved for it (LENB is a function this program lacks)
    const row = '<row r="5"><c r="B5"><f>LENB(A1)</f><v>7</v></c></row>';
    f[sheet] = strToU8(/<sheetData\s*\/>/.test(text(f, sheet)) ? text(f, sheet).replace(/<sheetData\s*\/>/, () => `<sheetData>${row}</sheetData>`) : text(f, sheet).replace('</sheetData>', () => `${row}</sheetData>`));
    const { book } = await reopen(f);
    const side = book.sheets.find((x) => x.name === 'Dash (Excel)');
    expect(side?.cell(4, 1)?.input).toBe('=LENB(A1)');
    const g = await saved(book);
    expect(Object.keys(g).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).some((k) => text(g, k).includes('<f>LENB(A1)</f><v>7</v>'))).toBe(true);
  });
});

describe('Excel outside ▸ Formula Style off on a column, written and read', () => {
  it('keeps the setting on a bold cell of the column and on the column', async () => {
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => {
      // no source needed: a formula-style test cell (a molecular formula, not a lab sample)
      s.setCell(0, 2, { input: 'C9H8O4', style: { bold: true } });
      s.setCell(1, 2, { input: 'H2O' });
      // (Formula Style off on the whole column, as the Format ▸ Cells box sets it: the cells in use change with it)
      s.patchStyle({ r1: 0, c1: 2, r2: MAX_ROWS - 1, c2: 2 }, { chem: false });
    });
    const back = (await reopen(await saved(wb))).book.sheets[0];
    expect(back.colStyles.get(2)?.chem).toBe(false);
    expect(back.cell(0, 2)?.style?.bold).toBe(true);
    expect(back.cell(0, 2)?.style?.chem).toBe(false);
    expect(back.cell(1, 2)?.input).toBe('H2O');
    expect(back.styleAt(1, 2)?.chem).toBe(false);
  });
});

describe('Excel outside ▸ stacked line charts written and read', () => {
  const chartBook = (over: Partial<Chart>) => {
    const wb = new Workbook(['Data']);
    wb.edit('x', () => {
      [['Time', 'A', 'B'], ['1', '4', '4'], ['2', '4', '2'], ['3', '4', '1']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t)));
      wb.sheet.setCharts([{ id: 1, kind: 'line', at: { row: 0, col: 4, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'right', series: [
        { name: 'A', x: '=Data!$A$2:$A$4', y: '=Data!$B$2:$B$4' }, { name: 'B', x: '=Data!$A$2:$A$4', y: '=Data!$C$2:$C$4' }], ...over } as Chart]);
    });
    return wb;
  };

  it('writes stacked and 100% stacked as Excel\'s groupings and reads them back', async () => {
    const one = await saved(chartBook({ stacked: true }));
    expect(text(one, 'xl/charts/chart1.xml')).toContain('<c:grouping val="stacked"/>');
    const a = (await reopen(one)).book.sheets[0].charts[0];
    expect(a.kind).toBe('line');
    expect(a.stacked).toBe(true);
    expect(a.percent).toBeFalsy();
    const two = await saved(chartBook({ stacked: true, percent: true }));
    expect(text(two, 'xl/charts/chart1.xml')).toContain('<c:grouping val="percentStacked"/>');
    const b = (await reopen(two)).book.sheets[0].charts[0];
    expect(b.stacked).toBe(true);
    expect(b.percent).toBe(true);
  });
});

describe('Excel outside ▸ a cell holding only a picture counts as holding content', () => {
  it('is not written over by results, and an insert that pushes it off the sheet is refused', async () => {
    const { cellHoldsContent } = await import('../src/sheet/cell-holds');
    expect(cellHoldsContent({ rich: { id: 1 } } as never)).toBe(true);
    expect(cellHoldsContent({ style: { bold: true } } as never)).toBe(false);
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => s.setCell(1048575, 0, { rich: { id: 1 } } as never));
    expect(s.insertLosesData('row', 0, 1)).toBe(true);
  });
});

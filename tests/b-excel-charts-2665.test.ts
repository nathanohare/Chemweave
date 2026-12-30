// @vitest-environment jsdom
//
// Excel files and charts: long smoothed and dashed lines, a gradient behind a chart, a folded group beside a filter that isn't read
// whole, circular INDIRECT formulas, tails of distributions, charts naming many sheets, a tile far down a dashboard, a row
// indented over a bold column, old Excel files with a long shared formula, tiny amounts in a cell with a unit, and duplicates under
// a Formula heading with a blank cell first.

import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { readChartXml } from '../src/io/xlsx-chart';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { chartItems } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { boxData, boxFromCaches, boxSeriesNames, newChartBox } from '../src/sheet/chart-box';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { newCondFormat } from '../src/sheet/conditional';
import { freeSpot, newDashboard } from '../src/sheet/dashboard';
import { group, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { unitEntry } from '../src/sheet/units';
import { invalidCells } from '../src/sheet/validation';
import { Workbook } from '../src/sheet/workbook';
import { DashboardView } from '../src/ui/dashboard-view';

const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;
const filled = (rows: (string | number)[][]) => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('t', () => rows.forEach((row, r) => row.forEach((x, c) => { if (x !== '') s.setInput(r, c, String(x)); })));
  return { wb, s };
};
/** A cell's value from its formula. */
const calc = (f: string) => filled([[f]]).s.value(0, 0);
const hidden = (s: Workbook['sheet']) => [...s.hiddenRows.keys()].sort((a, b) => a - b);

describe('a long line of a chart', () => {
  const chart = (more: object): Chart => { const b = newChartBox('scatter'); return { ...b.chart, series: [{ ...b.chart.series[0], line: true, marker: 'none', ...more }] } as Chart; };
  const data = (xs: number[], ys: number[]) => [{ name: 'a', xs, ys, cats: [], color: '#000000' }] as unknown as SeriesData[];
  /** The length of the line drawn and the number of its points. */
  const drawn = (c: Chart, d: SeriesData[], dashed: boolean) => {
    let length = 0, points = 0, at = [0, 0], dash = false;
    const spies = [
      vi.spyOn(VectorContext.prototype, 'setLineDash').mockImplementation((x) => { dash = x.length > 0; }),
      vi.spyOn(VectorContext.prototype, 'moveTo').mockImplementation((x, y) => { at = [x, y]; }),
      vi.spyOn(VectorContext.prototype, 'lineTo').mockImplementation((x, y) => { if (dash === dashed) { length += Math.hypot(x - at[0], y - at[1]); points++; } at = [x, y]; }),
    ];
    try { chartItems(c, d); } finally { for (const s of spies) s.mockRestore(); }
    return { length, points };
  };
  it('dashed, as a staircase, is as long with very many points as with fewer', () => {
    const stairs = (n: number) => { const i = Array.from({ length: n }, (_, k) => k); return data(i.map((k) => Math.ceil(k / 2) / n), i.map((k) => Math.floor(k / 2) / n)); };
    const c = chart({ dash: 'dash' }), few = drawn(c, stairs(4999), true).length, many = drawn(c, stairs(60001), true).length;
    expect(few).toBeGreaterThan(100);
    expect(many / few).toBeCloseTo(1, 1);
  });
  it('smoothed, is never held whole with twelve steps for each point', () => {
    const n = 60000, i = Array.from({ length: n }, (_, k) => k), d = data(i, i.map((k) => Math.sin(k / 9000)));
    const from = Array.prototype.push;
    let most = 0;
    Array.prototype.push = function (this: unknown[], ...x: unknown[]) { const now = from.apply(this, x); if (now > most) most = now; return now; };
    let smooth;
    try { smooth = drawn(chart({ smooth: true }), d, false); } finally { Array.prototype.push = from; }
    expect(most).toBeLessThan(5 * n);
    expect(smooth.length / drawn(chart({}), d, false).length).toBeCloseTo(1, 2);
  });
});

describe('a gradient behind an Excel chart', () => {
  // no source needed: the mean over the length of colors that change evenly from one stop to the next (ECMA-376 Part 1, 20.1.8.36 gs)
  const ground = (...stops: [number, string][]) => {
    const xml = `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>A!$A$1:$A$2</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart><c:spPr><a:gradFill><a:gsLst>${stops.map(([p, c]) => `<a:gs pos="${p * 1000}"><a:srgbClr val="${c}"/></a:gs>`).join('')}</a:gsLst></a:gradFill></c:spPr></c:chartSpace>`;
    return readChartXml(new DOMParser().parseFromString(xml, 'application/xml'), { col: 0, row: 0, dx: 0, dy: 0 } as never, 300, 200, 1)!.chart.background;
  };
  it('counts each color for as much of it as it has', () => {
    expect(ground([0, '000000'], [1, '000000'], [2, 'FFFFFF'], [100, 'FFFFFF'])).toBe('#fbfbfb');
    expect(ground([0, '000000'], [100, 'FFFFFF'])).toBe('#808080');
    expect(ground([100, 'FFFFFF'], [0, '000000'])).toBe('#808080');
    expect(ground([75, '000000'], [75, 'FFFFFF'])).toBe('#404040');
  });
});

describe('a folded group beside a filter with a condition that is not read', () => {
  /** Rows 2 to 7 filtered to 3 and more, 1 in a folded group and 2 outside it, and a Top 10 filter on the second column. */
  const file = async (top: boolean) => {
    const { wb, s } = filled([['a', 'b'], [5, 1], [1, 1], [4, 1], [6, 1], [2, 1], [7, 1]]);
    wb.edit('Group', () => { group(s, 'row', 1, 3); });
    wb.edit('Filter', () => { s.setFilter({ range: { r1: 0, c1: 0, r2: 6, c2: 1 }, conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } } as never); s.applyFilter(); });
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    const zip = unzipSync(await writeXlsx(wb, deps)), path = 'xl/worksheets/sheet1.xml', xml = strFromU8(zip[path]);
    const more = xml.replace('</autoFilter>', '<filterColumn colId="1"><top10 val="4"/></filterColumn></autoFilter>');
    expect(more).not.toBe(xml);
    const plain = Object.fromEntries(Object.entries({ ...zip, [path]: strToU8(top ? more : xml) }).filter(([k]) => !k.startsWith('customXml')));
    return (await readXlsx(zipSync(plain))).book;
  };
  it('shows no row that fails the condition that is, when it opens', async () => {
    for (const top of [false, true]) {
      const book = await file(top), s = book.sheet;
      expect(hidden(s)).toEqual([1, 2, 3, 5]);
      book.edit('Show', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], false));
      expect(hidden(s), String(top)).toEqual([2, 5]);
    }
  });
});

describe('formulas that read their own cell through INDIRECT', () => {
  it('leave the sheet as large as it is', () => {
    const { s } = filled([['=IF(INDIRECT("A1")=1,SEQUENCE(1000),0)']]);
    expect([s.shownText(0, 0), s.lastRow, s.lastCol]).toEqual(['#CIRC!', 0, 0]);
  });
  it('are all circular, however many there are', () => {
    const { s } = filled(Array.from({ length: 150 }, (_, r) => [`=INDIRECT("A${r + 1}")`]));
    expect(new Set(Array.from({ length: 150 }, (_, r) => s.shownText(r, 0)))).toEqual(new Set(['#CIRC!']));
  });
  it('are circular where each reads the ones above it too', () => {
    const { s } = filled(Array.from({ length: 150 }, () => ['=SUM(INDIRECT("A1:A"&ROW()))']));
    expect(new Set(Array.from({ length: 150 }, (_, r) => s.shownText(r, 0)))).toEqual(new Set(['#CIRC!']));
  });
  it('leave alone a formula that only reads a ring', () => {
    // (B reads A, a ring of its own, and has no part in it: it shows the error it reads, and C, which counts, a number)
    const { s } = filled(Array.from({ length: 120 }, (_, r) => [`=INDIRECT("A${r + 1}")`, '', `=COUNTA(INDIRECT("A${r + 1}"))`]));
    expect(new Set(Array.from({ length: 120 }, (_, r) => s.shownText(r, 2)))).toEqual(new Set(['1']));
  });
  it('are found in little time where trying them makes arrays of a million cells', () => {
    for (const own of ['INDIRECT("A#")', 'INDEX(INDIRECT("A#"),1)']) {
      const t = performance.now(), { s } = filled(Array.from({ length: 120 }, (_, r) => [`=IF(${own.replace('#', String(r + 1))}=1,SEQUENCE(1000000),0)`]));
      if (!own.startsWith('INDEX')) expect(new Set(Array.from({ length: 120 }, (_, r) => s.shownText(r, 0)))).toEqual(new Set(['#CIRC!']));
      expect(s.lastRow).toBe(119);
      expect(performance.now() - t, own).toBeLessThan(20_000);
    }
  }, 60_000);
});

describe('a chart naming a thousand sheets', () => {
  it('has each sheet\'s column clear of the others', () => {
    const b = newChartBox('line'), refs = Array.from({ length: 900 }, (_, i) => `S${i}!$${i % 3 ? 'B' : 'A'}$1`);
    const back = boxFromCaches({ ...b.chart, series: refs.map((y) => ({ ...b.chart.series[0], name: undefined, x: undefined, y: `=${y}` })) } as Chart, refs.map((ref, i) => ({ ref, values: [String(i)] })));
    const values = boxData(back).map((x) => x.ys[0]);
    expect(values).toEqual(refs.map((_, i) => i));
  });
});

describe('distributions far out', () => {
  // (F density next to 0 for d1 = d2 = 4: Γ(4)/(Γ(2)Γ(2)) f = 6f, Abramowitz and Stegun 26.6.1; the chi-square tail for 2 degrees of
  // freedom is exp(−x/2), 26.4.4 with ν = 2, so x is −2 ln p: 2 · 2^−53 here)
  it('F.DIST gives a density next to 0', () => {
    for (const x of ['1E-100', '1E-160', '1E-200', '1E-300']) expect(calc(`=F.DIST(${x},4,4,FALSE)/${x}`), x).toBeCloseTo(6, 9);
    // (one falls away to nothing, and one of a single degree of freedom grows)
    expect(calc('=F.DIST(1E-200,8,4,FALSE)')).toBe(0);
    expect(calc('=F.DIST(1E-300,1,4,FALSE)/F.DIST(1E-100,1,4,FALSE)/1E+100')).toBeCloseTo(1, 9);
  });
  it('CHISQ.INV.RT keeps its digits for a chance next to 1', () => {
    expect((calc('=CHISQ.INV.RT(1-2^(-53),2)') as number) / 2 ** -52).toBeCloseTo(1, 9);
    expect(calc('=CHISQ.INV.RT(0.75,2)')).toBeCloseTo(-2 * Math.log(0.75), 12);
    expect(calc('=CHISQ.INV.RT(0.05,2)')).toBeCloseTo(-2 * Math.log(0.05), 12);
  });
});

describe('a chart from another program\'s file', () => {
  it('has the numbers of 128 series each with sheets of its own for x and y', () => {
    const b = newChartBox('scatter'), n = 128, list = Array.from({ length: n }, (_, i) => i);
    const chart = { ...b.chart, series: list.map((i) => ({ ...b.chart.series[0], name: undefined, x: `=X${i}!$A$1:$A$2`, y: `=Y${i}!$A$1:$A$2` })) } as Chart;
    const cut = { values: 0 };
    const back = boxFromCaches(chart, list.flatMap((i) => [{ ref: `X${i}!$A$1:$A$2`, values: ['1', '2'] }, { ref: `Y${i}!$A$1:$A$2`, values: [`${i}`, '4'] }]), cut);
    expect(cut.values).toBe(0);
    expect(back.chart.series[n - 1].y).not.toContain('#REF!');
  });
  it('is gone through once for the names of many series of one block', () => {
    const b = newChartBox('line'), row = ['x'], reads = { n: 0 };
    const cells = new Proxy(Array.from({ length: 2000 }, () => row), { get: (t, k, r) => { if (typeof k === 'string' && /^\d+$/.test(k)) reads.n++; return Reflect.get(t, k, r); } });
    boxSeriesNames({ ...b, cells, chart: { ...b.chart, series: Array.from({ length: 50 }, () => ({ ...b.chart.series[0], name: '=A1:A2000' })) } as Chart });
    expect(reads.n).toBeLessThan(10 * 2000);
  });
});

describe('Circle Invalid Data', () => {
  it('goes past the cells in use for no rule', () => {
    const { wb, s } = filled(Array.from({ length: 50 }, (_, r) => [r]));
    const rule = (r1: number, id: number) => ({ id, kind: 'whole', op: 'lessThan', value1: '10', ranges: [{ r1, c1: r1 > 50 ? 5 : 0, r2: r1 + 9, c2: r1 > 50 ? 9 : 0 }] });
    wb.edit('Rules', () => s.setValidations([rule(5, 1), ...Array.from({ length: 200 }, (_, i) => rule(1000 + 20 * i, 2 + i))] as never));
    const keys = vi.spyOn(s.values, 'keys');
    expect(invalidCells(s, wb.validationHost(s)).map((x) => x.row)).toEqual([10, 11, 12, 13, 14]);
    expect(keys.mock.calls.length).toBeLessThan(5);
  });
});

describe('a dashboard\'s tile', () => {
  it('added below one that reaches the last row is placed on it', () => {
    const d = { ...newDashboard(), tiles: [{ id: 1, kind: 'text', text: 'a', x: 0, y: 0, w: newDashboard().cols, h: 10_000 }, { id: 2, kind: 'text', text: 'b', x: 0, y: 10_000, w: 2, h: 4 }] } as never;
    expect(freeSpot(d, 2, 2).y).toBe(10_000);
  });
  it('moved down past 10,000 rows stops there, and the file keeps the dashboard', async () => {
    const wb = new Workbook(), s = wb.sheet, tile = { id: 1, kind: 'text', text: 'a', x: 0, y: 10_000, w: 2, h: 10_000 };
    wb.edit('dash', () => s.setDashboard({ ...newDashboard(), tiles: [tile] } as never));
    const got: { y?: number; h?: number }[] = [];
    const view = Object.create(DashboardView.prototype, { dashboard: { get: () => s.dashboard }, pickedTile: { get: () => tile }, update: { value: (_: number, p: object) => got.push(p) } }) as { onKey(e: unknown): void };
    for (const shiftKey of [false, true]) view.onKey({ key: 'ArrowDown', shiftKey, preventDefault() {}, stopPropagation() {}, target: document.createElement('div') });
    expect(got).toEqual([{ x: 0, y: 10_000 }, { w: 2, h: 10_000 }]);
    expect((await readXlsx(await writeXlsx(wb, deps))).book.sheet.dashboard?.tiles).toHaveLength(1);
  });
});

describe('Increase Indent on a whole row', () => {
  it('leaves a bold column bold where they cross, in a workbook whose Normal style is bold', () => {
    const { wb, s } = filled([['a']]), row = { r1: 1, c1: 0, r2: 1, c2: 16383 };
    wb.normalStyle = { bold: true };
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 0, r2: 1048575, c2: 0 }, { bold: true }));
    wb.edit('Indent', () => { s.patchEmpty(row, () => ({ indent: 1 })); s.patchLineStyles(row, () => ({ indent: 1 })); });
    expect([0, 3].map((c) => s.styleAt(1, c))).toEqual([{ bold: true, indent: 1 }, { bold: true, indent: 1 }]);
  });
});

describe('an old Excel file with a long formula shared by very many cells', () => {
  it('makes its text only while there is room for it', () => {
    // [MS-XLS] 2.4.127 FORMULA, 2.4.260 SHRFMLA, 2.5.198 the parts of a formula: =1+1+1… of 8,001 characters in 9,000 cells
    const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
    const rec = (id: number, d: number[]) => [...u16(id), ...u16(d.length), ...d];
    const BOF = (t: number) => rec(0x0809, [...u16(0x0600), ...u16(t), ...u32(0), ...u32(0), ...u32(0)]), EOF = rec(0x000a, []);
    const cell = (r: number) => rec(0x0006, [...u16(r), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0x14, 0x40, ...u16(0), ...u32(0), ...u16(5), 0x01, ...u16(0), ...u16(0)]);
    const n = 9000, rgce = [0x1e, 1, 0, ...Array.from({ length: 4000 }, () => [0x1e, 1, 0, 0x03]).flat()];
    const head = (at: number) => [...BOF(5), ...rec(0x0085, [...u32(at), 0, 0, 4, 0, 68, 97, 116, 97]), ...EOF];
    const sheet = [...BOF(0x10), ...cell(0), ...rec(0x04bc, [...u16(0), ...u16(n - 1), 0, 0, 0, 0, ...u16(rgce.length), ...rgce]), ...Array.from({ length: n - 1 }, (_, r) => cell(r + 1)).flat(), ...EOF];
    const bytes = writeCfb([['Workbook', Uint8Array.from([...head(head(0).length), ...sheet])]]);
    // (each of its 4,000 numbers is read once for each cell it is made for)
    const pop = Array.prototype.pop;
    let popped = 0;
    Array.prototype.pop = function (this: unknown[]) { popped++; return pop.call(this); };
    let got: ReturnType<typeof readXls>;
    try { got = readXls(bytes); } finally { Array.prototype.pop = pop; }
    const { book, warnings } = got;
    const made = Array.from({ length: n }, (_, r) => book.sheet.cell(r, 0)?.input?.startsWith('=')).filter(Boolean).length;
    expect(made).toBeGreaterThan(100);
    expect(made).toBeLessThan(n);
    expect(book.sheet.cell(n - 1, 0)?.input).toBe('5');
    expect(warnings.some((w) => w.includes('long formulas show their last calculated values'))).toBe(true);
    expect(popped).toBeLessThan((made + 50) * 4001 * 3);
  }, 60_000);
});

describe('a tiny amount typed into a cell of another unit', () => {
  // no source needed: 1 mM is 0.001 M, 1 µL is 0.001 mL
  it('shows its figures, not 0', () => {
    expect(unitEntry('0.000001 mM', '0.00" M"')).toEqual({ input: '1e-9', numFmt: '0.000000000" M";"−"0.000000000" M"' });
    expect(unitEntry('0.00123 mM', '0.00" M"').numFmt).toMatch(/^0\.0{7}" M"/);
    expect(unitEntry('5 uL', '0.00" mL"')).toEqual({ input: '0.005', numFmt: '0.000" mL";"−"0.000" mL"' });
  });
});

describe('Highlight Duplicate Values under a Formula heading', () => {
  it('finds the heading further down in a rule on a whole column', () => {
    for (const first of ['', 5]) {
      const { wb, s } = filled([[first], ['Formula'], ['CO'], ['Co']]);
      wb.edit('Rule', () => s.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 1048575, c2: 0 }], { kind: 'duplicates', look: { fill: '#ff0000' } } as never)]));
      expect([2, 3].map((r) => s.condLook(r, 0)?.fill), String(first)).toEqual([undefined, undefined]);
    }
  });
  it('reads the heading above a blank or a number that comes first', () => {
    for (const first of ['', 5]) {
      const { wb, s } = filled([['Formula'], [first], ['CO'], ['Co']]);
      const cf = newCondFormat([{ r1: 1, c1: 0, r2: 3, c2: 0 }], { kind: 'duplicates', look: { fill: '#ff0000' } } as never);
      wb.edit('Rule', () => s.setCondFormats([cf]));
      expect([2, 3].map((r) => s.condLook(r, 0)?.fill), String(first)).toEqual([undefined, undefined]);
    }
  });
});

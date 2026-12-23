// @vitest-environment jsdom
//
// The Analysis ToolPak's histogram and t-test, histogram charts, Highlight Cells with TRUE and FALSE,
// cell styles, table styles, theme colors and fonts, flipped shapes, drop-down lists of rounded cells
// and the templates that start on this week's Monday.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { histogram as histogramTool, tTest, type ToolOutput } from '../src/sheet/analysis-tools';
import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { SheetValidation } from '../src/ui/sheet-validation-ui';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { chartData } from '../src/sheet/chart';
import { histogram as histogramBins } from '../src/sheet/chart-stats';
import { newCondFormat, passesOp } from '../src/sheet/conditional';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { TABLE_STYLES, tableCellLook, type TableDef } from '../src/sheet/table-styles';
import { DEFAULT_THEME, WORKBOOK_THEMES, mixTheme } from '../src/sheet/themes';
import { objectSvg, type SheetObject } from '../src/sheet/sheet-objects';
import { newValidation, passes, invalidCells } from '../src/sheet/validation';
import { ERR } from '../src/sheet/values';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';

const NO_PICTURES = {} as XlsxPictures;
const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const viewOf = (wb: Workbook, range = R(0, 0)) => ({
  wb, sheet: wb.sheet, sel: { range, active: { r: range.r1, c: range.c1 } }, areas: () => [range],
  commitEdit() {}, goSheet() {}, select() {}, refresh() {}, focus() {}, widenForDate() {}, place: () => undefined, screenRect: () => null,
});
const edit = (wb: Workbook) => (label: string, fn: (s: Sheet) => void) => wb.edit(label, () => fn(wb.sheet));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Histogram tool\'s chart', () => {
  // bins 10, 20 and 30: one number up to 10, three up to 20, two up to 30, none more
  const DATA = [5, 12, 15, 18, 25, 28];
  const place = (o: { pareto?: boolean; cumulative?: boolean }, at = { row: 2, col: 1 }) => {
    const wb = new Workbook(['Runs']);
    const ui = new SheetAnalysis({ view: viewOf(wb) as never, edit: edit(wb), flash: vi.fn() });
    const r = histogramTool(DATA, { bins: [10, 20, 30], ...o }) as ToolOutput;
    (ui as unknown as { place(r: ToolOutput, t: unknown, label: string, chart: 'histogram'): void }).place(r, { sheet: wb.sheet, at }, 'Histogram', 'histogram');
    return wb;
  };

  it('shows the bins largest first with Pareto', () => {
    const wb = place({ pareto: true });
    const [d] = chartData(wb, wb.sheet, wb.sheet.charts[0]);
    expect(d.ys).toEqual([3, 2, 1, 0]);
    expect(d.cats).toEqual(['20', '30', '10', 'More']);
    // one step to undo, the chart with the table
    wb.undo();
    expect(wb.sheet.charts).toHaveLength(0);
    expect(wb.sheet.cells.size).toBe(0);
  });

  it('and the running percentages of the sorted table with Cumulative Percentage too', () => {
    const wb = place({ pareto: true, cumulative: true });
    const [n, pct] = chartData(wb, wb.sheet, wb.sheet.charts[0]);
    expect(n.ys).toEqual([3, 2, 1, 0]);
    // 3, 5, 6 and 6 of 6
    expect(pct.ys.map((y) => Number(y!.toFixed(4)))).toEqual([0.5, 0.8333, 1, 1]);
    expect(pct.cats).toEqual(n.cats);
  });

  it('stays in the bins\' order without Pareto', () => {
    const wb = place({});
    expect(chartData(wb, wb.sheet, wb.sheet.charts[0])[0].ys).toEqual([1, 3, 2, 0]);
  });
});

describe('t-Test: Two-Sample Assuming Unequal Variances', () => {
  const df = (a: number[], b: number[]) => {
    const out = tTest('unequal', { label: 'A', values: a }, { label: 'B', values: b }, 0, 0.05) as ToolOutput;
    return out.cells.find((r) => r[0] === 'df')![1];
  };
  it('gives #DIV/0! for df when neither sample varies, not NaN', () => {
    // (both variances 0: df is 0 divided by 0)
    expect(df([5, 5, 5], [7, 7, 7])).toEqual(ERR.div0());
  });
  it('still gives the whole number of degrees of freedom otherwise', () => {
    // variances 1 and 0: (1/3)² ÷ ((1/3)² ÷ 2) = 2
    expect(df([4, 5, 6], [7, 7, 7])).toBe(2);
  });
});

describe('a histogram chart\'s number of bins', () => {
  const XS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const bars = (b: Parameters<typeof histogramBins>[1]) => histogramBins(XS, b);
  it('counts the overflow and underflow bins, as Excel does', () => {
    // five bins: up to 20, three from 20 to 80 (20 wide each), above 80
    const h = bars({ count: 5, underflow: 20, overflow: 80 });
    expect(h.counts).toEqual([3, 2, 2, 2, 2]);
    // four with only an overflow bin: three from 0 to 60, 20 wide each, then above 60
    expect(bars({ count: 4, overflow: 60 }).counts).toEqual([3, 2, 2, 4]);
  });
  it('is the count itself without them, or where they lie outside the data', () => {
    expect(bars({ count: 5 }).counts).toHaveLength(5);
    expect(bars({ count: 5, underflow: -10, overflow: 500 }).counts).toHaveLength(5);
  });
  it('leaves at least one bin between them', () => {
    expect(bars({ count: 1, underflow: 20, overflow: 80 }).counts).toHaveLength(3);
    expect(bars({ count: 2, underflow: 20, overflow: 80 }).counts).toHaveLength(3);
  });
});

describe('Highlight Cells ▸ Equal To with TRUE and FALSE', () => {
  it('marks the cells holding that value, typed in any case', () => {
    expect(passesOp(true, 'eq', 'TRUE')).toBe(true);
    expect(passesOp(true, 'eq', ' true ')).toBe(true);
    expect(passesOp(false, 'eq', 'TRUE')).toBe(false);
    expect(passesOp(true, 'ne', 'TRUE')).toBe(false);
    expect(passesOp(false, 'ne', 'TRUE')).toBe(true);
    // numbers and other text are neither
    expect(passesOp(1, 'eq', 'TRUE')).toBe(false);
    expect(passesOp('Pd', 'eq', 'TRUE')).toBe(false);
    expect(passesOp(null, 'eq', 'TRUE')).toBe(false);
  });

  it('on the sheet, and in an Excel file as the value TRUE, not the word, and back', async () => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('fill', () => ['TRUE', 'FALSE', '=1=1', 'Pd', '1'].forEach((v, i) => s.setInput(i, 0, v)));
    wb.edit('rule', () => s.setCondFormats([newCondFormat([R(0, 0, 4, 0)], { kind: 'cells', op: 'eq', value: 'TRUE', look: { fill: '#ffc7ce' } })]));
    const marked = (x: Sheet) => [0, 1, 2, 3, 4].filter((r) => x.condLook(r, 0)?.fill === '#ffc7ce');
    expect(marked(s)).toEqual([0, 2]);
    const bytes = await writeXlsx(wb, NO_PICTURES);
    expect(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])).toContain('<formula>TRUE</formula>');
    const back = (await readXlsx(bytes)).book.sheet;
    expect(back.condFormats[0].rule).toMatchObject({ kind: 'cells', op: 'eq', value: 'TRUE' });
    expect(marked(back)).toEqual([0, 2]);
  });
});

describe('Home ▸ Cell Styles', () => {
  it.each(['Normal', 'Good', 'Heading 1'])('%s takes off strikethrough and superscript', (name) => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setCell(0, 0, { input: '5', style: { strike: true, pos: 'super', numFmt: '0.00' } });
      s.setCell(0, 1, { input: '6', style: { excel: { strike: true, vertAlign: 'subscript', shrinkToFit: true } } });
    });
    const before = JSON.stringify([s.cell(0, 0), s.cell(0, 1)]);
    const look = new SheetLook({ view: viewOf(wb, R(0, 0, 0, 1)) as never, edit: edit(wb), flash: vi.fn() });
    look.applyCellStyle(name);
    const a = s.cell(0, 0)!.style ?? {}, b = s.cell(0, 1)!.style ?? {};
    expect([a.strike, a.pos]).toEqual([undefined, undefined]);
    // (as kept from an Excel file too, and nothing else kept with them is lost)
    expect(b.excel).toEqual({ shrinkToFit: true });
    wb.undo();
    expect(JSON.stringify([s.cell(0, 0), s.cell(0, 1)])).toBe(before);
  });

  it('a number style changes the number format only', () => {
    const wb = new Workbook(['Runs']);
    wb.edit('fill', () => wb.sheet.setCell(0, 0, { input: '5', style: { strike: true, pos: 'sub' } }));
    new SheetLook({ view: viewOf(wb) as never, edit: edit(wb), flash: vi.fn() }).applyCellStyle('Percent');
    expect(wb.sheet.cell(0, 0)!.style).toMatchObject({ strike: true, pos: 'sub' });
  });
});

describe('table styles Dark 8 to Dark 11', () => {
  const table = (style: string, more: Partial<TableDef> = {}): TableDef => ({ id: 1, name: 'Table1', range: R(0, 0, 4, 2), style, header: true, bandRows: true, ...more });
  it('are all in the gallery', () => {
    const dark = TABLE_STYLES.filter((s) => s.group === 'Dark').map((s) => s.name);
    expect(dark).toEqual(Array.from({ length: 11 }, (_, i) => `TableStyleDark${i + 1}`));
  });
  it('Dark 8 is gray bands under a black header', () => {
    expect(tableCellLook(table('TableStyleDark8'), 0, 0)).toMatchObject({ fill: '#000000', color: '#ffffff' });
    // white made 35% and 15% darker: 255 × 0.65 = 166 (a6) and 255 × 0.85 = 217 (d9)
    expect(tableCellLook(table('TableStyleDark8'), 1, 0)?.fill).toBe('#a6a6a6');
    expect(tableCellLook(table('TableStyleDark8'), 2, 0)?.fill).toBe('#d9d9d9');
  });
  it('Dark 9, 10 and 11 have the header of accent 2, 4 and 6 over bands of accent 1, 3 and 5', () => {
    // (Office's accents: ED7D31, FFC000 and 70AD47)
    expect(['9', '10', '11'].map((n) => tableCellLook(table(`TableStyleDark${n}`), 0, 0)?.fill)).toEqual(['#ed7d31', '#ffc000', '#70ad47']);
    // accent 1, 80% lighter (as in Medium 2's bands) and 60% lighter: 68 + 0.6 × (255 − 68) = 180 (b4)
    expect(tableCellLook(table('TableStyleDark9'), 2, 0)?.fill).toBe('#dae3f3');
    expect(tableCellLook(table('TableStyleDark9'), 1, 0)?.fill).toMatch(/^#b4/);
    // without banded rows, one fill
    const plain = table('TableStyleDark9', { bandRows: false });
    expect(tableCellLook(plain, 1, 0)?.fill).toBe(tableCellLook(plain, 2, 0)?.fill);
  });
});

describe('Page Layout ▸ Colors and Fonts', () => {
  const [one, two] = WORKBOOK_THEMES.filter((t) => t.major !== DEFAULT_THEME.major && t.colors[4] !== DEFAULT_THEME.colors[4]);
  const lookOf = (wb: Workbook) => new SheetLook({ view: viewOf(wb) as never, edit: edit(wb), flash: vi.fn() });
  const click = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.theme-item')].find((b) => b.textContent === name)!.click();

  it('name a changed theme (custom) once, however often it is changed', () => {
    const a = mixTheme(DEFAULT_THEME, one, null);
    expect(a.name).toBe('Office (custom)');
    expect(mixTheme(mixTheme(a, null, two), two, null).name).toBe('Office (custom)');
    // (a name made longer before is put right)
    expect(mixTheme({ ...a, name: 'Office (custom) (custom)' }, two, null).name).toBe('Office (custom)');
  });

  it('mark the colors in use, and picking them again changes nothing', () => {
    const wb = new Workbook(['Runs']);
    const look = lookOf(wb);
    const marked = () => {
      document.body.replaceChildren();
      look.coloursMenu(0, 0);
      return [...document.querySelectorAll('.theme-item[aria-pressed="true"]')].map((b) => b.textContent);
    };
    expect(marked()).toEqual([DEFAULT_THEME.name]);
    click(one.name);
    expect(marked()).toEqual([one.name]);
    const was = wb.theme;
    click(one.name);
    expect(wb.theme).toBe(was);
    wb.undo();
    expect(wb.theme).toBeNull();
  });
});

describe('flipped shapes', () => {
  const shape = (more: Partial<SheetObject>): SheetObject => ({ id: 1, kind: 'shape', shape: 'rightArrow', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 120, h: 80, ...more } as SheetObject);

  it('are mirrored in pictures and print, about the center of their box', () => {
    expect(objectSvg(shape({ flipH: true }))).toContain('transform="translate(120 0) scale(-1 1)"');
    expect(objectSvg(shape({ shape: 'triangle', flipV: true }))).toContain('transform="translate(0 80) scale(1 -1)"');
    expect(objectSvg(shape({ flipH: true, flipV: true, rot: 30 }))).toMatch(/rotate\(30 60 40\).*translate\(120 80\) scale\(-1 -1\)/);
    expect(objectSvg(shape({}))).not.toContain('scale(');
    // a line's ends are flipped already
    expect(objectSvg(shape({ shape: 'line', flipV: true }))).not.toContain('scale(');
  });

  it('are mirrored on the sheet, their text still reading forward', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('Path2D', class {});
    const quiet = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => quiet as never);
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    /** Whether each fill and text is drawn mirrored. */
    const run = (o: SheetObject): Record<string, boolean> => {
      let flip = false;
      const stack: boolean[] = [], out: Record<string, boolean> = {};
      const ctx = new Proxy({}, {
        get: (_t, k) => (...a: number[]) => {
          if (k === 'save') stack.push(flip);
          else if (k === 'restore') flip = stack.pop() ?? false;
          else if (k === 'scale' && a[0] * a[1] < 0) flip = !flip;
          else if (k === 'fill' || k === 'fillText') out[k] = flip;
          else if (k === 'measureText') return { width: 10 };
          return undefined;
        },
        set: () => true,
      }) as unknown as CanvasRenderingContext2D;
      view.paintObject(ctx, o, 1);
      return out;
    };
    expect(run(shape({ flipH: true, text: 'Feed', fill: '#4472c4' }))).toEqual({ fill: true, fillText: false });
    expect(run(shape({ text: 'Feed', fill: '#4472c4' }))).toEqual({ fill: false, fillText: false });
  });
});

describe('a drop-down list whose cells show rounded numbers', () => {
  /** Molar masses shown to one decimal place as a list's source, and the list on C1:C3. */
  const book = (source: string) => {
    const wb = new Workbook(['Runs']);
    const s = wb.sheet;
    wb.edit('fill', () => {
      // benzoic acid 122.12 g/mol, phenol 94.11 g/mol (PubChem CID 243 and 996)
      ['122.12', '94.11'].forEach((v, i) => s.setCell(i, 0, { input: v, style: { numFmt: '0.0' } }));
      s.setValidations([newValidation([R(0, 2, 2, 2)], { kind: 'list', value1: source })]);
    });
    return wb;
  };

  it.each(['=$A$1:$A$2', '=OFFSET($A$1,0,0,2,1)'])('takes the value picked from it (%s)', (source) => {
    const wb = book(source);
    const s = wb.sheet;
    new SheetValidation({ view: viewOf(wb) as never, edit: edit(wb), flash: vi.fn() } as never).dropDown(0, 2, { x: 0, y: 0 });
    const item = [...document.querySelectorAll<HTMLButtonElement>('.sh-drop button')].find((b) => b.textContent === '122.1')!;
    item.click();
    expect(invalidCells(s, wb.validationHost(s))).toEqual([]);
    const ok = (v: number) => passes(s.validations[0], v, String(v), s, wb.validationHost(s), 0, 2);
    // the value itself, and as the list shows it, but no other that would round to it
    expect([ok(122.12), ok(122.1), ok(122.14)]).toEqual([true, true, false]);
  });
});

describe('templates that start on this week\'s Monday', () => {
  it.each([['rota', 1, 0], ['booking', 1, 1]] as const)('%s keeps the week it was made in', (id, r, c) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Wednesday 3 January 2024: its Monday is 1 January 2024, day 45292
    vi.setSystemTime(new Date(2024, 0, 3, 12));
    const wb = SHEET_TEMPLATES.find((t) => t.id === id)!.make();
    const s = wb.sheets[0];
    expect(s.value(r, c)).toBe(45292);
    vi.setSystemTime(new Date(2024, 0, 10, 12));
    wb.recalc();
    expect(s.value(r, c)).toBe(45292);
    // (a Sunday belongs to the week before it, a Monday to its own)
    for (const [day, monday] of [[7, 45292], [8, 45299]]) {
      vi.setSystemTime(new Date(2024, 0, day, 12));
      expect(SHEET_TEMPLATES.find((t) => t.id === id)!.make().sheets[0].value(r, c)).toBe(monday);
    }
  });
});

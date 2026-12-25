// @vitest-environment jsdom
//
// Spreadsheet windows, commands and files, from an outside review: Data Table, Data Analysis output, conditional
// formatting rules, Get Data from a workbook's table, Isotope Pattern, workbooks counting their dates from 1904
// and names with relative references in old .xls files.
//
// Expected values are arithmetic done by hand (a data table of =D1*2 for 1 and 2 gives 2 and 4) and the file formats':
// 1 January 2020 is day 43831 counting from 1900 and 42369 counting from 1904 (1462 less, ECMA-376 Part 1, 18.17.4.1);
// a relative reference has its fRwRel and fColRel bits set ([MS-XLS] 2.5.198.111, RgceLocRel).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** What each question is answered with (null: Cancel), and what was asked. */
const asked = vi.hoisted(() => ({ answers: [] as (Record<string, string> | null)[], seen: [] as { title: string; note?: string }[], refused: [] as string[] }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (title: string, fields: { name: string; value: string }[], o?: { note?: string; check?: (values: Record<string, string>) => string | null }) => {
    asked.seen.push({ title, note: o?.note });
    const a = asked.answers.shift(), got = a ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...a } : null;
    // (an entry the window refuses keeps it open: said there, and then canceled here)
    const wrong = got && o?.check?.(got);
    if (wrong) asked.refused.push(wrong);
    return wrong ? null : got;
  },
}));

import { Workbook, makeStructure } from '../src/sheet/workbook';
import { MAX_ROWS, keyOf, type Range } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { bookTable } from '../src/ui/sheet-query-ui';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { condFormatsXml } from '../src/io/xlsx-format';
import { newCondFormat } from '../src/sheet/conditional';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import type { Contents } from '../src/model';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const submit = async (d: HTMLElement) => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await wait(); };
const fill = (wb: Workbook, rows: string[][], r0 = 0, c0 = 0) => wb.edit('fill', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) wb.sheet.setInput(r0 + r, c0 + c, t); })));
const errorIn = (d: HTMLElement) => d.querySelector('.tool-error')?.textContent ?? '';
const drawing = (tag: string): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text: tag }] }] }) as unknown as Contents;

beforeEach(() => { stubBrowser(); asked.answers = []; asked.seen = []; asked.refused = []; });
afterEach(() => { ToolWindow.open?.close(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Data Table', () => {
  const windowOn = (range: Range, input = '$D$1') => {
    const g = rig();
    fill(g.wb, [['', '=D1*2', '', '5'], ['1', ''], ['2', '']]);
    g.mode.view.select(range);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const analysis = (g.priv as any).analysis;
    const open = () => { analysis.dataTableWindow(); return ToolWindow.open!; };
    const enter = (w: ToolWindow) => { w.d.querySelectorAll<HTMLInputElement>('input.ref-box')[1].value = input; return submit(w.d); };
    return { ...g, open, enter };
  };

  it('takes whole columns as far as their cells go', async () => {
    const g = windowOn(R(0, 0, MAX_ROWS - 1, 1));
    await g.enter(g.open());
    expect(g.wb.sheet.dataTables.map((t) => t.ref)).toEqual([R(1, 1, 2, 1)]);
    expect([g.wb.sheet.value(1, 1), g.wb.sheet.value(2, 1)]).toEqual([2, 4]);
  });

  it('takes whole columns no further when another column goes on', async () => {
    const g = windowOn(R(0, 0, MAX_ROWS - 1, 1));
    fill(g.wb, [['far']], 4999, 7);
    await g.enter(g.open());
    expect(g.wb.sheet.dataTables.map((t) => t.ref)).toEqual([R(1, 1, 2, 1)]);
  });

  it('is refused over the cells of an array spilled from outside its results', async () => {
    const g = windowOn(R(0, 0, 2, 1));
    fill(g.wb, [['=SEQUENCE(3)']], 0, 1);
    g.wb.settle();
    const w = g.open();
    await g.enter(w);
    expect(errorIn(w.d)).toContain('spilled array');
    expect(g.wb.sheet.value(2, 1)).toBe(3);
  });

  it('is refused for more cells than a data table holds', () => {
    const g = windowOn(R(0, 0, MAX_ROWS - 2, 1));
    ToolWindow.open?.close();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (g.priv as any).analysis.dataTableWindow();
    expect(ToolWindow.open).toBeFalsy();
    expect(g.flashes.join(' ')).toContain('up to 100,000 result cells');
  });

  it('asks before its results replace what cells hold', async () => {
    const g = windowOn(R(0, 0, 2, 1));
    fill(g.wb, [['7']], 1, 1);
    const w = g.open();
    asked.answers = [null, {}];
    await g.enter(w);
    expect(g.wb.sheet.dataTables).toHaveLength(0);
    expect(g.wb.sheet.value(1, 1)).toBe(7);
    await g.enter(w);
    expect(asked.seen.map((x) => x.title)).toEqual(['Overwrite?', 'Overwrite?']);
    expect(g.wb.sheet.value(1, 1)).toBe(2);
    g.wb.undo();
    expect(g.wb.sheet.value(1, 1)).toBe(7);
  });

  it('is refused over merged cells', async () => {
    const g = windowOn(R(0, 0, 2, 1));
    g.wb.edit('Merge', () => g.wb.sheet.setMerges([R(1, 1, 2, 1)]));
    const w = g.open();
    await g.enter(w);
    expect(errorIn(w.d)).toContain('merged cells');
    expect(g.wb.sheet.dataTables).toHaveLength(0);
  });
});

describe('Data Analysis output', () => {
  it('leaves nothing old in the cells its report leaves blank', async () => {
    const g = rig();
    const s = g.wb.sheet;
    g.wb.edit('fill', () => {
      s.setCell(0, 1, { structure: makeStructure(drawing('old')) });
      s.setCell(1, 1, { link: 'https://example.com/' });
      s.setCell(2, 1, { input: 'old', style: { bold: true } });
    });
    asked.answers = [{}];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const no = await (g.priv as any).analysis.write({ cells: [['Mean', null], [2], ['Mode', null]], styles: [] }, { sheet: s, at: { row: 0, col: 0 } }, 'Report');
    expect(no).toBeNull();
    expect(s.cell(0, 1)?.structure).toBeUndefined();
    // (a row of the report shorter than its widest is blank past its end)
    expect(s.cell(1, 1)?.link).toBeUndefined();
    expect(s.cell(2, 1)?.input).toBeUndefined();
    expect(s.cell(2, 1)?.style?.bold).toBe(true);
    expect(s.value(1, 0)).toBe(2);
    g.wb.undo();
    expect(s.cell(0, 1)?.structure).toBeDefined();
  });
});

describe('Conditional formatting: Use a Formula', () => {
  it('says that a formula can\'t be read, and makes no rule', async () => {
    const wb = new Workbook();
    const flashes: string[] = [];
    const view = { wb, sheet: wb.sheet, place: () => undefined, sel: { active: { r: 0, c: 0 }, range: R(0, 0, 3, 0) }, areas: () => [R(0, 0, 3, 0)], draw() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash: (m) => { flashes.push(m); } });
    const start = { kind: 'formula' as const, formula: '=A1>0', look: { bold: true } };
    asked.answers = [{ formula: '=A1>(' }, { formula: '=A1>1' }];
    await fmt.ruleDialog(start);
    expect(wb.sheet.condFormats).toHaveLength(0);
    expect(asked.refused.join(' ')).toContain('can\'t be read');
    await fmt.ruleDialog(start);
    expect(wb.sheet.condFormats.map((x) => x.rule)).toEqual([expect.objectContaining({ kind: 'formula', formula: '=A1>1' })]);
  });
});

describe('Get Data from a workbook\'s table', () => {
  const book = (range: Range, more: { header?: boolean; totals?: boolean }) => {
    const wb = new Workbook();
    fill(wb, [['a', '1'], ['b', '2'], ['Total', '3']]);
    wb.edit('table', () => wb.sheet.setTables([{ ...newTable(range, []), name: 'Yields', header: true, ...more }]));
    return wb;
  };
  it('keeps every row of a table with no header row, under Column1, Column2', () => {
    const wb = book(R(0, 0, 1, 1), { header: false });
    expect(bookTable(wb, 'table:Yields').table).toMatchObject({ cols: ['Column1', 'Column2'], rows: [['a', 1], ['b', 2]] });
    expect(bookTable(wb, 'table:Yields', 1, 1).table).toMatchObject({ cols: ['Column1'], rows: [['a']] });
  });
  it('gives no rows for a table that is only its totals row', () => {
    expect(bookTable(book(R(2, 0, 2, 1), { header: false, totals: true }), 'table:Yields').table).toMatchObject({ cols: ['Column1', 'Column2'], rows: [] });
  });
});

describe('Isotope Pattern', () => {
  const insert = async (g: ReturnType<typeof rig>) => {
    asked.answers = [{ source: 'CH4', ion: '[M+H]+', min: '0.5', found: 'false', chart: 'none' }];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const done = (g.priv as any).isotopePattern();
    for (let k = 0; k < 20; k++) { await wait(0); settleFrames(); }
    await done;
  };
  it('goes clear of an array\'s spilled cells', async () => {
    const g = rig();
    const s = g.wb.sheet;
    // (the array spills down column C, beside the table's place, from a row above the active cell's)
    fill(g.wb, [['', '', '=SEQUENCE(6)']]);
    fill(g.wb, [['CH4']], 2, 0);
    g.wb.settle();
    g.mode.view.selectCell(2, 0);
    await insert(g);
    expect(s.spills.size).toBe(1);
    expect(s.value(5, 2)).toBe(6);
    expect([...s.cells].some(([, c]) => c.input === 'Compound')).toBe(true);
  });
  it('goes clear of merged cells and tables', async () => {
    const g = rig();
    const s = g.wb.sheet;
    fill(g.wb, [['CH4']], 0, 0);
    g.wb.edit('Merge', () => s.setMerges([R(2, 2, 2, 5)]));
    g.mode.view.selectCell(0, 0);
    await insert(g);
    expect(s.cell(0, 6)?.input).toBe('Compound');
  });
});

describe('A number too large to hold in a file', () => {
  it('is kept as text in an .xlsx file, not dropped', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setInput(0, 0, '12345'));
    const f = unzipSync(await writeXlsx(wb, { async picture() { return null; } }));
    const at = 'xl/worksheets/sheet1.xml';
    f[at] = strToU8(strFromU8(f[at]).replace('<v>12345</v>', '<v>1E500</v>'));
    expect((await readXlsx(zipSync(f))).book.sheet.value(0, 0)).toBe('1E500');
  });
});

describe('Text and blank rules on several ranges', () => {
  it('are written to Excel for the top-left cell of all their ranges', () => {
    // (the corner of C1:C9 and A3:A9 together is A1)
    const ranges = [R(0, 2, 8, 2), R(2, 0, 8, 0)];
    const xml = condFormatsXml([newCondFormat(ranges, { kind: 'blank', look: {} }), newCondFormat(ranges, { kind: 'text', op: 'begins', text: 'x', look: {} })], () => 0);
    expect(xml).toContain('<formula>LEN(TRIM(A1))=0</formula>');
    expect(xml).toMatch(/<cfRule type="beginsWith"[^>]*><formula>LEFT\(A1,/);
    expect(xml).not.toContain('C1,');
  });
});

describe('A workbook counting its dates from 1904', () => {
  const plain: XlsxPictures = { async picture() { return null; } };
  it('notes what a chemistry formula reads as the file has it, so a sort in another program moves it with its row', async () => {
    const make = (date1904: boolean) => {
      const wb = new Workbook(['Data']);
      wb.date1904 = date1904;
      wb.build(() => {
        const s = wb.sheet;
        [['43831', '=YEAR(A1)+LEN(FORMULA("CCO"))'], ['43832', '=YEAR(A2)+LEN(FORMULA("CCO"))']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t)));
        s.patchStyle(R(0, 0, 1, 0), { numFmt: 'm/d/yyyy' });
      });
      wb.recalc();
      return wb;
    };
    // (the cells of the 1904 file hold 42369 and 42370: what is noted for them is what a 1900 workbook holding those numbers notes)
    const notes = async (wb: Workbook) => {
      const f = unzipSync(await writeXlsx(wb, plain));
      const k = Object.keys(f).find((x) => /^customXml\/item\d+\.xml$/.test(x) && strFromU8(f[x]).includes('reads'))!;
      return [...strFromU8(f[k]).matchAll(/(?:"|&quot;)(reads|row)(?:"|&quot;):(\d+)/g)].map((m) => `${m[1]} ${m[2]}`);
    };
    const as1900 = make(false);
    as1900.edit('days', () => { as1900.sheet.setInput(0, 0, '42369'); as1900.sheet.setInput(1, 0, '42370'); });
    const got = await notes(make(true));
    expect(got.length).toBeGreaterThan(1);
    expect(got).toEqual(await notes(as1900));
  });
  it('opens with its formulas and dates as they were', async () => {
    const wb = new Workbook(['Data']);
    wb.date1904 = true;
    wb.build(() => { wb.sheet.setInput(0, 0, '43831'); wb.sheet.patchStyle(R(0, 0), { numFmt: 'm/d/yyyy' }); wb.sheet.setInput(0, 1, '=YEAR(A1)'); });
    const f = unzipSync(await writeXlsx(wb, plain));
    expect(strFromU8(f['xl/worksheets/sheet1.xml'])).toContain('<v>42369</v>');
    const { book } = await readXlsx(zipSync({ ...f, x: strToU8('') }));
    expect([book.sheet.value(0, 0), book.sheet.value(0, 1)]).toEqual([43831, 2020]);
  });
});

describe('.xls names with relative references', () => {
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
  const f64 = (v: number) => [...new Uint8Array(new Float64Array([v]).buffer)];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const NAME = (name: string, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
  const FORMULA = (r: number, c: number, v: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(v), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
  const PtgName = (n: number) => [0x23, ...u16(n), 0, 0];
  // PtgRefN (0x2c): one row up and one column left; PtgRef (0x24): $B$2; PtgAreaN (0x2d): rows relative, $A
  const REF_N = [0x2c, ...u16(0xffff), ...u16(0xc0ff)], FIXED = [0x24, ...u16(1), ...u16(1)], AREA_N = [0x2d, ...u16(0xfffe), ...u16(0xffff), ...u16(0x8000), ...u16(0x8000)], FAR = [0x2c, ...u16(0x9000), ...u16(0x8000)];
  it('are read as cell A1 reads them; one too far away to tell is left out, and a formula using it keeps its last value', () => {
    const sheet = [...BOF(0x0010), ...FORMULA(4, 4, 12, PtgName(1)), ...FORMULA(5, 4, 8, PtgName(2)), ...FORMULA(6, 4, 9, PtgName(4)), ...EOF];
    const globals = (at: number) => [...BOF(0x0005), ...NAME('Above', REF_N), ...NAME('Rate', FIXED), ...NAME('Rows', AREA_N), ...NAME('Twice', [...PtgName(5), 0x1e, 2, 0, 0x05]), ...NAME('Far', FAR), ...rec(0x0085, [...u32(at), 0, 0, 4, 0, ...latin('Data')]), ...EOF];
    const { book, warnings } = readXls(writeCfb([['Workbook', new Uint8Array([...globals(globals(0).length), ...sheet])]]));
    // (one row up and one column left of A1 are the sheet's last ones)
    expect(book.names).toEqual([{ name: 'Above', formula: '=XFD1048576' }, { name: 'Rate', formula: '=$B$2' }, { name: 'Rows', formula: '=$A1048575:$A1048576' }]);
    expect([4, 5, 6].map((r) => book.sheet.cells.get(keyOf(r, 4))?.input)).toEqual(['=Above', '=Rate', '9']);
    expect(warnings.join(' ')).toContain('2 defined names with relative references to cells far away were left out.');
  });
});

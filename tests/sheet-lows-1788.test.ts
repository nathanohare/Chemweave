// @vitest-environment jsdom
//
// Low-severity bugs of the Spreadsheet, its files and the density readers (batch 1788). The densities are texts made
// to test how a number, its unit and its temperature are told apart, not values of a compound.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { newDashboard } from '../src/sheet/dashboard';
import { runSteps, type Query } from '../src/sheet/query';
import { SheetQueries } from '../src/ui/sheet-query-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';
import { watchFieldTyping } from '../src/editor/field-keys';
import { actionName } from '../src/editor/keymap';
import { MAX_ROWS } from '../src/sheet/refs';
import { Package, REL } from '../src/io/ooxml';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { rig, stubBrowser } from './review-batch12-harness';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const buttonOf = (d: HTMLElement, text: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

beforeEach(() => stubBrowser());
afterEach(() => {
  ToolWindow.open?.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Spreadsheet ▸ the Query Editor after Undo', () => {
  const CSV = new TextEncoder().encode('Entry,Yield\n1,10\n2,20\n');
  const open = (table: string | null) => {
    const { mode, wb, priv } = rig();
    const q: Query = { id: 9001, name: 'Yields', source: { kind: 'text', file: 'a.csv', delimiter: ',' }, steps: [{ op: 'promoteHeaders' }], table };
    wb.edit('Get Data', () => wb.setQueries([q]));
    (priv.queries as SheetQueries).editor(q, { bytes: CSV }, false);
    return { mode, wb, d: ToolWindow.open!.d };
  };
  const load = async (d: HTMLElement) => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await wait(10); };
  it('Close & Load puts the query in the workbook again', async () => {
    const { mode, wb, d } = open('Yields');
    mode.undo();
    expect(wb.queries.length).toBe(0);
    await load(d);
    expect(wb.queries.map((x) => x.name)).toEqual(['Yields']);
    // (its rows and the query are one: the table loaded is the query's)
    expect(wb.sheets.flatMap((s) => s.tables.map((t) => t.name))).toEqual([wb.queries[0].table]);
    expect(wb.undoLabel).toBe('Get Data');
    mode.undo();
    expect([wb.queries.length, wb.sheets.length]).toEqual([0, 1]);
  }, 20_000); // (the first to mount the whole Spreadsheet, slow on a busy machine)
  it('as a connection only, if it was one', async () => {
    const { mode, wb, d } = open(null);
    mode.undo();
    await load(d);
    expect([wb.queries.length, wb.queries[0].table, wb.sheets.length]).toEqual([1, null, 1]);
  });
  it('and a query still there is changed in place, as before', async () => {
    const { wb, d } = open(null);
    await load(d);
    expect(wb.queries.length).toBe(1);
    expect(wb.queries[0].table).toBeNull();
    expect(wb.undoLabel).toBe('Edit Query');
  });
});

describe('Spreadsheet ▸ Undo in the Find and Replace window', () => {
  const open = () => {
    const { mode, wb, priv } = rig();
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'crude'); wb.sheet.setInput(1, 0, 'crude'); });
    watchFieldTyping();
    priv.data.findReplace(true);
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-find')!;
    const [what, by] = [...d.querySelectorAll<HTMLInputElement>('input:not([type]), input[type=text]')];
    const type = (el: HTMLInputElement, t: string) => { el.focus(); el.value = t; el.dispatchEvent(new InputEvent('input', { bubbles: true })); };
    const key = (el: HTMLElement, k: string) => { const e = new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
    const cells = () => [0, 1].map((r) => wb.sheet.cell(r, 0)?.input);
    return { mode, wb, d, what, by, type, key, cells };
  };
  it('takes back Replace All, and Redo does it again', () => {
    const { d, what, by, type, key, cells } = open();
    type(what, 'crude'); type(by, 'pure');
    buttonOf(d, 'Replace All').click();
    expect(cells()).toEqual(['pure', 'pure']);
    expect(key(by, 'z')).toBe(true);
    expect(cells()).toEqual(['crude', 'crude']);
    expect(key(by, 'y')).toBe(true);
    expect(cells()).toEqual(['pure', 'pure']);
  });
  it('stays the text box\'s while it holds something typed, and when nothing was replaced', () => {
    const { d, what, by, type, key, cells } = open();
    type(what, 'absent');
    buttonOf(d, 'Replace All').click();
    expect(key(what, 'z')).toBe(false);
    type(what, 'crude'); type(by, 'pure');
    buttonOf(d, 'Replace All').click();
    type(by, 'other');
    expect(key(by, 'z')).toBe(false);
    // (Enter in the box looks for it, and leaves the text the box's)
    by.dispatchEvent(new Event('change', { bubbles: true }));
    expect(key(by, 'z')).toBe(false);
    expect(cells()).toEqual(['pure', 'pure']);
  });
});

describe('Sheet Query ▸ Use First Row as Headers with the same heading in thousands of columns', () => {
  it('counts each repeated name on from the last', () => {
    const n = 4000;
    const table = { cols: Array.from({ length: n }, (_, i) => `Column${i + 1}`), types: Array.from({ length: n }, () => 'any' as const), rows: [Array.from({ length: n }, (_, i) => (i === 5 ? 'Yield_2' : 'Yield'))] };
    const has = vi.spyOn(Set.prototype, 'has');
    const res = runSteps(table, [{ op: 'promoteHeaders' }]);
    const looked = has.mock.calls.length;
    has.mockRestore();
    if ('error' in res) throw new Error(res.error);
    expect(res.table.cols.slice(0, 7)).toEqual(['Yield', 'Yield_1', 'Yield_2', 'Yield_3', 'Yield_4', 'Yield_2_1', 'Yield_5']);
    expect(new Set(res.table.cols).size).toBe(n);
    expect(looked).toBeLessThan(n * 5);
  });
});

describe('Lab Calculator ▸ a density after a comma and a temperature', () => {
  it('in g/L is not read as g/mL when the temperature is in "Kelvin"', () => {
    expect(readDensity(['1.25,293 Kelvin (g/L)'])).toBeNull();
    expect(readDensity(['1.25,293 K (g/L)'])).toBeNull();
    expect(readDensity(['1.25,293 Kelvin'])).toBe(1.25);
    expect(readDensity(['1.25,20 degrees Celsius (g/L)'])).toBeNull();
  });
  it('is a liquid\'s when a vapor density of its own comes next', () => {
    // (and with what it is compared with, or the temperature in words or brackets)
    expect(readDensity(['0.789 g/mL, 20 °C, vapor density: 1.59 (air = 1)'])).toBe(0.789);
    expect(readDensity(['1.59,20 degrees Celsius, VAPOR; 0.789 g/mL'])).toBe(0.789);
    expect(readDensity(['1.92 (20 degrees Celsius) g/L; 0.789 g/mL'])).toBe(0.789);
    expect(densityCell('1.92 (20 °C) g/L; 0.789 g/mL')?.value).toBe(0.789);
    expect(readDensity(['1.05 (20 °C) g/mL'])).toBe(1.05);
    expect(readDensity(['1.05 g/mL, 20 °C, vapor density: 3.2'])).toBe(1.05);
    expect(densityCell('1.05 g/mL, 20 °C, vapor density: 3.2')?.value).toBe(1.05);
    expect(readDensity(['1.05 g/mL, 20 °C, vapor pressure: 3 mmHg'])).toBe(1.05);
    for (const t of ['1.05 g/mL, 20 °C, vapor', '0.637,20 °C, GAS.', '0.637,20 °C, vapor 25 °C', '0.637 g/mL, 20 °C, vapor.']) expect(readDensity([t]), t).toBeNull();
    expect(readDensity(['0.637,20 °C, GAS'])).toBeNull();
  });
});

describe('Knowledge Base ▸ a gas density written "0.637,293 K, GAS"', () => {
  it('is not read as a liquid density', () => {
    for (const t of ['0.637,293 K, GAS', '0.637,20 °C gas', '0.637, 20 °C, vapor', '0.637,293 K, gas.', '0.637,293 K, GAS 1 atm']) expect(densityCell(t)?.value ?? null, t).toBeNull();
    expect(densityCell('0.98,20 °C')?.value).toBe(0.98);
    // (other words that start with gas or vapor, and other values)
    for (const t of ['vapor pressure: 3 mmHg', 'vapor specific gravity: 3.2', 'gas evolution on contact with water', 'gas-free', 'vapor-tight container']) expect(densityCell(`1.05 g/mL, 20 °C, ${t}`)?.value, t).toBe(1.05);
    expect(densityCell('0.98,20 °C, Gas Chromatography grade')?.value).toBe(0.98);
    expect(readDensity(['0.98,20 °C, Gas Chromatography grade'])).toBe(0.98);
  });
});

describe('Spreadsheet ▸ formatting whole columns of a sheet with one formatted cell far down', () => {
  it('does not go through every row of a property column', () => {
    const wb = new Workbook(['S']);
    const s = wb.sheet;
    wb.edit('Fill', () => {
      s.setInput(0, 0, 'Entry');
      s.setInput(1, 0, '1');
      s.setColDef(1, { kind: 'property', firstRow: 1, formula: '=A2*2' } as never);
      s.patchStyle({ r1: 900_000, c1: 0, r2: 900_000, c2: 0 }, { bold: true });
    });
    const sort = vi.spyOn(Array.prototype, 'sort');
    let most = 0;
    wb.edit('Bold', () => s.patchStyle({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 3 }, { italic: true }));
    for (const r of sort.mock.results) most = Math.max(most, (r.value as unknown[]).length);
    sort.mockRestore();
    expect(most).toBeLessThan(1000);
    expect([s.styleAt(1, 1)?.italic, s.styleAt(900_000, 0)?.italic, s.styleAt(5, 1)?.italic]).toEqual([true, true, true]);
  });
});

describe('Search ▸ the outline commands of a document', () => {
  it('have capital letters in brackets too', () => {
    for (const a of ['outline-promote', 'outline-expand', 'outline-all', 'outline-level-1', 'outline-level-9']) expect(actionName(`command ${a}`), a).toMatch(/ \(Outline\)$/);
  });
});

describe('Spreadsheet ▸ pictures deleted from a sheet', () => {
  it('are let go when the sheet is drawn, and Undo shows them again', () => {
    const { wb, priv } = rig();
    const picture = (id: number) => ({ id, kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 20, h: 20, src: `data:image/png;base64,AAA${id}` }) as never;
    const view = priv.view as { objectImage(src: string): unknown; dropImages(): void; objImages: WeakMap<Workbook, Map<string, unknown>> };
    const held = () => [...(view.objImages.get(wb)?.keys() ?? [])].map((k) => k.slice(-1));
    const show = () => { view.dropImages(); for (const o of wb.sheet.objects) view.objectImage(o.src!); };
    wb.edit('Pictures', () => wb.sheet.setObjects([picture(1), picture(2)]));
    show();
    expect(held()).toEqual(['1', '2']);
    wb.edit('Change', () => wb.sheet.setObjects([picture(2), picture(3)]));
    show();
    expect(held()).toEqual(['2', '3']);
    wb.undo();
    show();
    expect(held().sort()).toEqual(['1', '2']);
    wb.edit('Delete', () => wb.sheet.setObjects([]));
    show();
    expect(held()).toEqual([]);
  });
});

describe('Excel ▸ a picture placed over a dashboard\'s #VALUE! in Excel', () => {
  it('comes back on the sheet beside the dashboard, as said', async () => {
    // a book with a picture in a cell (laid out as Excel 365 writes them), then a dashboard sheet added to it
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
    book.build(() => { book.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: '#VALUE!' } as never] }); });
    const f: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(unzipSync(await writeXlsx(book, { box: () => ({ w: 60, h: 40 }), picture: async () => null })))) f[k] = new Uint8Array(v);
    // Excel's sheet: the tile's text #VALUE!, now a picture in its cell
    const part = 'xl/worksheets/sheet2.xml', xml = strFromU8(f[part]);
    const cell = [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*>.*?<\/c>/gs)].find((m) => m[0].includes('#VALUE!') || m[0].includes('t="s"'))!;
    f[part] = strToU8(xml.replace(cell[0], () => `<c r="${cell[1]}" t="e" vm="1"><v>#VALUE!</v></c>`));
    const back = await readXlsx(zipSync(f));
    expect(back.book.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Dash', 'Dash (Excel)']);
    expect(back.warnings.join(' ')).toContain('1 cell added or changed');
    // (not touched in Excel: no sheet beside it)
    f[part] = strToU8(xml);
    expect((await readXlsx(zipSync(f))).book.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Dash']);
  });
});

// @vitest-environment jsdom
//
// Small spreadsheet faults with whole rows, filters and folded groups, links on merging, names in SUMIF and drawings whose
// rows move. The numbers are made-up data, not chemistry; the .xls tokens are laid out as [MS-XLS] 2.5.198.27 has them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Contents } from '../src/model';
import { formulaText } from '../src/io/xls';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { fileValues, keepFileValues } from '../src/io/xlsx-cached';
import { applyAdvancedFilter, goToSpecial } from '../src/sheet/data-tools';
import { nameBlock } from '../src/sheet/names';
import { clearOutline, group, isFolded, outlineGroups, setCollapsed } from '../src/sheet/outline';
import { sourceRange } from '../src/sheet/pivot-sheet';
import { MAX_COLS, MAX_ROWS, keyOf, typedRange, type Range } from '../src/sheet/refs';
import { applyView, captureView } from '../src/sheet/views';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetData } from '../src/ui/sheet-data-ui';
import { rig, stubBrowser } from './review-batch12-harness';

const asked = vi.hoisted(() => ({ answer: null as Record<string, string> | null }));
vi.mock('../src/ui/ask', async (real) => ({ ...(await real<object>()), ask: async () => asked.answer }));

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const drawing = (text: string): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text }] }] });
const hiddenRows = (s: Sheet) => [...s.hiddenRows.keys()].sort((a, b) => a - b);
const folded = (s: Sheet) => outlineGroups(s, 'row').filter((g) => isFolded(s, 'row', g)).map((g) => [g.from, g.to, g.button]);
/** Rows 1 to 6 hold 1 to 6 under a heading, and rows 2 to 4 are a group. */
function list(): { wb: Workbook; s: Sheet } {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => ['mL', '1', '2', '3', '4', '5', '6'].forEach((t, r) => s.setInput(r, 0, t)));
  wb.edit('Group', () => { group(s, 'row', 2, 4); });
  return { wb, s };
}
const from3 = { range: R(0, 0, 6, 0), conditions: { 0: { kind: 'compare', op: '>=', value: 3 } } } as never;

describe('Whole rows typed in a window', () => {
  it('make a table as wide as the columns in use', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(2, 0, 'Run'); s.setInput(2, 1, 'mL'); s.setInput(3, 0, '1'); s.setInput(3, 1, '5'); });
    asked.answer = { range: '3:4', header: 'true' };
    const view = { sheet: s, place: () => undefined, sel: { range: R(2, 0), active: { r: 2, c: 0 } }, areas: () => [R(2, 0)] };
    await new SheetFormatting({ view, edit: (l: string, fn: (x: Sheet) => void) => wb.edit(l, () => fn(s)), flash: () => {} } as never).formatAsTable('TableStyleMedium2');
    expect(s.tables.map((t) => t.range)).toEqual([R(2, 0, 3, 1)]);
    expect(s.cells.size).toBe(4);
  });

  it('are copied by Advanced Filter only as wide as the columns in use', () => {
    const wb = new Workbook(), s = wb.sheet, lists: Range[] = [];
    wb.edit('t', () => { ['Run', '1', '2'].forEach((x, r) => s.setInput(r, 0, x)); s.setInput(0, 1, 'mL'); s.setInput(1, 1, '5'); });
    const ui = new SheetData({ view: { wb, sheet: s, commitEdit() {} }, table: () => null, flash: () => {}, edit: (l: string, fn: (x: Sheet) => void, sel?: () => Range) => { wb.edit(l, () => fn(s)); if (sel) lists.push(sel()); } } as never);
    ui.advancedFilter();
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-adv')!;
    const box = (label: string) => [...d.querySelectorAll('label.ask-row')].find((x) => x.querySelector('span')?.textContent?.startsWith(label))!.querySelector('input')!;
    const copy = d.querySelector<HTMLInputElement>('input[value="copy"]')!;
    copy.checked = true;
    copy.dispatchEvent(new Event('change', { bubbles: true }));
    box('List').value = '1:3';
    box('Copy to').value = '$A$8';
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(lists).toEqual([R(7, 0, 9, 1)]);
    expect([s.cell(7, 0)?.input, s.cell(8, 1)?.input]).toEqual(['Run', '5']);
  });

  it('and columns need their $ before a letter or a number', () => {
    expect(['A$:B', '$A$:$B', '3$:5', 'A1$'].map(typedRange)).toEqual([null, null, null, null]);
    expect([typedRange('$A:b'), typedRange('$3:5'), typedRange('$a$1:B2')]).toEqual([R(0, 0, MAX_ROWS - 1, 1), R(2, 0, 4, MAX_COLS - 1), R(0, 0, 1, 1)]);
  });
});

describe('Whole rows and columns in an old Excel file', () => {
  const u16 = (v: number) => [v & 0xff, v >> 8], world = { sheetNames: ['Data'], xti: [{ first: 0, last: 0 }], names: [] } as never;
  const text = (r1: number, r2: number, c1: number, c2: number, cell: number | null) => { const d = Uint8Array.from([0x3b, ...u16(0), ...u16(r1), ...u16(r2), ...u16(c1), ...u16(c2)]); return formulaText(d, 0, d.length, cell as never, cell as never, world); };
  it('stay the last row where they start there', () => {
    expect([text(65535, 65535, 0, 0xff, 9), text(9, 65535, 0, 0xff, 9), text(0, 65535, 0, 0xff, 9)]).toEqual(['Data!$65536:$65536', 'Data!$10:$65536', `Data!$1:$${MAX_ROWS}`]);
  });
  it('stay whole in a defined name, which Go To and a PivotTable still find', () => {
    expect(text(0, 65535, 1, 2, null)).toBe('Data!$B:$C');
    expect([nameBlock('=Data!$B:$C'), nameBlock('=$3:$5'), nameBlock("='a b'!$A$1"), nameBlock('=B:C*2')]).toEqual([{ sheet: 'Data', range: R(0, 1, MAX_ROWS - 1, 2) }, { sheet: null, range: R(2, 0, 4, MAX_COLS - 1) }, { sheet: 'a b', range: R(0, 0) }, null]);
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 1, 'mL'); s.setInput(1, 1, '5'); s.setInput(1, 2, '6'); wb.setNames([{ name: 'All', formula: '=Data!$B:$C' }]); });
    expect(sourceRange(wb, 'All', s)).toMatchObject({ range: R(0, 1, 1, 2) });
  });
});

describe('Folded groups and filters', () => {
  it('keep the rows an Advanced Filter in place hid out of what Clear Outline shows', () => {
    const { wb, s } = list();
    wb.edit('t', () => { s.setInput(0, 3, 'mL'); s.setInput(1, 3, '>=4'); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 6, 0), criteria: R(0, 3, 1, 3), copyTo: null, unique: false } as never); });
    expect(hiddenRows(s)).toEqual([1, 2, 3]);
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    wb.edit('Clear', () => clearOutline(s, 'row'));
    expect(hiddenRows(s)).toEqual([1, 2, 3]);
  });

  it('show again a row that passed the filter before its value was changed', () => {
    const { wb, s } = list();
    wb.edit('Filter', () => { s.setFilter(from3); s.applyFilter(); });
    wb.edit('Type', () => s.setInput(4, 0, '1'));
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    wb.edit('Show', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], false));
    expect(hiddenRows(s)).toEqual([1, 2]);
  });

  it('are open once a filter shows one of their rows, or a custom view all of them', () => {
    const { wb, s } = list(), open = captureView(wb, 'Open', { printSettings: false, hiddenAndFilters: true }, 'Sheet1' as never);
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    expect(folded(s)).toEqual([[2, 4, 5]]);
    wb.edit('Filter', () => { s.setFilter(from3); s.applyFilter(); });
    expect([hiddenRows(s), folded(s)]).toEqual([[1, 2], []]);
    wb.undo();
    expect(folded(s)).toEqual([[2, 4, 5]]);
    wb.edit('View', () => { applyView(wb, open); });
    expect([hiddenRows(s), folded(s)]).toEqual([[], []]);
  });

  it('stay folded when a row is put in or taken out at their summary', () => {
    const { wb, s } = list();
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    wb.edit('Insert', () => s.insertRows(5));
    expect(folded(s)).toEqual([[2, 4, 5]]);
    wb.undo();
    wb.edit('Delete', () => s.deleteRows(5));
    expect(folded(s)).toEqual([[2, 4, 5]]);
    wb.edit('Above', () => s.insertRows(0, 2));
    expect(folded(s)).toEqual([[4, 6, 7]]);
    wb.edit('First row of it', () => s.deleteRows(4));
    expect(folded(s)).toEqual([[4, 5, 6]]);
  });

  it('stay marked in both parts when a row is put in the middle, and not when they take in rows that show', () => {
    const { wb, s } = list();
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    wb.edit('Insert', () => s.insertRows(3));
    expect(folded(s)).toEqual([[2, 2, 3], [4, 5, 6]]);
    wb.undo();
    wb.edit('Group', () => { group(s, 'row', 6, 7); });
    wb.edit('Delete', () => s.deleteRows(5));
    expect(folded(s)).toEqual([]);
  });

  it('are open once the filter that hid their rows goes', () => {
    const { wb, s } = list();
    wb.edit('Hide', () => setCollapsed(s, 'row', outlineGroups(s, 'row')[0], true));
    wb.edit('Filter', () => { s.setFilter({ range: R(0, 0, 6, 0), conditions: { 0: { kind: 'compare', op: '>=', value: 5 } } } as never); s.applyFilter(); });
    expect(folded(s)).toEqual([[2, 4, 5]]);
    wb.edit('Clear', () => s.setFilter(null));
    expect([hiddenRows(s), folded(s)]).toEqual([[], []]);
  });

  it('keep the rows of two filters on one sheet, sorted or not', () => {
    const { wb, s } = list();
    // (the first filter's rows as a file's are marked when it opens)
    wb.edit('File', () => { s.restoreFilter(from3); s.setRowHidden(1, true, 'filter'); s.setRowHidden(2, true, 'filter'); });
    wb.edit('t', () => { ['mL', '1', '5'].forEach((x, r) => s.setInput(9 + r, 0, x)); s.setInput(9, 3, 'mL'); s.setInput(10, 3, '>=4'); group(s, 'row', 10, 11); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(9, 0, 11, 0), criteria: R(9, 3, 10, 3) }); });
    wb.edit('Sort', () => s.sort(R(10, 0, 11, 0), [{ col: 0, descending: true }], { filteredToo: true }));
    wb.edit('Clear', () => clearOutline(s, 'row'));
    expect(hiddenRows(s)).toEqual([1, 2, 11]);
  });

  it('keep the rows hidden by a filter Excel has and Chemweave does not read', async () => {
    const { wb, s } = list();
    wb.edit('Filter', () => { s.setFilter(from3); s.applyFilter(); });
    const zip = unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never)), path = 'xl/worksheets/sheet1.xml', xml = strFromU8(zip[path]);
    const top = xml.replace(/<filterColumn colId="0">.*?<\/filterColumn>/, '<filterColumn colId="0"><top10 val="4"/></filterColumn>');
    expect(top).not.toBe(xml);
    // (as Excel saves it, without Chemweave's own copy)
    const plain = Object.fromEntries(Object.entries({ ...zip, [path]: strToU8(top) }).filter(([k]) => !k.startsWith('customXml')));
    const { book } = await readXlsx(zipSync(plain)), back = book.sheet;
    expect(hiddenRows(back)).toEqual([1, 2]);
    book.edit('Clear', () => clearOutline(back, 'row'));
    expect(hiddenRows(back)).toEqual([1, 2]);
  });
});

describe('Merge and Center', () => {
  it('says which value or link stays only when another goes', () => {
    const { mode, wb, flashes, priv } = rig(), s = wb.sheet;
    const link = (x: string) => ({ link: `https://${x}.example` });
    const said = (cells: object[], what = /only [^(.]*/) => {
      flashes.length = 0;
      wb.edit('t', () => { s.setMerges([]); for (let c = 0; c < 4; c++) s.setCell(0, c, cells[c] as never); });
      mode.view.select(R(0, 0, 0, 3));
      priv.mergeCells();
      return flashes.join(' ').match(what)?.[0].trim() ?? '';
    };
    expect(said([link('a'), link('b'), link('c')])).toBe('only the upper left link');
    expect(said([link('a'), { input: "'", ...link('b') }])).toBe('only the upper left link');
    expect(said([link('a'), { input: '5', ...link('b') }])).toBe('only one link, that of the value kept');
    expect(said([{ input: "'" }, { input: '5' }])).toBe('');
    expect(said([{ input: '4' }, link('b')], /removes[^(.]*/)).toBe('removes the link of the other cells');
    expect(said([{ input: '4' }, link('b'), link('c')], /removes[^(.]*/)).toBe('removes the links of the other cells');
    expect(said([{ input: '4', ...link('a') }, link('b')])).toBe('only the upper left link');
    expect(said([{ input: '4' }, { input: '5' }])).toBe('only the first value, reading from the upper left');
  });
});

describe('Precedents of a SUMIF', () => {
  const book = (f: string) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { for (let r = 0; r < 3; r++) { s.setInput(r, 0, '1'); s.setInput(r, 1, String(r + 1)); } wb.setNames([{ name: 'Start', formula: '=Sheet1!$B$1' }]); s.setInput(5, 4, f); });
    return { wb, s };
  };
  it('take in all the cells it adds, given by a name or picked by IF', () => {
    const cells = (f: string) => { const { s } = book(f); return (goToSpecial(s, R(5, 4), { r: 5, c: 4 }, { kind: 'precedents' } as never) ?? []).reduce((n, a) => n + (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1), 0); };
    expect(cells('=SUMIF(A1:A3,1,Start)')).toBe(6);
    expect(cells('=SUMIF(A1:A3,1,IF(A1=1,B1,D1))')).toBe(9);
    expect(cells('=Start*2')).toBe(1);
  });
  it('are looked at before the value a file saved is kept', () => {
    const { wb, s } = book('=NOSUCHFUNCTION(SUMIF(A1:A3,1,Start))'), k = keyOf(5, 4);
    keepFileValues(wb, new Map([[s, new Map([[k, { v: 2 }]])]]) as never);
    wb.build(() => s.setInput(1, 1, '9'));
    expect(fileValues(wb)(s, k)).toBeUndefined();
  });
});

describe('A drawing window left open', () => {
  it('puts the drawing back on its structure when rows go in above it', () => {
    const { priv, wb } = rig(), s = wb.sheet;
    let done: (c: unknown) => void = () => {};
    priv.host.editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
    wb.edit('t', () => { s.setStructure(1, 0, drawing('C')); s.setStructure(0, 0, drawing('N')); });
    priv.drawStructure(1, 0);
    wb.edit('Insert', () => s.insertRows(1));
    done(drawing('O'));
    expect([0, 1, 2].map((r) => s.cell(r, 0)?.structure?.contents.captions[0].runs[0].text)).toEqual(['N', undefined, 'O']);
  });
  it('puts a new drawing in the cell it was for, wherever that went, and not on a copy', () => {
    const { priv, wb } = rig(), s = wb.sheet;
    let done: (c: unknown) => void = () => {};
    priv.host.editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
    const now = () => [0, 1, 2, 3].map((r) => s.cell(r, 0)?.structure?.contents.captions[0].runs[0].text);
    wb.edit('t', () => s.setStructure(0, 0, drawing('N')));
    priv.drawStructure(1, 0);
    wb.edit('Insert', () => s.insertRows(0));
    done(drawing('O'));
    expect(now()).toEqual([undefined, 'N', 'O', undefined]);
    // (the same structure in two cells, as a paste leaves it)
    wb.edit('Copy', () => s.setCell(0, 0, { ...s.cell(2, 0)! }));
    priv.drawStructure(2, 0);
    wb.edit('Insert', () => s.insertRows(1));
    done(drawing('S'));
    expect(now()).toEqual(['O', undefined, 'N', 'S']);
  });
});

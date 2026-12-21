// @vitest-environment jsdom
//
// Medium-severity spreadsheet bugs from the outside reviews: where objects are anchored near the
// sheet's end, ChemDraw objects over merged cells, old .xls shared strings, OpenDocument 3-D
// ranges, dashboard bubble charts saved for Excel, the Function Arguments window's repeating
// arguments, Merge & Center with one value, Data Validation's "Applies to", and Text to Columns
// over cells that hold something.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readXls } from '../src/io/xls';
import { writeCfb } from '../src/io/cfb';
import { excelFromOpenFormula } from '../src/io/ods';
import { chemdrawObject } from '../src/io/ole-object';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import type { SheetObject } from '../src/sheet/sheet-objects';
import { quoteSheets, parseRange, MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { newDashboard, resolveSource, chartOfColumns, groupSeries, type ChartTile } from '../src/sheet/dashboard';
import { dashboardStandIn } from '../src/io/xlsx-dashboard';
import { functionHelp, syntaxOf } from '../src/sheet/fn-help';
import { argSlots, slotsText, slotLabel } from '../src/ui/sheet-formulas-ui';
import { textToColumns, textToColumnsOverwrites } from '../src/sheet/data-tools';
import { newValidation } from '../src/sheet/validation';
import type { Contents } from '../src/model';
import { rig, stubBrowser, settleFrames } from './review-batch12-harness';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

describe('objects reaching past the last column (coordinators #545)', () => {
  it('end in column XFD, never past it', async () => {
    const wb = new Workbook();
    const shape: SheetObject = { id: 1, kind: 'shape', shape: 'rect', at: { row: 0, col: MAX_COLS - 1, dx: 10, dy: 0 }, w: 400, h: 40 };
    wb.build(() => wb.sheet.setObjects([shape]));
    const out = unzipSync(await writeXlsx(wb, pictures));
    const drawing = Object.entries(out).find(([n]) => /drawings\/drawing\d+\.xml$/.test(n))!;
    const to = /<xdr:to><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(\d+)<\/xdr:colOff>/.exec(strFromU8(drawing[1]))!;
    expect(Number(to[1])).toBe(MAX_COLS - 1);
    // (no further than the column's own edge: 64 px is 609600 EMU)
    expect(Number(to[2])).toBeLessThanOrEqual(609600);
  });

  const anchorOf = async (wb: Workbook) => {
    const out = unzipSync(await writeXlsx(wb, pictures));
    const xml = strFromU8(Object.entries(out).find(([n]) => /drawings\/drawing\d+\.xml$/.test(n))![1]);
    const corner = (tag: string) => {
      const at = xml.slice(xml.indexOf(`<xdr:${tag}>`));
      const m = /^<xdr:\w+><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row><xdr:rowOff>(\d+)<\/xdr:rowOff>/.exec(at)!;
      return { col: Number(m[1]), colOff: Number(m[2]) / 9525, row: Number(m[3]), rowOff: Number(m[4]) / 9525 };
    };
    return { from: corner('from'), to: corner('to') };
  };

  it('are moved back to end at the sheet\'s edge, keeping their size, as Excel does', async () => {
    const wb = new Workbook();
    wb.build(() => wb.sheet.setObjects([{ id: 1, kind: 'shape', shape: 'rect', at: { row: 0, col: MAX_COLS - 1, dx: 10, dy: 0 }, w: 200, h: 40 }]));
    const { from, to } = await anchorOf(wb);
    // 200 px over 64 px columns: from 8 px into the fourth column from the end, to the end of the last
    expect(from).toMatchObject({ col: MAX_COLS - 4, colOff: 56 });
    expect(to).toMatchObject({ col: MAX_COLS - 1, colOff: 64 });
  });

  it('never start past the last row, or past the edge of a hidden last column', async () => {
    const wb = new Workbook();
    wb.build(() => {
      wb.sheet.setColHidden(MAX_COLS - 1, true);
      wb.sheet.setObjects([{ id: 1, kind: 'shape', shape: 'rect', at: { row: MAX_ROWS - 1, col: MAX_COLS - 1, dx: 10, dy: 30 }, w: 32, h: 10 }]);
    });
    const { from, to } = await anchorOf(wb);
    expect(from.col).toBeLessThan(MAX_COLS - 1);
    expect(to.col).toBeLessThanOrEqual(MAX_COLS - 1);
    expect(from.row).toBe(MAX_ROWS - 1);
    expect(to.row).toBe(MAX_ROWS - 1);
    expect(from.rowOff).toBeLessThan(to.rowOff);
  });
});

describe('a ChemDraw object over merged cells, changed in Excel (coordinators #545)', () => {
  const CDX_HEAD = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01];
  const cdxOf = (n: number) => new Uint8Array([...CDX_HEAD, n, n, n, n]);
  const EMF = new Uint8Array([1, 0, 0, 0, 9, 9, 9]);
  const mol = (label: string): Contents => ({ atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label } as never], bonds: [], captions: [], arrows: [], shapes: [] });
  const asObjects: XlsxPictures = { ...pictures, chemdrawObjects: true, chemdraw: () => ({ cdx: cdxOf(1), emf: EMF, w: 30, h: 20 }) };

  it('comes back into the merge\'s first cell, not a covered one', async () => {
    const wb = new Workbook();
    wb.build(() => {
      wb.sheet.setCell(1, 1, { structure: makeStructure(mol('CCO')) });
      wb.sheet.setMerges([{ r1: 1, c1: 1, r2: 4, c2: 4 }]);
    });
    const out = unzipSync(await writeXlsx(wb, asObjects));
    // the object is centred in B2:E5, so it starts in a covered cell
    const sheetXml = strFromU8(out['xl/worksheets/sheet1.xml']);
    expect(/<objectPr [^>]*><anchor[^>]*><from><xdr:col>(\d+)/.exec(sheetXml)![1]).not.toBe('1');
    // changed in ChemDraw from Excel (Excel's copy has no cell tag of ours)
    const bin = Object.keys(out).find((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))!;
    out[bin] = chemdrawObject(cdxOf(2));
    const vml = Object.keys(out).find((n) => /vmlDrawing\d+\.vml$/.test(n))!;
    out[vml] = new TextEncoder().encode(strFromU8(out[vml]).replace(/Structure_x0020_B2/g, 'Object_x0020_1'));
    const { book: back } = await readXlsx(zipSync(out), { readChemdraw: () => mol('CCC') });
    const s = back.sheets[0];
    expect(s.cell(1, 1)?.structure?.contents.atoms[0]).toMatchObject({ label: 'CCC' });
    expect(s.ole ?? []).toHaveLength(0);
  });

  it('kept when it can\'t be read, is saved once: no second object for the merge\'s structure', async () => {
    const wb = new Workbook();
    wb.build(() => {
      wb.sheet.setCell(1, 1, { structure: makeStructure(mol('CCO')) });
      wb.sheet.setMerges([{ r1: 1, c1: 1, r2: 4, c2: 4 }]);
    });
    const out = unzipSync(await writeXlsx(wb, asObjects));
    const bin = Object.keys(out).find((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))!;
    out[bin] = chemdrawObject(cdxOf(3));
    const vml = Object.keys(out).find((n) => /vmlDrawing\d+\.vml$/.test(n))!;
    out[vml] = new TextEncoder().encode(strFromU8(out[vml]).replace(/Structure_x0020_B2/g, 'Object_x0020_1'));
    const { book: back } = await readXlsx(zipSync(out));
    expect(back.sheets[0].ole).toHaveLength(1);
    const again = unzipSync(await writeXlsx(back, asObjects));
    expect(Object.keys(again).filter((n) => /^xl\/embeddings\/oleObject\d+\.bin$/.test(n))).toHaveLength(1);
  });
});

// [MS-XLS] 2.4.58 Continue and 2.5.293 XLUnicodeRichExtendedString: characters that begin a
// CONTINUE record start with a flags byte of their own, even when nothing of the string is before it
describe('old .xls shared strings whose characters start a CONTINUE record (coordinators #545)', () => {
  const rec = (id: number, data: number[]): number[] => [id & 0xff, id >> 8, data.length & 0xff, data.length >> 8, ...data];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
  const EOF = rec(0x000a, []);
  const BOUNDSHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
  const LABELSST = (r: number, i: number) => rec(0x00fd, [...u16(r), ...u16(0), ...u16(0), ...u32(i)]);

  it('reads the flags byte, not a character, and the strings after stay in place', () => {
    // SST: "first", then "Wide" whose header ends the SST record and whose characters come in a
    // CONTINUE that starts with flags 1 (16-bit characters), then "last"
    const sst = rec(0x00fc, [...u32(3), ...u32(3), ...u16(5), 0, ...latin('first'), ...u16(4), 0]);
    const cont = rec(0x003c, [1, ...[...'Wide'].flatMap((ch) => u16(ch.charCodeAt(0))), ...u16(4), 0, ...latin('last')]);
    const globals = (at: number) => [...BOF(0x0005), ...BOUNDSHEET(at, 'Data'), ...sst, ...cont, ...EOF];
    const first = globals(0).length;
    const sheet = [...BOF(0x0010), ...LABELSST(0, 0), ...LABELSST(1, 1), ...LABELSST(2, 2), ...EOF];
    const bytes = writeCfb([['Workbook', new Uint8Array([...globals(first), ...sheet])]]);
    const s = readXls(bytes).book.sheets[0];
    expect([0, 1, 2].map((r) => s.cell(r, 0)?.input)).toEqual(['first', 'Wide', 'last']);
  });
});

describe('3-D references across sheets (coordinators #545)', () => {
  it('keep every sheet of an OpenDocument range', () => {
    expect(excelFromOpenFormula('of:=SUM([$Sheet1.A1:$Sheet3.A1])')).toBe('=SUM(Sheet1:Sheet3!A1:A1)');
    expect(excelFromOpenFormula("of:=SUM([$'My data'.B2:$'Other'.C4])")).toBe("=SUM('My data:Other'!B2:C4)");
    expect(excelFromOpenFormula('of:=SUM([$Sheet2.A1:.B3])')).toBe('=SUM(Sheet2!A1:B3)');
  });
  it('quote both sheet names as one, as Excel writes them', () => {
    expect(quoteSheets('Sheet1', 'Sheet3')).toBe('Sheet1:Sheet3');
    expect(quoteSheets('A 1', 'B 2')).toBe("'A 1:B 2'");
    expect(quoteSheets("Bob's", 'Data')).toBe("'Bob''s:Data'");
    expect(quoteSheets('Data', 'Data')).toBe('Data');
  });
});

describe('dashboard bubble charts saved for Excel (coordinators #545)', () => {
  function screen(): Workbook {
    const wb = new Workbook(['Screen']);
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Temp'); s.setInput(0, 1, 'Yield'); s.setInput(0, 2, 'Scale');
      for (let i = 1; i <= 6; i++) { s.setInput(i, 0, String(20 + i * 10)); s.setInput(i, 1, String(40 + i)); s.setInput(i, 2, String(i * 100)); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 6, c2: 2 }, []), name: 'Screen1' }]);
    });
    return wb;
  }

  it('write each bubble\'s x, height and size into the stand-in, and the chart reads its sizes there', () => {
    const wb = screen();
    const res = resolveSource(wb, { table: 'Screen1' })!;
    const chart = { ...chartOfColumns(res, 'scatter', 'Temp', ['Yield'], 201), kind: 'bubble' as const };
    chart.series = [{ ...chart.series[0], size: '=Screen!$C$2:$C$7' }];
    const tile: ChartTile = { id: 200, kind: 'chart', x: 0, y: 0, w: 6, h: 4, chart };
    const dsh = wb.edit('d', () => { const x = wb.addSheet('Dash'); x.setDashboard({ ...newDashboard(), tiles: [tile] }); return x; });
    const { sheet } = dashboardStandIn(wb, dsh);
    const ser = sheet.charts[0].series[0];
    const col = (ref: string) => { const R = parseRange(ref.replace(/^=Dash!/, ''))!; return Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => sheet.value(R.r1 + i, R.c1)); };
    expect(ser.size).toMatch(/^=Dash!/);
    expect(col(ser.x!)).toEqual([30, 40, 50, 60, 70, 80]);
    expect(col(ser.y)).toEqual([41, 42, 43, 44, 45, 46]);
    expect(col(ser.size!)).toEqual([100, 200, 300, 400, 500, 600]);
  });

  it('are never combined by label (each bubble is a row, with its own size)', () => {
    const data = [{ name: 'Yield', xs: [1, 1], cats: ['1', '1'], ys: [2, 4], sizes: [5, 9], color: '#000', index: 0 }];
    expect(groupSeries(data, 'bubble', 'average')).toBe(data);
  });
});

describe('Function Arguments with repeating arguments (coordinators #539)', () => {
  const help = (name: string) => functionHelp().get(name)!;
  const shown = (name: string, given: string[]) => argSlots(help(name).args, given).map((s) => `${slotLabel(s)}=${s.value}`);

  it('takes SUMIFS arguments in pairs of criteria range and criteria', () => {
    expect(shown('SUMIFS', ['C2:C9', 'A2:A9', '"x"', 'B2:B9', '">5"'])).toEqual([
      'sum_range=C2:C9', 'criteria_range1=A2:A9', 'criteria1="x"', 'criteria_range2=B2:B9', 'criteria2=">5"', 'criteria_range3=', 'criteria3=',
    ]);
  });
  it('gives LET\'s and LAMBDA\'s last argument to the calculation', () => {
    expect(shown('LET', ['x', 'A1*2', 'x+1'])).toEqual(['name1=x', 'value1=A1*2', 'name2=', 'value2=', 'calculation=x+1']);
    expect(shown('LAMBDA', ['a', 'b', 'a+b'])).toEqual(['parameter1=a', 'parameter2=b', 'parameter3=', 'calculation=a+b']);
    // a name still being typed is a name, not the calculation
    expect(shown('LET', ['x'])).toEqual(['name1=x', 'value1=', 'name2=', 'value2=', 'calculation=']);
  });
  it('keeps SWITCH\'s answer for no match, and writes the call back unchanged', () => {
    const given = ['A1', '1', '"one"', '2', '"two"', '"other"'];
    const slots = argSlots(help('SWITCH').args, given);
    expect(slotsText('SWITCH', slots)).toBe(`SWITCH(${given.join(', ')})`);
    expect(slotsText('SUMIFS', argSlots(help('SUMIFS').args, ['C2:C9', 'A2:A9', '"x"']))).toBe('SUMIFS(C2:C9, A2:A9, "x")');
    expect(slotsText('LET', argSlots(help('LET').args, ['x', '1', 'x+1']))).toBe('LET(x, 1, x+1)');
  });
  it('keeps an empty argument between filled ones', () => {
    expect(slotsText('CHOOSE', argSlots(help('CHOOSE').args, ['3', '"a"', '', '"c"']))).toBe('CHOOSE(3, "a", , "c")');
    expect(slotsText('MIN', argSlots(help('MIN').args, ['5', '', '7']))).toBe('MIN(5, , 7)');
    expect(slotsText('SUMIFS', argSlots(help('SUMIFS').args, ['C:C', 'A:A', '"x"', '', '', 'B:B', '"y"']))).toBe('SUMIFS(C:C, A:A, "x", , , B:B, "y")');
  });
  it('reads LET with names and values but no calculation yet as names and values', () => {
    expect(shown('LET', ['x', '1', 'y', '2'])).toEqual(['name1=x', 'value1=1', 'name2=y', 'value2=2', 'name3=', 'value3=', 'calculation=']);
    expect(slotsText('LET', argSlots(help('LET').args, ['x', '1', 'y', '2']))).toBe('LET(x, 1, y, 2)');
  });
  it('shows the syntax with repeating arguments in turns, as Excel does', () => {
    expect(syntaxOf(help('SUMIFS'))).toBe('SUMIFS(sum_range, criteria_range1, criteria1, [criteria_range2, criteria2], …)');
    expect(syntaxOf(help('LET'))).toBe('LET(name1, value1, [name2, value2], …, calculation)');
  });
});

describe('Merge & Center with one value (coordinators #539)', () => {
  it('keeps a lone value that is not in the top-left cell, moving it there as Excel does', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('type', () => { s.setInput(1, 2, 'Yield'); s.setInput(5, 5, '=C2'); });
    wb.edit('merge', () => s.merge({ r1: 0, c1: 0, r2: 1, c2: 3 }));
    wb.recalc();
    expect(s.cell(0, 0)?.input).toBe('Yield');
    expect(s.cell(1, 2)).toBeUndefined();
    // a formula that read it follows it, as after Cut and Paste
    expect(s.cell(5, 5)?.input).toBe('=A1');
    wb.undo();
    expect(s.cell(1, 2)?.input).toBe('Yield');
    expect(s.merges).toHaveLength(0);
  });
  it('keeps the moved value\'s number format, and the format of the cell it left', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('type', () => {
      s.setInput(1, 1, '2024-03-01');
      s.patchStyle({ r1: 1, c1: 1, r2: 1, c2: 1 }, { numFmt: 'yyyy-mm-dd', fill: '#ffff00' });
    });
    wb.edit('merge', () => s.merge({ r1: 0, c1: 0, r2: 1, c2: 1 }));
    wb.recalc();
    expect(s.shownText(0, 0)).toBe('2024-03-01');
    expect(s.cell(1, 1)?.input).toBeUndefined();
    expect(s.cell(1, 1)?.style?.fill).toBe('#ffff00');
  });
  it('takes a lone apostrophe for an empty cell', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('type', () => { s.setInput(0, 1, "'"); s.setInput(1, 0, 'real'); });
    wb.edit('merge', () => s.merge({ r1: 0, c1: 0, r2: 1, c2: 1 }));
    expect(s.cell(0, 0)?.input).toBe('real');
  });
  it('keeps the top-left value and clears the others, as before', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('type', () => { s.setInput(0, 0, 'a'); s.setInput(0, 1, 'b'); });
    wb.edit('merge', () => s.merge({ r1: 0, c1: 0, r2: 0, c2: 1 }));
    expect(s.cell(0, 0)?.input).toBe('a');
    expect(s.cell(0, 1)?.input).toBeUndefined();
  });
});

describe('Text to Columns over cells that hold something (coordinators #551)', () => {
  it('counts the cells it would replace, structures included, but not the cells being split', () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('type', () => {
      s.setInput(0, 0, 'a,b,c'); s.setInput(1, 0, 'd,e');
      s.setCell(0, 2, { structure: makeStructure({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }) });
    });
    const o = { mode: 'delimited' as const, delimiters: ',' };
    expect(textToColumnsOverwrites(s, { r1: 0, c1: 0, r2: 1, c2: 0 }, o)).toBe(1);
    expect(textToColumnsOverwrites(s, { r1: 1, c1: 0, r2: 1, c2: 0 }, o)).toBe(0);
    wb.edit('split', () => textToColumns(s, { r1: 1, c1: 0, r2: 1, c2: 0 }, o));
    expect(s.cell(0, 2)?.structure).toBeDefined();
  });
});

describe('Data Validation windows (coordinators #539)', () => {
  beforeEach(() => {
    stubBrowser();
    // (jsdom has no modal dialogs)
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

  const open = (r: ReturnType<typeof rig>) => {
    r.mode.validation.dialog();
    settleFrames();
    const d = document.querySelector('dialog.dv-dialog')!;
    const field = (label: string) => [...d.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent?.startsWith(label))!.querySelector('input, select') as HTMLInputElement & HTMLSelectElement;
    const save = () => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    return { d, field, save };
  };

  it('takes the rule off cells left out of a shortened "Applies to"', () => {
    const r = rig(['Data']);
    const s = r.wb.sheet;
    r.wb.edit('rule', () => s.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'whole', op: 'greaterThan', value1: '0' })]));
    r.mode.view.selectCell(0, 0);
    const { field, save } = open(r);
    field('Applies to').value = 'A1:A5';
    save();
    expect(s.validationAt(7, 0)).toBeUndefined();
    expect(s.validationAt(2, 0)?.kind).toBe('whole');
  }, 30_000); // (up to 2.9 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('does not check a formula left in the hidden boxes when Allow is Any value', () => {
    const r = rig(['Data']);
    const s = r.wb.sheet;
    r.wb.edit('rule', () => s.setValidations([newValidation([{ r1: 0, c1: 0, r2: 0, c2: 0 }], { kind: 'custom', value1: '=A1>0' })]));
    r.mode.view.selectCell(0, 0);
    const { d, field, save } = open(r);
    field('Formula').value = '=SUM(';
    const allow = field('Allow');
    allow.value = 'any';
    allow.dispatchEvent(new Event('change'));
    // (a prompt keeps the rule, so the window has something to save)
    const title = [...d.querySelectorAll('input')].find((i) => i.closest('label')?.querySelector('span')?.textContent === 'Title');
    expect(title).toBeDefined();
    title!.value = 'Note';
    save();
    expect((d.querySelector('.dv-problem') as HTMLElement).hidden ? '' : d.querySelector('.dv-problem')!.textContent).not.toMatch(/can't be read/);
    expect(s.validationAt(0, 0)).toMatchObject({ kind: 'any', promptTitle: 'Note' });
  });
});

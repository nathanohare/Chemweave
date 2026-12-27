// @vitest-environment jsdom
//
// Small spreadsheet and Knowledge Base faults: rows an Advanced Filter hid, rules whose references go round the sheet's edges,
// cells deleted under an open drawing window, newer functions in .xls files, limits typed as <=3, and wheels that count lines.
// The numbers are made-up data, not chemistry; the .xls records are laid out as [MS-XLS] has them.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Contents } from '../src/model';
import { writeCfb } from '../src/io/cfb';
import { readOds } from '../src/io/ods';
import { readXls } from '../src/io/xls';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { parseUserTable, tableTsv } from '../src/kb/tables';
import { applyAdvancedFilter, pasteSpecial } from '../src/sheet/data-tools';
import { clearOutline, group } from '../src/sheet/outline';
import { transposeFormula } from '../src/sheet/formula';
import { cellName, type Range } from '../src/sheet/refs';
import { newValidation, validationAt } from '../src/sheet/validation';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { sizeLines } from '../src/ui/sheet-lines';
import { rig, stubBrowser } from './review-batch12-harness';

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const drawing = (text: string): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left', runs: [{ text }] }] });
const col = (s: Sheet, c: number, n: number) => Array.from({ length: n }, (_, r) => s.cell(r, c)?.input);

/** A heading and 1 to 6 in A1:A7, of which an Advanced Filter in place leaves those of 3 and more (rows 2 and 3 are hidden). */
function filtered(): { wb: Workbook; s: Sheet } {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('fill', () => { ['mL', '1', '2', '3', '4', '5', '6'].forEach((t, r) => s.setInput(r, 0, t)); s.setInput(0, 3, 'mL'); s.setInput(1, 3, '>=3'); s.setInput(0, 5, '=SUBTOTAL(9,A2:A7)'); });
  wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 6, 0), criteria: R(0, 3, 1, 3) }); });
  return { wb, s };
}

describe('Rows an Advanced Filter in place hid', () => {
  it('are left as they are by Fill, Clear and Row Height', () => {
    const { wb, s } = filtered();
    wb.edit('Fill', () => { s.setInput(0, 1, 'x'); s.fill(R(0, 1), R(0, 1, 6, 1)); });
    expect(col(s, 1, 7)).toEqual(['x', undefined, undefined, 'x', 'x', 'x', 'x']);
    wb.edit('Clear', () => s.clearShown(R(1, 0, 6, 0)));
    expect(col(s, 0, 7)).toEqual(['mL', '1', '2', undefined, undefined, undefined, undefined]);
    wb.edit('Row Height', () => sizeLines(s, 'row', [[0, 6]], 40));
    expect([...s.hiddenRows.keys()]).toEqual([1, 2]);
  });

  it('are left out of SUBTOTAL, as rows of any filter are, until they show again', () => {
    const { wb, s } = filtered();
    expect(s.value(0, 5)).toBe(18);
    wb.edit('Unhide', () => { s.setRowHidden(1, false); s.setRowHidden(2, false); });
    expect(s.value(0, 5)).toBe(21);
    // (rows hidden by hand count)
    wb.edit('Hide', () => s.setRowHidden(1, true));
    expect(s.value(0, 5)).toBe(21);
  });

  it('are still so after saving and opening the file, and not once shown in Excel', async () => {
    const { wb, s } = filtered();
    wb.edit('Hide', () => { group(s, 'row', 1, 3); s.setRowHidden(5, true); });
    const bytes = await writeXlsx(wb, {});
    const back = (await readXlsx(bytes)).book.sheet;
    expect([...back.hiddenRows]).toEqual([[1, 'filter'], [2, 'filter'], [5, true]]);
    back.wb.edit('Clear Outline', () => clearOutline(back, 'row', 0, 6));
    expect(back.hiddenRows.has(1)).toBe(true);
    const files = unzipSync(bytes), sheet = 'xl/worksheets/sheet1.xml';
    files[sheet] = strToU8(strFromU8(files[sheet]).replace(/(<row r="2"[^>]*?) hidden="1"/, '$1'));
    expect([...(await readXlsx(zipSync(files))).book.sheet.hiddenRows]).toEqual([[2, 'filter'], [5, true]]);
  });

  it('are still so in a list with filter buttons and no condition', async () => {
    const { wb, s } = filtered();
    wb.edit('Filter', () => s.restoreFilter({ range: R(0, 0, 6, 0), conditions: {} }));
    const back = (await readXlsx(await writeXlsx(wb, {}))).book;
    back.recalc();
    expect([...back.sheet.hiddenRows]).toEqual([[1, 'filter'], [2, 'filter']]);
    expect(back.sheet.value(0, 5)).toBe(18);
  });

  it('with a damaged note of them in the file open as hidden rows', async () => {
    const files = unzipSync(await writeXlsx(filtered().wb, {})), part = 'customXml/item1.xml', text = strFromU8(files[part]);
    // (without the name of their list, which says that they are filtered too)
    files['xl/workbook.xml'] = strToU8(strFromU8(files['xl/workbook.xml']).replace(/<definedName name="_xlnm\._FilterDatabase"[^>]*>[^<]*<\/definedName>/, ''));
    expect(text).toContain('leftOut&quot;:[[1,2]]');
    for (const bad of ['[[1,2],[1,2]]', '[[2,1]]', '[[1,99999999]]', '{"a":1}', '[[1,"2"]]']) {
      files[part] = strToU8(text.replace('leftOut&quot;:[[1,2]]', () => `leftOut&quot;:${bad.replaceAll('"', '&quot;')}`));
      expect([...(await readXlsx(zipSync(files))).book.sheet.hiddenRows]).toEqual([[1, true], [2, true]]);
    }
  });
});

describe('The block Advanced Filter copied to', () => {
  it('is replaced whole by a shorter copy after the file is opened again', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('fill', () => { ['mL', '1', '2', '3', '4'].forEach((t, r) => s.setInput(r, 0, t)); s.setInput(0, 3, 'mL'); s.setInput(1, 3, '>=2'); });
    wb.edit('Advanced Filter', () => { applyAdvancedFilter(s, { list: R(0, 0, 4, 0), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 6 } }); });
    const back = (await readXlsx(await writeXlsx(wb, {}))).book, t = back.sheet;
    expect(t.extracts).toEqual([R(0, 6, 3, 6)]);
    back.edit('Advanced Filter', () => { t.setInput(1, 3, '>=4'); });
    back.edit('Advanced Filter', () => { applyAdvancedFilter(t, { list: R(0, 0, 4, 0), criteria: R(0, 3, 1, 3), copyTo: { row: 0, col: 6 } }); });
    expect(col(t, 6, 4)).toEqual(['mL', '4', undefined, undefined]);
  });
});

describe('Rules pasted beside the edge of the sheet', () => {
  const rule = (s: Sheet) => s.validations.find((v) => v.ranges[0].r1 === 0 && v.ranges[0].c1 === 0)!;
  it('keep their references, which go round to the last column as in Excel', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, '5'); s.setValidations([newValidation([R(0, 1, 0, 2)], { kind: 'custom', value1: '=A1>0' } as never)]); });
    wb.edit('Paste', () => pasteSpecial(s, { row: 0, col: 0 }, s.copy(R(0, 1, 0, 2)), { what: 'validation' }, { sheet: s, range: R(0, 1, 0, 2) }));
    expect(rule(s).value1).toBe('=XFD1>0');
    // B1's own rule reads A1 again
    const v = validationAt(s.validations, 0, 1)!;
    expect(wb.formulaAt(s, v.value1!, { row: v.ranges[0].r1, col: v.ranges[0].c1 }, 0, 1)).toBe(true);
  });
  it('and so do rules turned with Transpose', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => s.setValidations([newValidation([R(1, 2)], { kind: 'custom', value1: '=B2>0' } as never)]));
    wb.edit('Paste', () => pasteSpecial(s, { row: 0, col: 0 }, s.copy(R(1, 2)), { what: 'validation', transpose: true }, { sheet: s, range: R(1, 2) }));
    expect(rule(s).value1).toBe('=A1048576>0');
  });
});

describe('A drawing window left open while its cell goes', () => {
  function open(at: [number, number]) {
    const { priv, wb } = rig(), s = wb.sheet;
    let done: (c: unknown) => void = () => {};
    const said: string[] = [];
    priv.host.flash = (t: string) => { said.push(t); };
    priv.host.editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
    wb.edit('t', () => { ['a', 'b', 'c'].forEach((t, r) => s.setInput(r, 0, t)); });
    wb.edit('Insert', () => s.insertRows(0));
    return { wb, s, said, draw: () => priv.drawStructure(...at), done: (t: string) => done(drawing(t)), at: (r: number, c: number) => s.cell(r, c)?.structure?.contents.captions[0].runs[0].text };
  }
  it('puts a new drawing in the first empty cell of the row, not over what moved up, and says so', () => {
    const o = open([2, 1]);
    o.wb.edit('t', () => { o.s.setInput(3, 1, 'kept'); });
    o.draw();
    o.wb.edit('Delete', () => o.s.deleteRows(2));
    o.done('O');
    expect(o.s.cell(2, 1)).toMatchObject({ input: 'kept' });
    expect([o.at(2, 1), o.at(2, 2)]).toEqual([undefined, 'O']);
    expect(o.said.join()).toContain('so the structure is in C3');
  });
  it('counts from where the cell was last', () => {
    const o = open([2, 1]);
    o.draw();
    o.wb.edit('Insert', () => o.s.insertRows(0, 3));
    o.wb.edit('Delete', () => o.s.deleteRows(5));
    o.done('O');
    expect([o.at(2, 1), o.at(5, 1)]).toEqual([undefined, 'O']);
  });
  it('follows an Undo and a Redo of rows put in before it was opened, or taken out since', () => {
    const o = open([2, 1]);
    o.draw();
    o.wb.undo();
    o.done('O');
    expect(o.at(1, 1)).toBe('O');
    const p = open([2, 1]);
    p.draw();
    p.wb.edit('Delete', () => p.s.deleteRows(2));
    p.wb.undo();
    p.wb.edit('Insert', () => p.s.insertRows(0));
    p.wb.undo();
    p.wb.redo();
    p.done('O');
    expect([p.at(2, 1), p.at(3, 1)]).toEqual([undefined, 'O']);
  });
});

describe('Places that go round the sheet, and cells put in', () => {
  it('a rule turned on its side far past the last column goes round as often as it takes', () => {
    // (40,000 rows up are 40,000 columns to the left once turned: three times round the 16,384 columns)
    expect(transposeFormula('=A1', { row: 40_000, col: 0 }, { row: 0, col: 0 }, true)).toBe(`=${cellName(0, 3 * 16_384 - 40_000)}`);
  });

  it('a drawing window opened on a cell in a new row finds it again after Undo and Redo', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('t', () => s.setInput(5, 0, 'x'));
    wb.edit('Insert', () => s.insertRows(2, 2));
    const place = s.follow(3, 1);
    wb.undo();
    expect(place.at).toBeNull();
    wb.redo();
    expect(place.at).toEqual({ row: 3, col: 1 });
    place.stop();
  });

  it('one cell written as a block, picked by an array of one value, stays a reference', () => {
    const wb = new Workbook(), s = wb.sheet;
    const at = (f: string) => { wb.edit('t', () => s.setInput(8, 4, f)); return s.value(8, 4); };
    wb.edit('t', () => ['1', '2', '3'].forEach((v, r) => { s.setInput(r, 0, v); s.setInput(r, 1, `${Number(v) * 10}`); }));
    for (const f of ['IF(SEQUENCE(1)=1,B1:B1)', 'CHOOSE(SEQUENCE(1),B1:B1)', 'IFS(SEQUENCE(1)=1,B1:B1)', 'SWITCH(SEQUENCE(1),1,B1:B1)']) {
      expect([at(`=SUMIF(A1:A3,">1",${f})`), at(`=COLUMN(${f})`), at(`=COUNTIF(${f},10)`), at(`=SUBTOTAL(9,${f})`)], f).toEqual([50, 2, 1, 10]);
    }
  });
});

describe('Knowledge Base tables with limits typed <=3 and >=3', () => {
  it('have a column of numbers', () => {
    const t = parseUserTable('Run\tmL\n1\t<=3\n2\t>= 4\n3\t5\n', 'T', 'u:1')!;
    expect(t.columns.map((c) => !!c.numeric)).toEqual([true, true]);
    expect(tableTsv(t, t.rows.map((row) => ({ row })) as never)).toContain('<=3');
  });
});

describe('Old Excel workbooks', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
  const f64 = (v: number) => [...new Uint8Array(new Float64Array([v]).buffer)];
  const latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const rec = (id: number, data: number[]) => [...u16(id), ...u16(data.length), ...data];
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]), EOF = rec(0x000a, []);
  /** A defined name (Lbl, 2.4.150): its options, its characters, its sheet and its tokens. */
  const LBL = (options: number, name: number[], itab: number, rgce: number[]) => rec(0x0018, [...u16(options), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, ...name, ...rgce]);
  const NUMBER = (r: number, c: number, v: number) => rec(0x0203, [...u16(r), ...u16(c), ...u16(0), ...f64(v)]);
  const FORMULA = (r: number, c: number, saved: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(c), ...u16(0), ...f64(saved), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
  const file = (names: number[], sheet: number[]) => {
    const head = (at: number) => [...BOF(5), ...rec(0x0085, [...u32(at), 0, 0, 4, 0, ...latin('Data')]), ...rec(0x01ae, [...u16(1), ...u16(0x0401)]), ...rec(0x0017, [...u16(1), ...u16(0), ...u16(0), ...u16(0)]), ...names, ...EOF];
    return writeCfb([['Workbook', Uint8Array.from([...head(head(0).length), ...BOF(0x10), ...sheet, ...EOF])]]);
  };
  const name = (n: number) => [0x23, ...u16(n), 0, 0], int = (n: number) => [0x1e, ...u16(n)], byName = (args: number) => [0x22, args, ...u16(255)];
  const AREA = [0x25, ...u16(0), ...u16(2), ...u16(0xc000), ...u16(0xc000)], TRUE = [0x1d, 1], ERR = [0x1c, 0x1d];

  it('have their newer functions calculated: STDEV.S, CHISQ.DIST', () => {
    const names = [...LBL(2, latin('_xlfn.STDEV.S'), 0, ERR), ...LBL(2, latin('_xlfn.CHISQ.DIST'), 0, []), ...LBL(2, latin('_xlfn.NOSUCH'), 0, ERR), ...LBL(0, latin('Spread'), 0, [...name(1), 0x3b, ...u16(0), ...u16(0), ...u16(2), ...u16(0), ...u16(0), ...byName(2)])];
    const cells = [1, 2, 3].flatMap((v, r) => NUMBER(r, 0, v));
    const { book, warnings } = readXls(file(names, [...cells, ...FORMULA(4, 0, 9, [...name(1), ...AREA, ...byName(2)]), ...FORMULA(5, 0, 9, [...name(2), ...int(2), ...int(2), ...TRUE, ...byName(4)]),
      ...FORMULA(6, 0, 7, [...name(3), ...int(1), ...byName(2)]), ...FORMULA(7, 0, 8, name(1)), ...FORMULA(8, 0, 6, [...int(1), ...int(2), ...byName(2)]), ...FORMULA(9, 0, 5, byName(0))]));
    const s = book.sheet;
    expect([4, 5, 6, 7, 8, 9].map((r) => s.cell(r, 0)?.input)).toEqual(['=STDEV.S(A1:A3)', '=CHISQ.DIST(2,2,TRUE)', '7', '8', '6', '5']);
    expect(s.value(4, 0)).toBe(1);
    // (2 degrees of freedom: 1 − e^(−x/2), NIST/SEMATECH e-Handbook of Statistical Methods, 1.3.6.6.6)
    expect(s.value(5, 0)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(book.names.map((n) => [n.name, n.formula])).toEqual([['Spread', expect.stringContaining('STDEV.S(')]]);
    expect(warnings.join(' ')).toContain('4 formulas could not be read');
  });

  it('show the saved value of a LET, whose names the format cannot hold', () => {
    const names = [...LBL(2, latin('_xlfn.LET'), 0, ERR), ...LBL(2, latin('_xlpm.x'), 0, ERR)];
    const { book } = readXls(file(names, FORMULA(0, 0, 3, [...name(1), ...name(2), ...int(3), ...name(2), ...byName(4)])));
    expect([book.sheet.cell(0, 0)?.input, book.names]).toEqual(['3', []]);
  });

  it('and OpenDocument ones have the rows a filter hid marked as a filter\'s', () => {
    const ROW = (r: number, hidden: boolean) => rec(0x0208, [...u16(r), ...u16(0), ...u16(1), ...u16(300), ...u16(0), ...u16(0), ...u16(hidden ? 0x20 : 0), ...u16(0)]);
    const range = LBL(0x21, [0x0d], 1, [0x3b, ...u16(0), ...u16(0), ...u16(3), ...u16(0), ...u16(0)]);
    const rows = [0, 1, 2, 3, 4, 5].flatMap((r) => [...ROW(r, r === 2 || r === 5), ...NUMBER(r, 0, r)]);
    expect([...readXls(file(range, [...rec(0x009b, []), ...rows])).book.sheet.hiddenRows]).toEqual([[2, 'filter'], [5, true]]);
    // (no filter on: the name is what an earlier one left)
    expect([...readXls(file(range, rows)).book.sheet.hiddenRows]).toEqual([[2, true], [5, true]]);
    const row = (t: string, look = '') => `<table:table-row${look}><table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell></table:table-row>`;
    const ns = ['office', 'table', 'text'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ');
    const ods = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(`<office:document-content ${ns}><office:body><office:spreadsheet><table:table table:name="T">${row('a')}${row('b', ' table:visibility="filter"')}${row('c', ' table:visibility="collapse"')}${row('d')}</table:table></office:spreadsheet></office:body></office:document-content>`) });
    expect([...readOds(ods).book.sheet.hiddenRows]).toEqual([[1, 'filter'], [2, true]]);
  });
});

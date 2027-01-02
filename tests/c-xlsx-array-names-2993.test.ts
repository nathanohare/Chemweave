// @vitest-environment jsdom
//
// Excel files of the older list (coordinators #2993): formulas that use a defined name standing for more than one
// cell are saved as dynamic array formulas. The workbooks are built here; no chemistry value is asserted.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';

const deps = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;

/** The formulas of the first sheet as the saved file holds them, with the marks Excel reads. */
async function saved(names: { name: string; formula: string }[], inputs: string[]) {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Values', () => { s.setInput(0, 0, '3'); s.setInput(1, 0, '1'); s.setInput(2, 0, '2'); s.setInput(0, 1, '1:3'); });
  wb.edit('Names', () => { wb.setNames(names); inputs.forEach((text, k) => s.setInput(k, 2, text)); });
  const xml = strFromU8(unzipSync(await writeXlsx(wb, deps))['xl/worksheets/sheet1.xml']);
  return [...xml.matchAll(/<f([^>]*)>([^<]*)<\/f>/g)].map((m) => `${/t="array"/.test(m[1]) ? 'array: ' : ''}${m[2]}`);
}

describe('A formula that uses a name standing for more than one cell', () => {
  it('is saved as a dynamic array formula where the name sorts or makes a block', async () => {
    expect(await saved([{ name: 'sorted', formula: '=SORT(Sheet1!$A$1:$A$3)' }, { name: 'made', formula: '=SEQUENCE(3)' }],
      ['=SUM(TRANSPOSE(sorted))', '=SUM(TRANSPOSE(made))'])).toEqual(['array: SUM(TRANSPOSE(sorted))', 'array: SUM(TRANSPOSE(made))']);
  });

  it('is left as it was for the rows of cells that INDEX finds, one number in an older file', async () => {
    expect(await saved([{ name: 'part', formula: '=INDEX(Sheet1!$A$1:$B$3,0,1)' }, { name: 'pick', formula: '=INDEX(Sheet1!$A$1:$A$3,2)' }],
      ['=SUM(ROW(part))', '=SUM(COLUMN(part))', '=SUM(ROW(pick))'])).toEqual(['SUM(ROW(part))', 'SUM(COLUMN(part))', 'SUM(ROW(pick))']);
  });

  it('is saved as one where the name is a block, as before', async () => {
    expect(await saved([{ name: 'block', formula: '=Sheet1!$A$1:$A$3' }], ['=SUM(ROW(block))'])).toEqual(['array: SUM(ROW(block))']);
  });

  it('is left alone where the name stands for one value', async () => {
    expect(await saved([{ name: 'one', formula: '=Sheet1!$A$1' }, { name: 'gas', formula: '=0.082057' }],
      ['=SUM(ROW(one))', '=gas*2'])).toEqual(['SUM(ROW(one))', 'gas*2']);
  });

  it('keeps the @ of a formula written for one value of such a name', async () => {
    expect(await saved([{ name: 'sorted', formula: '=SORT(Sheet1!$A$1:$A$3)' }], ['=@sorted', '=@sorted*2']))
      .toEqual(['array: _xlfn.SINGLE(sorted)', 'array: _xlfn.SINGLE(sorted)*2']);
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Values', () => { s.setInput(0, 0, '3'); s.setInput(1, 0, '1'); s.setInput(2, 0, '2'); });
    wb.edit('Names', () => { wb.setNames([{ name: 'sorted', formula: '=SORT(Sheet1!$A$1:$A$3)' }]); s.setInput(0, 2, '=@sorted'); });
    const back = (await readXlsx(await writeXlsx(wb, deps))).book;
    expect(back.sheet.cell(0, 2)?.input).toBe('=@(sorted)');
  });

  it('leaves a formula that uses a name for one cell alone when a file is read', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Values', () => { s.setInput(0, 0, '3'); s.setInput(1, 0, '1'); s.setInput(2, 0, '2'); });
    wb.edit('Names', () => { wb.setNames([{ name: 'pick', formula: '=INDEX(Sheet1!$A$1:$A$3,2)' }]); s.setInput(0, 2, '=SUM(Sheet1!$A$1:$A$3)*pick'); });
    const back = (await readXlsx(await writeXlsx(wb, deps))).book;
    expect(back.sheet.cell(0, 2)?.input).toBe('=SUM(Sheet1!$A$1:$A$3)*pick');
  });
});

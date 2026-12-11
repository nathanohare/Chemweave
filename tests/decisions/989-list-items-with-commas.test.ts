// @vitest-environment jsdom
//
// Decision (coordinators #989, maintainer 2026-12-11): a drop-down list item can hold a comma when
// it is typed in double quotes ("Run 1, repeat", Run 2), with two quotes for a quote inside it; a
// quote anywhere else is an ordinary character. Such a list, or one longer than Excel's 255
// characters, is saved for Excel on a hidden "Lists" sheet as a range source, Excel's own way.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Workbook } from '../../src/sheet/workbook';
import { newValidation, typedListItems } from '../../src/sheet/validation';
import { writeXlsx, readXlsx, type XlsxPictures } from '../../src/io/xlsx';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };

describe('decision: list items with commas are typed in quotes (coordinators #989)', () => {
  it('reads quoted items whole and keeps them through Excel on a hidden sheet', async () => {
    expect(typedListItems('"Run 1, repeat", Run 2')).toEqual(['Run 1, repeat', 'Run 2']);
    expect(typedListItems('5" tube, 6" tube')).toEqual(['5" tube', '6" tube']);
    const wb = new Workbook(['Sheet1']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: '"Run 1, repeat", Run 2' })]));
    const out = await writeXlsx(wb, pictures);
    const book = strFromU8(unzipSync(out)['xl/workbook.xml']);
    expect(book).toMatch(/<sheet [^>]*name="Lists"[^>]*state="hidden"|<sheet [^>]*state="hidden"[^>]*name="Lists"/);
    const back = (await readXlsx(out)).book;
    expect(back.sheets.map((s) => s.name)).toEqual(['Sheet1']);
    expect(typedListItems(back.sheet.validations[0].value1 ?? '')).toEqual(['Run 1, repeat', 'Run 2']);
  });
});
